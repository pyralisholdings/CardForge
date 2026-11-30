"use client";

import type { TemplateSaveReceipt } from '@/features/template-editor/lib/templateSaveReceipt';

import { managedRasterSlotIssue, type ManagedRasterSelection } from '@/features/pipeline/client';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type RefObject } from 'react';
import Link from 'next/link';
import { GitPullRequestArrow, LockKeyhole } from 'lucide-react';
import { resolveCanvasElementWorldGeometry, type AppearanceStylePreset, type FreeformCardElement, type TCGCardTemplate } from '@/domain/templates';
import { getCardFaceCanvas } from '@/domain/rendering';
import type { TemplateCardFormatSource } from '@/domain/card-formats';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { TooltipProvider } from '@/components/ui/tooltip';
import { cn } from '@/shared/classNames';
import { useEditorPreferences } from '@/features/editor-preferences/client';
import { initializeCardDataFromTemplate } from '@/features/card-generator/client';
import { useToast } from '@/components/ui/use-toast';
import { useQuickActionsContribution } from '@/features/app-shell/client/environment';
import { clamp } from '@/features/template-editor/lib/makerGeometry';
import { makerTheme } from '@/features/template-editor/lib/makerTheme';
import { TemplateEditorTopBar } from '@/features/template-editor/components/TemplateEditorTopBar';
import { TemplateCanvasStage } from '@/features/template-editor/components/TemplateCanvasStage';
import { TemplateEditableElement } from '@/features/template-editor/components/TemplateEditableElement';
import { TemplateCommandPalette } from '@/features/template-editor/components/TemplateCommandPalette';
import { TemplateEditorLibrarySidebar } from '@/features/template-editor/components/TemplateEditorLibrarySidebar';
import { TemplateEditorInspectorSidebar } from '@/features/template-editor/components/TemplateEditorInspectorSidebar';
import { MobileCanvasControls } from '@/features/template-editor/components/MobileCanvasControls';
import { MobileElementActions } from '@/features/template-editor/components/MobileElementActions';
import { NewCardDesignDialog } from '@/features/template-editor/components/NewCardDesignDialog';
import { useTemplateEditorSession } from '@/features/template-editor/hooks/useTemplateEditorSession';
import { useTemplateEditorVariables } from '@/features/template-editor/hooks/useTemplateEditorVariables';
import { useTemplateEditorElements } from '@/features/template-editor/hooks/useTemplateEditorElements';
import { useTemplateEditorViewport } from '@/features/template-editor/hooks/useTemplateEditorViewport';
import { useTemplateEditorCommands } from '@/features/template-editor/hooks/useTemplateEditorCommands';
import { CANVAS_ZOOM } from '@/features/template-editor/lib/canvasViewportConfig';
import { createTemplateEditorActions } from '@/features/template-editor/lib/templateEditorActions';

import { TemplatePipelineAttemptRecovery } from './TemplatePipelineAttemptRecovery';

import { PipelineSourceFeedback, PublishedSourceFeedback, type PipelineDesignSource } from '@/features/pipeline/client/engagement';

interface CardTemplateMakerProps {
  showProjectActions?: boolean;
  pipelineDesignSource?: PipelineDesignSource | null;
  canUseProjectFiles: boolean;
  showCardWatermark: boolean;
  onSaveTemplate: (template: TCGCardTemplate) => Promise<TemplateSaveReceipt>;
  onSubmitTemplateRevision: (template: TCGCardTemplate, selection?: ManagedRasterSelection) => Promise<void>;
  onPrepareTemplateReview?: (template: TCGCardTemplate, isStillCurrent: () => boolean) => Promise<TCGCardTemplate>;
  onSubmitTemplateReview?: (template: TCGCardTemplate) => Promise<void>;
  onContinueNewTemplateInPipeline: (template: TCGCardTemplate, selection?: ManagedRasterSelection) => Promise<string>;
  templates: TCGCardTemplate[];
  defaultTemplates: TCGCardTemplate[];
  backFaceTemplates: TCGCardTemplate[];
  userTemplates: TCGCardTemplate[];
  onDeleteTemplate: (templateId: string) => void;
  onCloneTemplate: (templateId: string) => string | null;
  onExportProject: () => void;
  onImportProject: () => void;
  onLoadProject: (event: ChangeEvent<HTMLInputElement>) => void;
  onStartCheckout: () => void;
  appearanceStyles: AppearanceStylePreset[];
  onSaveAppearanceStyle: (style: AppearanceStylePreset) => string;
  selectedTemplateIdForEditing: string | null;
  onSelectTemplateForEditing: (templateId: string | null) => void;
  canSubmitSharedTemplateRevision: boolean;
  canPublishSharedLibrary: boolean;
  canUploadCustomAssets: boolean;
  fileInputRef: RefObject<HTMLInputElement>;
  isCheckoutStarting: boolean;
  isActive: boolean;
  onReturnToTemplateMaker: () => void;
  projectFileGateMessage?: string | null;
  requestedBackFormat?: { key: number; formatSource: TemplateCardFormatSource } | null;
  onRequestedBackFormatConsumed?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function CardTemplateMaker({
  showProjectActions,
  pipelineDesignSource,
  canUseProjectFiles,
  showCardWatermark,
  onSaveTemplate,
  onSubmitTemplateRevision,
  onPrepareTemplateReview,
  onSubmitTemplateReview,
  onContinueNewTemplateInPipeline,
  templates,
  defaultTemplates,
  backFaceTemplates,
  userTemplates,
  onDeleteTemplate,
  onCloneTemplate,
  onExportProject,
  onImportProject,
  onLoadProject,
  onStartCheckout,
  appearanceStyles,
  onSaveAppearanceStyle,
  selectedTemplateIdForEditing,
  onSelectTemplateForEditing,
  canSubmitSharedTemplateRevision,
  canPublishSharedLibrary,
  canUploadCustomAssets,
  fileInputRef,
  isCheckoutStarting,
  isActive,
  onReturnToTemplateMaker,
  projectFileGateMessage,
  requestedBackFormat,
  onRequestedBackFormatConsumed,
  onDirtyChange,
}: CardTemplateMakerProps) {
  const { toast } = useToast();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const {
    acceptTemplate,
    availableFonts,
    beginDraft,
    controller,
    contributorFontFaceCss,
    fontFailure,
    retryFonts,
    isDirty,
    isHydrated: draftPersistenceHydrated,
  } = useTemplateEditorSession({ isActive, selectedTemplateId: selectedTemplateIdForEditing, templates });
  useEffect(() => { if (isActive) onDirtyChange?.(isDirty); }, [isActive, isDirty, onDirtyChange]);
  const {
    canvas,
    currentTemplate,
    future,
    history,
    redo,
    selectedElement,
    selectedElementId,
    selectElement: selectElementInController,
    setSelectedElementId,
    undo,
  } = controller;
  const mountedRef = useRef(false);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  const latestEditorRef = useRef({ template: currentTemplate, isDirty, isActive });
  latestEditorRef.current = { template: currentTemplate, isDirty, isActive };
  const isSharedTemplate = currentTemplate.templateSource === 'default';
  const isReviewDraft = Boolean(currentTemplate.templatePipelineContext);
  const [isPreparingReview, setIsPreparingReview] = useState(false);
  const isSharedLineageDraft = currentTemplate.templateSource === 'user'
    && currentTemplate.templateRegistryStatus === 'draft'
    && Boolean(currentTemplate.templateLineageId)
    && currentTemplate.templateLineageId === currentTemplate.templateOriginLineageId;
  const canSubmitExistingRevision = (isSharedTemplate || isSharedLineageDraft) && canSubmitSharedTemplateRevision;
  const canSubmitNewTemplate = !isSharedTemplate && !isSharedLineageDraft && canSubmitSharedTemplateRevision;
  const [pendingRaster, setPendingRaster] = useState<{ selection: ManagedRasterSelection; name: string; snapshot: string } | null>(null);
  const rasterSnapshot = JSON.stringify(currentTemplate);
  const rasterIssue = pendingRaster && (pendingRaster.snapshot !== rasterSnapshot || pendingRaster.selection.elementId !== selectedElement?.id)
    ? 'The Template or selected slot changed. Clear this pending adoption and choose again before submitting.' : null;
  const requireRasterSelection = useCallback(() => {
    if (rasterIssue) throw new Error(rasterIssue);
    return pendingRaster?.selection;
  }, [pendingRaster, rasterIssue]);
  const nextTemplateRevision = Number(currentTemplate.templateRevision ?? 0) + 1;
  const variables = useTemplateEditorVariables({ controller, toast });
  const [requestedLibrarySectionId, setRequestedLibrarySectionId] = useState<string | null>(null);
  const [pendingTemplateChange, setPendingTemplateChange] = useState<(() => void) | null>(null);
  const [saveName, setSaveName] = useState('');
  const [contextElement, setContextElement] = useState<FreeformCardElement | null>(null);
  const [attemptRecoveryReady, setAttemptRecoveryReady] = useState(false);
  const [hasSavedPipelineAttempts, setHasSavedPipelineAttempts] = useState(false);
  const [isCreatingPipelineDraft, setIsCreatingPipelineDraft] = useState(false);
  const [isSubmittingSharedRevision, setIsSubmittingSharedRevision] = useState(false);
  const wasActiveRef = useRef(isActive);
  const selectElement = useCallback((id: string | null) => {
    selectElementInController(id);
    if (id !== null) requestAnimationFrame(() => { canvasRef.current?.focus(); });
  }, [selectElementInController]);
  const gridSize = canvas.gridSize || 20;
  const { richTextHighlightColor, setRichTextHighlightColor: setRichTextHighlightColorAction } = useEditorPreferences();
  const elements = useTemplateEditorElements({ appearanceStyles, canUploadCustomAssets, controller, gridSize, onSaveAppearanceStyle, selectElement, toast });
  const { addElement, deleteSelected, duplicateSelected } = elements;
  const {
    autoFitCanvas,
    clearDepthSelection,
    centerCanvasViewport,
    fitCanvasToViewport,
    gutter,
    handleCanvasKeyDown,
    handleDrop,
    handleElementPointerDown,
    handlePointerMove,
    handlePointerUp,
    handleResizePointerDown,
    handleStagePointerDownCapture,
    handleStagePointerMoveCapture,
    handleStagePointerUpCapture,
    handleStageWheel,
    mobilePanel,
    previewMode,
    resetCanvasZoom,
    setAutoFitCanvas,
    setMobilePanel,
    setPreviewMode,
    setShowGrid,
    setSnapToGrid,
    setZoom,
    showGrid,
    snapToGrid,
    stageRef,
    zoom,
  } = useTemplateEditorViewport({ addElement, canvasRef, controller, deleteSelected, selectElement });
  const openLibrary = useCallback(() => { setRequestedLibrarySectionId(null); setMobilePanel('library'); }, [setMobilePanel]);
  const openLibrarySection = useCallback((sectionId: string) => { setRequestedLibrarySectionId(sectionId); setMobilePanel('library'); }, [setMobilePanel]);
  const openElementActions = useCallback((element: FreeformCardElement) => { selectElement(element.id); setContextElement(element); }, [selectElement]);
  const openElementInspector = useCallback((element: FreeformCardElement) => { selectElement(element.id); setMobilePanel('inspector'); }, [selectElement, setMobilePanel]);
  const requestTemplateChange = useCallback((action: () => void) => { if (!latestEditorRef.current.isDirty) action(); else setPendingTemplateChange(() => action); }, []);
  const openPipelineDestination = useCallback((url: string, templateId: string | null) => {
    // An old request may finish after switching documents or closing Design. Its
    // retained attempt remains recoverable; it must not navigate the new context.
    if (!mountedRef.current || !latestEditorRef.current.isActive || latestEditorRef.current.template.id !== templateId) return;
    requestTemplateChange(() => window.location.assign(url));
  }, [requestTemplateChange]);
  const commands = useTemplateEditorCommands({
    acceptTemplate,
    beginDraft,
    controller,
    deleteSelected,
    duplicateSelected,
    isActive,
    onCloneTemplate,
    onSaveTemplate,
    onSelectTemplate: onSelectTemplateForEditing,
    setAutoFitCanvas,
    setPreviewMode,
    setShowGrid,
    setZoom,
    requestTemplateChange,
    templates: defaultTemplates,
    toast,
  });
  const requestNewTemplate = commands.requestNewTemplate;
  useEffect(() => {
    if (!isActive || !requestedBackFormat) return;
    requestNewTemplate('back-preset', requestedBackFormat.formatSource);
    onRequestedBackFormatConsumed?.();
  }, [isActive, onRequestedBackFormatConsumed, requestNewTemplate, requestedBackFormat]);
  const saveAndContinue = useCallback(async () => {
    const templateToSave = { ...currentTemplate, name: saveName.trim() };
    if (!await commands.saveTemplate(templateToSave)) return;
    const action = pendingTemplateChange;
    setPendingTemplateChange(null);
    action?.();
  }, [commands, currentTemplate, pendingTemplateChange, saveName]);
  const discardAndContinue = useCallback(() => { const action = pendingTemplateChange; setPendingTemplateChange(null); action?.(); }, [pendingTemplateChange]);
  useEffect(() => { if (pendingTemplateChange !== null) setSaveName(currentTemplate.name ?? ''); }, [currentTemplate.name, pendingTemplateChange]);
  useEffect(() => {
    if (wasActiveRef.current && !isActive && isDirty) setPendingTemplateChange(() => () => undefined);
    wasActiveRef.current = isActive;
  }, [isActive, isDirty]);
  const { commandPaletteOpen, isSavingTemplate, saveTemplate: handleSave, setCommandPaletteOpen } = commands;
  const handleContinueInPipeline = useCallback(async () => {
    if (isCreatingPipelineDraft) return;
    if (!await commands.saveTemplate()) return;
    setIsCreatingPipelineDraft(true);
    try {
      const destination = await onContinueNewTemplateInPipeline(currentTemplate, requireRasterSelection());
      openPipelineDestination(destination, currentTemplate.id);
    }
    catch (error) { toast({ title: 'Pipeline outcome not confirmed', description: error instanceof Error ? error.message : 'Unable to continue this Template in the Pipeline.', variant: 'destructive' }); }
    finally { setIsCreatingPipelineDraft(false); }
  }, [commands, currentTemplate, isCreatingPipelineDraft, onContinueNewTemplateInPipeline, openPipelineDestination, requireRasterSelection, toast]);
  const handleSubmitSharedRevision = useCallback(async () => {
    if (!canSubmitExistingRevision || isSubmittingSharedRevision || isReviewDraft) return;
    if (isDirty && !await commands.saveTemplate()) return;
    setIsSubmittingSharedRevision(true);
    try { await onSubmitTemplateRevision(currentTemplate, requireRasterSelection()); setPendingRaster(null); }
    catch (error) { toast({ title: canPublishSharedLibrary ? 'Template revision not published' : 'Template revision not submitted', description: error instanceof Error ? error.message : 'Unable to send this Template revision to the Pipeline.', variant: 'destructive' }); }
    finally { setIsSubmittingSharedRevision(false); }
  }, [canPublishSharedLibrary, canSubmitExistingRevision, commands, currentTemplate, isDirty, isReviewDraft, isSubmittingSharedRevision, onSubmitTemplateRevision, requireRasterSelection, toast]);

  const handlePrepareReview = useCallback(async () => {
    if (!onPrepareTemplateReview || isPreparingReview || isDirty || !(isSharedTemplate || isSharedLineageDraft) || isReviewDraft) return;
    setIsPreparingReview(true);
    const baseline = JSON.stringify(currentTemplate);
    try { beginDraft(await onPrepareTemplateReview(currentTemplate, () => !latestEditorRef.current.isDirty && JSON.stringify(latestEditorRef.current.template) === baseline)); }
    catch (error) { toast({ title: 'Review draft not prepared', description: error instanceof Error ? error.message : 'Your existing work is unchanged.', variant: 'destructive' }); }
    finally { setIsPreparingReview(false); }
  }, [beginDraft, currentTemplate, isDirty, isPreparingReview, isReviewDraft, isSharedLineageDraft, isSharedTemplate, onPrepareTemplateReview, toast]);
  const handleSubmitReview = useCallback(async () => {
    if (!onSubmitTemplateReview || !isReviewDraft || isSubmittingSharedRevision) return;
    if (isDirty && !await commands.saveTemplate()) return;
    setIsSubmittingSharedRevision(true);
    try { await onSubmitTemplateReview(currentTemplate); }
    catch (error) { toast({ title: 'Review submission not confirmed', description: error instanceof Error ? error.message : 'Retry the same saved snapshot. Your browser draft is preserved.', variant: 'destructive' }); }
    finally { setIsSubmittingSharedRevision(false); }
  }, [commands, currentTemplate, isDirty, isReviewDraft, isSubmittingSharedRevision, onSubmitTemplateReview, toast]);

  const savePresentation = isSharedTemplate && !canSubmitSharedTemplateRevision
    ? { label: 'Save a personal Template copy', shortLabel: isSavingTemplate ? 'Saving…' : 'Save copy', description: 'Save your changes as a personal browser Template. The CardForge Library original stays unchanged. (Ctrl+S)' }
    : canSubmitExistingRevision
      ? { label: 'Save Template draft', shortLabel: isSavingTemplate ? 'Saving…' : 'Save', description: 'Commit this design draft to your browser work. Pipeline submission is a separate action. (Ctrl+S)' }
      : { label: 'Save Template in this browser', shortLabel: isSavingTemplate ? 'Saving…' : 'Save', description: 'Save this personal Template in your browser library. (Ctrl+S)' };
  const editorActions = createTemplateEditorActions({
    canUndo: history.length > 0,
    canRedo: future.length > 0,
    showGrid,
    snapToGrid,
    previewMode,
    onUndo: undo,
    onRedo: redo,
    onZoomOut: () => { setAutoFitCanvas(false); setZoom(value => clamp(Math.round((value - CANVAS_ZOOM.step) * 100) / 100, CANVAS_ZOOM.min, CANVAS_ZOOM.max)); },
    onZoomIn: () => { setAutoFitCanvas(false); setZoom(value => clamp(Math.round((value + CANVAS_ZOOM.step) * 100) / 100, CANVAS_ZOOM.min, CANVAS_ZOOM.max)); },
    onFitToScreen: fitCanvasToViewport,
    onActualSize: resetCanvasZoom,
    onCenterCanvas: centerCanvasViewport,
    onToggleGrid: () => setShowGrid(value => !value),
    onToggleSnapToGrid: () => setSnapToGrid(value => !value),
    onTogglePreviewMode: () => setPreviewMode(value => !value),
    onOpenCommandPalette: () => setCommandPaletteOpen(true),
    onSave: handleSave,
    saveDisabled: isSavingTemplate,
    savePresentation,
  });
  const saveAction = editorActions.find((action) => action.id === 'save');
  useQuickActionsContribution(isActive && draftPersistenceHydrated, {
    title: 'Design actions',
    actions: [
      ...editorActions.map(({ id, label, description, disabled, active, onSelect }) => ({ id, label, description, disabled, active, onSelect })),
      { id: 'duplicate-element', label: 'Duplicate selected element', disabled: !selectedElementId || Boolean(selectedElement?.locked), onSelect: duplicateSelected },
      { id: 'delete-element', label: 'Remove selected element', disabled: !selectedElementId || Boolean(selectedElement?.locked), onSelect: deleteSelected },
    ],
    shortcuts: [
      'Ctrl/Cmd+S · Save Template',
      'Ctrl/Cmd+Z · Undo; Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y · Redo',
      'Ctrl/Cmd+D · Duplicate selected element',
      'Ctrl/Cmd+K · Command palette',
      'G · Grid; P · Preview; + / − · Zoom',
      'On the canvas: Arrow keys · Move; Shift+Arrow · Larger step; Delete · Remove',
    ],
  });
  const livePreviewData = useMemo(() => initializeCardDataFromTemplate(currentTemplate, currentTemplate.templatePreviewData ?? {})[1], [currentTemplate]);
  const renderElements = useMemo(() => getCardFaceCanvas({ uniqueId: 'template-editor-surface', template: currentTemplate, data: livePreviewData }, 'front')?.elements ?? canvas.elements, [canvas.elements, currentTemplate, livePreviewData]);
  const renderEditableElement = useCallback((element: FreeformCardElement) => {
    const worldElement = resolveCanvasElementWorldGeometry(element, canvas.elements);
    const rendered = renderElements.find((candidate) => candidate.id === element.id) ?? element;
    return <TemplateEditableElement
      key={element.id}
      element={worldElement}
      renderElement={resolveCanvasElementWorldGeometry(rendered, renderElements)}
      livePreviewData={livePreviewData}
      selected={selectedElementId === element.id}
      zoom={zoom}
      onElementContextAction={openElementActions}
      onElementEdit={openElementInspector}
      onElementPointerDown={handleElementPointerDown}
      onResizePointerDown={handleResizePointerDown}
    />;
  }, [canvas.elements, handleElementPointerDown, handleResizePointerDown, livePreviewData, openElementActions, openElementInspector, renderElements, selectedElementId, zoom]);
  const canvasFrameStyle: React.CSSProperties = { width: canvas.width, height: canvas.height, transform: `scale(${zoom})`, transformOrigin: 'top left' };
  if (!draftPersistenceHydrated) return <div className="flex min-h-[60vh] items-center justify-center rounded border border-[var(--cf-editor-border)] bg-[#080b10] px-6 text-center font-mono text-xs uppercase tracking-[0.12em] text-[#aeb6c4]" role="status" aria-live="polite">Loading editor workspace…</div>;

  return (
    <TooltipProvider>
      <div className={cn('cardforge-maker-shell min-h-0 overflow-hidden rounded-[10px] border', makerTheme.shell)} data-mobile-panel={mobilePanel}>
        {fontFailure ? <div role="alert" className="border-b border-amber-500/40 p-2 text-sm">{fontFailure} <button type="button" className="underline" onClick={retryFonts}>Retry fonts</button></div> : null}
        {pipelineDesignSource?.localTemplateId === currentTemplate.id ? <PipelineSourceFeedback key={pipelineDesignSource.submissionId} submissionId={pipelineDesignSource.submissionId} /> : isSharedTemplate && currentTemplate.id ? <PublishedSourceFeedback key={currentTemplate.id} registryAssetId={currentTemplate.id} template={currentTemplate} /> : null}
        <TemplateEditorTopBar actions={editorActions} isDirty={isDirty} toolButtonClassName={makerTheme.toolButton} activeButtonClassName={makerTheme.activeButton} />
        {isSharedTemplate || isSharedLineageDraft ? (
          <div className="cardforge-template-status flex flex-col gap-2 border-b border-[#2b2415] bg-[#100d08] px-3 py-2 text-xs text-[var(--cf-text-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2">
              {canSubmitExistingRevision ? <GitPullRequestArrow className="mt-0.5 h-4 w-4 shrink-0 text-[#d5ad54]" /> : <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[#d5ad54]" />}
              <div>
                <p className="cardforge-template-status-title font-medium text-[var(--cf-accent-text)]">{isReviewDraft ? `Review draft · published revision ${currentTemplate.templatePipelineContext!.expectedBase.baseRevisionNumber} is the base` : canSubmitExistingRevision ? `Shared Template · revision ${Number(currentTemplate.templateRevision ?? 0)} is the base` : 'CardForge Library Template'}</p>
                <p className="cardforge-template-status-description mt-0.5 leading-5">{isReviewDraft ? 'Save keeps your browser work. Submit for review creates an unpublished same-lineage revision; editorial approval and publication remain separate.' : canSubmitExistingRevision ? `Save commits your browser draft. ${canPublishSharedLibrary ? 'Publish revision' : 'Submit revision'} ${nextTemplateRevision} is a separate Pipeline action, so saving never changes shared truth by itself.` : 'You can edit this Template freely. Saving creates a personal browser copy and keeps the shared original unchanged.'}</p>
              </div>
            </div>
            {canSubmitExistingRevision ? (
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {isReviewDraft ? (
                  <Button type="button" size="sm" disabled={!canPublishSharedLibrary || !onSubmitTemplateReview || isSavingTemplate || isSubmittingSharedRevision} onClick={() => void handleSubmitReview()}>
                    {isSubmittingSharedRevision ? 'Submitting…' : 'Submit for review'}
                  </Button>
                ) : <>
                  <Button type="button" size="sm" disabled={isSavingTemplate || isSubmittingSharedRevision || isPreparingReview} onClick={() => void handleSubmitSharedRevision()}>
                    {isSubmittingSharedRevision ? canPublishSharedLibrary ? 'Publishing…' : 'Submitting…' : canPublishSharedLibrary ? `Publish revision ${nextTemplateRevision}` : `Submit revision ${nextTemplateRevision}`}
                  </Button>
                  {canPublishSharedLibrary && (isSharedTemplate || isSharedLineageDraft) && onPrepareTemplateReview ? (
                    <Button type="button" size="sm" variant="outline" disabled={isDirty || isSavingTemplate || isSubmittingSharedRevision || isPreparingReview} onClick={() => void handlePrepareReview()} title={isDirty ? 'Preserve these edits first. Prepare a review from an unchanged published Template.' : 'Start an unpublished correction from the exact published source.'}>
                      {isPreparingReview ? 'Preparing…' : 'Prepare review draft'}
                    </Button>
                  ) : null}
                </>}
                <Link href={canPublishSharedLibrary ? '/owner?workspace=library&pipelineStatus=submitted' : '/account?section=library&scope=pipeline'} className="cardforge-template-status-action font-medium text-[var(--cf-accent-strong)] underline decoration-[#7f6225] underline-offset-4 hover:text-[var(--cf-accent-text)]">{canPublishSharedLibrary ? 'Review revisions' : 'Open Forge Review'}</Link>
              </div>
            ) : null}
          </div>
        ) : canSubmitNewTemplate ? (
          <div className="cardforge-template-status flex flex-col gap-2 border-b border-[#2b2415] bg-[#100d08] px-3 py-2 text-xs text-[var(--cf-text-muted)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2"><GitPullRequestArrow className="mt-0.5 h-4 w-4 shrink-0 text-[#d5ad54]" /><div><p className="cardforge-template-status-title font-medium text-[var(--cf-accent-text)]">Personal Template · not shared</p><p className="cardforge-template-status-description mt-0.5 leading-5">Save locally as often as you like. Continue in Pipeline carries over the authored design facts, then asks you to complete classification and source details before review.</p></div></div>
            <Button type="button" size="sm" className="cardforge-template-status-action shrink-0 bg-[#d5ad54] text-[#161007] hover:bg-[var(--cf-accent-strong)]" disabled={isCreatingPipelineDraft || isSavingTemplate || Boolean(currentTemplate.id && !attemptRecoveryReady)} onClick={() => void handleContinueInPipeline()}>{isCreatingPipelineDraft ? 'Opening Pipeline…' : hasSavedPipelineAttempts ? pendingRaster ? 'Continue selected adoption' : 'Continue current work as a separate submission' : 'Continue in Pipeline'}</Button>
          </div>
        ) : null}
        {canSubmitNewTemplate && currentTemplate.id ? <TemplatePipelineAttemptRecovery templateId={currentTemplate.id} busy={isCreatingPipelineDraft} onAttemptsChange={setHasSavedPipelineAttempts} onReadyChange={setAttemptRecoveryReady} onOpenDestination={url => openPipelineDestination(url, currentTemplate.id)} /> : null}
        {pendingRaster ? <div role="status" className="rounded border border-amber-500 p-2 text-sm">
          Pending managed adoption: {pendingRaster.name}. This picture appears in the Pipeline version only after successful submission. Local Save and export keep your current picture unchanged.
          {rasterIssue ? <p>{rasterIssue}</p> : null}
          <Button type="button" variant="outline" size="sm" disabled={isCreatingPipelineDraft || isSubmittingSharedRevision} onClick={() => setPendingRaster(null)}>Clear pending adoption</Button>
        </div> : null}
        <TemplateCommandPalette open={commandPaletteOpen} selectedElement={selectedElement} showGrid={showGrid} snapToGrid={snapToGrid} previewMode={previewMode} onOpenChange={setCommandPaletteOpen} onAddElement={(type, preset) => { addElement(type, undefined, preset); setMobilePanel('canvas'); }} onDuplicateSelected={duplicateSelected} onDeleteSelected={deleteSelected} saveAction={saveAction!} onShowLibrary={openLibrary} onShowInspector={() => setMobilePanel('inspector')} onShowTemplateSettings={() => openLibrarySection('setup')} onToggleGrid={() => setShowGrid(value => !value)} onToggleSnap={() => setSnapToGrid(value => !value)} onTogglePreview={() => setPreviewMode(value => !value)} />
        <MobileCanvasControls actions={editorActions} isDirty={isDirty} templateName={currentTemplate.name} onOpenInspector={() => setMobilePanel('inspector')} onOpenMenu={openLibrary} />
        <div className="cardforge-maker-grid grid min-h-0 min-w-0 grid-cols-1 lg:grid-cols-[240px_minmax(320px,1fr)_300px] xl:grid-cols-[280px_minmax(420px,1fr)_330px] 2xl:grid-cols-[300px_minmax(520px,1fr)_360px]">
          {contributorFontFaceCss && <style>{contributorFontFaceCss}</style>}
          <TemplateEditorLibrarySidebar showProjectActions={showProjectActions} backFaceTemplates={backFaceTemplates} canUseProjectFiles={canUseProjectFiles} commands={commands} controller={controller} defaultTemplates={defaultTemplates} elements={elements} fileInputRef={fileInputRef} isCheckoutStarting={isCheckoutStarting} onDeleteTemplate={onDeleteTemplate} onElementAdded={() => setMobilePanel('canvas')} onExportProject={onExportProject} onImportProject={onImportProject} onLoadProject={onLoadProject} onSelectElement={selectElement} onSelectTemplateId={onSelectTemplateForEditing} onStartCheckout={onStartCheckout} projectFileGateMessage={projectFileGateMessage} richTextHighlightColor={richTextHighlightColor} showCardWatermark={showCardWatermark} templates={templates} userTemplates={userTemplates} requestedSectionId={requestedLibrarySectionId} onRequestedSectionHandled={() => setRequestedLibrarySectionId(null)} onClose={() => setMobilePanel('canvas')} />
          <TemplateCanvasStage gutter={gutter} autoFitCanvas={autoFitCanvas} canvas={canvas} canvasFrameStyle={canvasFrameStyle} canvasRef={canvasRef} currentTemplate={currentTemplate} gridSize={gridSize} rulerUnit={commands.customUnit} rulerPixelsPerUnit={commands.rulerPixelsPerUnit} livePreviewData={livePreviewData} previewMode={previewMode} richTextHighlightColor={richTextHighlightColor} selectedElement={selectedElement} showCardWatermark={showCardWatermark} showGrid={showGrid} stageRef={stageRef} zoom={zoom} onCanvasKeyDown={handleCanvasKeyDown} onClearDepthSelection={clearDepthSelection} onDeselectCanvas={() => setSelectedElementId(null)} onDrop={handleDrop} onPointerMove={handlePointerMove} onPointerUp={handlePointerUp} onStagePointerDownCapture={handleStagePointerDownCapture} onStagePointerMoveCapture={handleStagePointerMoveCapture} onStagePointerUpCapture={handleStagePointerUpCapture} onStageWheel={handleStageWheel} renderEditableElement={renderEditableElement} />
          <TemplateEditorInspectorSidebar managedAdoption={!isReviewDraft && (canSubmitNewTemplate || canSubmitExistingRevision) && selectedElement ? {
            pendingName: pendingRaster?.selection.elementId === selectedElement.id ? pendingRaster.name : undefined,
            issue: isCreatingPipelineDraft || isSubmittingSharedRevision ? 'Wait for the current submission outcome.' : managedRasterSlotIssue(currentTemplate, selectedElement.id),
            onSelect: (selection, name) => setPendingRaster({ selection, name, snapshot: rasterSnapshot }),
          } : undefined} availableFonts={availableFonts} canUploadCustomAssets={canUploadCustomAssets} commands={commands} controller={controller} elements={elements} onRichTextHighlightColorChange={setRichTextHighlightColorAction} richTextHighlightColor={richTextHighlightColor} variables={variables} onClose={() => setMobilePanel('canvas')} />
        </div>
        <div id="maker-shortcuts-help" className="sr-only">Open Actions for Design shortcuts. On the focused canvas, Arrow keys move a selected element; Shift takes a larger step.</div>
        <MobileElementActions element={contextElement} onDelete={() => { deleteSelected(); setContextElement(null); }} onDuplicate={() => { duplicateSelected(); setContextElement(null); }} onEdit={() => { if (contextElement) openElementInspector(contextElement); setContextElement(null); }} onOpenChange={(open) => !open && setContextElement(null)} />
        <NewCardDesignDialog open={commands.newTemplateRequest !== null} usage={commands.newTemplateRequest?.usage ?? 'standard'} initialFormat={commands.newTemplateRequest?.formatSource ?? currentTemplate} canClone={Boolean(currentTemplate.id)} brandedBackFormatIds={defaultTemplates.filter((template) => template.templateUsage === 'back-preset' && template.templateRegistryStatus === 'published').map((template) => template.formatId).filter((formatId): formatId is NonNullable<typeof formatId> => Boolean(formatId))} onOpenChange={(open) => { if (!open) commands.setNewTemplateRequest(null); }} onCreate={commands.createNewTemplate} />
        <AlertDialog open={pendingTemplateChange !== null} onOpenChange={(open) => !open && setPendingTemplateChange(null)}>
          <AlertDialogContent>
            <AlertDialogHeader><AlertDialogTitle>Save changes to “{currentTemplate.name || 'Untitled Template'}”?</AlertDialogTitle><AlertDialogDescription>{currentTemplate.templateSource === 'default' && !canSubmitSharedTemplateRevision ? 'This is a CardForge Library Template. Saving creates a personal browser copy and keeps the shared original unchanged.' : 'Save commits this design draft to your browser work. Pipeline submission and publication are separate actions.'}</AlertDialogDescription></AlertDialogHeader>
            <div className="space-y-2"><label htmlFor="template-save-name" className="text-sm font-medium text-foreground">Template name</label><Input id="template-save-name" value={saveName} onChange={(event) => setSaveName(event.target.value)} placeholder="Name this Template" /></div>
            <AlertDialogFooter><AlertDialogCancel onClick={() => onReturnToTemplateMaker()}>Keep editing</AlertDialogCancel><Button type="button" variant="outline" onClick={discardAndContinue}>Don’t save</Button><AlertDialogAction disabled={isSavingTemplate} onClick={() => void saveAndContinue()}>{isSavingTemplate ? 'Saving…' : currentTemplate.templateSource === 'default' && !canSubmitSharedTemplateRevision ? 'Save as personal Template' : 'Save changes'}</AlertDialogAction></AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  );
}
