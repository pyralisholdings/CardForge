"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, FolderOpen, HardDrive, Loader2, MoveRight } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { ApiClientError } from '@/infrastructure/http/clientResponses';

import {
  copyGoogleDriveProjectToBrowser,
  GoogleDriveSaveLinkageError,
  saveCardSetToGoogleDrive,
} from '../client/googleDriveProjectTransfer';
import { finishVerifiedFolderMove, finishLocalFolderToFolderMove, getLocalProjectWorkBinding, keepBothFolderCopies, listKnownLocalProjectFolders, LocalFolderPermissionRequired, LocalFolderRevisionConflict, LocalFolderSavedSourceRetainedError, LocalFolderToFolderMovePending, reconnectKnownLocalProjectFolder, saveCardSetToAttachedFolder, saveCardSetToNewFolder, transferCardSetToKnownFolder, type LocalProjectFolderBinding, type KnownLocalProjectFolder } from '../client/localProjectFolder';
import { readProjectPreference, writeProjectPreference } from '../persistence/preferences';
import { useProjectStore } from '../store/workspaceStore';
import { getProjectPersistenceScope } from '../persistence/projectPersistenceScope';
import { removeDeviceWorkAfterVerifiedCopy } from '../client/workLocationTransfer';
import {
  canMoveWork,
  canTransferWork,
  DEFAULT_WORK_LOCATION_PREFERENCE,
  getWorkLocationCapabilities,
  normalizeDefaultWorkLocation,
  type WorkLocationId,
} from '../model/workLocations';
import styles from './ProjectWorkLocationDialog.module.css';
import { FolderSaveConflictChoices } from './FolderSaveConflictChoices';

export interface ProjectWorkLocationTarget {
  name: string;
  locations: WorkLocationId[];
  localSetId?: string;
  driveFileId?: string;
  driveAccountId?: string;
  driveProviderRevision?: string;
  driveProjectRevision?: string;
}

export interface ProjectWorkLocationContextProps {
  isSignedIn: boolean;
  canUseProjectFiles: boolean;
  driveConnected: boolean;
  localFolderSupported: boolean;
}

import type { ProjectDocumentV1 } from '../model/projectDocument';

interface ProjectWorkLocationDialogProps extends ProjectWorkLocationContextProps {
  target: ProjectWorkLocationTarget | null;
  driveConflictMessage?: string | null;
  driveAvailabilityMessage?: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
  renderThumbnail?: (document: ProjectDocumentV1) => Promise<string | null>;
  strictMoveDestination?: boolean;
  pinPresentedLocations?: boolean;
  expectedDriveDestination?: { accountId: string; folderId: string };
  expectedFolderBinding?: LocalProjectFolderBinding | null;
  onMoved?: (setId: string) => void;
  returnFocus?: HTMLElement | null;
}

const locationIcon = {
  device: HardDrive,
  'google-drive': Cloud,
  'local-folder': FolderOpen,
} as const;

const useDefaultWorkLocation = (capabilities: ReturnType<typeof getWorkLocationCapabilities>) => {
  const { toast } = useToast();
  const [defaultLocation, setDefaultLocation] = useState<WorkLocationId>('device');
  useEffect(() => {
    let cancelled = false;
    void readProjectPreference<unknown>(DEFAULT_WORK_LOCATION_PREFERENCE)
      .then((value) => {
        if (!cancelled) setDefaultLocation(normalizeDefaultWorkLocation(value, capabilities));
      })
      .catch(() => {
        if (!cancelled) toast({
          title: 'Default location is unavailable',
          description: 'CardForge could not read this browser preference. Browser storage remains the safe default.',
          variant: 'destructive',
        });
      });
    return () => { cancelled = true; };
  }, [capabilities, toast]);

  const changeDefault = async (value: WorkLocationId) => {
    const previous = defaultLocation;
    setDefaultLocation(value);
    try {
      await writeProjectPreference(DEFAULT_WORK_LOCATION_PREFERENCE, value);
    } catch {
      setDefaultLocation(previous);
      toast({
        title: 'Default location was not changed',
        description: 'This browser did not save the preference. Your previous default remains active.',
        variant: 'destructive',
      });
    }
  };
  return { defaultLocation, changeDefault };
};

export function DefaultWorkLocationControl({ isSignedIn, canUseProjectFiles, driveConnected, localFolderSupported }: ProjectWorkLocationContextProps) {
  const capabilities = useMemo(() => getWorkLocationCapabilities({ signedIn: isSignedIn, canUseProjectFiles, driveConnected, localFolderSupported }), [canUseProjectFiles, driveConnected, isSignedIn, localFolderSupported]);
  const { defaultLocation, changeDefault } = useDefaultWorkLocation(capabilities);
  return <div className={styles.locationPreference}>
    <div><strong>Preferred save destination</strong><span>Shown first when choosing where to save a Set. Existing attachments keep their destination.</span></div>
    <Select value={defaultLocation} onValueChange={(value) => { void changeDefault(value as WorkLocationId); }}>
      <SelectTrigger aria-label="Preferred save destination" className={styles.defaultSelect}><span>{capabilities.find((capability) => capability.id === defaultLocation)?.label ?? 'Browser storage'}</span></SelectTrigger>
      <SelectContent>{capabilities.map((capability) => <SelectItem key={capability.id} value={capability.id} disabled={!capability.available || !capability.create}>{capability.label}</SelectItem>)}</SelectContent>
    </Select>
  </div>;
}

export function ProjectWorkLocationDialog({
  target,
  driveConflictMessage = null,
  driveAvailabilityMessage = null,
  open,
  onOpenChange,
  isSignedIn,
  canUseProjectFiles,
  driveConnected,
  localFolderSupported,
  onChanged,
  renderThumbnail,
  strictMoveDestination = false,
  pinPresentedLocations = false,
  expectedDriveDestination,
  expectedFolderBinding,
  onMoved,
  returnFocus,
}: ProjectWorkLocationDialogProps) {
  const { toast } = useToast();
  const presentedSession = useRef({ open: false, setId: undefined as string | undefined, scope: getProjectPersistenceScope() });
  if (open && (!presentedSession.current.open || presentedSession.current.setId !== target?.localSetId)) presentedSession.current = { open: true, setId: target?.localSetId, scope: getProjectPersistenceScope() };
  else if (!open) presentedSession.current.open = false;
  const reconnectPresentedFolder = (binding: LocalProjectFolderBinding) => {
    if (getProjectPersistenceScope() !== presentedSession.current.scope) return Promise.reject(new Error('The account changed. Reopen Locations in the intended account.'));
    return reconnectKnownLocalProjectFolder(binding);
  };
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [driveConflict, setDriveConflict] = useState<string | null>(driveConflictMessage);
  const [folderConflict, setFolderConflict] = useState<LocalFolderRevisionConflict | null>(null);
  const [retainedFolderMove, setRetainedFolderMove] = useState<{ saved: LocalProjectFolderBinding; previous?: LocalProjectFolderBinding | null; expectedState: ReturnType<typeof useProjectStore.getState>; scope: ReturnType<typeof getProjectPersistenceScope>; requireSelected: boolean } | null>(null);
  const [folderNeedsReconnect, setFolderNeedsReconnect] = useState(false);
  const [presentedFolder, setPresentedFolder] = useState<{ setId: string; scope: string; binding: LocalProjectFolderBinding | null } | null>(null);
  const [knownFolders, setKnownFolders] = useState<Array<KnownLocalProjectFolder & { current: boolean }>>([]);
  const [folderListError, setFolderListError] = useState<string | null>(null);
  const [folderEpoch, setFolderEpoch] = useState(0);
  useEffect(() => {
    let active = true;
    const setId = target?.localSetId;
    const scope = getProjectPersistenceScope();
    setPresentedFolder(null);
    if (open && setId && !strictMoveDestination) {
      void getLocalProjectWorkBinding(setId).then((binding) => {
        if (active && scope === getProjectPersistenceScope()) setPresentedFolder({ setId, scope, binding });
      }).catch(() => { if (active) setPresentedFolder({ setId, scope, binding: null }); });
    }
    return () => { active = false; };
  }, [open, strictMoveDestination, target?.localSetId]);
  useEffect(() => { setDriveConflict(driveConflictMessage); }, [driveConflictMessage, target?.localSetId]);
  useEffect(() => {
    if (!open || !target?.localSetId || !localFolderSupported) { setKnownFolders([]); return; }
    let active = true;
    const scope = getProjectPersistenceScope();
    void Promise.all([listKnownLocalProjectFolders(), getLocalProjectWorkBinding(target.localSetId)]).then(async ([folders, binding]) => {
      const rows = await Promise.all(folders.map(async (folder) => ({ ...folder, current: Boolean(binding && await folder.binding.handle.isSameEntry(binding.handle)) })));
      if (active && scope === getProjectPersistenceScope()) { setKnownFolders(rows); setFolderListError(null); setPresentedFolder({ setId: target.localSetId!, scope, binding }); }
    }).catch((error: unknown) => { if (active) setFolderListError(error instanceof Error ? error.message : 'The connected folders could not be read.'); });
    return () => { active = false; };
  }, [open, target?.localSetId, localFolderSupported, folderEpoch]);
  useEffect(() => { setRetainedFolderMove(null); setFolderNeedsReconnect(false); }, [open, target?.localSetId]);
  const capabilities = useMemo(() => getWorkLocationCapabilities({
    signedIn: isSignedIn,
    canUseProjectFiles,
    driveConnected,
    localFolderSupported,
  }), [canUseProjectFiles, driveConnected, isSignedIn, localFolderSupported]);
  const { defaultLocation, changeDefault } = useDefaultWorkLocation(capabilities);
  const orderedCapabilities = useMemo(() => capabilities.toSorted((left, right) => (
    Number(target?.locations.includes(right.id) ?? false) - Number(target?.locations.includes(left.id) ?? false)
    || Number(right.id === defaultLocation) - Number(left.id === defaultLocation)
  )), [capabilities, defaultLocation, target]);
  const source = target?.localSetId ? 'device' : target?.locations[0] ?? null;

  const transfer = async (destination: WorkLocationId, move: boolean, asNew = false) => {
    if (!target || !source) return;
    if (getProjectPersistenceScope() !== presentedSession.current.scope) { toast({ title: 'Account changed', description: 'Reopen the Set location in the intended account. No copy was changed.', variant: 'destructive' }); return; }
    const actionKey = `${destination}:${asNew ? 'save-new' : move ? 'move' : 'copy'}`;
    const expectedState = useProjectStore.getState();
    const scope = getProjectPersistenceScope();
    const saveLinkedLocation = source === 'device' && target.locations.includes(destination);
    let destinationCreated = false;
    let folderReceipt: LocalProjectFolderBinding | undefined;
    let sourceReceiptKnown = false;
    let sourceRemoved = false;
    setDriveConflict(null);
    setBusyAction(actionKey);
    try {
      if (source === 'device' && target.localSetId) {
        if (destination === 'google-drive') {
          const exactDrive = target.driveFileId && target.driveAccountId && target.driveProviderRevision && target.driveProjectRevision
            ? { fileId: target.driveFileId, accountId: target.driveAccountId, providerRevision: target.driveProviderRevision, projectRevision: target.driveProjectRevision }
            : null;
          if (move && strictMoveDestination && !expectedDriveDestination) throw new Error('Refresh the connected Drive account and folder before moving.');
          if (move && strictMoveDestination && target.locations.includes('google-drive') && !exactDrive) throw new Error('Refresh this Drive location before moving; the account or revision is unavailable.');
          if (pinPresentedLocations && saveLinkedLocation && !asNew && !exactDrive) throw new Error('Refresh this Drive copy before saving; its identity or revision is unavailable.');
          await saveCardSetToGoogleDrive({ setId: target.localSetId, name: target.name, asNew, renderThumbnail,
            ...(move && strictMoveDestination ? { expectedBinding: exactDrive, expectedDestination: expectedDriveDestination } : pinPresentedLocations && saveLinkedLocation && !asNew ? { expectedBinding: exactDrive } : {}) });
        } else if (destination === 'local-folder') {
          const shownBinding = strictMoveDestination || (pinPresentedLocations && saveLinkedLocation) ? expectedFolderBinding : presentedFolder?.setId === target.localSetId && presentedFolder.scope === scope ? presentedFolder.binding : null;
          if ((strictMoveDestination || target.locations.includes('local-folder')) && !shownBinding) throw new Error('The selected folder is unavailable. The device Set remains unchanged.');
          const afterVerified = move ? async () => {
            await removeDeviceWorkAfterVerifiedCopy({ setId: target.localSetId!, expectedState, scope });
            sourceRemoved = true;
          } : undefined;
          if (strictMoveDestination && shownBinding && !target.locations.includes('local-folder')) {
            folderReceipt = await saveCardSetToNewFolder({ setId: target.localSetId }, { selectedFolder: shownBinding, requireUnlinked: true, afterVerified });
          } else {
            const targetBinding = strictMoveDestination ? await getLocalProjectWorkBinding(target.localSetId) : shownBinding;
            if (strictMoveDestination && (!targetBinding || !shownBinding || !await targetBinding.handle.isSameEntry(shownBinding.handle))) throw new Error('This Set is linked to a different folder. The device Set remains unchanged.');
            folderReceipt = await saveCardSetToAttachedFolder(target.localSetId, targetBinding ?? undefined, {
              asNew, requireSelected: strictMoveDestination, ...(afterVerified ? { afterVerified } : {}),
            });
          }
        } else {
          throw new Error('This Set already lives on this device.');
        }
        destinationCreated = true;
        if (move && !sourceRemoved) {
          await removeDeviceWorkAfterVerifiedCopy({ setId: target.localSetId, expectedState, scope });
          sourceRemoved = true;
          try { onMoved?.(target.localSetId); } catch {
            toast({ title: 'Set moved', description: 'The move completed, but the view could not refresh. Reload before another action.' });
          }
        }
        if (move && sourceRemoved && destination === 'local-folder') {
          try { onMoved?.(target.localSetId); } catch { toast({ title: 'Set moved', description: 'The move completed, but the view could not refresh. Reload before another action.' }); }
        }
      } else if (source === 'google-drive' && destination === 'device' && target.driveFileId) {
        if (move) throw new Error('Copy this document to the device, then manage the original in Drive. Automatic Drive source removal is unavailable.');
        await copyGoogleDriveProjectToBrowser({ fileId: target.driveFileId, name: target.name });
        destinationCreated = true;
      } else {
        throw new Error('Open this source on the device before sending it to that location.');
      }
      setFolderConflict(null);
      toast({
        title: asNew ? `New ${destination === 'local-folder' ? 'folder' : 'Drive'} copy saved` : move ? 'Set moved' : saveLinkedLocation ? 'Set saved' : 'Set copied',
        description: asNew
          ? destination === 'local-folder'
            ? `Saved ${folderReceipt?.fileName ?? 'a new file'} in ${folderReceipt?.folderName ?? 'the folder'}. The previous file remains there; use Open a Set file to open it.`
            : `${target.name} now has a separate Google Drive copy. The existing copy was left unchanged.`
          : move
          ? `${target.name} was verified at ${capabilities.find((capability) => capability.id === destination)?.label} before the source copy was removed.`
          : saveLinkedLocation
          ? `${target.name} was saved to ${capabilities.find((capability) => capability.id === destination)?.label}.`
          : `${target.name} is now available at ${capabilities.find((capability) => capability.id === destination)?.label}.`,
      });
      onChanged?.();
      onOpenChange(false);
    } catch (error) {
      if (sourceRemoved) {
        toast({ title: 'Set moved', description: 'The move completed, but the view could not refresh. Reload before another action.' });
        return;
      }
      if (error instanceof LocalFolderRevisionConflict) { setFolderConflict(error); return; }
      if (error instanceof LocalFolderSavedSourceRetainedError) {
        destinationCreated = true;
        if (move && destination === 'local-folder') setRetainedFolderMove({ saved: error.saved, previous: error.previous, expectedState, scope, requireSelected: strictMoveDestination });
      }
      if (error instanceof LocalFolderPermissionRequired) setFolderNeedsReconnect(true);
      if (error instanceof GoogleDriveSaveLinkageError) {
        destinationCreated = true;
        sourceReceiptKnown = true;
      }
      if (error instanceof ApiClientError && error.kind === 'conflict' && destination === 'google-drive' && !asNew) {
        setDriveConflict(error.message);
        return;
      }
      toast({
        title: destinationCreated ? 'Copy saved · source retained' : 'Location change needs review',
        description: `${destinationCreated ? 'The destination copy is confirmed, and the device source was kept. ' : ''}${error instanceof Error ? error.message : 'CardForge could not confirm this location change. Check the destination before repeating the action.'}${sourceReceiptKnown ? ' Use the Drive status on the open Set to repair its browser link without repeating the upload.' : ''}`,
        variant: 'destructive',
      });
      if (destinationCreated) onChanged?.();
    } finally {
      setBusyAction(null);
    }
  };

  const transferToFolder = async (folder: LocalProjectFolderBinding, move: boolean, independentCopy = false) => {
    const setId = target?.localSetId;
    if (!setId || getProjectPersistenceScope() !== presentedSession.current.scope || presentedFolder?.setId !== setId || presentedFolder.scope !== presentedSession.current.scope) return;
    const expectedState = useProjectStore.getState();
    const scope = getProjectPersistenceScope();
    setBusyAction(`folder:${move ? 'move' : 'copy'}`);
    try {
      if (scope !== getProjectPersistenceScope()) throw new Error('The account changed. Reopen the Set location in the intended account.');
      if (strictMoveDestination && move && presentedFolder.binding && await presentedFolder.binding.handle.isSameEntry(folder.handle)) {
        if (scope !== getProjectPersistenceScope()) throw new Error('The account changed. Reopen the Set location in the intended account.');
        const saved = await saveCardSetToAttachedFolder(setId, presentedFolder.binding, { requireSelected: false, afterVerified: () => removeDeviceWorkAfterVerifiedCopy({ setId, expectedState, scope }) });
        try { onMoved?.(setId); } catch { toast({ title: 'Set moved', description: 'The move completed, but the view could not refresh. Reload before another action.' }); }
        toast({ title: 'Set moved', description: `${saved.folderName} has the verified Set; its browser copy was removed.` });
      } else if (presentedFolder.binding || independentCopy) {
        const result = await transferCardSetToKnownFolder(setId, folder, move, presentedFolder.binding, move && strictMoveDestination ? () => removeDeviceWorkAfterVerifiedCopy({ setId, expectedState, scope }) : undefined);
        if (move && strictMoveDestination) { try { onMoved?.(setId); } catch { toast({ title: 'Set moved', description: 'The move completed, but the view could not refresh. Reload before another action.' }); } }
        toast({ title: move ? 'Set moved' : 'Independent folder copy saved', description: move ? strictMoveDestination ? `“${result.destination.fileName}” was saved in ${result.destination.folderName}; existing folder files were kept and the browser copy was removed.` : `“${result.destination.fileName}” was saved in ${result.destination.folderName}; existing files there were kept. ${result.sourceWasMissing ? 'The original file was not found on readback.' : 'The original folder file was removed.'} Browser work remains available.` : `“${result.destination.fileName}” is a separate file in ${result.destination.folderName}. The original and browser work remain unchanged.` });
      } else {
        const saved = await saveCardSetToNewFolder({ setId }, { selectedFolder: folder, requireUnlinked: true, ...(move ? { afterVerified: () => removeDeviceWorkAfterVerifiedCopy({ setId, expectedState, scope }) } : {}) });
        if (move) { try { onMoved?.(setId); } catch { toast({ title: 'Set moved', description: 'The move completed, but the view could not refresh. Reload before another action.' }); } }
        toast({ title: move ? 'Set moved' : 'Folder copy saved', description: `${saved.folderName} has the verified Set${move ? '; its browser copy was removed' : '; browser work remains available'}.` });
      }
      try { onChanged?.(); onOpenChange(false); } catch { toast({ title: 'Folder transfer completed', description: 'The view could not refresh. Reload before another action.' }); }
    } catch (error) {
      if (error instanceof LocalFolderToFolderMovePending) setFolderEpoch((value) => value + 1);
      if (error instanceof LocalFolderSavedSourceRetainedError && move && (!presentedFolder?.binding || strictMoveDestination)) setRetainedFolderMove({ saved: error.saved, previous: error.previous, expectedState, scope, requireSelected: false });
      toast({ title: 'Folder transfer needs attention', description: error instanceof Error ? error.message : 'Review both locations before retrying.', variant: 'destructive' });
      onChanged?.();
    } finally { setBusyAction(null); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={styles.dialog} onCloseAutoFocus={(event) => {
        if (returnFocus?.isConnected && !returnFocus.matches(':disabled')) {
          event.preventDefault();
          returnFocus.focus();
        }
      }}>
        <DialogHeader>
          <DialogTitle className={styles.title}>{strictMoveDestination ? 'Move' : 'Save & move'} {target?.name ?? 'Set'}</DialogTitle>
          <DialogDescription className={styles.description}>
            {strictMoveDestination ? 'Choose a destination for this Set.' : 'Save changes to a linked location, or copy or move the Set to another location.'}
            {' '}A move always writes and verifies the destination first. If verification fails, the source stays unchanged.
            {!strictMoveDestination ? ' Drive documents can be copied here; remove the original separately in Drive when you are ready.' : null}
          </DialogDescription>
        </DialogHeader>

        {driveConflict ? <div className={styles.conflict} role="alert">
          <strong>Drive has a newer revision</strong>
          <span>{driveConflict}</span>
          <span>The existing Drive copy is protected. {strictMoveDestination ? 'Use Save & move from the Set to save a new Drive copy.' : 'Save this browser work as a new Drive document to keep both versions.'}</span>
        </div> : null}

        {driveAvailabilityMessage ? <div className={styles.conflict} role="status">
          <strong>Google Drive needs review</strong>
          <span>{driveAvailabilityMessage}</span>
          <span>This dialog will not treat a failed Drive check as a disconnected account or update the Drive copy until it can be checked.</span>
        </div> : null}

        {folderConflict ? <FolderSaveConflictChoices busy={busyAction !== null} reason={folderConflict.reason} onSaveNew={() => { void transfer('local-folder', false, true); }} onCancel={() => setFolderConflict(null)} /> : null}
        {presentedFolder?.binding?.pendingMove && target?.localSetId ? <div className={styles.conflict} role="status">
          <strong>Folder move needs review</strong>
          <span>“{presentedFolder.binding.fileName}” in “{presentedFolder.binding.folderName}” was verified and remains linked. The original in “{presentedFolder.binding.pendingMove.folderName}” may still be present. Browser work is available.</span>
          {[presentedFolder.binding, presentedFolder.binding.pendingMove].map((folder) => <Button key={folder.folderName + (folder.fileName ?? '')} type="button" variant="outline" disabled={busyAction !== null} onClick={() => {
            setBusyAction('reconnect-folder');
            void reconnectPresentedFolder(folder).then(() => setFolderEpoch((value) => value + 1)).catch((error: unknown) => toast({ title: 'Folder still needs attention', description: error instanceof Error ? error.message : 'Check the folder.', variant: 'destructive' })).finally(() => setBusyAction(null));
          }}>Reconnect {folder.folderName}</Button>)}
          <Button type="button" disabled={busyAction !== null} onClick={() => {
            const setId = target.localSetId!; if (getProjectPersistenceScope() !== presentedSession.current.scope) { toast({ title: 'Account changed', description: 'Reopen the Set location in the intended account.', variant: 'destructive' }); return; } setBusyAction('finish-folder-transfer');
            void finishLocalFolderToFolderMove(setId, presentedFolder.binding!).then((result) => { toast({ title: 'Folder move finished', description: result.sourceWasMissing ? 'The original was not found on readback; the verified destination is linked.' : 'The verified destination is linked and the original file was removed.' }); onChanged?.(); onOpenChange(false); }).catch((error: unknown) => toast({ title: 'Move still needs review', description: error instanceof Error ? error.message : 'Review both folders.', variant: 'destructive' })).finally(() => setBusyAction(null));
          }}>Finish move</Button>
          <Button type="button" variant="outline" disabled={busyAction !== null} onClick={() => {
            const setId = target.localSetId!; if (getProjectPersistenceScope() !== presentedSession.current.scope) { toast({ title: 'Account changed', description: 'Reopen the Set location in the intended account.', variant: 'destructive' }); return; } setBusyAction('keep-folder-copies');
            void keepBothFolderCopies(setId, presentedFolder.binding!).then(() => { toast({ title: 'Both files kept', description: 'The verified destination remains linked; the original file was kept.' }); setFolderEpoch((value) => value + 1); onChanged?.(); }).catch((error: unknown) => toast({ title: 'Copies need review', description: error instanceof Error ? error.message : 'Review both folders.', variant: 'destructive' })).finally(() => setBusyAction(null));
          }}>Keep both</Button>
        </div> : null}
        {retainedFolderMove ? <div className={styles.conflict} role="status">
          <strong>Folder copy saved; browser copy kept</strong>
          <span>“{retainedFolderMove.saved.fileName ?? 'project.cardforge'}” in “{retainedFolderMove.saved.folderName}” was verified. Finish the move only if both copies still match this attempt.</span>
          <Button type="button" disabled={busyAction !== null} onClick={() => {
            const pending = retainedFolderMove;
            setBusyAction('finish-folder-move');
            void (async () => {
              try {
                if (getProjectPersistenceScope() !== pending.scope) throw new Error('The account changed. Return to the original account to review both copies.');
                await finishVerifiedFolderMove(pending.saved, () => removeDeviceWorkAfterVerifiedCopy({ setId: pending.saved.workId!, expectedState: pending.expectedState, scope: pending.scope }), pending.previous, pending.requireSelected);
                setRetainedFolderMove(null);
                try { onMoved?.(pending.saved.workId!); onChanged?.(); } catch { /* The move is already complete. */ }
                toast({ title: 'Set moved', description: 'The folder copy was rechecked and the unchanged browser copy was removed.' });
                onOpenChange(false);
              } catch (error) {
                toast({ title: 'Both copies kept', description: error instanceof Error ? error.message : 'Review the folder copy before trying again.', variant: 'destructive' });
              } finally { setBusyAction(null); }
            })();
          }}>Finish move</Button>
        </div> : null}
        {(folderNeedsReconnect || retainedFolderMove) && (retainedFolderMove?.saved ?? (strictMoveDestination ? expectedFolderBinding : presentedFolder?.binding)) ? <div className={styles.conflict} role="status">
          <span>The browser Set is safe. If the folder needs access, reconnect it before trying again.</span>
          <Button type="button" variant="outline" disabled={busyAction !== null} onClick={() => {
            const binding = retainedFolderMove?.saved ?? (strictMoveDestination ? expectedFolderBinding : presentedFolder?.binding);
            if (!binding) return;
            setBusyAction('reconnect-folder');
            void reconnectPresentedFolder(binding).then(() => { setFolderNeedsReconnect(false); toast({ title: 'Folder reconnected', description: 'Try the same action again.' }); }).catch((error: unknown) => { toast({ title: 'Folder still needs attention', description: error instanceof Error ? error.message : 'The browser Set remains available.', variant: 'destructive' }); }).finally(() => setBusyAction(null));
          }}>Reconnect folder</Button>
        </div> : null}
        <div className={styles.locationList}>
          {orderedCapabilities.map((capability) => {
            const Icon = locationIcon[capability.id];
            const isCurrent = target?.locations.includes(capability.id) ?? false;
            if (capability.id === 'local-folder' && target?.localSetId && knownFolders.length && (!strictMoveDestination || presentedFolder?.setId === target.localSetId)) return knownFolders.map((folder, index) => <div key={folder.binding.localFolderId ?? `${folder.binding.folderName}-${index}`} className={styles.locationRow} data-default={folder.primary}>
              <span className={styles.locationIcon}><FolderOpen aria-hidden="true" /></span>
              <div className={styles.locationCopy}><strong>{folder.binding.folderName}</strong><span>{folder.current ? 'Linked folder' : folder.primary ? 'Default for new saves' : folder.connected ? 'Connected folder' : 'Disconnected'}</span></div>
              <div className={styles.locationActions}>
                {presentedFolder?.setId !== target.localSetId ? <span>Checking Set location…</span> : !folder.connected || folder.readPermission !== 'granted' ? <Button type="button" size="sm" variant="outline" disabled={busyAction !== null} onClick={() => { setBusyAction('reconnect-folder'); void reconnectPresentedFolder(folder.binding).then(() => setFolderEpoch((value) => value + 1)).catch((error: unknown) => toast({ title: 'Folder still needs attention', description: error instanceof Error ? error.message : 'Check the folder.', variant: 'destructive' })).finally(() => setBusyAction(null)); }}>Reconnect</Button> : strictMoveDestination ? <Button type="button" size="sm" variant="outline" disabled={busyAction !== null} onClick={() => void transferToFolder(folder.binding, true)}>Move here</Button> : folder.current ? <Button type="button" size="sm" disabled={busyAction !== null || Boolean(presentedFolder?.binding?.pendingMove)} onClick={() => void transfer('local-folder', false)}>Save changes</Button> : <>{!presentedFolder?.binding ? <Button type="button" size="sm" disabled={busyAction !== null} onClick={() => void transferToFolder(folder.binding, false)}>Save here</Button> : null}<Button type="button" size="sm" disabled={busyAction !== null || Boolean(presentedFolder?.binding?.pendingMove)} onClick={() => void transferToFolder(folder.binding, false, true)}>Copy here</Button><Button type="button" size="sm" variant="outline" disabled={busyAction !== null || Boolean(presentedFolder?.binding?.pendingMove)} onClick={() => void transferToFolder(folder.binding, true)}>Move here</Button><Button type="button" size="sm" variant="ghost" disabled={busyAction !== null} onClick={() => { setBusyAction('reconnect-folder'); void reconnectPresentedFolder(folder.binding).then(() => setFolderEpoch((value) => value + 1)).catch((error: unknown) => toast({ title: 'Folder still needs attention', description: error instanceof Error ? error.message : 'Check the folder.', variant: 'destructive' })).finally(() => setBusyAction(null)); }}>Allow saving</Button></>}
              </div>
            </div>);
            const copyAvailable = Boolean(source && canTransferWork({ source, destination: capability.id, capabilities }))
              && (source === 'device' || capability.id === 'device');
            const moveAvailable = copyAvailable && Boolean(source && canMoveWork({ source, destination: capability.id, capabilities }));
            const driveUpdateBlocked = capability.id === 'google-drive' && (driveConflict !== null || driveAvailabilityMessage !== null);
            return (
              <div key={capability.id} className={styles.locationRow} data-default={defaultLocation === capability.id}>
                <span className={styles.locationIcon}><Icon aria-hidden="true" /></span>
                <div className={styles.locationCopy}>
                  <strong>{capability.label}</strong>
                  <span>{isCurrent ? 'Current copy' : capability.available ? capability.revisionSafe ? 'Revision-safe provider copy' : 'User-owned portable copy' : capability.reason}</span>
                </div>
                <div className={styles.locationActions}>
                  {!strictMoveDestination && copyAvailable ? <Button type="button" size="sm" disabled={busyAction !== null || driveUpdateBlocked} onClick={() => void transfer(capability.id, false)}>{busyAction === `${capability.id}:copy` ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}{isCurrent ? 'Save changes' : 'Copy here'}</Button> : null}
                  {!strictMoveDestination && (driveUpdateBlocked || (capability.id === 'google-drive' && isCurrent && copyAvailable)) && target?.localSetId ? <Button type="button" size="sm" variant="outline" disabled={busyAction !== null} onClick={() => void transfer('google-drive', false, true)}>{busyAction === 'google-drive:save-new' ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}Save as new</Button> : null}
                  {moveAvailable ? <Button type="button" size="sm" variant={strictMoveDestination ? 'default' : 'outline'} disabled={busyAction !== null || Boolean(retainedFolderMove) || driveUpdateBlocked || (strictMoveDestination && capability.id === 'local-folder' && !expectedFolderBinding)} onClick={() => void transfer(capability.id, true)}>{busyAction === `${capability.id}:move` ? <Loader2 className="animate-spin" aria-hidden="true" /> : <MoveRight aria-hidden="true" />}Move here</Button> : null}
                  {!strictMoveDestination && capability.id === 'local-folder' && source === 'device' && target?.localSetId && isCurrent ? <Button type="button" size="sm" variant="outline" disabled={busyAction !== null} onClick={() => void transfer('local-folder', false, true)}>Save as new copy</Button> : null}
                  {!copyAvailable && !isCurrent ? <span className={styles.unavailable}>{capability.available ? 'Open on device first' : 'Not available'}</span> : null}
                </div>
              </div>
            );
          })}
        </div>
        {folderListError ? <p role="alert">{folderListError} Reopen Locations before choosing a folder.</p> : null}
        <details>
          <summary className="cursor-pointer text-sm font-medium">Save destination preference</summary>
          <div className={styles.defaultRow}>
            <div><strong>Preferred save destination</strong><span>Shown first among other destinations. Existing attachments keep their destination.</span></div>
            <Select value={defaultLocation} onValueChange={(value) => { void changeDefault(value as WorkLocationId); }}>
              <SelectTrigger aria-label="Preferred save destination" className={styles.defaultSelect}>
                <span>{capabilities.find((capability) => capability.id === defaultLocation)?.label ?? 'Browser storage'}</span>
              </SelectTrigger>
              <SelectContent>{capabilities.map((capability) => <SelectItem key={capability.id} value={capability.id} disabled={!capability.available || !capability.create}>{capability.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </details>
      </DialogContent>
    </Dialog>
  );
}
