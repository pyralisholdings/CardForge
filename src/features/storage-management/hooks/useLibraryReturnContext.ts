"use client";

import { useEffect, useRef, type Dispatch, type RefObject, type SetStateAction } from 'react';

import { openEnvironmentDetail, type SelectionSession } from '@/features/app-shell/client/environment';
import { createLibraryReturnHref, libraryReturnMatchesScope, readSurfaceReturnContext, storeSurfaceReturnContext } from '@/features/app-shell/client/navigation';
import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';

import type { LibraryViewItem } from '../components/LibraryObjectPresentation';
import { resolveLibraryScopeForViewer, type LibraryDensity, type LibraryScope } from '../model/libraryScopes';
import { useAccountLibraryProjection } from './useAccountLibraryProjection';

export function useLibraryReturnContext({
  activeLoading,
  activeScope,
  campaignAccess,
  density,
  initialReturnContextKey,
  itemMap,
  personalItemById,
  owner,
  persistenceScope,
  openedSetId,
  openedSetListOffset,
  cardQuery,
  onRestoreOpenedSet,
  setCardQuery,
  pipelineAccess,
  projection,
  selection,
  setDensity,
  setScope,
  setSelection,
  setSharedType,
  sharedType,
  collectionRef,
  setWorkspaceRef,
}: {
  activeLoading: boolean;
  activeScope: LibraryScope;
  campaignAccess: boolean;
  density: LibraryDensity;
  initialReturnContextKey: string | null;
  itemMap: Map<string, LibraryViewItem>;
  personalItemById: Map<string, LibraryViewItem>;
  owner: boolean;
  persistenceScope: ProjectPersistenceScope;
  openedSetId: string | null;
  openedSetListOffset: number | null;
  cardQuery: string;
  onRestoreOpenedSet: (id: string, listOffset: number) => void;
  setCardQuery: Dispatch<SetStateAction<string>>;
  pipelineAccess: boolean;
  projection: ReturnType<typeof useAccountLibraryProjection>;
  selection: SelectionSession;
  setDensity: Dispatch<SetStateAction<LibraryDensity>>;
  setScope: Dispatch<SetStateAction<LibraryScope>>;
  setSelection: Dispatch<SetStateAction<SelectionSession>>;
  setSharedType: Dispatch<SetStateAction<string>>;
  sharedType: string;
  collectionRef: RefObject<HTMLElement | null>;
  setWorkspaceRef: RefObject<HTMLElement | null>;
}) {
  const restoredRef = useRef(false);
  const createCompatibilityReturnTo = () => {
    const returnContext = storeSurfaceReturnContext({
      kind: 'library', scope: activeScope, objectId: openedSetId ? `set:${openedSetId}` : selection.objectId, query: projection.query,
      ...(openedSetId ? { openedSetId, openedSetScope: persistenceScope, cardQuery, openedSetScrollTop: setWorkspaceRef.current?.scrollTop ?? 0 } : {}),
      source: projection.source, itemKind: projection.kind, sort: projection.sort, updatesOnly: projection.updatesOnly, density, sharedType,
      librarySources: projection.sourceFilters, libraryKinds: projection.kindFilters,
      libraryTypes: projection.typeFilters, libraryTags: projection.tagFilters, libraryTagMatch: projection.tagMatch,
      scrollTop: openedSetId ? openedSetListOffset ?? 0 : collectionRef.current?.scrollTop ?? 0,
    });
    return createLibraryReturnHref(activeScope, returnContext);
  };

  useEffect(() => {
    if (!initialReturnContextKey || restoredRef.current || activeLoading) return;
    const context = readSurfaceReturnContext(initialReturnContextKey);
    if (!context || context.kind !== 'library') {
      restoredRef.current = true;
      return;
    }
    restoredRef.current = true;
    if (!libraryReturnMatchesScope(context, persistenceScope)) return;
    setScope(resolveLibraryScopeForViewer(context.scope, { contributor: pipelineAccess, campaigns: campaignAccess, owner }));
    setDensity(context.density);
    setSharedType(context.sharedType);
    projection.setQuery(context.query);
    projection.setSource(context.source);
    projection.setKind(context.itemKind);
    projection.setSourceFilters(context.librarySources ?? (context.source === 'all' ? [] : [context.source]));
    projection.setKindFilters(context.libraryKinds ?? (context.itemKind === 'all' ? [] : [context.itemKind]));
    projection.setTypeFilters(context.libraryTypes ?? []);
    projection.setTagFilters(context.libraryTags ?? []);
    projection.setTagMatch(context.libraryTagMatch ?? 'any');
    projection.setSort(context.sort);
    projection.setUpdatesOnly(context.updatesOnly ?? false);
    const visibleContext = context.objectId && itemMap.has(context.objectId);
    const openedContext = context.objectId && context.scope === 'personal' && context.openedSetId && context.objectId === `set:${context.openedSetId}` && personalItemById.has(context.objectId);
    if (context.objectId && (visibleContext || openedContext)) {
      setSelection((current) => openEnvironmentDetail({ ...current, listOffset: context.scrollTop }, {
        objectId: context.objectId,
        listOffset: context.scrollTop,
        focusReturnId: `library-object-${context.objectId}`,
      }));
      if (context.scope === 'personal' && context.openedSetId && context.objectId === `set:${context.openedSetId}`) {
        onRestoreOpenedSet(context.openedSetId, context.scrollTop);
        setCardQuery(context.cardQuery ?? '');
      }
    }
    requestAnimationFrame(() => (context.openedSetId ? setWorkspaceRef : collectionRef).current?.scrollTo({ top: context.openedSetId ? context.openedSetScrollTop ?? 0 : context.scrollTop }));
  }, [activeLoading, campaignAccess, initialReturnContextKey, itemMap, onRestoreOpenedSet, owner, persistenceScope, personalItemById, pipelineAccess, projection, setCardQuery, setDensity, setScope, setSelection, setSharedType, collectionRef, setWorkspaceRef]);

  return createCompatibilityReturnTo;
}
