import { beforeEach, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ limit: vi.fn(), prepare: vi.fn(), read: vi.fn(), open: vi.fn(), current: vi.fn(), fence: vi.fn(), scope: vi.fn() }));
vi.mock('@/features/pipeline/server', () => ({
  PipelineStoreError: class PipelineStoreError extends Error { constructor(message: string, readonly status: number) { super(message); } },
  getCurrentPipelineRequestAccess: async () => ({ user: { id: 'author' } }), requirePipelineRequestScope: f.scope,
  prepareContributorMediaCorrectionUpload: f.prepare, readContributorMediaCorrectionAttempt: f.read,
  createContributorMediaCorrectionDraft: vi.fn(), discardContributorMediaCorrectionUpload: vi.fn(),
  openContributorMediaCorrectionDraft: f.open, readCurrentContributorMediaRevision: f.current, fenceContributorMediaCorrectionAttempt: f.fence,
}));
vi.mock('@/infrastructure/security/abuseProtection', () => ({
  consumeRateLimit: f.limit, RateLimitUnavailableError: class RateLimitUnavailableError extends Error {},
}));
import { POST } from '@/app/api/pipeline/[submissionId]/correction/route';
const parent = '33333333-3333-4333-8333-333333333333';
const attemptId = '44444444-4444-4444-8444-444444444444';
const request = (value: object, actor = 'author') => new Request('https://example.test/api/pipeline/correction', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pipeline-Contributor': actor }, body: JSON.stringify(value),
});
const params = { params: Promise.resolve({ submissionId: parent }) };
beforeEach(() => { vi.resetAllMocks(); f.limit.mockResolvedValue({ allowed: true }); });
it('does not prepare or read a saved attempt for another signed-in account', async () => {
  const result = await POST(request({ action: 'read', attemptId }, 'other'), params);
  expect(result.status).toBe(403); expect(f.read).not.toHaveBeenCalled(); expect(f.limit).not.toHaveBeenCalled();
});
it('uses the existing upload throttle before preparing the exact revision', async () => {
  f.limit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
  const result = await POST(request({ action: 'prepare', attemptId }), params);
  expect(result.status).toBe(429); expect(f.prepare).not.toHaveBeenCalled();
  expect(f.limit).toHaveBeenCalledWith({ action: 'contributor-upload-plan', identity: 'author', limit: 60, windowSeconds: 3600 });
});
it('permits read-only recovery without consuming a new upload attempt', async () => {
  f.read.mockResolvedValue({ state: 'owned', submissionId: attemptId });
  const result = await POST(request({ action: 'read', attemptId }), params);
  expect(result.status).toBe(200); expect(await result.json()).toEqual({ receipt: { state: 'owned', submissionId: attemptId } });
  expect(f.read).toHaveBeenCalledWith('author', { attemptId, parentSubmissionId: parent }); expect(f.limit).not.toHaveBeenCalled();
});

it('reopens only the signed-in contributor’s exact saved correction', async () => {
  f.open.mockResolvedValue({ submissionId: attemptId });
  const result = await POST(request({ action: 'open', attemptId }), params);
  expect(result.status).toBe(200); expect(await result.json()).toEqual({ draft: { submissionId: attemptId } });
  expect(f.open).toHaveBeenCalledWith('author', { attemptId, parentSubmissionId: parent });
  expect(f.scope).toHaveBeenCalledWith(expect.anything(), 'assets.submit');
});
it('keeps the current revision lookup bound to the URL parent', async () => {
  f.current.mockResolvedValue({ id: attemptId });
  const result = await POST(request({ action: 'current' }), params);
  expect(result.status).toBe(200); expect(f.current).toHaveBeenCalledWith('author', { parentSubmissionId: parent });
});
