"use client";

import { useState, useRef, useCallback, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { formatAccessExpiration, STUDIO_GUIDE_STORAGE_KEY } from '@/features/creator-workbench/lib/studioPresentation';
import { useToast } from '@/components/ui/use-toast';

import { isExportEntitlementUnresolved, useAccountEntitlement } from '@/features/account/client/entitlement';
import { useSafeCurrentReturnPath } from '@/infrastructure/auth/useSafeCurrentReturnPath';
import { hasContributionScope, useContributorAccess, type ContributorAccessSessionState } from '@/features/contributor-access/client';
import { StudioFirstRunGuide } from '@/features/creator-workbench/components/StudioFirstRunGuide';
import { CardTemplateMaker, CardEditor, GenerationWorkspace } from '@/features/creator-workbench/components/StudioLazyWorkspaces';
import { createDeskReturnHref, readSurfaceReturnContext, resolveStudioReturnTarget, storeSurfaceReturnContext } from '@/features/app-shell/client/navigation';
import { StudioContextTools, type StudioContextTool } from '@/features/creator-workbench/components/StudioContextTools';
import { GeneratorBackWorkflowBanner } from '@/features/creator-workbench/components/GeneratorBackWorkflowBanner';
import { StudioConfirmationDialogs } from '@/features/creator-workbench/components/StudioConfirmationDialogs';
import { useCardForgeWorkspaceState } from '@/features/creator-workbench/hooks/useCardForgeWorkspaceState';
import { useTemplateStudioHandoffs } from '@/features/creator-workbench/hooks/useTemplateStudioHandoffs';
import { useProjectFileActions } from '@/features/project/client/ui';
import { useBootstrapLibraries } from '@/features/creator-workbench/hooks/useBootstrapLibraries';
import { useCheckoutActions } from '@/features/billing/client';
import { useCardZipExportActions, useGeneratedOutputActions } from '@/features/card-generator/client';
import { shouldShowVisibleCardWatermark } from '@/features/card-rendering/client';
import { useTemplateLibraryActions } from '@/features/template-editor/client';
import { canUploadCustomLocalAssets } from '@/features/project/client/assets';
import { readProjectPreference, writeProjectPreference } from '@/features/project/client/persistence-preferences';
import { useStudioDocumentHandoff, orderedOutputCards as resolveOrderedOutputCards, prepareOutputOnDevice, verifyPreparedOutput, type OutputIntent } from '@/features/studio-documents/client';
import type { DisplayCard } from '@/domain/rendering';
import type { DesignToolIntent } from '../model/designToolIntent';

export type WorkbenchBusinessIdentity = { brandName: string; copyrightHolder: string };

import type { PipelineDesignSource } from '@/features/pipeline/client/engagement';

export interface CreatorWorkbenchProps {
  pipelineDesignSource?: PipelineDesignSource | null;
  businessIdentity: WorkbenchBusinessIdentity;
  initialContributorAccess: ContributorAccessSessionState;
  onDirtyChange?: (dirty: boolean) => void;
  tool?: 'design' | 'output';
  onCloseTool?: () => void;
  onOutputPrepared?: (setId: string, reference: string) => void;
  onDocumentInstalled?: (result: { activeSetId: string | null }) => void;
  designIntent?: DesignToolIntent | null;
  onDesignIntentConsumed?: () => void;
  onReturnToGenerator?: () => void;
  /** Set context is projection only; Library design leaves this undefined. */
  contextSetId?: string | null;
  /** Captured contextual target for Design; this is command intent, not global selection authority. */
  contextTemplateId?: string | null;
}

export function CreatorWorkbench({
  pipelineDesignSource,
  businessIdentity,
  initialContributorAccess,
  onDirtyChange,
  tool,
  onCloseTool,
  onOutputPrepared,
  onDocumentInstalled,
  designIntent,
  onDesignIntentConsumed,
  onReturnToGenerator,
  contextSetId = null,
  contextTemplateId = null,
}: CreatorWorkbenchProps) {
  const searchParams = useSearchParams();
  const isOutput = (tool ?? searchParams.get('tool')) === 'output';
  const router = useRouter();
  const { toast } = useToast();
  const checkoutReturnTo = useSafeCurrentReturnPath('/account?section=profile&utility=billing');
  const accountEntitlement = useAccountEntitlement();
  const contributorAccess = useContributorAccess({
    eligible: accountEntitlement.accessMode === 'contributor' || accountEntitlement.ownerAccess.isOwner,
    initialState: initialContributorAccess,
    isOwner: accountEntitlement.ownerAccess.isOwner,
    sessionKey: accountEntitlement.isSignedIn ? accountEntitlement.accountUserId : null,
  });
  // Output must wait for authoritative entitlement even while sign-in itself
  // is still hydrating. Failed verification also blocks download admission.
  const isEntitlementPending = isExportEntitlementUnresolved(accountEntitlement);
  const canSubmitTemplateRevisions = hasContributionScope(contributorAccess.scopes, 'library.submit');
  const canPublishSharedLibrary = hasContributionScope(contributorAccess.scopes, 'library.publish');
  const projectCapabilities = accountEntitlement.capabilities;
  const showVisibleCardWatermark = !isEntitlementPending && shouldShowVisibleCardWatermark(projectCapabilities.canExportClean);
  const exportEntitlementCopy = accountEntitlement.copy;
  const exportGateMessage = isEntitlementPending ? null : accountEntitlement.copy.gateMessage;
  const projectFileGateMessage = accountEntitlement.copy.projectFileGateMessage;
  const exportEntitlementLabel = accountEntitlement.entitlementStatus === 'unavailable'
    ? 'Account access unavailable'
    : accountEntitlement.entitlementStatus === 'loading' && accountEntitlement.authConfigured
      ? 'Checking account access…'
      : accountEntitlement.authConfigured ? exportEntitlementCopy.modeLabel : 'Local setup mode';
  const accessExpiresOn = formatAccessExpiration(accountEntitlement.accessExpiresAt);
  const exportEntitlementMessage = accountEntitlement.entitlementStatus === 'unavailable'
    ? 'CardForge could not verify your download access. Refresh account access before downloading; no provisional watermark choice was used.'
    : accountEntitlement.entitlementStatus === 'loading' && accountEntitlement.authConfigured
      ? 'CardForge is confirming your download access before choosing watermark rules.'
      : accountEntitlement.authConfigured
        ? accessExpiresOn ? `${exportEntitlementCopy.panelMessage} Your access is active through ${accessExpiresOn}.` : exportEntitlementCopy.panelMessage
        : 'Clerk sign-in is not fully configured. Local development can still validate export behavior, but real free, paid, and Contributor account testing starts after adding CLERK_SECRET_KEY.';
  const canUploadCustomAssets = canUploadCustomLocalAssets({ authConfigured: accountEntitlement.authConfigured, isSignedIn: accountEntitlement.isSignedIn });

  const {
    actions: {
      addGeneratedCardsAction,
      addOrUpdateAppearanceStyleAction,
      addOrUpdateTemplateAction,
      commitTemplateChangeAction,
      clearPersonalTemplateOverrideAction,
      cloneTemplateAction,
      closeEditDialogAction,
      createCardSetAction,
      deleteAppearanceStyleAction,
      deleteTemplateAction,
      mergeUserTemplatesFromFilesAction,
      mergeStoredCardsFromFileAction,
      openEditDialogAction,
      replaceAppearanceStylesFromFilesAction,
      removeGeneratedCardAction,
      retargetGeneratedCardsBackingTemplateAction,
      retargetGeneratedCardsTemplateAction,
      setStudioViewAction,
      setAppearanceStylesFromFilesAction,
      setDefaultTemplatesFromFilesAction,
      setExportDpiAction,
      setExportModeAction,
      setPdfOptionsAction,
      setSelectedPaperSizeAction,
      setGeneratorSelectedTemplateIdAction,
      setGeneratorSelectedBackingTemplateIdAction,
      setTemplateEditorSelectedTemplateIdAction,
      setStoredCardsFromFileAction,
      setUserTemplatesFromFilesAction,
      updateGeneratedCardAction,
      reviseGeneratedCardsAction,
      undoLastBulkRevisionAction,
    },
    state: {
      studioView,
      activeCardSet,
      appearanceStyles,
      backFacePresetTemplates,
      editingCardFromStore,
      exportDpi,
      exportMode,
      freeformTemplatesForGenerator,
      generatedDisplayCards,
      generatorSelectedTemplateId,
      generatorSelectedBackingTemplateId,
      isEditDialogOpen,
      pdfCardSpacingMm,
      pdfDuplexLayout,
      pdfIncludeCutLines,
      pdfMarginMm,
      richTextHighlightColor,
      selectedPaperSize,
      standardDefaultTemplates,
      storedCards,
      templateEditorSelectedTemplateId,
      templatesFromStore,
      userTemplatesFromStore,
    },
  } = useCardForgeWorkspaceState();
  const artifactDesignScope = designIntent?.kind === 'artifact-design'
    ? { artifactIds: designIntent.artifactIds, face: designIntent.face }
    : null;
  const returnTarget = resolveStudioReturnTarget({ activeSetId: activeCardSet?.id ?? '', activeSetName: activeCardSet?.name ?? 'Desk', requestedReturnTo: searchParams.get('returnTo') });
  const viewGeneratedCardsOnDesk = useCallback((cards: DisplayCard[]) => {
    if (!activeCardSet) return;
    const workId = `set:${activeCardSet.id}`;
    const previousContextKey = new URL(returnTarget.href, 'https://cardforge.local').searchParams.get('returnContext');
    const previousContext = readSurfaceReturnContext(previousContextKey);
    const returnContext = storeSurfaceReturnContext(previousContext?.kind === 'desk'
      ? { ...previousContext, focusedWorkId: workId, inspectorWorkId: null, selectedCardIds: cards.map((card) => card.uniqueId), cardQuery: '', tagFilter: 'all' }
      : { kind: 'desk', focusedWorkId: workId, inspectorWorkId: null, query: '', sourceFilter: 'all', sort: 'desk', selectedCardIds: cards.map((card) => card.uniqueId), cardQuery: '', tagFilter: 'all', scrollTop: 0 });
    router.push(createDeskReturnHref(workId, returnContext));
  }, [activeCardSet, returnTarget.href, router]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const firstRunGuideDismissedRef = useRef(false);
  const requestedTemplateHandledRef = useRef(false);
  const requestedToolHandledRef = useRef(false);
  const appliedContextTemplateRef = useRef<{ setId: string | null; templateId: string } | null>(null);
  const appliedArtifactDesignIntentRef = useRef<DesignToolIntent | null>(null);
  const [showFirstRunGuide, setShowFirstRunGuide] = useState(false);
  const [openStudioSheet, setOpenStudioSheet] = useState<StudioContextTool>(null);
  const [saveMoveOpen, setSaveMoveOpen] = useState(false);
  const { isLoadingTemplates, retryLibraries, styleLibraryFailed, templateLibraryFailed } = useBootstrapLibraries({
    setAppearanceStylesFromFiles: setAppearanceStylesFromFilesAction,
    setDefaultTemplatesFromFiles: setDefaultTemplatesFromFilesAction,
    mergeUserTemplatesFromFiles: mergeUserTemplatesFromFilesAction,
  });

  const {
    cancelPendingTemplateSave,
    confirmTemplateSaveFork,
    confirmTemplateSaveShared,
    handleCloneTemplate,
    handleConfirmDeleteTemplate,
    handleDeleteTemplate,
    handleSaveAppearanceStyle,
    handleSaveTemplate: saveTemplateToLibrary,
    handleSubmitTemplateRevision,
    handlePrepareTemplateReview,
    handleSubmitTemplateReview,
    handleContinueNewTemplateInPipeline,
    pendingTemplateSaveImpact,
    setPendingTemplateSaveVariantName,
    setTemplatePendingDeleteId,
    templatePendingDeleteId,
  } = useTemplateLibraryActions({
    addOrUpdateAppearanceStyle: addOrUpdateAppearanceStyleAction,
    addOrUpdateTemplate: addOrUpdateTemplateAction,
    commitTemplateChange: commitTemplateChangeAction,
    clearPersonalTemplateOverride: clearPersonalTemplateOverrideAction,
    appearanceStyles,
    cloneTemplate: cloneTemplateAction,
    deleteAppearanceStyle: deleteAppearanceStyleAction,
    deleteTemplate: deleteTemplateAction,
    projectCapabilities: { canSubmitTemplateRevisions, canPublishSharedLibrary },
    setGeneratorSelectedTemplateId: setGeneratorSelectedTemplateIdAction,
    setTemplateEditorSelectedTemplateId: setTemplateEditorSelectedTemplateIdAction,
    storedCards,
    templates: templatesFromStore,
    toast,
    contextSetId,
    designScope: artifactDesignScope,
  });
  const { handleBulkCardsGenerated, handleCloseEditDialog, handleDuplicateCard, handleSaveEditedCard } = useGeneratedOutputActions({
    addGeneratedCards: addGeneratedCardsAction,
    closeEditDialog: closeEditDialogAction,
    openEditDialog: openEditDialogAction,
    removeGeneratedCard: removeGeneratedCardAction,
    toast,
    updateGeneratedCard: updateGeneratedCardAction,
  });

  const { applyPendingProjectImport, clearPendingProjectImport, handleChooseImportProject, handleExportProject, handleImportProject, pendingProjectImport } = useProjectFileActions({
    appearanceStyles,
    canUseProjectFiles: projectCapabilities.canUseProjectFiles,
    exportDpi,
    projectFileGateMessage,
    exportMode,
    fileInputRef,
    pdfCardSpacingMm,
    pdfDuplexLayout,
    pdfIncludeCutLines,
    pdfMarginMm,
    selectedPaperSize,
    setAppearanceStylesFromFiles: setAppearanceStylesFromFilesAction,
    setExportDpi: setExportDpiAction,
    setExportMode: setExportModeAction,
    setPdfOptions: setPdfOptionsAction,
    setSelectedTemplateId: setGeneratorSelectedTemplateIdAction,
    setSelectedPaperSize: setSelectedPaperSizeAction,
    setStoredCardsFromFile: setStoredCardsFromFileAction,
    mergeStoredCardsFromFile: mergeStoredCardsFromFileAction,
    setUserTemplatesFromFiles: setUserTemplatesFromFilesAction,
    mergeUserTemplatesFromFiles: mergeUserTemplatesFromFilesAction,
    replaceAppearanceStylesFromFiles: replaceAppearanceStylesFromFilesAction,
    storedCards,
    toast,
    userTemplates: userTemplatesFromStore,
  });

  const [outputIntent, setOutputIntent] = useState<OutputIntent | null>(null);
  const [preparedReference, setPreparedReference] = useState<string | null>(null);
  const requestedOutputReference = searchParams.get('outputRef');
  const outputBlocked = requestedOutputReference !== null && requestedOutputReference !== preparedReference;
  const outputSnapshot = useRef<string | null>(null);
  const handleOutputPrepared = useCallback((intent: OutputIntent, reference: string) => {
    outputSnapshot.current = prepareOutputOnDevice(intent);
    setOutputIntent(intent);
    setPreparedReference(reference);
    onOutputPrepared?.(intent.setId, reference);
    const next = new URL(window.location.href);
    next.searchParams.set('document', intent.documentId); next.searchParams.set('revision', String(intent.revision));
    next.searchParams.set('outputRef', reference); next.searchParams.set('tool', 'output');
    router.replace(`${next.pathname}${next.search}${next.hash}`);
  }, [onOutputPrepared, router]);
  const beforePreparedExport = useCallback(async () => {
    if (!outputIntent || !preparedReference || requestedOutputReference !== preparedReference || outputSnapshot.current === null) throw new Error('Prepare Output again before downloading.');
    await verifyPreparedOutput(outputIntent, preparedReference, outputSnapshot.current, projectCapabilities.canExportClean);
  }, [outputIntent, preparedReference, requestedOutputReference, projectCapabilities.canExportClean]);
  let orderedOutputCards = generatedDisplayCards;
  if (outputIntent && requestedOutputReference === preparedReference) {
    try { orderedOutputCards = resolveOrderedOutputCards(outputIntent, generatedDisplayCards); }
    catch { orderedOutputCards = []; }
  }

  const { handleExportAllAsZip, handleExportPrintPngSet, handleExportPressCandidate, handleExportTabletopSimulatorSpritesheets, isZipExporting, zipExportKind, zipProgress } = useCardZipExportActions({
    setName: activeCardSet?.name,
    canExportClean: projectCapabilities.canExportClean,
    exportDpi,
    exportMode,
    generatedDisplayCards: orderedOutputCards,
    beforeExport: outputIntent || outputBlocked ? beforePreparedExport : undefined,
    richTextHighlightColor,
    toast,
  });
  const { handleStartCheckout, isCheckoutStarting } = useCheckoutActions({ authConfigured: accountEntitlement.authConfigured, isSignedIn: accountEntitlement.isSignedIn, returnTo: checkoutReturnTo, toast });

  const handleDismissFirstRunGuide = useCallback(() => { firstRunGuideDismissedRef.current = true; setShowFirstRunGuide(false); void writeProjectPreference(STUDIO_GUIDE_STORAGE_KEY, true); }, []);
  const focusStudioRegion = useCallback((selector: string) => {
    window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(selector);
      if (!target) return;
      const panel = target.closest<HTMLElement>('[data-testid="generator-panel"]');
      if (panel && panel !== target) panel.scrollTo({ top: target.offsetTop, behavior: 'smooth' });
      target.focus({ preventScroll: true });
    });
  }, []);

  const {
    applyPendingTemplateRetarget,
    clearMatchingBackRequest,
    dismissPendingTemplateRetarget,
    generatorBackWorkflow,
    handleCreateMatchingBack,
    handleEditCardBack,
    handleManageCardBacks,
    handleReturnToGenerator,
    handleSaveTemplate,
    handleStudioViewChange,
    matchingBackRequest,
    pendingTemplateRetarget,
  } = useTemplateStudioHandoffs({
    activeBackingTemplateId: generatorSelectedBackingTemplateId,
    focusStudioRegion,
    retargetGeneratedCardsBackingTemplate: retargetGeneratedCardsBackingTemplateAction,
    retargetGeneratedCardsTemplate: retargetGeneratedCardsTemplateAction,
    saveTemplateToLibrary,
    setGeneratorBackingTemplateId: setGeneratorSelectedBackingTemplateIdAction,
    setStudioView: setStudioViewAction,
    setTemplateEditorSelectedTemplateId: setTemplateEditorSelectedTemplateIdAction,
    storedCards,
    toast,
  });

  const handleStartMakingCards = useCallback(() => { setStudioViewAction('generate'); handleDismissFirstRunGuide(); focusStudioRegion('[data-workflow-step="setup"]'); }, [focusStudioRegion, handleDismissFirstRunGuide, setStudioViewAction]);
  const handleEditDesignFirst = useCallback(() => { setStudioViewAction('template'); handleDismissFirstRunGuide(); focusStudioRegion('[data-testid="layout-studio-panel"]'); }, [focusStudioRegion, handleDismissFirstRunGuide, setStudioViewAction]);
  useEffect(() => {
    if (isLoadingTemplates || requestedTemplateHandledRef.current) return;
    const url = new URL(window.location.href);
    const requestedTemplateId = url.searchParams.get('editTemplate');
    if (!requestedTemplateId) { requestedTemplateHandledRef.current = true; return; }
    requestedTemplateHandledRef.current = true;
    const template = templatesFromStore.find((candidate) => candidate.id === requestedTemplateId);
    if (!template) { toast({ title: 'Template is not available', description: 'This Template may be archived, restricted, or no longer published.', variant: 'destructive' }); return; }
    setTemplateEditorSelectedTemplateIdAction(template.id);
    setStudioViewAction('template');
    url.searchParams.delete('editTemplate');
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    focusStudioRegion('[data-testid="layout-studio-panel"]');
  }, [focusStudioRegion, isLoadingTemplates, setStudioViewAction, setTemplateEditorSelectedTemplateIdAction, templatesFromStore, toast]);

  useEffect(() => {
    if (requestedToolHandledRef.current) return;
    const url = new URL(window.location.href);
    const requestedTool = url.searchParams.get('tool');
    if (!requestedTool) { requestedToolHandledRef.current = true; return; }
    if (requestedTool === 'output') setOpenStudioSheet('output');
    else if (requestedTool === 'pipeline' && canSubmitTemplateRevisions) setOpenStudioSheet('pipeline');
    else if (requestedTool === 'save') setSaveMoveOpen(true);
    requestedToolHandledRef.current = true;
  }, [canSubmitTemplateRevisions]);

  useEffect(() => {
    let cancelled = false;
    void readProjectPreference<boolean>(STUDIO_GUIDE_STORAGE_KEY).then((dismissed) => { if (!cancelled && !firstRunGuideDismissedRef.current) setShowFirstRunGuide(dismissed !== true); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!contextTemplateId) { appliedContextTemplateRef.current = null; return; }
    if (isLoadingTemplates || !templatesFromStore.some((template) => template.id === contextTemplateId)) return;
    const applied = appliedContextTemplateRef.current;
    if (applied?.templateId === contextTemplateId && applied.setId === contextSetId) return;
    // Entry context is one command, not ongoing selection authority. Saving a
    // personal copy or deliberately choosing another Template must stay there.
    appliedContextTemplateRef.current = { setId: contextSetId, templateId: contextTemplateId };
    if (templateEditorSelectedTemplateId !== contextTemplateId) {
      setTemplateEditorSelectedTemplateIdAction(contextTemplateId);
    }
    if (studioView !== 'template') setStudioViewAction('template');
  }, [contextSetId, contextTemplateId, isLoadingTemplates, setStudioViewAction, setTemplateEditorSelectedTemplateIdAction, studioView, templateEditorSelectedTemplateId, templatesFromStore]);

  const isStudioReady = !isLoadingTemplates;
  const cancelOutputHandoff = useStudioDocumentHandoff({
    onOutputPrepared: handleOutputPrepared,
    onInstalled: onDocumentInstalled,
    navigationKey: searchParams.toString(),
    isAccountLoading: accountEntitlement.isLoadingEntitlement,
    isSignedIn: accountEntitlement.isSignedIn,
    isStudioReady,
    setStudioView: setStudioViewAction,
    setSelectedTemplateId: setGeneratorSelectedTemplateIdAction,
    setTemplateEditorSelectedTemplateId: setTemplateEditorSelectedTemplateIdAction,
    toast,
  });

  const chooseFullSet = useCallback(() => {
    cancelOutputHandoff();
    setOutputIntent(null);
    setPreparedReference(null);
    const next = new URL(window.location.href);
    next.searchParams.delete('document');
    next.searchParams.delete('revision');
    next.searchParams.delete('outputRef');
    next.searchParams.set('tool', 'output');
    router.replace(`${next.pathname}${next.search}${next.hash}`);
  }, [cancelOutputHandoff, router]);

  const showTemplateTool = useCallback(() => { handleStudioViewChange('template'); setOpenStudioSheet(null); focusStudioRegion('[data-testid="layout-studio-panel"]'); }, [focusStudioRegion, handleStudioViewChange]);

  useEffect(() => {
    if (!designIntent || designIntent.kind !== 'artifact-design') { appliedArtifactDesignIntentRef.current = null; return; }
    if (isLoadingTemplates || !templatesFromStore.some((template) => template.id === designIntent.templateId)) return;
    if (appliedArtifactDesignIntentRef.current === designIntent) return;
    appliedArtifactDesignIntentRef.current = designIntent;
    if (templateEditorSelectedTemplateId !== designIntent.templateId) {
      setTemplateEditorSelectedTemplateIdAction(designIntent.templateId);
    }
    if (studioView !== 'template') setStudioViewAction('template');
  }, [designIntent, isLoadingTemplates, setStudioViewAction, setTemplateEditorSelectedTemplateIdAction, studioView, templateEditorSelectedTemplateId, templatesFromStore]);

  useEffect(() => {
    if (!designIntent || isLoadingTemplates || designIntent.kind === 'artifact-design') return;
    if (designIntent.kind === 'matching-back') handleCreateMatchingBack(designIntent.formatSource);
    else if (designIntent.kind === 'edit-back') handleEditCardBack(designIntent.templateId);
    else handleManageCardBacks();
    onDesignIntentConsumed?.();
  }, [designIntent, handleCreateMatchingBack, handleEditCardBack, handleManageCardBacks, isLoadingTemplates, onDesignIntentConsumed]);

  if (!activeCardSet && (isOutput || studioView !== 'template')) {
    if (isOutput && outputBlocked) {
      return <div role="alert">This prepared Output is not active. Prepare a new handoff or choose the full Set deliberately.<button type="button" onClick={chooseFullSet}>Use full Set</button></div>;
    }
    return <div className="flex min-h-full items-center justify-center bg-[var(--cf-canvas)] p-5 text-[var(--cf-text)]"><section className="w-full max-w-xl border-y border-[var(--cf-border-subtle)] py-10 text-center"><p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--cf-accent-strong)]">Studio</p><h1 className="mt-3 font-serif text-3xl text-[var(--cf-text-strong)]">Choose the work you want to edit</h1><p className="mx-auto mt-3 max-w-md text-sm leading-6 text-[var(--cf-text-muted)]">Studio opens around a card or Template inside a Set. Start a Set here, or return to your Desk and open existing work.</p><div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row"><Button type="button" onClick={() => createCardSetAction('Untitled Set')}>Create a Set</Button><Button type="button" variant="outline" onClick={() => router.push('/account')}>Return to Desk</Button></div></section></div>;
  }

  return (
    <div className="cardforge-studio-workspace flex h-full min-h-0 max-w-full flex-col overflow-hidden bg-[var(--cf-canvas)] text-[var(--cf-text)]" data-studio-presentation="contextual-tool">
      {accountEntitlement.entitlementError ? <div role="status" className="border-b border-[#8b4c35] bg-[#2a130e] px-4 py-2 text-sm text-[#efb6a4] md:px-6">Account and connected-service access could not be verified. Local Studio work remains available; retry provider or account actions after the service recovers.</div> : null}
      {contributorAccess.error ? <div role="alert" className="flex shrink-0 items-center gap-3 border-b border-amber-500/45 bg-amber-500/10 p-2 text-sm"><span>{contributorAccess.error}</span><Button type="button" variant="outline" size="sm" onClick={contributorAccess.retry}>Retry access</Button></div> : null}
      {!isOutput && isEditDialogOpen && editingCardFromStore ? <CardEditor card={editingCardFromStore} onSave={(card) => { handleSaveEditedCard(card); onCloseTool?.(); }} onDuplicate={handleDuplicateCard} onClose={() => { handleCloseEditDialog(); onCloseTool?.(); }} onDirtyChange={onDirtyChange} /> : <>
      {!isOutput ? <div className="cardforge-studio-workbench flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"><main className="cardforge-studio-main flex min-h-0 w-full max-w-full flex-1 flex-col overflow-hidden p-0">
        {isStudioReady ? <div data-testid="studio-ready" className="sr-only">Studio ready</div> : <div data-testid="studio-loading" className="sr-only">Preparing studio</div>}
        {templateLibraryFailed || styleLibraryFailed ? <div className="flex shrink-0 flex-col gap-2 border-b border-amber-500/45 bg-amber-500/10 py-2 pl-3 pr-16 text-sm text-[var(--cf-text)] sm:flex-row sm:items-center sm:justify-between" role="alert"><div><p className="font-semibold">Some Studio library content did not load</p><p className="mt-1 text-xs leading-5 text-[var(--cf-text-muted)]">{templateLibraryFailed && styleLibraryFailed ? 'Templates and appearance styles are temporarily unavailable.' : templateLibraryFailed ? 'Templates are temporarily unavailable.' : 'Appearance styles are temporarily unavailable.'} Your browser-saved work is unchanged.</p></div><Button type="button" variant="outline" size="sm" onClick={retryLibraries} disabled={isLoadingTemplates}>{isLoadingTemplates ? 'Retrying...' : 'Retry library'}</Button></div> : null}
        {showFirstRunGuide && studioView === 'generate' && generatedDisplayCards.length === 0 ? <StudioFirstRunGuide onDismiss={handleDismissFirstRunGuide} onStartMakingCards={handleStartMakingCards} onEditDesignFirst={handleEditDesignFirst} /> : null}

        <div hidden={studioView !== 'template'} data-testid="layout-studio-panel" data-state={studioView === 'template' ? 'active' : 'inactive'} tabIndex={-1} className="min-h-0 flex-1 space-y-3">
          {generatorBackWorkflow ? <GeneratorBackWorkflowBanner mode={generatorBackWorkflow} onReturn={onReturnToGenerator ?? handleReturnToGenerator} /> : null}
          <CardTemplateMaker
            showProjectActions={!contextSetId}
            pipelineDesignSource={pipelineDesignSource}
            canUseProjectFiles={projectCapabilities.canUseProjectFiles}
            showCardWatermark={showVisibleCardWatermark}
            isActive={studioView === 'template'}
            onSaveTemplate={handleSaveTemplate}
            onSubmitTemplateRevision={handleSubmitTemplateRevision}
            onPrepareTemplateReview={handlePrepareTemplateReview}
            onSubmitTemplateReview={handleSubmitTemplateReview}
            onContinueNewTemplateInPipeline={handleContinueNewTemplateInPipeline}
            templates={templatesFromStore}
            defaultTemplates={standardDefaultTemplates}
            backFaceTemplates={backFacePresetTemplates}
            userTemplates={userTemplatesFromStore}
            fileInputRef={fileInputRef}
            isCheckoutStarting={isCheckoutStarting}
            appearanceStyles={appearanceStyles}
            onSaveAppearanceStyle={handleSaveAppearanceStyle}
            onDeleteTemplate={handleDeleteTemplate}
            onCloneTemplate={handleCloneTemplate}
            onExportProject={handleExportProject}
            onImportProject={handleChooseImportProject}
            onLoadProject={handleImportProject}
            onStartCheckout={handleStartCheckout}
            projectFileGateMessage={projectFileGateMessage}
            selectedTemplateIdForEditing={templateEditorSelectedTemplateId}
            onSelectTemplateForEditing={setTemplateEditorSelectedTemplateIdAction}
            canSubmitSharedTemplateRevision={canSubmitTemplateRevisions}
            canPublishSharedLibrary={canPublishSharedLibrary}
            canUploadCustomAssets={canUploadCustomAssets}
            onReturnToTemplateMaker={showTemplateTool}
            requestedBackFormat={matchingBackRequest}
            onRequestedBackFormatConsumed={clearMatchingBackRequest}
            onDirtyChange={onDirtyChange}
          />
        </div>

        {activeCardSet ? <div hidden={studioView !== 'generate'} data-testid="generator-panel" className="min-h-0 flex-1 overflow-auto"><GenerationWorkspace onDirtyChange={studioView === 'generate' ? onDirtyChange : undefined} isLoadingTemplates={isLoadingTemplates} templates={freeformTemplatesForGenerator} backFaceTemplates={backFacePresetTemplates} activeCardSet={activeCardSet} generatorSelectedTemplateId={generatorSelectedTemplateId} generatorSelectedBackingTemplateId={generatorSelectedBackingTemplateId} richTextHighlightColor={richTextHighlightColor} generatedDisplayCards={generatedDisplayCards} canExportClean={projectCapabilities.canExportClean} onOpenTemplateMaker={showTemplateTool} onCreateMatchingBack={handleCreateMatchingBack} onEditSelectedBack={handleEditCardBack} onManageCardBacks={handleManageCardBacks} onBulkCardsGenerated={handleBulkCardsGenerated} onBulkCardsRevised={reviseGeneratedCardsAction} onUndoBulkRevision={undoLastBulkRevisionAction} onViewGeneratedCards={viewGeneratedCardsOnDesk} onTemplateSelectionChange={setGeneratorSelectedTemplateIdAction} onBackingTemplateSelectionChange={setGeneratorSelectedBackingTemplateIdAction} /></div> : null}
      </main></div> : null}

      {requestedOutputReference !== null && isOutput ? <div role={outputBlocked ? 'alert' : 'status'}>{outputBlocked ? 'This prepared Output is not active. Prepare a new handoff or choose the full Set deliberately.' : `Prepared selection: ${outputIntent?.cardIds.length ?? 0} cards, in the requested order.`}<button type="button" onClick={chooseFullSet}>Use full Set</button></div> : null}
      {activeCardSet && !(outputBlocked && isOutput) ? <StudioContextTools
        inlineOutput={isOutput}
        activeSetName={activeCardSet.name}
        activeSetId={activeCardSet.id}
        openTool={openStudioSheet}
        onOpenToolChange={setOpenStudioSheet}
        canSubmitToPipeline={canSubmitTemplateRevisions}
        saveMoveOpen={saveMoveOpen}
        onSaveMoveOpenChange={setSaveMoveOpen}
        outputPanelProps={{ setId: activeCardSet.id, setName: activeCardSet.name, beforeExport: outputIntent || outputBlocked ? beforePreparedExport : undefined, canExportClean: projectCapabilities.canExportClean, isEntitlementPending, exportDpi, exportEntitlementLabel, exportEntitlementMessage, exportGateMessage, exportMode, generatedDisplayCards: orderedOutputCards, isCheckoutStarting, isZipExporting, pdfCardSpacingMm, pdfDuplexLayout, pdfIncludeCutLines, pdfMarginMm, richTextHighlightColor, selectedPaperSize, zipExportKind, zipProgress, onExportAllAsZip: handleExportAllAsZip, onExportPrintPngSet: handleExportPrintPngSet, onExportPressCandidate: handleExportPressCandidate, onExportTabletopSimulatorSpritesheets: handleExportTabletopSimulatorSpritesheets, onSelectPaperSize: setSelectedPaperSizeAction, onSetExportDpi: setExportDpiAction, onSetExportMode: setExportModeAction, onSetPdfOptions: setPdfOptionsAction, onStartCheckout: handleStartCheckout }}
        saveMoveDialogProps={{ isSignedIn: accountEntitlement.isSignedIn, canUseProjectFiles: projectCapabilities.canUseProjectFiles, setId: activeCardSet.id, setName: activeCardSet.name }}
      /> : null}
      </>}
      <StudioConfirmationDialogs
        templatePendingDeleteId={templatePendingDeleteId}
        templates={templatesFromStore}
        storedCards={storedCards}
        onCloseTemplateDelete={() => setTemplatePendingDeleteId(null)}
        onConfirmTemplateDelete={handleConfirmDeleteTemplate}
        pendingTemplateSaveImpact={pendingTemplateSaveImpact}
        onCancelTemplateSave={cancelPendingTemplateSave}
        onConfirmTemplateSaveShared={() => void confirmTemplateSaveShared()}
        onConfirmTemplateSaveFork={() => void confirmTemplateSaveFork()}
        onTemplateSaveVariantNameChange={setPendingTemplateSaveVariantName}
        pendingTemplateRetarget={pendingTemplateRetarget}
        onDismissTemplateRetarget={dismissPendingTemplateRetarget}
        onApplyTemplateRetarget={applyPendingTemplateRetarget}
        pendingProjectImport={pendingProjectImport}
        onClearProjectImport={clearPendingProjectImport}
        onApplyProjectImport={(mode) => void applyPendingProjectImport(mode)}
      />
      <footer className="hidden" aria-hidden="true">{businessIdentity.brandName} &copy; {new Date().getFullYear()} {businessIdentity.copyrightHolder}</footer>
    </div>
  );
}
