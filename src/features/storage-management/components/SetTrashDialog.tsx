"use client";

import { useRef, useState } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { useToast } from '@/components/ui/use-toast';
import { ToastAction } from '@/components/ui/toast';
import { getProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { reconnectKnownLocalProjectFolder } from '@/features/project/client/provider-local-folder';
import type { AccountLibraryItem } from '../model/accountLibrary';
import { executeSetTrashCopies, getSetTrashTargets, type SetTrashTarget } from '../lib/setTrashLifecycle';

/** One selected-Set lifecycle; the device and Drive owners perform their own operations. */
export function SetTrashDialog({ item, canUseDrive, canUseFolder, onClose, onCompleted }: {
  item: AccountLibraryItem;
  canUseDrive: boolean;
  canUseFolder: boolean;
  onClose: () => void;
  onCompleted: (target: SetTrashTarget) => void;
}) {
  const { toast } = useToast();
  const scope = useRef(getProjectPersistenceScope());
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [folderReconnected, setFolderReconnected] = useState(false);
  const reconnectedFolder = folderReconnected && item.references.localFolderCopy ? (() => {
    const { disconnected: _disconnected, ...folder } = item.references.localFolderCopy;
    return { ...folder, permission: 'granted' as const, writePermission: 'granted' as const };
  })() : null;
  const effectiveItem = reconnectedFolder ? { ...item, references: { ...item.references, localFolderCopy: reconnectedFolder } } : item;
  const { hasDevice, hasDrive, driveReady, hasFolder, folderReady } = getSetTrashTargets(effectiveItem, canUseDrive, canUseFolder);
  const copyCount = Number(hasDevice) + Number(hasDrive) + Number(hasFolder);
  const [targets, setTargets] = useState<SetTrashTarget[]>(copyCount > 1 ? [] : hasDevice ? ['device'] : hasDrive && driveReady ? ['drive'] : hasFolder && folderReady ? ['folder'] : []);

  const confirm = async () => {
    if (!targets.length || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const outcome = await executeSetTrashCopies({ item: effectiveItem, targets, canUseDrive, canUseFolder, scope: scope.current });
    // Completion and UI refresh cannot turn a confirmed provider operation into failure.
    let refreshFailed = false;
    for (const target of outcome.removed) {
      try { onCompleted(target); } catch { refreshFailed = true; }
    }
    const label = (target: SetTrashTarget) => target === 'device' ? 'Browser copy' : target === 'drive' ? 'Google Drive file' : 'Local-folder file';
    const removed = outcome.removed.map(label);
    const failures = outcome.failed.map(({ target, message }) => `${label(target)} needs review: ${message}`);
    const retained: string[] = ([hasDevice && 'device', hasDrive && 'drive', hasFolder && 'folder'] as Array<SetTrashTarget | false>)
      .filter((target): target is SetTrashTarget => Boolean(target) && !targets.includes(target as SetTrashTarget))
      .map(label);
    const reconnect = outcome.failed.some((failure) => failure.recovery === 'reconnect-folder') ? item.references.localFolderCopy : undefined;
    toast({
      title: failures.length ? 'Some copies need attention' : 'Selected copies removed',
      description: [removed.length ? `${removed.join(' and ')} removed.` : '', ...failures, retained.length ? `${retained.join(' and ')} kept.` : '', refreshFailed ? 'Reload to refresh the view.' : ''].filter(Boolean).join(' '),
      ...(reconnect ? { action: <ToastAction altText="Reconnect folder" onClick={() => {
        if (getProjectPersistenceScope() !== scope.current) return;
        void reconnectKnownLocalProjectFolder(reconnect).then(() => toast({ title: 'Folder reconnected', description: 'Open Trash again to choose the remaining copies.' })).catch((error: unknown) => toast({ title: 'Folder still needs attention', description: error instanceof Error ? error.message : 'Check the folder before trying again.', variant: 'destructive' }));
      }}>Reconnect</ToastAction> } : {}),
      ...(failures.length ? { variant: 'destructive' as const } : {}),
    });
    onClose();
  };

  return <AlertDialog open onOpenChange={(open) => { if (!open && !busyRef.current) onClose(); }}>
    <AlertDialogContent className="border-[var(--cf-border-strong)] bg-[var(--cf-surface)] text-[var(--cf-text)]">
      <AlertDialogHeader><AlertDialogTitle>Trash “{item.name}”?</AlertDialogTitle><AlertDialogDescription>
        Choose exactly which copies to remove. Unchecked copies and shared Library content stay.
      </AlertDialogDescription></AlertDialogHeader>
      <fieldset className="space-y-3"><legend className="font-medium">Copies to remove</legend>
        {hasDevice ? <label className="flex items-start gap-2"><input type="checkbox" checked={targets.includes('device')} onChange={(event) => { const checked = event.target.checked; setTargets((current) => checked ? [...current, 'device'] : current.filter((target) => target !== 'device')); }} disabled={busy} /><span>Browser storage: “{item.name}” — its local cards and Set-owned Templates will be permanently deleted.</span></label> : null}
        {hasDrive ? <label className="flex items-start gap-2"><input type="checkbox" checked={targets.includes('drive')} onChange={(event) => { const checked = event.target.checked; setTargets((current) => checked ? [...current, 'drive'] : current.filter((target) => target !== 'drive')); }} disabled={busy || !driveReady} /><span>Google Drive: “{item.references.driveFileName ?? item.name}” — moves the file to Drive Trash.{!driveReady ? ' Refresh or reconnect Drive to confirm access and revisions.' : ''}</span></label> : null}
        {hasFolder ? <label className="flex items-start gap-2"><input type="checkbox" checked={targets.includes('folder')} onChange={(event) => { const checked = event.target.checked; setTargets((current) => checked ? [...current, 'folder'] : current.filter((target) => target !== 'folder')); }} disabled={busy || !folderReady} /><span>Local folder: “{item.references.localFolderCopy?.fileName ?? 'project.cardforge'}” in “{item.references.localFolderCopy?.folderName ?? 'the saved folder'}” — permanently deletes this file.{!folderReady ? canUseFolder ? ' Reconnect the folder or review the file before deleting.' : ' Folder actions are unavailable.' : ''}</span></label> : null}
      </fieldset>
      {hasFolder && canUseFolder && !folderReady && item.references.localFolderCopy && item.references.localFolderCopy.writePermission !== 'granted' ? <button type="button" disabled={busy} onClick={() => {
        const folder = item.references.localFolderCopy;
        if (!folder || getProjectPersistenceScope() !== scope.current) return;
        busyRef.current = true; setBusy(true);
        void reconnectKnownLocalProjectFolder(folder).then(() => setFolderReconnected(true)).catch((error: unknown) => toast({ title: 'Folder still needs attention', description: error instanceof Error ? error.message : 'The copies were left unchanged.', variant: 'destructive' })).finally(() => { busyRef.current = false; setBusy(false); });
      }}>Reconnect folder</button> : null}
      <AlertDialogFooter><AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel><AlertDialogAction disabled={busy || !targets.length || (targets.includes('drive') && !driveReady) || (targets.includes('folder') && !folderReady)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(event) => { event.preventDefault(); void confirm(); }}>Delete selected copies</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
