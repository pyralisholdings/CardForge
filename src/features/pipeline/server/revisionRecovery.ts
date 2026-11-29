import { z } from 'zod';
import { getAccountToolAccessForUserId } from '@/features/account/server';
import { getContributorCapabilities, readContributorCapabilities, hasContributionScope } from '@/features/contributor-access/server';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import { PipelineRegistryCommandError } from '../lib/pipelineRegistryCommandsError';
import { revisionRecoveryCommandSchema, revisionRecoverySnapshotSchema } from '../lib/revisionRecoveryContract';
import { RevisionRecoveryError } from '../lib/revisionRecoveryError';
import { isContributorAssetType } from '../lib/pipelineItems';

async function actorDatabase(actorUserId: string, submissionId: string, ensureContribution = false) {
  const access = await getAccountToolAccessForUserId(actorUserId);
  const db = getSupabaseServerClient();
  if (!db) throw unavailable();
  if (!access.isOwner) {
    const contribution = await (ensureContribution ? getContributorCapabilities(access) : readContributorCapabilities(access));
    if (!contribution.active || (!hasContributionScope(contribution.scopes, 'assets.submit') && !hasContributionScope(contribution.scopes, 'library.submit'))) {
      throw new PipelineRegistryCommandError('Active Contributor access is required.', 403, 'revision_recovery_not_permitted');
    }
    const { data, error } = await db.from('cardforge_contributor_asset_submissions')
      .select('id,contributor_id,asset_type').eq('id', submissionId).maybeSingle();
    if (error) throw unavailable();
    const scope = data?.asset_type === 'templates' ? 'library.submit' : 'assets.submit';
    if (!data || data.id !== submissionId || !isContributorAssetType(data.asset_type) || data.contributor_id !== access.user.id || !hasContributionScope(contribution.scopes, scope)) {
      throw new PipelineRegistryCommandError('This exact revision is not available for your contribution lane.', 403, 'revision_recovery_not_permitted');
    }
  }
  return { db, isOwner: access.isOwner, actorUserId: access.user.id };
}

function unavailable() {
  return new RevisionRecoveryError('Revision recovery is unavailable. Read its state before another action.', 503, 'revision_recovery_unavailable');
}
function nativeError(error: { message?: string; code?: string }) {
  const code = error.message?.match(/revision_recovery_(?:not_permitted|not_found|state_changed|blocked|already_claimed|inventory_unavailable)/)?.[0];
  const status = code === 'revision_recovery_not_permitted' ? 403 : code === 'revision_recovery_not_found' ? 404
    : code === 'revision_recovery_inventory_unavailable' || !code ? 503 : 409;
  return new RevisionRecoveryError(code ? `Revision recovery blocked: ${code}. Refresh its exact state.`
    : 'Revision recovery outcome is unconfirmed. Read its state before another action.', status, code ?? 'revision_recovery_unavailable');
}
function receipt(data: unknown, submissionId: string) {
  const result = revisionRecoverySnapshotSchema.safeParse(data);
  if (!result.success || result.data.state.submissionId !== submissionId) throw unavailable();
  return result.data;
}

export async function readRevisionRecovery(actorUserId: string, submissionId: string) {
  if (!z.guid().safeParse(submissionId).success) {
    throw new PipelineRegistryCommandError('Choose an exact revision UUID.', 400, 'revision_recovery_invalid');
  }
  const actor = await actorDatabase(actorUserId, submissionId);
  const { data, error } = await actor.db.rpc('cardforge_read_revision_recovery', {
    p_submission_id: submissionId, p_actor_user_id: actor.actorUserId, p_is_owner: actor.isOwner,
  });
  if (error) throw nativeError(error);
  return receipt(data, submissionId);
}

export async function changeRevisionRecovery(actorUserId: string, input: unknown) {
  const parsed = revisionRecoveryCommandSchema.safeParse(input);
  if (!parsed.success) throw new PipelineRegistryCommandError('Provide the exact observed revision state.', 400, 'revision_recovery_invalid');
  const actor = await actorDatabase(actorUserId, parsed.data.expected.submissionId, true);
  if (parsed.data.action === 'hold' && !actor.isOwner) {
    throw new PipelineRegistryCommandError('Owner access is required to change a retention hold.', 403, 'revision_recovery_not_permitted');
  }
  const { action, expected } = parsed.data;
  let response;
  try { response = await actor.db.rpc('cardforge_change_revision_recovery', {
    p_actor_user_id: actor.actorUserId, p_is_owner: actor.isOwner, p_action: action,
    p_expected: expected, p_held: action === 'hold' ? parsed.data.held : null,
    ...(action === 'trash' && parsed.data.confirmation ? { p_confirmation: parsed.data.confirmation } : {}),
  }); } catch { throw unavailable(); }
  const { data, error } = response;
  if (error) throw nativeError(error);
  const result = receipt(data, expected.submissionId);
  // Native rebalance/registry sync owns publication ordinal and live-pointer
  // eligibility. The receipt only proves that any changed pointer targets the
  // exact restored revision; it cannot reconstruct the prior pointer's rank.
  const pointerValid = result.state.registrySubmissionId === expected.registrySubmissionId
    || (action === 'restore' && result.state.status === 'published'
      && result.state.registrySubmissionId === expected.submissionId);
  if (result.state.lineageId !== expected.lineageId || result.state.revisionNumber !== expected.revisionNumber
    || !pointerValid || result.state.revisionHighWater !== expected.revisionHighWater
    || !(BigInt(result.state.recoveryVersion) > BigInt(expected.recoveryVersion)
      || action === 'hold' && parsed.data.held === expected.held && result.state.recoveryVersion === expected.recoveryVersion && result.state.updatedAt === expected.updatedAt)
    || (action === 'trash' && !result.state.trashedAt)
    || (action === 'restore' && (result.state.trashedAt !== null || !['draft', 'voting', 'publish_candidate', 'published', 'archived'].includes(result.state.status)))
    || (action === 'hold' && (result.state.held !== parsed.data.held || result.state.trashedAt !== expected.trashedAt))) throw unavailable();
  return result;
}
