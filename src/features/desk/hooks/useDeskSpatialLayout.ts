"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useToast } from '@/components/ui/use-toast';

import { readProjectPreferenceSafely, updateProjectPreference } from '@/features/project/client/persistence-preferences';
import {
  collectDeskWorldItems,
  DEFAULT_DESK_GRID_SIZE_MM,
  DESK_SPATIAL_VERSION,
  getDefaultDeskWorldPosition,
  getDeskArrivalPosition,
  getDeskMarqueeSelection,
  getDeskWorldBounds,
  getDeskWorldSize,
  moveDeskWorldSelectionResult,
  isLegacyDeskWorldGeometry,
  normalizeDeskWorldGeometry,
  type DeskRect,
  type DeskWorldItemRect,
  type DeskWorldPosition,
} from '../model/deskSpatialGeometry';
import { useDeskCamera, type DeskCameraSnapshot } from './useDeskCamera';

export type DeskPosition = { x: number; y: number; z: number };

type SelectionChange = (ids: string[], anchorId: string | null) => void;
type ClientPoint = { clientX: number; clientY: number };

type DeskDragState = {
  itemId: string;
  pointerId: number;
  startClient: ClientPoint;
  latestClient: ClientPoint;
  startWorld: { x: number; y: number };
  startCamera: DeskCameraSnapshot;
  items: Array<Pick<DeskWorldItemRect, 'id' | 'x' | 'y' | 'z'>>;
  selectedIds: string[];
  moved: boolean;
  latestPositions: Record<string, DeskWorldPosition>;
  originalPositions: Record<string, DeskWorldPosition>;
};

type DeskMarqueeState = {
  pointerId: number;
  latestClient: ClientPoint | null;
  startX: number;
  startY: number;
  additiveIds: string[];
};

const rectFromPoints = (left: number, top: number, right: number, bottom: number): DeskRect => ({
  left: Math.min(left, right),
  top: Math.min(top, bottom),
  right: Math.max(left, right),
  bottom: Math.max(top, bottom),
});

export function useDeskSpatialLayout({
  positionKey,
  itemIds,
  orderResolved,
  visibleItemIds,
  focused,
  snapToGrid,
  selectedIds,
  returnCamera,
  onSelectionChange,
}: {
  positionKey: string;
  itemIds: readonly string[];
  orderResolved: boolean;
  visibleItemIds: readonly string[];
  focused: boolean;
  snapToGrid: boolean;
  selectedIds: readonly string[];
  returnCamera: DeskCameraSnapshot | null;
  onSelectionChange: SelectionChange;
}) {
  const { toast } = useToast();
  const workGridRef = useRef<HTMLDivElement | null>(null);
  const workWorldRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DeskDragState | null>(null);
  const marqueeRef = useRef<DeskMarqueeState | null>(null);
  const suppressedActivationRef = useRef<string | null>(null);
  const edgePanFrameRef = useRef<number | null>(null);
  const edgePanLastTimeRef = useRef<number | null>(null);
  const cameraApiRef = useRef<ReturnType<typeof useDeskCamera> | null>(null);
  const activePositionKeyRef = useRef<string | null>(null);
  const knownItemsRef = useRef<{ key: string; ids: Set<string>; positions: Record<string, DeskWorldPosition>; pending: boolean } | null>(null);
  const emptyHoldRef = useRef<((point: { clientX: number; clientY: number }, pointerId: number, viewport: HTMLDivElement) => void) | null>(null);
  const [storedPositions, setStoredPositions] = useState<Record<string, DeskWorldPosition>>({});
  const [positionsWritable, setPositionsWritable] = useState(false);
  const [positionsResolved, setPositionsResolved] = useState(false);
  const [resolvedPositionKey, setResolvedPositionKey] = useState<string | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const scenePresentedRef = useRef(false);
  const restoredCameraRef = useRef<DeskCameraSnapshot | null>(null);
  const [marquee, setMarquee] = useState<DeskRect | null>(null);
  const [framingItems, setFramingItems] = useState<DeskWorldItemRect[]>([]);

  const stopEdgePan = useCallback(() => {
    if (edgePanFrameRef.current !== null) cancelAnimationFrame(edgePanFrameRef.current);
    edgePanFrameRef.current = null;
    edgePanLastTimeRef.current = null;
  }, []);

  const cancelPointerGesture = useCallback(() => {
    stopEdgePan();
    const drag = dragRef.current;
    if (drag) {
      setStoredPositions((current) => ({ ...current, ...drag.originalPositions }));
      cameraApiRef.current?.restore(drag.startCamera);
    }
    dragRef.current = null;
    marqueeRef.current = null;
    setMarquee(null);
  }, [stopEdgePan]);

  useEffect(() => stopEdgePan, [stopEdgePan]);

  useLayoutEffect(() => {
    activePositionKeyRef.current = positionKey;
    return () => { if (activePositionKeyRef.current === positionKey) activePositionKeyRef.current = null; };
  }, [positionKey]);

  useEffect(() => {
    let cancelled = false;
    setPositionsWritable(false);
    setPositionsResolved(false);
    setResolvedPositionKey(null);
    setSceneReady(false);
    scenePresentedRef.current = false;
    setFramingItems([]);
    void readProjectPreferenceSafely<unknown>(positionKey).then((result) => {
      if (cancelled) return;
      if (result.kind === 'unavailable') {
        setStoredPositions({});
        setResolvedPositionKey(positionKey);
        setPositionsResolved(true);
        return;
      }
      const raw = result.kind === 'available' ? result.value : null;
      const geometry = normalizeDeskWorldGeometry(raw);
      setStoredPositions(geometry.positions);
      setPositionsWritable(true);
      setResolvedPositionKey(positionKey);
      setPositionsResolved(true);
      if (result.kind === 'available' && isLegacyDeskWorldGeometry(raw)) {
        void updateProjectPreference(positionKey, normalizeDeskWorldGeometry).catch(() => {});
      }
    });
    return () => { cancelled = true; };
  }, [positionKey]);

  const positions = useMemo(() => Object.fromEntries(itemIds.map((id, index) => [
    id,
    storedPositions[id] ?? getDefaultDeskWorldPosition(index),
  ])), [itemIds, storedPositions]);
  const worldItems = useMemo(() => framingItems.map((item) => ({
    ...item,
    ...(positions[item.id] ?? {}),
  })), [framingItems, positions]);
  const worldSize = useMemo(() => getDeskWorldSize(worldItems), [worldItems]);
  const workBounds = useMemo(() => getDeskWorldBounds(worldItems), [worldItems]);
  const selectionBounds = useMemo(() => getDeskWorldBounds(
    worldItems.filter((item) => selectedIds.includes(item.id)),
  ), [selectedIds, worldItems]);

  const camera = useDeskCamera({
    focused,
    hasItems: visibleItemIds.length > 0,
    worldSize,
    workBounds,
    selectionBounds,
    viewportRef: workGridRef,
    onPinchStart: cancelPointerGesture,
    onEmptySpaceHold: (point, pointerId, viewport) => emptyHoldRef.current?.(point, pointerId, viewport),
  });
  cameraApiRef.current = camera;
  useEffect(() => {
    if (!positionsResolved || resolvedPositionKey !== positionKey || !orderResolved) return;
    if (knownItemsRef.current?.key !== positionKey) {
      knownItemsRef.current = { key: positionKey, ids: new Set(itemIds), positions, pending: false };
      return;
    }
    const state = knownItemsRef.current;
    if (state.pending) return;
    const known = state.ids;
    const arrivals = itemIds.filter((id) => id.startsWith('set:') && !known.has(id) && !storedPositions[id]);
    if (!arrivals.length) {
      itemIds.forEach((id) => known.add(id));
      state.positions = positions;
      return;
    }
    if (!positionsWritable) {
      arrivals.forEach((id) => known.add(id));
      toast({ title: 'Desk position could not be saved', description: 'Your Set is still available. Check browser storage and move it again.', variant: 'destructive' });
      return;
    }
    state.pending = true;

    // Capture the old implicit positions before admitting new work. Older
    // layouts used the order index as their position, so recalculating them
    // after an insertion would otherwise move the creator's existing work.
    const previous = state.positions;
    const measurements = new Map(worldItems.map((item) => [item.id, item]));
    const width = Math.max(82, ...worldItems.map((item) => item.width));
    const height = Math.max(126, ...worldItems.map((item) => item.height));
    const zoom = Math.max(0.04, camera.zoom);
    const viewport = { left: camera.x - camera.surfaceWidth / zoom / 2, right: camera.x + camera.surfaceWidth / zoom / 2, top: camera.y - camera.surfaceHeight / zoom / 2, bottom: camera.y + camera.surfaceHeight / zoom / 2 };
    const occupied: DeskWorldItemRect[] = Object.entries(previous).map(([id, position]) => ({ id, ...position, width: measurements.get(id)?.width ?? width, height: measurements.get(id)?.height ?? height }));
    const assigned: Record<string, DeskWorldPosition> = {};
    let needsReveal = false;
    for (const id of arrivals) {
      const arrival = getDeskArrivalPosition(occupied, viewport, { width, height });
      assigned[id] = arrival.position;
      occupied.push({ id, ...arrival.position, width, height });
      if (!arrival.visible) needsReveal = true;
    }
    if (needsReveal) {
      const points = Object.values(assigned);
      const left = Math.min(...points.map((point) => point.x));
      const top = Math.min(...points.map((point) => point.y));
      const right = Math.max(...points.map((point) => point.x + width));
      const bottom = Math.max(...points.map((point) => point.y + height));
      camera.revealArrival({ x: left, y: top, width: right - left, height: bottom - top });
    }
    void updateProjectPreference(positionKey, (value) => {
      const current = normalizeDeskWorldGeometry(value);
      return { version: DESK_SPATIAL_VERSION, positions: { ...previous, ...assigned, ...current.positions } };
    }).then((saved) => {
      if (knownItemsRef.current === state && activePositionKeyRef.current === positionKey) {
        arrivals.forEach((id) => known.add(id));
        state.pending = false;
        setStoredPositions((current) => ({ ...saved.positions, ...current }));
      }
    }).catch(() => {
      state.pending = false;
      if (knownItemsRef.current !== state || activePositionKeyRef.current !== positionKey) return;
      arrivals.forEach((id) => known.add(id));
      setStoredPositions((current) => ({ ...previous, ...assigned, ...current }));
      toast({ title: 'Desk position could not be saved', description: 'Your Set is still available. Move it on the Desk to retry saving its position.', variant: 'destructive' });
    });
  }, [camera, itemIds, orderResolved, positionKey, positions, positionsResolved, positionsWritable, resolvedPositionKey, storedPositions, toast, worldItems]);
  emptyHoldRef.current = (point, pointerId, viewport) => {
    const world = camera.projectClientPoint(point);
    camera.enterCustom();
    marqueeRef.current = { pointerId, startX: world.x, startY: world.y, additiveIds: [], latestClient: null };
    viewport.setPointerCapture(pointerId);
  };

  const itemKey = itemIds.join('\u0000');
  const visibleItemKey = visibleItemIds.join('\u0000');
  useLayoutEffect(() => {
    if (!returnCamera || restoredCameraRef.current === returnCamera || focused || !positionsResolved || !orderResolved
      || (returnCamera.mode === 'fit-selection' && !selectionBounds)) return;
    restoredCameraRef.current = returnCamera;
    camera.restore(returnCamera);
    scenePresentedRef.current = true;
    setSceneReady(true);
  }, [camera, focused, orderResolved, positionsResolved, returnCamera, selectionBounds]);
  useEffect(() => {
    if (!focused && positionsResolved && visibleItemIds.length === 0) {
      scenePresentedRef.current = true;
      setSceneReady(true);
    }
  }, [focused, positionsResolved, visibleItemIds.length]);
  const collectWorldItems = useCallback((): DeskWorldItemRect[] => {
    const world = workWorldRef.current;
    if (!world) return [];
    // React may have computed a newer camera before its transform is committed.
    // Divide the rendered rectangles by the rendered world scale, not that newer target.
    const renderedTransform = new DOMMatrixReadOnly(getComputedStyle(world).transform);
    const renderedScale = Math.hypot(renderedTransform.a, renderedTransform.b);
    return collectDeskWorldItems({
      tiles: world.querySelectorAll<HTMLElement>('[data-desk-set-object-id]:not([aria-hidden="true"])'),
      bounds: world.getBoundingClientRect(),
      projection: { scale: renderedScale },
      positions,
    });
  }, [positions]);

  const measureVisibleWork = useCallback(() => {
    if (!workWorldRef.current) return;
    const next = collectWorldItems();
    setFramingItems((current) => {
      const signature = (items: DeskWorldItemRect[]) => items.map((item) => `${item.id}:${item.x}:${item.y}:${item.width}:${item.height}`).join('|');
      return signature(current) === signature(next) ? current : next;
    });
  }, [collectWorldItems]);

  // Camera measurements must not restart the scene's reveal deadline.
  useLayoutEffect(() => {
    if (focused || !positionsResolved) return;
    const frame = requestAnimationFrame(measureVisibleWork);
    return () => cancelAnimationFrame(frame);
  }, [camera.zoom, focused, itemKey, measureVisibleWork, positionsResolved, visibleItemKey]);

  useLayoutEffect(() => {
    if (focused || !positionsResolved || !workWorldRef.current) return;
    let settleFrame: number | null = null;
    let settleTimeout: ReturnType<typeof setTimeout> | null = null;
    const frame = requestAnimationFrame(() => {
      settleTimeout = setTimeout(() => {
        const revealWhenStable = () => {
          const movingStack = document.querySelector('[data-artifact-scene] [data-scene-depth="stack"][data-scene-moving="true"]');
          if (movingStack) {
            settleFrame = requestAnimationFrame(revealWhenStable);
            return;
          }
          if (!scenePresentedRef.current && itemIds.length > 0) {
            scenePresentedRef.current = true;
            setSceneReady(true);
          }
        };
        settleFrame = requestAnimationFrame(() => {
          measureVisibleWork();
          revealWhenStable();
        });
      }, 180);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (settleFrame !== null) cancelAnimationFrame(settleFrame);
      if (settleTimeout !== null) clearTimeout(settleTimeout);
    };
  }, [focused, itemIds.length, itemKey, measureVisibleWork, positionKey, positionsResolved, visibleItemKey]);

  const persistPositions = useCallback((changed: Record<string, DeskWorldPosition>) => {
    if (resolvedPositionKey !== positionKey) return;
    if (!positionsWritable) {
      toast({ title: 'Desk position could not be saved', description: 'Your Set is still available. Check browser storage and move it again.', variant: 'destructive' });
      return;
    }
    void updateProjectPreference(positionKey, (value) => ({
      version: DESK_SPATIAL_VERSION,
      positions: { ...normalizeDeskWorldGeometry(value).positions, ...changed },
    })).catch(() => {
      if (activePositionKeyRef.current === positionKey) toast({ title: 'Desk position could not be saved', description: 'Your Set is still available. Move it on the Desk to retry saving its position.', variant: 'destructive' });
    });
  }, [positionKey, positionsWritable, resolvedPositionKey, toast]);

  const processDragPointer = useCallback((drag: DeskDragState, pointer: ClientPoint) => {
    const cameraApi = cameraApiRef.current;
    if (!cameraApi) return false;
    const currentWorld = cameraApi.projectClientPoint(pointer);
    const delta = {
      x: currentWorld.x - drag.startWorld.x,
      y: currentWorld.y - drag.startWorld.y,
    };
    const screenDistance = Math.hypot(
      pointer.clientX - drag.startClient.clientX,
      pointer.clientY - drag.startClient.clientY,
    );
    if (!drag.moved && screenDistance < 5) return false;
    drag.moved = true;
    const moved = moveDeskWorldSelectionResult({
      items: drag.items,
      selectedIds: drag.selectedIds,
      delta,
      snap: snapToGrid ? DEFAULT_DESK_GRID_SIZE_MM : 0,
    });
    drag.latestPositions = moved.positions;
    setStoredPositions((current) => ({ ...current, ...moved.positions }));
    return true;
  }, [snapToGrid]);

  const ensureEdgePanLoop = useCallback(() => {
    if (edgePanFrameRef.current !== null) return;
    edgePanLastTimeRef.current = performance.now();
    const tick = (time: number) => {
      edgePanFrameRef.current = null;
      const drag = dragRef.current;
      const cameraApi = cameraApiRef.current;
      const marqueeState = marqueeRef.current;
      if ((!drag || !drag.moved) && !marqueeState?.latestClient || !cameraApi) {
        edgePanLastTimeRef.current = null;
        return;
      }
      const previous = edgePanLastTimeRef.current ?? time;
      edgePanLastTimeRef.current = time;
      const pointer = drag?.moved ? drag.latestClient : marqueeState?.latestClient;
      if (!pointer) return;
      const panned = cameraApi.edgePan(pointer, Math.max(0, time - previous));
      if (!panned) {
        edgePanLastTimeRef.current = null;
        return;
      }
      if (drag?.moved) processDragPointer(drag, drag.latestClient);
      else if (marqueeState) {
        const projected = cameraApi.projectClientPoint(pointer);
        setMarquee(rectFromPoints(marqueeState.startX, marqueeState.startY, projected.x, projected.y));
      }
      edgePanFrameRef.current = requestAnimationFrame(tick);
    };
    edgePanFrameRef.current = requestAnimationFrame(tick);
  }, [processDragPointer]);

  const beginDrag = useCallback((itemId: string, event: ReactPointerEvent<HTMLButtonElement>, options: { additive?: boolean } = {}) => {
    if (event.button !== 0) return;
    const startCamera = camera.capture();
    camera.enterCustom();
    suppressedActivationRef.current = null;
    const selected = selectedIds.includes(itemId)
      ? [...selectedIds]
      : options.additive
        ? [...selectedIds, itemId]
        : [itemId];
    if (!selectedIds.includes(itemId)) onSelectionChange(selected, itemId);
    const authoredItems = Object.entries(positions).map(([id, position]) => ({ id, ...position }));
    if (!authoredItems.some((item) => selected.includes(item.id))) return;
    const topZ = Math.max(0, ...authoredItems.map((position) => position.z)) + 1;
    let liftIndex = 0;
    const liftedItems = authoredItems.map((item) => selected.includes(item.id)
      ? { ...item, z: Math.min(10_000, topZ + liftIndex++) }
      : item);
    const point = { clientX: event.clientX, clientY: event.clientY };
    dragRef.current = {
      itemId,
      pointerId: event.pointerId,
      startClient: point,
      latestClient: point,
      startWorld: camera.projectClientPoint(point),
      startCamera,
      items: liftedItems,
      selectedIds: selected,
      moved: false,
      latestPositions: {},
      originalPositions: Object.fromEntries(authoredItems.map((item) => [item.id, { x: item.x, y: item.y, z: item.z }])),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [camera, onSelectionChange, positions, selectedIds]);

  const moveDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.latestClient = { clientX: event.clientX, clientY: event.clientY };
    if (!processDragPointer(drag, drag.latestClient)) return;
    event.preventDefault();
    ensureEdgePanLoop();
  }, [ensureEdgePanLoop, processDragPointer]);

  const endDrag = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.type === 'pointercancel') { cancelPointerGesture(); return; }
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    stopEdgePan();
    dragRef.current = null;
    if (!drag.moved) return;
    suppressedActivationRef.current = drag.itemId;
    setStoredPositions((current) => ({ ...current, ...drag.latestPositions }));
    persistPositions(drag.latestPositions);
  }, [cancelPointerGesture, persistPositions, stopEdgePan]);

  const nudgeSelection = useCallback((delta: { x: number; y: number }) => {
    camera.enterCustom();
    const authoredItems = Object.entries(positions).map(([id, position]) => ({ id, ...position }));
    const moved = moveDeskWorldSelectionResult({
      items: authoredItems,
      selectedIds,
      delta,
      snap: snapToGrid ? DEFAULT_DESK_GRID_SIZE_MM : 0,
    });
    setStoredPositions((current) => ({ ...current, ...moved.positions }));
    persistPositions(moved.positions);
  }, [camera, persistPositions, positions, selectedIds, snapToGrid]);

  const beginMarquee = useCallback((event: ReactPointerEvent<HTMLDivElement>, allowTouch = false) => {
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    if (event.button !== 0 || (event.pointerType === 'touch' ? !allowTouch : !event.shiftKey) || (event.target as HTMLElement).closest('button, input, [data-set-object]')) return;
    camera.enterCustom();
    const point = camera.projectClientPoint(event);
    marqueeRef.current = {
      pointerId: event.pointerId,
      latestClient: null,
      startX: point.x,
      startY: point.y,
      additiveIds: event.metaKey || event.ctrlKey || event.shiftKey ? [...selectedIds] : [],
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }, [camera, selectedIds]);

  const moveMarquee = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = marqueeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    state.latestClient = { clientX: event.clientX, clientY: event.clientY };
    const point = camera.projectClientPoint(event);
    setMarquee(rectFromPoints(state.startX, state.startY, point.x, point.y));
    ensureEdgePanLoop();
  }, [camera, ensureEdgePanLoop]);

  const endMarquee = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = marqueeRef.current;
    if (!state || state.pointerId !== event.pointerId) return;
    stopEdgePan();
    const point = camera.projectClientPoint(event);
    const selectedRect = rectFromPoints(state.startX, state.startY, point.x, point.y);
    // A long hold released without drawing a rectangle is not a selection
    // command; preserve the creator's existing selection.
    if (Math.hypot(point.x - state.startX, point.y - state.startY) < 6 / camera.zoom) {
      marqueeRef.current = null;
      setMarquee(null);
      return;
    }
    const hits = getDeskMarqueeSelection(collectWorldItems(), selectedRect);
    const next = Array.from(new Set([...state.additiveIds, ...hits]));
    onSelectionChange(next, hits.at(-1) ?? state.additiveIds.at(-1) ?? null);
    marqueeRef.current = null;
    setMarquee(null);
  }, [camera, collectWorldItems, onSelectionChange, stopEdgePan]);

  const shouldSuppressActivation = useCallback((itemId: string) => {
    if (suppressedActivationRef.current !== itemId) return false;
    suppressedActivationRef.current = null;
    return true;
  }, []);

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
    sceneReady,
    shouldSuppressActivation,
    workGridRef,
    workWorldRef,
    worldSize,
  };
}
