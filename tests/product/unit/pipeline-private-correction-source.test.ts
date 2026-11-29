import { beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

const f = vi.hoisted(() => ({ viewer: vi.fn(), visible: vi.fn(), db: vi.fn(), download: vi.fn(), submission: {} as Record<string, unknown>, attempt: {} as Record<string, unknown> }));
vi.mock('@/features/pipeline/server/pipelineEngagement', () => ({ getCurrentPipelineViewer: f.viewer, readVisiblePipelineRevisionForViewer: f.visible }));
vi.mock('@/infrastructure/database/supabaseServer', () => ({ getSupabaseServerClient: f.db }));
vi.mock('@/features/pipeline/lib/pipelineUploadSubmission', () => ({ validateUploadedAssetBytes: vi.fn() }));
import { readPrivateCorrectionSource } from '@/features/pipeline/server/privateCorrectionSource';

const id = '10000000-0000-4000-8000-000000000001';
const lineage = '20000000-0000-4000-8000-000000000002';
const bytes = Buffer.from('disposable content');
beforeEach(() => {
  vi.resetAllMocks();
  f.viewer.mockResolvedValue({ userId: 'author', isOwner: false, accessMode: 'contributor', contribution: { active: true, scopes: ['assets.submit'] } });
  f.visible.mockResolvedValue({ id, lineage_id: lineage, trashed_at: null, catalog_trashed_at: null });
  f.submission = { id, lineage_id: lineage, contributor_id: 'author', asset_type: 'icons', source_storage_bucket: 'cardforge-pipeline-correction-sources',
    source_storage_path: `pipeline-revision-v1/${id}/source.png`, source_mime_type: 'image/png', source_file_size_bytes: bytes.length };
  f.attempt = { id, candidate_submission_id: id, lineage_id: lineage, contributor_id: 'author', storage_path: f.submission.source_storage_path,
    source_sha256: createHash('sha256').update(bytes).digest('hex'), descriptor: { assetType: 'icons', fileSizeBytes: bytes.length, mimeType: 'image/png', transportExtension: 'png' } };
  f.download.mockResolvedValue({ data: new Blob([bytes]), error: null });
  f.db.mockReturnValue({ from: (table: string) => {
    const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: table === 'cardforge_pipeline_revision_uploads' ? f.attempt : f.submission, error: null }) };
    return query;
  }, storage: { from: () => ({ download: f.download }) } });
});
it('checks exact revision visibility before fetching the verified private bytes', async () => {
  expect(await readPrivateCorrectionSource(id)).toEqual({ body: new Uint8Array(bytes), mimeType: 'image/png' });
  expect(f.visible).toHaveBeenCalledBefore(f.db); expect(f.download).toHaveBeenCalledExactlyOnceWith(f.attempt.storage_path);
});
it('never touches storage when the exact revision is not visible', async () => {
  f.visible.mockRejectedValue(new Error('not permitted'));
  await expect(readPrivateCorrectionSource(id)).rejects.toThrow('not permitted');
  expect(f.db).not.toHaveBeenCalled(); expect(f.download).not.toHaveBeenCalled();
});
it('refuses bytes changed after the upload receipt', async () => {
  f.download.mockResolvedValue({ data: new Blob([Buffer.from('Xisposable content')]), error: null });
  await expect(readPrivateCorrectionSource(id)).rejects.toMatchObject({ status: 503 });
});
it('does not expose a trashed source to a non-Contributor', async () => {
  f.viewer.mockResolvedValue({ userId: 'other', isOwner: false, accessMode: 'free', contribution: { active: false, scopes: [] } });
  f.visible.mockResolvedValue({ id, lineage_id: lineage, trashed_at: '2026-11-29T00:00:00Z', catalog_trashed_at: null });
  await expect(readPrivateCorrectionSource(id)).rejects.toMatchObject({ status: 404 });
  expect(f.db).not.toHaveBeenCalled();
});
