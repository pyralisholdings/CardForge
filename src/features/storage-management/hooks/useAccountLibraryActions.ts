"use client";

import type { PipelineDesignSource } from '@/features/pipeline/client/engagement';
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

import { useToast } from '@/components/ui/use-toast';
import type { AccountExperienceProjection } from '@/features/account/client/experience';
import {
  createActionRuntime,
  type ActionDescriptor,
  type ActionOperationResult,
} from '@/features/app-shell/client/environment';
import { createDeskReturnHref } from '@/features/app-shell/client/navigation';
import { createSendToPipelineActionDescriptor, type PipelineSubmission } from '@/features/pipeline/client';
import { createPublishedSetCopy } from '@/features/project/client/published-sets';
import { useProjectLibraryWorkspace } from '@/features/project/client/libraryWorkspace';
import { prepareSelectedSet } from '@/features/project/client/workspace';
import { getProjectPersistenceScope } from '@/features/project/client/persistence-workspace';

import type { AccountLibraryItem } from '../model/accountLibrary';
import { getAccountLibraryEnvironmentActions } from '../model/accountLibraryEnvironment';
import {
  createAccountLibraryActionDefinitions,
  createLibraryLocationsHref,
  type AccountLibraryActionCommands,
} from '../lib/accountLibraryActions';
import type { LibraryScope } from '../model/libraryScopes';
import type { useAccountLibraryProjection } from './useAccountLibraryProjection';
import {
  createLibraryZoneAction as zoneAction,
  createLibraryReviewAction,
  getSharedLibraryActions as sharedActions,
  type LibraryViewItem,
} from '../components/LibraryObjectPresentation';

type LibraryTool = 'review-manage' | 'pipeline-operations' | 'revise-existing' | 'locations' | 'contribute' | 'edit-contribution' | 'design' | 'card-edit' | null;
type LibraryToolId = Exclude<LibraryTool, null>;
type AccountLibraryProjection = Pick<ReturnType<typeof useAccountLibraryProjection>, 'busyItemId' | 'openItem' | 'refresh' | 'router'>;
type CommandTarget = LibraryViewItem | { scope: 'personal'; id: string; personal: AccountLibraryItem } | null;

interface UseAccountLibraryActionsOptions {
  activeLoading: boolean;
  openCreateSet: () => void;
  reviewUpdates: (setId: string) => void;
  activeScope: LibraryScope;
  activeTool: LibraryTool;
  closeDetail: () => void;
  createCompatibilityReturnTo: () => string;
  currentItem: LibraryViewItem | null;
  selectionIdentity: object;
  designReturnFocusId: string | null;
  editingSubmission: PipelineSubmission | null;
  experience: AccountExperienceProjection;
  openContributionTool: (options?: { setId?: string | null }) => void;
  projection: AccountLibraryProjection;
  refresh: () => void;
  closeTool: () => void;
  openReview: (item: LibraryViewItem) => void;
  closeContextualTool: () => void;
  openTool: (toolId: LibraryToolId, targetIds?: readonly string[]) => void;
  setDesignSource?: (source: PipelineDesignSource | null) => void;
  setDesignReturnFocusId: Dispatch<SetStateAction<string | null>>;
  setEditingSubmission: Dispatch<SetStateAction<PipelineSubmission | null>>;
  setLocationItem: (item: AccountLibraryItem) => void;
  setPendingDeleteItem: Dispatch<SetStateAction<AccountLibraryItem | null>>;
}

export function useAccountLibraryActions({
  openCreateSet,
  reviewUpdates,
  activeScope,
  activeTool,
  closeDetail,
  createCompatibilityReturnTo,
  currentItem,
  selectionIdentity,
  designReturnFocusId,
  editingSubmission,
  experience,
  openContributionTool,
  projection,
  refresh,
  closeTool,
  openReview,
  closeContextualTool,
  openTool,
  setDesignSource,
  setDesignReturnFocusId,
  setEditingSubmission,
  setLocationItem,
  setPendingDeleteItem,
}: UseAccountLibraryActionsOptions) {
  const { toast } = useToast();
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const openContext = useRef<{ key: string; selection: object }>({ key: '', selection: selectionIdentity });
  // Projection changes can replace a source row after import without changing
  // the creator's selection. Keep that operation alive, but invalidate it on
  // each real selection/surface transition, even if the creator later returns.
  const openContextKey = JSON.stringify([getProjectPersistenceScope(), activeScope, activeTool]);
  if (openContext.current.key !== openContextKey || openContext.current.selection !== selectionIdentity) {
    openContext.current = { key: openContextKey, selection: selectionIdentity };
  }
  const [failure, setFailure] = useState<{ itemId: string; message: string } | null>(null);
  const projectWorkspace = useProjectLibraryWorkspace();
  const {
    openTemplateDesign,
    duplicateSet,
    duplicateTemplate,
    prepareTemplateForDesign,
    installTemplate,
  } = projectWorkspace.actions;

  const personalActions = (item: AccountLibraryItem): ActionDescriptor[] => [
    ...getAccountLibraryEnvironmentActions(item, {
      disabledReason: projection.busyItemId !== null ? 'Finish the current Library action first.' : undefined,
      canUseProjectFiles: experience.capabilities.canUseProjectFiles,
    }),
    ...(experience.contributor.canSubmit && item.references.localSetId ? [createSendToPipelineActionDescriptor({
      id: 'library.send-pipeline', objectKind: 'set', sources: ['browser-local'],
    })] : []),
  ];

  const openDesignTool = (templateId: string, focusReturnId: string, submissionId?: string) => {
    setDesignSource?.(submissionId ? { localTemplateId: templateId, submissionId } : null);
    openTemplateDesign(templateId);
    setDesignReturnFocusId(focusReturnId);
    openTool('design', [templateId]);
    closeDetail();
    const params = new URLSearchParams({ section: 'library', scope: activeScope, tool: 'design', artifact: templateId });
    const href = `/account?${params.toString()}`;
    projection.router.replace(href);
    return href;
  };

  const contextualActions = (item: Extract<LibraryViewItem, { scope: 'published' | 'pipeline' }>) => [
    ...sharedActions(item),
    ...(experience.owner && experience.signedIn ? [createLibraryReviewAction()] : []),
  ];

  const actions: ActionDescriptor[] = activeTool
    ? [zoneAction(activeTool === 'locations' ? 'library.close-locations' : 'library.close-tool', activeTool === 'locations' ? 'Close locations' : activeTool === 'edit-contribution' ? 'Close submission editor' : activeTool === 'design' ? 'Close Design' : activeTool === 'card-edit' ? 'Close card editor' : 'Close contribution tool')]
    : currentItem?.scope === 'personal'
      ? personalActions(currentItem.personal).filter((action) => action.id !== 'library.review-updates')
      : currentItem?.scope === 'published' || currentItem?.scope === 'pipeline' ? contextualActions(currentItem)
        : [zoneAction('library.create-set', 'New Set')];

  const openPersonalItem = async (item: AccountLibraryItem): Promise<ActionOperationResult> => {
    if (item.references.localSetId) {
      const prepared = prepareSelectedSet({ ...item, references: { ...item.references, localSetId: item.references.localSetId } });
      const href = createDeskReturnHref(`set:${prepared.setId}`, null, createCompatibilityReturnTo());
      projection.router.push(href);
      return { kind: 'navigation', href };
    }
    if (item.references.localTemplateId) return { kind: 'navigation', href: openDesignTool(item.references.localTemplateId, `library-object-${item.id}`) };
    const returnTo = createCompatibilityReturnTo();
    const captured = openContext.current;
    return { kind: 'navigation', href: await projection.openItem(item, returnTo, () => mounted.current && openContext.current === captured) };
  };

  const duplicatePersonalItem = (item: AccountLibraryItem) => {
    if (!item.references.localSetId && !item.references.localTemplateId) throw new Error('This Library object cannot be duplicated locally.');
    const duplicateId = item.references.localSetId
      ? duplicateSet(item.references.localSetId)
      : duplicateTemplate(item.references.localTemplateId!);
    if (!duplicateId) throw new Error('CardForge could not create an independent device copy.');
    toast({ title: `${item.kind === 'template' ? 'Template' : 'Set'} duplicated`, description: `${item.name} now has an independent device copy.` });
    projection.refresh();
    return { kind: 'mutation' as const, changedIds: [duplicateId] };
  };

  const openPublishedSet = async (packageUrl: string, name: string) => {
      const result = await createPublishedSetCopy({ packageUrl, expectedName: name });
      toast({ title: 'Set created', description: `${result.setName} is now independent browser work with ${result.cardCount} card${result.cardCount === 1 ? '' : 's'}.` });
      projection.refresh();
      const href = createDeskReturnHref(`set:${result.setId}`, null, createCompatibilityReturnTo());
      projection.router.push(href);
      return { kind: 'navigation' as const, href, changedIds: [result.setId] };
  };

  const runPublishedAction = async (item: Extract<LibraryViewItem, { scope: 'published' }>, copyTemplate: boolean) => {
    if (item.published.kind === 'set' && item.published.packageUrl) {
      if (copyTemplate) throw new Error('Published Sets create an independent Set rather than a Template copy.');
      return openPublishedSet(item.published.packageUrl, item.name);
    }
    const template = item.published.template;
    if (!template) throw new Error('This published object does not provide a contextual editor or a Set package.');
    const selectedTemplateId = prepareTemplateForDesign(template, { source: 'default', copy: copyTemplate });
    if (!selectedTemplateId) throw new Error('CardForge could not prepare this Template for Design.');
    if (copyTemplate) toast({ title: 'Editable copy created', description: `${item.name} is now in your personal Templates.` });
    return { kind: 'navigation' as const, href: openDesignTool(selectedTemplateId, `library-object-${item.id}`), ...(copyTemplate ? { changedIds: [selectedTemplateId] } : {}) };
  };

  const closeLibraryTool = (locations: boolean) => {
    if (['review-manage', 'pipeline-operations', 'revise-existing'].includes(activeTool ?? '')) { closeContextualTool(); return `/account?section=library&scope=${activeScope}`; }
    const focusId = locations
      ? 'library-locations-trigger'
      : activeTool === 'edit-contribution' && editingSubmission
        ? `library-object-pipeline:${editingSubmission.targetRegistryAssetId ?? editingSubmission.registryAssetId ?? editingSubmission.id}`
        : activeTool === 'design' || activeTool === 'card-edit' ? designReturnFocusId : 'library-contribute-trigger';
    closeTool();
    setEditingSubmission(null);
    setDesignReturnFocusId(null);
    const href = `/account?section=library&scope=${activeScope}`;
    projection.router.replace(href);
    requestAnimationFrame(() => { if (focusId) document.getElementById(focusId)?.focus(); });
    return href;
  };

  const openLocations = () => {
    openTool('locations');
    closeDetail();
    const href = createLibraryLocationsHref(activeScope);
    projection.router.replace(href);
    return href;
  };

  const runPipelineLifecycle = async (
    submission: PipelineSubmission,
    action: 'withdraw' | 'retire',
  ) => {
    const consequence = action === 'withdraw'
      ? `Withdraw revision ${submission.revisionNumber ?? 1} from active review? Its immutable history remains visible, and it will not be published automatically.`
      : `Retire published revision ${submission.revisionNumber ?? 1}? It will leave new Library discovery, while existing downloaded or installed copies remain usable.`;
    if (!window.confirm(consequence)) return { kind: 'cancelled' as const };
    const response = await fetch(`/api/pipeline/${encodeURIComponent(submission.id)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const payload = await response.json().catch(() => null) as { error?: { message?: string } } | null;
    if (!response.ok) throw new Error(payload?.error?.message || `Unable to ${action} this Pipeline revision.`);
    toast({
      title: action === 'withdraw' ? 'Revision withdrawn' : 'Published revision retired',
      description: action === 'withdraw'
        ? 'The exact candidate is archived and cannot be republished by automatic voting.'
        : 'The exact revision is no longer discoverable. Existing installed copies remain usable.',
    });
    closeDetail();
    refresh();
    return { kind: 'mutation' as const, changedIds: [submission.id] };
  };

  const commandsFor = (target: CommandTarget): AccountLibraryActionCommands => {
    const personal = target?.scope === 'personal' ? target.personal : null;
    const published = target?.scope === 'published' ? target : null;
    const pipeline = target?.scope === 'pipeline' ? target : null;
    const requirePersonal = () => { if (!personal) throw new Error('Choose a Personal Library object first.'); return personal; };
    const requirePublished = () => { if (!published) throw new Error('Choose a Published Library object first.'); return published; };
    const requirePipeline = () => { if (!pipeline) throw new Error('Choose a Pipeline revision first.'); return pipeline; };
    return {
      reviewManage: () => { if (!experience.owner || !experience.signedIn || !target || target.scope === 'personal') throw new Error('Owner access and a selected shared artifact are required.'); openReview(target as LibraryViewItem); return { kind: 'tool-opened', toolId: 'review-manage' }; },
      closeLocations: () => ({ kind: 'navigation', href: closeLibraryTool(true) }),
      closeTool: () => ({ kind: 'navigation', href: closeLibraryTool(false) }),
      continuePersonal: () => openPersonalItem(requirePersonal()),
      openPersonal: () => openPersonalItem(requirePersonal()),
      reviewUpdates: () => {
        const setId = requirePersonal().references.localSetId;
        if (!setId) throw new Error('Open this Set on the device before reviewing updates.');
        reviewUpdates(setId);
        return { kind: 'tool-opened', toolId: 'set-updates' };
      },
      sendPipeline: () => {
        const item = requirePersonal();
        if (!item.references.localSetId) throw new Error('Choose a local Set before sending work to Pipeline.');
        openContributionTool({ setId: item.references.localSetId });
        return { kind: 'tool-opened', toolId: 'pipeline' };
      },
      saveMove: () => { setLocationItem(requirePersonal()); return { kind: 'tool-opened', toolId: 'locations' }; },
      duplicate: () => duplicatePersonalItem(requirePersonal()),
      deleteCopy: () => { setPendingDeleteItem(requirePersonal()); return { kind: 'tool-opened', toolId: 'delete-copy-confirmation' }; },
      viewSource: () => {
        const item = requirePersonal();
        if (!item.webViewLink) throw new Error('This Library object has no provider source link.');
        window.open(item.webViewLink, '_blank', 'noopener,noreferrer');
        return { kind: 'provider-handoff', href: item.webViewLink };
      },
      manageLocation: () => ({ kind: 'navigation', href: openLocations() }),
      usePublished: async () => pipeline?.pipeline.packageUrl
        ? await openPublishedSet(pipeline.pipeline.packageUrl, pipeline.name)
        : await runPublishedAction(requirePublished(), false),
      copyPublishedTemplate: async () => runPublishedAction(requirePublished(), true),
      editPipeline: () => {
        const item = requirePipeline();
        if (!item.pipeline.editableSubmission || item.pipeline.editableSubmission.id !== item.pipeline.submission.id || item.pipeline.ownership !== 'mine') throw new Error('This selected revision is not your editable contribution.');
        setEditingSubmission(item.pipeline.editableSubmission);
        openTool('edit-contribution', [item.pipeline.editableSubmission.id]);
        return { kind: 'tool-opened', toolId: 'edit-contribution' };
      },
      testPipeline: () => {
        const item = requirePipeline();
        if (!item.pipeline.template) throw new Error('This Pipeline revision has no Template to test.');
        const templateId = installTemplate({ ...item.pipeline.template, id: null }, 'user');
        if (!templateId) throw new Error('CardForge could not prepare this exact revision for Design.');
        toast({ title: 'Exact Pipeline revision prepared', description: `${item.name} is open as a local test copy. The shared revision is unchanged.` });
        return { kind: 'navigation', href: openDesignTool(templateId, `library-object-${item.id}`, item.pipeline.submission.id), changedIds: [templateId] };
      },
      withdrawPipeline: async () => {
        const item = requirePipeline();
        if (!item.pipeline.editableSubmission) throw new Error('This Pipeline lineage has no active unpublished candidate to withdraw.');
        return runPipelineLifecycle(item.pipeline.editableSubmission, 'withdraw');
      },
      retirePipeline: async () => {
        const item = requirePipeline();
        if (!item.pipeline.retirableSubmission) throw new Error('This Pipeline lineage has no owned published revision to retire.');
        return runPipelineLifecycle(item.pipeline.retirableSubmission, 'retire');
      },
      refresh: () => { refresh(); return { kind: 'refresh-requested' }; },
      createSet: () => { openCreateSet(); return { kind: 'tool-opened', toolId: 'new-set' }; },
    };
  };

  const executeAction = (action: ActionDescriptor, target: CommandTarget, descriptors: readonly ActionDescriptor[]) => {
    // A later explicit action supersedes a pending open, including row-menu
    // actions that do not change the detail selection.
    openContext.current = { ...openContext.current };
    setFailure(null);
    const runtime = createActionRuntime(createAccountLibraryActionDefinitions(descriptors, commandsFor(target)));
    const targetId = target?.scope === 'personal' ? target.personal.id : target?.id;
    void runtime.execute(action.id, { targetIds: targetId ? [targetId] : [] }).catch((error: unknown) => {
      if (targetId) setFailure({ itemId: targetId, message: error instanceof Error ? error.message : 'The selected Library action is unavailable.' });
      toast({ title: 'Library action could not be completed', description: error instanceof Error ? error.message : 'The selected Library action is unavailable.', variant: 'destructive' });
    });
  };

  const runPersonalAction = (actionId: string, item: AccountLibraryItem) => {
    const descriptors = personalActions(item);
    const action = descriptors.find((candidate) => candidate.id === actionId);
    if (action) executeAction(action, { scope: 'personal', id: item.id, personal: item }, descriptors);
  };

  const runPublishedRowAction = (actionId: string, item: Extract<LibraryViewItem, { scope: 'published' }>) => {
    const descriptors = contextualActions(item);
    const action = descriptors.find((candidate) => candidate.id === actionId);
    if (action) executeAction(action, item, descriptors);
  };

  return {
    actionError: failure?.itemId === (currentItem?.scope === 'personal' ? currentItem.personal.id : currentItem?.id) ? failure?.message : null,
    actions,
    openLocations,
    personalActions,
    runAction: (action: ActionDescriptor) => action.id === 'library.create-set'
      ? executeAction(action, null, [zoneAction('library.create-set', 'New Set')])
      : executeAction(action, currentItem, actions),
    runPersonalAction,
    runPublishedRowAction,
  };
}
