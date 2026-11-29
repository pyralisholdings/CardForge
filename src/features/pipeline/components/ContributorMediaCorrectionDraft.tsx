'use client';

import { useState } from 'react';
import { ApiClientError, readApiError } from '@/infrastructure/http/clientResponses';
import { z } from 'zod/v4';
import { ContributorReviewFeedback, ContributorReviewHistoryDisclosure } from './ContributorReviewFeedback';

/** The same exact-draft action is used when opening from Library or recovery. */
export function ContributorMediaCorrectionDraft({ submissionId, name, status, parentSubmissionId, onFinished }: {
  submissionId: string; name: string; status: string; parentSubmissionId?: string | null; onFinished: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [current, setCurrent] = useState<{ id: string; name: string; status: string; revision_number: number | null; hasNewerRevision: boolean; publishedRevision: { id: string; name: string; revisionNumber: number | null } | null } | null>(null);
  const [submitted, setSubmitted] = useState(status !== 'draft');
  const submit = async () => {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`/api/pipeline/${encodeURIComponent(submissionId)}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'submit_media_correction' }) });
      const result = await response.clone().json().catch(() => null);
      if (!response.ok || result?.submissionId !== submissionId || result.submitted !== true) {
        throw await readApiError(response, 'The exact submission outcome could not be confirmed. Read this draft before another action.');
      }
      setSubmitted(true);
      const warnings = Array.isArray(result.warnings) ? result.warnings.filter((value: unknown): value is string => typeof value === 'string') : [];
      setMessage(['The exact correction was submitted for review.', ...warnings].join(' '));
      try { await onFinished(); } catch { setMessage('The exact correction was submitted, but the view could not refresh. Reopen it before another action.'); }
    } catch (error) { if (error instanceof ApiClientError && error.code === 'pipeline_media_conflict') setConflict(true); setMessage(error instanceof Error ? error.message : 'The exact submission outcome could not be confirmed.'); }
    finally { setBusy(false); }
  };
  const readCurrent = async () => {
    if (!parentSubmissionId) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/pipeline/${encodeURIComponent(parentSubmissionId)}/correction`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'current' }) });
      if (!response.ok) throw await readApiError(response, 'The latest revision is unavailable.');
      const result = z.object({ id: z.uuid(), name: z.string(), status: z.string(), revision_number: z.number().int().nullable(),
        source_storage_bucket: z.string().nullable(), author_resubmission_parent_id: z.uuid().nullable(), hasNewerRevision: z.boolean(), publishedRevision: z.object({ id: z.uuid(), name: z.string(), revisionNumber: z.number().int().nullable() }).strict().nullable() }).strict().safeParse((await response.json()).current);
      if (!result.success) throw new Error('The latest revision could not be confirmed.');
      setCurrent(result.data); setMessage('Your correction remains a private draft. Check the latest authored revision and its History before continuing.');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The latest revision is unavailable.'); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3" aria-label="Exact correction draft">
    <h3>{name}</h3>
    <p>{submitted ? 'This exact revision has left draft status.' : 'This file is a private draft. The reviewed revision and its feedback remain in History.'}</p>
    <a href={`/api/pipeline/${encodeURIComponent(submissionId)}/source`} target="_blank" rel="noreferrer">Open the exact corrected source</a>
    {parentSubmissionId ? <ContributorReviewHistoryDisclosure submissionId={parentSubmissionId} /> : null}
    {conflict && parentSubmissionId ? <button type="button" disabled={busy} onClick={() => void readCurrent()}>Read latest revision</button> : null}
    {current ? <section aria-label="Latest authored revision"><p>{current.name} · {current.revision_number === null ? 'revision unavailable' : `revision ${current.revision_number}`} · {current.status}</p>{current.publishedRevision ? <p>Currently published: {current.publishedRevision.name} · {current.publishedRevision.revisionNumber === null ? 'revision unavailable' : `revision ${current.publishedRevision.revisionNumber}`}.</p> : null}{current.hasNewerRevision ? <p>A newer revision exists in this lineage. Check Pipeline for the current work available to you.</p> : null}<ContributorReviewFeedback submissionId={current.id} /></section> : null}
    {!submitted ? <button type="button" disabled={busy || conflict} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Submit correction for review'}</button> : null}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
