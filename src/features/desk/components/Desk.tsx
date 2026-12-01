"use client";

import { zoneAction, getWorkActions } from '../model/desk';

import Link from 'next/link';
import { SelectedDriveFileActions } from '@/features/project/client/locations';
import { createDeskReturnHref } from '@/features/app-shell/client/navigation';
import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Boxes,
  Cloud,
  FileArchive,
  HardDrive,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  ENVIRONMENT_ZONES,
  deriveCreatorSurfaceContext,
  EnvironmentBoundaryNotice,
  EnvironmentShell,
  EnvironmentSearch,
  isActionApplicable,
  EnvironmentStatus,
  EnvironmentToolLayer,
} from '@/features/app-shell/client/environment';
import type { DesignToolIntent, WorkbenchBusinessIdentity } from '@/features/creator-workbench/client';
import { markSignUpIntent } from '@/features/analytics/client/tracking';
import { PublicAuthControls } from '@/features/account/client/auth';
import type { AccountExperienceProjection } from '@/features/account/client/experience';
import { DEFAULT_EXPERIENCE_SETTINGS, type StudioAutosaveDelaySeconds } from '@/features/experience-settings/client';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogFooter, AlertDialogHeader } from '@/components/ui/alert-dialog';
import { CardEditDiscardContent } from '@/features/artifact-edit/client';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { hasCardBacking, type DisplayCard } from '@/domain/rendering';
import { OutputActivityProvider, OutputActivityStatus } from '@/features/card-generator/client/output-activity';
import type { CardFace } from '@/domain/cards';
import { ArtifactScene, type ArtifactSceneHandle, AuthoredObjectPreview } from '@/features/card-rendering/client';
import type { ContributorAccessSessionState } from '@/features/contributor-access/client';
import { usePipelineReviewNotices } from '@/features/pipeline/client/review-notices';
import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { useCardEditLifecycle } from '@/features/project/client/useCardEditLifecycle';
import {
  requestBrowserWorkspaceRecovery,
  WorkspaceUpdateNotices,
  useBrowserStoragePersistence,
  useBrowserWorkspaceSaveStatus,
  useProjectDownload,
} from '@/features/project/client/ui';
import {
  getAccountLibraryWorkPreview,
  DefaultWorkLocationControl,
  SetTrashDialog,
  StorageLocationProvider,
  WorkLocationDialog,
  type AccountLibraryItem,
} from '@/features/storage-management/client';
import { createAuthRouteHref } from '@/infrastructure/auth/clerk';

import {
  workSource,
  getCardTitle,
  workDetailRecord,
  type DeskAccountStatus,
} from '../model/desk';
import { DeskContextRail } from './DeskContextRail';
import { DeskQuickActions } from './DeskQuickActions';
import { DeskOverviewSurface } from './DeskOverviewSurface';
import { FocusedWorkSurface } from './FocusedWorkSurface';
import { DeskPipelineTool } from './DeskPipelineTool';
import { DeskDialogs } from './DeskDialogs';
import { useDeskController } from '../hooks/useDeskController';
import styles from './Desk.module.css';

const DeskToolLoading = () => (
  <div role="status" aria-live="polite" className="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-[var(--cf-text-muted)]">
    Loading workspace tools…
  </div>
);

const PipelineContributionPanel = dynamic(() => import(
  '@/features/pipeline/client/contribution-panel'
).then((module) => module.PipelineContributionPanel), { loading: DeskToolLoading });
const DeskGenerationWorkspace = dynamic(() => import(
  '@/features/card-generator/client/generation-workspace'
).then((module) => module.GenerationWorkspace), { ssr: false, loading: DeskToolLoading });
const DeskDesignWorkspace = dynamic(() => import(
  '@/features/creator-workbench/client'
).then((module) => module.CreatorWorkbench), { ssr: false, loading: DeskToolLoading });
const DeskCampaignWorkspace = dynamic(() => import(
  '@/features/marketing-content/client'
).then((module) => module.CampaignLibraryWorkspace), { ssr: false, loading: DeskToolLoading });
const DeskPublishedWorkspace = dynamic(() => import(
  '@/features/pipeline/client'
).then((module) => module.OwnPublishedDeskWorkspace), { ssr: false, loading: DeskToolLoading });

export type { DeskAccountStatus } from '../model/desk';

export interface DeskProps {
  defaultAutosaveDelaySeconds?: StudioAutosaveDelaySeconds;
  businessIdentity: WorkbenchBusinessIdentity;
  persistenceScope: ProjectPersistenceScope;
  experience: AccountExperienceProjection;
  initialFocusedWorkId?: string | null;
  initialFocusedArtifactId?: string | null;
  initialTool?: 'design' | 'generate' | 'output' | 'pipeline' | null;
  initialContributorAccess: ContributorAccessSessionState;
  initialReturnContextKey?: string | null;
  accessStatus?: DeskAccountStatus;
  securityStatus?: DeskAccountStatus;
  storageConnections?: ReactNode;
}

const WorkSourceIcon = ({ item, className }: { item: AccountLibraryItem; className?: string }) => {
  const source = workSource(item);
  const Icon = source === 'device'
    ? Boxes
    : source === 'assistant-draft'
      ? Sparkles
      : source === 'local-folder'
        ? FileArchive
        : Cloud;
  return <Icon className={className} aria-hidden="true" />;
};

const workPreviewFallbackLabel = (item: AccountLibraryItem): string => {
  const preview = getAccountLibraryWorkPreview(item);
  if (preview.kind !== 'fallback') return '';
  if (preview.reason === 'permission-required') return 'Permission required for preview';
  if (preview.reason === 'unavailable') return 'Preview unavailable';
  return item.references.campaignId ? 'No media attached' : 'No visual preview';
};

function DeskWorkPreview({ item }: { item: AccountLibraryItem }) {
  const [imageFailed, setImageFailed] = useState(false);
  const preview = getAccountLibraryWorkPreview(item);
  const previewKey = preview.kind === 'image' ? preview.url : preview.kind === 'fallback' ? preview.reason : preview.kind;
  useEffect(() => setImageFailed(false), [previewKey]);
  if (preview.kind === 'image' && !imageFailed) {
    return <img src={preview.url} alt="" className={styles.remoteWorkPreview} onError={() => setImageFailed(true)} />;
  }
  return <div className={styles.sourceFallback}><WorkSourceIcon item={item} /><span>{imageFailed ? 'Preview unavailable' : workPreviewFallbackLabel(item)}</span></div>;
}

const deskStorageStatusLabel = (sourceStatuses: readonly { phase: string }[]): string => {
  const phases = new Set(sourceStatuses.map((source) => source.phase).filter((phase) => phase !== 'ready' && phase !== 'empty'));
  if (!phases.size) return 'Storage ready';
  const labels: Record<string, string> = {
    loading: 'Storage checking',
    unavailable: 'Storage unavailable',
    'permission-required': 'Storage permission required',
    expired: 'Storage sign-in expired',
    incomplete: 'Storage partially loaded',
  };
  return [...phases].map((phase) => labels[phase] ?? 'Storage needs attention').join(' · ');
};

export function Desk(props: DeskProps) {
  return <OutputActivityProvider><DeskContent {...props} /></OutputActivityProvider>;
}

function DeskContent({
  defaultAutosaveDelaySeconds = DEFAULT_EXPERIENCE_SETTINGS.studioAutosaveDelaySeconds,
  businessIdentity,
  persistenceScope,
  experience,
  initialFocusedWorkId,
  initialFocusedArtifactId,
  initialTool = null,
  initialContributorAccess,
  initialReturnContextKey,
  accessStatus,
  securityStatus,
  storageConnections,
}: DeskProps) {
  const artifactSceneRef = useRef<ArtifactSceneHandle>(null);
  const transitionToDesk = useCallback((commit: () => void) => {
    if (artifactSceneRef.current) artifactSceneRef.current.returnToDesk(commit);
    else commit();
  }, []);
  const { toast } = useToast();
  const pipelineNotices = usePipelineReviewNotices(experience.signedIn && experience.contributor.canReview, persistenceScope);
  const browserSaveStatus = useBrowserWorkspaceSaveStatus();
  const browserStoragePersistence = useBrowserStoragePersistence();
  const [generationRevisionScopeIds, setGenerationRevisionScopeIds] = useState<string[]>([]);
  const [designIntent, setDesignIntent] = useState<DesignToolIntent | null>(null);
  const [storageOpen, setStorageOpen] = useState(false);
  const [libraryPickerOpen, setLibraryPickerOpen] = useState(false);
  const cardEdit = useCardEditLifecycle<AccountLibraryItem>(persistenceScope, true);
  const artifactEditSession = cardEdit.session;
  const artifactEditItem = cardEdit.presentation;
  const artifactEditId = artifactEditSession?.card.uniqueId ?? null;
  const [artifactDiscardOpen, setArtifactDiscardOpen] = useState(false);
  const [touchMultiSelect, setTouchMultiSelect] = useState(false);
  const pendingArtifactExitRef = useRef<{ scope: ProjectPersistenceScope; session: typeof artifactEditSession; resume: () => void } | null>(null);
  const requestCardEditHistoryExit = useCallback((resume: () => void) => {
    pendingArtifactExitRef.current = { scope: persistenceScope, session: artifactEditSession, resume };
    setArtifactDiscardOpen(true);
  }, [artifactEditSession, persistenceScope]);
  const {
    rememberDeskBeforeLeaving,
    actions,
    addLibrarySetToDesk,
    deskMembership,
    librarySetItems,
    removeSetFromDesk,
    activeWorkId,
    addGeneratedCards,
    reviseGeneratedCards,
    allArtifactsSelected,
    allVisibleCardsSelected,
    applyNewTag,
    availableFields,
    beginDeskDrag,
    beginDeskMarquee,
    cardQuery,
    cardStageRef,
    closeRemoteWorkspace,
    closeEditDialog,
    createPublishedWorkingCopy,
    closeContextStudio,
    completeOutputHandoff,
    preparedOutputSave,
    retryPreparedOutput,
    completeStudioDocumentHandoff,
    closeGenerate,
    closePipelineSubmission,
    commitRename,
    confirmDirtyClose,
    createFromPublishedSet,
    createOpen,
    createWork,
    focusOpenedSetFile,
    creatingPublishedSetId,
    deskArrival,
    deskPositions,
    deskSceneReady,
    deskWorldSize,
    deskCamera,
    deskMarquee,
    deskViewPreferences,
    detail,
    dirtyCloseRequested,
    dirtyCloseToDesk,
    duplicateSelectedCards,
    duplicateWork,
    effectiveMoveTargetId,
    endDeskDrag,
    endDeskMarquee,
    focusWork,
    focusArtifactContext,
    focusedCards,
    focusedItem,
    focusedLocalSetId,
    focusedSet,
    workingLocationStatus,
    onWorkLocationChanged,
    generationCards,
    generationSet,
    generatorSelectedBackingTemplateId,
    generatorSelectedTemplateId,
    inspectItem,
    inspectorItem,
    interactionSession,
    isSignedIn,
    latestGeneratedIds,
    locationItem,
    moveDeskDrag,
    moveDeskMarquee,
    nudgeDeskSelection,
    moveSelectedCards,
    openContextStudio,
    openCreateMenu,
    openPipelineSubmission,
    openWorkLane,
    organization,
    organizedGroups,
    otherSets,
    pendingDeleteCards,
    pendingDeleteWork,
    preparingWorkId,
    preparationStatus,
    dismissPreparationStatus,
    reviewWork,
    closeReviewWork,
    openTestSetOutput,
    pipelineSubmitSetId,
    projection,
    publishedSets,
    publishedSetsFailure,
    publishedSetsLoading,
    query,
    removeGeneratedCards,
    reflectiveGroupings,
    refreshDeskSources,
    requestDeskReturn,
    renameDraft,
    renaming,
    reorderSelectedCard,
    richTextHighlightColor,
    remoteWorkspaceItem,
    actionError,
    runAction,
    runWorkAction,
    searchRef,
    selectedCard,
    selectedCardIndex,
    selectedCards,
    selectedDeskIds,
    selectedWorkItems,
    selectDeskWork,
    selectionScope,
    setCardPositions,
    setActiveToolDirty,
    setGenerationToolDirty,
    setCardQuery,
    setCardsTag,
    setCreateOpen,
    setDirtyCloseRequested,
    setGeneratorSelectedBackingTemplateId,
    setGeneratorSelectedTemplateId,
    setInspectorWorkId,
    setInteractionSession,
    setLatestGeneratedIds,
    setLocationItem,
    setMoveTargetId,
    setPendingDeleteCards,
    setPendingDeleteWork,
    setPublishedSets,
    setPublishedSetsFailure,
    setPublishedSetsLoading,
    setQuery,
    setRenameDraft,
    setRenaming,
    setSelectedCardIds,
    setShowGrid,
    setSnapToGrid,
    setTagDraft,
    setTagFilter,
    undoLastBulkRevision,
    resetToDesk,
    returnToSet,
    shouldSuppressActivation,
    showGrid,
    showTemplateTool,
    snapToGrid,
    sourceFacets,
    tagFacets,
    typeFacets,
    activeDeskViews,
    availableDeskViews,
    sortedCards,
    studioTool,
    surfaceRef,
    tagDraft,
    tagFilter,
    templates,
    updateOrganization,
    updateSelectedWorkOrganization,
    viewGeneratedCards,
    viewer,
    visibleCards,
    visibleWork,
    workCards,
    workFootprint,
    workGridRef,
    workWorldRef,
    workItems,
    workTemplate,
    zones,
  } = useDeskController({
    protectedEditWorkId: artifactEditSession?.scope === persistenceScope ? artifactEditItem?.id : null,
    cardEditDirty: cardEdit.dirty,
    requestCardEditExit: requestCardEditHistoryExit,
    defaultAutosaveDelaySeconds,
    transitionToDesk,
    persistenceScope,
    experience,
    initialFocusedWorkId,
    initialFocusedArtifactId,
    initialTool,
    initialReturnContextKey,
    accessStatus,
    securityStatus,
  });
  const remoteWorkspacePreview = remoteWorkspaceItem ? getAccountLibraryWorkPreview(remoteWorkspaceItem) : null;
  const storageStatusLabel = deskStorageStatusLabel(projection.sourceStatuses);
  const activeTool = interactionSession.toolStack.at(-1) ?? null;
  const focusedArtifactId = interactionSession.focusPath.artifactId;
  const focusedArtifact = focusedArtifactId
    ? focusedCards.find((card) => card.uniqueId === focusedArtifactId) ?? null
    : null;
  const artifactEditing = Boolean(focusedArtifactId && artifactEditId === focusedArtifactId
    && artifactEditSession?.scope === persistenceScope && artifactEditSession.setId === interactionSession.focusPath.setId);
  // A removed Set must not unmount the editor before the creator can copy a
  // rejected draft. Never carry this presentation across persistence scopes.
  const retainedEditItem = artifactEditing && artifactEditSession?.scope === persistenceScope ? artifactEditItem : null;
  const presentedFocusedItem = focusedItem ?? retainedEditItem;
  const presentedWork = retainedEditItem && !visibleWork.some((item) => item.id === retainedEditItem.id)
    ? [...visibleWork, retainedEditItem] : visibleWork;
  const primarySelectedSet = visibleWork.find((item) => selectedDeskIds.includes(item.id)) ?? null;
  const creatorSurface = deriveCreatorSurfaceContext({
    session: interactionSession,
    toolActive: Boolean(storageOpen || remoteWorkspaceItem || activeTool),
    activity: artifactEditing || activeTool?.toolId === 'design'
      ? 'edit'
      : storageOpen || remoteWorkspaceItem || activeTool
        ? 'task'
        : 'none',
  });
  const contextDepth = creatorSurface.depth;
  const presentation = creatorSurface.presentation;
  useEffect(() => {
    setTouchMultiSelect(false);
  }, [focusedLocalSetId]);
  useEffect(() => {
    if (contextDepth !== 'set') setTouchMultiSelect(false);
  }, [contextDepth]);

  const toolName = storageOpen ? 'Locations'
    : remoteWorkspaceItem?.references.campaignId ? 'Campaign workspace'
      : remoteWorkspaceItem?.references.pipelineLineageId ? 'Published work'
        : activeTool?.toolId === 'design' ? 'Design'
          : activeTool?.toolId === 'generate' ? (generationRevisionScopeIds.length ? 'Edit selected' : 'Generate')
            : activeTool?.toolId === 'output' ? 'Output'
              : activeTool?.toolId === 'pipeline' ? 'Pipeline'
                : undefined;
  const designCard = (card: DisplayCard, face: CardFace = 'front') => {
    const template = face === 'back' ? card.backingTemplate : card.template;
    if (!template?.id || !focusedLocalSetId) return;
    const selected = selectedCards.some((candidate) => candidate.uniqueId === card.uniqueId) ? selectedCards : [card];
    const compatibleSelection = selected.every((candidate) => (
      face === 'back' ? candidate.backingTemplate?.id === template.id : candidate.template.id === template.id
    ));
    const artifactIds = compatibleSelection ? selected.map((candidate) => candidate.uniqueId) : [card.uniqueId];
    if (!compatibleSelection && selected.length > 1) {
      toast({
        title: 'Designing the focused Template',
        description: 'The selection uses different Templates, so this Design scope starts with the focused Artifact only. Edit one design group at a time to avoid changing unrelated layouts.',
      });
    }
    closeEditDialog();
    setDesignIntent({ kind: 'artifact-design', artifactIds, face, templateId: template.id });
    if (activeTool?.toolId !== 'design') openContextStudio(focusedLocalSetId, 'design', template.id);
  };
  useEffect(() => { pendingArtifactExitRef.current = null; setArtifactDiscardOpen(false); }, [persistenceScope]);
  useEffect(() => {
    const pending = pendingArtifactExitRef.current;
    if (pending && pending.session !== artifactEditSession) { pendingArtifactExitRef.current = null; setArtifactDiscardOpen(false); }
  }, [artifactEditSession]);
  const startArtifactEdit = (artifactId: string) => {
    if (cardEdit.session && cardEdit.dirty) { toast({ title: 'Card draft still open', description: `Return to ${cardEdit.session.cardName} to save or discard your draft before editing another card.` }); return; }
    if (!focusedLocalSetId || !cardEdit.begin(focusedLocalSetId, artifactId, focusedItem ?? undefined)) { toast({ title: 'Card unavailable', description: 'Refresh this Set before editing. No work was changed.', variant: 'destructive' }); return; }
  };
  const finishArtifactEdit = () => {
    cardEdit.clear();
  };
  const requestArtifactExit = (afterExit: () => void) => {
    if (!artifactEditing) { afterExit(); return; }
    if (cardEdit.requestClose() === 'closed') {
      finishArtifactEdit();
      afterExit();
      return;
    }
    pendingArtifactExitRef.current = { scope: persistenceScope, session: artifactEditSession, resume: afterExit };
    setArtifactDiscardOpen(true);
  };
  const confirmArtifactDiscard = () => {
    const pending = pendingArtifactExitRef.current;
    pendingArtifactExitRef.current = null;
    setArtifactDiscardOpen(false);
    if (!pending || pending.scope !== persistenceScope || pending.session !== artifactEditSession) return;
    finishArtifactEdit();
    pending.resume();
  };
  const openSelectedRevision = () => {
    if (!focusedItem || !selectedCards.length) return;
    setGenerationRevisionScopeIds(selectedCards.map((card) => card.uniqueId));
    openWorkLane(focusedItem, 'generate', selectedCards[0]);
  };
  const closeDesignContext = () => {
    setDesignIntent(null);
    closeContextStudio();
  };
  const closeActiveTool = () => {
    if (storageOpen) { setStorageOpen(false); return; }
    if (remoteWorkspaceItem) { closeRemoteWorkspace(); return; }
    if (activeTool?.dirty) {
      setDirtyCloseRequested(true);
      return;
    }
    if (activeTool?.toolId === 'pipeline') closePipelineSubmission();
    else if (activeTool?.toolId === 'generate') { setGenerationRevisionScopeIds([]); closeGenerate(); }
    else closeDesignContext();
  };
  const storageNeedsAttention = projection.failures.length > 0
    || projection.sourceStatuses.some((source) => source.phase === 'loading' || source.phase === 'incomplete' || source.phase === 'unavailable' || source.phase === 'permission-required' || source.phase === 'expired');
  const storageHasIssue = projection.failures.length > 0
    || projection.sourceStatuses.some((source) => source.phase === 'incomplete' || source.phase === 'unavailable' || source.phase === 'permission-required' || source.phase === 'expired');
  const downloadSelectedSet = useProjectDownload({
    canUseProjectFiles: experience.capabilities.canUseProjectFiles,
    setId: focusedLocalSetId,
    toast,
  });
  const saveStatusLabel = browserSaveStatus === 'saving'
    ? 'Saving local working copy…'
    : browserSaveStatus === 'failed'
      ? 'Local working copy not saved'
      : 'Local working copy saved';
  const protectLocalWork = async () => {
    const nextStatus = await browserStoragePersistence.requestPersistence();
    if (nextStatus === 'persistent') {
      toast({
        title: 'Local work protected',
        description: 'This browser granted stronger eviction protection. Keep a separate project backup for device loss or browser cleanup.',
      });
      return;
    }
    toast({
      title: nextStatus === 'best-effort' ? 'Browser kept best-effort storage' : 'Persistent storage unavailable',
      description: 'Your working copy remains saved locally, but this browser did not grant stronger eviction protection. Keep a separate project backup.',
    });
  };

  return (
    <div className={styles.creatorEnvironment} data-desk-arrival-phase={deskArrival.phase}>
      <ArtifactScene ref={artifactSceneRef} activeSetId={focusedLocalSetId}>
      <div inert={Boolean(reviewWork)} style={{height:"100%",minHeight:0,position:"relative",isolation:"isolate",zIndex:0}}>
      <EnvironmentShell
        ariaLabel="CardForge Desk"
        brand={{ src: '/brand/cardforge-studio/brand-mark.svg', alt: 'CardForge' }}
        viewer={viewer}
        zones={zones.length ? zones : ENVIRONMENT_ZONES.filter((zone) => zone.id === 'desk' || zone.id === 'library' || zone.id === 'profile')}
        activeZone="desk"
        onActiveZoneNavigate={() => requestArtifactExit(requestDeskReturn)}
        onNavigateAway={(href) => requestArtifactExit(() => { rememberDeskBeforeLeaving(); projection.router.push(href); })}
        viewportPolicy="desk"
        primaryScroll="contained"
        detail={detail}
        detailContent={<>{actionError ? <p role="alert" className="text-sm text-destructive">{actionError}</p> : null}{inspectorItem?.references.driveFileId ? <SelectedDriveFileActions key={inspectorItem.id} fileId={inspectorItem.references.driveFileId} accountId={inspectorItem.references.driveAccountId} name={inspectorItem.name} localSetId={inspectorItem.references.localSetId} disabled={!experience.signedIn || !experience.capabilities.canUseProjectFiles} onChanged={projection.refresh} onOpenCopy={(id) => projection.router.push(id ? createDeskReturnHref(`set:${id}`) : "/account")} /> : null}</>}
        actionContext={focusedItem ? workDetailRecord(focusedItem) : null}
        actions={actions}
        accountControlLabel="Account and notifications"
        accountControl={<><WorkspaceUpdateNotices pipelineReview={experience.signedIn && experience.contributor.canReview ? {
          ...pipelineNotices,
          dismiss: id => pipelineNotices.acknowledge(id, 'dismissed'),
          open: target => {
            if (activeTool?.dirty) { toast({ title: 'Finish the current changes first', description: 'Save or close the open tool before reviewing a Pipeline revision.' }); return false; }
            requestArtifactExit(() => projection.router.push(`/account?${new URLSearchParams({ section: 'library', scope: 'pipeline', reviewSubmission: target.submissionId, reviewLineage: target.lineageId })}`));
            return true;
          },
        } : undefined} /><PublicAuthControls /></>}
        showPrimaryAction={!focusedItem && !storageOpen && !activeTool}
        primaryAction={zoneAction('desk.create-set', 'New Set', 'tool-opened')}
        contextBand={contextDepth === 'desk' && (!focusedItem || focusedLocalSetId) ? undefined : <DeskContextRail
          depth={contextDepth === 'desk' && focusedItem && !focusedLocalSetId ? 'work' : contextDepth}
          workId={focusedItem?.id}
          workActions={focusedItem && !focusedLocalSetId ? getWorkActions(focusedItem, true, experience.contributor.canSubmit, experience.capabilities.canUseProjectFiles, experience.owner && experience.signedIn).filter(action => isActionApplicable(action, { objectKind: focusedItem.kind, sources: workDetailRecord(focusedItem).actionSources, viewer })) : undefined}
          onWorkAction={action => { if (focusedItem) runWorkAction(focusedItem, action); }}
          setName={focusedItem?.name}
          artifactName={artifactEditing ? artifactEditSession?.cardName : focusedArtifact ? getCardTitle(focusedArtifact, selectedCardIndex) : undefined}
          toolName={toolName}
          toolDirty={activeTool?.dirty}
          localSet={Boolean(focusedLocalSetId)}
          linkedFolderSetId={focusedLocalSetId && focusedItem?.references.localFolder && experience.capabilities.canUseProjectFiles ? focusedLocalSetId : undefined}
          onFolderSaved={onWorkLocationChanged}
          workingLocationStatus={workingLocationStatus}
          renaming={renaming}
          renameDraft={renameDraft}
          selectedDeskCount={selectedDeskIds.length}
          selectedArtifactCount={selectedCards.length}
          openWorkCount={visibleWork.length}
          camera={deskCamera}
          onBack={() => { setRenaming(false); requestArtifactExit(returnToSet); }}
          onReturnToDesk={() => { setRenaming(false); requestArtifactExit(requestDeskReturn); }}
          onCloseTool={closeActiveTool}
          onOpenSelectedSet={() => { if (primarySelectedSet) focusWork(primarySelectedSet); }}
          onClearDeskSelection={() => setInteractionSession((current) => ({ ...current, deskSelection: [], deskSelectionAnchorId: null }))}
          onNudgeDeskSelection={nudgeDeskSelection}
          onRenameDraftChange={setRenameDraft}
          onCommitRename={commitRename}
          onToggleRenaming={() => setRenaming((current) => !current)}
          onOpenWork={() => { if (focusedItem) openWorkLane(focusedItem, 'open'); }}
          artifactId={focusedArtifactId ?? undefined}
          onOpenDesign={(face) => focusedArtifact ? requestArtifactExit(() => designCard(focusedArtifact, face)) : focusedLocalSetId && openContextStudio(focusedLocalSetId, 'design')}
          onDesignArtifactCopy={(face) => { if (focusedArtifact) designCard(focusedArtifact, face); }}
          onOpenGenerate={() => { if (focusedItem) { setGenerationRevisionScopeIds([]); openWorkLane(focusedItem, 'generate'); } }}
          onOpenLocation={() => { if (focusedItem) setLocationItem(focusedItem); }}
          onDownloadSet={() => { void downloadSelectedSet(); }}
          onDuplicateWork={() => { if (focusedItem) duplicateWork(focusedItem); }}
          onOpenOutput={() => { if (focusedItem) openWorkLane(focusedItem, 'export'); }}
          onInspect={() => { if (focusedItem) inspectItem(focusedItem); }}
          onDeleteWork={() => { if (focusedItem) setPendingDeleteWork(focusedItem); }}
          onEditArtifact={() => { if (focusedArtifactId) startArtifactEdit(focusedArtifactId); }}
          onReviseSelected={openSelectedRevision}
          onDuplicateSelected={duplicateSelectedCards}
          onDeleteSelected={() => setPendingDeleteCards(selectedCards)}
        />}
        presentation={presentation}
        focusReturnId={inspectorItem ? `set-info-${inspectorItem.id}` : undefined}
        surfaceRef={surfaceRef}
        quickActionsContent={<DeskQuickActions
          depth={contextDepth}
          selectedCount={contextDepth === 'desk' ? selectedDeskIds.length : selectedCards.length}
          multiSelectActive={contextDepth === 'set' && touchMultiSelect}
          onMultiSelectChange={contextDepth === 'set' ? setTouchMultiSelect : undefined}
          onFitWork={contextDepth === 'desk' && deskArrival.ready ? deskCamera.fit : undefined}
          onFitSelection={contextDepth === 'desk' && deskArrival.ready ? deskCamera.fitSelection : undefined}
          onSelectShown={contextDepth === 'set' && visibleCards.length ? () => setSelectedCardIds((current) => [...new Set([...current, ...visibleCards.map((card) => card.uniqueId)])]) : undefined}
          onClearSelection={contextDepth === 'desk'
            ? () => setInteractionSession((current) => ({ ...current, deskSelection: [], deskSelectionAnchorId: null }))
            : contextDepth === 'set'
              ? () => setSelectedCardIds([])
              : undefined}
        />}
        statusContent={<>
          {cardEdit.dirty && artifactEditSession && !artifactEditing ? <EnvironmentStatus
            label={`Resume draft · ${artifactEditSession.cardName}`}
            compactLabel="Resume draft"
            tone="warning"
            title={`Return to your unsaved card in ${artifactEditItem?.name ?? 'its Set'}`}
            onClick={() => projection.router.push(`/account?${new URLSearchParams({ focus: `set:${artifactEditSession.setId}`, artifact: artifactEditSession.card.uniqueId })}`)}
          /> : null}
          <EnvironmentStatus label={saveStatusLabel} compactLabel={browserSaveStatus === 'failed' ? 'Save failed' : browserSaveStatus === 'saving' ? 'Saving locally' : 'Saved locally'} tone={browserSaveStatus === 'failed' ? 'danger' : browserSaveStatus === 'saving' ? 'warning' : 'success'} onClick={requestBrowserWorkspaceRecovery} title="Open browser workspace, recovery, and backup tools" />
          <EnvironmentStatus label={storageStatusLabel} compactLabel={storageHasIssue ? 'Check storage' : storageNeedsAttention ? 'Checking storage' : 'Storage'} icon={HardDrive} tone={storageNeedsAttention ? 'warning' : 'success'} onClick={() => setStorageOpen(true)} title="Open Locations & connections" />
          <EnvironmentStatus label={projection.isLoading ? 'Refreshing workspace' : `${visibleWork.length} visible work`} tone={projection.isLoading ? 'warning' : 'neutral'} />
          <OutputActivityStatus />
          {browserStoragePersistence.status === 'best-effort' ? (
            <EnvironmentStatus label="Protect local work" icon={ShieldCheck} tone="warning" onClick={() => { void protectLocalWork(); }} title="Ask this browser for stronger local storage protection" />
          ) : null}
          {browserStoragePersistence.status === 'unavailable' ? (
            <EnvironmentStatus label="Storage protection unavailable" icon={ShieldCheck} tone="warning" title="This browser could not check persistent storage protection" />
          ) : null}
        </>}
        footerContent={focusedItem ? <span>{focusedItem.name}</span> : isSignedIn ? <span>Private creator desk</span> : (
          <span className="flex items-center gap-3">
            <span>Local creator desk</span>
            <Link className="font-semibold text-[var(--cf-accent-strong)] underline-offset-4 hover:underline" href={createAuthRouteHref('/sign-in', '/account')} prefetch={false}>Sign in</Link>
            <Link className="font-semibold text-[var(--cf-accent-strong)] underline-offset-4 hover:underline" href={createAuthRouteHref('/sign-up', '/account')} prefetch={false} onClick={markSignUpIntent}>Create account</Link>
          </span>
        )}
        search={contextDepth === 'desk'
          ? <EnvironmentSearch label="Search Desk work" value={query} onChange={setQuery} inputRef={searchRef} />
          : contextDepth === 'set' && focusedLocalSetId
            ? <EnvironmentSearch label="Search cards in this Set" value={cardQuery} onChange={setCardQuery} inputRef={searchRef} />
            : undefined}
        onCommand={() => searchRef.current?.focus()}
        onAction={runAction}
        onCloseDetail={() => setInspectorWorkId(null)}
      >
        <div className={styles.spatialPlane} inert={deskArrival.phase === 'composing'} data-desk-plane data-studio-context={studioTool?.tool === 'design' ? 'true' : undefined} data-focused={Boolean(presentedFocusedItem)} data-artifact-focused={Boolean(interactionSession.focusPath.artifactId)}>
          {deskMembership.status === 'unavailable' ? <p role="alert">Desk placement is unavailable. Your device Sets remain visible; check browser storage before adding or removing Sets.</p> : null}
          <DeskOverviewSurface
            workItemsCount={Math.max(workItems.length, presentedWork.length)}
            preparationStatus={preparationStatus}
            onDismissPreparationStatus={dismissPreparationStatus}
            visibleWork={presentedWork}
            focusedItemId={presentedFocusedItem?.id ?? null}
            activeWorkId={activeWorkId}
            selectedIds={selectedDeskIds}
            positions={deskPositions}
            worldSize={deskWorldSize}
            marquee={deskMarquee}
            sceneReady={deskSceneReady}
            isLoading={projection.isLoading}
            failure={projection.failures[0] ?? null}
            sourceStatuses={projection.sourceStatuses}
            showGrid={showGrid}
            snapToGrid={snapToGrid}
            sourceFilters={deskViewPreferences.preferences.sources}
            sourceFacets={sourceFacets}
            typeFilters={deskViewPreferences.preferences.types}
            typeFacets={typeFacets}
            tagFilters={deskViewPreferences.preferences.tags}
            tagFacets={tagFacets}
            tagMatch={deskViewPreferences.preferences.tagMatch}
            updatesOnly={Boolean(deskViewPreferences.preferences.updatesOnly)}
            onUpdatesOnlyChange={(updatesOnly) => deskViewPreferences.update((current) => ({ ...current, updatesOnly }))}
            activeDeskViews={activeDeskViews}
            availableDeskViews={availableDeskViews}
            savedViews={deskViewPreferences.preferences.saved}
            activeRestrictionsLabel={`${activeDeskViews.map((view) => view === 'my-work' ? 'My work' : view === 'campaigns' ? 'Campaigns' : 'My published').join(' + ')}${deskViewPreferences.preferences.sources.length ? ` · ${deskViewPreferences.preferences.sources.length} source${deskViewPreferences.preferences.sources.length === 1 ? '' : 's'}` : ''}${deskViewPreferences.preferences.types.length ? ` · ${deskViewPreferences.preferences.types.length} type${deskViewPreferences.preferences.types.length === 1 ? '' : 's'}` : ''}${deskViewPreferences.preferences.tags.length ? ` · ${deskViewPreferences.preferences.tagMatch === 'all' ? 'all' : 'any'} ${deskViewPreferences.preferences.tags.length} tag${deskViewPreferences.preferences.tags.length === 1 ? '' : 's'}` : ''}`}
            selectedWorkItems={selectedWorkItems}
            workGridRef={workGridRef}
            workWorldRef={workWorldRef}
            camera={deskCamera}
            canUseProjectFiles={experience.capabilities.canUseProjectFiles}
            canSubmit={experience.contributor.canSubmit}
            renderWorkPreview={(item, featured, focused, face) => item.references.localSetId ? <AuthoredObjectPreview setId={item.references.localSetId} sceneHidden={focused} cards={workCards(item)} template={workTemplate(item)} label={item.name} size={featured ? 'large' : 'standard'} physicalScale emptyLabel={workCards(item).length ? undefined : 'Empty Set'} face={face} /> : <DeskWorkPreview item={item} />}
            previewArtifactIds={(item) => workCards(item).map((card) => card.uniqueId)}
            presentationSize={workFootprint}
            canFlipWork={(item) => workCards(item).some(hasCardBacking)}
            renderFocusedSurface={(item) => <FocusedWorkSurface canUseProjectFiles={experience.capabilities.canUseProjectFiles}
              canExportClean={experience.capabilities.canExportClean}
              item={item}
              localSetId={focusedLocalSetId ?? (retainedEditItem ? artifactEditSession?.setId ?? null : null)}
              remoteIcon={<WorkSourceIcon item={item} />}
              focusedCards={focusedCards}
              currentSet={focusedSet}
              templates={templates}
              visibleCards={visibleCards}
              sortedCards={sortedCards}
              groups={organizedGroups}
              organization={organization}
              availableFields={availableFields}
              reflectiveGroupings={reflectiveGroupings}
              selectedCards={selectedCards}
              selectedCard={selectedCard}
              selectedCardIndex={selectedCardIndex}
              allVisibleSelected={allVisibleCardsSelected}
              allArtifactsSelected={allArtifactsSelected}
              selectionScope={selectionScope}
              otherSets={otherSets}
              moveTargetId={effectiveMoveTargetId}
              tagFilter={tagFilter}
              tagDraft={tagDraft}
              latestGeneratedIds={latestGeneratedIds}
              showGrid={showGrid}
              snapToGrid={snapToGrid}
              touchMultiSelect={touchMultiSelect}
              session={interactionSession}
              setSession={setInteractionSession}
              stageRef={cardStageRef}
              onFocusArtifact={focusArtifactContext}
              onReturnToSet={returnToSet}
              onOpenWork={() => openWorkLane(item, 'open')}
              onOpenDesign={() => focusedLocalSetId && openContextStudio(focusedLocalSetId, 'design')}
              onDesignTemplate={(templateId) => focusedLocalSetId && openContextStudio(focusedLocalSetId, 'design', templateId)}
              onOpenGenerate={() => { setGenerationRevisionScopeIds([]); openWorkLane(item, 'generate'); }}
              onOrganizationChange={updateOrganization}
              onTagFilterChange={setTagFilter}
              onShowGridChange={() => setShowGrid((value) => !value)}
              onSnapToGridChange={() => setSnapToGrid((value) => !value)}
              onSelectionChange={setSelectedCardIds}
              onReorderSelected={reorderSelectedCard}
              onMoveTargetChange={setMoveTargetId}
              onMoveSelected={moveSelectedCards}
              onEditSelected={(artifactId) => { if (artifactId) startArtifactEdit(artifactId); }}
              editingArtifactId={artifactEditSession?.setId === interactionSession.focusPath.setId ? artifactEditId : null}
              editingCard={artifactEditSession?.scope === persistenceScope && artifactEditSession.setId === interactionSession.focusPath.setId ? artifactEditSession.card : null}
              editingCardName={artifactEditSession?.scope === persistenceScope ? artifactEditSession.cardName : null}
              onCancelArtifactEdit={() => requestArtifactExit(() => undefined)}
              onArtifactEditDirtyChange={(dirty) => { if (artifactEditing) cardEdit.setDirty(dirty); }}
              editDraft={artifactEditing ? cardEdit.draft : null}
              onEditDraftChange={cardEdit.setDraft}
              onSaveArtifact={(card) => {
                const result = cardEdit.save(card);
                if (result.kind === 'saved') { finishArtifactEdit(); return true; }
                toast({ title: 'Card was not updated', description: result.message, variant: 'destructive' });
                return false;
              }}
              onDesignArtifact={(card, face) => { finishArtifactEdit(); designCard(card, face); }}
              onDuplicateSelected={duplicateSelectedCards}
              onReviseSelected={openSelectedRevision}
              onDeleteSelected={() => setPendingDeleteCards(selectedCards)}
              onSetCardsTag={setCardsTag}
              onTagDraftChange={setTagDraft}
              onApplyNewTag={applyNewTag}
              onClearGenerated={() => { setLatestGeneratedIds([]); setSelectedCardIds([]); }}
              onMoveArtifacts={(positions) => focusedLocalSetId && setCardPositions(focusedLocalSetId, positions)}
            />}
            beginDrag={beginDeskDrag}
            beginMarquee={beginDeskMarquee}
            moveDrag={moveDeskDrag}
            moveMarquee={moveDeskMarquee}
            endDrag={endDeskDrag}
            endMarquee={endDeskMarquee}
            shouldSuppressActivation={shouldSuppressActivation}
            isOwner={experience.owner && experience.signedIn}
            onRunWorkAction={runWorkAction}
            onSelectWork={selectDeskWork}
            onQueryChange={setQuery}
            onSourceFiltersChange={(sources) => deskViewPreferences.update((current) => ({ ...current, sources }))}
            onTypeFiltersChange={(types) => deskViewPreferences.update((current) => ({ ...current, types }))}
            onTagFiltersChange={(tags) => deskViewPreferences.update((current) => ({ ...current, tags }))}
            onTagMatchChange={(tagMatch) => deskViewPreferences.update((current) => ({ ...current, tagMatch }))}
            onDeskViewsChange={(views) => deskViewPreferences.update((current) => ({ ...current, views: views.length ? views : ['my-work'] }))}
            onApplySavedView={(id) => { const saved = deskViewPreferences.preferences.saved.find((view) => view.id === id); deskViewPreferences.applySaved(id); if (saved?.query !== undefined) setQuery(saved.query); }}
            onSaveView={(name, includeSearch) => deskViewPreferences.saveCurrent(name, includeSearch ? query : undefined)}
            onResetViews={() => { setQuery(''); deskViewPreferences.reset(); }}
            onUpdateSelectedOrganization={updateSelectedWorkOrganization}
            onShowGridChange={() => setShowGrid((value) => !value)}
            onSnapToGridChange={() => setSnapToGrid((value) => !value)}
            onFocusWork={focusWork}
            onOpenLane={openWorkLane}
            onOpenLocation={setLocationItem}
            onOpenPipeline={openPipelineSubmission}
            onDuplicate={duplicateWork}
            onInspect={inspectItem}
            onDelete={setPendingDeleteWork}
            onRemoveFromDesk={(item) => { void removeSetFromDesk(item).catch(() => toast({ title: 'Desk placement could not be saved', description: 'Your device and provider work is unchanged.', variant: 'destructive' })); }}
            onAddFromLibrary={() => setLibraryPickerOpen(true)}
            onCreate={openCreateMenu}
            onRetry={refreshDeskSources}
            onNavigate={projection.router.push}
          />
          <Dialog open={libraryPickerOpen} onOpenChange={setLibraryPickerOpen}>
            <DialogContent><DialogHeader><DialogTitle>Add from Library</DialogTitle><DialogDescription>Choose a Set to prepare on this device. Once added, it is ready to open and edit. Removing it from Desk does not delete your work.</DialogDescription></DialogHeader>
              {deskMembership.status === 'unavailable' ? <p role="alert">Desk placement is unavailable. Your device work remains available; check browser storage before adding or removing Sets.</p> : null}
              {preparationStatus?.phase === 'error' ? <p role="alert">Could not {preparationStatus.operation === 'remove' ? 'remove' : 'prepare'} “{preparationStatus.name}”. {preparationStatus.message}</p> : null}
              {preparationStatus?.phase === 'preparing' ? <div role="status" aria-live="polite"><p>{preparationStatus.operation === 'remove' ? 'Removing' : 'Preparing'} “{preparationStatus.name}” {preparationStatus.operation === 'remove' ? 'from' : 'for'} Desk…</p><progress aria-label={`${preparationStatus.operation === 'remove' ? 'Removing' : 'Preparing'} ${preparationStatus.name}`} className="w-full" /></div> : null}
              <div className="max-h-[55vh] space-y-2 overflow-y-auto">
                {librarySetItems.map((item) => {
                  const added = Boolean(item.references.localSetId && deskMembership.ids.includes(item.references.localSetId));
                  return <div key={item.id} className="flex items-center justify-between gap-3 rounded border p-3"><div><strong>{item.name}</strong><p className="text-sm">{item.locations.map((location) => location.label).join(' · ')}</p>{added ? <p className="text-sm">On Desk</p> : null}</div>{added ? <Button type="button" variant="outline" aria-label={`Remove ${item.name} from Desk`} disabled={Boolean(preparingWorkId) || deskMembership.status !== 'ready'} onClick={() => { void removeSetFromDesk(item).catch(() => undefined); }}>Remove from Desk</Button> : <Button type="button" variant="outline" disabled={Boolean(preparingWorkId) || deskMembership.status !== 'ready'} onClick={() => { void addLibrarySetToDesk(item).catch(() => undefined); }}>{preparingWorkId === item.id ? 'Preparing…' : 'Add to Desk'}</Button>}</div>;
                })}
                {!projection.isLoading && librarySetItems.length === 0 ? <p>No Sets are available from connected sources.</p> : null}
                {projection.isLoading ? <p role="status">Checking connected sources…</p> : null}
              </div><Button type="button" variant="outline" onClick={() => setLibraryPickerOpen(false)}>Done</Button>
            </DialogContent>
          </Dialog>
        </div>
        {storageOpen ? <EnvironmentToolLayer
          id="desk-storage-title"
          eyebrow="Desk tool"
          title="Locations & connections"
          summary="Inspect storage health and choose project locations without leaving the Desk."
          closeLabel="Close locations and connections"
          onClose={() => setStorageOpen(false)}
          manageHistory={false}
          railOwned
        >
          <DefaultWorkLocationControl isSignedIn={isSignedIn} canUseProjectFiles={experience.capabilities.canUseProjectFiles} driveConnected={Boolean(projection.driveConnection?.connected && projection.driveConnection.rootFolderId)} localFolderSupported={projection.localFolderSupported} />
          <StorageLocationProvider key={persistenceScope} projection={projection} isSignedIn={isSignedIn} canUseProjectFiles={experience.capabilities.canUseProjectFiles} onDeviceRemoved={(id) => { if (id === focusedLocalSetId) resetToDesk(); }}>
            {storageConnections ?? <EnvironmentBoundaryNotice title="Location tools are unavailable" message="CardForge could not compose the location controls. Existing work remains unchanged." />}
          </StorageLocationProvider>
        </EnvironmentToolLayer> : null}
        {pipelineSubmitSetId ? <EnvironmentToolLayer
          id="desk-pipeline-submit-title"
          eyebrow="Desk tool"
          title="Send Set to the Pipeline"
          summary="Your Set remains on the Desk while you classify and submit this independent review candidate."
          closeLabel="Close Pipeline submission"
          onClose={closePipelineSubmission}
          manageHistory={false}
          presentation={activeTool?.presentation}
          railOwned
        >
          <PipelineContributionPanel compact initialSubmitSetId={pipelineSubmitSetId} />
        </EnvironmentToolLayer> : null}
        {remoteWorkspaceItem ? <EnvironmentToolLayer
          id="desk-remote-workspace-title"
          eyebrow="Desk workspace"
          title={remoteWorkspaceItem.references.campaignId ? `Campaign · ${remoteWorkspaceItem.name}` : `Published work · ${remoteWorkspaceItem.name}`}
          summary={remoteWorkspaceItem.references.campaignId ? 'This campaign stays in the Desk scene while its native workspace and tools load in context.' : 'This immutable Pipeline publication stays distinct from any working copy while you inspect its exact published identity.'}
          closeLabel="Return to Desk work"
          onClose={closeRemoteWorkspace}
          manageHistory={false}
          presentation={remoteWorkspaceItem.references.campaignId ? 'inline' : 'sheet'}
          railOwned
        >
          {remoteWorkspaceItem.references.campaignId ? <DeskCampaignWorkspace initialCampaignId={remoteWorkspaceItem.references.campaignId} /> : remoteWorkspaceItem.references.pipelineLineageId ? <DeskPublishedWorkspace work={{
            assetType: remoteWorkspaceItem.references.pipelineAssetType ?? (remoteWorkspaceItem.kind === 'set' ? 'sets' : 'resource'),
            description: remoteWorkspaceItem.details.join(' · '), name: remoteWorkspaceItem.name,
            previewUrl: remoteWorkspacePreview?.kind === 'image' ? remoteWorkspacePreview.url : null,
            publishedAt: remoteWorkspaceItem.updatedAt,
            revision: remoteWorkspaceItem.revision, sourceNotes: remoteWorkspaceItem.references.pipelineSourceNotes ?? null,
          }} onCreateWorkingCopy={remoteWorkspaceItem.references.pipelineAssetType === 'sets' && remoteWorkspaceItem.references.pipelineSourceUrl ? () => void createPublishedWorkingCopy(remoteWorkspaceItem) : undefined} /> : null}
        </EnvironmentToolLayer> : null}
        {generationSet ? <EnvironmentToolLayer
          id="desk-generate-title"
          eyebrow="Desk tool"
          title={generationRevisionScopeIds.length ? `Edit ${generationRevisionScopeIds.length} selected Artifact${generationRevisionScopeIds.length === 1 ? '' : 's'}` : `Generate into ${generationSet.name}`}
          summary={generationRevisionScopeIds.length ? 'Only fields you touch are changed across this stable selection. Use Update from data when you want to reconcile a structured list.' : 'The Set stays open behind this tool. Generated cards return here as the active selection.'}
          closeLabel={generationRevisionScopeIds.length ? 'Close selection editor' : 'Close Generate'}
          onClose={() => { setGenerationRevisionScopeIds([]); closeGenerate(); }}
          manageHistory={false}
          dirty={interactionSession.toolStack.findLast((tool) => tool.toolId === 'generate')?.dirty ?? false}
          onDirtyCloseRequest={() => setDirtyCloseRequested(true)}
          presentation={activeTool?.presentation}
          railOwned
        >
          <DeskGenerationWorkspace
            onDirtyChange={setGenerationToolDirty}
            isLoadingTemplates={false}
            templates={templates.filter((template) => template.templateUsage !== 'back-preset')}
            backFaceTemplates={templates.filter((template) => template.templateUsage === 'back-preset')}
            activeCardSet={generationSet}
            generatorSelectedTemplateId={generatorSelectedTemplateId}
            generatorSelectedBackingTemplateId={generatorSelectedBackingTemplateId}
            richTextHighlightColor={richTextHighlightColor}
            generatedDisplayCards={generationCards}
            canExportClean={experience.capabilities.canExportClean}
            onOpenTemplateMaker={() => showTemplateTool()}
            onCreateMatchingBack={(formatSource) => { setDesignIntent({ kind: 'matching-back', formatSource }); showTemplateTool(); }}
            onEditSelectedBack={(templateId) => { setDesignIntent({ kind: 'edit-back', templateId }); showTemplateTool(templateId); }}
            onManageCardBacks={() => { setDesignIntent({ kind: 'manage-backs' }); showTemplateTool(); }}
            onBulkCardsGenerated={addGeneratedCards}
            onBulkCardsRevised={reviseGeneratedCards}
            onUndoBulkRevision={undoLastBulkRevision}
            revisionScopeIds={generationRevisionScopeIds}
            onViewGeneratedCards={viewGeneratedCards}
            onTemplateSelectionChange={setGeneratorSelectedTemplateId}
            onBackingTemplateSelectionChange={setGeneratorSelectedBackingTemplateId}
          />
        </EnvironmentToolLayer> : null}
        {studioTool ? <EnvironmentToolLayer
          id="desk-design-tool-title"
          eyebrow="Desk tool"
          title={studioTool.tool === 'output' ? 'Output Set' : 'Design'}
          summary="The focused Set remains on the Desk while this Studio tool operates on the current object and selection context."
          closeLabel="Close Studio tool"
          onClose={closeDesignContext}
          manageHistory={false}
          dirty={interactionSession.toolStack.at(-1)?.dirty ?? false}
          onDirtyCloseRequest={() => setDirtyCloseRequested(true)}
          presentation={activeTool?.presentation}
          sceneVisible={studioTool.tool === 'design'}
          railOwned
        >
          {preparedOutputSave ? <div role={preparedOutputSave === 'failed' ? 'alert' : 'status'}>
            {preparedOutputSave === 'failed' ? <><p>The prepared Set could not be saved on this device. Your work is still here.</p><button type="button" onClick={retryPreparedOutput}>Retry prepared Output</button></> : 'Saving the prepared Set on this device…'}
          </div> : null}
          <div hidden={preparedOutputSave !== null} className={preparedOutputSave !== null ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
          <DeskDesignWorkspace
            tool={studioTool.tool === 'output' ? 'output' : 'design'}
            onCloseTool={confirmDirtyClose}
            businessIdentity={businessIdentity}
            initialContributorAccess={initialContributorAccess}
            onDirtyChange={studioTool.tool === 'design' ? setActiveToolDirty : undefined}
            designIntent={designIntent}
            onDesignIntentConsumed={() => setDesignIntent(null)}
            onReturnToGenerator={closeActiveTool}
            onOutputPrepared={completeOutputHandoff}
            onDocumentInstalled={completeStudioDocumentHandoff}
            contextSetId={studioTool.setId}
            contextTemplateId={studioTool.templateId}
          />
          </div>
        </EnvironmentToolLayer> : null}
      </EnvironmentShell>
      </div>
      {reviewWork?.references.pipelineReviewTarget && <DeskPipelineTool key={reviewWork.references.pipelineReviewTarget.submissionId} target={reviewWork.references.pipelineReviewTarget} name={reviewWork.name} owner={experience.owner && experience.signedIn} businessIdentity={businessIdentity} initialContributorAccess={initialContributorAccess} onClose={closeReviewWork} onMutated={()=>projection.refresh()} onTestSetOpened={openTestSetOutput} />}

      <WorkLocationDialog
        item={locationItem}
        open={Boolean(locationItem)}
        onOpenChange={(open) => { if (!open) setLocationItem(null); }}
        isSignedIn={isSignedIn}
        canUseProjectFiles={experience.capabilities.canUseProjectFiles}
        driveConnected={Boolean(projection.driveConnection?.connected && projection.driveConnection.rootFolderId)}
        localFolderSupported={projection.localFolderSupported}
        onChanged={onWorkLocationChanged}
      />

      <AlertDialog open={artifactDiscardOpen} onOpenChange={(open) => {
        setArtifactDiscardOpen(open);
        if (!open) pendingArtifactExitRef.current = null;
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <CardEditDiscardContent cardName={artifactEditSession?.cardName} />
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={confirmArtifactDiscard}>Discard changes</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DeskDialogs
        createOpen={createOpen}
        publishedSets={publishedSets}
        publishedSetsLoading={publishedSetsLoading}
        publishedSetsFailure={publishedSetsFailure}
        creatingPublishedSetId={creatingPublishedSetId}
        pendingDeleteCards={pendingDeleteCards}
        dirtyCloseRequested={dirtyCloseRequested}
        dirtyCloseToDesk={dirtyCloseToDesk}
        dirtyToolName={toolName}
        selectionScope={selectionScope}
        onDirtyCloseOpenChange={setDirtyCloseRequested}
        onConfirmDirtyClose={confirmDirtyClose}
        onCreateOpenChange={setCreateOpen}
        onCreateWork={createWork}
        onSetFileOpened={focusOpenedSetFile}
        onCreatePublishedSet={(set) => { void createFromPublishedSet(set); }}
        onRetryPublishedSets={() => { setPublishedSets([]); setPublishedSetsFailure(null); setPublishedSetsLoading(false); openCreateMenu(); }}
        onDeleteCardsOpenChange={(open) => { if (!open) setPendingDeleteCards([]); }}
        onConfirmDeleteCards={() => { removeGeneratedCards(pendingDeleteCards.map((card) => card.uniqueId)); setPendingDeleteCards([]); setSelectedCardIds([]); }}
      />
      {pendingDeleteWork ? <SetTrashDialog item={pendingDeleteWork} canUseDrive={isSignedIn && experience.capabilities.canUseProjectFiles} canUseFolder={experience.capabilities.canUseProjectFiles} onClose={() => setPendingDeleteWork(null)} onCompleted={(target) => { if (target === 'device') resetToDesk(); projection.refresh(); }} /> : null}
      </ArtifactScene>
      {!deskArrival.ready ? <div className={styles.environmentArrival} data-desk-arrival={deskArrival.phase} role="status" aria-live="polite" aria-label="Preparing CardForge Desk">
        <div className={styles.environmentArrivalContent}>
          <Boxes aria-hidden="true" />
          <span className={styles.environmentArrivalBrand}>CardForge</span>
          <strong>{deskArrival.phase === 'acquiring' ? 'Opening your Desk' : 'Arranging your Desk'}</strong>
          <p>{deskArrival.phase === 'acquiring'
            ? 'Gathering your work and workspace settings.'
            : 'Placing Sets, framing the workspace, and preparing interaction.'}</p>
        </div>
      </div> : null}
    </div>
  );
}
