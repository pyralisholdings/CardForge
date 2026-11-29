import { deleteGoogleDriveProjectCopy } from '@/features/project/client/provider-google-drive';
import { getProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { trashDeviceSet } from '@/features/project/client/workLocationTransfer';
import { deleteLocalProjectFolderCopy, LocalFolderPermissionRequired } from '@/features/project/client/provider-local-folder';
import type { AccountLibraryItem } from '../model/accountLibrary';

export type SetTrashTarget = 'device' | 'drive' | 'folder';
export type SetTrashOutcome = { kind: 'removed'; target: SetTrashTarget } | { kind: 'needs-attention'; message: string; recovery?: 'reconnect-folder' };
export interface SetTrashBatchOutcome {
  removed: SetTrashTarget[];
  failed: Array<{ target: SetTrashTarget; message: string; recovery?: 'reconnect-folder' }>;
}

export const getSetTrashTargets = (item: AccountLibraryItem, canUseDrive: boolean, canUseFolder = true) => ({
  hasDevice: Boolean(item.references.localSetId),
  hasDrive: Boolean(item.references.driveFileId),
  hasFolder: Boolean(item.references.localFolder || item.references.localFolderWorkId),
  folderReady: Boolean(canUseFolder && item.references.localFolderCopy?.writePermission === 'granted' && item.references.localFolderCopy.verifiedSetScope && item.references.localFolderCopy.portableWorkId && item.references.localFolderCopy.sourceRevision),
  driveReady: Boolean(canUseDrive && item.references.driveAccountId && item.references.driveProviderRevision && item.references.driveProjectRevision),
});

/** Executes one explicitly selected copy through its storage owner. */
export const executeSetTrash = async ({ item, target, canUseDrive, canUseFolder = false, scope }: {
  item: AccountLibraryItem;
  target: SetTrashTarget;
  canUseDrive: boolean;
  canUseFolder?: boolean;
  scope: ReturnType<typeof getProjectPersistenceScope>;
}): Promise<SetTrashOutcome> => {
  try {
    if (getProjectPersistenceScope() !== scope) throw new Error('The active account changed. Reopen Trash for the intended Set.');
    if (target === 'device') {
      if (!item.references.localSetId) throw new Error('The device Set could not be found. Refresh before trying again.');
      await trashDeviceSet(item.references.localSetId, scope);
    } else if (target === 'drive') {
      const { driveFileId, driveAccountId, driveProviderRevision, driveProjectRevision } = item.references;
      if (!getSetTrashTargets(item, canUseDrive).driveReady || !driveFileId || !driveAccountId || !driveProviderRevision || !driveProjectRevision) throw new Error('Refresh this Set to confirm the Drive account and revisions.');
      await deleteGoogleDriveProjectCopy({ fileId: driveFileId, accountId: driveAccountId, providerRevision: driveProviderRevision, projectRevision: driveProjectRevision });
    } else if (target === 'folder') {
      if (!item.references.localFolderCopy || !getSetTrashTargets(item, canUseDrive, canUseFolder).folderReady) throw new Error('Reconnect or review this folder file before deleting it.');
      await deleteLocalProjectFolderCopy(item.references.localFolderCopy);
    } else {
      throw new Error('Choose a copy before using Trash.');
    }
    return { kind: 'removed', target };
  } catch (error) {
    return { kind: 'needs-attention', message: error instanceof Error ? error.message : 'Check the selected location before trying again.', ...(error instanceof LocalFolderPermissionRequired ? { recovery: 'reconnect-folder' as const } : {}) };
  }
};

/** Each checked copy is handled once; a failure never hides another result. */
export const executeSetTrashCopies = async ({ item, targets, canUseDrive, canUseFolder = false, scope }: {
  item: AccountLibraryItem;
  targets: readonly SetTrashTarget[];
  canUseDrive: boolean;
  canUseFolder?: boolean;
  scope: ReturnType<typeof getProjectPersistenceScope>;
}): Promise<SetTrashBatchOutcome> => {
  const result: SetTrashBatchOutcome = { removed: [], failed: [] };
  for (const target of new Set(targets)) {
    const outcome = await executeSetTrash({ item, target, canUseDrive, canUseFolder, scope });
    if (outcome.kind === 'removed') result.removed.push(target);
    else result.failed.push({ target, message: outcome.message, ...(outcome.recovery ? { recovery: outcome.recovery } : {}) });
  }
  return result;
};
