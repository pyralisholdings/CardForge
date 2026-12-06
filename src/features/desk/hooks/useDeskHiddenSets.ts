"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { readProjectPreferenceSafely, updateProjectPreference } from '@/features/project/client/persistence-preferences';
import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { normalizeDeskMembershipEntry, normalizeDeskMembershipIds } from '../model/deskMembership';

const keyForScope = (scope: ProjectPersistenceScope) => `desk-hidden:v1:${scope}`;
type Hidden = { key: string; status: 'loading' | 'ready' | 'unavailable'; ids: string[] };
const validIds = (value: unknown): value is string[] => Array.isArray(value) && value.every((id) => typeof id === 'string');

/**
 * What a creator has taken off their Desk, by source key.
 *
 * The Desk shows everything its sources hold, so nothing has to be added before
 * it appears. This list is the exception: a Set someone does not want on the
 * canvas. Absent state means an empty Desk of exclusions, which is why a new
 * device opens with the whole workspace already on the Desk.
 *
 * Hiding is recorded in this browser, keyed by account. It is a light
 * preference, not authority over the work: the Set is untouched everywhere.
 */
export function useDeskHiddenSets(scope: ProjectPersistenceScope, workspaceReady: boolean) {
  const key = keyForScope(scope);
  const [state, setState] = useState<Hidden>({ key, status: 'loading', ids: [] });
  const current = useRef<Hidden>({ key, status: 'loading', ids: [] });
  const pending = useRef<Promise<unknown>>(Promise.resolve());
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loading: Hidden = { key, status: 'loading', ids: [] };
    current.current = loading;
    setState(loading);
    if (!workspaceReady) return () => { cancelled = true; };
    void (async () => {
      const result = await readProjectPreferenceSafely<unknown>(key);
      if (cancelled) return;
      if (result.kind === 'unavailable' || (result.kind === 'available' && !validIds(result.value))) {
        const unavailable: Hidden = { key, status: 'unavailable', ids: [] };
        current.current = unavailable;
        setState(unavailable);
        return;
      }
      const ready: Hidden = {
        key,
        status: 'ready',
        ids: result.kind === 'available' ? normalizeDeskMembershipIds(result.value as string[]) : [],
      };
      current.current = ready;
      setState(ready);
    })();
    return () => { cancelled = true; };
  }, [key, workspaceReady]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let updates: BroadcastChannel;
    try { updates = new BroadcastChannel(`cardforge:${key}`); } catch { return; }
    channel.current = updates;
    updates.onmessage = () => {
      const refresh = pending.current.catch(() => undefined).then(async () => {
        const result = await readProjectPreferenceSafely<unknown>(key);
        if (current.current.key !== key || current.current.status !== 'ready' || result.kind !== 'available' || !validIds(result.value)) return;
        const next: Hidden = { key, status: 'ready', ids: normalizeDeskMembershipIds(result.value) };
        current.current = next;
        setState(next);
      });
      pending.current = refresh;
    };
    return () => { if (channel.current === updates) channel.current = null; updates.close(); };
  }, [key]);

  const change = useCallback((id: string, hidden: boolean): Promise<void> => {
    const operation = pending.current.catch(() => undefined).then(async () => {
      const previous = current.current;
      if (previous.key !== key || previous.status !== 'ready') throw new Error('Desk placement is unavailable. Your device work was left unchanged.');
      let ids: string[];
      try {
        ids = await updateProjectPreference(key, (stored) => {
          const entries = stored === null ? [] : stored;
          if (!validIds(entries)) throw new Error('Desk placement is unreadable.');
          const entry = normalizeDeskMembershipEntry(id);
          return hidden ? Array.from(new Set([...entries, entry])) : entries.filter((existing) => existing !== entry);
        });
      } catch (error) {
        if (current.current.key === key) {
          const unavailable: Hidden = { ...previous, status: 'unavailable' };
          current.current = unavailable;
          setState(unavailable);
        }
        throw error;
      }
      if (current.current.key !== key) throw new Error('The workspace account changed while updating Desk.');
      const next: Hidden = { key, status: 'ready', ids: normalizeDeskMembershipIds(ids) };
      current.current = next;
      setState(next);
      try { channel.current?.postMessage('changed'); } catch { /* The committed change remains authoritative. */ }
    });
    pending.current = operation;
    return operation;
  }, [key]);

  return {
    status: state.key === key ? state.status : 'loading' as const,
    hidden: state.key === key ? state.ids : [],
    hide: useCallback((id: string) => change(id, true), [change]),
    show: useCallback((id: string) => change(id, false), [change]),
  };
}
