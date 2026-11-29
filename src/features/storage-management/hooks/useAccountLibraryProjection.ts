"use client";

import { useRouter } from 'next/navigation';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';

import { createDeskReturnHref, createLibraryReturnHref, createStudioHref } from '@/features/app-shell/client/navigation';
import { loadCardForgeStudioBootstrap } from '@/features/pipeline/client';
import { getGoogleDriveProjectBinding, loadGoogleDriveProjectLibrary, type GoogleDriveProjectBinding, type GoogleDriveProjectListResult } from '@/features/project/client/provider-google-drive';
import { getLocalProjectFolderStatus, listLocalProjectWorkBindings, LOCAL_PROJECT_FOLDER_CHANGE_EVENT, type LocalProjectFolderStatus, type LocalProjectWorkBindingStatus } from '@/features/project/client/provider-local-folder';
import { prepareSelectedSet } from '@/features/project/client/workspace';
import { PROJECT_FONT_LIBRARY_CHANGE_EVENT } from '@/features/project/client/assets';
import { getTemplateReferenceSets, hydrateProjectLibraryWorkspaceForScope, useProjectLibraryWorkspace } from '@/features/project/client/libraryWorkspace';
import { getProjectPersistenceScope, type ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { readProjectPreferenceSafely, writeProjectPreference } from '@/features/project/client/persistence-preferences';
import {
  getPersonalLibraryRoleLabel,
  loadPersonalLibrary,
  type PersonalLibraryListResult,
} from '@/features/personal-library/client';
import { ApiClientError, readApiError } from '@/infrastructure/http/clientResponses';
import type { BoundaryFailureKind } from '@/shared/boundaryFailure';
import { readLocalLibraryResources, retainLocalLibraryResources, type LocalLibraryResource } from '@/features/project/client/library-resources';
import {
  beginScopedSource,
  sourcePhaseForFailure,
  settleScopedSourceFailure,
  settleScopedSourceValue,
  type ScopedSourcePhase,
  type ScopedSourceSnapshot,
} from '@/shared/scopedSource';

import {
  buildAccountLibraryItems,
  applyAccountLibraryPrivateOrganization,
  resolveAccountHomeLibraryProjection,
  type AccountLibraryPrivateOrganization,
  type AccountLibraryItem,
  type AccountLibraryKind,
  type AccountLibrarySource,
} from '../model/accountLibrary';
import { useLibrarySavedViews, type LibrarySavedView, type LibraryViewState } from './useLibrarySavedViews';

interface StudioDocumentSummary {
  id: string;
  title: string;
  creationSource: string;
  revision: number;
  updatedAt: string;
  expiresAt: string;
}

const EMPTY_STUDIO_DOCUMENT_SUMMARIES: StudioDocumentSummary[] = [];
const EMPTY_LOCAL_PROJECT_WORK_BINDINGS: LocalProjectWorkBindingStatus[] = [];

export const withConfirmedDriveWorkBinding = (library: GoogleDriveProjectListResult, binding: GoogleDriveProjectBinding): GoogleDriveProjectListResult => {
  if (!binding.accountId || !binding.workId) return library;
  return {
    ...library,
    projects: library.projects.map((project) => (
      project.fileId === binding.fileId && project.accountId === binding.accountId
        ? { ...project, localWorkId: binding.workId! }
        : project
    )),
  };
};

const loadAllStudioDocumentSummaries = async (): Promise<StudioDocumentSummary[]> => {
  let cursor: number | null = 0;
  const documents: StudioDocumentSummary[] = [];
  const seenCursors = new Set<number>();
  while (cursor !== null) {
    const response = await fetch(`/api/studio-documents?cursor=${cursor}`, { cache: 'no-store' });
    if (!response.ok) throw await readApiError(response, 'Private working drafts are unavailable.');
    const page = await response.json() as {
      documents?: StudioDocumentSummary[];
      documentsNextCursor?: number | null;
    };
    documents.push(...(Array.isArray(page.documents) ? page.documents : []));
    const next = typeof page.documentsNextCursor === 'number' && page.documentsNextCursor >= 0
      ? page.documentsNextCursor
      : null;
    if (next === null || seenCursors.has(next)) cursor = null;
    else {
      seenCursors.add(next);
      cursor = next;
    }
  }
  return documents;
};

export type AccountLibrarySourceId =
  | 'workspace'
  | 'published-library'
  | 'device-assets'
  | 'local-folder'
  | 'google-drive'
  | 'personal-library'
  | 'assistant-drafts';

export interface AccountLibrarySourceFailure {
  id: AccountLibrarySourceId;
  kind: BoundaryFailureKind;
  code: string;
  message: string;
  retryable: boolean;
  nextAction?: string;
  correlationId: string | null;
}

export interface AccountLibrarySourceStatus {
  id: AccountLibrarySourceId;
  label: string;
  phase: ScopedSourcePhase;
  failure: AccountLibrarySourceFailure | null;
}

export const retainLastKnownLibrarySource = <Value,>(
  current: Value | null,
  refreshed: Value | null | undefined,
): Value | null => refreshed === undefined ? current : refreshed;

type ScopedLibrarySource<Value> = ScopedSourceSnapshot<ProjectPersistenceScope, Value, AccountLibrarySourceFailure>;

interface ScopedLibrarySourceValue<Value> {
  scope: ProjectPersistenceScope;
  value: Value | null;
}

export const retainScopedLastKnownLibrarySource = <Value,>(
  current: ScopedLibrarySourceValue<Value> | null,
  scope: ProjectPersistenceScope,
  refreshed: Value | null | undefined,
): ScopedLibrarySourceValue<Value> => ({
  scope,
  value: retainLastKnownLibrarySource(current?.scope === scope ? current.value : null, refreshed),
});

const ACCOUNT_LIBRARY_ORGANIZATION_KEY = 'account-library-organization:v1';

const normalizePrivateOrganization = (value: unknown): Record<string, AccountLibraryPrivateOrganization> => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).flatMap(([id, entry]) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const record = entry as Record<string, unknown>;
    const tags = Array.isArray(record.tags)
      ? record.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 40)
      : [];
    const type = typeof record.type === 'string' ? record.type : undefined;
    return [[id, { ...(type ? { type } : {}), tags }] as const];
  }));
};

interface UseAccountLibraryProjectionOptions {
  persistenceScope: ProjectPersistenceScope;
  isSignedIn: boolean;
  manageLibraryView?: boolean;
}

const sourceFailure = (
  id: AccountLibrarySourceId,
  error: unknown,
  fallback: string,
): AccountLibrarySourceFailure => {
  if (error instanceof ApiClientError) {
    return {
      id,
      kind: error.kind,
      code: error.code,
      message: error.message,
      retryable: error.retryable,
      ...(error.nextAction ? { nextAction: error.nextAction } : {}),
      correlationId: error.correlationId,
    };
  }
  return {
    id,
    kind: 'unavailable',
    code: `${id.replaceAll('-', '_')}_unavailable`,
    message: error instanceof Error ? error.message : fallback,
    retryable: true,
    nextAction: 'Retry this source.',
    correlationId: null,
  };
};

const compareRecent = (left: AccountLibraryItem, right: AccountLibraryItem) => {
  const leftTime = Date.parse(left.updatedAt ?? '');
  const rightTime = Date.parse(right.updatedAt ?? '');
  if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) return rightTime - leftTime;
  if (Number.isFinite(leftTime)) return -1;
  if (Number.isFinite(rightTime)) return 1;
  return left.name.localeCompare(right.name);
};

const sourceStatus = <Value,>(
  id: AccountLibrarySourceId,
  label: string,
  source: ScopedLibrarySource<Value> | null,
  persistenceScope: ProjectPersistenceScope,
): AccountLibrarySourceStatus => ({
  id,
  label,
  phase: source?.scope === persistenceScope ? source.phase : 'loading',
  failure: source?.scope === persistenceScope ? source.failure : null,
});

export function useAccountLibraryProjection({
  persistenceScope,
  isSignedIn,
  manageLibraryView = false,
}: UseAccountLibraryProjectionOptions) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [hydrationFailure, setHydrationFailure] = useState<AccountLibrarySourceFailure | null>(null);
  const [localResourceSource, setLocalResourceSource] = useState<ScopedLibrarySource<LocalLibraryResource[]> | null>(null);
  const [driveLibrarySource, setDriveLibrarySource] = useState<ScopedLibrarySource<GoogleDriveProjectListResult> | null>(null);
  const [driveBindingSource, setDriveBindingSource] = useState<ScopedLibrarySource<string> | null>(null);
  const [localFolderSource, setLocalFolderSource] = useState<ScopedLibrarySource<LocalProjectFolderStatus> | null>(null);
  const [localWorkFolderSource, setLocalWorkFolderSource] = useState<ScopedLibrarySource<LocalProjectWorkBindingStatus[]> | null>(null);
  const [personalLibrarySource, setPersonalLibrarySource] = useState<ScopedLibrarySource<PersonalLibraryListResult> | null>(null);
  const [workingDraftSource, setWorkingDraftSource] = useState<ScopedLibrarySource<StudioDocumentSummary[]> | null>(null);
  const [privateOrganization, setPrivateOrganization] = useState<Record<string, AccountLibraryPrivateOrganization>>({});
  const [privateOrganizationReady, setPrivateOrganizationReady] = useState(false);
  const [privateOrganizationUnavailable, setPrivateOrganizationUnavailable] = useState(false);
  const [sourceFailures, setSourceFailures] = useState<AccountLibrarySourceFailure[]>([]);
  const [loadingSourceIds, setLoadingSourceIds] = useState<Set<string>>(new Set());
  // A deep-linked Design or Generate tool must wait for its one required
  // catalog source. This deliberately stays separate from the general source
  // activity indicator: a slow Drive, folder, or draft request must never
  // hold the tool hostage once Templates are ready.
  const [templateCatalogReady, setTemplateCatalogReady] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [kindFilters, setKindFilters] = useState<AccountLibraryKind[]>([]);
  const [sourceFilters, setSourceFilters] = useState<AccountLibrarySource[]>([]);
  const [typeFilters, setTypeFilters] = useState<string[]>([]);
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [tagMatch, setTagMatch] = useState<'any' | 'all'>('any');
  const [sort, setSort] = useState<'recent' | 'name' | 'kind' | 'updates'>('recent');
  const [updatesOnly, setUpdatesOnly] = useState(false);
  const savedViews = useLibrarySavedViews(persistenceScope, manageLibraryView);
  const { active: savedActive, ready: savedViewsReady, saveActive } = savedViews;
  const viewInteracted = useRef(false);
  const viewScope = useRef({ scope: persistenceScope, epoch: 0 });
  if (viewScope.current.scope !== persistenceScope) {
    viewScope.current = { scope: persistenceScope, epoch: viewScope.current.epoch + 1 };
    viewInteracted.current = false;
  }
  const viewEpoch = viewScope.current.epoch;
  const [restoredViewEpoch, setRestoredViewEpoch] = useState<number | null>(null);
  const activeView: LibraryViewState = { query, kinds: kindFilters, sources: sourceFilters, types: typeFilters, tags: tagFilters, tagMatch, sort, updatesOnly };
  const activeViewRef = useRef(activeView); activeViewRef.current = activeView;
  const activeViewSignature = JSON.stringify(activeView);
  useEffect(() => {
    setQuery(''); setKindFilters([]); setSourceFilters([]); setTypeFilters([]); setTagFilters([]);
    setTagMatch('any'); setSort('recent'); setUpdatesOnly(false);
  }, [persistenceScope]);
  useEffect(() => {
    if (!savedViewsReady || restoredViewEpoch === viewEpoch) return;
    if (savedActive && !viewInteracted.current) {
      const view = savedActive;
      setQuery(view.query); setKindFilters(view.kinds); setSourceFilters(view.sources); setTypeFilters(view.types);
      setTagFilters(view.tags); setTagMatch(view.tagMatch); setSort(view.sort); setUpdatesOnly(view.updatesOnly);
    }
    setRestoredViewEpoch(viewEpoch);
  }, [restoredViewEpoch, savedActive, savedViewsReady, viewEpoch]);
  useEffect(() => {
    if (savedViewsReady && restoredViewEpoch === viewEpoch) saveActive(activeViewRef.current);
  }, [activeViewSignature, restoredViewEpoch, savedViewsReady, saveActive, viewEpoch]);
  const saveView = (name: string, includeSearch: boolean, scope: LibrarySavedView['scope'], sharedType: string) => savedViews.save({
    name: name.trim(), scope, sharedType, ...(includeSearch ? { query } : {}), kinds: kindFilters, sources: sourceFilters,
    types: typeFilters, tags: tagFilters, tagMatch, sort, updatesOnly,
  });
  const applySavedView = (view: LibrarySavedView) => {
    viewInteracted.current = true;
    if (view.query !== undefined) setQuery(view.query);
    if (view.scope === 'personal') {
      setKindFilters(view.kinds); setSourceFilters(view.sources); setTypeFilters(view.types);
      setTagFilters(view.tags); setTagMatch(view.tagMatch); setUpdatesOnly(view.updatesOnly);
    }
    setSort(view.sort);
  };
  const resetView = () => {
    viewInteracted.current = true;
    setQuery(''); setKindFilters([]); setSourceFilters([]); setTypeFilters([]); setTagFilters([]);
    setTagMatch('any'); setSort('recent'); setUpdatesOnly(false);
  };
  const deferredQuery = useDeferredValue(query);
  const refreshGeneration = useRef(0);
  const folderRefreshGeneration = useRef(0);
  const driveLibrary = driveLibrarySource?.scope === persistenceScope ? driveLibrarySource.value : null;
  const driveBindingFileId = driveBindingSource?.scope === persistenceScope ? driveBindingSource.value : null;
  const localFolder = localFolderSource?.scope === persistenceScope ? localFolderSource.value : null;
  const localWorkFolders = localWorkFolderSource?.scope === persistenceScope
    ? localWorkFolderSource.value ?? EMPTY_LOCAL_PROJECT_WORK_BINDINGS
    : EMPTY_LOCAL_PROJECT_WORK_BINDINGS;
  const personalLibrary = personalLibrarySource?.scope === persistenceScope ? personalLibrarySource.value : null;
  const workingDrafts = workingDraftSource?.scope === persistenceScope
    ? workingDraftSource.value ?? EMPTY_STUDIO_DOCUMENT_SUMMARIES
    : EMPTY_STUDIO_DOCUMENT_SUMMARIES;
  const localResources = useMemo(() => localResourceSource?.scope === persistenceScope ? localResourceSource.value ?? [] : [], [localResourceSource, persistenceScope]);
  const loadingSources = loadingSourceIds.size > 0;
  const recordDriveWorkBinding = useCallback((binding: GoogleDriveProjectBinding) => {
    if (!binding.accountId || !binding.workId) return;
    setDriveLibrarySource((previous) => {
      if (!previous || previous.scope !== persistenceScope || !previous.value) return previous;
      return {
        ...previous,
        value: withConfirmedDriveWorkBinding(previous.value, binding),
      };
    });
  }, [persistenceScope]);
  // Compatibility values keep existing deep-link return contexts readable;
  // the collection itself uses the full multi-select arrays below.
  const kind = kindFilters[0] ?? 'all';
  const source = sourceFilters[0] ?? 'all';

  const projectWorkspace = useProjectLibraryWorkspace();
  const { cardSets, activeSetId, storedCards, userTemplates } = projectWorkspace;
  const { setDefaultTemplatesFromFiles, updateSetMetadata, activateSet, openTemplateDesign } = projectWorkspace.actions;
  useEffect(() => {
    let cancelled = false;
    // Prevent an older account's in-flight source from publishing a value or
    // failure after the persistence namespace changes.
    refreshGeneration.current += 1;
    folderRefreshGeneration.current += 1;
    setHydrated(false);
    setLoadingSourceIds(new Set());
    setHydrationFailure(null);
    setLocalResourceSource(null);
    setDriveLibrarySource(null);
    setDriveBindingSource(null);
    setLocalFolderSource(null);
    setLocalWorkFolderSource(null);
    setPersonalLibrarySource(null);
    setWorkingDraftSource(null);
    setSourceFailures([]);
    setTemplateCatalogReady(false);
    void hydrateProjectLibraryWorkspaceForScope(persistenceScope)
      .then(() => { if (!cancelled) setHydrated(true); })
      .catch((error) => {
        if (cancelled) return;
        setHydrationFailure(sourceFailure('workspace', error, 'Browser storage workspace is unavailable.'));
        setHydrated(true);
      });
    return () => { cancelled = true; };
  }, [persistenceScope]);

  const organizationPreferenceKey = `${ACCOUNT_LIBRARY_ORGANIZATION_KEY}:${persistenceScope}`;
  useEffect(() => {
    let cancelled = false;
    setPrivateOrganization({});
    setPrivateOrganizationReady(false);
    setPrivateOrganizationUnavailable(false);
    void readProjectPreferenceSafely<unknown>(organizationPreferenceKey).then((result) => {
      if (cancelled) return;
      if (result.kind === 'unavailable') {
        setPrivateOrganizationUnavailable(true);
      } else {
        setPrivateOrganization(result.kind === 'available' ? normalizePrivateOrganization(result.value) : {});
        setPrivateOrganizationReady(true);
      }
    });
    return () => { cancelled = true; };
  }, [organizationPreferenceKey]);

  // Source-scoped invalidation: recheck only folder permission and bindings,
  // not unrelated Drive, Pipeline, account or catalog providers.
  const refreshLocalFolderSources = useCallback(async () => {
    const generation = ++folderRefreshGeneration.current;
    setLoadingSourceIds((current) => new Set([...current, 'local-folder-status', 'local-folder-work']));
    setLocalFolderSource((previous) => beginScopedSource(previous, persistenceScope));
    setLocalWorkFolderSource((previous) => beginScopedSource(previous, persistenceScope));
    const [status, works] = await Promise.allSettled([
      getLocalProjectFolderStatus(),
      listLocalProjectWorkBindings(),
    ]);
    if (generation !== folderRefreshGeneration.current) return;
    const statusFailure = status.status === 'rejected'
      ? sourceFailure('local-folder', status.reason, 'Local-folder status is unavailable.') : null;
    const worksFailure = works.status === 'rejected'
      ? sourceFailure('local-folder', works.reason, 'Saved local-folder locations are unavailable.') : null;
    if (status.status === 'fulfilled') {
      setLocalFolderSource(settleScopedSourceValue(persistenceScope, status.value));
    } else {
      setLocalFolderSource((previous) => settleScopedSourceFailure(previous, persistenceScope, statusFailure!));
    }
    if (works.status === 'fulfilled') {
      setLocalWorkFolderSource(settleScopedSourceValue(persistenceScope, works.value, { empty: works.value.length === 0 }));
    } else {
      setLocalWorkFolderSource((previous) => settleScopedSourceFailure(previous, persistenceScope, worksFailure!));
    }
    const failure = worksFailure ?? statusFailure;
    setSourceFailures((current) => [
      ...current.filter((item) => item.id !== 'local-folder'),
      ...(failure ? [failure] : []),
    ]);
    setLoadingSourceIds((current) => {
      const next = new Set(current);
      next.delete('local-folder-status');
      next.delete('local-folder-work');
      return next;
    });
  }, [persistenceScope]);

  const refreshLibrarySources = useCallback(async () => {
    const generation = refreshGeneration.current + 1;
    refreshGeneration.current = generation;
    setTemplateCatalogReady(false);
    const markLoading = (id: string, loading: boolean) => {
      setLoadingSourceIds((current) => {
        const next = new Set(current);
        if (loading) next.add(id); else next.delete(id);
        return next;
      });
    };
    const setFailure = (failure: AccountLibrarySourceFailure | null, id: AccountLibrarySourceId) => {
      setSourceFailures((current) => {
        const withoutSource = current.filter((entry) => entry.id !== id);
        return failure ? [...withoutSource, failure] : withoutSource;
      });
    };
    const begin = (id: string, source: AccountLibrarySourceId) => {
      markLoading(id, true);
      setFailure(null, source);
    };
    const finish = (id: string) => markLoading(id, false);
    const current = () => generation === refreshGeneration.current;

    begin('device-assets', 'device-assets');
    setLocalResourceSource((previous) => beginScopedSource(previous, persistenceScope));
    begin('published-library', 'published-library');
    if (isSignedIn) {
      begin('google-drive-library', 'google-drive');
      setDriveLibrarySource((previous) => beginScopedSource(previous, persistenceScope));
      begin('google-drive-binding', 'google-drive');
      setDriveBindingSource((previous) => beginScopedSource(previous, persistenceScope));
      begin('personal-library', 'personal-library');
      setPersonalLibrarySource((previous) => beginScopedSource(previous, persistenceScope));
      begin('assistant-drafts', 'assistant-drafts');
      setWorkingDraftSource((previous) => beginScopedSource(previous, persistenceScope));
    } else {
      setDriveLibrarySource(settleScopedSourceValue<ProjectPersistenceScope, GoogleDriveProjectListResult, AccountLibrarySourceFailure>(persistenceScope, null, { empty: true }));
      setDriveBindingSource(settleScopedSourceValue<ProjectPersistenceScope, string, AccountLibrarySourceFailure>(persistenceScope, null, { empty: true }));
      setPersonalLibrarySource(settleScopedSourceValue<ProjectPersistenceScope, PersonalLibraryListResult, AccountLibrarySourceFailure>(persistenceScope, null, { empty: true }));
      setWorkingDraftSource(settleScopedSourceValue<ProjectPersistenceScope, StudioDocumentSummary[], AccountLibrarySourceFailure>(persistenceScope, [], { empty: true }));
    }

    const deviceAssets = readLocalLibraryResources()
      .then((result) => {
        if (!current()) return;
        const failures = result.failures.map(({ collection, error }) => sourceFailure('device-assets', error, `Local ${collection} resources are unavailable.`));
        if (failures[0]) setFailure(failures[0], 'device-assets');
        setLocalResourceSource((previous) => settleScopedSourceValue(
          persistenceScope,
          retainLocalLibraryResources(previous?.scope === persistenceScope ? previous.value ?? [] : [], result.resources, result.failures.map((failure) => failure.collection)),
          { empty: result.resources.length === 0, incomplete: result.failures.length > 0 },
        ));
      })
      .catch((error) => {
        if (!current()) return;
        const failure = sourceFailure('device-assets', error, 'Browser storage library is unavailable.');
        setFailure(failure, 'device-assets');
        setLocalResourceSource((previous) => settleScopedSourceFailure(previous, persistenceScope, failure));
      })
      .finally(() => { if (current()) finish('device-assets'); });

    const folderSources = refreshLocalFolderSources();

    const bootstrap = loadCardForgeStudioBootstrap()
      .then((value) => {
        if (!current()) return;
        setDefaultTemplatesFromFiles(value.templates.defaults, value.studioDefaults.defaultTemplateId);
      })
      .catch((error) => {
        if (!current()) return;
        setFailure(sourceFailure('published-library', error, 'CardForge previews are unavailable.'), 'published-library');
      })
      .finally(() => {
        if (!current()) return;
        // Whether it succeeded or failed, the dependent tool can now make an
        // honest decision: use the loaded templates or show the source error.
        setTemplateCatalogReady(true);
        finish('published-library');
      });

    const signedInTasks = !isSignedIn ? [] : [
      loadGoogleDriveProjectLibrary()
        .then((value) => {
          if (!current()) return;
          setDriveLibrarySource(settleScopedSourceValue(persistenceScope, value, { empty: value.projects.length === 0 }));
        })
        .catch((error) => {
          if (!current()) return;
          const failure = sourceFailure('google-drive', error, 'Google Drive projects are unavailable.');
          setFailure(failure, 'google-drive');
          setDriveLibrarySource((previous) => settleScopedSourceFailure(previous, persistenceScope, failure));
        })
        .finally(() => { if (current()) finish('google-drive-library'); }),
      getGoogleDriveProjectBinding()
        .then((value) => {
          if (!current()) return;
          setDriveBindingSource(settleScopedSourceValue(persistenceScope, value?.fileId ?? null, { empty: !value?.fileId }));
        })
        .catch((error) => {
          if (!current()) return;
          const failure = sourceFailure('google-drive', error, 'Google Drive project attachment is unavailable.');
          setFailure(failure, 'google-drive');
          setDriveBindingSource((previous) => settleScopedSourceFailure(previous, persistenceScope, failure));
        })
        .finally(() => { if (current()) finish('google-drive-binding'); }),
      loadPersonalLibrary()
        .then((value) => {
          if (!current()) return;
          setPersonalLibrarySource(settleScopedSourceValue(persistenceScope, value, { empty: value.items.length === 0 }));
        })
        .catch((error) => {
          if (!current()) return;
          const failure = sourceFailure('personal-library', error, 'Connected assets are unavailable.');
          setFailure(failure, 'personal-library');
          setPersonalLibrarySource((previous) => settleScopedSourceFailure(previous, persistenceScope, failure));
        })
        .finally(() => { if (current()) finish('personal-library'); }),
      loadAllStudioDocumentSummaries()
        .then((value) => {
          if (!current()) return;
          setWorkingDraftSource(settleScopedSourceValue(persistenceScope, value, { empty: value.length === 0 }));
        })
        .catch((error) => {
          if (!current()) return;
          const failure = sourceFailure('assistant-drafts', error, 'Private working drafts are unavailable.');
          setFailure(failure, 'assistant-drafts');
          setWorkingDraftSource((previous) => settleScopedSourceFailure(previous, persistenceScope, failure));
        })
        .finally(() => { if (current()) finish('assistant-drafts'); }),
    ];

    // This await only lets callers observe that a refresh round has settled.
    // Each source above applies independently as soon as it resolves.
    await Promise.allSettled([deviceAssets, folderSources, bootstrap, ...signedInTasks]);
  }, [isSignedIn, persistenceScope, refreshLocalFolderSources, setDefaultTemplatesFromFiles]);

  useEffect(() => {
    if (!hydrated) return;
    void refreshLibrarySources();
  }, [hydrated, refreshLibrarySources]);

  useEffect(() => {
    if (!hydrated) return;
    const refreshFolders = () => { void refreshLocalFolderSources(); };
    window.addEventListener(LOCAL_PROJECT_FOLDER_CHANGE_EVENT, refreshFolders);
    return () => window.removeEventListener(LOCAL_PROJECT_FOLDER_CHANGE_EVENT, refreshFolders);
  }, [hydrated, refreshLocalFolderSources]);

  useEffect(() => {
    if (!hydrated) return;
    const refresh = () => { void refreshLibrarySources(); };
    window.addEventListener(PROJECT_FONT_LIBRARY_CHANGE_EVENT, refresh);
    return () => window.removeEventListener(PROJECT_FONT_LIBRARY_CHANGE_EVENT, refresh);
  }, [hydrated, refreshLibrarySources]);

  const cardCounts = useMemo(() => {
    const counts = new Map<string, number>();
    storedCards.forEach((card) => {
      if (card.setId) counts.set(card.setId, (counts.get(card.setId) ?? 0) + 1);
    });
    return counts;
  }, [storedCards]);

  const templateReferences = useMemo(() => getTemplateReferenceSets({ cardSets, storedCards, userTemplates }), [cardSets, storedCards, userTemplates]);
  const setNames = useMemo(() => new Map(cardSets.map((set) => [set.id, set.name])), [cardSets]);

  const items = useMemo(() => applyAccountLibraryPrivateOrganization(buildAccountLibraryItems({
    localSets: cardSets.map((set) => ({
      id: set.id,
      name: set.name,
      cardCount: cardCounts.get(set.id) ?? 0,
      sizeBytes: null,
      metadata: set.metadata,
      })),
    localTemplates: userTemplates.flatMap((template) => {
      if (!template.id) return [];
      const owners = templateReferences.get(template.id);
      const ids = template.templateSource === 'default' ? [] : [...(owners ?? [])];
      const setName = ids.length === 1 ? setNames.get(ids[0]!) : undefined;
      const ownership = ids.length > 1 ? { kind: 'shared' as const }
        : ids.length === 1 ? setName ? { kind: 'set' as const, setName } : { kind: 'unavailable' as const }
          : undefined;
      return [{ id: template.id, name: template.name, ownership }];
    }),
    localResources,
    driveProjects: driveLibrary?.projects ?? [],
    driveBindingFileId,
    localWorkFolders: localWorkFolders.map((binding) => ({
      workId: binding.workId,
      folderName: binding.folderName,
      workName: binding.workName,
      sourceRevision: binding.sourceRevision,
      lastSavedAt: binding.lastSavedAt,
      permission: binding.permission,
      copy: binding,
    })),
    personalAssets: (personalLibrary?.items ?? []).map((item) => ({
      id: item.id,
      displayName: item.displayName,
      roleLabel: getPersonalLibraryRoleLabel(item.role),
      byteSize: item.byteSize,
      providerRevision: item.providerRevision,
      providerModifiedAt: item.providerModifiedAt,
      providerWebViewLink: item.providerWebViewLink,
    })),
    workingDrafts,
  }), privateOrganization), [cardCounts, cardSets, driveBindingFileId, driveLibrary?.projects, localResources, localWorkFolders, personalLibrary?.items, privateOrganization, setNames, templateReferences, userTemplates, workingDrafts]);

  const visibleItems = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLocaleLowerCase();
    const filtered = items.filter((item) => {
      if (kindFilters.length && !kindFilters.includes(item.kind)) return false;
      if (sourceFilters.length && !item.locations.some((location) => sourceFilters.includes(location.source))) return false;
      if (typeFilters.length && (!item.organization.type || !typeFilters.includes(item.organization.type))) return false;
      if (tagFilters.length) {
        const itemTags = new Set(item.organization.tags);
        if (tagMatch === 'all' && !tagFilters.every((tag) => itemTags.has(tag))) return false;
        if (tagMatch === 'any' && !tagFilters.some((tag) => itemTags.has(tag))) return false;
      }
      if (!normalizedQuery) return true;
      return [item.name, ...item.details, ...item.locations.map((location) => location.label), item.organization.type ?? '', ...item.organization.tags]
        .join(' ')
        .toLocaleLowerCase()
        .includes(normalizedQuery);
    });
    return filtered.toSorted((left, right) => {
      if (sort === 'name') return left.name.localeCompare(right.name);
      if (sort === 'kind') return left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name);
      return compareRecent(left, right);
    });
  }, [deferredQuery, items, kindFilters, sort, sourceFilters, tagFilters, tagMatch, typeFilters]);

  const sourceCounts = useMemo(() => {
    const counts = new Map<AccountLibrarySource, number>();
    items.forEach((item) => item.locations.forEach((location) => counts.set(location.source, (counts.get(location.source) ?? 0) + 1)));
    return counts;
  }, [items]);
  const sourceStatuses = useMemo<AccountLibrarySourceStatus[]>(() => [
    {
      id: 'workspace',
      label: 'Browser storage',
      phase: !hydrated ? 'loading' : hydrationFailure ? sourcePhaseForFailure(hydrationFailure.kind) : 'ready',
      failure: hydrationFailure,
    },
    sourceStatus('device-assets', 'Device assets', localResourceSource, persistenceScope),
    sourceStatus('local-folder', 'Remembered folders', localWorkFolderSource, persistenceScope),
    ...(isSignedIn ? [
      sourceStatus('google-drive', 'Google Drive projects', driveLibrarySource, persistenceScope),
      sourceStatus('personal-library', 'Connected assets', personalLibrarySource, persistenceScope),
      sourceStatus('assistant-drafts', 'Private Studio drafts', workingDraftSource, persistenceScope),
    ] : []),
  ], [driveLibrarySource, hydrationFailure, hydrated, isSignedIn, localResourceSource, localWorkFolderSource, persistenceScope, personalLibrarySource, workingDraftSource]);
  const typeFacets = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((item) => {
      if (item.organization.type) counts.set(item.organization.type, (counts.get(item.organization.type) ?? 0) + 1);
    });
    return [...counts.entries()].map(([id, count]) => ({ id, label: id, count })).toSorted((left, right) => left.label.localeCompare(right.label));
  }, [items]);
  const tagFacets = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((item) => item.organization.tags.forEach((tag) => counts.set(tag, (counts.get(tag) ?? 0) + 1)));
    return [...counts.entries()].map(([id, count]) => ({ id, label: id, count })).toSorted((left, right) => left.label.localeCompare(right.label));
  }, [items]);

  const home = useMemo(() => resolveAccountHomeLibraryProjection(items, activeSetId), [activeSetId, items]);

  const updatePersonalOrganization = useCallback((item: AccountLibraryItem, patch: { type?: string; tags?: string[] }): boolean => {
    if (item.references.localSetId) return updateSetMetadata(item.references.localSetId, patch);
    if (!privateOrganizationReady) return false;
    setPrivateOrganization((current) => {
      const existing = current[item.id] ?? { tags: [] };
      const next: AccountLibraryPrivateOrganization = {
        ...(patch.type !== undefined ? { type: patch.type } : existing.type ? { type: existing.type } : {}),
        tags: patch.tags ?? existing.tags,
      };
      const updated = { ...current, [item.id]: next };
      void writeProjectPreference(organizationPreferenceKey, updated);
      return updated;
    });
    return true;
  }, [organizationPreferenceKey, privateOrganizationReady, updateSetMetadata]);

  const prepareSet = useCallback(async (item: AccountLibraryItem, isCurrent: () => boolean): Promise<string> => {
    const scope = getProjectPersistenceScope();
    const assertCurrent = () => {
      if (getProjectPersistenceScope() !== scope) throw new Error('The active account changed while opening this Set. Reopen it in the intended account.');
      if (!isCurrent()) throw new Error('Your selection changed while the Set was opening. Its source was left unchanged.');
    };
    const prepared = await prepareSelectedSet(item, { assertCurrent });
    assertCurrent();
    if (prepared.driveBinding) recordDriveWorkBinding(prepared.driveBinding);
    activateSet(prepared.setId);
    // Existing local work is already represented by the workspace store.
    // A cold provider/folder import can add sources that still need a refresh.
    if (!item.references.localSetId) void refreshLibrarySources();
    return prepared.setId;
  }, [activateSet, recordDriveWorkBinding, refreshLibrarySources]);

  const prepareSetInLibrary = useCallback(async (item: AccountLibraryItem, isCurrent: () => boolean): Promise<string> => {
    setBusyItemId(item.id);
    try {
      return await prepareSet(item, isCurrent);
    } finally {
      setBusyItemId(null);
    }
  }, [prepareSet]);

  const openItem = useCallback(async (item: AccountLibraryItem, returnTo: string = createLibraryReturnHref(), isCurrent: () => boolean = () => true) : Promise<string> => {
    const navigate = (href: string) => { router.push(href); return href; };
    setBusyItemId(item.id);
    try {
      if (item.references.workingDraftId) {
        return navigate(createStudioHref({ documentId: item.references.workingDraftId, revision: item.revision, returnTo }));
      }
      if (item.kind === 'set' && (item.references.localSetId || item.references.localFolderWorkId || item.references.driveFileId)) {
        const setId = await prepareSet(item, isCurrent);
        return navigate(createDeskReturnHref(`set:${setId}`));
      }
      if (item.references.localTemplateId) {
        openTemplateDesign(item.references.localTemplateId);
        const params = new URLSearchParams({ section: 'library', scope: 'personal', tool: 'design', artifact: item.references.localTemplateId });
        return navigate(`/account?${params.toString()}`);
      }
      if (item.references.campaignId) {
        return navigate(`/account?section=library&scope=campaigns&campaign=${encodeURIComponent(item.references.campaignId)}`);
      }
      if (item.references.pipelineLineageId) {
        return navigate(`/account?section=library&scope=published&lineage=${encodeURIComponent(item.references.pipelineLineageId)}`);
      }
      throw new Error('This Library item has no available open action.');
    } finally {
      setBusyItemId(null);
    }
  }, [openTemplateDesign, prepareSet, router]);

  return {
    items,
    prepareSetInLibrary,
    localResources,
    visibleItems,
    featuredItem: home.featuredItem,
    recentItems: home.moreItems,
    sourceCounts,
    sourceStatuses,
    privateOrganization,
    privateOrganizationReady,
    privateOrganizationUnavailable,
    updatePersonalOrganization,
    failures: [hydrationFailure, ...sourceFailures].filter((failure): failure is AccountLibrarySourceFailure => Boolean(failure)),
    isLoading: !hydrated || loadingSources,
    loadingSources,
    templateCatalogReady,
    busyItemId,
    query,
    savedViews: savedViews.views,
    saveView,
    applySavedView,
    resetView,
    kind,
    source,
    kindFilters,
    sourceFilters,
    typeFilters,
    tagFilters,
    tagMatch,
    sort,
    setQuery: (next: string) => { viewInteracted.current = true; setQuery(next); },
    setKind: (next: AccountLibraryKind | 'all') => { viewInteracted.current = true; setKindFilters(next === 'all' ? [] : [next]); },
    setSource: (next: AccountLibrarySource | 'all') => { viewInteracted.current = true; setSourceFilters(next === 'all' ? [] : [next]); },
    setKindFilters: (next: AccountLibraryKind[]) => { viewInteracted.current = true; setKindFilters(next); },
    setSourceFilters: (next: AccountLibrarySource[]) => { viewInteracted.current = true; setSourceFilters(next); },
    setTypeFilters: (next: string[]) => { viewInteracted.current = true; setTypeFilters(next); },
    setTagFilters: (next: string[]) => { viewInteracted.current = true; setTagFilters(next); },
    setTagMatch: (next: 'any' | 'all') => { viewInteracted.current = true; setTagMatch(next); },
    setSort: (next: 'recent' | 'name' | 'kind' | 'updates') => { viewInteracted.current = true; setSort(next); },
    updatesOnly,
    setUpdatesOnly: (next: boolean) => { viewInteracted.current = true; setUpdatesOnly(next); },
    openItem,
    recordDriveWorkBinding,
    refresh: () => { void refreshLibrarySources(); },
    driveConnection: driveLibrary?.connection ?? null,
    localFolderSupported: localFolder?.supported ?? false,
    selectedLocalFolder: localFolder,
    typeFacets,
    tagFacets,
    router,
  };
}
