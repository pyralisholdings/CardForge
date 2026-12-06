"use client";

import {
  decodeProjectFile,
  decodeCardForgeProjectPackage,
  inspectCardForgeProjectPackage,
  ProjectPackageError,
  writeCardForgeProjectPackage,
} from '../lib/projectPackageCodec';
import { buildBrowserCardForgeProjectSnapshot, materializeBrowserProjectSnapshot } from './browserProjectPackage';
import { referenceCardForgeProjectSnapshotAssets } from '../lib/projectPackageAssetReferences';
import { getBrowserProjectAssetReference } from '../persistence/contentAddressedBrowserAssets';
import { CARDFORGE_PROJECT_FILE_EXTENSION, type ProjectSourceDescriptor } from '../model/projectPackage';
import { getProjectSourceConflict } from '../model/projectSourceConflict';
import { getScopedProjectStorageNamespace } from '../persistence/projectPersistenceScope';
import {
  readStructuredBrowserValue,
  updateStructuredBrowserValue,
  writeStructuredBrowserChanges,
  writeStructuredBrowserValue,
} from '../persistence/structuredBrowserStorage';
import { useProjectStore } from '../store/workspaceStore';
import { selectAllTemplates } from '../store/selectors';
import { mapProjectDocumentIdentity, type ProjectDocumentIdentityMap } from '../model/projectDocumentIdentity';
import { applyProjectDocumentToWorkspace, captureCardSetProjectDocument, captureCurrentProjectDocument } from './projectWorkspaceDocument';

const LOCAL_PROJECT_FILE_NAME = `project${CARDFORGE_PROJECT_FILE_EXTENSION}`;
const LOCAL_FOLDER_BINDING_KEY = 'local-project-folder-binding';
const LOCAL_WORK_FOLDER_BINDING_KEY = 'local-work-folder-binding';
const LOCAL_WORK_FOLDER_INDEX_KEY = 'local-work-folder-binding-index';
const LOCAL_FOLDER_LIST_KEY = 'local-project-folder-list';
/** No duplicate state: views reread the owner after a confirmed binding change. */
export const LOCAL_PROJECT_FOLDER_CHANGE_EVENT = 'cardforge:local-folder-changed';
const notifyLocalProjectFolderChange = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_PROJECT_FOLDER_CHANGE_EVENT));
};

type FileSystemPermissionMode = 'read' | 'readwrite';
type FileSystemPermissionState = 'granted' | 'denied' | 'prompt';

type PermissionAwareDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (options?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemPermissionState>;
  requestPermission?: (options?: { mode?: FileSystemPermissionMode }) => Promise<FileSystemPermissionState>;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: FileSystemPermissionMode;
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<FileSystemDirectoryHandle>;
};

export interface LocalProjectFolderBinding {
  handle: FileSystemDirectoryHandle;
  folderName: string;
  sourceRevision: string | null;
  lastSavedAt: string | null;
  workId?: string | null;
  workName?: string;
  packageScope?: 'set' | 'workspace';
  /** True only when CardForge wrote this exact file using the Set-only owner. */
  verifiedSetScope?: boolean;
  /** The original Set identity in the portable package, before browser import. */
  portableWorkId?: string;
  identities?: ProjectDocumentIdentityMap;
  /** Legacy folder links always refer to project.cardforge. */
  fileName?: string;
  /** Selected directory whose individual packages have not yet been opened. */
  folderOnly?: boolean;
  /** Identity of an explicitly remembered folder, independent of its Sets. */
  localFolderId?: string;
  /** A disconnected folder retains its Set identity for an explicit reconnect. */
  disconnected?: boolean;
  /** The original file awaiting removal or readback after this destination was verified. */
  pendingMove?: LocalProjectFolderBinding;
}

const folderFileName = (binding?: LocalProjectFolderBinding | null): string => binding?.fileName ?? LOCAL_PROJECT_FILE_NAME;
const requireFolderCoordination = () => {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) throw new ProjectPackageError('This browser cannot safely coordinate changes to connected folders between tabs. Existing files and links remain unchanged.');
};

export class LocalFolderRevisionConflict extends ProjectPackageError {
  constructor(readonly reason: 'unverified' | 'changed') {
    super(reason === 'changed'
      ? 'This folder file changed and its newer scope cannot be confirmed. Save a new copy to keep it safe.'
      : 'CardForge cannot confirm this older folder file is a Set rather than a workspace backup. Save a new copy to keep it safe.');
  }
}

/** A selected file matches a missing link, but could also be an independent copy. */
export interface LocalFolderReconnectChoice {
  namespace: string;
  fileName: string;
  sourceRevision: string;
  portableWorkId: string;
  workId: string;
  workName: string;
  previousFileName: string;
  previousRevision: string | null;
}

export class LocalFolderReconnectRequired extends ProjectPackageError {
  constructor(readonly choice: LocalFolderReconnectChoice) {
    super('This file matches a Set whose previous folder file is missing. Choose whether to reconnect it or open an independent copy.');
  }
}

export class LocalFolderOpenedUnlinkedError extends ProjectPackageError {
  constructor(readonly workId: string, readonly namespace: string) {
    super('The work opened in browser storage, but its folder link could not be confirmed. Review its location before saving again.');
  }
}

export class LocalFolderSavedSourceRetainedError extends ProjectPackageError {
  constructor(readonly saved: LocalProjectFolderBinding, cause: unknown, readonly previous?: LocalProjectFolderBinding | null) {
    super(`The folder copy was saved, but the device Set was kept. ${cause instanceof Error ? cause.message : 'Review the device work before retrying.'}`);
  }
}

export class LocalFolderPermissionRequired extends ProjectPackageError {}

export interface LocalProjectFolderStatus {
  supported: boolean;
  binding: LocalProjectFolderBinding | null;
  permission: FileSystemPermissionState | 'unavailable';
  readPermission: FileSystemPermissionState | 'unavailable';
  source: ProjectSourceDescriptor;
}

export interface LocalProjectWorkBindingStatus extends LocalProjectFolderBinding {
  workId: string;
  permission: FileSystemPermissionState | 'unavailable';
  writePermission?: FileSystemPermissionState | 'unavailable';
}

export interface KnownLocalProjectFolder {
  binding: LocalProjectFolderBinding;
  primary: boolean;
  connected: boolean;
  readPermission: FileSystemPermissionState;
}

const assertFolderScope = (namespace: string) => {
  if (getScopedProjectStorageNamespace('project-assets') !== namespace) throw new ProjectPackageError('The browser account changed during the folder action. Check the selected folder before retrying; account bindings were not transferred.');
};

const getBindingStorageKey = (namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${LOCAL_FOLDER_BINDING_KEY}`
);

const getWorkBindingStorageKey = (workId: string, namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${LOCAL_WORK_FOLDER_BINDING_KEY}:${workId}`
);

const getWorkBindingIndexStorageKey = (namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${LOCAL_WORK_FOLDER_INDEX_KEY}`
);

const readWorkBindingIndex = async (namespace = getScopedProjectStorageNamespace('project-assets')): Promise<string[]> => {
  const current = await readStructuredBrowserValue<unknown>(getWorkBindingIndexStorageKey(namespace));
  if (current === null) return [];
  if (!Array.isArray(current) || !current.every((value) => typeof value === 'string')) {
    throw new ProjectPackageError('The saved folder index is unreadable. Existing folder links were left unchanged.');
  }
  return current;
};

const indexWorkBinding = async (workId: string, namespace: string): Promise<void> => {
  await updateStructuredBrowserValue<unknown>(getWorkBindingIndexStorageKey(namespace), (current) => {
    assertFolderScope(namespace);
    if (current !== null && (!Array.isArray(current) || !current.every((value) => typeof value === 'string'))) throw new ProjectPackageError('The saved folder index is unreadable. Existing folder links were left unchanged.');
    const ids = (current ?? []) as string[];
    return ids.includes(workId) ? ids : [...ids, workId];
  });
};

const getPermission = async (
  handle: FileSystemDirectoryHandle,
  request: boolean,
  mode: FileSystemPermissionMode = 'readwrite',
): Promise<FileSystemPermissionState> => {
  const permissionHandle = handle as PermissionAwareDirectoryHandle;
  if (!permissionHandle.queryPermission) return 'granted';
  const current = await permissionHandle.queryPermission({ mode });
  if (current === 'granted' || !request || !permissionHandle.requestPermission) return current;
  return await permissionHandle.requestPermission({ mode });
};

const persistBinding = async (binding: LocalProjectFolderBinding, namespace: string): Promise<void> => {
  assertFolderScope(namespace);
  await writeStructuredBrowserValue(getBindingStorageKey(namespace), binding.workId ? { workId: binding.workId } : binding);
  assertFolderScope(namespace);
  notifyLocalProjectFolderChange();
};

const readAttachedBinding = async (namespace: string): Promise<LocalProjectFolderBinding | null> => {
  const attached = await readStructuredBrowserValue<LocalProjectFolderBinding | { workId: string }>(getBindingStorageKey(namespace));
  if (!attached?.workId) return attached as LocalProjectFolderBinding | null;
  const binding = await getLocalProjectWorkBinding(attached.workId, namespace);
  if (!binding) throw new ProjectPackageError('The attached Set folder is unavailable. Reopen the folder before saving; existing files were left unchanged.');
  return binding;
};

const requireWritePermission = async (handle: FileSystemDirectoryHandle): Promise<void> => {
  const permission = await getPermission(handle, true);
  if (permission !== 'granted') {
    throw new LocalFolderPermissionRequired('CardForge needs read/write permission for this project folder. Choose the folder again and allow access.');
  }
};

const fileExists = async (directory: FileSystemDirectoryHandle, name: string): Promise<boolean> => {
  try {
    await directory.getFileHandle(name);
    return true;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return false;
    throw error;
  }
};

const chooseDirectory = async (mode: FileSystemPermissionMode = 'readwrite'): Promise<FileSystemDirectoryHandle> => {
  if (typeof window === 'undefined') throw new ProjectPackageError('Local project folders are available only in the browser.');
  const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
  if (!picker) throw new ProjectPackageError('This browser does not support direct project-folder access. Use a .cardforge project file instead.');
  return await picker.call(window, { id: 'cardforge-project-folder', mode, startIn: 'documents' });
};

const writeSnapshotToDirectory = async (
  directory: FileSystemDirectoryHandle,
  existingBinding?: LocalProjectFolderBinding | null,
  workId?: string,
  namespace = getScopedProjectStorageNamespace('project-assets'),
  options: { fileName?: string; portableWorkId?: string; identities?: ProjectDocumentIdentityMap; expectedCurrentRevision?: string; asNew?: boolean; deferBinding?: boolean; assertCurrent?: () => Promise<void> } = {},
): Promise<LocalProjectFolderBinding> => {
  assertFolderScope(namespace);
  if (workId) await readWorkBindingIndex(namespace);
  await requireWritePermission(directory);
  assertFolderScope(namespace);
  let document = workId ? await captureCardSetProjectDocument(workId) : await captureCurrentProjectDocument();
  if (workId && options.portableWorkId) {
    const identities = options.identities ?? {};
    identities.set = { ...identities.set, [options.portableWorkId]: workId };
    document = mapProjectDocumentIdentity(document, identities, 'save');
  }
  const snapshot = await buildBrowserCardForgeProjectSnapshot({ document, name: directory.name });
  if (existingBinding) {
    await assertLocalProjectFolderRevisionCurrent(directory, existingBinding, options.expectedCurrentRevision);
  }
  await options.assertCurrent?.();
  assertFolderScope(namespace);
  const fileName = options.fileName ?? folderFileName(existingBinding);
  if (options.asNew && await fileExists(directory, fileName)) throw new ProjectPackageError('A file with this name already exists. No folder file was replaced; try saving a new copy again.');
  const fileHandle = await directory.getFileHandle(fileName, { create: true });
  assertFolderScope(namespace);
  const writable = await fileHandle.createWritable();
  try {
    await writeCardForgeProjectPackage(snapshot, new WritableStream<Uint8Array>({
      write: async (chunk) => {
        assertFolderScope(namespace);
        const copy = new Uint8Array(chunk.byteLength);
        copy.set(chunk);
        await writable.write(copy);
      },
      close: () => { assertFolderScope(namespace); return writable.close(); },
      abort: () => writable.abort(),
    }));
  } catch (error) {
    try { await writable.abort(); } catch { /* best effort */ }
    throw error;
  }
  const written = await fileHandle.getFile();
  const verified = await decodeProjectFile(written);
  if (verified.format !== 'cardforge-package' || verified.sourceRevision !== snapshot.manifest.projectRevision) {
    throw new ProjectPackageError('The local folder write could not be verified. The browser copy was left unchanged.');
  }
  const binding: LocalProjectFolderBinding = {
    ...(existingBinding ?? {}),
    handle: directory,
    folderName: directory.name,
    sourceRevision: snapshot.manifest.projectRevision,
    lastSavedAt: snapshot.manifest.savedAt,
    workId: workId ?? null,
    packageScope: workId ? 'set' : 'workspace',
    ...(workId ? { workName: document.cardSets[0]?.name } : { workName: undefined }),
    ...(workId ? { verifiedSetScope: true } : { verifiedSetScope: undefined }),
    ...(workId ? { portableWorkId: options.portableWorkId ?? document.cardSets[0]?.id } : {}),
    ...(workId && options.identities ? { identities: options.identities } : {}),
    ...(fileName !== LOCAL_PROJECT_FILE_NAME ? { fileName } : { fileName: undefined }),
  };
  try {
    assertFolderScope(namespace);
    await options.assertCurrent?.();
    if (workId && !options.deferBinding) {
      await writeStructuredBrowserValue(getWorkBindingStorageKey(workId, namespace), binding);
      await indexWorkBinding(workId, namespace);
    }
    if (!workId) await persistBinding(binding, namespace);
    else if (!options.deferBinding) notifyLocalProjectFolderChange();
  } catch (error) {
    throw new LocalFolderSavedSourceRetainedError(binding, error, existingBinding ?? null);
  }
  return binding;
};

export const assertLocalProjectFolderRevisionCurrent = async (
  directory: FileSystemDirectoryHandle,
  binding: LocalProjectFolderBinding,
  expectedCurrentRevision?: string,
): Promise<void> => {
  if (!binding.sourceRevision) {
    throw new ProjectPackageError('Reload this local-folder project before saving so CardForge can protect its exact revision. Existing folder work was left unchanged.');
  }

  let file: File;
  try {
    const fileHandle = await directory.getFileHandle(folderFileName(binding));
    file = await fileHandle.getFile();
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) {
      throw new ProjectPackageError(`The CardForge project in “${directory.name}” is unavailable. Check folder access before retrying; existing files were left unchanged.`);
    }
    throw new ProjectPackageError(`“${directory.name}” no longer contains the attached CardForge project. Existing folder contents were left unchanged.`);
  }

  let currentRevision: string | null = null;
  try {
    const decoded = await decodeProjectFile(file);
    currentRevision = decoded.format === 'cardforge-package' ? decoded.sourceRevision : null;
  } catch {
    throw new ProjectPackageError(`The CardForge project in “${directory.name}” is no longer readable. Existing folder work was left unchanged; open the folder copy to recover or compare it.`);
  }

  const conflict = getProjectSourceConflict({
    expected: { projectRevision: expectedCurrentRevision ?? binding.sourceRevision },
    current: { projectRevision: currentRevision },
  });
  if (conflict) {
    throw new ProjectPackageError(`The CardForge project in “${directory.name}” changed after revision ${binding.sourceRevision.slice(0, 12)}. Open the folder copy before saving so newer authored work is not overwritten.`);
  }
};

export const isLocalProjectFolderSupported = (): boolean => (
  typeof window !== 'undefined' && typeof (window as DirectoryPickerWindow).showDirectoryPicker === 'function'
);

export const getLocalProjectFolderStatus = async (): Promise<LocalProjectFolderStatus> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const supported = isLocalProjectFolderSupported();
  const binding = supported
    ? await readAttachedBinding(namespace)
    : null;
  const [permission, readPermission] = binding
    ? await Promise.all([getPermission(binding.handle, false), getPermission(binding.handle, false, 'read')])
    : [supported ? 'prompt' : 'unavailable', supported ? 'prompt' : 'unavailable'] as const;
  assertFolderScope(namespace);
  return {
    supported,
    binding,
    permission,
    readPermission,
    source: {
      provider: binding ? 'local-folder' : 'browser',
      displayName: binding?.folderName ?? 'This browser',
      externalId: null,
      sourceRevision: binding?.sourceRevision ?? null,
      lastSavedAt: binding?.lastSavedAt ?? null,
      serverReachable: false,
    },
  };
};

/** List the remembered directory without requesting permission or touching its files. */
export const listLocalProjectFolderContents = async (binding: LocalProjectFolderBinding): Promise<Array<{ name: string; kind: 'file' | 'directory'; setNames?: string[]; lastKnownSetName?: string }>> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const known = await listKnownLocalProjectFolders();
  if (!(await Promise.all(known.map(async (folder) => folder.connected && await folder.binding.handle.isSameEntry(binding.handle)))).some(Boolean)) throw new ProjectPackageError('Reconnect this folder to see its contents.');
  if (await getPermission(binding.handle, false, 'read') !== 'granted') throw new ProjectPackageError('Reconnect this folder to see its contents.');
  const directory = binding.handle as FileSystemDirectoryHandle & { values?: () => AsyncIterable<FileSystemHandle> };
  if (!directory.values) throw new ProjectPackageError('This browser cannot list the selected folder. Open it in your file manager.');
  const remembered = (await Promise.all((await listLocalProjectWorkBindings()).map(async (work) => await binding.handle.isSameEntry(work.handle) ? work : null))).filter((work) => work !== null);
  const entries: Array<{ name: string; kind: 'file' | 'directory'; setNames?: string[]; lastKnownSetName?: string }> = [];
  for await (const entry of directory.values()) {
    if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith(CARDFORGE_PROJECT_FILE_EXTENSION)) continue;
    const matches = remembered.filter((work) => folderFileName(work) === entry.name && work.workName);
    let setNames: string[] | undefined;
    try { setNames = (await inspectCardForgeProjectPackage(await (await binding.handle.getFileHandle(entry.name)).getFile())).setNames; }
    catch (error) {
      if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')) throw new LocalFolderPermissionRequired('Reconnect this folder to see its contents.');
      /* Keep an unreadable filename available for explicit review, not a guessed Set. */
    }
    assertFolderScope(namespace);
    entries.push({ name: entry.name, kind: entry.kind, ...(setNames ? { setNames } : {}), ...(matches.length === 1 ? { lastKnownSetName: matches[0]!.workName } : {}) });
  }
  assertFolderScope(namespace);
  const latest = await listKnownLocalProjectFolders();
  if (!(await Promise.all(latest.map(async (folder) => folder.connected && await folder.binding.handle.isSameEntry(binding.handle)))).some(Boolean)) throw new ProjectPackageError('This folder was disconnected. Reconnect it to see its contents.');
  assertFolderScope(namespace);
  return entries.toSorted((a, b) => a.name.localeCompare(b.name));
};

export const saveCurrentProjectToNewFolder = async (): Promise<LocalProjectFolderBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const directory = await chooseDirectory();
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  await requireWritePermission(directory);
  assertFolderScope(namespace);
  if (await fileExists(directory, LOCAL_PROJECT_FILE_NAME)) {
    throw new ProjectPackageError(`“${directory.name}” already contains a CardForge project. Open that project instead, or choose an empty folder to avoid overwriting it.`);
  }
  return await writeSnapshotToDirectory(directory, null, undefined, namespace);
  });
};

export const saveCardSetToNewFolder = async ({ setId }: { setId: string }, options: {
  requireUnlinked?: boolean;
  afterVerified?: (binding: LocalProjectFolderBinding) => Promise<void>;
  selectedFolder?: LocalProjectFolderBinding;
} = {}): Promise<LocalProjectFolderBinding> => {
  if (options.afterVerified && (typeof navigator === 'undefined' || !navigator.locks?.request)) {
    throw new ProjectPackageError('This browser cannot safely coordinate a folder move between tabs. Save a folder copy and keep the device Set.');
  }
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const directory = options.selectedFolder?.handle ?? await chooseDirectory();
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  const assertSelected = async () => {
    if (!options.selectedFolder) return;
    const known = await listKnownLocalProjectFolders();
    assertFolderScope(namespace);
    const selected = (await Promise.all(known.map(async (entry) => entry.connected && await entry.binding.handle.isSameEntry(options.selectedFolder!.handle) ? entry.binding : null))).find(Boolean);
    if (!selected) throw new ProjectPackageError('The selected folder changed. The device Set remains unchanged.');
    if (await getPermission(selected.handle, false) !== 'granted') throw new LocalFolderPermissionRequired('Reconnect this folder to allow saving. The device Set remains unchanged.');
    assertFolderScope(namespace);
  };
  await assertSelected();
  if (options.requireUnlinked && await getLocalProjectWorkBinding(setId, namespace)) {
    throw new ProjectPackageError('This Set was linked to a folder while choosing a destination. Review its location; no folder file was changed.');
  }
  await requireWritePermission(directory);
  assertFolderScope(namespace);
  // A folder can hold many Sets and workspace backups. Every new Set gets a
  // distinct filename; never open an existing entry with create:true for it.
  const setName = useProjectStore.getState().cardSets.find((set) => set.id === setId)?.name ?? 'Set';
  const safeName = setName.replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 80) || 'Set';
  const fileName = `${safeName}-${globalThis.crypto.randomUUID()}${CARDFORGE_PROJECT_FILE_EXTENSION}`;
  const saved = await writeSnapshotToDirectory(directory, null, setId, namespace, { fileName, asNew: true, assertCurrent: assertSelected });
  if (options.afterVerified) {
    try {
      await assertSelected();
      await assertLocalProjectFolderRevisionCurrent(directory, saved);
      assertFolderScope(namespace);
      await options.afterVerified(saved);
    }
    catch (error) { throw new LocalFolderSavedSourceRetainedError(saved, error); }
  }
  return saved;
  });
};

/**
 * A default is only a default if it happens. When a folder is marked as the
 * default for new saves, a freshly created Set is written into it straight away.
 * Creating a Set starts from a click, which is the last moment the browser can
 * still grant folder permission, so this asks for it here. If that is not
 * possible the Set stays browser-only and the caller is told why, rather than
 * the default being silently ignored.
 */
export type SaveNewSetToDefaultHomeResult =
  | { saved: true; binding: LocalProjectFolderBinding }
  | { saved: false; reason: 'no-default' | 'unsupported' | 'permission' | 'failed'; message?: string };

export const saveNewSetToDefaultHome = async (setId: string): Promise<SaveNewSetToDefaultHomeResult> => {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) return { saved: false, reason: 'unsupported' };
  const folders = await listKnownLocalProjectFolders();
  const home = folders.find((folder) => folder.primary && folder.connected);
  if (!home) return { saved: false, reason: 'no-default' };
  try {
    const permission = await getPermission(home.binding.handle, true);
    if (permission !== 'granted') {
      return { saved: false, reason: 'permission', message: `Reconnect ${home.binding.folderName} to allow saving.` };
    }
    const binding = await saveCardSetToNewFolder({ setId }, { requireUnlinked: true, selectedFolder: home.binding });
    return { saved: true, binding };
  } catch (error) {
    if (error instanceof LocalFolderPermissionRequired) return { saved: false, reason: 'permission', message: error.message };
    return {
      saved: false,
      reason: 'failed',
      message: error instanceof Error ? error.message : `The Set was not written to ${home.binding.folderName}.`,
    };
  }
};

/** Finish a move only while its verified file and saved link still identify the same copy. */
export const finishVerifiedFolderMove = async (saved: LocalProjectFolderBinding, afterVerified: () => Promise<void>, previous?: LocalProjectFolderBinding | null, requireSelected = true): Promise<void> => {
  if (!saved.workId || !saved.sourceRevision || !saved.portableWorkId) throw new ProjectPackageError('The saved folder copy needs review before completing this move. The browser Set remains available.');
  if (typeof navigator === 'undefined' || !navigator.locks?.request) throw new ProjectPackageError('This browser cannot safely coordinate a folder move between tabs. Both copies remain available.');
  const namespace = getScopedProjectStorageNamespace('project-assets');
  await serializeFolderSave(namespace, async () => {
    const selected = await readAttachedBinding(namespace);
    const current = await getLocalProjectWorkBinding(saved.workId!, namespace);
    const index = await readWorkBindingIndex(namespace);
    assertFolderScope(namespace);
    if (requireSelected && (!selected || !await selected.handle.isSameEntry(saved.handle))) throw new ProjectPackageError('The selected folder changed. Review both copies before finishing the move.');
    if (!requireSelected && !(await Promise.all((await listKnownLocalProjectFolders()).map(async (folder) => folder.connected && await folder.binding.handle.isSameEntry(saved.handle)))).some(Boolean)) throw new ProjectPackageError('This folder is no longer connected. Review both copies before finishing the move.');
    const matches = async (left: LocalProjectFolderBinding, right: LocalProjectFolderBinding) => {
      const { handle: leftHandle, ...leftMetadata } = left;
      const { handle: rightHandle, ...rightMetadata } = right;
      return JSON.stringify(leftMetadata) === JSON.stringify(rightMetadata) && await leftHandle.isSameEntry(rightHandle);
    };
    const currentIsSaved = Boolean(current && await matches(current, saved));
    const currentIsPrevious = Boolean(current && previous && await matches(current, previous));
    if (current && !currentIsSaved && !currentIsPrevious) {
      throw new ProjectPackageError('The saved folder link changed or could not be confirmed. Open the named folder file to review it; the browser Set remains available.');
    }
    await assertLocalProjectFolderRevisionCurrent(saved.handle, saved);
    if (!currentIsSaved || !index.includes(saved.workId!)) {
      await writeStructuredBrowserChanges([
        { key: getWorkBindingStorageKey(saved.workId!, namespace), value: currentIsSaved ? current : saved },
        { key: getWorkBindingIndexStorageKey(namespace), value: index.includes(saved.workId!) ? index : [...index, saved.workId!] },
      ], () => assertFolderScope(namespace));
      notifyLocalProjectFolderChange();
    }
    assertFolderScope(namespace);
    await afterVerified();
  });
};

/** A folder move records both verified copies before attempting source removal. */
export class LocalFolderToFolderMovePending extends ProjectPackageError {
  constructor(readonly workId: string, cause: unknown) {
    super(`The destination was verified, but the source needs review. ${cause instanceof Error ? cause.message : 'Check both folders before continuing.'}`);
  }
}

const finishFolderToFolderMoveUnderLock = async (workId: string, namespace: string): Promise<{ sourceWasMissing: boolean; destination: LocalProjectFolderBinding }> => {
  const linked = await getLocalProjectWorkBinding(workId, namespace);
  const source = linked?.pendingMove;
  if (!source || !linked?.sourceRevision || !linked.portableWorkId) throw new ProjectPackageError('The pending move is unavailable. Review both folders before continuing.');
  const { pendingMove: _pendingMove, ...destination } = linked;
  const known = await listKnownLocalProjectFolders();
  if (!(await Promise.all(known.map(async (entry) => entry.connected && await entry.binding.handle.isSameEntry(destination.handle)))).some(Boolean)) throw new LocalFolderPermissionRequired(`Reconnect ${destination.folderName} before finishing this move.`);
  if (!(await Promise.all(known.map(async (entry) => entry.connected && await entry.binding.handle.isSameEntry(source.handle)))).some(Boolean)) throw new LocalFolderPermissionRequired(`Reconnect ${source.folderName} before finishing this move.`);
  if (source.disconnected || await getPermission(source.handle, false) !== 'granted') throw new LocalFolderPermissionRequired(`Reconnect ${source.folderName} before finishing this move.`);
  if (await getPermission(destination.handle, false, 'read') !== 'granted') throw new LocalFolderPermissionRequired(`Reconnect ${destination.folderName} before finishing this move.`);
  await assertLocalProjectFolderRevisionCurrent(destination.handle, destination);
  const expectedState = useProjectStore.getState();
  const identities = structuredClone(destination.identities ?? {});
  identities.set = { ...identities.set, [linked.portableWorkId]: workId };
  const current = mapProjectDocumentIdentity(await captureCardSetProjectDocument(workId), identities, 'save');
  const snapshot = await buildBrowserCardForgeProjectSnapshot({ document: current, name: destination.folderName });
  if (useProjectStore.getState() !== expectedState || snapshot.manifest.projectRevision !== destination.sourceRevision) throw new ProjectPackageError('The browser Set changed after the destination was saved. Both files were kept; review them before another move.');
  assertFolderScope(namespace);
  const sourceName = folderFileName(source);
  const sourceWasMissing = !await fileExists(source.handle, sourceName);
  if (!sourceWasMissing) {
    await assertLocalProjectFolderRevisionCurrent(source.handle, source);
    assertFolderScope(namespace);
    if (useProjectStore.getState() !== expectedState) throw new ProjectPackageError('The browser Set changed after the destination was saved. Both files were kept; review them before another move.');
    try { await source.handle.removeEntry(sourceName); }
    catch { throw new ProjectPackageError('CardForge could not confirm whether the original file was removed. Check the source folder before finishing again.'); }
  }
  assertFolderScope(namespace);
  await writeStructuredBrowserValue(getWorkBindingStorageKey(workId, namespace), destination);
  assertFolderScope(namespace);
  notifyLocalProjectFolderChange();
  return { sourceWasMissing, destination };
};

const assertPresentedFolderMove = async (workId: string, presented: LocalProjectFolderBinding, namespace: string) => {
  const current = await getLocalProjectWorkBinding(workId, namespace);
  const sameFile = async (a: LocalProjectFolderBinding | undefined, b: LocalProjectFolderBinding | undefined) => Boolean(a && b && a.portableWorkId === b.portableWorkId && a.sourceRevision === b.sourceRevision && folderFileName(a) === folderFileName(b) && await a.handle.isSameEntry(b.handle));
  if (!await sameFile(current ?? undefined, presented) || !await sameFile(current?.pendingMove, presented.pendingMove)) throw new ProjectPackageError('The pending move changed. Reopen the Set location and review the current copies.');
  assertFolderScope(namespace);
};

export const finishLocalFolderToFolderMove = async (workId: string, presented: LocalProjectFolderBinding) => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  return await serializeFolderSave(namespace, async () => {
    await assertPresentedFolderMove(workId, presented, namespace);
    return await finishFolderToFolderMoveUnderLock(workId, namespace);
  });
};

/** Remember a verified independent file without associating it with the original browser Set. */
const independentFolderBinding = (file: LocalProjectFolderBinding, verifiedSetScope: boolean): LocalProjectFolderBinding => {
  if (!file.portableWorkId) throw new ProjectPackageError('The folder file identity could not be confirmed. Review the file in its folder.');
  const workId = `set-${globalThis.crypto.randomUUID()}`;
  return { ...file, workId, verifiedSetScope, identities: { set: { [file.portableWorkId]: workId } }, pendingMove: undefined };
};

/** Cancel only the pending operation; neither file is removed. */
export const keepBothFolderCopies = async (workId: string, presented: LocalProjectFolderBinding): Promise<void> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  await serializeFolderSave(namespace, async () => {
    await assertPresentedFolderMove(workId, presented, namespace);
    const linked = await getLocalProjectWorkBinding(workId, namespace);
    const source = linked?.pendingMove;
    if (!source || !linked) throw new ProjectPackageError('The pending move is unavailable. Review both folders.');
    if (await getPermission(source.handle, false, 'read') !== 'granted') throw new LocalFolderPermissionRequired(`Reconnect ${source.folderName} before keeping both files.`);
    if (!await fileExists(source.handle, folderFileName(source))) throw new ProjectPackageError('The source file is no longer present. Finish the move to reconnect the verified destination.');
    const { pendingMove: _pendingMove, ...retained } = linked;
    const decoded = await decodeProjectFile(await (await source.handle.getFileHandle(folderFileName(source))).getFile());
    if (decoded.format !== 'cardforge-package' || decoded.document.cardSets.length !== 1 || decoded.document.cardSets[0]?.id !== source.portableWorkId) throw new ProjectPackageError('The original now contains different work. Review it in its folder before resolving the move.');
    const independent = independentFolderBinding({ ...source, sourceRevision: decoded.sourceRevision }, Boolean(source.verifiedSetScope && decoded.sourceRevision === source.sourceRevision));
    const index = await readWorkBindingIndex(namespace);
    assertFolderScope(namespace);
    await writeStructuredBrowserChanges([
      { key: getWorkBindingStorageKey(workId, namespace), value: retained },
      { key: getWorkBindingStorageKey(independent.workId!, namespace), value: independent },
      { key: getWorkBindingIndexStorageKey(namespace), value: [...index, independent.workId!] },
    ], () => assertFolderScope(namespace));
    assertFolderScope(namespace);
    notifyLocalProjectFolderChange();
  });
};

/** Copy creates a distinct package. Move keeps the linked Set and verifies both files. */
export const transferCardSetToKnownFolder = async (workId: string, presented: LocalProjectFolderBinding, move: boolean, presentedSource: LocalProjectFolderBinding | null, afterVerifiedBrowserMove?: () => Promise<void>) => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const expectedState = useProjectStore.getState();
  return await serializeFolderSave(namespace, async () => {
    const source = await getLocalProjectWorkBinding(workId, namespace);
    if (Boolean(source) !== Boolean(presentedSource) || (source && presentedSource && (source.sourceRevision !== presentedSource.sourceRevision || source.portableWorkId !== presentedSource.portableWorkId || folderFileName(source) !== folderFileName(presentedSource) || !await source.handle.isSameEntry(presentedSource.handle)))) throw new ProjectPackageError('The linked folder copy changed. Reopen the Set location before transferring.');
    assertFolderScope(namespace);
    if (move && (!source?.handle || !source.portableWorkId || !source.sourceRevision || !source.verifiedSetScope)) throw new ProjectPackageError('Save or review the linked Set before moving its folder file. Existing work was left unchanged.');
    if (source?.pendingMove) throw new ProjectPackageError('Finish the pending folder move before starting another transfer.');
    if (source && (source.disconnected || await getPermission(source.handle, false, 'read') !== 'granted')) throw new LocalFolderPermissionRequired(`Reconnect ${source.folderName} before transferring this Set.`);
    if (move && source && await getPermission(source.handle, false) !== 'granted') throw new LocalFolderPermissionRequired(`Reconnect ${source.folderName} for saving before moving its file.`);
    const known = await listKnownLocalProjectFolders();
    const selected = (await Promise.all(known.map(async (folder) => folder.connected && await folder.binding.handle.isSameEntry(presented.handle) ? folder : null))).find(Boolean);
    if (!selected) throw new ProjectPackageError('The destination folder changed or is disconnected. The source remains unchanged.');
    if (source && await source.handle.isSameEntry(selected.binding.handle)) throw new ProjectPackageError('Choose a different folder for this transfer.');
    if (await getPermission(selected.binding.handle, false) !== 'granted') throw new LocalFolderPermissionRequired(`Reconnect ${selected.binding.folderName} for saving before transferring.`);
    const assertCurrent = async () => {
      assertFolderScope(namespace);
      const current = await getLocalProjectWorkBinding(workId, namespace);
      if ((source && (!current || current.pendingMove || current.sourceRevision !== source.sourceRevision || current.portableWorkId !== source.portableWorkId || folderFileName(current) !== folderFileName(source) || !await current.handle.isSameEntry(source.handle))) || (!source && current) || useProjectStore.getState() !== expectedState) throw new ProjectPackageError('The Set or its source changed. Review it before transferring; the original was kept.');
      const latest = await listKnownLocalProjectFolders();
      if (!(await Promise.all(latest.map(async (folder) => folder.connected && await folder.binding.handle.isSameEntry(selected.binding.handle)))).some(Boolean)) throw new ProjectPackageError('The destination folder changed. The original was kept.');
    };
    await assertCurrent();
    if (source) await assertLocalProjectFolderRevisionCurrent(source.handle, source);
    const safeName = (source?.workName ?? expectedState.cardSets.find((set) => set.id === workId)?.name ?? 'Set').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim().slice(0, 80) || 'Set';
    const fileName = `${safeName}-${globalThis.crypto.randomUUID()}${CARDFORGE_PROJECT_FILE_EXTENSION}`;
    const identities = move ? structuredClone(source!.identities ?? {}) : {};
    const portableWorkId = move ? source!.portableWorkId! : `set-${globalThis.crypto.randomUUID()}`;
    const destination = await writeSnapshotToDirectory(selected.binding.handle, null, workId, namespace, { fileName, portableWorkId, identities, asNew: true, deferBinding: true, assertCurrent });
    if (!move) {
      const independent = independentFolderBinding(destination, true);
      try {
        const index = await readWorkBindingIndex(namespace);
        await writeStructuredBrowserChanges([
          { key: getWorkBindingStorageKey(independent.workId!, namespace), value: independent },
          { key: getWorkBindingIndexStorageKey(namespace), value: [...index, independent.workId!] },
        ], () => assertFolderScope(namespace));
      } catch {
        assertFolderScope(namespace);
        throw new ProjectPackageError(`The file “${folderFileName(destination)}” was verified in “${destination.folderName}”, but CardForge could not confirm its listing. The original is unchanged. Review the folder before retrying.`);
      }
      notifyLocalProjectFolderChange();
      return { destination: independent, moved: false, sourceWasMissing: false };
    }
    if (!source) throw new ProjectPackageError('The linked source is unavailable. Review both files before continuing.');
    if (afterVerifiedBrowserMove) {
      let recorded = false;
      try {
        await assertCurrent();
        const independent = independentFolderBinding(source, true);
        const index = await readWorkBindingIndex(namespace);
        const attached = await readStructuredBrowserValue<LocalProjectFolderBinding | { workId: string }>(getBindingStorageKey(namespace));
        await writeStructuredBrowserChanges([
          { key: getWorkBindingStorageKey(workId, namespace), value: destination },
          { key: getWorkBindingStorageKey(independent.workId!, namespace), value: independent },
          { key: getWorkBindingIndexStorageKey(namespace), value: [...index, independent.workId!] },
          ...(attached && 'workId' in attached && attached.workId === workId ? [{ key: getBindingStorageKey(namespace), value: { handle: source.handle, folderName: source.folderName, sourceRevision: null, lastSavedAt: null, folderOnly: true, localFolderId: source.localFolderId } }] : []),
        ], () => assertFolderScope(namespace));
        recorded = true;
        await assertLocalProjectFolderRevisionCurrent(destination.handle, destination);
        assertFolderScope(namespace);
        await afterVerifiedBrowserMove();
        try { notifyLocalProjectFolderChange(); } catch { /* The browser move already committed. */ }
        return { destination, moved: true, sourceWasMissing: false };
      } catch (error) {
        if (!recorded) {
          assertFolderScope(namespace);
          throw new ProjectPackageError(`The file “${folderFileName(destination)}” was verified in “${destination.folderName}”, but the move could not be recorded. The browser Set and original folder file were kept. Review the destination before retrying.`);
        }
        throw new LocalFolderSavedSourceRetainedError(destination, error, source);
      }
    }
    let pendingRecorded = false;
    try {
      await assertCurrent();
      // A legacy primary reference may point through the Set binding. Freeze its
      // folder before relinking the Set so a move cannot change the default.
      const attached = await readStructuredBrowserValue<LocalProjectFolderBinding | { workId: string }>(getBindingStorageKey(namespace));
      await writeStructuredBrowserChanges([
        { key: getWorkBindingStorageKey(workId, namespace), value: { ...destination, pendingMove: source } },
        ...(attached && 'workId' in attached && attached.workId === workId ? [{ key: getBindingStorageKey(namespace), value: { handle: source.handle, folderName: source.folderName, sourceRevision: null, lastSavedAt: null, folderOnly: true, localFolderId: source.localFolderId } }] : []),
      ], () => assertFolderScope(namespace));
      pendingRecorded = true;
      const result = await finishFolderToFolderMoveUnderLock(workId, namespace);
      return { ...result, moved: true };
    } catch (error) {
      if (!pendingRecorded) throw new ProjectPackageError(`The destination file “${folderFileName(destination)}” was verified in “${destination.folderName}”, but the move could not be recorded. The source was kept. Review both files before retrying.`);
      throw new LocalFolderToFolderMovePending(workId, error);
    }
  });
};

export const getLocalProjectWorkBinding = async (workId: string, namespace = getScopedProjectStorageNamespace('project-assets')): Promise<LocalProjectFolderBinding | null> => {
  const binding = await readStructuredBrowserValue<LocalProjectFolderBinding>(getWorkBindingStorageKey(workId, namespace));
  if (binding && (!binding.handle || typeof binding.handle.getFileHandle !== 'function')) {
    throw new ProjectPackageError('The saved Set folder is unreadable. Reopen the folder before saving.');
  }
  return binding;
};

export const listLocalProjectWorkBindings = async (): Promise<LocalProjectWorkBindingStatus[]> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (!isLocalProjectFolderSupported()) return [];
  const ids = await readWorkBindingIndex(namespace);
  const bindings = await Promise.all(ids.map(async (workId) => {
    const binding = await getLocalProjectWorkBinding(workId, namespace);
    if (!binding?.handle) return null;
    const [permission, writePermission] = binding.disconnected ? ['prompt', 'prompt'] as const : await Promise.all([getPermission(binding.handle, false, 'read'), getPermission(binding.handle, false, 'readwrite')]);
    return { ...binding, workId, permission, writePermission } satisfies LocalProjectWorkBindingStatus;
  }));
  assertFolderScope(namespace);
  return bindings.flatMap((binding) => binding ? [binding] : []);
};

/** Delete only the presented, verified Set file; never delete a folder or backup. */
export const deleteLocalProjectFolderCopy = async (presented: LocalProjectWorkBindingStatus): Promise<void> => {
  if (typeof navigator === 'undefined' || !navigator.locks?.request) throw new ProjectPackageError('This browser cannot safely coordinate removal between tabs. The folder file was left unchanged.');
  const namespace = getScopedProjectStorageNamespace('project-assets');
  await serializeFolderSave(namespace, async () => {
    const current = await getLocalProjectWorkBinding(presented.workId, namespace);
    assertFolderScope(namespace);
    const { permission: _permission, writePermission: _writePermission, handle: expectedHandle, ...expectedMetadata } = presented;
    if (!current) throw new ProjectPackageError('This folder link is unavailable. Refresh before deleting.');
    if (current.pendingMove) throw new ProjectPackageError('Finish or keep both copies of the pending folder move before deleting this folder file.');
    const { handle: currentHandle, ...currentMetadata } = current;
    if (JSON.stringify(currentMetadata) !== JSON.stringify(expectedMetadata) || !await currentHandle.isSameEntry(expectedHandle)) throw new ProjectPackageError('This folder link changed. Review the current copy before deleting.');
    if (current.disconnected) throw new LocalFolderPermissionRequired('Reconnect this folder before deleting its Set file.');
    if (!current.verifiedSetScope || !current.portableWorkId || !current.sourceRevision) throw new ProjectPackageError('CardForge cannot confirm this file is a Set rather than a workspace backup. It was left unchanged.');
    if (await getPermission(currentHandle, false) !== 'granted') throw new LocalFolderPermissionRequired('Reconnect this folder before deleting its Set file.');
    const fileName = folderFileName(current);
    const decoded = await decodeProjectFile(await (await currentHandle.getFileHandle(fileName)).getFile());
    assertFolderScope(namespace);
    if (decoded.format !== 'cardforge-package' || decoded.sourceRevision !== current.sourceRevision || decoded.document.cardSets.length !== 1 || decoded.document.cardSets[0]?.id !== current.portableWorkId) throw new ProjectPackageError('The folder file changed or contains different work. It was left unchanged.');
    const index = await readWorkBindingIndex(namespace);
    const attached = await readStructuredBrowserValue<LocalProjectFolderBinding | { workId: string }>(getBindingStorageKey(namespace));
    assertFolderScope(namespace);
    await assertLocalProjectFolderRevisionCurrent(currentHandle, current);
    assertFolderScope(namespace);
    try { await currentHandle.removeEntry(fileName); }
    catch { throw new ProjectPackageError('CardForge could not confirm whether the folder file was removed. Check the folder before trying again.'); }
    try {
      await writeStructuredBrowserChanges([
        { key: getWorkBindingStorageKey(presented.workId, namespace), remove: true },
        { key: getWorkBindingIndexStorageKey(namespace), value: index.filter((id) => id !== presented.workId) },
        ...(attached && 'workId' in attached && attached.workId === presented.workId ? [{ key: getBindingStorageKey(namespace), value: { handle: currentHandle, folderName: current.folderName, sourceRevision: null, lastSavedAt: null, folderOnly: true } }] : []),
      ], () => assertFolderScope(namespace));
      notifyLocalProjectFolderChange();
    } catch { throw new ProjectPackageError('The folder file was removed, but its browser link could not be cleared. Refresh the location before another action.'); }
  });
};

/** Authorized folder handles are owned here; listing never asks for permission. */
export const listKnownLocalProjectFolders = async (): Promise<KnownLocalProjectFolder[]> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (!isLocalProjectFolderSupported()) return [];
  const raw = await readStructuredBrowserValue<unknown>(`${namespace}:${LOCAL_FOLDER_LIST_KEY}`);
  if (raw !== null && (!Array.isArray(raw) || !raw.every((entry) => entry && typeof entry === 'object' && 'handle' in entry && 'folderName' in entry))) {
    throw new ProjectPackageError('Saved folder locations could not be read. Existing files and links were left unchanged.');
  }
  const primary = await readAttachedBinding(namespace);
  const workBindings = await listLocalProjectWorkBindings();
  const candidates = [...(primary ? [primary] : []), ...((raw ?? []) as LocalProjectFolderBinding[]), ...workBindings];
  const unique: LocalProjectFolderBinding[] = [];
  for (const candidate of candidates) {
    if (!(await Promise.all(unique.map((entry) => entry.handle.isSameEntry(candidate.handle)))).some(Boolean)) unique.push(candidate);
  }
  const result = await Promise.all(unique.map(async (binding) => ({
    binding,
    primary: Boolean(primary && await primary.handle.isSameEntry(binding.handle)),
    connected: !binding.disconnected,
    readPermission: binding.disconnected ? 'prompt' as const : await getPermission(binding.handle, false, 'read'),
  })));
  assertFolderScope(namespace);
  return result;
};

/** Add a folder without opening a package or replacing any work. */
const reconnectFolderUnderLock = async (handle: FileSystemDirectoryHandle, namespace: string, allowNew: boolean): Promise<LocalProjectFolderBinding> => {
  const stored = await readStructuredBrowserValue<LocalProjectFolderBinding[]>(`${namespace}:${LOCAL_FOLDER_LIST_KEY}`);
  if (stored !== null && !Array.isArray(stored)) throw new ProjectPackageError('Saved folder locations could not be read. Existing files and links were left unchanged.');
  const registered = (await Promise.all((stored ?? []).map(async (entry) => await entry.handle.isSameEntry(handle) ? entry : null))).find(Boolean);
  const primary = await readAttachedBinding(namespace);
  const samePrimary = Boolean(primary && await primary.handle.isSameEntry(handle));
  const matches = (await Promise.all((await listLocalProjectWorkBindings()).map(async (entry) => await entry.handle.isSameEntry(handle) ? entry : null))).filter((entry): entry is LocalProjectWorkBindingStatus => entry !== null);
  assertFolderScope(namespace);
  if (!allowNew && !registered && !samePrimary && !matches.length) throw new ProjectPackageError('This folder is no longer known. Choose it again before reconnecting.');
  const chosen = registered ?? (samePrimary ? primary! : { handle, folderName: handle.name, sourceRevision: null, lastSavedAt: null, folderOnly: true, localFolderId: globalThis.crypto.randomUUID() });
  const { disconnected: _disconnected, ...binding } = chosen;
  const restoredFolders = await Promise.all((stored ?? []).map(async (folder) => await folder.handle.isSameEntry(handle) ? binding : folder));
  await writeStructuredBrowserChanges([
    { key: `${namespace}:${LOCAL_FOLDER_LIST_KEY}`, value: registered ? restoredFolders : [...restoredFolders, binding] },
    ...matches.filter((entry) => entry.disconnected).map((entry) => {
      const { permission: _permission, writePermission: _writePermission, disconnected: _disconnected, ...restored } = entry;
      return { key: getWorkBindingStorageKey(entry.workId, namespace), value: restored };
    }),
    ...(!primary ? [{ key: getBindingStorageKey(namespace), value: binding }] : []),
  ], () => assertFolderScope(namespace));
  notifyLocalProjectFolderChange();
  return binding;
};

export const chooseAdditionalLocalProjectFolder = async (): Promise<LocalProjectFolderBinding> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const handle = await chooseDirectory('read');
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  if (await getPermission(handle, false, 'read') !== 'granted') throw new ProjectPackageError('This folder did not grant read access. Choose it again; existing work was left unchanged.');
  return await reconnectFolderUnderLock(handle, namespace, true);
  });
};

/** Changing the primary folder does not change any per-Set binding. */
export const selectPrimaryLocalProjectFolder = async (binding: LocalProjectFolderBinding): Promise<void> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  return await serializeFolderSave(namespace, async () => {
  const known = await listKnownLocalProjectFolders();
  if (!(await Promise.all(known.map(async (folder) => folder.connected && await folder.binding.handle.isSameEntry(binding.handle)))).some(Boolean)) throw new ProjectPackageError('Reconnect this folder before making it primary.');
  const previous = await readAttachedBinding(namespace);
  const stored = await readStructuredBrowserValue<LocalProjectFolderBinding[]>(`${namespace}:${LOCAL_FOLDER_LIST_KEY}`);
  if (stored !== null && !Array.isArray(stored)) throw new ProjectPackageError('Saved folder locations could not be read. Existing files and links were left unchanged.');
  const previousRemembered = previous && (await Promise.all((stored ?? []).map((folder) => folder.handle.isSameEntry(previous.handle)))).some(Boolean);
  assertFolderScope(namespace);
  await writeStructuredBrowserChanges([
    { key: `${namespace}:${LOCAL_FOLDER_LIST_KEY}`, value: previous && !previousRemembered ? [...(stored ?? []), previous] : (stored ?? []) },
    { key: `${namespace}:${LOCAL_FOLDER_BINDING_KEY}`, value: { handle: binding.handle, folderName: binding.folderName, sourceRevision: null, lastSavedAt: null, folderOnly: true, localFolderId: binding.localFolderId } },
  ], () => assertFolderScope(namespace));
  notifyLocalProjectFolderChange();
  });
};

const activeFolderSaves = new Map<string, Promise<unknown>>();
const serializeFolderSave = async <T>(namespace: string, save: () => Promise<T>): Promise<T> => {
  const key = 'cardforge-local-folder';
  const run = async () => {
    const prior = activeFolderSaves.get(key);
    const pending = (async () => { if (prior) await prior.catch(() => {}); assertFolderScope(namespace); return await save(); })();
    activeFolderSaves.set(key, pending);
    try { return await pending; } finally { if (activeFolderSaves.get(key) === pending) activeFolderSaves.delete(key); }
  };
  return typeof navigator !== 'undefined' && navigator.locks?.request
    ? await navigator.locks.request(key, run)
    : await run();
};

export const saveCardSetToAttachedFolder = async (setId: string, expectedBinding?: LocalProjectFolderBinding, options: {
  asNew?: boolean;
  afterVerified?: (binding: LocalProjectFolderBinding) => Promise<void>;
  requireSelected?: boolean;
} = {}): Promise<LocalProjectFolderBinding> => {
  if (options.afterVerified && (typeof navigator === 'undefined' || !navigator.locks?.request)) {
    throw new ProjectPackageError('This browser cannot safely coordinate a folder move between tabs. Save a folder copy and keep the device Set.');
  }
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (!expectedBinding && !await getLocalProjectWorkBinding(setId, namespace)) return await saveCardSetToNewFolder({ setId }, { requireUnlinked: true, afterVerified: options.afterVerified });
  return await serializeFolderSave(namespace, async () => {
    const binding = await getLocalProjectWorkBinding(setId, namespace);
    assertFolderScope(namespace);
    if (expectedBinding && (!binding?.handle || binding.sourceRevision !== expectedBinding.sourceRevision
      || binding.workId !== expectedBinding.workId || binding.packageScope !== expectedBinding.packageScope || binding.verifiedSetScope !== expectedBinding.verifiedSetScope || binding.portableWorkId !== expectedBinding.portableWorkId
      || JSON.stringify(binding.identities ?? null) !== JSON.stringify(expectedBinding.identities ?? null)
      || folderFileName(binding) !== folderFileName(expectedBinding) || !await binding.handle.isSameEntry(expectedBinding.handle))) {
      throw new ProjectPackageError('The linked folder changed or is unavailable. Check its location before saving; browser work was left unchanged.');
    }
    assertFolderScope(namespace);
    if (!binding?.handle) throw new ProjectPackageError('The linked folder changed or is unavailable. The device Set remains unchanged.');
    if (binding.disconnected) throw new LocalFolderPermissionRequired('Reconnect this folder before saving. The browser Set remains unchanged.');
    if (binding.pendingMove) throw new ProjectPackageError('Finish or review the pending folder move before saving. Both locations remain available for review.');
    await readWorkBindingIndex(namespace);
    const ensureBindingCurrent = async () => {
      const current = await getLocalProjectWorkBinding(setId, namespace);
      const attached = await readAttachedBinding(namespace);
      assertFolderScope(namespace);
      if (!current || current.disconnected || current.sourceRevision !== binding.sourceRevision || current.workId !== binding.workId || current.packageScope !== binding.packageScope || current.verifiedSetScope !== binding.verifiedSetScope || current.portableWorkId !== binding.portableWorkId || folderFileName(current) !== folderFileName(binding)
        || JSON.stringify(current.identities ?? null) !== JSON.stringify(binding.identities ?? null)
        || !await current.handle.isSameEntry(binding.handle)
        || (options.requireSelected && (!attached || !await attached.handle.isSameEntry(binding.handle)))) {
        throw new ProjectPackageError('The selected folder link changed. The device Set remains available; check the folder before retrying.');
      }
      assertFolderScope(namespace);
    };
    await ensureBindingCurrent();
    let portableWorkId: string;
    let revision: string | undefined;
    if (options.asNew) {
      portableWorkId = `set-${globalThis.crypto.randomUUID()}`;
    } else {
      if (binding.packageScope === 'workspace') throw new ProjectPackageError('This folder contains a workspace backup, not a Set copy. The backup was left unchanged.');
      if (!binding.verifiedSetScope) throw new LocalFolderRevisionConflict('unverified');
      const fileHandle = await binding.handle.getFileHandle(folderFileName(binding));
      const decoded = await decodeProjectFile(await fileHandle.getFile());
      if (decoded.format !== 'cardforge-package' || !decoded.sourceRevision || decoded.document.cardSets.length !== 1) {
        throw new ProjectPackageError('This folder file is not a verified single-Set package. It was left unchanged.');
      }
      portableWorkId = decoded.document.cardSets[0]!.id;
      if (binding.portableWorkId && binding.portableWorkId !== portableWorkId) {
        throw new ProjectPackageError('This folder file contains a different Set. It was left unchanged; save a new copy instead.');
      }
      if (!binding.portableWorkId && decoded.sourceRevision !== binding.sourceRevision) {
        throw new LocalFolderRevisionConflict('changed');
      }
      if (decoded.sourceRevision !== binding.sourceRevision) throw new LocalFolderRevisionConflict('changed');
      revision = decoded.sourceRevision;
    }
    const fileName = options.asNew ? `project-${globalThis.crypto.randomUUID()}${CARDFORGE_PROJECT_FILE_EXTENSION}` : folderFileName(binding);
    const identities = options.asNew ? {} : structuredClone(binding.identities ?? {});
    const saved = await writeSnapshotToDirectory(binding.handle, options.asNew ? null : binding, setId, namespace, {
      fileName, portableWorkId, identities, expectedCurrentRevision: revision, asNew: options.asNew, assertCurrent: ensureBindingCurrent,
    });
    if (options.afterVerified) {
      try {
        const current = await getLocalProjectWorkBinding(setId, namespace);
        const attached = await readAttachedBinding(namespace);
        assertFolderScope(namespace);
        if (!current || current.sourceRevision !== saved.sourceRevision || folderFileName(current) !== folderFileName(saved)
          || !await current.handle.isSameEntry(saved.handle)
          || (options.requireSelected && (!attached || !await attached.handle.isSameEntry(saved.handle)))) {
          throw new ProjectPackageError('The folder link changed after saving. Review the saved copy before removing device work.');
        }
        await assertLocalProjectFolderRevisionCurrent(saved.handle, saved);
        assertFolderScope(namespace);
        await options.afterVerified(saved);
      }
      catch (error) { throw new LocalFolderSavedSourceRetainedError(saved, error); }
    }
    return saved;
  });
};

const openProjectDirectory = async (
  directory: FileSystemDirectoryHandle,
  namespace: string,
  expectedState: ReturnType<typeof useProjectStore.getState>,
  remembered?: LocalProjectFolderBinding & { workId: string },
  preserveActiveSet = false,
  assertCurrent?: () => void,
  selectedFileName?: string,
  expectedSelectedRevision?: string,
  updatePrimary = true,
): Promise<LocalProjectFolderBinding> => {
  assertFolderScope(namespace);
  let fileHandle: FileSystemFileHandle;
  try {
    fileHandle = await directory.getFileHandle(selectedFileName ?? folderFileName(remembered));
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') {
      throw new ProjectPackageError(`“${directory.name}” does not contain ${selectedFileName ?? folderFileName(remembered)}. Choose the saved file again; existing work was left unchanged.`);
    }
    throw error;
  }
  const file = await fileHandle.getFile();
  assertFolderScope(namespace);
  if (remembered) {
    // Decode and verify the archive once, then inspect its exact source revision
    // before materializing any assets into this account's browser workspace.
    const snapshot = await decodeCardForgeProjectPackage(file);
    assertFolderScope(namespace);
    const inspected = referenceCardForgeProjectSnapshotAssets(snapshot, (asset) => getBrowserProjectAssetReference(asset.id));
    if (inspected.cardSets.length !== 1) {
      throw new ProjectPackageError('This remembered folder no longer contains one current CardForge Set. Browser and folder work were left unchanged.');
    }
    if (!remembered.sourceRevision || snapshot.manifest.projectRevision !== remembered.sourceRevision) {
      throw new ProjectPackageError('The folder has changed or its saved revision is unavailable. Browser and folder work were left unchanged. Back up both copies before comparing them; do not save over the folder.');
    }
    if (remembered.portableWorkId && remembered.portableWorkId !== inspected.cardSets[0]!.id) {
      throw new ProjectPackageError('This folder file contains a different Set. Browser and folder work were left unchanged.');
    }
    if (useProjectStore.getState().cardSets.some((set) => set.id === remembered.workId)) return remembered;
    if (typeof navigator === 'undefined' || !navigator.locks?.request) {
      throw new ProjectPackageError('This browser cannot safely coordinate opening this linked folder Set across tabs. Your folder and device work remain unchanged.');
    }
    const importedDocument = await materializeBrowserProjectSnapshot(snapshot);
    assertFolderScope(namespace);
    // Reuse the shared mapping across tabs; replacing it would make a tab
    // that already opened this Set unable to restore its portable identities.
    const identities: ProjectDocumentIdentityMap = structuredClone(remembered.identities ?? {});
    identities.set = { ...identities.set, [importedDocument.cardSets[0]!.id]: remembered.workId };
    const document = mapProjectDocumentIdentity(importedDocument, identities, 'open');
    const existingTemplateIds = new Set(selectAllTemplates(expectedState).map((template) => template.id));
    if (document.userTemplates.some((template) => template.id && existingTemplateIds.has(template.id))) {
      throw new ProjectPackageError('This folder Set shares a Template identity with other device work. Open the Set file as an independent copy instead; the folder and device work remain unchanged.');
    }
    // Persist the inverse mapping before publishing remapped work into the
    // workspace, so a later save cannot silently replace portable identities.
    const mappedBinding = { ...remembered, identities };
    await writeStructuredBrowserValue(getWorkBindingStorageKey(remembered.workId, namespace), mappedBinding);
    assertFolderScope(namespace);
    await applyProjectDocumentToWorkspace(document, 'merge', { expectedState, preserveOutputPreferences: true, ...(preserveActiveSet ? { preserveActiveSet: true } : {}), ...(assertCurrent ? { assertCurrent } : {}) });
    assertFolderScope(namespace);
    return mappedBinding;
  }
  const snapshot = await decodeCardForgeProjectPackage(file);
  assertFolderScope(namespace);
  if (expectedSelectedRevision && snapshot.manifest.projectRevision !== expectedSelectedRevision) {
    throw new ProjectPackageError('The selected folder file changed. Review it before opening a copy; existing work was left unchanged.');
  }
  // Capture the account before materialization can write asset bytes. The
  // materializer retains that scope even if the active account changes later.
  const document = await materializeBrowserProjectSnapshot(snapshot);
  assertFolderScope(namespace);
  const imported = await applyProjectDocumentToWorkspace(document, 'copy', { expectedState });
  assertFolderScope(namespace);
  const binding: LocalProjectFolderBinding = {
    handle: directory,
    folderName: directory.name,
    sourceRevision: snapshot.manifest.projectRevision,
    lastSavedAt: file.lastModified ? new Date(file.lastModified).toISOString() : null,
    workId: document.cardSets.length === 1 ? imported.activeSetId : null,
    packageScope: document.cardSets.length === 1 ? 'set' : 'workspace',
    ...(document.cardSets.length === 1 ? { workName: document.cardSets[0]!.name } : {}),
    ...(document.cardSets.length === 1 ? { portableWorkId: document.cardSets[0]!.id } : {}),
    ...(selectedFileName && selectedFileName !== LOCAL_PROJECT_FILE_NAME ? { fileName: selectedFileName } : {}),
  };
  try {
    if (binding.workId && document.cardSets.length === 1) {
      await writeStructuredBrowserValue(getWorkBindingStorageKey(binding.workId, namespace), binding);
      await indexWorkBinding(binding.workId, namespace);
    }
    if (updatePrimary) await persistBinding(binding, namespace);
  } catch (error) {
    assertFolderScope(namespace);
    if (imported.activeSetId) throw new LocalFolderOpenedUnlinkedError(imported.activeSetId, namespace);
    throw error;
  }
  return binding;
};

export const openRememberedLocalProject = async (workId: string, options: { preserveActiveSet?: boolean; assertCurrent?: () => void } = {}): Promise<{ setId: string; sourceRevision: string }> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  return await serializeFolderSave(namespace, async () => {
  const expectedState = useProjectStore.getState();
  const binding = await getLocalProjectWorkBinding(workId, namespace);
  assertFolderScope(namespace);
  if (!binding?.handle) throw new ProjectPackageError('This folder link is unavailable. Add or reconnect the folder in Library → Locations.');
  if (binding.disconnected) throw new LocalFolderPermissionRequired('Reconnect this folder to open the saved Set. Browser and folder work remain unchanged.');
  const permission = await getPermission(binding.handle, false, 'read');
  assertFolderScope(namespace);
  if (permission !== 'granted') {
    throw new ProjectPackageError('This folder needs read permission again. Reconnect it in Library → Locations; CardForge will not request access in the background.');
  }
  const opened = await openProjectDirectory(binding.handle, namespace, expectedState, { ...binding, workId }, options.preserveActiveSet, options.assertCurrent);
  return { setId: workId, sourceRevision: opened.sourceRevision! };
  });
};

const openNamedProjectInDirectory = async (
  directory: FileSystemDirectoryHandle,
  fileName: string,
  namespace: string,
  expectedState: ReturnType<typeof useProjectStore.getState>,
  decision?: { choice: LocalFolderReconnectChoice; action: 'reconnect' | 'copy' },
  updatePrimary = true,
): Promise<LocalProjectFolderBinding> => {
  const matches: Array<LocalProjectFolderBinding & { workId: string }> = [];
  const missing: Array<LocalProjectFolderBinding & { workId: string }> = [];
  for (const workId of await readWorkBindingIndex(namespace)) {
    const binding = await getLocalProjectWorkBinding(workId, namespace);
    if (binding && await directory.isSameEntry(binding.handle)) {
      if (folderFileName(binding) === fileName) matches.push({ ...binding, workId });
      else if (binding.portableWorkId && !await fileExists(directory, folderFileName(binding))) missing.push({ ...binding, workId });
    }
    assertFolderScope(namespace);
  }
  if (matches.length > 1) throw new ProjectPackageError('More than one browser Set is linked to this file. Open the intended Set from Desk or Library; no work was changed.');
  let reconnect: (LocalProjectFolderBinding & { workId: string }) | undefined;
  let decisionMatched = false;
  if (!matches.length && missing.length) {
    const snapshot = await decodeCardForgeProjectPackage(await (await directory.getFileHandle(fileName)).getFile());
    assertFolderScope(namespace);
    const document = referenceCardForgeProjectSnapshotAssets(snapshot, (asset) => getBrowserProjectAssetReference(asset.id));
    const portableWorkId = document.cardSets.length === 1 ? document.cardSets[0]!.id : undefined;
    const candidates = missing.filter((binding) => binding.portableWorkId === portableWorkId);
    if (candidates.length > 1) throw new ProjectPackageError('More than one missing folder link matches this Set. Existing work was left unchanged; review the folder copies before opening.');
    const candidate = candidates[0];
    if (candidate && portableWorkId) {
      const choice: LocalFolderReconnectChoice = {
        namespace, fileName, sourceRevision: snapshot.manifest.projectRevision, portableWorkId,
        workId: candidate.workId, workName: candidate.workName ?? document.cardSets[0]!.name,
        previousFileName: folderFileName(candidate), previousRevision: candidate.sourceRevision,
      };
      if (!decision) throw new LocalFolderReconnectRequired(choice);
      if (JSON.stringify(decision.choice) !== JSON.stringify(choice)) throw new ProjectPackageError('The folder file or its saved link changed. Review the updated file before choosing again; existing work was left unchanged.');
      decisionMatched = true;
      if (decision.action === 'reconnect') reconnect = candidate;
    }
  }
  if (decision && !decisionMatched) throw new ProjectPackageError('The saved folder link changed. Review the file before choosing again; existing work was left unchanged.');
  if (reconnect && await fileExists(directory, decision!.choice.previousFileName)) throw new ProjectPackageError('The previous folder file is available again. Review both files before reconnecting; existing work was left unchanged.');
  const opened = await openProjectDirectory(directory, namespace, expectedState, matches[0] ?? reconnect, false, undefined, fileName, decision?.choice.sourceRevision, updatePrimary);
  const finalBinding = reconnect ? { ...opened, fileName } : opened;
  try {
    if (reconnect) {
      assertFolderScope(namespace);
      await writeStructuredBrowserValue(getWorkBindingStorageKey(reconnect.workId, namespace), finalBinding);
    }
    if (updatePrimary && (matches[0] || reconnect)) await persistBinding(finalBinding, namespace);
  } catch (error) {
    assertFolderScope(namespace);
    if (finalBinding.workId && useProjectStore.getState().cardSets.some((set) => set.id === finalBinding.workId)) {
      throw new LocalFolderOpenedUnlinkedError(finalBinding.workId, namespace);
    }
    throw error;
  }
  assertFolderScope(namespace);
  return finalBinding;
};

/** Open only the file selected from the currently presented folder. */
export const openSelectedProjectFromFolder = async (presented: LocalProjectFolderBinding, fileName: string, decision?: { choice: LocalFolderReconnectChoice; action: 'reconnect' | 'copy' }): Promise<LocalProjectFolderBinding> => {
  if (!fileName.toLowerCase().endsWith(CARDFORGE_PROJECT_FILE_EXTENSION) || /[\\/]/.test(fileName)) throw new ProjectPackageError('Choose a CardForge file from this folder.');
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const expectedState = useProjectStore.getState();
  return await serializeFolderSave(namespace, async () => {
    const known = await listKnownLocalProjectFolders();
    assertFolderScope(namespace);
    const selected = (await Promise.all(known.map(async (folder) => await folder.binding.handle.isSameEntry(presented.handle) ? folder : null))).find(Boolean);
    if (!selected || !selected.connected) throw new ProjectPackageError('The selected folder is disconnected. Reconnect it before opening a file.');
    if (await getPermission(selected.binding.handle, false, 'read') !== 'granted') throw new ProjectPackageError('Reconnect this folder to open its files.');
    assertFolderScope(namespace);
    return await openNamedProjectInDirectory(selected.binding.handle, fileName, namespace, expectedState, decision, false);
  });
};

export const openProjectFromFolder = async (): Promise<LocalProjectFolderBinding> => {
  const expectedState = useProjectStore.getState();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const directory = await chooseDirectory('read');
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  // A picker open is a user gesture; reading must not require write access.
  if (await getPermission(directory, false, 'read') !== 'granted') {
    throw new ProjectPackageError('The selected folder did not grant read access. Choose it again to open the saved Set.');
  }
  if (typeof navigator !== 'undefined' && typeof navigator.locks?.request === 'function') await reconnectFolderUnderLock(directory, namespace, true);
  else {
    const paused = await listLocalProjectWorkBindings();
    if ((await Promise.all(paused.map(async (binding) => Boolean(binding.disconnected && await binding.handle.isSameEntry(directory))))).some(Boolean)) requireFolderCoordination();
  }
  assertFolderScope(namespace);
  const directoryEntries = directory as FileSystemDirectoryHandle & { values?: () => AsyncIterable<FileSystemHandle> };
  const files: string[] = [];
  if (directoryEntries.values) {
    for await (const entry of directoryEntries.values()) {
      if (entry.kind === 'file' && entry.name.toLowerCase().endsWith(CARDFORGE_PROJECT_FILE_EXTENSION)) files.push(entry.name);
    }
  } else if (await fileExists(directory, LOCAL_PROJECT_FILE_NAME)) {
    files.push(LOCAL_PROJECT_FILE_NAME);
  }
  assertFolderScope(namespace);
  if (files.length !== 1) {
    const folder: LocalProjectFolderBinding = { handle: directory, folderName: directory.name, sourceRevision: null, lastSavedAt: null, folderOnly: true };
    return folder;
  }
  try {
    return await openNamedProjectInDirectory(directory, files[0]!, namespace, expectedState, undefined, false);
  } catch (error) {
    if (!(error instanceof LocalFolderReconnectRequired)) throw error;
    // A folder picker has no selected-file choice UI. Attach the directory so
    // the existing file list can present the reconnect-or-copy decision.
    const folder: LocalProjectFolderBinding = { handle: directory, folderName: directory.name, sourceRevision: null, lastSavedAt: null, folderOnly: true };
    return folder;
  }

  });
};

export const saveProjectToAttachedFolder = async (): Promise<LocalProjectFolderBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const binding = await readAttachedBinding(namespace);
  assertFolderScope(namespace);
  if (!binding?.handle) throw new ProjectPackageError('No local project folder is attached. Choose a folder first.');
  if (!binding.workId && binding.packageScope !== 'workspace') {
    throw new ProjectPackageError('Reopen this folder before saving so CardForge can verify whether it contains one Set or a workspace backup. Existing files were left unchanged.');
  }
  if (binding.workId) return await saveCardSetToAttachedFolder(binding.workId, binding);
  return await serializeFolderSave(namespace, async () => {
    const current = await readAttachedBinding(namespace);
    assertFolderScope(namespace);
    if (!current || current.workId || current.packageScope !== 'workspace' || current.sourceRevision !== binding.sourceRevision || !await current.handle.isSameEntry(binding.handle)) {
      throw new ProjectPackageError('The attached folder changed. The workspace backup was left unchanged.');
    }
    return await writeSnapshotToDirectory(current.handle, current, undefined, namespace);
  });
};

export const reconnectAttachedProjectFolder = async (presentedHandle?: FileSystemDirectoryHandle): Promise<LocalProjectFolderBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  // The panel already has this handle. Request permission before awaiting IDB,
  // so the browser still sees the explicit click's transient user activation.
  if (presentedHandle) await requireWritePermission(presentedHandle);
  return await serializeFolderSave(namespace, async () => {
  assertFolderScope(namespace);
  const binding = await readAttachedBinding(namespace);
  assertFolderScope(namespace);
  if (!binding?.handle) throw new ProjectPackageError('No local project folder is attached.');
  if (presentedHandle) {
    if (!await presentedHandle.isSameEntry(binding.handle)) {
      throw new ProjectPackageError('The selected folder changed while reconnecting. No folder binding was changed.');
    }
  } else {
    await requireWritePermission(binding.handle);
  }
  assertFolderScope(namespace);
  await persistBinding(binding, namespace);
  return binding;
  });
};

/** Request access to the folder the creator actually selected, without changing primary. */
export const reconnectKnownLocalProjectFolder = async (presented: LocalProjectFolderBinding, mode: FileSystemPermissionMode = 'readwrite'): Promise<void> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (mode === 'readwrite') await requireWritePermission(presented.handle);
  else if (await getPermission(presented.handle, true, 'read') !== 'granted') throw new LocalFolderPermissionRequired('CardForge needs read permission to reopen this folder. Existing files and browser work remain unchanged.');
  await serializeFolderSave(namespace, async () => {
    assertFolderScope(namespace);
    await reconnectFolderUnderLock(presented.handle, namespace, false);
  });
};

export const disconnectLocalProjectFolder = async (presented?: LocalProjectFolderBinding): Promise<void> => {
  requireFolderCoordination();
  const namespace = getScopedProjectStorageNamespace('project-assets');
  return await serializeFolderSave(namespace, async () => {
  const attached = await readAttachedBinding(namespace);
  assertFolderScope(namespace);
  const selected = presented ?? attached;
  if (!selected) return;
  const known = await listKnownLocalProjectFolders();
  if (!(await Promise.all(known.map(async (entry) => entry.connected && await entry.binding.handle.isSameEntry(selected.handle)))).some(Boolean)) throw new ProjectPackageError('The selected folder is no longer connected. Refresh before disconnecting.');
  const isPrimary = Boolean(attached && await attached.handle.isSameEntry(selected.handle));
  const bindings = await listLocalProjectWorkBindings();
  const matching = await Promise.all(bindings.map(async (binding) => ({
    workId: binding.workId,
    binding,
    matches: await selected.handle.isSameEntry(binding.handle),
  })));
  const registered = await readStructuredBrowserValue<LocalProjectFolderBinding[]>(`${namespace}:${LOCAL_FOLDER_LIST_KEY}`);
  if (registered !== null && !Array.isArray(registered)) throw new ProjectPackageError('Saved folder locations could not be read. Existing files and links were left unchanged.');
  const remainingFolders = await Promise.all((registered ?? []).map(async (folder) => await selected.handle.isSameEntry(folder.handle) ? { ...folder, disconnected: true } : folder));
  if (!(await Promise.all(remainingFolders.map(async (folder) => await selected.handle.isSameEntry(folder.handle)))).some(Boolean)) remainingFolders.push({ ...selected, disconnected: true });
  assertFolderScope(namespace);
  await writeStructuredBrowserChanges([
    ...matching.filter((entry) => entry.matches).map((entry) => {
      const { permission: _permission, writePermission: _writePermission, ...binding } = entry.binding;
      return { key: getWorkBindingStorageKey(entry.workId, namespace), value: { ...binding, disconnected: true } };
    }),
    { key: `${namespace}:${LOCAL_FOLDER_LIST_KEY}`, value: remainingFolders },
    ...(isPrimary ? [{ key: getBindingStorageKey(namespace), remove: true as const }] : []),
  ], () => assertFolderScope(namespace));
  assertFolderScope(namespace);
  notifyLocalProjectFolderChange();
  });
};

export const getLocalProjectFileName = () => LOCAL_PROJECT_FILE_NAME;
