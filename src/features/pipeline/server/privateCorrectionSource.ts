import { createHash } from 'node:crypto';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { PipelineStoreError } from '../lib/pipelineStoreError';
import { PIPELINE_CORRECTION_STORAGE_BUCKET } from '../lib/pipelineUploadPolicy';
import { validateUploadedAssetBytes } from '../lib/pipelineUploadSubmission';
import { getCurrentPipelineViewer, readVisiblePipelineRevisionForViewer } from './pipelineEngagement';

/** Resolve current visibility before reading any private bytes or issuing a response. */
export async function readPrivateCorrectionSource(submissionId: string) {
  const viewer = await getCurrentPipelineViewer();
  const visible = await readVisiblePipelineRevisionForViewer(submissionId, viewer);
  if ((visible.trashed_at || visible.catalog_trashed_at) && !viewer.isOwner && !viewer.contribution.active) {
    throw new PipelineStoreError('This exact Pipeline revision is unavailable.', 404);
  }
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('The exact source is unavailable.', 503);
  const { data: row, error } = await db.from('cardforge_contributor_asset_submissions')
    .select('id,lineage_id,contributor_id,asset_type,source_storage_bucket,source_storage_path,source_mime_type,source_file_size_bytes')
    .eq('id', submissionId).maybeSingle();
  if (error) throw new PipelineStoreError('The exact source is unavailable.', 503);
  if (!row || row.id !== submissionId || row.lineage_id !== visible.lineage_id
    || row.source_storage_bucket !== PIPELINE_CORRECTION_STORAGE_BUCKET) throw new PipelineStoreError('The exact source was not found.', 404);
  const { data: attempt, error: attemptError } = await db.from('cardforge_pipeline_revision_uploads')
    .select('id,lineage_id,contributor_id,storage_path,candidate_submission_id,source_sha256,descriptor')
    .eq('candidate_submission_id', submissionId).maybeSingle();
  if (attemptError) throw new PipelineStoreError('The exact source receipt is unavailable.', 503);
  if (!attempt || attempt.id !== row.id || attempt.lineage_id !== row.lineage_id || attempt.contributor_id !== row.contributor_id
    || attempt.storage_path !== row.source_storage_path || typeof attempt.source_sha256 !== 'string'
    || !attempt.descriptor || typeof attempt.descriptor !== 'object') throw new PipelineStoreError('The exact source receipt is inconsistent.', 503);
  const descriptor = attempt.descriptor as Record<string, unknown>;
  if (descriptor.assetType !== row.asset_type || descriptor.fileSizeBytes !== row.source_file_size_bytes
    || descriptor.mimeType !== row.source_mime_type || typeof descriptor.transportExtension !== 'string'
    || attempt.storage_path !== `pipeline-revision-v1/${submissionId}/source.${descriptor.transportExtension}`) {
    throw new PipelineStoreError('The exact source identity is inconsistent.', 503);
  }
  const { data: blob, error: downloadError } = await db.storage.from(PIPELINE_CORRECTION_STORAGE_BUCKET).download(attempt.storage_path);
  if (downloadError || !blob) throw new PipelineStoreError('The exact private source is unavailable.', 503);
  const bytes = Buffer.from(await blob.arrayBuffer());
  if (bytes.length !== row.source_file_size_bytes || createHash('sha256').update(bytes).digest('hex') !== attempt.source_sha256) {
    throw new PipelineStoreError('The exact private source could not be verified.', 503);
  }
  let output: Uint8Array = bytes;
  if (descriptor.transportExtension === 'cfsvg') {
    const clean = await validateUploadedAssetBytes({ assetType: row.asset_type, extension: 'svg', mimeType: row.source_mime_type }, blob);
    if (!clean) throw new PipelineStoreError('The vector source could not be verified.', 503);
    output = clean;
  }
  return { body: new Uint8Array(output), mimeType: row.source_mime_type as string };
}
