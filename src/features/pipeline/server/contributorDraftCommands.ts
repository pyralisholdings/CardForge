import { hasContributionScope } from '@/features/contributor-access/server';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { contributorDraftExactInput, contributorDraftWriteInput, contributorDraftSnapshot, contributorReviewFeedback, type ContributorDraftReceipt } from '../lib/contributorDraftContract';
import { updatePipelineSubmissionDetails, finalizeContributorTemplatePipelineDraft } from '../lib/pipelineStore';
import { PipelineStoreError } from '../lib/pipelineStoreError';
import { resolvePipelineAgentViewer } from './pipelineAgentActions';
import { readVisiblePipelineRevisionForViewer } from './pipelineEngagement';
import { revalidateCardForgeCatalog } from './catalogCache';
import { z } from 'zod/v4';
import { getPipelineContributorSummary } from '../lib/pipelineStore';
import { runPipelineUploadCommand, isPipelineUploadToken } from '../lib/pipelineUploadCommitments';
import { assertUploadedSetPackage, uploadIdentity, validatePipelineUploadDescriptor, validateUploadedAssetBytes } from '../lib/pipelineUploadSubmission';
import { PIPELINE_CORRECTION_STORAGE_BUCKET, PIPELINE_UPLOAD_HARD_MAX_MB } from '../lib/pipelineUploadPolicy';
import { isContributorUploadAssetType } from '../lib/pipelineItems';
import { createHash } from 'node:crypto';

type Viewer = Awaited<ReturnType<typeof resolvePipelineAgentViewer>>;
const invalid = () => new PipelineStoreError('Provide one exact supported Contributor draft request.', 400);

const mediaCorrectionUploadInput = z.object({
  parentSubmissionId: z.uuid(), attemptId: z.uuid(), reviewedAt: z.iso.datetime({ offset: true }),
  parentContentVersion: z.string().regex(/^[a-f0-9]{32}$/u),
  fileName: z.string(), fileSizeBytes: z.number(), mimeType: z.string(), fileSha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();

export async function readContributorMediaCorrectionAttempt(actorUserId: string, input: unknown) {
  const parsed = z.object({ parentSubmissionId: z.uuid(), attemptId: z.uuid() }).strict().safeParse(input);
  if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const value = await runPipelineUploadCommand('cardforge_read_media_correction_upload', {
    p_actor: viewer.userId, p_parent_id: parsed.data.parentSubmissionId, p_attempt_id: parsed.data.attemptId,
  });
  const receipt = z.object({ state: z.enum(['absent','pending','uploaded','owned','cleanup_pending','discarded']), submissionId: z.uuid().nullable() }).strict().safeParse(value);
  if (!receipt.success || (receipt.data.state === 'owned' ? receipt.data.submissionId !== parsed.data.attemptId : receipt.data.submissionId !== null)) {
    throw new PipelineStoreError('The exact correction receipt could not be confirmed.', 503);
  }
  return receipt.data;
}

export async function openContributorMediaCorrectionDraft(actorUserId: string, input: unknown) {
  const parsed = z.object({ parentSubmissionId: z.uuid(), attemptId: z.uuid() }).strict().safeParse(input);
  if (!parsed.success) throw invalid();
  const receipt = await readContributorMediaCorrectionAttempt(actorUserId, parsed.data);
  if (receipt.state !== 'owned' || receipt.submissionId !== parsed.data.attemptId) {
    throw new PipelineStoreError('This exact correction draft is not yet confirmed. Check the saved attempt again.', 409);
  }
  return getContributorPipelineDraft(actorUserId, { submissionId: receipt.submissionId });
}

/** Resolve only the author's own latest retained revision on the exact lineage. */
export async function readCurrentContributorMediaRevision(actorUserId: string, input: unknown) {
  const parsed = z.object({ parentSubmissionId: z.uuid() }).strict().safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('The current revision is unavailable.', 503);
  const parent = await db.from('cardforge_contributor_asset_submissions').select('id,lineage_id,contributor_id').eq('id', parsed.data.parentSubmissionId).maybeSingle();
  if (parent.error) throw new PipelineStoreError('The exact reviewed revision is unavailable.', 503);
  if (!parent.data || parent.data.contributor_id !== viewer.userId || !parent.data.lineage_id) throw new PipelineStoreError('The exact authorized revision was not found.', 404);
  const latest = await db.from('cardforge_contributor_asset_submissions').select('id,name,status,revision_number,source_storage_bucket,author_resubmission_parent_id')
    .eq('lineage_id', parent.data.lineage_id).eq('contributor_id', viewer.userId).is('purge_state', null)
    .order('revision_number', { ascending: false, nullsFirst: false }).order('submitted_at', { ascending: false }).limit(1).maybeSingle();
  if (latest.error || !latest.data) throw new PipelineStoreError('The current revision could not be confirmed.', 503);
  const result = z.object({ id: z.uuid(), name: z.string(), status: z.string(), revision_number: z.number().int().nullable(), source_storage_bucket: z.string().nullable(), author_resubmission_parent_id: z.uuid().nullable() }).strict().safeParse(latest.data);
  if (!result.success) throw new PipelineStoreError('The current revision could not be confirmed.', 503);
  const lineage = await db.from('cardforge_pipeline_asset_lineages').select('revision_high_water,registry_asset_id').eq('id', parent.data.lineage_id).maybeSingle();
  if (lineage.error || !lineage.data || typeof lineage.data.revision_high_water !== 'number') throw new PipelineStoreError('The current lineage could not be confirmed.', 503);
  let publishedRevision: { id: string; name: string; revisionNumber: number | null } | null = null;
  if (lineage.data.registry_asset_id) {
    const registry = await db.from('cardforge_asset_registry').select('contributor_submission_id,status').eq('asset_id', lineage.data.registry_asset_id).maybeSingle();
    if (registry.error || !registry.data) throw new PipelineStoreError('The current published revision could not be confirmed.', 503);
    if (registry.data.status === 'published' && registry.data.contributor_submission_id) {
      try {
        const visible = await readVisiblePipelineRevisionForViewer(registry.data.contributor_submission_id, viewer);
        if (visible.lineage_id !== parent.data.lineage_id) throw new PipelineStoreError('The current published revision could not be confirmed.', 503);
        publishedRevision = { id: visible.id, name: visible.name, revisionNumber: visible.revision_number };
      } catch (error) {
        if (!(error instanceof PipelineStoreError) || ![403, 404].includes(error.status)) throw error;
      }
    }
  }
  return { ...result.data, hasNewerRevision: lineage.data.revision_high_water > (result.data.revision_number ?? 1), publishedRevision };

}

/** Fence an unreserved request, or observe the exact existing commitment. */
export async function fenceContributorMediaCorrectionAttempt(actorUserId: string, input: unknown) {
  const parsed = mediaCorrectionUploadInput.safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Pipeline storage is unavailable.', 503);
  const { data: parent, error } = await db.from('cardforge_contributor_asset_submissions')
    .select('id,contributor_id,asset_type,requested_studio_destination').eq('id', parsed.data.parentSubmissionId).maybeSingle();
  if (error) throw new PipelineStoreError('The exact reviewed revision is unavailable.', 503);
  if (!parent || parent.contributor_id !== viewer.userId) throw new PipelineStoreError('This exact authorized revision was not found.', 404);
  const descriptor = validatePipelineUploadDescriptor({ assetType: parent.asset_type, studioDestination: parent.requested_studio_destination,
    fileName: parsed.data.fileName, fileSizeBytes: parsed.data.fileSizeBytes, mimeType: parsed.data.mimeType, maxFileSizeMb: PIPELINE_UPLOAD_HARD_MAX_MB });
  const value = await runPipelineUploadCommand('cardforge_fence_unreserved_media_correction', { p_actor: viewer.userId,
    p_attempt_id: parsed.data.attemptId, p_parent_id: parent.id, p_reviewed_at: parsed.data.reviewedAt,
    p_parent_version: parsed.data.parentContentVersion, p_descriptor: uploadIdentity(descriptor), p_expected_sha256: parsed.data.fileSha256 });
  const receipt = z.object({ state: z.enum(['pending','uploaded','owned','cleanup_pending','discarded']), submissionId: z.uuid().nullable() }).strict().safeParse(value);
  if (!receipt.success || (receipt.data.state === 'owned' ? receipt.data.submissionId !== parsed.data.attemptId : receipt.data.submissionId !== null))
    throw new PipelineStoreError('The exact correction receipt could not be confirmed.', 503);
  return receipt.data;
}

/** Claim the existing upload cleanup before deleting; uncertain deletion is never replayed. */
export async function discardContributorMediaCorrectionUpload(actorUserId: string, input: unknown) {
  const parsed = z.object({ parentSubmissionId: z.uuid(), attemptId: z.uuid() }).strict().safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const claim = await runPipelineUploadCommand('cardforge_claim_media_correction_cleanup', {
    p_actor: viewer.userId, p_parent_id: parsed.data.parentSubmissionId, p_attempt_id: parsed.data.attemptId,
  }) as { token?: unknown; storagePath?: unknown };
  if (!isPipelineUploadToken(claim.token) || typeof claim.storagePath !== 'string'
    || !new RegExp(`^pipeline-revision-v1/${parsed.data.attemptId}/source\\.(png|jpg|webp|cfsvg|woff2?|ttf|otf|cardforge)$`, 'u').test(claim.storagePath)) {
    throw new PipelineStoreError('The exact cleanup claim could not be confirmed. No deletion was attempted.', 503);
  }
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Cleanup is unconfirmed. Retain the exact attempt.', 503);
  const removed = await db.storage.from(PIPELINE_CORRECTION_STORAGE_BUCKET).remove([claim.storagePath]).catch(() => ({ error: true }));
  if (removed.error) throw new PipelineStoreError('Cleanup is unconfirmed. Retain the exact attempt and do not repeat deletion.', 503);
  const done = await runPipelineUploadCommand('cardforge_finalize_media_correction_cleanup', { p_attempt_id: parsed.data.attemptId, p_token: claim.token });
  if (done !== true) throw new PipelineStoreError('Cleanup is unconfirmed. Retain the exact attempt.', 503);
  return { discarded: true };
}

/** Reserve one exact private correction source using the existing upload authority.
 * An observed object is never overwritten; the caller must reconcile its bytes. */
export async function prepareContributorMediaCorrectionUpload(actorUserId: string, input: unknown) {
  const parsed = mediaCorrectionUploadInput.safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Pipeline storage is unavailable.', 503);
  const { data: parent, error } = await db.from('cardforge_contributor_asset_submissions')
    .select('id,contributor_id,asset_type,requested_studio_destination').eq('id', parsed.data.parentSubmissionId).maybeSingle();
  if (error) throw new PipelineStoreError('The exact reviewed revision is unavailable.', 503);
  if (!parent || parent.contributor_id !== viewer.userId) throw new PipelineStoreError('This exact authorized revision was not found.', 404);
  const summary = await getPipelineContributorSummary(viewer.userId);
  const descriptor = validatePipelineUploadDescriptor({ assetType: parent.asset_type,
    studioDestination: parent.requested_studio_destination, fileName: parsed.data.fileName,
    fileSizeBytes: parsed.data.fileSizeBytes, mimeType: parsed.data.mimeType,
    maxFileSizeMb: summary.maxSubmissionFileSizeMb });
  const reserved = await runPipelineUploadCommand('cardforge_reserve_pipeline_media_correction_upload', {
    p_actor: viewer.userId, p_attempt_id: parsed.data.attemptId, p_parent_id: parent.id,
    p_reviewed_at: parsed.data.reviewedAt, p_parent_version: parsed.data.parentContentVersion,
    p_descriptor: uploadIdentity(descriptor), p_expected_sha256: parsed.data.fileSha256,
  }) as { storagePath?: unknown; lineageId?: unknown; objectExists?: unknown };
  const extension = descriptor.extension === 'svg' ? 'cfsvg' : descriptor.extension;
  const expectedPath = `pipeline-revision-v1/${parsed.data.attemptId}/source.${extension}`;
  if (reserved.storagePath !== expectedPath || !isPipelineUploadToken(reserved.lineageId)
    || typeof reserved.objectExists !== 'boolean') {
    throw new PipelineStoreError('The exact correction upload receipt could not be verified.', 503);
  }
  if (reserved.objectExists) return { storagePath: expectedPath, lineageId: reserved.lineageId,
    objectExists: true as const, signedUrl: null };
  const { data, error: uploadError } = await db.storage.from(PIPELINE_CORRECTION_STORAGE_BUCKET)
    .createSignedUploadUrl(expectedPath, { upsert: false });
  if (uploadError || !data?.signedUrl) throw new PipelineStoreError('The private upload could not be prepared. Keep the exact attempt for retry.', 503);
  return { storagePath: expectedPath, lineageId: reserved.lineageId, objectExists: false as const, signedUrl: data.signedUrl };
}

/** Validate the exact private object before atomically retaining its parent and creating a draft. */
export async function createContributorMediaCorrectionDraft(actorUserId: string, input: unknown) {
  const parsed = z.object({ attemptId: z.uuid(), parentSubmissionId: z.uuid().optional() }).strict().safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Pipeline storage is unavailable.', 503);
  const { data: attempt, error } = await db.from('cardforge_pipeline_revision_uploads')
    .select('id,contributor_id,parent_submission_id,storage_path,descriptor,expected_sha256').eq('id', parsed.data.attemptId)
    .eq('contributor_id', viewer.userId).maybeSingle();
  if (error) throw new PipelineStoreError('The exact upload receipt is unavailable; retain the attempt.', 503);
  if (!attempt || attempt.contributor_id !== viewer.userId
    || parsed.data.parentSubmissionId && attempt.parent_submission_id !== parsed.data.parentSubmissionId) throw new PipelineStoreError('The exact upload was not found.', 404);
  const { data: parent, error: parentError } = await db.from('cardforge_contributor_asset_submissions')
    .select('id,contributor_id,asset_type,requested_studio_destination').eq('id', attempt.parent_submission_id).maybeSingle();
  if (parentError) throw new PipelineStoreError('The exact reviewed revision is unavailable.', 503);
  if (!parent || parent.contributor_id !== viewer.userId || !attempt.descriptor || typeof attempt.descriptor !== 'object') {
    throw new PipelineStoreError('The exact upload identity could not be confirmed.', 409);
  }
  const stored = attempt.descriptor as Record<string, unknown>;
  const summary = await getPipelineContributorSummary(viewer.userId);
  const descriptor = validatePipelineUploadDescriptor({ assetType: parent.asset_type, studioDestination: parent.requested_studio_destination,
    fileName: stored.fileName, fileSizeBytes: stored.fileSizeBytes, mimeType: stored.mimeType, maxFileSizeMb: summary.maxSubmissionFileSizeMb });
  const identity = uploadIdentity(descriptor);
  if (Object.keys(stored).length !== Object.keys(identity).length
    || Object.entries(identity).some(([key, value]) => stored[key] !== value)
    || attempt.storage_path !== `pipeline-revision-v1/${parsed.data.attemptId}/source.${identity.transportExtension}`) {
    throw new PipelineStoreError('The exact upload identity could not be confirmed.', 409);
  }
  const { data: blob, error: downloadError } = await db.storage.from(PIPELINE_CORRECTION_STORAGE_BUCKET).download(attempt.storage_path);
  if (downloadError || !blob) throw new PipelineStoreError('The private upload is incomplete or unavailable. Keep the exact attempt for retry.', 503);
  if (blob.size !== descriptor.fileSizeBytes) throw new PipelineStoreError('The private upload size does not match the reservation.', 409);
  if (descriptor.assetType === 'sets') await assertUploadedSetPackage(blob);
  else await validateUploadedAssetBytes(descriptor, blob);
  const digest = createHash('sha256').update(Buffer.from(await blob.arrayBuffer())).digest('hex');
  if (digest !== attempt.expected_sha256) throw new PipelineStoreError('The uploaded bytes do not match the saved correction attempt.', 409);
  const candidateId = await runPipelineUploadCommand('cardforge_create_media_author_revision_draft', {
    p_actor: viewer.userId, p_attempt_id: parsed.data.attemptId, p_source_sha256: digest,
  });
  if (candidateId !== parsed.data.attemptId) throw new PipelineStoreError('The exact draft receipt could not be confirmed.', 503);
  return { submissionId: candidateId, sourceSha256: digest };
}

/** Resubmission revalidates source bytes and the native transaction rechecks the retained parent. */
export async function submitContributorMediaCorrectionDraft(actorUserId: string, input: unknown) {
  const parsed = contributorDraftExactInput.safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, 'assets.submit');
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Pipeline is unavailable.', 503);
  const { data: draft, error } = await db.from('cardforge_contributor_asset_submissions')
    .select('id,contributor_id,status,source_storage_bucket').eq('id', parsed.data.submissionId).maybeSingle();
  if (error) throw new PipelineStoreError('The exact draft is unavailable.', 503);
  if (!draft || draft.contributor_id !== viewer.userId || draft.source_storage_bucket !== PIPELINE_CORRECTION_STORAGE_BUCKET) {
    throw new PipelineStoreError('The exact authorized draft was not found.', 404);
  }
  if (draft.status === 'draft') {
    const summary = await getPipelineContributorSummary(viewer.userId);
    if (summary.remainingSubmissions <= 0) throw new PipelineStoreError('Your monthly submission allowance is exhausted.', 409);
  }
  await createContributorMediaCorrectionDraft(actorUserId, { attemptId: parsed.data.submissionId });
  const result = await runPipelineUploadCommand('cardforge_submit_media_author_revision_draft', {
    p_actor: viewer.userId, p_submission_id: parsed.data.submissionId,
  });
  if (result !== parsed.data.submissionId) throw new PipelineStoreError('The exact submission receipt could not be confirmed.', 503);
  const warnings: string[] = [];
  try { if (!revalidateCardForgeCatalog()) warnings.push('Catalog refresh is incomplete.'); }
  catch { warnings.push('Catalog refresh is incomplete.'); }
  return { submissionId: result, submitted: true, warnings };
}
export async function getContributorReviewFeedback(actorUserId: string, input: unknown) {
  const parsed = contributorDraftExactInput.safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId);
  requireScope(viewer);
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Review feedback is unavailable.', 503);
  const { data: row, error } = await db.from('cardforge_contributor_asset_submissions')
    .select('id,lineage_id,revision_number,contributor_id,asset_type,status,trashed_at,published_at,owner_status_override,target_registry_asset_id,editorial_review_status,author_review_note,author_review_history,editorial_reviewed_at,purge_state')
    .eq('id', parsed.data.submissionId).maybeSingle();
  if (error) throw new PipelineStoreError('Review feedback is unavailable.', 503);
  if (!row || row.id !== parsed.data.submissionId || row.purge_state || (!viewer.isOwner && row.contributor_id !== viewer.userId)) {
    throw new PipelineStoreError('This exact authorized revision was not found; no sibling was substituted.', 404);
  }
  const history = row.author_review_history;
  if (history != null && (typeof history !== 'object' || Array.isArray(history))) {
    throw new PipelineStoreError('Exact review feedback could not be verified.', 503);
  }
  const reviewStatus = history ? history.reviewStatus : row.editorial_review_status ?? 'pending';
  let revisionBase = null;
  let mediaRevisionBase = null;
  if (row.asset_type === 'templates' && ['submitted', 'voting', 'publish_candidate'].includes(row.status)
    && !row.trashed_at && !row.published_at && !row.owner_status_override
    && !history && row.editorial_review_status === 'revise' && row.editorial_reviewed_at && row.target_registry_asset_id) {
    const version = await db.rpc('cardforge_media_parent_content_version', { p_submission_id: row.id });
    if (version.error || typeof version.data !== 'string') throw new PipelineStoreError('The exact reviewed revision is unavailable.', 503);
    revisionBase = { parentSubmissionId: row.id, assetId: row.target_registry_asset_id,
      reviewedAt: row.editorial_reviewed_at, parentContentVersion: version.data };
  }
  if (hasContributionScope(viewer.contribution.scopes, 'assets.submit') && isContributorUploadAssetType(row.asset_type) && ['submitted', 'voting', 'publish_candidate'].includes(row.status)
    && !row.trashed_at && !row.published_at && !row.owner_status_override
    && !history && row.editorial_review_status === 'revise' && row.editorial_reviewed_at && row.lineage_id) {
    const version = await db.rpc('cardforge_media_parent_content_version', { p_submission_id: row.id });
    if (version.error || typeof version.data !== 'string') throw new PipelineStoreError('The exact reviewed revision is unavailable.', 503);
    mediaRevisionBase = { parentSubmissionId: row.id, reviewedAt: row.editorial_reviewed_at, parentContentVersion: version.data };
  }
  const result = contributorReviewFeedback.safeParse({ submissionId: row.id, lineageId: row.lineage_id ?? null,
    revisionNumber: row.revision_number ?? null, reviewStatus,
    authorNote: history ? history.authorNote : reviewStatus === 'pending' ? null : row.author_review_note || null,
    reviewedAt: history ? history.reviewedAt : row.editorial_reviewed_at ?? null, revisionBase, ...(mediaRevisionBase ? { mediaRevisionBase } : {}) });
  if (!result.success) throw new PipelineStoreError('Exact review feedback could not be verified.', 503);
  return result.data;
}
function requireScope(viewer: Viewer, scope?: 'assets.submit' | 'library.submit') {
  if (!viewer.contribution.active || (scope ? !hasContributionScope(viewer.contribution.scopes, scope) : !hasContributionScope(viewer.contribution.scopes, 'assets.submit') && !hasContributionScope(viewer.contribution.scopes, 'library.submit'))) {
    throw new PipelineStoreError('Your active Contributor profile does not permit this draft action.', 403);
  }
}
async function snapshot(submissionId: string, viewer: Viewer) {
  const db = getSupabaseServerClient(); if (!db) throw new PipelineStoreError('Pipeline is unavailable.', 503);
  const query = db.from('cardforge_contributor_asset_submissions').select('id,contributor_id,lineage_id,revision_number,asset_type,status,name,description,preview_url,source_notes,specialty_tags,use_case_tags,semantic_role,visual_family,variant_kind,variant_label,compatibility_tags,requested_studio_destination,media_presentation,editorial_review_status,editorial_reviewed_at,author_resubmission_parent_id,template_review_context').eq('id', submissionId);
  if (!viewer.isOwner) query.eq('contributor_id', viewer.userId);
  const { data: row, error } = await query.maybeSingle();
  if (error) throw new PipelineStoreError('Exact Contributor draft is unavailable.', 503);
  if (!row || row.id !== submissionId || (!viewer.isOwner && row.contributor_id !== viewer.userId)) throw new PipelineStoreError('This exact authorized draft was not found; no sibling was substituted.', 404);
  const governedDraft = row.author_resubmission_parent_id != null && row.template_review_context != null;
  const canSaveMetadata = !governedDraft && hasContributionScope(viewer.contribution.scopes, 'assets.submit') && !['published', 'rejected'].includes(row.status) && row.media_presentation == null && row.editorial_review_status === 'pending' && row.editorial_reviewed_at == null;
  const canFinalize = hasContributionScope(viewer.contribution.scopes, 'library.submit') && row.contributor_id === viewer.userId && row.status === 'draft' && row.asset_type === 'templates';
  const parsed = contributorDraftSnapshot.safeParse({ submissionId: row.id, contributorId: row.contributor_id, lineageId: row.lineage_id ?? null, revisionNumber: row.revision_number ?? null, assetType: row.asset_type, status: row.status,
    metadata: { name: row.name, description: row.description ?? '', previewUrl: row.preview_url ?? '', sourceNotes: row.source_notes ?? '', specialtyTags: row.specialty_tags ?? [], useCaseTags: row.use_case_tags ?? [],
      ...(row.semantic_role ? { semanticRole: row.semantic_role } : {}), ...(row.visual_family ? { visualFamily: row.visual_family } : {}), ...(row.variant_kind ? { variantKind: row.variant_kind } : {}), ...(row.variant_label ? { variantLabel: row.variant_label } : {}), compatibilityTags: row.compatibility_tags ?? [], ...(row.requested_studio_destination ? { requestedStudioDestination: row.requested_studio_destination } : {}) },
    canSaveMetadata, canFinalize, unavailableReason: canSaveMetadata || canFinalize ? null : 'This exact revision cannot be edited here. Reviewed work must continue as a new revision.' });
  if (!parsed.success) throw new PipelineStoreError('Exact Contributor metadata could not be verified.', 503);
  return parsed.data;
}
export async function getContributorPipelineDraft(actorUserId: string, input: unknown) {
  const parsed = contributorDraftExactInput.safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer);
  return snapshot(parsed.data.submissionId, viewer);
}
async function change(actorUserId: string, input: unknown, finalize: boolean) {
  const parsed = contributorDraftWriteInput.safeParse(input); if (!parsed.success) throw invalid();
  const viewer = await resolvePipelineAgentViewer(actorUserId); requireScope(viewer, finalize ? 'library.submit' : 'assets.submit');
  // Exact private read and eligibility precede any write; native owners recheck at mutation.
  const before = await snapshot(parsed.data.submissionId, viewer);
  if (finalize && before.contributorId !== viewer.userId) throw new PipelineStoreError('Only the original draft owner can submit this Template.', 403);
  if (!(finalize ? before.canFinalize : before.canSaveMetadata)) throw new PipelineStoreError(before.unavailableReason ?? 'This exact action is not permitted for this draft.', 409);
  let receipt: ContributorDraftReceipt;
  try {
    receipt = finalize ? await finalizeContributorTemplatePipelineDraft({ submissionId: before.submissionId, contributorId: viewer.userId, input: parsed.data.metadata })
      : await updatePipelineSubmissionDetails({ submissionId: before.submissionId, contributorId: viewer.userId, input: parsed.data.metadata, allowOwnerEdit: viewer.isOwner });
  } catch (error) {
    if (error instanceof PipelineStoreError && error.status < 500) throw error;
    receipt = { submissionId: before.submissionId, outcome: 'uncertain', metadataCommitted: null, submitted: null, committedMetadataFields: [], warnings: ['The exact write outcome is unconfirmed.'], retryable: false, nextAction: 'read' };
  }
  let value = null;
  if (receipt.metadataCommitted === true || receipt.submitted === true) {
    try { if (!revalidateCardForgeCatalog()) receipt.warnings.push('Catalog refresh is incomplete.'); } catch { receipt.warnings.push('Catalog refresh is incomplete.'); }
  }
  try { value = await snapshot(before.submissionId, viewer); } catch { receipt.warnings.push('Exact metadata readback is unavailable.'); }
  if (receipt.warnings.length || receipt.outcome === 'uncertain' || receipt.outcome === 'metadata_committed_not_submitted') receipt.nextAction = 'read';
  return { snapshot: value, receipt };
}
export const saveContributorPipelineMetadata = (actorUserId: string, input: unknown) => change(actorUserId, input, false);
export const finalizeContributorTemplateSubmission = (actorUserId: string, input: unknown) => change(actorUserId, input, true);
