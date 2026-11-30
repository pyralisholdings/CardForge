'use client';

import { useCallback, useRef, useState } from 'react';
import type { DisplayCard } from '@/domain/rendering';
import type { CardData } from '@/domain/cards';
import type { ProjectPersistenceScope } from '../persistence/projectPersistenceScope';
import { beginProjectCardEdit, saveProjectCardEdit, type ProjectCardEditSession } from './cardEditSession';

export type CardEditSaveOutcome = { kind: 'saved' } | { kind: 'stale' | 'unavailable'; message: string };
export type CardEditDraft = { front: CardData; back: CardData };
type RetainedEdit = { epoch: number; session: ProjectCardEditSession | null; dirty: boolean; closing: boolean; draft: CardEditDraft | null; presentation: unknown };
// Tab-local editor sessions survive client-side surface unmounts; they are not authored Project data.
const retainedDeskEdits = new Map<ProjectPersistenceScope, RetainedEdit>();
let unloadInstalled = false;
const warnAboutRetainedEdit = (event: BeforeUnloadEvent) => {
  if ([...retainedDeskEdits.values()].some((entry) => entry.dirty)) { event.preventDefault(); event.returnValue = ''; }
};
const staleMessage = 'This card, Template or account changed while you were editing. Your draft is still open; copy your changes and reopen the current card.';

/** One session and outcome owner; surfaces retain their own presentation and return focus. */
export function useCardEditLifecycle<Presentation = never>(scope: ProjectPersistenceScope, retainOnNavigation = false) {
  const currentScope = useRef({ scope, epoch: 0 });
  if (currentScope.current.scope !== scope) currentScope.current = { scope, epoch: currentScope.current.epoch + 1 };
  const epoch = currentScope.current.epoch;
  const empty = (): RetainedEdit => ({ epoch, session: null, dirty: false, closing: false, draft: null, presentation: null });
  const [state, setLocalState] = useState<RetainedEdit>(() => retainOnNavigation && typeof window !== 'undefined' ? { ...(retainedDeskEdits.get(scope) ?? empty()), epoch } : empty());
  const visible = state.epoch === epoch ? state : retainOnNavigation ? { ...(retainedDeskEdits.get(scope) ?? empty()), epoch } : empty();
  const stateRef = useRef(visible);
  stateRef.current = visible;
  const setState = useCallback((update: RetainedEdit | ((current: RetainedEdit) => RetainedEdit)) => {
    const previous = stateRef.current;
    const current = previous.epoch === epoch ? previous : { epoch, session: null, dirty: false, closing: false, draft: null, presentation: null };
    const next = typeof update === 'function' ? update(current) : update;
    stateRef.current = next;
    if (retainOnNavigation && typeof window !== 'undefined') {
      if (next.session) retainedDeskEdits.set(scope, next); else retainedDeskEdits.delete(scope);
      const hasDirtyDraft = [...retainedDeskEdits.values()].some((entry) => entry.dirty);
      if (hasDirtyDraft && !unloadInstalled) { window.addEventListener('beforeunload', warnAboutRetainedEdit); unloadInstalled = true; }
      else if (!hasDirtyDraft && unloadInstalled) { window.removeEventListener('beforeunload', warnAboutRetainedEdit); unloadInstalled = false; }
    }
    setLocalState(next);
  }, [epoch, scope, retainOnNavigation]);
  const session = visible.session;
  const dirty = Boolean(session && visible.dirty);
  const closing = Boolean(session && visible.closing);
  const clear = useCallback(() => {
    if (currentScope.current.epoch === epoch) setState({ epoch, session: null, dirty: false, closing: false, draft: null, presentation: null });
  }, [epoch, setState]);
  const begin = useCallback((setId: string, cardId: string, presentation?: Presentation): boolean => {
    if (currentScope.current.epoch !== epoch) return false;
    if (retainOnNavigation && visible.session && visible.dirty) return false;
    const next = beginProjectCardEdit(setId, cardId);
    if (!next || next.scope !== scope) return false;
    setState({ epoch, session: next, dirty: false, closing: false, draft: null, presentation: presentation ?? null });
    return true;
  }, [epoch, scope, retainOnNavigation, visible.session, visible.dirty, setState]);
  const setDirty = useCallback((next: boolean) => {
    if (currentScope.current.epoch !== epoch) return;
    setState((current) => current.epoch === epoch && current.session && !current.closing && current.dirty !== next ? { ...current, dirty: next } : current);
  }, [epoch, setState]);
  const setDraft = useCallback((draft: CardEditDraft, dirty: boolean) => {
    if (currentScope.current.epoch !== epoch) return;
    setState((current) => current.session && !current.closing ? { ...current, draft, dirty } : current);
  }, [epoch, setState]);
  const requestClose = useCallback((): 'closed' | 'confirm-discard' => {
    if (dirty) return 'confirm-discard';
    clear(); return 'closed';
  }, [clear, dirty]);
  const beginClosing = useCallback((): boolean => {
    if (!session || dirty || closing || currentScope.current.epoch !== epoch) return false;
    setState((current) => current.epoch === epoch && current.session ? { ...current, closing: true } : current);
    return true;
  }, [closing, dirty, epoch, session, setState]);
  const save = useCallback((card: DisplayCard): CardEditSaveOutcome => {
    if (!session || currentScope.current.epoch !== epoch) return { kind: 'stale', message: staleMessage };
    try {
      if (!saveProjectCardEdit(session, card)) return { kind: 'stale', message: staleMessage };
      setState((current) => current.epoch === epoch && current.session ? { ...current, dirty: false, closing: true } : current);
      return { kind: 'saved' };
    } catch (error) {
      return { kind: 'unavailable', message: error instanceof Error ? error.message : 'The card could not be updated.' };
    }
  }, [epoch, session, setState]);
  return { session, dirty, closing, presentation: visible.presentation as Presentation | null, draft: visible.draft, setDraft, begin, beginClosing, setDirty, requestClose, clear, save };
}
