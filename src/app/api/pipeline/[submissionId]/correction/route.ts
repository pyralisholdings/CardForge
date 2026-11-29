import { createApiErrorResponse, createNoStoreJsonResponse, createRateLimitErrorResponse } from '@/infrastructure/http/apiResponses';
import { parseJsonBodyWithLimit } from '@/infrastructure/http/apiValidation';
import { consumeRateLimit, RateLimitUnavailableError } from '@/infrastructure/security/abuseProtection';
import { PipelineStoreError, getCurrentPipelineRequestAccess, requirePipelineRequestScope,
  prepareContributorMediaCorrectionUpload, createContributorMediaCorrectionDraft, readContributorMediaCorrectionAttempt, openContributorMediaCorrectionDraft, readCurrentContributorMediaRevision, fenceContributorMediaCorrectionAttempt, discardContributorMediaCorrectionUpload } from '@/features/pipeline/server';

export const dynamic = 'force-dynamic';
export async function POST(request: Request, { params }: { params: Promise<{ submissionId: string }> }) {
  try {
    const access = await getCurrentPipelineRequestAccess(); requirePipelineRequestScope(access, 'assets.submit');
    const expected = request.headers.get('X-Pipeline-Contributor');
    if (expected && expected !== access.user.id) return createApiErrorResponse(403, 'contributor_access_required', 'The saved attempt belongs to another account.');
    const parsed = await parseJsonBodyWithLimit(request, 8192);
    if (!parsed.ok) return createApiErrorResponse(parsed.code === 'payload_too_large' ? 413 : 400, parsed.code, parsed.message);
    if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) return createApiErrorResponse(400, 'pipeline_request_invalid', 'Provide an exact correction request.');
    const { submissionId } = await params;
    const body = parsed.data as Record<string, unknown>;
    if (body.action === 'read' && Object.keys(body).length === 2 && typeof body.attemptId === 'string') {
      return createNoStoreJsonResponse({ receipt: await readContributorMediaCorrectionAttempt(access.user.id, { attemptId: body.attemptId, parentSubmissionId: submissionId }) });
    }
    if (body.action === 'open' && Object.keys(body).length === 2 && typeof body.attemptId === 'string') {
      return createNoStoreJsonResponse({ draft: await openContributorMediaCorrectionDraft(access.user.id, { attemptId: body.attemptId, parentSubmissionId: submissionId }) });
    }
    if (body.action === 'current' && Object.keys(body).length === 1) {
      return createNoStoreJsonResponse({ current: await readCurrentContributorMediaRevision(access.user.id, { parentSubmissionId: submissionId }) });
    }
    if (body.action === 'fence') {
      const { action: _action, ...value } = body;
      return createNoStoreJsonResponse({ receipt: await fenceContributorMediaCorrectionAttempt(access.user.id, { ...value, parentSubmissionId: submissionId }) });
    }
    if (body.action === 'discard' && Object.keys(body).length === 2 && typeof body.attemptId === 'string') {
      return createNoStoreJsonResponse(await discardContributorMediaCorrectionUpload(access.user.id, { attemptId: body.attemptId, parentSubmissionId: submissionId }));
    }
    if (body.action === 'prepare') {
      const limit = await consumeRateLimit({ action: 'contributor-upload-plan', identity: access.user.id, limit: 60, windowSeconds: 3600 });
      if (!limit.allowed) return createRateLimitErrorResponse('Too many Forge Review upload attempts.', {
        retryAfterSeconds: limit.retryAfterSeconds, nextAction: 'Wait for the upload window to reset, then retry the saved correction.',
        resource: 'contributor_upload_attempts', maximum: 60, unit: 'attempts_per_hour',
      });
      const { action: _action, ...value } = body;
      return createNoStoreJsonResponse({ upload: await prepareContributorMediaCorrectionUpload(access.user.id, { ...value, parentSubmissionId: submissionId }) });
    }
    if (body.action === 'create' && Object.keys(body).length === 2 && typeof body.attemptId === 'string') {
      // The server command additionally verifies actor ownership and the exact parent.
      const result = await createContributorMediaCorrectionDraft(access.user.id, { attemptId: body.attemptId, parentSubmissionId: submissionId });
      return createNoStoreJsonResponse(result);
    }
    return createApiErrorResponse(400, 'pipeline_request_invalid', 'Provide an exact correction request.');
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) return createApiErrorResponse(503, 'pipeline_unavailable', error.message, {
      nextAction: 'Wait for Forge Review services to recover, then retry the saved correction.',
    });
    const status = error instanceof PipelineStoreError ? error.status : 503;
    return createApiErrorResponse(status, error instanceof PipelineStoreError && error.boundary.code === 'pipeline_media_conflict' ? 'pipeline_media_conflict' : status === 403 ? 'contributor_access_required' : status >= 500 ? 'pipeline_unavailable' : 'pipeline_request_invalid',
      error instanceof PipelineStoreError ? error.message : 'The exact correction outcome is unavailable. Keep the attempt for reconciliation.');
  }
}
