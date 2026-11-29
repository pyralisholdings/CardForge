export const CONTRIBUTOR_PROFILE_STATUSES = [
  'invited',
  'active',
  'inactive',
  'suspended',
] as const;

export type ContributorProfileStatus = typeof CONTRIBUTOR_PROFILE_STATUSES[number];

export const CONTRIBUTOR_SCOPES = [
  'assets.submit',
  'assets.review',
  'library.submit',
  'library.publish',
  'campaigns.draft',
  'campaigns.approve',
  'campaigns.publish',
  'roadmap.edit',
  'scopes.manage',
] as const;

export type ContributorScope = typeof CONTRIBUTOR_SCOPES[number];

export const CONTRIBUTOR_SCOPE_LABELS: Record<ContributorScope, string> = {
  'assets.submit': 'Submit library assets',
  'assets.review': 'Review library assets',
  'library.submit': 'Submit shared library revisions',
  'library.publish': 'Publish shared library revisions',
  'campaigns.draft': 'Draft campaign packages',
  'campaigns.approve': 'Approve campaign packages',
  'campaigns.publish': 'Publish approved campaigns',
  'roadmap.edit': 'Edit Roadmap item details, including costs',
  'scopes.manage': 'Manage contributor access',
};

export interface ContributorAccessProfile {
  contributorId: string;
  email: string | null;
  displayName: string | null;
  status: ContributorProfileStatus;
  canDraftCampaigns: boolean;
}

export interface ContributorAccessProjection {
  active: boolean;
  scopes: readonly ContributorScope[];
}

export interface ContributorCoreGrants {
  submitAssets: boolean;
  submitTemplates: boolean;
  review: boolean;
}

export interface ContributorAccessSessionState {
  sessionKey: string | null;
  projection: ContributorAccessProjection;
}

export const EMPTY_CONTRIBUTOR_ACCESS_PROJECTION: ContributorAccessProjection = {
  active: false,
  scopes: [],
};

export const OWNER_CONTRIBUTOR_ACCESS_PROJECTION: ContributorAccessProjection = {
  active: true,
  scopes: CONTRIBUTOR_SCOPES,
};

export const EMPTY_CONTRIBUTOR_ACCESS_SESSION_STATE: ContributorAccessSessionState = {
  sessionKey: null,
  projection: EMPTY_CONTRIBUTOR_ACCESS_PROJECTION,
};

export const resolveContributorAccessProjectionForSession = ({
  eligible,
  isOwner,
  sessionKey,
  state,
}: {
  eligible: boolean;
  isOwner: boolean;
  sessionKey: string | null;
  state: ContributorAccessSessionState;
}): ContributorAccessProjection => {
  if (!sessionKey || !eligible) return EMPTY_CONTRIBUTOR_ACCESS_PROJECTION;
  if (isOwner) return OWNER_CONTRIBUTOR_ACCESS_PROJECTION;
  return state.sessionKey === sessionKey
    ? state.projection
    : EMPTY_CONTRIBUTOR_ACCESS_PROJECTION;
};

export const shouldClearStoredContributorAccess = ({
  eligible,
  isOwner,
  sessionKey,
  state,
}: {
  eligible: boolean;
  isOwner: boolean;
  sessionKey: string | null;
  state: ContributorAccessSessionState;
}): boolean => (
  (!sessionKey || !eligible || isOwner) && state.sessionKey !== null
);

export const resolveContributorScopes = ({
  isOwner,
  profileStatus,
  canDraftCampaigns,
  canEditRoadmap = false,
  coreGrants,
}: {
  isOwner: boolean;
  profileStatus: ContributorProfileStatus | null;
  canDraftCampaigns: boolean;
  canEditRoadmap?: boolean;
  coreGrants?: ContributorCoreGrants;
}): ContributorScope[] => {
  if (isOwner) return [...CONTRIBUTOR_SCOPES];
  if (profileStatus !== 'active') return [];

  // Missing grants retain the pre-split behavior during the transition. The
  // profile owner must distinguish legacy identities from newly granted ones
  // before passing explicit values; this fallback is not a new-grant policy.
  return [
    ...((coreGrants?.submitAssets ?? true) ? ['assets.submit' as const] : []),
    ...((coreGrants?.review ?? true) ? ['assets.review' as const] : []),
    ...((coreGrants?.submitTemplates ?? true) ? ['library.submit' as const] : []),
    ...(canDraftCampaigns ? ['campaigns.draft' as const] : []),
    ...(canEditRoadmap ? ['roadmap.edit' as const] : []),
  ];
};

export const hasContributionScope = (
  scopes: readonly ContributorScope[],
  scope: ContributorScope,
): boolean => scopes.includes(scope);
