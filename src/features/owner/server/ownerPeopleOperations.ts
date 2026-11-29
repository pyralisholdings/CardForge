import { clerkClient } from '@clerk/nextjs/server';

import { resolveOwnerAccess } from '@/domain/entitlements';
import {
  buildOwnerAccountMetadataPatch,
  mapOwnerAccountSummary,
  hasEnvironmentContributorGrant,
  normalizeOwnerAccountRoleInput,
  resolveAccountEntitlement,
  type OwnerAccountSummary,
} from '@/features/account/server';
import {
  acquireBillingEntitlementLock,
  releaseBillingEntitlementLock,
} from '@/features/billing/server';
import {
  CONTRIBUTOR_PROFILE_STATUSES,
  ContributorAccessStoreError,
  fetchContributorProfileRows,
  updateContributorProfileControl,
  upsertContributorProfile,
  type ContributorProfileRow,
  type ContributorProfileStatus,
} from '@/features/contributor-access/server';

import { getCurrentOwnerAccess } from '../lib/serverOwnerAccess';
import { recordOwnerActivity } from './ownerActivityStore';
import { getOwnerPeople } from './ownerPeopleStore';

export type OwnerPeopleErrorCode =
  | 'owner_access_required'
  | 'owner_operations_conflict'
  | 'owner_people_unavailable'
  | 'owner_person_confirmation_required'
  | 'owner_person_invalid'
  | 'owner_person_protected'
  | 'owner_person_unavailable';

export class OwnerPeopleOperationError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: OwnerPeopleErrorCode,
  ) {
    super(message);
  }
}

type OwnerActor = {
  userId: string;
  email: string | null;
};

type OwnerPersonAction = 'update' | 'revoke' | 'deactivate_history';

export interface UpdateOwnerPersonInput {
  action?: unknown;
  userId?: unknown;
  account?: Record<string, unknown>;
  contributor?: Record<string, unknown>;
}

export interface DeleteOwnerPersonInput {
  userId?: unknown;
  confirmation?: unknown;
}

const requireOwnerActor = async (): Promise<OwnerActor> => {
  const owner = await getCurrentOwnerAccess();
  if (!owner.isOwner || !owner.userId) {
    throw new OwnerPeopleOperationError(
      'Owner access is required.',
      403,
      'owner_access_required',
    );
  }
  return { userId: owner.userId, email: owner.email };
};

const normalizeNullableOverride = (
  value: unknown,
  minimum: number,
  maximum: number,
): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new OwnerPeopleOperationError(
      `Contributor override must be between ${minimum} and ${maximum}, or left blank.`,
      400,
      'owner_person_invalid',
    );
  }
  return Math.trunc(parsed);
};

const findProfile = async (contributorId: string): Promise<ContributorProfileRow | null> => (
  (await fetchContributorProfileRows()).find((profile) => profile.clerk_user_id === contributorId) ?? null
);

const normalizeAction = (value: unknown): OwnerPersonAction => (
  value === 'revoke' || value === 'deactivate_history' ? value : 'update'
);

const parseCoreGrants = (value: unknown): { submitAssets: boolean; submitTemplates: boolean; review: boolean } | undefined => {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OwnerPeopleOperationError('Choose the Contributor jobs explicitly.', 400, 'owner_person_invalid');
  const grants = value as Record<string, unknown>;
  if (typeof grants.submitAssets !== 'boolean' || typeof grants.submitTemplates !== 'boolean' || typeof grants.review !== 'boolean') throw new OwnerPeopleOperationError('Choose the Contributor jobs explicitly.', 400, 'owner_person_invalid');
  return { submitAssets: grants.submitAssets, submitTemplates: grants.submitTemplates, review: grants.review };
};

const requireUserId = (value: unknown): string => {
  const userId = typeof value === 'string' ? value.trim() : '';
  if (!userId) {
    throw new OwnerPeopleOperationError(
      'Choose an account or retained profile.',
      400,
      'owner_person_invalid',
    );
  }
  return userId;
};

export const getOwnerPeopleForCurrentOwner = async (options: Parameters<typeof getOwnerPeople>[0]) => {
  await requireOwnerActor();
  return getOwnerPeople(options);
};

export const updateOwnerPerson = async (
  input: UpdateOwnerPersonInput,
): Promise<{ account: OwnerAccountSummary | null; warnings: string[] }> => {
  const owner = await requireOwnerActor();
  const action = normalizeAction(input.action);
  const userId = requireUserId(input.userId);
  if (userId === owner.userId && action !== 'update') {
    throw new OwnerPeopleOperationError(
      'The signed-in owner cannot revoke their own access.',
      400,
      'owner_person_protected',
    );
  }

  let entitlementLock: { userId: string; token: string; acquiredAt: number } | null = null;
  try {
    if (action !== 'deactivate_history') {
      const token = await acquireBillingEntitlementLock({ clerkUserId: userId });
      if (!token) {
        throw new OwnerPeopleOperationError(
          'This account is being updated. Retry in a moment.',
          409,
          'owner_operations_conflict',
        );
      }
      entitlementLock = { userId, token, acquiredAt: Date.now() };
    }

    const profile = await findProfile(userId);
    const warnings: string[] = [];
    let account: OwnerAccountSummary | null = null;

    if (action === 'deactivate_history') {
      if (!profile) {
        throw new OwnerPeopleOperationError(
          'Retained contributor profile not found.',
          404,
          'owner_person_unavailable',
        );
      }
      await updateContributorProfileControl({
        contributorId: userId,
        status: 'inactive',
        canDraftCampaigns: false,
        canEditRoadmap: false,
        monthlySubmissionLimitOverride: profile.monthly_submission_limit_override ?? null,
        monthlyPublishedRequirementOverride: profile.monthly_published_requirement_override ?? null,
        ownerNote: profile.owner_note ?? '',
      });
    } else {
      const client = await clerkClient();
      const user = await client.users.getUser(userId);
      const currentAccount = mapOwnerAccountSummary(user);
      const targetOwnerAccess = resolveOwnerAccess({
        authConfigured: true,
        isSignedIn: true,
        emailAddresses: user.emailAddresses.map((address) => address.emailAddress),
        publicMetadata: user.publicMetadata,
        privateMetadata: user.privateMetadata,
      });
      const emailAddresses = user.emailAddresses.map((address) => address.emailAddress);
      const environmentContributor = hasEnvironmentContributorGrant(emailAddresses);
      const effectiveContributor = resolveAccountEntitlement({ authConfigured: true, isSignedIn: true,
        emailAddresses, privateMetadata: user.privateMetadata, ownerAccess: targetOwnerAccess }).authorities.contributor;
      if (action === 'revoke' && !profile && environmentContributor) {
        throw new OwnerPeopleOperationError('This account has an environment-managed Contributor grant but no profile to deactivate. Reconcile that grant before revoking access.', 409, 'owner_operations_conflict');
      }
      if (userId === owner.userId && input.account?.owner !== true) {
        throw new OwnerPeopleOperationError(
          'Keep owner access enabled for the signed-in owner.',
          400,
          'owner_person_protected',
        );
      }

      const accountUnchanged = action === 'update'
        && input.account?.commercialPlan === (currentAccount.ownerCommercialPlan ?? '')
        && input.account?.contributor === effectiveContributor
        && input.account?.owner === targetOwnerAccess.isOwner
        && input.account?.note === currentAccount.note;
      const normalizedAccount = action === 'revoke'
        ? { ok: true as const, value: { commercialPlan: currentAccount.commercialPlan, contributor: false, owner: targetOwnerAccess.isOwner, note: currentAccount.note } }
        : accountUnchanged
          ? { ok: true as const, value: { commercialPlan: currentAccount.commercialPlan, contributor: effectiveContributor, owner: targetOwnerAccess.isOwner, note: currentAccount.note } }
        : normalizeOwnerAccountRoleInput(input.account ?? {});
      if (!normalizedAccount.ok) {
        throw new OwnerPeopleOperationError(
          normalizedAccount.message,
          400,
          'owner_person_invalid',
        );
      }
      const accountValue = normalizedAccount.value;
      const coreGrants = parseCoreGrants(input.contributor?.coreGrants);
      const expectedCoreGrants = parseCoreGrants(input.contributor?.expectedCoreGrants);
      if (action === 'update' && accountValue.contributor && !effectiveContributor
        && (!coreGrants || !expectedCoreGrants || !(coreGrants.submitAssets || coreGrants.submitTemplates || coreGrants.review || input.contributor?.canDraftCampaigns === true))) {
        throw new OwnerPeopleOperationError('Choose at least one Contributor job before granting access.', 400, 'owner_person_invalid');
      }
      if (targetOwnerAccess.source === 'environment' && !accountValue.owner) {
        throw new OwnerPeopleOperationError(
          'This owner is controlled by the Vercel owner-email allowlist. Change that provider setting before removing owner authority.',
          400,
          'owner_person_protected',
        );
      }

      const privateMetadata = action === 'revoke' ? {
        // Revoke only the Contributor representations. Preserve legacy/ambiguous
        // commercial grants, billing projection, Owner authority and expiry verbatim.
        cardforgeAuthorityRoles: Array.isArray(user.privateMetadata?.cardforgeAuthorityRoles)
          ? user.privateMetadata.cardforgeAuthorityRoles.filter((role: unknown) => role !== 'contributor') : [],
        ...(user.privateMetadata?.cardforgeAccess === 'contributor'
          ? { cardforgeAccess: currentAccount.commercialPlan === 'free' ? 'free' : 'paid' }
          : {}),
      } : buildOwnerAccountMetadataPatch({
        existingMetadata: user.privateMetadata ?? {},
        input: accountValue,
      });
      if (!entitlementLock || Date.now() - entitlementLock.acquiredAt >= 30_000) {
        throw new OwnerPeopleOperationError(
          'Account verification took too long. Retry with current state.',
          503,
          'owner_people_unavailable',
        );
      }
      account = currentAccount;

      if (profile || (action !== 'revoke' && (accountValue.contributor || accountValue.owner))) {
        const requestedStatus = input.contributor?.status;
        const status: ContributorProfileStatus = action === 'revoke' || (!accountValue.contributor && !accountValue.owner)
          ? 'inactive'
          : typeof requestedStatus === 'string' && CONTRIBUTOR_PROFILE_STATUSES.includes(requestedStatus as ContributorProfileStatus)
            ? requestedStatus as ContributorProfileStatus
            : profile?.status ?? 'active';
        try {
          if (!profile) {
            await upsertContributorProfile({
              contributorId: userId,
              email: account.email,
              firstName: user.firstName,
              lastName: user.lastName,
            });
          }
          await updateContributorProfileControl({
            contributorId: userId,
            status,
            canDraftCampaigns: action !== 'revoke' && input.contributor?.canDraftCampaigns === true,
            canEditRoadmap: action === 'revoke' ? false : typeof input.contributor?.canEditRoadmap === 'boolean' ? input.contributor.canEditRoadmap : undefined,
            coreGrants: action === 'revoke' ? undefined : coreGrants,
            expectedCoreGrants: action === 'revoke' ? undefined : expectedCoreGrants,
            expectedCanEditRoadmap: typeof input.contributor?.expectedCanEditRoadmap === 'boolean' ? input.contributor.expectedCanEditRoadmap : undefined,
            expectedProfileStatus: typeof input.contributor?.expectedProfileStatus === 'string' && CONTRIBUTOR_PROFILE_STATUSES.includes(input.contributor.expectedProfileStatus as ContributorProfileStatus) ? input.contributor.expectedProfileStatus as ContributorProfileStatus : undefined,
            monthlySubmissionLimitOverride: normalizeNullableOverride(
              input.contributor?.monthlySubmissionLimitOverride ?? profile?.monthly_submission_limit_override,
              1,
              250,
            ),
            monthlyPublishedRequirementOverride: normalizeNullableOverride(
              input.contributor?.monthlyPublishedRequirementOverride ?? profile?.monthly_published_requirement_override,
              0,
              100,
            ),
            ownerNote: typeof input.contributor?.ownerNote === 'string'
              ? input.contributor.ownerNote
              : profile?.owner_note ?? '',
          });
        } catch (error) {
          if (accountValue.contributor && !effectiveContributor) throw new OwnerPeopleOperationError('Contributor jobs could not be saved; account authority was not granted.', 409, 'owner_operations_conflict');
          warnings.push('Account changes may have committed, but the retained contributor profile did not update. Reload this person before reconciling.');
          console.error('Owner people update partially completed:', error);
        }
      }
      if (!accountUnchanged) {
        await client.users.updateUserMetadata(userId, { privateMetadata });
        account = mapOwnerAccountSummary(await client.users.getUser(userId));
      }
      if (action === 'revoke' && environmentContributor) {
        warnings.push('The deployment-managed Contributor grant remains. Check the profile status before relying on disabled access; remove the grant at its provider owner if it should no longer exist.');
      }
    }

    const activityRecorded = await recordOwnerActivity({
      actorUserId: owner.userId,
      actorEmail: owner.email,
      action: `people.${action}`,
      targetType: 'person',
      targetId: userId,
      summary: action === 'revoke'
        ? 'Disabled Contributor access while preserving other account access and contribution history.'
        : action === 'deactivate_history'
          ? 'Deactivated a contributor profile whose Clerk account is no longer present.'
          : 'Updated account entitlement and contributor controls.',
      outcome: warnings.length ? 'partial' : 'succeeded',
      metadata: { warnings },
    });
    if (!activityRecorded) warnings.push('The change completed, but owner history could not record it.');
    return { account, warnings };
  } finally {
    if (entitlementLock) {
      await releaseBillingEntitlementLock({
        clerkUserId: entitlementLock.userId,
        leaseToken: entitlementLock.token,
      });
    }
  }
};

export type OwnerPersonDeletionResult = {
  userId: string;
  outcome: 'committed' | 'uncertain';
  committed: true | null;
  profileReconciled: boolean | null;
  activityRecorded: boolean | null;
  reconciliationComplete: boolean;
  retryable: false;
  nextAction: 'none' | 'read';
  warnings: string[];
};

export const deleteOwnerPerson = async (
  input: DeleteOwnerPersonInput,
): Promise<OwnerPersonDeletionResult> => {
  const owner = await requireOwnerActor();
  const userId = requireUserId(input.userId);
  const confirmation = typeof input.confirmation === 'string' ? input.confirmation.trim().toLowerCase() : '';
  if (userId === owner.userId) {
    throw new OwnerPeopleOperationError(
      'The signed-in owner account cannot be deleted here.',
      400,
      'owner_person_protected',
    );
  }

  const client = await clerkClient();
  const user = await client.users.getUser(userId);
  const account = mapOwnerAccountSummary(user);
  const targetOwnerAccess = resolveOwnerAccess({
    authConfigured: true,
    isSignedIn: true,
    emailAddresses: user.emailAddresses.map((address) => address.emailAddress),
    publicMetadata: user.publicMetadata,
    privateMetadata: user.privateMetadata,
  });
  if (targetOwnerAccess.isOwner) {
    throw new OwnerPeopleOperationError(
      targetOwnerAccess.source === 'environment'
        ? 'Remove this email from the Vercel owner allowlist before deleting the account.'
        : 'Remove owner authority before deleting this account.',
      400,
      'owner_person_protected',
    );
  }
  if (!confirmation || confirmation !== (account.email ?? userId).toLowerCase()) {
    throw new OwnerPeopleOperationError(
      `Type ${account.email ?? userId} to confirm account deletion.`,
      400,
      'owner_person_confirmation_required',
    );
  }

  try {
    await client.users.deleteUser(userId);
  } catch {
    // No acknowledgement means no commit claim, even if the provider applied it.
    return { userId, outcome: 'uncertain', committed: null, profileReconciled: null, activityRecorded: null,
      reconciliationComplete: false, retryable: false, nextAction: 'read',
      warnings: ['Clerk account deletion is unconfirmed. Read this exact identity before any further action; do not repeat deletion automatically.'] };
  }

  const warnings: string[] = [];
  let profileReconciled = false;
  try {
    const profile = await findProfile(userId);
    if (profile) await updateContributorProfileControl({
      contributorId: userId,
      status: 'inactive',
      canDraftCampaigns: false,
      canEditRoadmap: false,
      monthlySubmissionLimitOverride: profile.monthly_submission_limit_override ?? null,
      monthlyPublishedRequirementOverride: profile.monthly_published_requirement_override ?? null,
      ownerNote: profile.owner_note ?? '',
    });
    profileReconciled = true;
  } catch {
    warnings.push('The Clerk account was deleted, but retained-profile reconciliation is incomplete. Read retained history and use Deactivate retained profile if needed; do not delete the account again.');
  }

  let activityRecorded = false;
  try {
    activityRecorded = await recordOwnerActivity({
      actorUserId: owner.userId,
      actorEmail: owner.email,
      action: 'people.account.delete',
      targetType: 'person',
      targetId: userId,
      summary: 'Deleted a Clerk account and preserved its historical CardForge contribution attribution.',
      outcome: warnings.length ? 'partial' : 'succeeded',
      metadata: { email: account.email, warnings },
    });
  } catch { /* Provider commit remains authoritative if history is unavailable. */ }
  if (!activityRecorded) warnings.push('The deletion completed, but owner history could not record it. Do not repeat deletion.');
  const reconciliationComplete = profileReconciled && activityRecorded;
  return { userId, outcome: 'committed', committed: true, profileReconciled, activityRecorded,
    reconciliationComplete, retryable: false, nextAction: reconciliationComplete ? 'none' : 'read', warnings };
};

export const ownerPeopleErrorFromUnknown = (error: unknown): OwnerPeopleOperationError | null => {
  if (error instanceof OwnerPeopleOperationError) return error;
  if (error instanceof ContributorAccessStoreError) {
    return new OwnerPeopleOperationError(
      error.message,
      error.status,
      error.status >= 500 ? 'owner_people_unavailable' : 'owner_person_invalid',
    );
  }
  return null;
};
