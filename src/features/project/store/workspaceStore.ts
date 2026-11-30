import { create } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { StateCreator } from 'zustand';
import { createJSONStorage, devtools, persist, type StateStorage } from 'zustand/middleware';

import { normalizeSetUpdateReviews, normalizeTemplatePositions, reconcileCardSets, resolveActiveCardSet } from '@/domain/cards';
import { areTemplateFormatsCompatible } from '@/domain/card-formats';
import { migrateLegacyEditorPreferences } from '../client/editorPreferenceStorage';
import {
  assertSetTemplateOwnership,
  assertSetTemplateOwnershipTransition,
  materializeLegacySetTemplates,
} from '../model/setTemplateOwnership';

import {
  createScopedProjectStorage,
  getProjectPersistenceScope,
  commitBrowserWorkspaceImport,
  confirmBrowserWorkspaceValue,
  setProjectPersistenceScope,
  type ProjectPersistenceScope,
} from '../persistence/projectPersistenceScope';
import { createAppearanceSlice } from './appearanceSlice';
import { createOutputSlice } from './outputSlice';
import { createOrganizationSlice } from './organizationSlice';
import { resolveGeneratorFrontTemplateId, selectAllTemplates } from './selectors';
import { createSettingsSlice } from './settingsSlice';
import { createTemplateSlice } from './templateSlice';
import type { ProjectState, WorkspaceLifecycleSlice } from './types';
import {
  dedupeAppearanceStyles,
  normalizeStudioView,
} from './workspaceDefaults';

const WORKSPACE_STORAGE_OPTIONS = {
  keepRecoverySnapshot: true,
  suppressWriteErrors: true,
  trackWorkspaceSaveStatus: true,
} as const;

/** A provider Move must await a committed browser copy, not only Zustand state. */
export const persistProjectWorkspaceNow = async (): Promise<void> => {
  const options = useProjectStore.persist.getOptions();
  const state = useProjectStore.getState();
  await createScopedProjectStorage('project-workspace', {
    ...WORKSPACE_STORAGE_OPTIONS,
    suppressWriteErrors: false,
  }).setItem('workspace', JSON.stringify({
    state: options.partialize ? options.partialize(state) : state,
    version: options.version,
  }));
};

/** Save and confirm the exact selected Set's current browser workspace before Output. */
export const confirmSetWorkspaceForOutput = async (setId: string, assertCurrent: () => void = () => {}): Promise<'reused' | 'saved'> => {
  const scope = getProjectPersistenceScope();
  const options = useProjectStore.persist.getOptions();
  const serialize = () => JSON.stringify({ state: options.partialize ? options.partialize(useProjectStore.getState()) : useProjectStore.getState(), version: options.version });
  if (!useProjectStore.getState().cardSets.some((set) => set.id === setId)) throw new Error('This Set is no longer available. Return to it and retry Output.');
  const value = serialize();
  const check = () => {
    if (getProjectPersistenceScope() !== scope || !useProjectStore.getState().cardSets.some((set) => set.id === setId) || serialize() !== value) {
      throw new Error('The account or Set changed while saving. Your work is unchanged; retry Output.');
    }
    assertCurrent();
  };
  check();
  const result = await confirmBrowserWorkspaceValue(value, check);
  check();
  return result;
};

type WorkspacePersistedState = Pick<
  ProjectState,
  | 'userTemplates'
  | 'appearanceStyles'
  | 'storedCards'
  | 'selectedPaperSize'
  | 'studioView'
  | 'cardSets'
  | 'activeCardSet'
  | 'generatorSelectedTemplateId'
  | 'generatorSelectedBackingTemplateId'
  | 'templateEditorSelectedTemplateId'
  | 'pdfMarginMm'
  | 'pdfCardSpacingMm'
  | 'pdfIncludeCutLines'
  | 'pdfDuplexLayout'
  | 'exportMode'
  | 'exportDpi'
>;

const inertStorage: StateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

const createWorkspaceJsonStorage = () => createJSONStorage<WorkspacePersistedState>(() => createScopedProjectStorage(
  'project-workspace',
  { ...WORKSPACE_STORAGE_OPTIONS, skipUnchangedWorkspaceWrites: true },
));

const createInertWorkspaceJsonStorage = () => createJSONStorage<WorkspacePersistedState>(() => inertStorage);
const createHydratingWorkspaceJsonStorage = () => createJSONStorage<WorkspacePersistedState>(() => ({
  ...inertStorage,
  getItem: createScopedProjectStorage('project-workspace', WORKSPACE_STORAGE_OPTIONS).getItem,
}));

const validatePersistedSetMetadata = (set: unknown): void => {
  if (!set || typeof set !== 'object' || Array.isArray(set)) {
    throw new Error('The saved workspace contains an invalid Set record. Its saved and recovery data were left unchanged.');
  }
  try {
    normalizeSetUpdateReviews((set as { updateReviews?: unknown }).updateReviews);
  } catch {
    throw new Error('The saved workspace contains unsupported Set Update Review metadata. Its saved and recovery data were left unchanged.');
  }
  const organization = (set as { organization?: unknown }).organization;
  if (organization && typeof organization === 'object' && Object.hasOwn(organization, 'templatePositions')) {
    try {
      normalizeTemplatePositions((organization as { templatePositions?: unknown }).templatePositions);
    } catch {
      throw new Error('The saved workspace contains invalid Template placement metadata. Its saved and recovery data were left unchanged.');
    }
  }
};

let hydratedPersistenceScope: ProjectPersistenceScope | null = null;
let hydrationTask: { scope: ProjectPersistenceScope; promise: Promise<void>; signal?: AbortSignal } | null = null;
let workspaceHydrationError: unknown = null;
const pendingLegacyEditorPreferenceMigrations = new Map<ProjectPersistenceScope, unknown>();
const pendingWorkspaceMigrations = new Set<ProjectPersistenceScope>();

const getCompatibleGeneratorBackingId = (
  templates: ReturnType<typeof selectAllTemplates>,
  frontTemplateId: string | null,
  backingTemplateId: string | null,
) => {
  const front = templates.find((template) => template.id === frontTemplateId);
  const back = templates.find((template) => template.id === backingTemplateId && template.templateUsage === 'back-preset');
  return front && back && areTemplateFormatsCompatible(front, back) ? back.id ?? null : null;
};

const createLifecycleSlice: StateCreator<ProjectState, [], [], WorkspaceLifecycleSlice> = (set, get) => ({
  _rehydrateCallback: () => {
    const state = get();
    const cardSets = reconcileCardSets({
      cardSets: Array.isArray(state.cardSets) ? state.cardSets : [],
      activeCardSet: state.activeCardSet,
      storedCards: state.storedCards,
    });
    const activeCardSet = resolveActiveCardSet({
      cardSets,
      preferredId: state.activeCardSet?.id,
    });
    const templates = selectAllTemplates(state);
    const currentId = resolveGeneratorFrontTemplateId(templates, state.generatorSelectedTemplateId);
    const generatorBackingTemplateId = getCompatibleGeneratorBackingId(
      templates,
      currentId,
      state.generatorSelectedBackingTemplateId,
    );
    const templateEditorSelectedTemplateId = state.templateEditorSelectedTemplateId
      && templates.some((template) => template.id === state.templateEditorSelectedTemplateId)
      ? state.templateEditorSelectedTemplateId
      : currentId ?? templates[0]?.id ?? null;

    if (
      JSON.stringify(state.cardSets ?? []) !== JSON.stringify(cardSets)
      || state.activeCardSet?.id !== activeCardSet?.id
      || state.generatorSelectedTemplateId !== currentId
      || state.generatorSelectedBackingTemplateId !== generatorBackingTemplateId
      || state.templateEditorSelectedTemplateId !== templateEditorSelectedTemplateId
    ) {
      set({
        cardSets,
        generatorSelectedTemplateId: currentId,
        generatorSelectedBackingTemplateId: generatorBackingTemplateId,
        templateEditorSelectedTemplateId,
        activeCardSet,
      });
    }

    const studioView = normalizeStudioView(state.studioView);
    const appearanceStyles = dedupeAppearanceStyles(state.appearanceStyles);
    if (studioView !== state.studioView || appearanceStyles.length !== state.appearanceStyles.length) {
      set({ studioView, appearanceStyles });
    }
  },
});

const createProjectState: StateCreator<ProjectState> = (...args) => ({
  ...createTemplateSlice(...args),
  ...createAppearanceSlice(...args),
  ...createOutputSlice(...args),
  ...createOrganizationSlice(...args),
  ...createSettingsSlice(...args),
  ...createLifecycleSlice(...args),
});

/** Run the same feature actions against a detached draft; no UI or autosave side effects. */
export const createProjectWorkspaceDraft = (expectedState: ProjectState = useProjectStore.getState()) => {
  if (useProjectStore.getState() !== expectedState) throw new Error('The workspace changed while the project was opening. Retry without discarding your current edits.');
  const draft = createStore<ProjectState>()(createProjectState);
  const data = Object.fromEntries(Object.entries(expectedState).filter(([, value]) => typeof value !== 'function'));
  draft.setState(data);
  return {
    getState: draft.getState,
    setState: draft.setState,
    commit: async (
      relatedWrites: readonly { key: string; value: string; expectedValue: string | null }[],
      signal?: AbortSignal,
      commitOptions: { replaceWholeWorkspace?: boolean; assertCurrent?: () => void } = {},
    ) => {
      signal?.throwIfAborted();
      const options = useProjectStore.persist.getOptions();
      const nextState = draft.getState();
      assertSetTemplateOwnership(nextState);
      if (!commitOptions.replaceWholeWorkspace) assertSetTemplateOwnershipTransition(expectedState, nextState);
      const controller = new AbortController();
      const abort = () => controller.abort(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      const unsubscribe = useProjectStore.subscribe(() => controller.abort());
      try { await commitBrowserWorkspaceImport({
        value: JSON.stringify({ state: options.partialize!(nextState), version: options.version }),
        relatedWrites,
        replaceWholeWorkspace: commitOptions.replaceWholeWorkspace,
        signal: controller.signal,
        beforeCommit: () => {
          if (useProjectStore.getState() !== expectedState) throw new Error('The workspace changed while the project was opening. Your edits were left unchanged; retry.');
          commitOptions.assertCurrent?.();
        },
      }); } finally { unsubscribe(); signal?.removeEventListener('abort', abort); }
      useProjectStore.persist.setOptions({ storage: createInertWorkspaceJsonStorage() });
      try {
        useProjectStore.setState(Object.fromEntries(Object.entries(nextState).filter(([, value]) => typeof value !== 'function')));
      } finally { useProjectStore.persist.setOptions({ storage: options.storage }); }
    },
  };
};

export const useProjectStore = create<ProjectState>()(
  devtools(
    persist(
      createProjectState,
      {
        name: 'workspace',
        storage: createWorkspaceJsonStorage(),
        partialize: (state): WorkspacePersistedState => ({
          userTemplates: state.userTemplates,
          appearanceStyles: dedupeAppearanceStyles(state.appearanceStyles),
          storedCards: state.storedCards,
          selectedPaperSize: state.selectedPaperSize,
          studioView: normalizeStudioView(state.studioView),
          cardSets: state.cardSets,
          activeCardSet: state.activeCardSet,
          generatorSelectedTemplateId: state.generatorSelectedTemplateId,
          generatorSelectedBackingTemplateId: state.generatorSelectedBackingTemplateId,
          templateEditorSelectedTemplateId: state.templateEditorSelectedTemplateId,
          pdfMarginMm: state.pdfMarginMm,
          pdfCardSpacingMm: state.pdfCardSpacingMm,
          pdfIncludeCutLines: state.pdfIncludeCutLines,
          pdfDuplexLayout: state.pdfDuplexLayout,
          exportMode: state.exportMode,
          exportDpi: state.exportDpi,
        }),
        onRehydrateStorage: () => (state, error) => {
          workspaceHydrationError = error ?? null;
          if (error) console.error('Error rehydrating the project workspace:', error);
          const scope = getProjectPersistenceScope();
          if (state) setTimeout(() => {
            if (hydratedPersistenceScope === scope && getProjectPersistenceScope() === scope) state._rehydrateCallback();
          }, 0);
        },
        skipHydration: true,
        merge: (persisted, current) => {
          if (persisted !== undefined && (!persisted || typeof persisted !== 'object' || Array.isArray(persisted)
            || !Array.isArray((persisted as Partial<ProjectState>).userTemplates)
            || !Array.isArray((persisted as Partial<ProjectState>).cardSets)
            || !Array.isArray((persisted as Partial<ProjectState>).storedCards))) {
            throw new Error('The saved workspace is not readable. Its saved and recovery data were left unchanged.');
          }
          if (persisted !== undefined) {
            const saved = persisted as Partial<ProjectState>;
            saved.cardSets?.forEach(validatePersistedSetMetadata);
            if (saved.activeCardSet !== undefined && saved.activeCardSet !== null) validatePersistedSetMetadata(saved.activeCardSet);
          }
          const merged = { ...current, ...(persisted as Partial<ProjectState>), cardRemovalRecoveries: [] };
          assertSetTemplateOwnership(merged);
          return merged;
        },
        version: 9,
        migrate: (persistedState, version) => {
          if (version > 9) throw new Error('This workspace requires a newer CardForge version. Reload before editing; your saved work was left unchanged.');
          const {
            activeTab,
            singleCardGeneratorSelectedTemplateId,
            singleCardGeneratorSelectedBackingTemplateId,
            richTextHighlightColor: legacyRichTextHighlightColor,
            ...current
          } = persistedState as WorkspacePersistedState & {
            activeTab?: unknown;
            singleCardGeneratorSelectedTemplateId?: string | null;
            singleCardGeneratorSelectedBackingTemplateId?: string | null;
            richTextHighlightColor?: unknown;
          };
          const scope = getProjectPersistenceScope();
          if (scope !== 'unscoped-disabled') {
            if (version < 5 && legacyRichTextHighlightColor !== undefined) {
              pendingLegacyEditorPreferenceMigrations.set(scope, legacyRichTextHighlightColor);
            } else {
              pendingLegacyEditorPreferenceMigrations.delete(scope);
            }
          }
          const legacy = {
            ...current,
            generatorSelectedTemplateId: current.generatorSelectedTemplateId !== undefined
              ? current.generatorSelectedTemplateId : singleCardGeneratorSelectedTemplateId ?? null,
            generatorSelectedBackingTemplateId: current.generatorSelectedBackingTemplateId !== undefined
              ? current.generatorSelectedBackingTemplateId : singleCardGeneratorSelectedBackingTemplateId ?? null,
            studioView: normalizeStudioView(version < 2 ? activeTab : current.studioView),
          } as WorkspacePersistedState;
          legacy.cardSets?.forEach(validatePersistedSetMetadata);
          if (legacy.activeCardSet !== undefined && legacy.activeCardSet !== null) validatePersistedSetMetadata(legacy.activeCardSet);
          const cardSets = reconcileCardSets({ cardSets: legacy.cardSets ?? [], activeCardSet: legacy.activeCardSet, storedCards: legacy.storedCards ?? [] });
          const { state: owned, templateIdsBySet } = version >= 7
            ? { state: { ...legacy, cardSets }, templateIdsBySet: new Map<string, Map<string, string>>() }
            : materializeLegacySetTemplates({
              ...legacy, cardSets, storedCards: legacy.storedCards ?? [], userTemplates: legacy.userTemplates ?? [],
            });
          const activeCardSet = resolveActiveCardSet({ cardSets: owned.cardSets, preferredId: legacy.activeCardSet?.id });
          const mapping = activeCardSet ? templateIdsBySet.get(activeCardSet.id) : undefined;
          const remap = (id: string | null) => id ? mapping?.get(id) ?? id : id;
          if (version < 9 && scope !== 'unscoped-disabled') pendingWorkspaceMigrations.add(scope);
          return {
            ...owned, activeCardSet,
            generatorSelectedTemplateId: remap(legacy.generatorSelectedTemplateId),
            generatorSelectedBackingTemplateId: remap(legacy.generatorSelectedBackingTemplateId),
            templateEditorSelectedTemplateId: remap(legacy.templateEditorSelectedTemplateId),
          };
        },
      },
    ),
  ),
);

export const hydrateProjectWorkspaceForScope = async (scope: ProjectPersistenceScope, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  if (hydratedPersistenceScope === scope && getProjectPersistenceScope() === scope) return;
  if (hydrationTask?.scope === scope && !hydrationTask.signal?.aborted) return hydrationTask.promise;

  const previousTask = hydrationTask?.promise.catch(() => undefined) ?? Promise.resolve();
  const promise = previousTask.then(async () => {
    signal?.throwIfAborted();
    if (hydratedPersistenceScope === scope && getProjectPersistenceScope() === scope) return;
    const isScopeChange = getProjectPersistenceScope() !== scope;
    // Once we leave a hydrated account, it cannot satisfy a later fast path until
    // its own bytes have been loaded again (including after another account fails).
    hydratedPersistenceScope = null;
    setProjectPersistenceScope(scope);

    if (isScopeChange) {
      useProjectStore.persist.setOptions({ storage: createInertWorkspaceJsonStorage() });
      useProjectStore.setState(useProjectStore.getInitialState());
      useProjectStore.persist.setOptions({ storage: createWorkspaceJsonStorage() });
    }

    // Native reads remain available, while callbacks/default-catalog startup
    // cannot autosave initial state over a workspace still being restored.
    useProjectStore.persist.setOptions({ storage: createHydratingWorkspaceJsonStorage() });
    workspaceHydrationError = null;
    pendingWorkspaceMigrations.delete(scope);
    await useProjectStore.persist.rehydrate();
    if (signal?.aborted || workspaceHydrationError || !useProjectStore.persist.hasHydrated()) {
      // Zustand reports hydration errors through its callback, not rehydrate's promise.
      // Disable autosave until retry succeeds so initial state cannot replace unreadable work.
      useProjectStore.persist.setOptions({ storage: createInertWorkspaceJsonStorage() });
      pendingLegacyEditorPreferenceMigrations.delete(scope);
      pendingWorkspaceMigrations.delete(scope);
      signal?.throwIfAborted();
      throw workspaceHydrationError ?? new Error('The browser workspace could not be restored.');
    }
    if (pendingWorkspaceMigrations.delete(scope)) {
      try {
        await persistProjectWorkspaceNow();
        signal?.throwIfAborted();
      } catch (error) {
        useProjectStore.persist.setOptions({ storage: createInertWorkspaceJsonStorage() });
        pendingLegacyEditorPreferenceMigrations.delete(scope);
        throw error;
      }
    }
    const legacyEditorPreference = pendingLegacyEditorPreferenceMigrations.get(scope);
    pendingLegacyEditorPreferenceMigrations.delete(scope);
    hydratedPersistenceScope = scope;
    useProjectStore.persist.setOptions({ storage: createWorkspaceJsonStorage() });
    if (legacyEditorPreference !== undefined) {
      // Preference persistence must never delay or invalidate Project hydration.
      void migrateLegacyEditorPreferences(legacyEditorPreference, scope);
    }
  });
  hydrationTask = { scope, promise, signal };
  try {
    await promise;
  } finally {
    if (hydrationTask?.promise === promise) hydrationTask = null;
  }
};

export type { ProjectState } from './types';
