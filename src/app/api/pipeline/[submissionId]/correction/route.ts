import { createApiErrorResponse, createNoStoreJsonResponse } from '@/infrastructure/http/apiResponses';
import { parseJsonBodyWithLimit } from '@/infrastructure/http/apiValidation';
import { PipelineStoreError, getCurrentPipelineRequestAccess, requirePipelineRequestScope,
  prepareContributorMediaCorrectionUpload, createContributorMediaCorrectionDraft, readContributorMediaCorrectionAttempt, discardContributorMediaCorrectionUpload } from '@/features/pipeline/server';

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
    if (body.action === 'discard' && Object.keys(body).length === 2 && typeof body.attemptId === 'string') {
      return createNoStoreJsonResponse(await discardContributorMediaCorrectionUpload(access.user.id, { attemptId: body.attemptId, parentSubmissionId: submissionId }));
    }
    if (body.action === 'prepare') {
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
    const status = error instanceof PipelineStoreError ? error.status : 503;
    return createApiErrorResponse(status, status === 403 ? 'contributor_access_required' : status >= 500 ? 'pipeline_unavailable' : 'pipeline_request_invalid',
      error instanceof PipelineStoreError ? error.message : 'The exact correction outcome is unavailable. Keep the attempt for reconciliation.');
  }
}
