"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getProjectPersistenceScope, PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT } from '@/features/project/client/persistence-workspace';
import { createReadyHandoffGuard, prepareReadyOutputHandoff } from '../lib/outputReadyHandoff';
import { readReadyOutput, removeReadyOutput, ReadyOutputUnavailableError, type ReadyOutput } from '../lib/outputReadyStorage';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

export type PrintPngArtworkReview = { setName?: string; warningCount: number; examples: { label?: string; ppi: number }[] };
export type OutputFormChoices = { fileType: 'pdf' | 'png' | 'jpeg'; pngLayout: 'individual' | 'print' | 'spritesheet' | 'tabletop'; pdfLayout: 'sheets' | 'cards'; tabletopQuality: 'standard' | 'high-detail'; spriteColumns: number; spriteRows: number };
export const DEFAULT_OUTPUT_FORM_CHOICES: OutputFormChoices = { fileType: 'pdf', pngLayout: 'individual', pdfLayout: 'sheets', tabletopQuality: 'standard', spriteColumns: 4, spriteRows: 4 };
type Activity = { name: string; fileName?: string; phase: 'restoring' | 'running' | 'checking' | 'removing' | 'ready' | 'saved' | 'cancelled' | 'requested' | 'print-requested' | 'failed'; done?: number; total?: number; unit?: 'faces'; detail?: string; printPngArtworkReview?: PrintPngArtworkReview; persistence?: 'device' | 'session'; canSaveAgain?: boolean; unavailable?: boolean; partial?: boolean; canCancel?: boolean };
type Handle = { signal: AbortSignal; stopAcceptingCancellation: () => void; isCurrent: () => boolean; progress: (done: number, total: number, unit?: 'faces') => void; stage: (detail: string) => void; hold: (output: ReadyOutput, detail: string) => void; finish: (phase: 'saved' | 'cancelled' | 'requested' | 'print-requested' | 'failed', detail?: string, printPngArtworkReview?: PrintPngArtworkReview) => void; complete: (output: ReadyOutput, validate?: () => Promise<void>) => boolean };
type OutputActivity = { activity: Activity | null; formChoices: ReadonlyMap<string, OutputFormChoices>; updateFormChoices: (setId: string, update: Partial<OutputFormChoices>) => void; begin: (name: string, options?: { retained?: boolean; cancellable?: boolean }) => Handle | null; cancel: () => void; dismiss: () => void; saveAgain: () => Promise<void>; remove: () => Promise<void>; saving: boolean };
const Context = createContext<OutputActivity | null>(null);

/** Requests a browser download; browsers do not confirm the resulting disk save. */
export const requestOutputDownload = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a'); link.href = url; link.download = fileName;
    document.body.appendChild(link); link.click(); link.remove();
  } finally { setTimeout(() => URL.revokeObjectURL(url), 60_000); }
};

/** One Output-owned prepared artifact per workspace; no authored Project data. */
export function OutputActivityProvider({ children }: { children: ReactNode }) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [formChoices, setFormChoices] = useState<ReadonlyMap<string, OutputFormChoices>>(() => new Map());
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const cancellation = useRef<AbortController | null>(null);
  const handoff = useRef(createReadyHandoffGuard());
  const restoring = useRef(true);
  const lifetime = useRef(true);
  const scope = useRef(getProjectPersistenceScope());
  const version = useRef(0);
  const loadVersion = useRef(0);
  const ready = useRef<{ scope: string; output: ReadyOutput; validate?: () => Promise<void> } | null>(null);
  useEffect(() => {
    const live = lifetime;
    const gate = handoff.current;
    live.current = true;
    let mounted = true;
    const load = () => {
      const next = getProjectPersistenceScope();
      setFormChoices(new Map());
      scope.current = next; ++version.current; const epoch = ++loadVersion.current;
      cancellation.current?.abort(); cancellation.current = null;
      active.current = false; handoff.current.invalidate(); restoring.current = true; ready.current = null;
      setActivity({ name: 'Prepared output', phase: 'restoring', detail: 'Checking browser storage; another tab may still be preparing an output' }); setSaving(false);
      void readReadyOutput(next).then(output => {
        if (!mounted || epoch !== loadVersion.current || next !== getProjectPersistenceScope()) return;
        if (output) {
          ready.current = { scope: next, output };
          if (!active.current) setActivity({ name: output.name, fileName: output.fileName, phase: 'ready', persistence: output.persistence, canSaveAgain: output.canSaveAgain, unavailable: output.unavailable, partial: output.partial });
        } else if (!active.current) setActivity(previous => previous?.phase === 'restoring' ? null : previous);
      }).catch(error => {
        if (mounted && epoch === loadVersion.current && !active.current) setActivity({ name: 'Prepared output', phase: 'failed', detail: error instanceof Error ? error.message : 'Could not check browser storage. Try again before preparing another copy.' });
      }).finally(() => { if (mounted && epoch === loadVersion.current) restoring.current = false; });
    };
    load(); window.addEventListener(PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT, load);
    return () => { mounted = false; live.current = false; cancellation.current?.abort(); cancellation.current = null; gate.invalidate(); ready.current = null; window.removeEventListener(PROJECT_PERSISTENCE_SCOPE_CHANGE_EVENT, load); };
  }, []);
  const begin = useCallback((name: string, options?: { retained?: boolean; cancellable?: boolean }): Handle | null => {
    if (active.current || (restoring.current && options?.retained) || handoff.current.busy()) return null;
    if (ready.current && options?.retained) { setActivity({ name: ready.current.output.name, fileName: ready.current.output.fileName, phase: 'ready', persistence: ready.current.output.persistence, canSaveAgain: ready.current.output.canSaveAgain, unavailable: ready.current.output.unavailable, partial: ready.current.output.partial, detail: 'Remove this copy before preparing another.' }); return null; }
    const capturedScope = scope.current; const epoch = ++version.current;
    if (capturedScope === 'unscoped-disabled' || capturedScope !== getProjectPersistenceScope()) return null;
    const controller = new AbortController();
    cancellation.current = options?.cancellable ? controller : null;
    active.current = true; setActivity({ name, phase: 'running', canCancel: Boolean(options?.cancellable) });
    const current = () => lifetime.current && epoch === version.current && capturedScope === getProjectPersistenceScope();
    const canCancel = () => cancellation.current === controller && !controller.signal.aborted;
    return {
      signal: controller.signal,
      stopAcceptingCancellation: () => {
        controller.signal.throwIfAborted();
        if (cancellation.current === controller) cancellation.current = null;
        if (current()) setActivity(previous => previous?.phase === 'running' ? { ...previous, canCancel: false } : previous);
      },
      isCurrent: current,
      progress: (done, total, unit) => { if (current() && !controller.signal.aborted) setActivity({ name, phase: 'running', done, total, unit, canCancel: canCancel() }); },
      stage: (detail) => { if (current() && !controller.signal.aborted) setActivity({ name, phase: 'running', detail, canCancel: canCancel() }); },
      finish: (phase, detail, printPngArtworkReview) => { if (current()) {
        active.current = false;
        if (cancellation.current === controller) cancellation.current = null;
        const previous = ready.current;
        if (previous) setActivity({ name: previous.output.name, fileName: previous.output.fileName, phase: 'ready', persistence: previous.output.persistence, canSaveAgain: previous.output.canSaveAgain, unavailable: previous.output.unavailable, partial: previous.output.partial, printPngArtworkReview, detail: phase === 'saved' ? `${name}: saved to the selected location.` : phase === 'cancelled' ? `${name}: save cancelled.` : phase === 'requested' ? `${name}: download requested. Check your browser downloads.` : phase === 'print-requested' ? `${name}: browser print requested.` : `${name}: export failed. ${detail ?? 'Retry from Output.'}` });
        else setActivity({ name, phase, detail, printPngArtworkReview });
      } },
      hold: (output, detail) => {
        if (!current()) return;
        active.current = false;
        if (cancellation.current === controller) cancellation.current = null;
        const held = { ...output, canSaveAgain: false };
        ready.current = { scope: capturedScope, output: held };
        setActivity({ name: output.name, fileName: output.fileName, phase: 'ready', persistence: output.persistence, canSaveAgain: false, unavailable: output.unavailable, partial: output.partial, detail });
      },
      complete: (output, validate) => {
        if (!current()) return false;
        active.current = false;
        if (cancellation.current === controller) cancellation.current = null;
        ready.current = { scope: capturedScope, output, validate };
        try { requestOutputDownload(output.blob, output.fileName); setActivity({ name, fileName: output.fileName, phase: 'ready', persistence: output.persistence, canSaveAgain: true, detail: 'Download requested. Check your browser downloads.' }); return true; }
        catch { setActivity({ name, fileName: output.fileName, phase: 'ready', persistence: output.persistence, detail: 'Download could not be requested. Try the previous file again.' }); return false; }
      },
    };
  }, []);
  const cancel = useCallback(() => {
    const controller = cancellation.current;
    if (!active.current || !controller || controller.signal.aborted) return;
    controller.abort();
    setActivity(previous => previous?.phase === 'running' ? { ...previous, canCancel: false, detail: 'Stopping after the current work finishes' } : previous);
  }, []);
  const dismiss = useCallback(() => { if (!active.current) { ready.current = null; setActivity(null); } }, []);
  const saveAgain = useCallback(async () => {
    const selected = ready.current;
    if (!selected || selected.output.canSaveAgain === false || active.current || saving || selected.scope !== getProjectPersistenceScope()) return;
    const token = handoff.current.begin();
    if (!token) return;
    setSaving(true);
    setActivity({ name: selected.output.name, fileName: selected.output.fileName, phase: 'checking', persistence: selected.output.persistence });
    try {
      const refreshed = await prepareReadyOutputHandoff(selected.scope, selected.output, () => lifetime.current && ready.current === selected && selected.scope === getProjectPersistenceScope(), selected.validate);
      if (!refreshed) return;
      requestOutputDownload(refreshed.blob, refreshed.fileName);
      setActivity({ name: selected.output.name, fileName: selected.output.fileName, phase: 'ready', persistence: selected.output.persistence, detail: 'Download requested. Check your browser downloads.' });
    } catch (error) {
      if (ready.current === selected) {
        if (error instanceof ReadyOutputUnavailableError && selected.output.blob instanceof File) {
          const unavailable = { ...selected.output, canSaveAgain: false, unavailable: true, storageFile: selected.output.blob.name, storageSize: selected.output.blob.size };
          ready.current = { ...selected, output: unavailable };
          setActivity({ name: unavailable.name, fileName: unavailable.fileName, phase: 'ready', persistence: unavailable.persistence, canSaveAgain: false, unavailable: true, detail: error.message });
        }
        else setActivity({ name: selected.output.name, fileName: selected.output.fileName, phase: 'ready', persistence: selected.output.persistence, detail: error instanceof Error ? error.message : 'The download could not be requested.' });
      }
    } finally { if (handoff.current.finish(token)) setSaving(false); }
  }, [saving]);
  const remove = useCallback(async () => {
    const selected = ready.current;
    if (!selected || active.current || saving || selected.scope !== getProjectPersistenceScope()) return;
    if (!window.confirm(selected.output.partial ? 'Remove this interrupted output from this device? Your Set and already-saved files are unchanged.' : `Remove the prepared copy “${selected.output.name}” (${selected.output.fileName}) from this device? Finish any active downloads first. Files already saved are unchanged.`)) return;
    if (ready.current !== selected || selected.scope !== getProjectPersistenceScope() || active.current) return;
    const token = handoff.current.begin();
    if (!token) return;
    setSaving(true);
    setActivity({ name: selected.output.name, phase: 'removing', persistence: selected.output.persistence });
    let removed = false;
    try {
      await removeReadyOutput(selected.scope, selected.output, () => lifetime.current && ready.current === selected);
      removed = true;
      if (ready.current === selected) {
        const next = await readReadyOutput(selected.scope);
        if (ready.current !== selected || selected.scope !== getProjectPersistenceScope()) return;
        ready.current = next ? { scope: selected.scope, output: next } : null;
        setActivity(next ? { name: next.name, fileName: next.fileName, phase: 'ready', persistence: next.persistence, canSaveAgain: next.canSaveAgain, unavailable: next.unavailable, partial: next.partial } : null);
      }
    } catch (error) {
      if (ready.current === selected) {
        if (removed) { ready.current = null; setActivity({ name: 'Prepared output', phase: 'failed', detail: 'The selected copy was removed, but storage could not be checked for other copies. Reload Output before preparing another.' }); }
        else setActivity({ name: selected.output.name, fileName: selected.output.fileName, phase: 'ready', persistence: selected.output.persistence, canSaveAgain: selected.output.canSaveAgain, unavailable: selected.output.unavailable, partial: selected.output.partial, detail: error instanceof Error ? error.message : 'Could not remove the prepared copy.' });
      }
    } finally { if (handoff.current.finish(token)) setSaving(false); }
  }, [saving]);
  const updateFormChoices = useCallback((setId: string, update: Partial<OutputFormChoices>) => {
    setFormChoices(previous => new Map(previous).set(setId, { ...(previous.get(setId) ?? DEFAULT_OUTPUT_FORM_CHOICES), ...update }));
  }, []);
  const value = useMemo(() => ({ activity, formChoices, updateFormChoices, begin, cancel, dismiss, saveAgain, remove, saving }), [activity, formChoices, updateFormChoices, begin, cancel, dismiss, saveAgain, remove, saving]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export const useOutputActivity = () => useContext(Context);

export function OutputActivityStatus() {
  const output = useOutputActivity(); const activity = output?.activity;
  if (!activity) return null;
  const message = activity.phase === 'removing'
    ? `${activity.name}: removing the prepared copy from this device.`
    : activity.phase === 'checking'
    ? `${activity.name}: checking the prepared file. Keep this page open.`
    : activity.phase === 'restoring' ? `${activity.name}: ${activity.detail}.`
    : activity.phase === 'running'
    ? `${activity.name}: ${activity.detail ?? (activity.total ? activity.done === activity.total ? 'Finishing output' : `Rendering ${activity.done ?? 0} of ${activity.total}${activity.unit ? ` ${activity.unit}` : ''}` : 'Building output')}. Keep this page open.`
    : activity.phase === 'ready'
      ? activity.partial ? `An interrupted output remains on this device. It is not a finished download. Remove it before preparing another copy. ${activity.detail ?? ''}` : activity.unavailable ? `${activity.name}: the previously prepared output is unavailable on this device. You can remove its stored copy and record. ${activity.detail ?? ''}` : `Excludes later edits. ${activity.name}: ready ${activity.persistence === 'session' ? 'for this tab' : 'on this device'}. ${activity.detail ?? (activity.canSaveAgain === false ? 'Its source must be prepared again; you can remove this copy.' : '')}`
      : activity.phase === 'saved' ? `${activity.name}: saved. ${activity.detail ?? ''}`
      : activity.phase === 'cancelled' ? `${activity.name}: ${activity.detail ?? 'save cancelled.'}`
      : activity.phase === 'requested' ? `${activity.name}: download requested. ${activity.detail ?? 'Check your browser downloads.'}`
        : activity.phase === 'print-requested' ? `${activity.name}: browser print requested. ${activity.detail ?? ''}`
        : `${activity.name}: export failed. ${activity.detail ?? 'Retry from Output.'}`;
  const details = <span role="status" aria-live="polite" className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
    {(activity.phase === 'ready' || activity.phase === 'checking') && activity.canSaveAgain !== false ? <button type="button" disabled={output.saving} onClick={() => void output.saveAgain()}>{activity.phase === 'checking' ? 'Checking…' : /\.zip$/i.test(activity.fileName ?? '') ? 'Download previous ZIP' : 'Download previous file'}</button> : null}{message}{activity.phase === 'running' && activity.canCancel ? <button type="button" onClick={output.cancel}>Cancel export</button> : null}
    {activity.phase === 'ready' || activity.phase === 'checking' || activity.phase === 'removing' ? <button type="button" disabled={output.saving} onClick={() => void output.remove()}>{activity.phase === 'removing' ? 'Removing…' : activity.partial ? 'Remove interrupted output' : 'Remove prepared copy'}</button> : null}
    {activity.phase !== 'restoring' && activity.phase !== 'running' && activity.phase !== 'checking' && activity.phase !== 'removing' && activity.phase !== 'ready' ? <button type="button" onClick={output.dismiss} aria-label="Dismiss export status">Dismiss</button> : null}
  </span>;
  const prepared = activity.phase === 'ready' || activity.phase === 'checking' || activity.phase === 'removing';
  const announcement = activity.phase === 'ready' ? activity.partial || activity.unavailable ? 'Output needs attention. Open Output needs attention for recovery.' : 'Prepared output is ready. Open Prepared output for options.' : activity.phase === 'checking' ? 'Checking prepared output.' : activity.phase === 'removing' ? 'Removing prepared output.' : '';
  return <><span role="status" aria-live="polite" className="sr-only">{announcement}</span>{prepared
    ? <Popover><PopoverTrigger asChild><button type="button" className="shrink-0 text-xs underline underline-offset-2">{activity.partial || activity.unavailable ? 'Output needs attention' : 'Prepared output'}</button></PopoverTrigger>
      <PopoverContent align="start" side="top" className="max-w-[calc(100vw-2rem)]">{details}</PopoverContent></Popover>
    : details}</>;
}
