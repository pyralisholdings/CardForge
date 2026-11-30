"use client";

import { createGoogleDriveProjectThumbnail } from '@/features/card-generator/client';

import { DefaultWorkLocationControl, ProjectWorkLocationDialog, type ProjectWorkLocationTarget } from '@/features/project/client/locations';

import type { AccountLibraryItem } from '../model/accountLibrary';
import type { LocalProjectFolderBinding } from '@/features/project/client/provider-local-folder';
import { accountSourceToWorkLocation } from '../model/workLocations';

interface WorkLocationDialogProps {
  item: AccountLibraryItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isSignedIn: boolean;
  canUseProjectFiles: boolean;
  driveConnected: boolean;
  localFolderSupported: boolean;
  onChanged?: () => void;
  strictMoveDestination?: boolean;
  pinPresentedLocations?: boolean;
  expectedDriveDestination?: { accountId: string; folderId: string };
  expectedFolderBinding?: LocalProjectFolderBinding | null;
  onMoved?: (setId: string) => void;
  returnFocus?: HTMLElement | null;
}

const toProjectTarget = (item: AccountLibraryItem | null): ProjectWorkLocationTarget | null => {
  if (!item) return null;
  return {
    name: item.name,
    locations: item.locations
      .map((location) => accountSourceToWorkLocation(location.source))
      .filter((location) => location !== null),
    ...(item.references.localSetId ? { localSetId: item.references.localSetId } : {}),
    ...(item.references.driveFileId ? { driveFileId: item.references.driveFileId } : {}),
    ...(item.references.driveAccountId ? { driveAccountId: item.references.driveAccountId } : {}),
    ...(item.references.driveProviderRevision ? { driveProviderRevision: item.references.driveProviderRevision } : {}),
    ...(item.references.driveProjectRevision ? { driveProjectRevision: item.references.driveProjectRevision } : {}),
  };
};

export { DefaultWorkLocationControl };

export function WorkLocationDialog({ item, ...props }: WorkLocationDialogProps) {
  return <ProjectWorkLocationDialog renderThumbnail={createGoogleDriveProjectThumbnail} target={toProjectTarget(item)} {...props} />;
}
