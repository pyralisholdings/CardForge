import { createHash } from 'node:crypto';

import type {
  PipelineAccessTierOverride,
  PipelineStatus,
  PipelineProgramSettings,
  PipelineVoteValue,
} from '@/features/pipeline/lib/pipelineItems';
import type { StudioAssetDestination, StudioAssetRoutingMode, TCGCardTemplate } from '@/domain/templates';
import type { PipelineEditorialReviewStatus } from './pipelineProgram';
import { getCanonicalOwnerAccountEmail } from '@/domain/entitlements';
import { getUniqueActiveContributorProfileReferenceByEmail } from '@/features/contributor-access/server';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { PipelineRegistryCommandError } from './pipelineRegistryCommandsError';
import { externalizePipelineTemplateAssets } from './pipelineTemplateAssets';
import { prepareManagedRasterTemplateRevision, readManagedRasterAttempt, type ManagedRasterSelection } from './managedRasterAdoption';
import { templateReviewPayload, templateReviewRequestText } from './templateReview';
import { prepareGovernedTemplateReviewPayload, readTemplateReviewBase } from '../server/templateReviewRevision';

export { PipelineRegistryCommandError } from './pipelineRegistryCommandsError';

export interface SetPipelineOwnerOverrideInput {
  submissionId: string;
  ownerStatusOverride?: PipelineStatus | null;
  ownerAccessTierOverride?: PipelineAccessTierOverride | null;
  ownerNote: string;
  ownerContributorId: string;
}

export interface SetPipelineEditorialReviewInput {
  submissionId: string;
  reviewStatus: PipelineEditorialReviewStatus;
  reviewNote: string;
  authorNote: string | null;
  reviewerContributorId: string;
  expectedEvidenceVersion?: number | null;
}

export interface UpsertPipelineRegistryAssetInput {
  assetId: string;
  name: string;
  submissionAssetType: 'templates' | 'elementPresets';
  registryAssetType: 'template' | 'elementPreset';
  url: string;
  previewUrl?: string;
  description: string;
  fileSizeBytes: number;
  sourceMimeType?: string;
  storageBucket?: string | null;
  storagePath?: string | null;
  metadata: Record<string, unknown>;
}

export interface SubmitTemplateRevisionInput {
  template: TCGCardTemplate & { id: string };
  contributorId: string;
  contributorEmail: string | null;
  expectedRevision: number;
  submissionKey: string;
  managedRasterSelection?: ManagedRasterSelection;
}

export interface TemplateRevisionResult {
  id: string;
  status: 'submitted' | 'published';
  baseRevision: number;
  revisionNumber: number;
  assetId: string;
}

export interface TemplatePipelineDraftResult extends Omit<TemplateRevisionResult, 'status'> {
  status: 'draft' | 'submitted';
}

export const createNewSharedTemplateId = ({
  contributorId,
  localTemplateId,
  name,
}: {
  contributorId: string;
  localTemplateId: string;
  name: string;
}): string => {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'template';
  const identity = createHash('sha256')
    .update(`${contributorId}:${localTemplateId}`)
    .digest('hex')
    .slice(0, 12);
  return `community-${slug}-${identity}`;
};

interface TemplatePipelineDraftInput {
  template: TCGCardTemplate & { id: string };
  contributorId: string;
  contributorEmail: string | null;
  submissionKey: string;
  managedRasterSelection?: ManagedRasterSelection;
  revisionBase?: { parentSubmissionId: string; assetId: string; reviewedAt: string; parentContentVersion: string };
}

export interface PurgePipelineSubmissionInput {
  submissionId: string;
  confirmationName: string;
}

export type ContributorPipelineLifecycleAction = 'withdraw' | 'retire';

export interface ContributorPipelineLifecycleResult {
  submissionId: string;
  lineageId: string | null;
  lifecycleState: 'withdrawn' | 'retired';
  existingInstalledCopiesRemainUsable: true;
}

export interface UpdatePipelineAssetStudioRoutingInput {
  assetId: string;
  mode: StudioAssetRoutingMode;
  destinations: StudioAssetDestination[];
  sortOrder: number;
  featured: boolean;
}

const requireSupabase = () => {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    throw new PipelineRegistryCommandError('Pipeline database is not configured yet.', 503);
  }
  return supabase;
};

const throwIfPublicationBusy = (errorMessage?: string, errorCode?: string): void => {
  if (errorCode === '55P03' || errorMessage?.includes('pipeline_media_unavailable') || errorMessage?.includes('pipeline_publication_unavailable')) {
    throw new PipelineRegistryCommandError('The shared library is being updated. Try this action again.', 503, 'pipeline_publication_unavailable');
  }
};

const throwIfMediaRevisionFailure = (errorMessage?: string): void => {
  if (errorMessage?.includes('style_review_required')) {
    throw new PipelineRegistryCommandError('This style already exists. Create a same-lineage Owner review candidate instead of overwriting published content.', 409);
  }
  if (errorMessage?.includes('style_review_conflict') || errorMessage?.includes('template_review_conflict')) {
    throw new PipelineRegistryCommandError('The exact published source or review history changed. Reload and review a new candidate.', 409);
  }
  if (errorMessage?.includes('template_review_editorial_required')) {
    throw new PipelineRegistryCommandError('Approve this exact correction separately before publishing. Publication cannot approve it as a side effect.', 409);
  }
  if (errorMessage?.includes('pipeline_media_editorial_review_required')) {
    throw new PipelineRegistryCommandError('Review and approve this exact media revision separately before publishing it. Publish cannot approve it as a side effect.', 409);
  }
  if (errorMessage?.includes('pipeline_media_conflict') || errorMessage?.includes('pipeline_media_not_permitted')) {
    throw new PipelineRegistryCommandError('The published parent, source, classification or presentation changed. Reload and review a new exact candidate before publishing.', 409);
  }
};

const throwRegistryCommandError = (message: string, errorMessage?: string): never => {
  throwIfPublicationBusy(errorMessage);
  throwIfMediaRevisionFailure(errorMessage);
  const status = errorMessage?.includes('pipeline_asset_not_found') ? 404 : 500;
  throw new PipelineRegistryCommandError(
    status === 404 ? 'The shared library asset was not found.' : message,
    status,
  );
};

const throwTemplateRevisionError = (errorMessage?: string): never => {
  throwIfPublicationBusy(errorMessage);
  if (errorMessage?.includes('template_review_unavailable') || errorMessage?.includes('could not obtain lock')) {
    throw new PipelineRegistryCommandError('The reviewed revision is busy. Read this exact attempt before retrying.', 503);
  }
  if (errorMessage?.includes('template_author_revision_live_lineage_unsupported')) {
    throw new PipelineRegistryCommandError('This live-lineage review requires its existing governed revision path.', 409);
  }
  if (errorMessage?.includes('template_author_revision_not_found')) throw new PipelineRegistryCommandError('The exact author revision was not found.', 404);
  if (errorMessage?.includes('template_author_revision_conflict')) throw new PipelineRegistryCommandError('The reviewed revision or this attempt changed. Read the exact review again; your saved work is unchanged.', 409);
  if (errorMessage?.includes('template_review_conflict')) throw new PipelineRegistryCommandError('The published Template changed. Review its current revision before continuing; your saved work is unchanged.', 409);
  if (errorMessage?.includes('template_author_revision_invalid')) throw new PipelineRegistryCommandError('Provide the exact reviewed Template revision and a valid attempt.', 400);
  if (errorMessage?.includes('reviewed_revision_immutable')) {
    throw new PipelineRegistryCommandError('This revision has been reviewed. Continue your changes as a new revision.', 409);
  }
  if (errorMessage?.includes('contributor_asset_not_found')) {
    throw new PipelineRegistryCommandError('The Template Pipeline draft was not found.', 404);
  }
  if (errorMessage?.includes('template_draft_owner_required')) {
    throw new PipelineRegistryCommandError('Only the Contributor who created this draft can submit it.', 403);
  }
  if (errorMessage?.includes('template_asset_exists')) {
    throw new PipelineRegistryCommandError('This Template already exists in the shared library. Open it as a revision instead.', 409);
  }
  if (errorMessage?.includes('template_draft_not_editable')) {
    throw new PipelineRegistryCommandError('This Template is no longer an editable Pipeline draft.', 409);
  }
  if (errorMessage?.includes('template_draft_details_required')) {
    throw new PipelineRegistryCommandError('Confirm the description, source rights, specialties, use case, and Studio placement before submitting.', 400);
  }
  if (errorMessage?.includes('invalid_template_pipeline_draft')) {
    throw new PipelineRegistryCommandError('The Template Pipeline draft is incomplete or invalid.', 400);
  }
  if (errorMessage?.includes('pipeline_asset_deleted_by_owner')) {
    throw new PipelineRegistryCommandError(
      'This shared template was permanently deleted by the owner and cannot accept new revisions.',
      409,
    );
  }
  if (errorMessage?.includes('contributor_asset_lineage_purge_pending')) {
    throw new PipelineRegistryCommandError(
      'This Pipeline object is being permanently deleted and can no longer be changed.',
      409,
    );
  }
  if (errorMessage?.includes('template_revision_conflict')) {
    throw new PipelineRegistryCommandError(
      'This base card design changed after you opened it. Reload the shared library, review the latest version, and submit again.',
      409,
    );
  }
  if (errorMessage?.includes('invalid_template_revision')) {
    throw new PipelineRegistryCommandError('The template revision is incomplete or invalid.', 400);
  }
  throw new PipelineRegistryCommandError('Unable to submit the template revision.', 500);
};

const throwEditorialReviewError = (errorMessage?: string, errorCode?: string): never => {
  throwIfPublicationBusy(errorMessage, errorCode);
  throwIfMediaRevisionFailure(errorMessage);
  if (errorMessage?.includes('pipeline_correction_incompatible')) {
    throw new PipelineRegistryCommandError('The replacement cannot preserve one or more inherited fields. Inspect the exact source-evidence panel before approval.', 409);
  }
  if (errorMessage?.includes('contributor_asset_not_found')) {
    throw new PipelineRegistryCommandError('Pipeline revision was not found.', 404);
  }
  if (errorMessage?.includes('invalid_editorial_review_status')) {
    throw new PipelineRegistryCommandError('Choose a supported editorial review outcome.', 400);
  }
  if (errorMessage?.includes('editorial_review_reason_required')) {
    throw new PipelineRegistryCommandError('Add an editorial review reason before recording this decision.', 400);
  }
  if (errorMessage?.includes('author_review_note_too_long')) {
    throw new PipelineRegistryCommandError('The note to the author must be at most 600 characters.', 400);
  }
  if (errorMessage?.includes('editorial_review_live_requires_quarantine')) {
    throw new PipelineRegistryCommandError('Live content must be quarantined or retired when it needs correction; “needs revision” is for unpublished candidates.', 409);
  }
  if (errorMessage?.includes('editorial_review_evidence_conflict')) {
    throw new PipelineRegistryCommandError('Source evidence changed or was not read. Inspect the current evidence before approving this exact revision.', 409);
  }
  if (errorMessage?.includes('editorial_review_source_notes_required')) {
    throw new PipelineRegistryCommandError('Supply provenance and publication-rights evidence before approval. Correction candidates use Record source evidence; inherited creator notes remain unchanged.', 400);
  }
  if (errorMessage?.includes('editorial_review_preview_required')) {
    throw new PipelineRegistryCommandError('Add current preview evidence before approving this revision.', 400);
  }
  if (errorMessage?.includes('editorial_review_classification_required')) {
    throw new PipelineRegistryCommandError('Complete the revision classification before approving it.', 400);
  }
  throw new PipelineRegistryCommandError('Unable to save this editorial review decision.', 500);
};

const throwPipelinePurgeError = (errorMessage?: string): never => {
  if (errorMessage?.includes('contributor_asset_not_found')) {
    throw new PipelineRegistryCommandError('Pipeline submission was not found.', 404);
  }
  if (errorMessage?.includes('contributor_asset_purge_confirmation_mismatch')) {
    throw new PipelineRegistryCommandError('Type the exact asset name to confirm permanent deletion.', 400);
  }
  if (errorMessage?.includes('contributor_asset_purge_identity_conflict')) {
    throw new PipelineRegistryCommandError(
      'The deletion identity changed. Refresh the Library before trying again; no files were removed by this attempt.',
      409,
    );
  }
  if (errorMessage?.includes('contributor_asset_storage_reference_incomplete')) {
    throw new PipelineRegistryCommandError(
      'This asset has an incomplete storage reference. Repair it before permanent deletion.',
      409,
    );
  }
  throw new PipelineRegistryCommandError('Unable to permanently delete this Pipeline.', 500);
};

const throwContributorLifecycleError = (errorMessage?: string): never => {
  throwIfPublicationBusy(errorMessage);
  if (errorMessage?.includes('contributor_asset_not_found')) {
    throw new PipelineRegistryCommandError('Pipeline revision was not found.', 404);
  }
  if (errorMessage?.includes('contributor_asset_owner_required')) {
    throw new PipelineRegistryCommandError('Only the Contributor who owns this revision can change its lifecycle.', 403);
  }
  if (errorMessage?.includes('contributor_asset_not_withdrawable')) {
    throw new PipelineRegistryCommandError('Only an active unpublished candidate can be withdrawn.', 409);
  }
  if (errorMessage?.includes('contributor_asset_not_retirable')) {
    throw new PipelineRegistryCommandError('Only the exact published revision can be retired.', 409);
  }
  throw new PipelineRegistryCommandError('Unable to change this Pipeline revision lifecycle.', 500);
};

const loadTemplatePipelineResult = async (
  submissionId: string,
  expectedStatus: 'draft' | 'submitted',
): Promise<TemplatePipelineDraftResult> => {
  const supabase = requireSupabase();
  const { data: rows, error } = await supabase
    .from('cardforge_contributor_asset_submissions')
    .select('id,status,base_revision_number,revision_number,target_registry_asset_id')
    .eq('id', submissionId)
    .limit(1);
  if (error || !rows?.[0]) {
    throw new PipelineRegistryCommandError(
      `The Pipeline ${expectedStatus} was saved, but its confirmation could not be loaded. Retry the same action to confirm it safely.`,
      503,
    );
  }
  const row = rows[0] as {
    id: string;
    status: string;
    base_revision_number: number;
    revision_number: number;
    target_registry_asset_id: string;
  };
  if (row.status !== expectedStatus) {
    throw new PipelineRegistryCommandError(`The Template is no longer an editable Pipeline ${expectedStatus}.`, 409);
  }
  return {
    id: row.id,
    status: expectedStatus,
    baseRevision: row.base_revision_number,
    revisionNumber: row.revision_number,
    assetId: row.target_registry_asset_id,
  };
};

/** Exact-base Review drafts must retain their own reviewed-base command path. */
export function assertTemplatePipelineDraftContext(template: TCGCardTemplate, hasAuthorRevision = false): void {
  if (template.templatePipelineContext && !hasAuthorRevision) throw new PipelineRegistryCommandError(
    'This is an exact-base Review draft. Continue through its existing Review submission; managed adoption and new-draft handoff are unsupported for this draft.',
    409, 'managed_raster_review_unsupported',
  );
}

/** Read-only recovery of the original managed request; never revalidates current artwork. */
export async function readTemplatePipelineDraftAttempt(input: TemplatePipelineDraftInput): Promise<string | null> {
  assertTemplatePipelineDraftContext(input.template, Boolean(input.revisionBase));
  if (input.revisionBase) {
    const { data, error } = await requireSupabase().rpc('cardforge_read_template_author_revision_attempt', {
      p_parent_submission_id: input.revisionBase.parentSubmissionId, p_actor_id: input.contributorId,
      p_submission_key: input.submissionKey, p_request_fingerprint: authorRevisionFingerprint(input),
    });
    if (error) throwTemplateRevisionError(error.message);
    return data == null ? null : String(data);
  }
  if (!input.managedRasterSelection) throw new PipelineRegistryCommandError('An exact managed adoption attempt is required.', 400);
  return (await readManagedRasterAttempt(templateReviewPayload(input.template), input.managedRasterSelection,
    input.contributorId, input.contributorEmail, input.submissionKey, 'draft', 0)).submissionId;
}

function authorRevisionFingerprint(input: TemplatePipelineDraftInput): string {
  const base = input.revisionBase;
  if (!base || input.template.id !== base.assetId || input.managedRasterSelection) throw new PipelineRegistryCommandError('Choose one exact reviewed Template revision.', 400);
  return createHash('sha256').update(JSON.stringify([input.contributorId, templateReviewRequestText(input.template),
    base.parentSubmissionId, base.assetId, base.reviewedAt, base.parentContentVersion])).digest('hex');
}

/** A live correction preserves its existing sources; a failed lookup is not absence. */
export async function readAuthorRevisionPublishedBase(assetId: string): Promise<Awaited<ReturnType<typeof readTemplateReviewBase>>['expectedBase'] | null> {
  const registry = await requireSupabase().from('cardforge_asset_registry').select('asset_id').eq('asset_id', assetId).maybeSingle();
  if (registry.error) throw new PipelineRegistryCommandError('The published Template could not be verified. Your saved work is unchanged.', 503);
  return registry.data ? (await readTemplateReviewBase(assetId)).expectedBase : null;
}

export async function readAuthorRevisionAttemptKind(parentSubmissionId: string, contributorId: string, submissionKey: string): Promise<'ordinary' | 'governed' | null> {
  const { data, error } = await requireSupabase().rpc('cardforge_read_template_author_revision_attempt_kind', {
    p_parent_submission_id: parentSubmissionId, p_actor_id: contributorId, p_submission_key: submissionKey,
  });
  if (error) throwTemplateRevisionError(error.message);
  if (data === null || data === 'ordinary' || data === 'governed') return data;
  throw new PipelineRegistryCommandError('The exact attempt could not be verified. Read it again before any further write.', 503);
}

export const createTemplatePipelineDraft = async ({
  template,
  contributorId,
  contributorEmail,
  submissionKey,
  managedRasterSelection,
  revisionBase,
}: TemplatePipelineDraftInput): Promise<TemplatePipelineDraftResult> => {
  assertTemplatePipelineDraftContext(template, Boolean(revisionBase));
  const supabase = requireSupabase();
  const source = templateReviewPayload(template);
  if (revisionBase && managedRasterSelection) throw new PipelineRegistryCommandError('This revision cannot adopt a new managed raster through this handoff.', 409);
  const revisionInput = { template, contributorId, contributorEmail, submissionKey, managedRasterSelection, revisionBase };
  if (revisionBase) {
    const existing = await readTemplatePipelineDraftAttempt(revisionInput);
    if (existing) return loadTemplatePipelineResult(existing, 'draft');
  }
  const attempt = managedRasterSelection
    ? await readManagedRasterAttempt(source, managedRasterSelection, contributorId, contributorEmail, submissionKey, 'draft', 0)
    : null;
  if (attempt?.submissionId) return loadTemplatePipelineResult(attempt.submissionId, 'draft');
  const prepared = managedRasterSelection
    ? await prepareManagedRasterTemplateRevision(source as TCGCardTemplate & { id: string }, managedRasterSelection)
    : null;
  let publishedBase: Awaited<ReturnType<typeof readTemplateReviewBase>>['expectedBase'] | null = null;
  let storedTemplate: TCGCardTemplate;
  if (revisionBase) {
    publishedBase = await readAuthorRevisionPublishedBase(revisionBase.assetId);
    if (publishedBase) {
      storedTemplate = await prepareGovernedTemplateReviewPayload(template, publishedBase);
    } else storedTemplate = await externalizePipelineTemplateAssets(source);
  } else storedTemplate = await externalizePipelineTemplateAssets(prepared?.template ?? source);
  if (revisionBase) {
    if (storedTemplate.id !== revisionBase.assetId) throw new PipelineRegistryCommandError('The exact reviewed Template does not match this handoff.', 409);
    const { data, error } = await supabase.rpc('cardforge_create_template_author_revision_draft', {
      p_parent_submission_id: revisionBase.parentSubmissionId, p_expected_reviewed_at: revisionBase.reviewedAt,
      p_expected_parent_version: revisionBase.parentContentVersion, p_actor_id: contributorId,
      p_actor_email: contributorEmail ?? '', p_name: storedTemplate.name, p_template_payload: publishedBase ? storedTemplate : {
        ...storedTemplate, templateSource: 'default', templateLibrarySource: 'pipeline', templateRegistryStatus: 'draft',
      }, p_submission_key: submissionKey, p_published_base: publishedBase,
      p_request_fingerprint: authorRevisionFingerprint(revisionInput),
    });
    if (error || !data) throwTemplateRevisionError(error?.message);
    return loadTemplatePipelineResult(String(data), 'draft');
  }
  const { data: submissionId, error } = await supabase.rpc(
    prepared ? 'cardforge_author_template_managed_raster' : 'cardforge_create_template_pipeline_draft', {
    ...(prepared ? { p_kind: 'draft', p_description: '' , p_expected_revision: 0, p_adoption: { ...prepared.adoption, requestFingerprint: attempt!.requestFingerprint } } : {}),
    p_asset_id: storedTemplate.id,
    p_name: storedTemplate.name,
    p_contributor_id: contributorId,
    p_contributor_email: contributorEmail ?? '',
    p_template_payload: {
      ...storedTemplate,
      templateSource: 'default',
      templateLibrarySource: 'pipeline',
      templateRegistryStatus: 'draft',
    },
    p_submission_key: submissionKey,
  });
  if (error || !submissionId) throwTemplateRevisionError(error?.message);
  return loadTemplatePipelineResult(String(submissionId), 'draft');
};

export const commitTemplatePipelineDraft = async ({
  submissionId,
  contributorId,
  name,
  description,
  previewUrl,
  sourceNotes,
  specialtyTags,
  useCaseTags,
  requestedStudioDestination,
}: {
  submissionId: string;
  contributorId: string;
  name: string;
  description: string;
  previewUrl: string;
  sourceNotes: string;
  specialtyTags: string[];
  useCaseTags: string[];
  requestedStudioDestination: string;
}): Promise<string> => {
  const supabase = requireSupabase();
  const { data: resultId, error } = await supabase.rpc('cardforge_submit_template_pipeline_draft_checked', {
    p_submission_id: submissionId,
    p_contributor_id: contributorId,
    p_name: name,
    p_description: description,
    p_preview_url: previewUrl,
    p_source_notes: sourceNotes,
    p_specialty_tags: specialtyTags,
    p_use_case_tags: useCaseTags,
    p_requested_studio_destination: requestedStudioDestination,
  });
  if (error || !resultId) throwTemplateRevisionError(error?.message);
  if (String(resultId) !== submissionId) throw new PipelineRegistryCommandError('Exact Template submission acknowledgement is unconfirmed. Read the exact draft before any further action.', 503);
  return String(resultId);
};

export const submitTemplatePipelineDraft = async (input: Parameters<typeof commitTemplatePipelineDraft>[0]): Promise<TemplatePipelineDraftResult> => {
  const id = await commitTemplatePipelineDraft(input);
  return loadTemplatePipelineResult(id, 'submitted');
};

const writeTemplateRevision = async ({
  template,
  contributorId,
  contributorEmail,
  expectedRevision,
  submissionKey,
  managedRasterSelection,
}: SubmitTemplateRevisionInput, publishDirectly: boolean): Promise<TemplateRevisionResult> => {
  const supabase = requireSupabase();
  const source = templateReviewPayload(template);
  const attempt = managedRasterSelection
    ? await readManagedRasterAttempt(source, managedRasterSelection, contributorId, contributorEmail, submissionKey, publishDirectly ? 'owner' : 'submit', expectedRevision)
    : null;
  let revisionId: unknown = attempt?.submissionId;
  if (!revisionId) {
    const prepared = managedRasterSelection
      ? await prepareManagedRasterTemplateRevision(source as TCGCardTemplate & { id: string }, managedRasterSelection)
      : null;
    const storedTemplate = await externalizePipelineTemplateAssets(prepared?.template ?? source);
    const { data: createdRevisionId, error } = await supabase.rpc(
      prepared ? 'cardforge_author_template_managed_raster'
        : publishDirectly ? 'cardforge_publish_owner_template_revision' : 'cardforge_submit_template_revision',
      {
        ...(prepared ? { p_kind: publishDirectly ? 'owner' : 'submit', p_adoption: { ...prepared.adoption, requestFingerprint: attempt!.requestFingerprint } } : {}),
        p_asset_id: storedTemplate.id,
        p_name: storedTemplate.name,
        p_description: storedTemplate.templateDescription ?? 'Base card design revision submitted from CardForge Studio.',
        p_contributor_id: contributorId,
        p_contributor_email: contributorEmail ?? '',
        p_template_payload: {
          ...storedTemplate,
          templateSource: 'default',
          templateLibrarySource: 'pipeline',
          templateRegistryStatus: publishDirectly ? 'published' : 'submitted',
        },
        p_expected_revision: expectedRevision,
        p_submission_key: submissionKey,
      },
    );
    if (error || !createdRevisionId) throwTemplateRevisionError(error?.message);
    revisionId = createdRevisionId;
  }
  const { data: rows, error: loadError } = await supabase
    .from('cardforge_contributor_asset_submissions')
    .select('id,status,base_revision_number,revision_number,target_registry_asset_id')
    .eq('id', String(revisionId))
    .limit(1);
  if (loadError || !rows?.[0]) {
    throw new PipelineRegistryCommandError(
      'The revision was accepted, but its confirmation could not be loaded. Retry the same save to confirm it safely.',
      503,
    );
  }
  const row = rows[0] as {
    id: string;
    status: string;
    base_revision_number: number;
    revision_number: number;
    target_registry_asset_id: string;
  };
  const expectedStatus = publishDirectly ? 'published' : 'submitted';
  if (row.status !== expectedStatus) {
    throw new PipelineRegistryCommandError(
      `The revision was accepted, but its ${expectedStatus} state could not be confirmed. Retry the same save to confirm it safely.`,
      503,
    );
  }
  return {
    id: row.id,
    status: expectedStatus,
    baseRevision: row.base_revision_number,
    revisionNumber: row.revision_number,
    assetId: row.target_registry_asset_id,
  };
};

export const submitTemplateRevision = async (
  input: SubmitTemplateRevisionInput,
): Promise<TemplateRevisionResult> => writeTemplateRevision(input, false);

export const publishOwnerTemplateRevision = async (
  input: SubmitTemplateRevisionInput,
): Promise<TemplateRevisionResult> => writeTemplateRevision(input, true);

export const castPipelineVote = async ({
  submissionId,
  contributorId,
  voteValue,
  ownerContributorId,
}: {
  submissionId: string;
  contributorId: string;
  voteValue: PipelineVoteValue;
  ownerContributorId?: string | null;
}): Promise<void> => {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('cardforge_cast_contributor_asset_vote', {
    p_submission_id: submissionId,
    p_contributor_id: contributorId,
    p_vote_value: voteValue,
    p_owner_contributor_id: ownerContributorId ?? null,
  });
  if (error) {
    throwIfPublicationBusy(error.message);
    if (
      error.message?.includes('contributor_asset_vote_not_permitted')
      || error.message?.includes('contributor_asset_self_vote_not_permitted')
    ) {
      throw new PipelineRegistryCommandError(
        error.message.includes('self_vote')
          ? 'Your contributor account cannot vote on its own Pipeline revision while owner self-voting is disabled.'
          : 'This Pipeline revision is no longer available to your contributor account.',
        403,
        'pipeline_not_permitted',
      );
    }
    if (error.message?.includes('contributor_program_settings_unavailable')) {
      throw new PipelineRegistryCommandError('Pipeline voting rules are temporarily unavailable.', 503);
    }
    if (error.message?.includes('template_revision_conflict')) {
      throwTemplateRevisionError(error.message);
    }
    if (error.message?.includes('editorial_review_reason_required')) {
      throwEditorialReviewError(error.message, error.code);
    }
    const statusCode = error.message?.includes('contributor_asset_not_found') ? 404 : 500;
    throw new PipelineRegistryCommandError(
      statusCode === 404
        ? 'Pipeline submission was not found.'
        : 'Unable to save the vote and automatic pipeline decision.',
      statusCode,
    );
  }
};

export const savePipelineProgramSettings = async (
  settings: PipelineProgramSettings,
  ownerContributorId: string,
): Promise<number> => {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('cardforge_update_contributor_program_settings', {
    p_settings: settings,
    p_owner_contributor_id: ownerContributorId,
  });
  if (error) {
    throwIfPublicationBusy(error.message);
    throw new PipelineRegistryCommandError(
      'Unable to save the automatic Contributor Pipeline rules.',
      500,
    );
  }
  if (typeof data !== 'number' || !Number.isInteger(data) || data < 0) throw new PipelineRegistryCommandError('The program save acknowledgement is unconfirmed. Read current settings before any further write.', 503);
  return data;
};

export const setPipelineOwnerOverride = async ({
  submissionId,
  ownerStatusOverride,
  ownerAccessTierOverride,
  ownerNote,
  ownerContributorId,
}: SetPipelineOwnerOverrideInput): Promise<void> => {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('cardforge_set_contributor_asset_owner_override', {
    p_submission_id: submissionId,
    p_update_status_override: ownerStatusOverride !== undefined,
    p_status_override: ownerStatusOverride ?? null,
    p_update_tier_override: ownerAccessTierOverride !== undefined,
    p_tier_override: ownerAccessTierOverride ?? null,
    p_owner_note: ownerNote,
    p_owner_contributor_id: ownerContributorId,
  });
  if (error) {
    throwIfPublicationBusy(error.message, error.code);
    throwIfMediaRevisionFailure(error.message);
    if (error.message?.includes('contributor_asset_lineage_purge_pending')) {
      throw new PipelineRegistryCommandError(
        'This Pipeline object is being permanently deleted and can no longer be changed.',
        409,
      );
    }
    if (error.message?.includes('template_revision_conflict')) {
      throwTemplateRevisionError(error.message);
    }
    const statusCode = error.message?.includes('contributor_asset_not_found') ? 404 : 500;
    throw new PipelineRegistryCommandError(
      statusCode === 404
        ? 'Pipeline submission was not found.'
        : 'Unable to save the owner override and shared library state.',
      statusCode,
    );
  }
};

export const setPipelineEditorialReview = async ({
  submissionId,
  reviewStatus,
  reviewNote,
  authorNote,
  reviewerContributorId,
  expectedEvidenceVersion,
}: SetPipelineEditorialReviewInput): Promise<void> => {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('cardforge_review_with_author_note', {
    p_submission_id: submissionId,
    p_review_status: reviewStatus,
    p_review_note: reviewNote,
    p_author_note: authorNote,
    p_reviewer_contributor_id: reviewerContributorId,
    p_expected_evidence_version: expectedEvidenceVersion ?? null,
  });
  if (error) throwEditorialReviewError(error.message, error.code);
};

export const purgePipelineSubmission = async ({
  submissionId,
  confirmationName,
}: PurgePipelineSubmissionInput): Promise<void> => {
  const supabase = requireSupabase();
  const { data, error: prepareError } = await supabase.rpc('cardforge_prepare_contributor_asset_purge', {
    p_submission_id: submissionId,
    p_expected_name: confirmationName,
  });
  if (prepareError) throwPipelinePurgeError(prepareError.message);

  const rawObjects = (data as { storageObjects?: unknown } | null)?.storageObjects;
  const objects = Array.isArray(rawObjects)
    ? rawObjects.filter((value): value is { storageBucket: string; storagePath: string } => {
        if (!value || typeof value !== 'object') return false;
        const candidate = value as { storageBucket?: unknown; storagePath?: unknown };
        return typeof candidate.storageBucket === 'string' && typeof candidate.storagePath === 'string';
      })
    : [];
  const pathsByBucket = new Map<string, Set<string>>();
  for (const object of objects) {
    const paths = pathsByBucket.get(object.storageBucket) ?? new Set<string>();
    paths.add(object.storagePath);
    pathsByBucket.set(object.storageBucket, paths);
  }

  for (const [storageBucket, storagePaths] of pathsByBucket) {
    const { error: storageError } = await supabase.storage.from(storageBucket).remove([...storagePaths]);
    if (storageError) {
      throw new PipelineRegistryCommandError(
        'Some asset storage still needs deletion. Retry this action; the asset lineage remains in a recoverable pending state.',
        503,
      );
    }
  }

  const { data: finalized, error: finalizeError } = await supabase.rpc('cardforge_finalize_contributor_asset_purge', {
    p_submission_id: submissionId,
  });
  if (finalizeError || finalized !== true) {
    throw new PipelineRegistryCommandError(
      'The file was removed, but the database cleanup still needs to finish. Retry permanent deletion for this asset.',
      503,
    );
  }
};

export const setContributorPipelineLifecycle = async ({
  submissionId,
  contributorId,
  action,
}: {
  submissionId: string;
  contributorId: string;
  action: ContributorPipelineLifecycleAction;
}): Promise<ContributorPipelineLifecycleResult> => {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('cardforge_set_contributor_asset_lifecycle', {
    p_submission_id: submissionId,
    p_contributor_id: contributorId,
    p_action: action,
  });
  if (error) throwContributorLifecycleError(error.message);
  const result = data as Partial<ContributorPipelineLifecycleResult> | null;
  if (!result?.submissionId || (result.lifecycleState !== 'withdrawn' && result.lifecycleState !== 'retired')) {
    throw new PipelineRegistryCommandError('The Pipeline lifecycle changed, but its result could not be confirmed. Refresh the Library.', 503);
  }
  return {
    submissionId: result.submissionId,
    lineageId: typeof result.lineageId === 'string' ? result.lineageId : null,
    lifecycleState: result.lifecycleState,
    existingInstalledCopiesRemainUsable: true,
  };
};

export const upsertPipelineRegistryAsset = async ({
  assetId,
  name,
  submissionAssetType,
  registryAssetType,
  url,
  previewUrl = url,
  description,
  fileSizeBytes,
  sourceMimeType = 'application/json',
  storageBucket = null,
  storagePath = null,
  metadata,
}: UpsertPipelineRegistryAssetInput): Promise<void> => {
  const ownerEmail = getCanonicalOwnerAccountEmail();
  if (!ownerEmail) {
    throw new PipelineRegistryCommandError(
      'CARDFORGE_OWNER_ACCOUNT_EMAILS must contain exactly one Pipeline owner for shared-library writes.',
      503,
    );
  }

  const ownerProfile = await getUniqueActiveContributorProfileReferenceByEmail(ownerEmail);
  if (!ownerProfile?.contributorId || !ownerProfile.email) {
    throw new PipelineRegistryCommandError(
      'The configured Pipeline owner must match exactly one active Contributor profile.',
      503,
    );
  }
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('cardforge_upsert_pipeline_registry_asset', {
    p_asset_id: assetId,
    p_name: name,
    p_submission_asset_type: submissionAssetType,
    p_registry_asset_type: registryAssetType,
    p_url: url,
    p_preview_url: previewUrl,
    p_description: description,
    p_contributor_id: ownerProfile.contributorId,
    p_contributor_email: ownerProfile.email,
    p_file_size_bytes: fileSizeBytes,
    p_source_mime_type: sourceMimeType,
    p_storage_bucket: storageBucket,
    p_storage_path: storagePath,
    p_metadata: metadata,
  });

  if (error) {
    throwIfPublicationBusy(error.message);
    throwRegistryCommandError('Unable to save the shared library asset.', error.message);
  }
};

export const archivePipelineRegistryAsset = async (assetId: string): Promise<void> => {
  const supabase = requireSupabase();
  const { error } = await supabase.rpc('cardforge_archive_pipeline_registry_asset', {
    p_asset_id: assetId,
  });

  if (error) {
    throwIfPublicationBusy(error.message);
    throwRegistryCommandError('Unable to archive the shared library asset.', error.message);
  }
};

export const updatePipelineAssetStudioRouting = async ({
  assetId,
  mode,
  destinations,
  sortOrder,
  featured,
}: UpdatePipelineAssetStudioRoutingInput): Promise<true> => {
  const supabase = requireSupabase();
  const { data, error } = await supabase.rpc('cardforge_update_asset_studio_routing', {
    p_asset_id: assetId,
    p_mode: mode,
    p_destinations: destinations,
    p_sort_order: sortOrder,
    p_featured: featured,
  });

  if (!error) {
    if (data !== true) throw new PipelineRegistryCommandError('The Studio placement acknowledgement is unconfirmed. Read the exact asset before any further write.', 503);
    return true;
  }
  if (error.message.includes('incompatible_studio_asset_destination')) {
    throw new PipelineRegistryCommandError('That asset cannot be used in one or more selected Studio sections.', 400);
  }
  if (error.message.includes('invalid_studio_routing_mode') || error.message.includes('invalid_studio_sort_order')) {
    throw new PipelineRegistryCommandError('The Studio placement settings are invalid.', 400);
  }
  return throwRegistryCommandError('Unable to update the asset Studio placement.', error.message);
};
