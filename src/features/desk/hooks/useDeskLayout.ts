"use client";

import { useEffect, useMemo, useState } from 'react';

import { readProjectPreferenceSafely, writeProjectPreference } from '@/features/project/client/persistence-preferences';
import { type ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import type { AccountLibraryItem, AccountLibrarySource } from '@/features/storage-management/client';

import {
  DESK_ORDER_KEY,
  getDeskSourceFacets,
  getDeskTagFacets,
  getDeskTypeFacets,
  matchesDeskSourceFilters,
  matchesDeskTagFilters,
  matchesDeskTypeFilters,
  matchesDeskViews,
  normalizeDeskOrder,
  preserveDeskOrder,
  workSourceLabel,
} from '../model/desk';
import { useDeskSpatialLayout } from './useDeskSpatialLayout';
import type { DeskCameraSnapshot } from './useDeskCamera';

interface DeskLayoutOptions {
  persistenceScope: ProjectPersistenceScope;
  workItems: AccountLibraryItem[];
  query: string;
  sourceFilters: readonly AccountLibrarySource[];
  typeFilters: readonly string[];
  tagFilters: readonly string[];
  tagMatch: 'any' | 'all';
  viewIds: readonly string[];
  updatesOnly: boolean;
  updateSetIds: ReadonlySet<string>;
  focused: boolean;
  focusedItemId: string | null;
  snapToGrid: boolean;
  selectedIds: readonly string[];
  returnCamera: DeskCameraSnapshot | null;
  onSelectionChange: (ids: string[], anchorId: string | null) => void;
}

export function useDeskLayout({
  persistenceScope,
  workItems,
  query,
  sourceFilters,
  typeFilters,
  tagFilters,
  tagMatch,
  viewIds,
  updatesOnly,
  updateSetIds,
  focused,
  focusedItemId,
  snapToGrid,
  selectedIds,
  returnCamera,
  onSelectionChange,
}: DeskLayoutOptions) {
  const [deskOrderIds, setDeskOrderIds] = useState<string[]>([]);
  const [orderPreferencesWritable, setOrderPreferencesWritable] = useState(false);
  const [orderPreferencesResolved, setOrderPreferencesResolved] = useState(false);
  const [resolvedOrderKey, setResolvedOrderKey] = useState<string | null>(null);
  const orderKey = `${DESK_ORDER_KEY}:${persistenceScope}`;
  const orderReady = orderPreferencesResolved && resolvedOrderKey === orderKey;
  useEffect(() => {
    let cancelled = false;
    setOrderPreferencesWritable(false);
    setOrderPreferencesResolved(false);
    setResolvedOrderKey(null);
    void readProjectPreferenceSafely<unknown>(orderKey).then((result) => {
      if (cancelled) return;
      if (result.kind === 'unavailable') {
        setResolvedOrderKey(orderKey);
        setOrderPreferencesResolved(true);
        return;
      }
      const value = result.kind === 'available' ? result.value : null;
      if (Array.isArray(value)) {
        setDeskOrderIds(value.filter((entry): entry is string => typeof entry === 'string'));
      } else setDeskOrderIds([]);
      setOrderPreferencesWritable(true);
      setResolvedOrderKey(orderKey);
      setOrderPreferencesResolved(true);
    });
    return () => { cancelled = true; };
  }, [orderKey]);

  const persistedDeskOrder = useMemo(
    () => orderReady ? preserveDeskOrder(workItems.map((item) => item.id), deskOrderIds) : [],
    [deskOrderIds, orderReady, workItems],
  );
  useEffect(() => {
    if (!orderReady || persistedDeskOrder.join('\u0000') === deskOrderIds.join('\u0000')) return;
    setDeskOrderIds(persistedDeskOrder);
    if (orderPreferencesWritable) void writeProjectPreference(orderKey, persistedDeskOrder);
  }, [deskOrderIds, orderKey, orderPreferencesWritable, orderReady, persistedDeskOrder]);

  const normalizedDeskOrder = useMemo(
    () => normalizeDeskOrder(workItems.map((item) => item.id), persistedDeskOrder),
    [persistedDeskOrder, workItems],
  );

  const sourceFacets = useMemo(() => getDeskSourceFacets(workItems), [workItems]);
  const typeFacets = useMemo(() => getDeskTypeFacets(workItems), [workItems]);
  const tagFacets = useMemo(() => getDeskTagFacets(workItems), [workItems]);

  const visibleWork = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase();
    return workItems.filter((item) => (
      matchesDeskViews(item, viewIds)
      && (!updatesOnly || item.id === focusedItemId || Boolean(item.references.localSetId && updateSetIds.has(item.references.localSetId)))
      && matchesDeskSourceFilters(item, sourceFilters)
      && matchesDeskTypeFilters(item, typeFilters)
      && matchesDeskTagFilters(item, tagFilters, tagMatch)
      && (!normalizedQuery || [item.name, ...item.details, workSourceLabel(item), item.organization.type ?? '', ...item.organization.tags].join(' ').toLocaleLowerCase().includes(normalizedQuery))
    )).toSorted((left, right) => normalizedDeskOrder.indexOf(left.id) - normalizedDeskOrder.indexOf(right.id));
  }, [normalizedDeskOrder, query, sourceFilters, tagFilters, tagMatch, typeFilters, viewIds, workItems, updatesOnly, updateSetIds, focusedItemId]);
  const visibleItemIds = useMemo(() => visibleWork.map((item) => item.id), [visibleWork]);

  const {
    beginDrag,
    beginMarquee,
    camera,
    endDrag,
    endMarquee,
    marquee,
    moveDrag,
    moveMarquee,
    nudgeSelection,
    positions,
    sceneReady,
    shouldSuppressActivation,
    workGridRef,
    workWorldRef,
    worldSize,
  } = useDeskSpatialLayout({
    positionKey: `${DESK_ORDER_KEY}:positions:${persistenceScope}`,
    orderResolved: orderReady && orderPreferencesWritable,
    // The stored world contains every authorized item, not only the filtered
    // projection. Filtering or a later-arriving provider therefore cannot
    // drop positions, pins, or relative order.
    itemIds: persistedDeskOrder,
    visibleItemIds,
    focused,
    snapToGrid,
    selectedIds,
    returnCamera,
    onSelectionChange,
  });

  return {
    beginDrag,
    beginMarquee,
    camera,
    endDrag,
    endMarquee,
    marquee,
    moveDrag,
    moveMarquee,
    nudgeSelection,
    positions,
    preferencesResolved: orderReady,
    sceneReady,
    shouldSuppressActivation,
    sourceFacets,
    tagFacets,
    typeFacets,
    visibleWork,
    workGridRef,
    workWorldRef,
    worldSize,
  };
}
