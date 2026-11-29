'use client';

import { useEffect, useRef, useState } from 'react';
import { z } from 'zod/v4';
import { ApiClientError, readApiError } from '@/infrastructure/http/clientResponses';
import { getPipelineUploadTransportBlob, PIPELINE_UPLOAD_HARD_MAX_MB } from '../lib/pipelineUploadPolicy';
import { contributorDraftSnapshot, contributorMediaRevisionBase } from '../lib/contributorDraftContract';
import { ContributorReviewFeedback } from './ContributorReviewFeedback';
import { ContributorMediaCorrectionDraft } from './ContributorMediaCorrectionDraft';
import { assertUploadRecoverySupport, correctionFileDigest, readCorrectionAttempt, removeCorrectionAttempt,
  saveCorrectionAttempt, withCorrectionAttemptLock, type PipelineCorrectionAttempt } from '../client/uploadAttempts';

type Base = z.infer<typeof contributorMediaRevisionBase>;
const receiptSchema = z.object({ state: z.enum(['absent', 'pending', 'uploaded', 'owned', 'cancelled', 'discarded']), submissionId: z.uuid().nullable() }).strict();
const planSchema = z.object({ storagePath: z.string(), lineageId: z.uuid(), objectExists: z.boolean(), signedUrl: z.string().nullable() }).strict();

/** A saved exact attempt is observed before any upload or repeat create. */
export function ContributorMediaCorrection({ contributorId, base: initialBase, onCreated }: {
  contributorId: string; base?: Base; onCreated: () => Promise<void> | void;
}) {
  const [activeBase, setActiveBase] = useState<Base | undefined>();
  const base = activeBase ?? initialBase;
  const [current, setCurrent] = useState<{ id: string; name: string; status: string; revision_number: number | null; source_storage_bucket: string | null; author_resubmission_parent_id: string | null; hasNewerRevision: boolean; publishedRevision: { id: string; name: string; revisionNumber: number | null } | null } | null>(null);
  const [conflict, setConflict] = useState(false);
  const [attempt, setAttempt] = useState<PipelineCorrectionAttempt | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const activeController = useRef<AbortController | null>(null);
  const activeRun = useRef<Promise<void> | null>(null);
  const cancelling = useRef(false);
  const [ready, setReady] = useState(false);
  const [openedDraft, setOpenedDraft] = useState<z.infer<typeof contributorDraftSnapshot> | null>(null);
  const [openedParent, setOpenedParent] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    try {
      assertUploadRecoverySupport();
      if (!globalThis.crypto?.subtle || typeof globalThis.crypto.randomUUID !== 'function') throw new Error('Safe correction recovery requires browser cryptography. Use an up-to-date supported browser.');
    } catch (err) {
      if (alive) { setError(err instanceof Error ? err.message : 'Safe correction recovery is unavailable.'); setReady(true); }
      return () => { alive = false; };
    }
    void readCorrectionAttempt(contributorId).then(value => { if (alive) { setAttempt(value); setReady(true); } })
      .catch(err => { if (alive) { setError(err instanceof Error ? err.message : 'Correction recovery is unavailable.'); setReady(true); } });
    return () => { alive = false; };
  }, [contributorId]);
  if (!base && !attempt && !openedDraft) return null;
  const otherAttempt = Boolean(base && attempt && attempt.parentSubmissionId !== base.parentSubmissionId);
  const run = async () => {
    const controller = new AbortController(); activeController.current = controller;
    setBusy(true); setError(''); setNotice('');
    try {
      await withCorrectionAttemptLock(contributorId, async () => {
        let saved = await readCorrectionAttempt(contributorId);
        if (!saved) {
          if (!base || !file) throw new Error('Choose the corrected source file.');
          if (!file.size || file.size > PIPELINE_UPLOAD_HARD_MAX_MB * 1024 * 1024) throw new Error('Choose a nonempty file no larger than 50 MB.');
          saved = { contributorId, ...base, attemptId: crypto.randomUUID(), fileName: file.name,
            fileSizeBytes: file.size, mimeType: file.type || 'application/octet-stream', fileSha256: await correctionFileDigest(file) };
          await saveCorrectionAttempt(saved); setAttempt(saved);
        }
        if (base && saved.parentSubmissionId !== base.parentSubmissionId) throw new Error('Finish the saved correction for the other revision first.');
        const endpoint = `/api/pipeline/${encodeURIComponent(saved.parentSubmissionId)}/correction`;
        const call = async (body: unknown) => {
          const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pipeline-Contributor': contributorId }, body: JSON.stringify(body), signal: controller.signal });
          if (!response.ok) throw await readApiError(response, 'The correction outcome could not be confirmed. Keep this saved attempt.');
          return response.json();
        };
        const read = receiptSchema.safeParse((await call({ action: 'read', attemptId: saved.attemptId })).receipt);
        if (!read.success || (read.data.state === 'owned' ? read.data.submissionId !== saved.attemptId : read.data.submissionId !== null)) throw new Error('The exact correction receipt could not be verified.');
        if (read.data.state === 'cancelled' || read.data.state === 'discarded') {
          await removeCorrectionAttempt(contributorId); setAttempt(null); setFile(null);
          setNotice('Correction cancelled.'); return;
        }
        if (read.data.state !== 'owned') {
          if (read.data.state !== 'uploaded') {
            const { contributorId: _actor, ...request } = saved;
            const plan = planSchema.safeParse((await call({ action: 'prepare', ...request })).upload);
            if (!plan.success || !new RegExp(`^pipeline-revision-v1/${saved.attemptId}/source\\.(png|jpg|webp|cfsvg|woff2?|ttf|otf|cardforge)$`, 'u').test(plan.data.storagePath)) throw new Error('The exact private upload plan could not be verified.');
            if (!plan.data.objectExists) {
              if (!file || file.name !== saved.fileName || file.size !== saved.fileSizeBytes || (file.type || 'application/octet-stream') !== saved.mimeType
                || await correctionFileDigest(file) !== saved.fileSha256) throw new Error('Reselect the same corrected file to continue this saved attempt.');
              if (!plan.data.signedUrl) throw new Error('The upload authority could not be confirmed.');
              const form = new FormData(); form.append('cacheControl', '3600'); form.append('', getPipelineUploadTransportBlob(file), file.name);
              const upload = await fetch(plan.data.signedUrl, { method: 'PUT', headers: { 'x-upsert': 'false' }, body: form, signal: controller.signal });
              if (!upload.ok) throw new Error('The upload could not be confirmed. Check this saved attempt before retrying.');
            }
          }
          const created = await call({ action: 'create', attemptId: saved.attemptId });
          if (created.submissionId !== saved.attemptId) throw new Error('The exact correction draft receipt could not be verified.');
        }
        const opened = contributorDraftSnapshot.safeParse((await call({ action: 'open', attemptId: saved.attemptId })).draft);
        if (!opened.success || opened.data.submissionId !== saved.attemptId || opened.data.contributorId !== contributorId) {
          throw new Error('The draft was created, but its exact readback is unavailable. Keep this saved attempt and check again.');
        }
        setOpenedDraft(opened.data); setOpenedParent(saved.parentSubmissionId); setFile(null);
        try { await removeCorrectionAttempt(contributorId); setAttempt(null); }
        catch { setError('The correction draft was created, but its saved recovery record remains. Check the same attempt again before starting another.'); }
        setNotice('Opened the exact correction draft.');
      });
    } catch (err) {
      if (!cancelling.current && err instanceof ApiClientError && err.code === 'pipeline_media_conflict') setConflict(true);
      if (!cancelling.current) setError(err instanceof Error ? err.message : 'The correction outcome could not be confirmed.');
    }
    finally { if (activeController.current === controller) activeController.current = null; setBusy(false); }
  };
  const beginRun = () => {
    const running = run(); activeRun.current = running;
    void running.finally(() => { if (activeRun.current === running) activeRun.current = null; });
  };
  const discard = async () => {
    if (cancelling.current) return;
    cancelling.current = true; activeController.current?.abort();
    const running = activeRun.current; if (running) await running;
    setBusy(true); setError('');
    try {
      await withCorrectionAttemptLock(contributorId, async () => {
        const saved = await readCorrectionAttempt(contributorId); if (!saved) return;
        const endpoint = `/api/pipeline/${encodeURIComponent(saved.parentSubmissionId)}/correction`;
        const call = async (body: unknown) => {
          const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pipeline-Contributor': contributorId }, body: JSON.stringify(body) });
          if (!response.ok) throw await readApiError(response, 'Cancellation is unconfirmed. Keep this saved attempt.');
          return response.json();
        };
        const { contributorId: _actor, ...request } = saved;
        const result = receiptSchema.safeParse((await call({ action: 'fence', ...request })).receipt);
        if (!result.success || (result.data.state === 'owned' ? result.data.submissionId !== saved.attemptId : result.data.submissionId !== null)) throw new Error('The exact cancellation receipt is unavailable.');
        if (result.data.state === 'owned') throw new Error('A correction draft already exists. Reopen the draft instead.');
        if (result.data.state === 'pending' || result.data.state === 'uploaded') {
          const receipt = z.object({ cancelled: z.literal(true), cleanupPending: z.boolean() }).strict().safeParse(await call({ action: 'discard', attemptId: saved.attemptId }));
          if (!receipt.success) throw new Error('Cancellation is unconfirmed. Keep this saved attempt.');
        } else if (result.data.state !== 'discarded' && result.data.state !== 'cancelled') throw new Error('The exact cancellation receipt is unavailable.');
        await removeCorrectionAttempt(contributorId); setAttempt(null); setFile(null); setNotice('Correction cancelled.');
      });
    } catch (err) { setError(err instanceof Error ? err.message : 'Cancellation is unconfirmed.'); }
    finally { cancelling.current = false; setBusy(false); }
  };
  const returnToCurrent = async () => {
    setBusy(true); setError('');
    try {
      await withCorrectionAttemptLock(contributorId, async () => {
        const saved = await readCorrectionAttempt(contributorId); if (!saved) throw new Error('The saved attempt is unavailable.');
        const endpoint = `/api/pipeline/${encodeURIComponent(saved.parentSubmissionId)}/correction`;
        const call = async (body: unknown) => {
          const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pipeline-Contributor': contributorId }, body: JSON.stringify(body) });
          if (!response.ok) throw await readApiError(response, 'The exact saved attempt could not be reconciled.');
          return response.json();
        };
        const { contributorId: _actor, ...request } = saved;
        const receipt = receiptSchema.safeParse((await call({ action: 'fence', ...request })).receipt);
        if (!receipt.success) throw new Error('The exact saved attempt could not be reconciled.');
        if (receipt.data.state === 'owned') { setConflict(false); throw new Error('Your exact draft already exists. Choose Continue correction to reopen it.'); }
        if (receipt.data.state === 'pending' || receipt.data.state === 'uploaded') {
          const cancelled = z.object({ cancelled: z.literal(true), cleanupPending: z.boolean() }).strict().safeParse(await call({ action: 'discard', attemptId: saved.attemptId }));
          if (!cancelled.success) throw new Error('Cancellation is unconfirmed. Keep this saved attempt.');
        } else if (receipt.data.state !== 'discarded' && receipt.data.state !== 'cancelled') throw new Error('The exact saved attempt could not be reconciled.');
        const latest = z.object({ id: z.uuid(), name: z.string(), status: z.string(), revision_number: z.number().int().nullable(), source_storage_bucket: z.string().nullable(), author_resubmission_parent_id: z.uuid().nullable(), hasNewerRevision: z.boolean(), publishedRevision: z.object({ id: z.uuid(), name: z.string(), revisionNumber: z.number().int().nullable() }).strict().nullable() }).strict().safeParse((await call({ action: 'current' })).current);
        if (!latest.success) throw new Error('The current revision could not be confirmed. Keep this saved attempt and check again.');
        await removeCorrectionAttempt(contributorId); setAttempt(null); setCurrent(latest.data); setConflict(false);
        setNotice('The reviewed base changed. Your selected file remains here while you check your latest revision.');
      });
    } catch (err) { setError(err instanceof Error ? err.message : 'The exact saved attempt could not be reconciled.'); }
    finally { setBusy(false); }
  };
  if (openedDraft) return <section aria-label="Correct source file" className="space-y-2 border border-[var(--cf-border-subtle)] p-3 text-sm">
    <ContributorMediaCorrectionDraft submissionId={openedDraft.submissionId} name={openedDraft.metadata.name} status={openedDraft.status}
      parentSubmissionId={openedParent} onFinished={onCreated} />
    <button type="button" onClick={() => { setOpenedDraft(null); void Promise.resolve().then(onCreated).catch(() => setError('The draft remains saved. Refresh Pipeline to see it.')); }}>Close draft</button>
    {error ? <p role="alert">{error}</p> : null}{notice ? <p role="status">{notice}</p> : null}
  </section>;
  return <section aria-label="Correct source file" className="space-y-2 border border-[var(--cf-border-subtle)] p-3 text-sm">
    <h3>{attempt ? 'Continue saved correction' : 'Correct this source'}</h3>
    {current ? <section aria-label="Latest authored revision"><p>Your latest authored revision: {current.name} · {current.revision_number === null ? 'revision unavailable' : `revision ${current.revision_number}`} · {current.status}.</p>
      {current.publishedRevision ? <p>Currently published: {current.publishedRevision.name} · {current.publishedRevision.revisionNumber === null ? 'revision unavailable' : `revision ${current.publishedRevision.revisionNumber}`}.</p> : null}
      {current.hasNewerRevision ? <p>A newer revision exists in this lineage. Your latest authored revision and its History are shown here; check Pipeline for the current work available to you.</p> : null}
      {!current.hasNewerRevision && current.status === 'draft' && current.source_storage_bucket === 'cardforge-pipeline-correction-sources' ? <ContributorMediaCorrectionDraft submissionId={current.id} name={current.name} status={current.status} parentSubmissionId={current.author_resubmission_parent_id} onFinished={onCreated} /> : <ContributorReviewFeedback submissionId={current.id} renderNext={feedback => !current.hasNewerRevision && feedback.mediaRevisionBase ? <button type="button" onClick={() => { setActiveBase(feedback.mediaRevisionBase ?? undefined); setCurrent(null); setNotice('Continue from this exact review with your selected file.'); }}>Continue from this review</button> : null} />}</section> : null}
    <p>{otherAttempt ? 'Finish the saved correction for another revision first.' : 'The reviewed revision and its feedback stay in History. The corrected file becomes a private draft.'}</p>
    <input type="file" aria-label="Corrected source file" onChange={event => setFile(event.target.files?.[0] ?? null)} disabled={busy || otherAttempt || conflict || Boolean(current)} />
    <button type="button" disabled={!ready || busy || otherAttempt || conflict || Boolean(current) || Boolean(error && !attempt && !base)} onClick={beginRun}>{busy ? 'Checking correction…' : attempt ? 'Continue correction' : 'Create correction draft'}</button>
    {conflict ? <button type="button" disabled={busy} onClick={() => void returnToCurrent()}>Return to latest revision</button> : null}
    {attempt && !otherAttempt && !conflict ? <button type="button" disabled={busy && !activeRun.current} onClick={() => void discard()}>Cancel correction</button> : null}
    {error ? <p role="alert">{error}</p> : null}
    {notice ? <p role="status">{notice}</p> : null}
  </section>;
}
