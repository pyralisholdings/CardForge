'use client';

import { useState } from 'react';
import { readApiErrorMessage } from '@/infrastructure/http/clientResponses';
import { ContributorReviewHistoryDisclosure } from './ContributorReviewFeedback';

/** The same exact-draft action is used when opening from Library or recovery. */
export function ContributorMediaCorrectionDraft({ submissionId, name, status, parentSubmissionId, onFinished }: {
  submissionId: string; name: string; status: string; parentSubmissionId?: string | null; onFinished: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(status !== 'draft');
  const submit = async () => {
    setBusy(true); setMessage('');
    try {
      const response = await fetch(`/api/pipeline/${encodeURIComponent(submissionId)}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'submit_media_correction' }) });
      const result = await response.clone().json().catch(() => null);
      if (!response.ok || result?.submissionId !== submissionId || result.submitted !== true) {
        throw new Error(await readApiErrorMessage(response, 'The exact submission outcome could not be confirmed. Read this draft before another action.'));
      }
      setSubmitted(true);
      const warnings = Array.isArray(result.warnings) ? result.warnings.filter((value: unknown): value is string => typeof value === 'string') : [];
      setMessage(['The exact correction was submitted for review.', ...warnings].join(' '));
      try { await onFinished(); } catch { setMessage('The exact correction was submitted, but the view could not refresh. Reopen it before another action.'); }
    } catch (error) { setMessage(error instanceof Error ? error.message : 'The exact submission outcome could not be confirmed.'); }
    finally { setBusy(false); }
  };
  return <section className="space-y-3" aria-label="Exact correction draft">
    <h3>{name}</h3>
    <p>{submitted ? 'This exact revision has left draft status.' : 'This file is a private draft. The reviewed revision and its feedback remain in History.'}</p>
    <a href={`/api/pipeline/${encodeURIComponent(submissionId)}/source`} target="_blank" rel="noreferrer">Open the exact corrected source</a>
    {parentSubmissionId ? <ContributorReviewHistoryDisclosure submissionId={parentSubmissionId} /> : null}
    {!submitted ? <button type="button" disabled={busy} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Submit correction for review'}</button> : null}
    {message ? <p role="status">{message}</p> : null}
  </section>;
}
