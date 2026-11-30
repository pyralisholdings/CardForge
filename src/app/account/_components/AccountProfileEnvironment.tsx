"use client";

import { useUser } from '@clerk/nextjs';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { CreditCard, Crown, HardDrive, UserCircle2, Wrench, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';

import {
  CompactSettingRow,
  EnvironmentBoundaryNotice,
  EnvironmentSectionHeading,
  EnvironmentShell,
  EnvironmentSearch,
  EnvironmentStatus,
  EnvironmentSurfaceHeader,
  EnvironmentToolLayer,
  ENVIRONMENT_ZONES,
  createActionDefinition,
  createActionRuntime,
  deriveEnvironmentPresentation,
  getVisibleEnvironmentZones,
  type ActionDescriptor,
  type EnvironmentSettingRecord,
  type EnvironmentViewer,
} from '@/features/app-shell/client/environment';
import { projectAccountExperience } from '@/features/account/client/experience';
import { PublicAuthControls } from '@/features/account/client/auth';
import { useAccountEntitlement } from '@/features/account/client/entitlement';
import { getAccountAccessLabel, getAccountDisplayName } from '@/features/account/client/identity';
import {
  AccountPlanBillingUtility,
  AccountProfileSnapshot,
  ProfileManagementPage,
  buildAccountProfileSnapshot,
  buildAccountProfileUtilityGroups,
  filterAccountProfileUtilityGroups,
  createAccountProfileOperations,
  type AccountProfileUtility,
  type AccountProfileUtilityTarget,
} from '@/features/account/client/profile';
import { hasContributionScope, useContributorAccess, type ContributorAccessSessionState } from '@/features/contributor-access/client';
import { AccountMcpUsageSection } from '@/features/mcp-usage/client/account';
import type { McpAllowance } from '@/features/mcp-usage/client/plans';
import type { StudioAutosaveDelaySeconds } from '@/features/experience-settings/client';
import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { SavingPreferencesPanel } from '@/features/editor-preferences/client';
import { AccountProjectWorkspaceBoundary } from '@/features/project/client';
import { WorkspaceUpdatesBoundary } from '@/features/creator-workbench/client';
import { DefaultWorkLocationControl, GoogleDrivePreviewWarmupBoundary, StorageLocationProvider, useAccountLibraryProjection } from '@/features/storage-management/client';

import { ContributorProfilePanel } from './ContributorProfilePanel';

const OwnerProfileOperations = dynamic(() => import('@/features/owner/client').then((module) => module.OwnerProfileOperations), {
  loading: () => <div className="grid min-h-40 place-items-center text-sm text-[var(--cf-text-muted)]">Loading protected operations…</div>,
});

interface AccountProfileEnvironmentProps {
  persistenceScope: ProjectPersistenceScope;
  storageConnections?: ReactNode;
  storageResult?: { title: string; message: string } | null;
  defaultAutosaveDelaySeconds: StudioAutosaveDelaySeconds;
  checkoutStatus?: 'cancelled' | 'success' | null;
  initialAuthConfigured: boolean;
  initialPlanIntent?: 'creator' | 'designer' | null;
  initialUtility?: 'billing' | 'identity' | 'contributor' | 'owner' | 'storage' | null;
  initialOwnerWorkspace?: 'overview' | 'audience' | 'governance';
  initialContributorAccess: ContributorAccessSessionState;
  plans?: McpAllowance[];
}

function ProfileLocations({ persistenceScope, isSignedIn, canUseProjectFiles, children }: {
  persistenceScope: ProjectPersistenceScope; isSignedIn: boolean; canUseProjectFiles: boolean; children: ReactNode;
}) {
  const projection = useAccountLibraryProjection({ persistenceScope, isSignedIn });
  return <>
    <DefaultWorkLocationControl isSignedIn={isSignedIn} canUseProjectFiles={canUseProjectFiles} driveConnected={Boolean(projection.driveConnection?.connected && projection.driveConnection.rootFolderId)} localFolderSupported={projection.localFolderSupported} />
    <StorageLocationProvider projection={projection} isSignedIn={isSignedIn} canUseProjectFiles={canUseProjectFiles}>{children}</StorageLocationProvider>
  </>;
}

const utilityIcons: Record<AccountProfileUtilityTarget, LucideIcon> = {
  clerk: UserCircle2,
  billing: CreditCard,
  storage: HardDrive,
  contributor: Wrench,
  owner: Crown,
};

const toRecord = (item: AccountProfileUtility): EnvironmentSettingRecord => ({
  id: item.id,
  kind: item.kind,
  eyebrow: item.eyebrow,
  title: item.title,
  summary: item.summary,
  value: item.value,
  status: item.status,
  tone: item.tone,
  icon: utilityIcons[item.target],
  actionSources: [{
    id: `${item.id}-source`,
    label: item.target === 'clerk' ? 'Clerk' : item.target === 'billing' ? 'Stripe and CardForge' : 'CardForge',
    source: 'provider-native',
    currentRevisionAvailable: true,
  }],
  meta: item.meta,
});

export function AccountProfileEnvironment(props: AccountProfileEnvironmentProps) {
  return props.initialAuthConfigured
    ? <ClerkAccountProfileEnvironment {...props} />
    : <AccountProfileContent {...props} />;
}

function ClerkAccountProfileEnvironment(props: AccountProfileEnvironmentProps) {
  const { user } = useUser();
  return <AccountProfileContent {...props} displayName={user?.fullName ?? user?.username} />;
}

function AccountProfileContent({
  persistenceScope,
  storageConnections,
  storageResult = null,
  defaultAutosaveDelaySeconds,
  checkoutStatus = null,
  initialAuthConfigured,
  initialPlanIntent = null,
  initialUtility = null,
  initialOwnerWorkspace = 'overview',
  initialContributorAccess,
  plans = [],
  displayName,
}: AccountProfileEnvironmentProps & { displayName?: string | null }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const surfaceRef = useRef<HTMLElement | null>(null);
  const toolCloseControl = useRef<(() => void) | null>(null);
  const returnScroll = useRef(0);
  const returnFocus = useRef<HTMLElement | null>(null);
  const storageOpenedHere = useRef(false);
  const priorUtility = useRef(initialUtility);
  const [activeUtility, setActiveUtility] = useState<'billing' | 'identity' | 'contributor' | 'owner' | 'storage' | null>(() => (
    initialUtility === 'billing' || checkoutStatus !== null || initialPlanIntent !== null
      ? 'billing'
        : initialUtility === 'storage' ? 'storage' : initialUtility === 'identity' ? 'identity' : initialUtility === 'contributor' ? 'contributor' : initialUtility === 'owner' ? 'owner' : null
  ));
  const entitlement = useAccountEntitlement({ initialAuthConfigured });
  const contributorAccess = useContributorAccess({
    eligible: entitlement.accessMode === 'contributor' || entitlement.ownerAccess.isOwner,
    initialState: initialContributorAccess,
    isOwner: entitlement.ownerAccess.isOwner,
    sessionKey: entitlement.isSignedIn ? entitlement.accountUserId : null,
  });
  const experience = projectAccountExperience({
    entitlement,
    contribution: {
      active: contributorAccess.active,
      canSubmit: hasContributionScope(contributorAccess.scopes, 'library.submit'),
      canReview: hasContributionScope(contributorAccess.scopes, 'assets.review'),
      canPublish: hasContributionScope(contributorAccess.scopes, 'library.publish'),
      canDraftCampaigns: hasContributionScope(contributorAccess.scopes, 'campaigns.draft'),
    },
  });
  const accountEmail = entitlement.accountEmail ?? 'No signed-in account';
  const accountName = displayName
    ?? getAccountDisplayName({ email: entitlement.accountEmail })
    ?? 'Creator';
  const isSignedIn = experience.signedIn;
  const isOwner = experience.owner;
  const isContributor = experience.contributor.active;
  const entitlementUnavailable = Boolean(entitlement.entitlementError);
  const planLabel = getAccountAccessLabel({
    isOwner,
    isContributor,
    accessExpiresAt: entitlement.accessExpiresAt,
    paidPlan: entitlement.paidPlan,
    canExportClean: entitlement.canExportClean,
  });
  const viewer: EnvironmentViewer = { signedIn: isSignedIn, contributor: isContributor, owner: isOwner };
  const snapshot = buildAccountProfileSnapshot({
    accountEmail,
    authConfigured: entitlement.authConfigured,
    entitlementLoading: entitlement.isLoadingEntitlement,
    entitlementUnavailable,
    isContributor, isOwner, isSignedIn, planLabel,
  });
  const availableZones = getVisibleEnvironmentZones(viewer);
  const zones = availableZones.some((zone) => zone.id === 'profile')
    ? availableZones
    : ENVIRONMENT_ZONES.filter((zone) => zone.id === 'desk' || zone.id === 'library' || zone.id === 'profile');
  const groups = useMemo(() => buildAccountProfileUtilityGroups({
    accountEmail,
    authConfigured: entitlement.authConfigured,
    entitlementLoading: entitlement.isLoadingEntitlement,
    entitlementUnavailable,
    isContributor,
    isOwner,
    isSignedIn,
    planLabel,
  }), [accountEmail, entitlement.authConfigured, entitlement.isLoadingEntitlement, entitlementUnavailable, isContributor, isOwner, isSignedIn, planLabel]);

  useEffect(() => {
    const previous = priorUtility.current;
    priorUtility.current = initialUtility;
    if (initialUtility === 'storage') {
      if (previous !== 'storage' && !returnFocus.current) {
        const active = document.activeElement;
        returnFocus.current = active instanceof HTMLElement && active !== document.body ? active : null;
        if (!storageOpenedHere.current) returnScroll.current = window.scrollY;
      }
      setActiveUtility('storage');
      requestAnimationFrame(() => { window.scrollTo({ top: 0 }); surfaceRef.current?.scrollTo({ top: 0 }); document.getElementById('profile-utility-surface')?.focus({ preventScroll: true }); });
      return;
    }
    if (previous === 'storage') {
      const opener = returnFocus.current;
      returnFocus.current = null;
      requestAnimationFrame(() => { window.scrollTo({ top: returnScroll.current }); (opener?.isConnected ? opener : document.getElementById('environment-object-profile-storage-connections'))?.focus({ preventScroll: true }); });
    }
    if (initialUtility === 'billing' || checkoutStatus !== null || initialPlanIntent !== null) {
      setActiveUtility('billing');
      return;
    }
    setActiveUtility(initialUtility === 'identity' ? 'identity' : initialUtility === 'contributor' ? 'contributor' : initialUtility === 'owner' ? 'owner' : null);
  }, [checkoutStatus, initialPlanIntent, initialUtility]);

  const visibleGroups = [...filterAccountProfileUtilityGroups(groups, query)]
    .sort((left, right) => Number(right.id === 'account-utilities') - Number(left.id === 'account-utilities'));

  const focusUtilitySurface = () => requestAnimationFrame(() => {
    window.scrollTo({ top: 0 });
    surfaceRef.current?.scrollTo({ top: 0 });
    document.getElementById('profile-utility-surface')?.focus({ preventScroll: true });
  });

  const openIdentity = () => {
    returnScroll.current = window.scrollY;
    setActiveUtility('identity');
    focusUtilitySurface();
    router.push('/account?section=profile&utility=identity');
  };

  const openBilling = () => {
    returnScroll.current = window.scrollY;
    setActiveUtility('billing');
    focusUtilitySurface();
    router.push('/account?section=profile&utility=billing');
  };

  const closeUtility = () => {
    if (activeUtility === 'storage') {
      if (storageOpenedHere.current) router.back();
      else router.push('/account?section=profile');
      return;
    }
    const opener = returnFocus.current;
    returnFocus.current = null;
    const focusId = activeUtility === 'billing'
      ? 'environment-object-profile-plan-billing'
      : activeUtility === 'contributor'
        ? 'environment-object-profile-contributor-access'
        : activeUtility === 'owner'
          ? 'environment-object-profile-owner-access'
          : 'environment-object-profile-identity';
    setActiveUtility(null);
    router.push('/account?section=profile');
    requestAnimationFrame(() => { window.scrollTo({ top: returnScroll.current }); (opener?.isConnected ? opener : document.getElementById(focusId))?.focus({ preventScroll: true }); });
  };

  const openUtility = (target: AccountProfileUtilityTarget, opener?: HTMLElement | null) => {
    const active = document.activeElement;
    returnFocus.current = opener ?? (active instanceof HTMLElement && active !== document.body ? active : null);
    if (target === 'clerk') openIdentity();
    if (target === 'billing') openBilling();
    if (target === 'storage') {
      returnScroll.current = window.scrollY;
      storageOpenedHere.current = true;
      router.push('/account?section=profile&utility=storage');
    }
    if (target === 'contributor') {
      returnScroll.current = window.scrollY;
      setActiveUtility('contributor');
      focusUtilitySurface();
      router.push('/account?section=profile&utility=contributor');
    }
    if (target === 'owner') {
      returnScroll.current = window.scrollY;
      setActiveUtility('owner');
      focusUtilitySurface();
      router.push('/account?section=profile&utility=owner');
    }
  };

  const actionDefinitions = createAccountProfileOperations({ utilityOpen: Boolean(activeUtility), closeUtility, openIdentity })
    .map(({ descriptor, execute }) => createActionDefinition(descriptor, execute));
  const actions = actionDefinitions.map((definition) => definition.descriptor);
  const actionRuntime = createActionRuntime(actionDefinitions);
  const runAction = (action: ActionDescriptor) => { void actionRuntime.execute(action.id, { targetIds: [] }); };

  return (
    <EnvironmentShell
      ariaLabel="CardForge profile"
      brand={{ src: '/brand/cardforge-studio/brand-mark.svg', alt: 'CardForge' }}
      viewer={viewer}
      zones={zones}
      activeZone="profile"
      viewportPolicy="flow"
      presentation={deriveEnvironmentPresentation({
        focusDepth: activeUtility ? 'tool' : 'zone',
        activity: activeUtility ? 'task' : 'none',
      })}
      detail={null}
      actions={actions}
      accountControl={<PublicAuthControls />}
      contextBand={activeUtility ? <div className="flex min-w-0 items-center gap-2"><strong className="min-w-0 flex-1 truncate">{activeUtility === 'storage' ? 'Locations' : activeUtility === 'billing' ? 'Plan & billing' : activeUtility === 'identity' ? 'Identity & security' : activeUtility === 'owner' ? 'Owner access' : 'Contributor'}</strong><Button data-tool-safe-action type="button" size="sm" variant="outline" aria-label="Close profile tool" onClick={() => toolCloseControl.current?.()}><X aria-hidden="true" />Done</Button></div> : undefined}
      search={activeUtility ? undefined : <EnvironmentSearch label="Search Profile utilities" value={query} onChange={setQuery} inputRef={searchRef} />}
      showPrimaryAction={false}
      surfaceRef={surfaceRef}
      statusContent={(
        <>
          <EnvironmentStatus
            label={snapshot.identityLabel}
            tone={snapshot.identityTone}
          />
          <EnvironmentStatus
            label={snapshot.planLabel}
            tone={snapshot.accessTone}
          />
        </>
      )}
      footerContent={<span>{isSignedIn ? accountEmail : 'Keep Sets in this browser or save them to a location you choose'}</span>}
      onCommand={() => searchRef.current?.focus()}
      onAction={runAction}
      onCloseDetail={() => {}}
    >
      <>
        <EnvironmentSurfaceHeader
          eyebrow="Profile"
          title={isSignedIn ? accountName : 'Your CardForge profile'}
          body="See where your Sets are saved, manage your account and plan, and choose your saving preferences."
        />
        <AccountProfileSnapshot
          accountLabel={snapshot.accountLabel}
          identityLabel={snapshot.identityLabel}
          planLabel={snapshot.planLabel}
          workspaceLabel="In this browser, or in a location you choose"
        />
        {entitlementUnavailable ? (
          <EnvironmentBoundaryNotice
            title="Account access is unavailable"
            message="Your browser work remains available. Try again to check your account access."
            actionLabel="Retry"
            onAction={() => { void entitlement.refreshEntitlement({ force: true }); }}
          />
        ) : null}
        {contributorAccess.error ? (
          <EnvironmentBoundaryNotice title="Contributor access is unavailable"
            message={contributorAccess.error} actionLabel="Retry" onAction={contributorAccess.retry} />
        ) : null}
        <div inert={Boolean(activeUtility)}><SavingPreferencesPanel persistenceScope={persistenceScope} defaultAutosaveDelaySeconds={defaultAutosaveDelaySeconds} accountState={isSignedIn ? 'signed-in' : entitlement.isLoadingEntitlement || entitlementUnavailable ? 'unavailable' : 'guest'} onOpenLocations={(opener) => openUtility('storage', opener)} /></div>
        {!activeUtility && isSignedIn ? (
          <div className="mt-4">
            <AccountMcpUsageSection presentation="summary" onOpenDetails={openBilling} />
          </div>
        ) : null}
        {!activeUtility && isContributor ? (
          <div className="mt-4">
            <ContributorProfilePanel access={contributorAccess} presentation="summary" onOpenDetails={() => openUtility('contributor')} />
          </div>
        ) : null}
        {visibleGroups.map((group) => (
          <section key={group.id} className="mt-5" aria-labelledby={`profile-${group.id}-heading`}>
            <EnvironmentSectionHeading id={`profile-${group.id}-heading`} title={group.title} meta={`${group.items.length} ${group.items.length === 1 ? 'utility' : 'utilities'}`} />
            {[...group.items].sort((left, right) => Number(right.target === 'storage') - Number(left.target === 'storage')).map((item) => {
              const record = toRecord(item);
              return <CompactSettingRow key={item.id} item={record} selected={false} onOpen={() => openUtility(item.target, document.getElementById(`environment-object-${item.id}`))} />;
            })}
          </section>
        ))}
        {!visibleGroups.length ? <p role="status" className="py-4 text-sm text-[var(--cf-text-muted)]">No Profile utilities match this search.</p> : null}
        {activeUtility ? (
          <EnvironmentToolLayer
            railOwned
            closeControlRef={toolCloseControl}
            manageHistory={activeUtility !== 'storage'}
            id="profile-utility-title"
            eyebrow={activeUtility === 'storage' ? 'Profile' : activeUtility === 'billing' ? 'Plan & billing' : activeUtility === 'identity' ? 'Identity & security' : activeUtility === 'owner' ? 'Owner access' : 'Contributor'}
            title={activeUtility === 'storage' ? 'Locations & connections' : activeUtility === 'billing' ? 'Manage access, billing, and usage' : activeUtility === 'identity' ? 'Manage your account' : activeUtility === 'owner' ? 'Protected CardForge operations' : 'Your contribution access and work'}
            summary={activeUtility === 'billing'
              ? 'Review your access, update payment details, view invoices, change plans, or cancel.'
              : activeUtility === 'storage' ? 'See where your Sets are saved and manage their locations.'
              : activeUtility === 'identity'
                ? 'Update your profile, verified addresses, sign-in methods, devices, and security settings.'
                : activeUtility === 'owner'
                  ? 'Privileged operational controls are composed here by their owning features. Provider credentials and provider-native configuration remain with each provider.'
                  : 'Personal access and progress live with your profile. Shared assets and campaigns remain in Library.'}
            closeLabel="Close profile tool"
            onClose={closeUtility}
          >
            <section id="profile-utility-surface" tabIndex={-1} className="outline-none">
              {activeUtility === 'storage' ? (
                <AccountProjectWorkspaceBoundary persistenceScope={persistenceScope} canUseProjectFiles={experience.capabilities.canUseProjectFiles}>
                  <WorkspaceUpdatesBoundary scope={persistenceScope}>
                    <GoogleDrivePreviewWarmupBoundary enabled={isSignedIn}>
                      {storageResult ? <EnvironmentBoundaryNotice title={storageResult.title} message={storageResult.message} /> : null}
                      <ProfileLocations persistenceScope={persistenceScope} isSignedIn={isSignedIn} canUseProjectFiles={experience.capabilities.canUseProjectFiles}>
                        {storageConnections ?? <EnvironmentBoundaryNotice title="Location tools are unavailable" message="Existing work remains unchanged." />}
                      </ProfileLocations>
                    </GoogleDrivePreviewWarmupBoundary>
                  </WorkspaceUpdatesBoundary>
                </AccountProjectWorkspaceBoundary>
              ) : activeUtility === 'billing' ? (
                <>
                  <span id="account-and-billing" className="sr-only" aria-hidden="true" />
                  <AccountPlanBillingUtility
                    checkoutStatus={checkoutStatus}
                    entitlement={entitlement}
                    entitlementState={entitlement.entitlementStatus}
                    initialPlanIntent={initialPlanIntent}
                    isContributor={isContributor}
                    isOwner={isOwner}
                    onRetryEntitlement={() => { void entitlement.refreshEntitlement({ force: true }); }}
                    planLabel={planLabel}
                    plans={plans}
                  />
                </>
              ) : activeUtility === 'identity' ? (
                <>
                  <span id="profile-native-controls" className="sr-only" aria-hidden="true" />
                  <ProfileManagementPage authConfigured={entitlement.authConfigured} />
                </>
              ) : activeUtility === 'owner' ? (
                <OwnerProfileOperations
                  initialWorkspace={initialOwnerWorkspace}
                />
              ) : (
                <ContributorProfilePanel access={contributorAccess} />
              )}
            </section>
          </EnvironmentToolLayer>
        ) : null}
      </>
    </EnvironmentShell>
  );
}
