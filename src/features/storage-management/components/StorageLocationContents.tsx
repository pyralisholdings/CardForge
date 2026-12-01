"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import type { useAccountLibraryProjection } from '../hooks/useAccountLibraryProjection';
import type { AccountLibraryItem } from '../model/accountLibrary';
import type { LocalProjectFolderBinding } from '@/features/project/client/provider-local-folder';
import { SetTrashDialog } from './SetTrashDialog';
import { WorkLocationDialog } from './WorkLocationDialog';

type Projection = ReturnType<typeof useAccountLibraryProjection>;
type LocationProjection = Pick<Projection, 'items' | 'refresh' | 'driveConnection' | 'localFolderSupported' | 'selectedLocalFolder'> & {
  sourceStatuses: Array<{ id: string; phase: string; failure: { message: string } | null }>;
};
interface StorageLocationContextValue {
  projection: LocationProjection;
  isSignedIn: boolean;
  canUseProjectFiles: boolean;
  onDeviceRemoved?: (setId: string) => void;
}
const StorageLocationContext = createContext<StorageLocationContextValue | null>(null);

export function StorageFolderFileActions({ folder, fileName }: { folder: LocalProjectFolderBinding; fileName: string }) {
  const context = useContext(StorageLocationContext);
  const [resolved, setResolved] = useState<{ folder: LocalProjectFolderBinding; fileName: string; items: Projection['items']; item: AccountLibraryItem } | null>(null);
  const [trashItem, setTrashItem] = useState<AccountLibraryItem | null>(null);
  const [saveItem, setSaveItem] = useState<AccountLibraryItem | null>(null);
  useEffect(() => {
    let active = true;
    const items = context?.projection.items ?? [];
    const candidates = items.filter((entry) => entry.kind === 'set' && entry.references.localFolderCopy && (entry.references.localFolderCopy.fileName ?? 'project.cardforge') === fileName);
    void Promise.all(candidates.map(async (entry) => await entry.references.localFolderCopy!.handle.isSameEntry(folder.handle) ? entry : null)).then((matches) => {
      if (active) { const found = matches.filter((entry): entry is AccountLibraryItem => Boolean(entry)); setResolved(found.length === 1 ? { folder, fileName, items, item: found[0]! } : null); }
    }).catch(() => { if (active) setResolved(null); });
    return () => { active = false; };
  }, [context?.projection.items, fileName, folder]);
  const item = resolved?.folder === folder && resolved.fileName === fileName && resolved.items === context?.projection.items ? resolved.item : null;
  if (!context) return null;
  const driveConnected = Boolean(context.projection.driveConnection?.connected && context.projection.driveConnection.rootFolderId && context.projection.driveConnection.accountId);
  return <>{item?.references.localSetId && context.canUseProjectFiles ? <Button type="button" size="sm" variant="outline" aria-label={`Save ${item.name}`} onClick={() => setSaveItem(item)}>Save</Button> : null}{item?.references.localSetId && context.canUseProjectFiles ? <Button type="button" size="sm" variant="outline" aria-label={`Move ${item.name} from local folder`} onClick={() => setSaveItem(item)}>Move</Button> : null}{item ? <Button type="button" size="sm" variant="outline" aria-label={`Delete ${item.name} from local folder`} onClick={() => setTrashItem(item)}>Delete</Button> : null}{saveItem ? <WorkLocationDialog item={saveItem} open pinPresentedLocations expectedFolderBinding={saveItem.references.localFolderCopy ?? null} onOpenChange={(next) => { if (!next) setSaveItem(null); }} isSignedIn={context.isSignedIn} canUseProjectFiles={context.canUseProjectFiles} driveConnected={driveConnected} localFolderSupported={context.projection.localFolderSupported} onChanged={context.projection.refresh} /> : null}{trashItem ? <SetTrashDialog item={trashItem} canUseDrive={context.isSignedIn && context.canUseProjectFiles} canUseFolder={context.canUseProjectFiles} onClose={() => setTrashItem(null)} onCompleted={(target) => { if (target === 'device' && trashItem.references.localSetId) context.onDeviceRemoved?.(trashItem.references.localSetId); context.projection.refresh(); }} /> : null}</>;
}

export function StorageLocationProvider({ children, ...value }: StorageLocationContextValue & { children: ReactNode }) {
  return <StorageLocationContext.Provider value={value}>{children}</StorageLocationContext.Provider>;
}

/** A view of one location from the surface's existing account-scoped projection. */
export function StorageLocationContents({ source }: { source: 'device' | 'google-drive' }) {
  const context = useContext(StorageLocationContext);
  const [moveSelection, setMoveSelection] = useState<{ item: AccountLibraryItem; mode: 'save' | 'move'; accountId?: string; folderId?: string; folder: Projection['selectedLocalFolder'] } | null>(null);
  const [trashItem, setTrashItem] = useState<AccountLibraryItem | null>(null);
  if (!context) return null;
  const { projection, isSignedIn, canUseProjectFiles, onDeviceRemoved } = context;
  const statusId = source === 'device' ? 'workspace' : 'google-drive';
  const sourceStatus = projection.sourceStatuses.find((entry) => entry.id === statusId);
  const assetStatus = source === 'device' ? projection.sourceStatuses.find((entry) => entry.id === 'device-assets') : null;
  const items = projection.items.filter((item) => item.kind === 'set' && item.locations.some((location) => location.source === source)
    && (source !== 'google-drive' || Boolean(item.references.driveFileId)));
  const driveConnected = Boolean(projection.driveConnection?.connected && projection.driveConnection.rootFolderId && projection.driveConnection.accountId);
  const sourceReady = Boolean(sourceStatus && ['ready', 'empty'].includes(sourceStatus.phase));
  const problem = [sourceStatus, assetStatus].find((entry) => entry && !['ready', 'empty', 'loading'].includes(entry.phase));
  const statusText = source === 'google-drive' && !isSignedIn ? 'Sign in and connect Google Drive to see its projects.'
    : [sourceStatus, assetStatus].some((entry) => entry?.phase === 'loading') ? 'Loading this location…'
    : problem ? problem.failure?.message ?? 'This location needs attention. The list may be incomplete.'
    : source === 'google-drive' && !projection.driveConnection?.connected ? 'Connect Google Drive to see its projects.' : null;
  return <section className="mt-5 space-y-2" aria-label={source === 'device' ? 'Browser storage contents' : 'Google Drive project folder contents'}>
    <h4 className="font-semibold">{source === 'device' ? 'In browser storage' : 'In the selected project folder'}</h4>
    {source === 'google-drive' ? <p className="text-xs">CardForge shows the project files this connection can access. Google Drive owns the folder and its full path.</p> : null}
    {statusText ? <p role="status" className="text-sm">{statusText}</p> : null}
    {!statusText && !items.length ? <p className="text-sm">No {source === 'device' ? 'device work' : 'accessible projects'} found.</p> : null}
    {items.map((item) => {
      const name = source === 'google-drive' ? item.references.driveFileName ?? item.name : item.name;
      const isSet = item.kind === 'set';
      const folder = projection.selectedLocalFolder;
      const folderReady = folder?.permission === 'granted' && Boolean(folder.binding);
      const linkedFolderReady = item.references.localFolderCopy?.writePermission === 'granted' && !item.references.localFolderCopy.disconnected;
      const canMove = source === 'device' && isSet && Boolean(item.references.localSetId) && canUseProjectFiles && (driveConnected || folderReady || linkedFolderReady);
      const canDelete = isSet && (source === 'device' ? Boolean(item.references.localSetId) : Boolean(item.references.driveFileId));
      const canSave = Boolean(item.references.localSetId && canUseProjectFiles && (item.references.driveFileId || item.references.localFolderCopy));
      return <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 border border-[var(--cf-border-subtle)] p-3">
        <div className="min-w-0"><p className="break-words font-medium">{name}</p><p className="text-xs text-[var(--cf-text-muted)]">{item.kind === 'set' ? 'Set' : item.kind === 'template' ? 'Template' : 'Asset'}{source === 'google-drive' ? ' · Google Drive' : ' · Browser storage'}</p></div>
        <div className="flex flex-wrap gap-2">{canSave ? <Button type="button" size="sm" variant="outline" aria-label={`Save ${item.name}`} disabled={!sourceReady} onClick={() => setMoveSelection({ item, mode: 'save', folder: null })}>Save</Button> : null}{canMove ? <Button type="button" size="sm" variant="outline" aria-label={`Move ${item.name}`} disabled={!sourceReady} onClick={() => { const connection = projection.driveConnection; setMoveSelection({ item, mode: 'move', accountId: connection?.accountId ?? undefined, folderId: connection?.rootFolderId ?? undefined, folder: folderReady ? folder : null }); }}>Move</Button> : null}{canDelete ? <Button type="button" size="sm" variant="outline" aria-label={`Delete ${name} from ${source === 'device' ? 'browser storage' : 'Google Drive'}`} disabled={!sourceReady || (source === 'google-drive' && (!isSignedIn || !canUseProjectFiles))} onClick={() => setTrashItem(item)}>Delete</Button> : null}</div>
        {!canMove && !canDelete ? <p className="w-full text-xs text-[var(--cf-text-muted)]">Move and Delete are not available here for this item.</p> : source === 'google-drive' ? <p className="w-full text-xs text-[var(--cf-text-muted)]">Moving a Drive original is not available; Delete uses Google Drive Trash.</p> : !canMove ? <p className="w-full text-xs text-[var(--cf-text-muted)]">Connect Drive or select a writable folder to move this Set from browser storage.</p> : null}
      </div>;
    })}
    {moveSelection ? <WorkLocationDialog item={moveSelection.item} open pinPresentedLocations={moveSelection.mode === 'save'} onOpenChange={(open) => { if (!open) setMoveSelection(null); }} isSignedIn={isSignedIn} canUseProjectFiles={canUseProjectFiles} driveConnected={driveConnected} localFolderSupported={projection.localFolderSupported} strictMoveDestination={moveSelection.mode === 'move'} expectedDriveDestination={moveSelection.accountId && moveSelection.folderId ? { accountId: moveSelection.accountId, folderId: moveSelection.folderId } : undefined} expectedFolderBinding={moveSelection.mode === 'save' ? moveSelection.item.references.localFolderCopy ?? null : moveSelection.folder?.binding ?? moveSelection.item.references.localFolderCopy ?? null} onMoved={onDeviceRemoved} onChanged={projection.refresh} /> : null}
    {trashItem ? <SetTrashDialog item={trashItem} canUseDrive={isSignedIn && canUseProjectFiles} canUseFolder={canUseProjectFiles} onClose={() => setTrashItem(null)} onCompleted={(target) => { if (target === 'device' && trashItem.references.localSetId) onDeviceRemoved?.(trashItem.references.localSetId); projection.refresh(); }} /> : null}
  </section>;
}
