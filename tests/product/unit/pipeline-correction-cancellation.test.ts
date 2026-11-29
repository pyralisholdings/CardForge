import { beforeEach, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ viewer: vi.fn(), command: vi.fn(), storage: vi.fn() }));
vi.mock('@/features/pipeline/server/pipelineAgentActions', () => ({ resolvePipelineAgentViewer: f.viewer }));
vi.mock('@/features/pipeline/lib/pipelineUploadCommitments', () => ({ runPipelineUploadCommand: f.command, isPipelineUploadToken: vi.fn() }));
vi.mock('@/infrastructure/database/supabaseServer', () => ({ getSupabaseServerClient: f.storage }));
import { discardContributorMediaCorrectionUpload } from '@/features/pipeline/server/contributorDraftCommands';

const parentSubmissionId = '33333333-3333-4333-8333-333333333333';
const attemptId = '44444444-4444-4444-8444-444444444444';
beforeEach(() => {
  vi.resetAllMocks();
  f.viewer.mockResolvedValue({ userId: 'author', contribution: { active: true, scopes: ['assets.submit'] } });
  f.command.mockResolvedValue({ cancelled: true, cleanupPending: true });
});
it('records cancellation for the exact author and leaves Storage cleanup unconfirmed', async () => {
  expect(await discardContributorMediaCorrectionUpload('author', { parentSubmissionId, attemptId })).toEqual({ cancelled: true, cleanupPending: true });
  expect(f.command).toHaveBeenCalledExactlyOnceWith('cardforge_claim_media_correction_cleanup', { p_actor: 'author', p_parent_id: parentSubmissionId, p_attempt_id: attemptId });
  expect(f.storage).not.toHaveBeenCalled();
});
it('does not cancel without the submission scope', async () => {
  f.viewer.mockResolvedValue({ userId: 'author', contribution: { active: true, scopes: ['assets.review'] } });
  await expect(discardContributorMediaCorrectionUpload('author', { parentSubmissionId, attemptId })).rejects.toMatchObject({ status: 403 });
  expect(f.command).not.toHaveBeenCalled();
});
