import { createApiErrorResponse } from '@/infrastructure/http/apiResponses';
import { PipelineStoreError } from '@/features/pipeline/server';
import { readPrivateCorrectionSource } from '@/features/pipeline/server/privateCorrectionSource';

export const dynamic = 'force-dynamic';
export async function GET(_request: Request, { params }: { params: Promise<{ submissionId: string }> }) {
  try {
    const source = await readPrivateCorrectionSource((await params).submissionId);
    return new Response(source.body, { headers: { 'Content-Type': source.mimeType, 'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  } catch (error) {
    const status = error instanceof PipelineStoreError ? error.status : 503;
    return createApiErrorResponse(status, status === 403 || status === 404 ? 'pipeline_media_not_found' : 'pipeline_unavailable',
      status === 403 || status === 404 ? 'The exact source is unavailable.' : 'The exact source could not be read.');
  }
}
