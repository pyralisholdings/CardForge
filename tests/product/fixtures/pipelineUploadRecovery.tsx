import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/toaster';
import { PipelineSubmissionPanel } from '@/features/pipeline/components/PipelineSubmissionPanel';
import { ContributorMediaCorrection } from '@/features/pipeline/components/ContributorMediaCorrection';

const params = new URL(location.href).searchParams;
const actor = params.get('actor') || 'fixture-author';
const correction = params.has('correction');
createRoot(document.body).render(<TooltipProvider>{correction
  ? <ContributorMediaCorrection contributorId={actor} base={params.has('recovery') ? undefined : { parentSubmissionId: '33333333-3333-4333-8333-333333333333', reviewedAt: '2026-11-29T00:00:00Z', parentContentVersion: 'a'.repeat(32) }} onCreated={async () => { if (params.has('refreshFailure')) throw new Error('Refresh unavailable'); document.body.dataset.correctionCreated = 'yes'; }} />
  : <PipelineSubmissionPanel contributorId={actor} context={{ maxSubmissionFileSizeMb: 25, monthlySubmissionLimit: 5, monthlyPublishedRequirement: 0, submittedThisMonth: 0, publishedThisMonth: 0, remainingSubmissions: 5, ownerNote: null }} onSubmitted={async () => {}} />}<Toaster /></TooltipProvider>);
