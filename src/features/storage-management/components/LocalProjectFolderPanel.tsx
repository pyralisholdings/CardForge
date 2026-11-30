"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { FolderInput, FolderOpen, HardDriveDownload, Link2Off, Loader2, RefreshCw, Save } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { createDeskReturnHref } from '@/features/app-shell/client/navigation';

import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useToast } from '@/components/ui/use-toast';
import { chooseAdditionalLocalProjectFolder, disconnectLocalProjectFolder, getLocalProjectFolderStatus, listKnownLocalProjectFolders, listLocalProjectFolderContents, LocalFolderOpenedUnlinkedError, LocalFolderReconnectRequired, openProjectFromFolder, openSelectedProjectFromFolder, reconnectAttachedProjectFolder, reconnectKnownLocalProjectFolder, saveCurrentProjectToNewFolder, saveProjectToAttachedFolder, selectPrimaryLocalProjectFolder, type KnownLocalProjectFolder, type LocalFolderReconnectChoice, type LocalProjectFolderBinding, type LocalProjectFolderStatus } from '@/features/project/client/provider-local-folder';
import { StorageFolderFileActions } from './StorageLocationContents';
import { hydrateProjectWorkspaceForScope } from '@/features/project/client/workspace';
import { getScopedProjectStorageNamespace, type ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';

export function LocalProjectFolderPanel({
  canUseProjectFiles,
  embedded = false,
  persistenceScope,
}: {
  canUseProjectFiles: boolean;
  embedded?: boolean;
  persistenceScope: ProjectPersistenceScope;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<LocalProjectFolderStatus | null>(null);
  const [folders, setFolders] = useState<KnownLocalProjectFolder[]>([]);
  const [viewedFolder, setViewedFolder] = useState<KnownLocalProjectFolder | null>(null);
  const viewedFolderRef = useRef<LocalProjectFolderBinding | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [contents, setContents] = useState<Array<{ name: string; kind: 'file' | 'directory'; setNames?: string[]; lastKnownSetName?: string }> | null>(null);
  const [contentsError, setContentsError] = useState<string | null>(null);
  const [reconnectChoice, setReconnectChoice] = useState<{ binding: LocalProjectFolderBinding; choice: LocalFolderReconnectChoice } | null>(null);
  const refreshEpoch = useRef(0);
  useEffect(() => () => { refreshEpoch.current += 1; }, [persistenceScope]);
  useEffect(() => { setReconnectChoice(null); }, [persistenceScope]);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    void hydrateProjectWorkspaceForScope(persistenceScope)
      .then(() => { if (!cancelled) setReady(true); })
      .catch((error) => {
        if (cancelled) return;
        setReady(true);
        toast({
          title: 'Local workspace unavailable',
          description: error instanceof Error ? error.message : 'CardForge could not prepare this browser workspace.',
          variant: 'destructive',
        });
      });
    return () => { cancelled = true; };
  }, [persistenceScope, toast]);

  const refresh = useCallback(async () => {
    if (!ready) return;
    const epoch = ++refreshEpoch.current;
    try {
      const next = await getLocalProjectFolderStatus();
      const known = await listKnownLocalProjectFolders();
      const matches = viewedFolderRef.current ? await Promise.all(known.map((folder) => folder.binding.handle.isSameEntry(viewedFolderRef.current!.handle))) : [];
      const viewed = known[matches.findIndex(Boolean)] ?? known.find((folder) => folder.primary) ?? known[0] ?? null;
      if (epoch !== refreshEpoch.current) return;
      setStatus(next);
      setFolders(known);
      setViewedFolder(viewed);
      viewedFolderRef.current = viewed?.binding ?? null;
      setContents(null);
      setContentsError(null);
      setLoadError(null);
      if (viewed && viewed.readPermission === 'granted') {
        try {
          const entries = await listLocalProjectFolderContents(viewed.binding);
          if (epoch === refreshEpoch.current) setContents(entries);
        } catch (error) {
          if (epoch === refreshEpoch.current) setContentsError(error instanceof Error ? error.message : 'Folder contents are unavailable.');
        }
      }
    } catch (error) {
      if (epoch === refreshEpoch.current) setLoadError(error instanceof Error ? error.message : 'Saved folder locations are unavailable.');
    }
  }, [ready]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = useCallback(async (action: string, execute: () => Promise<void>) => {
    if (!canUseProjectFiles) {
      toast({
        title: 'Portable projects are unavailable',
        description: 'Refresh and try again. Your current work remains unchanged.',
      });
      return;
    }
    setBusyAction(action);
    try {
      await execute();
      await refresh();
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (error instanceof LocalFolderOpenedUnlinkedError) {
        if (getScopedProjectStorageNamespace('project-assets') !== error.namespace) {
          toast({ title: 'Browser account changed', description: 'The opened work remains with the previous browser account. Return to that account to review its location.', variant: 'destructive' });
          return;
        }
        toast({ title: 'Work opened in browser storage', description: error.message, variant: 'destructive' });
        router.push(createDeskReturnHref(`set:${error.workId}`));
        return;
      }
      toast({
        title: 'Project folder action failed',
        description: error instanceof Error ? error.message : 'CardForge could not complete that project-folder action.',
        variant: 'destructive',
      });
    } finally {
      setBusyAction(null);
    }
  }, [canUseProjectFiles, refresh, router, toast]);

  if (!ready) {
    return <p className="mt-3 flex items-center gap-2 text-sm text-[var(--cf-text-muted)]"><Loader2 className="h-4 w-4 animate-spin" /> Preparing local project storage…</p>;
  }

  if (loadError) return <div role="alert" className="space-y-3 py-3">
    <p>{loadError}</p>
    <Button type="button" variant="outline" onClick={() => void refresh()}>Try again</Button>
    <Button type="button" variant="outline" disabled={Boolean(busyAction) || !canUseProjectFiles} onClick={() => void run('open', async () => {
      const opened = await openProjectFromFolder();
      router.push(opened.workId ? createDeskReturnHref(`set:${opened.workId}`) : '/account');
    })}>Open project folder</Button>
  </div>;

  if (status && !status.supported) {
    return (
      <div className="mt-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] p-3">
        <p className="text-sm font-semibold text-[var(--cf-text-strong)]">Direct folders are not supported by this browser</p>
        <p className="mt-1 text-xs leading-5 text-[var(--cf-text-muted)]">
          CardForge still keeps the browser workspace and portable .cardforge downloads. Direct folder access appears only where the browser supports the File System Access picker.
        </p>
      </div>
    );
  }

  const binding = status?.binding ?? null;
  const scopeUnverified = Boolean(binding && !binding.folderOnly && !binding.workId && binding.packageScope !== 'workspace');
  const permission = status?.permission ?? 'prompt';
  const readPermission = status?.readPermission ?? 'prompt';
  const viewed = viewedFolder?.binding ?? null;

  return (
    <div className={embedded ? 'py-1' : 'mt-3 border border-[var(--cf-border-subtle)] bg-[var(--cf-surface)] p-3'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        {!embedded ? (
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-[var(--cf-text-strong)]">
              <FolderOpen className="h-4 w-4 text-[var(--cf-accent-strong)]" /> Local project folder
            </p>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-[var(--cf-text-muted)]">
              Store individual .cardforge Sets and workspace backups in a folder you choose. The browser workspace remains a recovery copy; CardForge never receives the folder path or gains access without browser permission.
            </p>
          </div>
        ) : <span className="text-xs text-[var(--cf-text-muted)]">Choose a connected folder to see its Sets, or connect another folder.</span>}
        <Button type="button" size="sm" variant="ghost" onClick={() => void refresh()} disabled={Boolean(busyAction)}>
          <RefreshCw className="mr-2 h-4 w-4" /> Refresh
        </Button>
      </div>

      <div className="mt-3 space-y-2" aria-label="Connected local folders">
        {folders.map((folder, index) => <div key={folder.binding.localFolderId ?? `${folder.binding.folderName}-${index}`} className="flex flex-wrap items-center gap-2 border border-[var(--cf-border-subtle)] p-2">
          <Button type="button" variant="ghost" aria-pressed={viewedFolder === folder} onClick={() => { viewedFolderRef.current = folder.binding; void refresh(); }}>{folder.binding.folderName}{folder.primary ? ' · Primary' : folder.connected ? '' : ' · Disconnected'}</Button>
          {!folder.connected || folder.readPermission !== 'granted' ? <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => void run('reconnect-known', async () => { await reconnectKnownLocalProjectFolder(folder.binding, 'read'); viewedFolderRef.current = folder.binding; })}>Reconnect {folder.binding.folderName}</Button> : !folder.primary ? <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAction)} onClick={() => void run('primary', async () => { await selectPrimaryLocalProjectFolder(folder.binding); viewedFolderRef.current = folder.binding; })}>Make primary</Button> : null}
        </div>)}
        <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAction) || !canUseProjectFiles} onClick={() => void run('add-folder', async () => { const chosen = await chooseAdditionalLocalProjectFolder(); viewedFolderRef.current = chosen; })}>Add folder</Button>
      </div>

      {binding ? (
        <div className="mt-3 rounded border border-[var(--cf-border)] bg-[var(--cf-surface-inset)] p-3 text-xs text-[var(--cf-text-muted)]">
          <p><span className="font-semibold text-[var(--cf-text-strong)]">Primary: {binding.folderName}</span> · {permission === 'granted' ? 'read/write permission active' : readPermission === 'granted' ? 'read access active · allow saving to write' : 'permission required to reopen or save'}</p>
          {!binding.folderOnly ? <p className="mt-1">Last project revision: {binding.sourceRevision ? binding.sourceRevision.slice(0, 12) : 'unknown'}{binding.lastSavedAt ? ` · saved ${new Date(binding.lastSavedAt).toLocaleString()}` : ''}</p> : null}
        </div>
      ) : null}

      {viewed ? <section className="mt-4 space-y-2" aria-label="Local project folder contents">
        <h3 className="font-semibold">In “{viewed.folderName}”</h3>
        <p className="text-xs">The browser provides the folder name, not its full filesystem path. Set names come from each package manifest; artwork is verified when opened.</p>
        {viewedFolder?.readPermission !== 'granted' ? <p role="status">Reconnect this folder to see its contents.</p> : contentsError ? <p role="alert">{contentsError}</p> : contents === null ? <p role="status">Loading folder contents…</p> : contents.length ? contents.map((entry) => <div key={`${entry.kind}:${entry.name}`} className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cf-border-subtle)] p-2 text-sm"><span className="break-words">{entry.setNames ? <>{entry.setNames.length ? entry.setNames.join(', ') : 'Project without Sets'} <span className="text-xs">({entry.name})</span></> : entry.lastKnownSetName ? <>{entry.lastKnownSetName} · last known Set name <span className="text-xs">({entry.name})</span></> : <>{entry.name} · {entry.kind === 'directory' ? 'Folder' : 'File'}</>}</span>{entry.kind === 'file' && entry.name.toLowerCase().endsWith('.cardforge') ? <StorageFolderFileActions folder={viewed} fileName={entry.name} /> : null}{viewedFolder?.connected && viewed && entry.kind === 'file' && entry.name.toLowerCase().endsWith('.cardforge') ? <Button type="button" size="sm" variant="outline" aria-label={`Open ${entry.name}`} disabled={Boolean(busyAction) || !canUseProjectFiles} onClick={() => void run(`open:${entry.name}`, async () => {
          try {
            const opened = await openSelectedProjectFromFolder(viewed, entry.name);
            toast({ title: 'Folder file opened', description: `Opened “${entry.name}”.` });
            router.push(opened.workId ? createDeskReturnHref(`set:${opened.workId}`) : '/account');
          } catch (error) {
            if (error instanceof LocalFolderReconnectRequired) {
              if (getScopedProjectStorageNamespace('project-assets') !== error.choice.namespace) throw new Error('The browser account changed. Open the folder again in the current account.');
              setReconnectChoice({ binding: viewed, choice: error.choice }); return;
            }
            throw error;
          }
        })}>Open</Button> : null}</div>) : <p>No CardForge project files found in this folder.</p>}
      </section> : null}

      <AlertDialog open={Boolean(reconnectChoice)} onOpenChange={(open) => { if (!open) setReconnectChoice(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reconnect this Set?</AlertDialogTitle>
            <AlertDialogDescription>{reconnectChoice ? `“${reconnectChoice.choice.fileName}” contains the same Set as “${reconnectChoice.choice.workName}”, whose earlier file “${reconnectChoice.choice.previousFileName}” is missing. ${reconnectChoice.choice.previousRevision !== reconnectChoice.choice.sourceRevision ? 'This file also changed since the saved link. Open an independent copy to compare; the existing Set stays unchanged.' : 'If you renamed that file, reconnect the existing Set. If this is another file, open an independent copy.'} Neither choice deletes a file.` : ''}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(busyAction)}>Cancel</AlertDialogCancel>
            {(['copy', 'reconnect'] as const).map((action) => <Button key={action} type="button" variant={action === 'copy' ? 'outline' : 'default'} disabled={Boolean(busyAction) || (action === 'reconnect' && reconnectChoice?.choice.previousRevision !== reconnectChoice?.choice.sourceRevision)} onClick={() => {
              const selected = reconnectChoice;
              if (!selected) return;
              setReconnectChoice(null);
              void run(`open:${selected.choice.fileName}`, async () => {
                const opened = await openSelectedProjectFromFolder(selected.binding, selected.choice.fileName, { choice: selected.choice, action });
                toast({ title: action === 'reconnect' ? 'Set reconnected' : 'Independent copy opened', description: `Opened “${selected.choice.fileName}”.` });
                router.push(opened.workId ? createDeskReturnHref(`set:${opened.workId}`) : '/account');
              });
            }}>{action === 'reconnect' ? 'Reconnect existing Set' : 'Open independent copy'}</Button>)}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="mt-3 flex flex-wrap gap-2">
        {!binding ? (
          <details className="w-full space-y-2">
            <summary className="cursor-pointer text-sm font-medium">Workspace backup and recovery</summary>
            <p className="text-xs text-[var(--cf-text-muted)]">Save the whole browser workspace as a backup, or open an existing project or backup from a folder.</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(busyAction) || !canUseProjectFiles}
              onClick={() => void run('save-new', async () => {
                const next = await saveCurrentProjectToNewFolder();
                toast({ title: 'Project folder attached', description: `Saved the current project in “${next.folderName}”.` });
              })}
            >
              {busyAction === 'save-new' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <HardDriveDownload className="mr-2 h-4 w-4" />}
              Save workspace backup to folder
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={Boolean(busyAction) || !canUseProjectFiles}
              onClick={() => void run('open', async () => {
                const next = await openProjectFromFolder();
                toast({ title: next.folderOnly ? 'Folder connected' : 'Project folder opened', description: next.folderOnly ? 'Choose a CardForge file in this folder to open.' : `Loaded “${next.folderName}” into the local CardForge workspace.` });
                if (!next.folderOnly) router.push(next.workId ? createDeskReturnHref(`set:${next.workId}`) : '/account');
              })}
            >
              {busyAction === 'open' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <FolderInput className="mr-2 h-4 w-4" />}
              Open saved project or backup
            </Button>
          </details>
        ) : (
          <>
            {scopeUnverified ? <div className="w-full space-y-2 text-sm">
              <p>Reopen this folder to verify its saved Set or workspace scope before updating it.</p>
              <Button type="button" size="sm" variant="outline" disabled={Boolean(busyAction) || !canUseProjectFiles} onClick={() => void run('open', async () => {
                const opened = await openProjectFromFolder();
                router.push(opened.workId ? createDeskReturnHref(`set:${opened.workId}`) : '/account');
              })}>Reopen project folder</Button>
            </div> : null}
            {binding.folderOnly ? <p className="text-sm">Choose a CardForge file above to open it.</p> : !binding.workId ? <details className="w-full space-y-2"><summary className="cursor-pointer text-sm font-medium">Workspace backup and recovery</summary><Button
              type="button"
              size="sm"
              disabled={Boolean(busyAction) || !canUseProjectFiles || permission !== 'granted' || scopeUnverified}
              onClick={() => void run('save', async () => {
                const next = await saveProjectToAttachedFolder();
                toast({ title: 'Project folder saved', description: `Wrote revision ${next.sourceRevision?.slice(0, 12) ?? 'current'} to “${next.folderName}”.` });
              })}
            >
              {busyAction === 'save' ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
              {scopeUnverified ? 'Reopen before saving' : 'Save workspace backup'}
            </Button></details> : <p className="text-sm text-[var(--cf-text-muted)]">Save this Set from Desk or Library.</p>}
            {permission !== 'granted' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={Boolean(busyAction) || !canUseProjectFiles}
                onClick={() => void run('reconnect', async () => {
                  await reconnectAttachedProjectFolder(binding.handle);
                  toast({ title: 'Folder access confirmed', description: 'Write permission was granted. Choose Open saved Set when you want to load the file.' });
                })}
              >
                <FolderOpen className="mr-2 h-4 w-4" /> {readPermission === 'granted' ? 'Allow folder saving' : 'Reconnect folder'}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={Boolean(busyAction)}
              onClick={() => void run('disconnect', async () => {
                await disconnectLocalProjectFolder(binding);
                toast({ title: 'Folder disconnected', description: 'Its Set links are paused until you reconnect this folder. The files and browser work remain unchanged.' });
              })}
            >
              <Link2Off className="mr-2 h-4 w-4" /> Disconnect
            </Button>
          </>
        )}
      </div>

      {!canUseProjectFiles ? (
        <p className="mt-3 text-xs leading-5 text-[var(--cf-text-subtle)]">Portable .cardforge files and direct project-folder storage are temporarily unavailable. Browser-local work remains unchanged.</p>
      ) : null}
    </div>
  );
}
