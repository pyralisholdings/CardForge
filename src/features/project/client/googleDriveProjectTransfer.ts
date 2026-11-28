"use client";

import { ApiClientError, readApiError } from '@/infrastructure/http/clientResponses';
import { observeProviderBoundaryResponse } from '@/features/analytics/client/tracking';
import {
  createCardForgeProjectPackageBlob,
  ProjectPackageError,
} from '../lib/projectPackageCodec';
import { buildBrowserCardForgeProjectSnapshot, decodeBrowserProjectFile } from './browserProjectPackage';
import { verifyProjectPackageSnapshot } from '../lib/projectPackageWriter';
import { requireCompleteSingleSet } from './validateSingleSet';
import {
  GOOGLE_DRIVE_PROJECT_MIME_TYPE,
  GOOGLE_DRIVE_PROJECT_PROVIDER,
  isGoogleDriveFileId,
  isGoogleDriveProviderRevision,
  createGoogleDriveProviderRevision,
  type GoogleDriveProjectListResult,
  type GoogleDriveProjectSummary,
  type GoogleDriveUploadCompletion,
  type GoogleDriveUploadPrepareResult,
} from '../model/googleDriveProject';
import { isProjectPackageAssetId, type ProjectSourceDescriptor } from '../model/projectPackage';
import { useProjectStore } from '../store/workspaceStore';
import { getScopedProjectStorageNamespace } from '../persistence/projectPersistenceScope';
import {
  readStructuredBrowserValue,
  removeStructuredBrowserValue,
  writeStructuredBrowserValue,
} from '../persistence/structuredBrowserStorage';
import {
  applyProjectDocumentToWorkspace,
  captureCardSetProjectDocument,
  captureCurrentProjectDocument,
  hasProjectDocumentStateChanged,
} from './projectWorkspaceDocument';
import type { ProjectDocumentV1 } from '../model/projectDocument';
import { mapProjectDocumentIdentity, type ProjectDocumentIdentityMap } from '../model/projectDocumentIdentity';
import { primeProjectBinaryAssetUrls } from './useProjectBinaryAssetUrl';

const GOOGLE_DRIVE_BINDING_KEY = 'google-drive-project-binding';
const GOOGLE_DRIVE_WORK_BINDING_KEY = 'google-drive-work-binding';
const GOOGLE_DRIVE_DISCONNECT_REVIEW_KEY = 'google-drive-disconnect-review';
export const GOOGLE_DRIVE_WORKING_COPY_REFRESHED_EVENT = 'cardforge:google-drive-working-copy-refreshed';

const assertBindingScope = (namespace: string) => {
  if (getScopedProjectStorageNamespace('project-assets') !== namespace) {
    throw new ProjectPackageError('The browser account changed during the Drive action. Reload the correct account and check Drive before another save.');
  }
};

export interface GoogleDriveProjectBinding {
  accountId?: string;
  fileId: string;
  name: string;
  providerRevision: string;
  projectRevision: string;
  lastSavedAt: string;
  webViewLink: string | null;
  workId?: string | null;
  packageScope?: 'set' | 'workspace';
  portableWorkId?: string | null;
  identities?: ProjectDocumentIdentityMap;
  runtimeSetIds?: string[];
  /** Revision of the decoded browser representation at the last explicit save/open. */
  localProjectRevision?: string;
}

const findOpenDriveBinding = async (fileId: string, accountId: string): Promise<GoogleDriveProjectBinding | null> => {
  const bindings = await Promise.all(useProjectStore.getState().cardSets.map((set) => getGoogleDriveWorkBinding(set.id)));
  return bindings.find((binding) => binding?.fileId === fileId && binding.accountId === accountId) ?? null;
};

const getBindingStorageKey = (namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${GOOGLE_DRIVE_BINDING_KEY}`
);

// The attachment pointer is shared by independent Sets. Keep its tiny local
// commits ordered too, without serializing their provider uploads.
export const persistGoogleDriveProjectAttachment = (binding: GoogleDriveProjectBinding, namespace: string): Promise<void> => (
  serializeDriveSave(namespace, `${namespace}:drive-attachment`, async () => {
    assertBindingScope(namespace);
    await writeStructuredBrowserValue(getBindingStorageKey(namespace), binding.workId ? { workId: binding.workId } : binding);
  }, false)
);

const removeDriveAttachment = (
  namespace: string,
  matches: (value: GoogleDriveProjectBinding | { workId: string } | null) => boolean,
): Promise<void> => serializeDriveSave(namespace, `${namespace}:drive-attachment`, async () => {
  const value = await readStructuredBrowserValue<GoogleDriveProjectBinding | { workId: string }>(getBindingStorageKey(namespace));
  assertBindingScope(namespace);
  if (matches(value)) await removeStructuredBrowserValue(getBindingStorageKey(namespace));
}, false);

const attachmentMatches = (value: GoogleDriveProjectBinding | { workId: string } | null, binding: GoogleDriveProjectBinding) => (
  value?.workId ? value.workId === binding.workId : (value as GoogleDriveProjectBinding | null)?.fileId === binding.fileId
);

const getWorkBindingStorageKey = (workId: string, namespace = getScopedProjectStorageNamespace('project-assets')) => (
  `${namespace}:${GOOGLE_DRIVE_WORK_BINDING_KEY}:${workId}`
);

const persistWorkBinding = async (workId: string, binding: GoogleDriveProjectBinding, namespace: string): Promise<void> => {
  assertBindingScope(namespace);
  await writeStructuredBrowserValue(getWorkBindingStorageKey(workId, namespace), { ...binding, workId });
};

/** A confirmed provider write must not become an apparently failed upload when local bookkeeping fails. */
export class GoogleDriveUnknownCommitError extends ProjectPackageError {
  readonly code = 'source_commit_unknown';
  readonly retryable = false;

  constructor(message = 'Drive may have saved this revision, but CardForge could not prove the final provider receipt. Browser work is unchanged. Reload Drive and compare the current revision before another save; do not repeat this upload blindly.') {
    super(message);
    this.name = 'GoogleDriveUnknownCommitError';
  }
}

export class GoogleDriveSaveLinkageError extends ProjectPackageError {
  readonly code = 'source_committed_linkage_refresh_required';
  readonly sourceCommitted = true;
  readonly retryable = false;
  readonly sourceReceipt: Readonly<GoogleDriveProjectBinding>;

  constructor(binding: GoogleDriveProjectBinding, cause: unknown) {
    super('Drive saved the file, but CardForge could not finish recording its browser link. Keep the browser work. Return to the correct account, check the saved file in Drive, and restore its link before another save; do not repeat the upload blindly.');
    this.name = 'GoogleDriveSaveLinkageError';
    this.sourceReceipt = structuredClone(binding);
    this.cause = cause;
  }
}

/** Browser-only serialization shared by autosave, manual Save and destination changes. */
const activeDriveTargetSaves = new Map<string, Promise<void>>();
const unresolvedDriveTargetSaves = new Map<string, GoogleDriveUnknownCommitError | GoogleDriveSaveLinkageError>();
const driveWorkKey = (namespace: string, workId: string) => `${namespace}:drive-work:${workId}`;
const driveTargetKey = (namespace: string, binding: Pick<GoogleDriveProjectBinding, 'fileId'> | null) => (
  binding ? `${namespace}:drive-file:${binding.fileId}` : null
);

export const getGoogleDriveSaveBarrier = (
  binding: Pick<GoogleDriveProjectBinding, 'fileId'> | null,
  namespace = getScopedProjectStorageNamespace('project-assets'),
  workId = 'workspace',
): GoogleDriveUnknownCommitError | GoogleDriveSaveLinkageError | null => {
  const key = driveTargetKey(namespace, binding) ?? driveWorkKey(namespace, workId);
  return unresolvedDriveTargetSaves.get(key) ?? null;
};

/** A manual Save and autosave share the same browser target until the prior receipt settles. */
export const waitForGoogleDriveTargetSave = async (
  binding: Pick<GoogleDriveProjectBinding, 'fileId'> | null,
  namespace = getScopedProjectStorageNamespace('project-assets'),
  workId?: string,
): Promise<void> => {
  if (workId) await activeDriveTargetSaves.get(`${namespace}:drive-commitment:${workId}`);
  const key = driveTargetKey(namespace, binding) ?? (workId ? driveWorkKey(namespace, workId) : null);
  if (key) await activeDriveTargetSaves.get(key);
};

/** Binding changes (F → independent F2) must not inherit the old file's hold. */
export const isSameGoogleDriveTarget = (
  left: Pick<GoogleDriveProjectBinding, 'fileId' | 'accountId'> | null,
  right: Pick<GoogleDriveProjectBinding, 'fileId' | 'accountId'> | null,
): boolean => left?.fileId === right?.fileId && left?.accountId === right?.accountId;

/** Test isolation only; never clears a real browser's unresolved provider outcome. */
export const resetGoogleDriveTargetSaveStateForTests = () => {
  activeDriveTargetSaves.clear();
  unresolvedDriveTargetSaves.clear();
};

/** Clear only a provider-confirmed receipt whose exact browser linkage was repaired. */
export const clearConfirmedGoogleDriveLinkBarrier = (
  repaired: GoogleDriveProjectBinding,
  namespace = getScopedProjectStorageNamespace('project-assets'),
): void => {
  const keys = [driveTargetKey(namespace, repaired)!, driveWorkKey(namespace, repaired.workId ?? 'workspace')];
  for (const key of keys) {
    const blocked = unresolvedDriveTargetSaves.get(key);
    if (blocked instanceof GoogleDriveSaveLinkageError
      && blocked.sourceReceipt.fileId === repaired.fileId
      && blocked.sourceReceipt.providerRevision === repaired.providerRevision
      && blocked.sourceReceipt.projectRevision === repaired.projectRevision
      && blocked.sourceReceipt.accountId === repaired.accountId
      && blocked.sourceReceipt.workId === repaired.workId) {
      unresolvedDriveTargetSaves.delete(key);
    }
  }
};

const serializeDriveSave = async <T>(
  namespace: string,
  key: string,
  save: () => Promise<T>,
  captureFailure: boolean,
): Promise<T> => {
  const previous = activeDriveTargetSaves.get(key);
  const attempt = (async () => {
    if (previous) await previous;
    assertBindingScope(namespace);
    const blocked = captureFailure ? unresolvedDriveTargetSaves.get(key) : null;
    if (blocked) throw blocked; // Never turn a lost receipt into a second PUT.
    try {
      return await save();
    } catch (error) {
      if (captureFailure && (error instanceof GoogleDriveUnknownCommitError || error instanceof GoogleDriveSaveLinkageError)) {
        if (error instanceof GoogleDriveSaveLinkageError) {
          unresolvedDriveTargetSaves.set(driveTargetKey(namespace, error.sourceReceipt)!, error);
        }
        unresolvedDriveTargetSaves.set(key, error);
      }
      throw error;
    }
  })();
  const settled = attempt.then(() => undefined, () => undefined);
  activeDriveTargetSaves.set(key, settled);
  try {
    return await attempt;
  } finally {
    if (activeDriveTargetSaves.get(key) === settled) activeDriveTargetSaves.delete(key);
  }
};

export const serializeGoogleDriveTargetSave = <T>(
  namespace: string,
  binding: Pick<GoogleDriveProjectBinding, 'fileId'> | null,
  save: () => Promise<T>,
  workId = 'workspace',
): Promise<T> => serializeDriveSave(namespace,
  driveTargetKey(namespace, binding) ?? driveWorkKey(namespace, workId), save, true);

// Always acquire work before file. Save as new changes the same work's binding,
// even though it deliberately does not reuse the old provider destination.
export const serializeGoogleDriveWorkCommitment = <T>(namespace: string, workId: string, save: () => Promise<T>) => (
  serializeDriveSave(namespace, `${namespace}:drive-commitment:${workId}`, save, false)
);

/** Only used after uploadPackage returned a usable provider receipt. Never retries or deletes source work. */
const persistSavedDriveBinding = async (binding: GoogleDriveProjectBinding, namespace: string): Promise<void> => {
  try {
    if (binding.workId) await persistWorkBinding(binding.workId, binding, namespace);
    await persistGoogleDriveProjectAttachment(binding, namespace);
    assertBindingScope(namespace);
  } catch (error) {
    throw new GoogleDriveSaveLinkageError(binding, error);
  }
};

const validateBinding = (binding: GoogleDriveProjectBinding | null): GoogleDriveProjectBinding | null => {
  if (binding && (!isGoogleDriveFileId(binding.fileId) || (!isGoogleDriveProviderRevision(binding.providerRevision) && !/^\d{1,80}$/.test(binding.providerRevision)) || !isProjectPackageAssetId(binding.projectRevision))) {
    throw new ProjectPackageError('The saved Set location is unreadable. Reopen the Drive file before saving.');
  }
  return binding;
};

export const getGoogleDriveWorkBinding = async (workId: string, namespace = getScopedProjectStorageNamespace('project-assets')): Promise<GoogleDriveProjectBinding | null> => (
  validateBinding(await readStructuredBrowserValue<GoogleDriveProjectBinding>(getWorkBindingStorageKey(workId, namespace)))
);

export const getGoogleDriveProjectBinding = async (): Promise<GoogleDriveProjectBinding | null> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const attached = await readStructuredBrowserValue<GoogleDriveProjectBinding | { workId: string }>(getBindingStorageKey(namespace));
  assertBindingScope(namespace);
  if (!attached?.workId) return validateBinding(attached as GoogleDriveProjectBinding | null);
  const binding = await getGoogleDriveWorkBinding(attached.workId, namespace);
  assertBindingScope(namespace);
  if (!binding) throw new ProjectPackageError('The attached Set location is unavailable. Reopen the provider file before saving; existing files were left unchanged.');
  return binding;
};

export const disconnectGoogleDriveProjectBinding = async (): Promise<void> => {
  await removeDriveAttachment(getScopedProjectStorageNamespace('project-assets'), () => true);
};

export const getGoogleDriveProjectSourceDescriptor = async (): Promise<ProjectSourceDescriptor> => {
  const binding = await getGoogleDriveProjectBinding();
  return {
    provider: binding ? GOOGLE_DRIVE_PROJECT_PROVIDER : 'browser',
    displayName: binding?.name ?? 'This browser',
    externalId: binding?.fileId ?? null,
    sourceRevision: binding?.projectRevision ?? null,
    lastSavedAt: binding?.lastSavedAt ?? null,
    serverReachable: Boolean(binding),
  };
};

export const loadGoogleDriveProjectLibraryFromProvider = async (): Promise<GoogleDriveProjectListResult> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  let cursor: string | null = null;
  let connection: GoogleDriveProjectListResult['connection'] | null = null;
  let selectedFolder: GoogleDriveProjectListResult['selectedFolder'];
  const projects: GoogleDriveProjectListResult['projects'] = [];
  const seenCursors = new Set<string>();
  do {
    const params = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const response = await observeProviderBoundaryResponse('google_drive', 'project_list', () => (
      fetch(`/api/project-sources/google-drive${params}`, { cache: 'no-store' })
    ));
    if (!response.ok) throw await readApiError(response, 'Unable to load Google Drive projects.');
    const page = await response.json() as GoogleDriveProjectListResult;
    if (connection && (!connection.accountId || !page.connection.accountId || connection.accountId !== page.connection.accountId || connection.rootFolderId !== page.connection.rootFolderId)) {
      throw new ProjectPackageError('The Drive connection changed while listing projects. Refresh the selected folder.');
    }
    if (page.connection.accountId && page.projects.some((project) => project.accountId !== page.connection.accountId)) {
      throw new ProjectPackageError('Google Drive returned projects from a different connected account. Refresh the selected folder.');
    }
    connection = page.connection;
    selectedFolder = page.selectedFolder;
    projects.push(...page.projects);
    const next = page.nextPageToken ?? null;
    if (!next) {
      cursor = null;
    } else {
      if (seenCursors.has(next)) throw new ProjectPackageError('Google Drive repeated a project-list page. Refresh before treating this folder as complete.');
      seenCursors.add(next);
      cursor = next;
    }
  } while (cursor);
  if (!connection) throw new ProjectPackageError('Google Drive did not return a project-library connection state.');
  assertBindingScope(namespace);
  return { connection, projects, selectedFolder, nextPageToken: null };
};

/** Re-read device bindings after a shared provider read; the workspace may have changed while it was in flight. */
export const attachGoogleDriveWorkBindings = async (library: GoogleDriveProjectListResult): Promise<GoogleDriveProjectListResult> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const bindings = await Promise.all(useProjectStore.getState().cardSets.map((set) => getGoogleDriveWorkBinding(set.id)));
  assertBindingScope(namespace);
  return { ...library, projects: library.projects.map((project) => ({
    ...project,
    thumbnailLink: project.thumbnailLink ? `/api/project-sources/google-drive/${encodeURIComponent(project.fileId)}/thumbnail` : null,
    localWorkId: bindings.find((binding) => binding?.fileId === project.fileId
      && binding.accountId === project.accountId)?.workId ?? undefined,
  })) };
};

export const loadGoogleDriveProjectLibrary = async (): Promise<GoogleDriveProjectListResult> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const library = await loadGoogleDriveProjectLibraryFromProvider();
  assertBindingScope(namespace);
  return attachGoogleDriveWorkBindings(library);
};


export const probeGoogleDriveProject = async (
  binding: Pick<GoogleDriveProjectBinding, 'fileId' | 'accountId'>,
): Promise<GoogleDriveProjectSummary> => {
  const response = await observeProviderBoundaryResponse('google_drive', 'project_list', () => (
    fetch(`/api/project-sources/google-drive/${encodeURIComponent(binding.fileId)}?metadata=1`, { cache: 'no-store' })
  ));
  if (!response.ok) throw await readApiError(response, 'Unable to check the Google Drive project.');
  const project = await response.json() as GoogleDriveProjectSummary;
  if (project.fileId !== binding.fileId || !isGoogleDriveProviderRevision(project.providerRevision)) {
    throw new ProjectPackageError('Drive returned an unreadable project revision while checking for shared updates.');
  }
  if (binding.accountId && project.accountId !== binding.accountId) {
    throw new ProjectPackageError('The connected Google account changed. Reload Drive before refreshing this document.');
  }
  return project;
};

const createProjectPackage = async (name: string, workId?: string, identities?: ProjectDocumentIdentityMap) => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const expectedState = useProjectStore.getState();
  const document = workId ? await captureCardSetProjectDocument(workId) : await captureCurrentProjectDocument();
  const localSnapshot = await buildBrowserCardForgeProjectSnapshot({ document, name });
  const snapshot = identities
    ? await buildBrowserCardForgeProjectSnapshot({ document: mapProjectDocumentIdentity(document, identities, 'save'), name })
    : localSnapshot;
  const blob = await createCardForgeProjectPackageBlob(snapshot);
  assertBindingScope(namespace);
  if (hasProjectDocumentStateChanged(expectedState, useProjectStore.getState())) {
    throw new ProjectPackageError('The Set changed while preparing its Drive save. Retry with the current work.');
  }
  return { document, snapshot, blob, localProjectRevision: localSnapshot.manifest.projectRevision };
};

const getLocalProjectRevision = async (name: string, workId: string): Promise<string> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const expectedState = useProjectStore.getState();
  const document = await captureCardSetProjectDocument(workId);
  const snapshot = await buildBrowserCardForgeProjectSnapshot({ document, name });
  await verifyProjectPackageSnapshot(snapshot);
  assertBindingScope(namespace);
  if (hasProjectDocumentStateChanged(expectedState, useProjectStore.getState())) {
    throw new ProjectPackageError('The Set changed while preparing its Drive save. Retry with the current work.');
  }
  return snapshot.manifest.projectRevision;
};

const prepareUpload = async ({
  name,
  size,
  projectRevision,
  binding,
  workId,
  thumbnail,
  expectedDestination,
}: {
  name: string;
  size: number;
  projectRevision: string;
  binding: GoogleDriveProjectBinding | null;
  workId?: string | null;
  thumbnail?: string | null;
  expectedDestination?: { accountId: string; folderId: string };
}): Promise<GoogleDriveUploadPrepareResult> => {
  const response = await observeProviderBoundaryResponse('google_drive', 'project_prepare', () => fetch('/api/project-sources/google-drive/prepare', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      size,
      projectRevision,
      thumbnail,
      fileId: binding?.fileId ?? null,
      expectedProviderRevision: binding?.providerRevision ?? null,
      expectedProjectRevision: binding?.projectRevision ?? null,
      expectedAccountId: expectedDestination?.accountId ?? binding?.accountId ?? null,
      expectedFolderId: expectedDestination?.folderId ?? null,
      workId: workId ?? null,
    }),
  }));
  if (!response.ok) throw await readApiError(response, 'Unable to prepare the Google Drive project save.');
  return await response.json() as GoogleDriveUploadPrepareResult;
};

const parseUploadCompletion = async (response: Response): Promise<GoogleDriveUploadCompletion> => {
  let result: GoogleDriveUploadCompletion;
  try { result = await response.json() as GoogleDriveUploadCompletion; } catch {
    throw new GoogleDriveUnknownCommitError('Drive may have saved the file, but its receipt was unreadable. Check the file’s current revision in Drive before another save; do not repeat this upload blindly.');
  }
  if (!result || typeof result !== 'object' || !isGoogleDriveFileId(result.id) || typeof result.headRevisionId !== 'string' || !result.headRevisionId.trim()) {
    throw new GoogleDriveUnknownCommitError('Drive may have saved the file, but its receipt has no usable revision. Check the file’s current revision in Drive before another save; do not repeat this upload blindly.');
  }
  return result;
};

const nextResumableOffset = (rangeHeader: string | null, totalBytes: number): number => {
  if (!rangeHeader) return 0;
  const match = /^bytes=0-(\d+)$/u.exec(rangeHeader.trim());
  if (!match) throw new GoogleDriveUnknownCommitError('Drive returned an unreadable resumable-upload range after an attempted save. Browser work is unchanged; check Drive before retrying.');
  const lastByte = Number(match[1]);
  if (!Number.isSafeInteger(lastByte) || lastByte < 0 || lastByte >= totalBytes) {
    throw new GoogleDriveUnknownCommitError('Drive returned an invalid resumable-upload range after an attempted save. Browser work is unchanged; check Drive before retrying.');
  }
  return lastByte + 1;
};

const uploadRequest = async (
  sessionUrl: string,
  body: Blob | null,
  contentRange: string,
): Promise<Response> => await observeProviderBoundaryResponse('google_drive', 'project_upload', () => fetch(sessionUrl, {
  method: 'PUT',
  headers: {
    ...(body ? { 'Content-Type': GOOGLE_DRIVE_PROJECT_MIME_TYPE } : {}),
    'Content-Range': contentRange,
  },
  ...(body ? { body } : {}),
}));

const recoverResumableUpload = async (
  plan: GoogleDriveUploadPrepareResult,
  blob: Blob,
): Promise<GoogleDriveUploadCompletion> => {
  let offset = 0;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let statusResponse: Response;
    try {
      statusResponse = await uploadRequest(plan.uploadSessionUrl, null, `bytes */${blob.size}`);
    } catch {
      continue;
    }
    if (statusResponse.ok) return await parseUploadCompletion(statusResponse);
    if (statusResponse.status === 404) {
      throw new GoogleDriveUnknownCommitError('The Drive upload session can no longer prove whether the attempted revision committed. Browser work is unchanged. Reload Drive and compare the current revision before another save; do not repeat this upload blindly.');
    }
    if (statusResponse.status !== 308) {
      if (statusResponse.status >= 500) continue;
      const text = await statusResponse.text().catch(() => '');
      throw new ProjectPackageError(text ? `Google Drive could not recover the interrupted upload. ${text.slice(0, 240)}` : 'Google Drive could not recover the interrupted upload.');
    }

    offset = nextResumableOffset(statusResponse.headers.get('Range'), blob.size);
    if (offset >= blob.size) continue;
    const remaining = blob.slice(offset);
    let resumeResponse: Response;
    try {
      resumeResponse = await uploadRequest(
        plan.uploadSessionUrl,
        remaining,
        `bytes ${offset}-${blob.size - 1}/${blob.size}`,
      );
    } catch {
      continue;
    }
    if (resumeResponse.ok) return await parseUploadCompletion(resumeResponse);
    if (resumeResponse.status === 308) {
      offset = nextResumableOffset(resumeResponse.headers.get('Range'), blob.size);
      continue;
    }
    if (resumeResponse.status >= 500) continue;
    const text = await resumeResponse.text().catch(() => '');
    throw new ProjectPackageError(text ? `Google Drive did not accept the resumed project upload. ${text.slice(0, 240)}` : 'Google Drive did not accept the resumed project upload.');
  }
  throw new GoogleDriveUnknownCommitError('The Drive upload response remains uncertain after recovery checks. Browser work is unchanged. Check the current Drive revision before another save; do not repeat this upload blindly.');
};

const uploadPackage = async (
  plan: GoogleDriveUploadPrepareResult,
  blob: Blob,
): Promise<GoogleDriveUploadCompletion> => {
  let response: Response;
  try {
    response = await uploadRequest(
      plan.uploadSessionUrl,
      blob,
      `bytes 0-${blob.size - 1}/${blob.size}`,
    );
  } catch {
    return await recoverResumableUpload(plan, blob);
  }
  if (response.ok) {
    try {
      return await parseUploadCompletion(response);
    } catch {
      return await recoverResumableUpload(plan, blob);
    }
  }
  if (response.status === 308 || response.status >= 500) {
    return await recoverResumableUpload(plan, blob);
  }
  const text = await response.text().catch(() => '');
  throw new ProjectPackageError(text ? `Google Drive did not accept the project upload. ${text.slice(0, 240)}` : 'Google Drive did not accept the project upload.');
};

const toBinding = async ({
  completed,
  projectRevision,
  fallbackName,
  workId,
}: {
  completed: GoogleDriveUploadCompletion;
  projectRevision: string;
  fallbackName: string;
  workId?: string | null;
}): Promise<GoogleDriveProjectBinding> => ({
  fileId: completed.id,
  name: completed.name || fallbackName,
  providerRevision: await createGoogleDriveProviderRevision(completed.headRevisionId!),
  projectRevision,
  lastSavedAt: completed.modifiedTime && !Number.isNaN(Date.parse(completed.modifiedTime))
    ? completed.modifiedTime
    : new Date().toISOString(),
  webViewLink: completed.webViewLink ?? null,
  workId: workId ?? null,
  packageScope: workId ? 'set' : 'workspace',
});

export const saveCurrentProjectToGoogleDrive = async ({
  name,
  asNew = false,
  renderThumbnail,
}: {
  name: string;
  asNew?: boolean;
  renderThumbnail?: (document: ProjectDocumentV1) => Promise<string | null>;
}): Promise<GoogleDriveProjectBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const initial = asNew ? null : await getGoogleDriveProjectBinding();
  assertBindingScope(namespace);
  if (initial?.workId) return saveCardSetToGoogleDrive({ setId: initial.workId, name, renderThumbnail });
  return serializeGoogleDriveWorkCommitment(namespace, 'workspace', async () => {
    const resolved = asNew ? null : await getGoogleDriveProjectBinding();
    return serializeGoogleDriveTargetSave(namespace, resolved, async () => {
      const existing = asNew ? null : await getGoogleDriveProjectBinding();
      assertBindingScope(namespace);
      if (initial && existing?.fileId !== initial.fileId) {
        throw new ProjectPackageError('The Drive target changed while another save completed. Reopen the current file before saving.');
      }
      if (existing && existing.packageScope !== 'workspace') {
        throw new ProjectPackageError('Reopen this Drive file before saving so CardForge can verify whether it contains one Set or a workspace backup. Existing files were left unchanged.');
      }
      if (existing?.runtimeSetIds) {
        throw new ProjectPackageError('This file contains multiple Sets. Save a new workspace backup or save each Set separately; the original Drive file was left unchanged.');
      }
      const { document, snapshot, blob } = await createProjectPackage(name);
      const thumbnail = await renderThumbnail?.(document) ?? null;
      assertBindingScope(namespace);
      const plan = await prepareUpload({
        name: snapshot.manifest.name,
        size: blob.size,
        projectRevision: snapshot.manifest.projectRevision,
        binding: existing,
        workId: null,
        thumbnail,
      });
      assertBindingScope(namespace);
      const completed = await uploadPackage(plan, blob);
      const binding = await toBinding({
        completed,
        projectRevision: snapshot.manifest.projectRevision,
        fallbackName: plan.name,
        workId: null,
      });
      await persistSavedDriveBinding(binding, namespace);
      return binding;
    }, 'workspace');
  });
};

export const saveCardSetToGoogleDrive = async ({
  setId,
  name,
  asNew = false,
  renderThumbnail,
  expectedBinding,
  expectedDestination,
  expectedLocalProjectRevision,
  signal,
}: {
  setId: string;
  name: string;
  asNew?: boolean;
  renderThumbnail?: (document: ProjectDocumentV1) => Promise<string | null>;
  expectedBinding?: Pick<GoogleDriveProjectBinding, 'fileId' | 'accountId' | 'providerRevision' | 'projectRevision'> | null;
  expectedDestination?: { accountId: string; folderId: string };
  expectedLocalProjectRevision?: string;
  signal?: AbortSignal;
}): Promise<GoogleDriveProjectBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const initial = asNew ? null : await getGoogleDriveWorkBinding(setId);
  assertBindingScope(namespace);
  return serializeGoogleDriveWorkCommitment(namespace, setId, async () => {
    signal?.throwIfAborted();
    const resolved = asNew ? null : await getGoogleDriveWorkBinding(setId);
    return serializeGoogleDriveTargetSave(namespace, resolved, async () => {
      signal?.throwIfAborted();
      const existing = asNew ? null : await getGoogleDriveWorkBinding(setId);
      assertBindingScope(namespace);
      if (expectedBinding === null && existing) {
        throw new ProjectPackageError('A Drive location was linked after this move opened. Review the current destination; browser work was left unchanged.');
      }
      if (expectedBinding && (!existing || !isSameGoogleDriveTarget(existing, expectedBinding)
        || existing.providerRevision !== expectedBinding.providerRevision
        || existing.projectRevision !== expectedBinding.projectRevision)) {
        throw new ProjectPackageError('The linked Drive document changed. Check its location before saving; browser work was left unchanged.');
      }
      if (existing && !existing.localProjectRevision) {
        throw new ProjectPackageError('Cannot compare this browser copy with Drive. Compare the Drive file or use Save & move to create an independent copy; existing work was left unchanged.');
      }
      if (expectedLocalProjectRevision && existing?.localProjectRevision !== expectedLocalProjectRevision) {
        throw new ProjectPackageError('The browser baseline changed before saving. Compare the Drive file or use Save & move for an independent copy; browser work was left unchanged.');
      }
      if (initial && existing?.fileId !== initial.fileId) {
        throw new ProjectPackageError('The Set’s Drive target changed while another save completed. Reopen the current file before saving.');
      }
      if (existing?.packageScope === 'workspace') {
        throw new ProjectPackageError('This Set came from a multi-Set workspace file. Use Save as new to create its own Drive document; the workspace file was left unchanged.');
      }
      // A first save keeps the existing local IDs as portable IDs. Record that
      // identity map while encoding so the saved document can refresh in place.
      const identities = structuredClone(existing?.identities ?? {});
      const { document, snapshot, blob, localProjectRevision } = await createProjectPackage(name, setId, identities);
      const thumbnail = await renderThumbnail?.(document) ?? null;
      assertBindingScope(namespace);
      signal?.throwIfAborted();
      const plan = await prepareUpload({
        name: snapshot.manifest.name,
        size: blob.size,
        projectRevision: snapshot.manifest.projectRevision,
        binding: existing,
        workId: existing?.portableWorkId ?? setId,
        thumbnail,
        expectedDestination,
      });
      assertBindingScope(namespace);
      if (expectedDestination && plan.accountId !== expectedDestination.accountId) {
        throw new ProjectPackageError('The connected Drive account changed before upload. The device Set was left unchanged.');
      }
      signal?.throwIfAborted();
      const completed = await uploadPackage(plan, blob);
      if (expectedDestination && (
        !completed.parents?.includes(expectedDestination.folderId)
        || completed.appProperties?.cardforgeProjectRevision !== snapshot.manifest.projectRevision
        || Number(completed.size) !== blob.size
        || (existing && completed.id !== existing.fileId)
      )) {
        throw new GoogleDriveUnknownCommitError('Drive accepted the upload, but its receipt did not verify the selected folder and Set revision. The device Set was left unchanged. Check Drive before repeating the move.');
      }
      const binding = await toBinding({
        completed,
        projectRevision: snapshot.manifest.projectRevision,
        fallbackName: plan.name,
        workId: setId,
      });
      Object.assign(binding, {
        accountId: plan.accountId ?? existing?.accountId,
        portableWorkId: existing?.portableWorkId ?? setId,
        identities,
        runtimeSetIds: [setId],
        localProjectRevision,
      });
      await persistSavedDriveBinding(binding, namespace);
      return binding;
    }, setId);
  });
};

const downloadGoogleDriveProject = async (
  summary: Pick<GoogleDriveProjectSummary, 'fileId' | 'name' | 'accountId'>,
  requireSingleSet = false,
) => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const response = await observeProviderBoundaryResponse('google_drive', 'project_download', () => (
    fetch(`/api/project-sources/google-drive/${encodeURIComponent(summary.fileId)}`, { cache: 'no-store' })
  ));
  if (!response.ok) throw await readApiError(response, 'Unable to download the Google Drive project.');
  const providerRevision = response.headers.get('X-CardForge-Provider-Revision') ?? '';
  const accountId = response.headers.get('X-CardForge-Provider-Account') ?? '';
  if (summary.accountId && accountId !== summary.accountId) {
    throw new ProjectPackageError('The connected Google account changed. Reload Drive before opening this document.');
  }
  const projectRevision = response.headers.get('X-CardForge-Project-Revision') ?? '';
  const modifiedAt = response.headers.get('X-CardForge-Project-Modified-At') ?? new Date().toISOString();
  if (!accountId || !isGoogleDriveProviderRevision(providerRevision) || !isProjectPackageAssetId(projectRevision)) {
    throw new ProjectPackageError('The Google Drive project response did not include valid source revisions.');
  }
  const blob = await response.blob();
  assertBindingScope(namespace);
  const file = new File([blob], summary.name, { type: GOOGLE_DRIVE_PROJECT_MIME_TYPE, lastModified: Date.parse(modifiedAt) || Date.now() });
  const decoded = await decodeBrowserProjectFile(file, requireSingleSet ? requireCompleteSingleSet : undefined);
  assertBindingScope(namespace);
  if (decoded.format !== 'cardforge-package' || decoded.sourceRevision !== projectRevision) {
    throw new ProjectPackageError('The downloaded Google Drive project does not match its source revision.');
  }
  return { decoded, accountId, providerRevision, projectRevision, modifiedAt };
};

const downloadedBinding = ({
  summary,
  providerRevision,
  projectRevision,
  modifiedAt,
  workId = null,
}: {
  summary: Pick<GoogleDriveProjectSummary, 'fileId' | 'name'>;
  providerRevision: string;
  projectRevision: string;
  modifiedAt: string;
  workId?: string | null;
}): GoogleDriveProjectBinding => ({
  fileId: summary.fileId,
  name: summary.name,
  providerRevision,
  projectRevision,
  lastSavedAt: modifiedAt,
  webViewLink: null,
  workId,
  packageScope: workId ? 'set' : 'workspace',
});

export const openGoogleDriveProject = async (
  summary: Pick<GoogleDriveProjectSummary, 'fileId' | 'name' | 'accountId'>,
  options: { requireSingleSet?: boolean; preserveActiveSet?: boolean; preserveSetOutputPreferences?: boolean; assertCurrent?: () => void } = {},
): Promise<GoogleDriveProjectBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (summary.accountId) {
    const existing = await findOpenDriveBinding(summary.fileId, summary.accountId);
    assertBindingScope(namespace);
    if (existing) {
      if (options.requireSingleSet && existing.packageScope !== 'set') {
        throw new ProjectPackageError('This is a workspace backup. Open it through browser recovery instead.');
      }
      return existing;
    }
  }
  const expectedState = useProjectStore.getState();
  const { decoded, accountId, providerRevision, projectRevision, modifiedAt } = await downloadGoogleDriveProject(summary, options.requireSingleSet);
  assertBindingScope(namespace);
  const existing = await findOpenDriveBinding(summary.fileId, accountId);
  assertBindingScope(namespace);
  if (existing) {
    if (options.requireSingleSet && existing.packageScope !== 'set') {
      throw new ProjectPackageError('This is a workspace backup. Open it through browser recovery instead.');
    }
    return existing;
  }
  if (decoded.document.cardSets.length === 0) {
    throw new ProjectPackageError('This Drive package has no Set to reopen. Use an independent browser copy to import its design resources. Browser work was left unchanged.');
  }
  const identities: ProjectDocumentIdentityMap = {};
  const document = mapProjectDocumentIdentity(decoded.document, identities, 'open');
  const binding = downloadedBinding({
    summary,
    providerRevision,
    projectRevision,
    modifiedAt,
    workId: document.activeCardSetId ?? document.cardSets[0]?.id ?? null,
  });
  Object.assign(binding, {
    accountId, identities,
    packageScope: document.cardSets.length === 1 ? 'set' : 'workspace',
    portableWorkId: decoded.document.cardSets.length === 1 ? decoded.document.cardSets[0]!.id : null,
    runtimeSetIds: document.cardSets.map((set) => set.id),
  });
  const publishOpenedWork = async () => {
    options.assertCurrent?.();
    // Store the source identity before publishing the imported Set. If a later
    // binding update fails, reopening still finds the already materialized work.
    for (const set of document.cardSets) await persistWorkBinding(set.id, binding, namespace);
    assertBindingScope(namespace);
    await primeProjectBinaryAssetUrls(document);
    assertBindingScope(namespace);
    await applyProjectDocumentToWorkspace(document, 'merge', { expectedState, ...(options.preserveActiveSet ? { preserveActiveSet: true } : {}), ...(options.preserveSetOutputPreferences && document.cardSets.length === 1 ? { preserveOutputPreferences: true } : {}), ...(options.assertCurrent ? { assertCurrent: options.assertCurrent } : {}) });
    assertBindingScope(namespace);
    if (binding.workId && document.cardSets.length === 1) {
      binding.localProjectRevision = await getLocalProjectRevision(binding.name, binding.workId);
    }
    for (const set of document.cardSets) await persistWorkBinding(set.id, binding, namespace);
    await persistGoogleDriveProjectAttachment(binding, namespace);
    return binding;
  };
  const publish = [...document.cardSets].sort((a, b) => a.id.localeCompare(b.id))
    .reduceRight<() => Promise<GoogleDriveProjectBinding>>((next, set) => (
      () => serializeGoogleDriveWorkCommitment(namespace, set.id, next)
    ), publishOpenedWork);
  return publish();
};

export const hasGoogleDriveWorkingChanges = async (binding: GoogleDriveProjectBinding): Promise<boolean> => {
  if (!binding.workId || !binding.localProjectRevision) return true;
  return (await getLocalProjectRevision(binding.name, binding.workId)) !== binding.localProjectRevision;
};

/** Explicit refresh only; ordinary Open always resumes recoverable browser work. */
export const refreshGoogleDriveProject = async (binding: GoogleDriveProjectBinding): Promise<GoogleDriveProjectBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  if (!binding.workId || binding.packageScope !== 'set' || !binding.identities || !binding.accountId) {
    throw new ProjectPackageError('This source cannot be safely refreshed in place. Preserve the browser work and open an independent copy to compare.');
  }
  const { workId, identities: sourceIdentities } = binding;
  const refreshed = await serializeGoogleDriveWorkCommitment(namespace, workId, async () => {
    const active = await getGoogleDriveWorkBinding(workId);
    assertBindingScope(namespace);
    if (active && (!isSameGoogleDriveTarget(active, binding)
      || active.providerRevision !== binding.providerRevision || active.projectRevision !== binding.projectRevision)) {
      throw new ProjectPackageError('The Set’s Drive target changed before refresh. Recheck its current location; browser work was left unchanged.');
    }
    const barrier = getGoogleDriveSaveBarrier(binding, namespace, workId);
    if (barrier) throw barrier;
    const expectedState = useProjectStore.getState();
    if (await hasGoogleDriveWorkingChanges(binding)) {
      throw new ProjectPackageError('This Set has browser changes not saved to Drive. Save or make an editable backup before refreshing; neither copy was changed.');
    }
    const ownedSets = new Set(binding.runtimeSetIds ?? [workId]);
    const sharedTemplates = new Set(Object.values(sourceIdentities.template ?? {}));
    if (expectedState.storedCards.some((card) => !ownedSets.has(card.setId ?? '')
      && (sharedTemplates.has(card.templateId) || Boolean(card.backingTemplateId && sharedTemplates.has(card.backingTemplateId))))) {
      throw new ProjectPackageError('This document’s design is also used by another browser Set. Open an independent copy to compare before refreshing shared design.');
    }
    const { decoded, accountId, providerRevision, projectRevision, modifiedAt } = await downloadGoogleDriveProject(binding);
    assertBindingScope(namespace);
    if (accountId !== binding.accountId || decoded.document.cardSets.length !== 1
      || decoded.document.cardSets[0]!.id !== binding.portableWorkId) {
      throw new ProjectPackageError('The remote document identity changed. Open an independent copy to compare; browser work was left unchanged.');
    }
    const identities = structuredClone(sourceIdentities);
    const document = mapProjectDocumentIdentity(decoded.document, identities, 'open');
    await primeProjectBinaryAssetUrls(document);
    assertBindingScope(namespace);
    await applyProjectDocumentToWorkspace(document, 'merge', { expectedState, replaceSetIds: binding.runtimeSetIds ?? [workId] });
    const next = { ...binding, identities, providerRevision, projectRevision, lastSavedAt: modifiedAt,
      localProjectRevision: await getLocalProjectRevision(binding.name, workId) };
    assertBindingScope(namespace);
    await persistWorkBinding(workId, next, namespace);
    await persistGoogleDriveProjectAttachment(next, namespace);
    return next;
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GOOGLE_DRIVE_WORKING_COPY_REFRESHED_EVENT, { detail: { workId, namespace } }));
  }
  return refreshed;
};

export const copyGoogleDriveProjectToBrowser = async (
  summary: Pick<GoogleDriveProjectSummary, 'fileId' | 'name' | 'accountId'>,
): Promise<GoogleDriveProjectBinding> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const expectedState = useProjectStore.getState();
  const { decoded, providerRevision, projectRevision, modifiedAt } = await downloadGoogleDriveProject(summary);
  assertBindingScope(namespace);
  await primeProjectBinaryAssetUrls(decoded.document);
  assertBindingScope(namespace);
  const imported = await applyProjectDocumentToWorkspace(decoded.document, 'copy', { expectedState });
  const workId = imported.activeSetId;
  const binding = downloadedBinding({ summary, providerRevision, projectRevision, modifiedAt, workId });
  // Intentional copy is independent. The returned source receipt is informational;
  // no attached/per-work binding can send later edits back to the original file.
  return binding;
};

const deleteGoogleDriveProjectRevision = async ({
  fileId,
  providerRevision,
  projectRevision,
  accountId,
  fallback,
}: {
  fileId: string;
  providerRevision: string;
  projectRevision: string;
  accountId?: string;
  fallback: string;
}): Promise<void> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const attached = await getGoogleDriveProjectBinding();
  const workIds = new Set(useProjectStore.getState().cardSets.map((set) => set.id));
  if (attached?.workId) workIds.add(attached.workId);
  const bindings = await Promise.all([...workIds].map(async (workId) => ({
    workId,
    binding: await getGoogleDriveWorkBinding(workId, namespace),
  })));
  assertBindingScope(namespace);
  const fileKey = driveTargetKey(namespace, { fileId })!;
  const affected = bindings.filter(entry => entry.binding?.fileId === fileId);
  if (unresolvedDriveTargetSaves.has(fileKey)) throw unresolvedDriveTargetSaves.get(fileKey);
  if (activeDriveTargetSaves.has(fileKey) || affected.some(entry => activeDriveTargetSaves.has(`${namespace}:drive-commitment:${entry.workId}`))) {
    throw new ProjectPackageError('A Drive save is still in progress. Wait for its result and check the file before moving it to Trash. Browser work was left unchanged.');
  }
  // Share the existing per-file hold with manual and automatic saves until the
  // provider result and local link cleanup are known. Independent Save as new
  // targets a different file and remains available.
  const pending = new GoogleDriveUnknownCommitError('The Drive Trash result is not confirmed. Keep the browser work, check the file in Google Drive, and reload before another save or Trash attempt.');
  unresolvedDriveTargetSaves.set(fileKey, pending);
  let response: Response;
  try {
    response = await observeProviderBoundaryResponse('google_drive', 'project_delete', () => fetch(`/api/project-sources/google-drive/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      expectedProviderRevision: providerRevision,
      expectedProjectRevision: projectRevision,
      ...(accountId ? { expectedAccountId: accountId } : {}),
    }),
    }));
  } catch {
    throw pending;
  }
  if (!response.ok) {
    // A server error can follow a committed provider mutation. Do not replay.
    if (response.status >= 500) throw pending;
    unresolvedDriveTargetSaves.delete(fileKey);
    throw await readApiError(response, fallback);
  }
  try {
  assertBindingScope(namespace);
  for (const entry of bindings) {
    if (entry.binding?.fileId !== fileId) continue;
    await serializeGoogleDriveWorkCommitment(namespace, entry.workId, async () => {
      const current = await getGoogleDriveWorkBinding(entry.workId, namespace);
      assertBindingScope(namespace);
      if (!current || current.fileId !== fileId) return;
      await removeDriveAttachment(namespace, value => attachmentMatches(value, current));
      await removeStructuredBrowserValue(getWorkBindingStorageKey(entry.workId, namespace));
    });
  }
  // Legacy workspace attachments have no per-Set row. Never clear a newer Set
  // pointer (even if it was installed while the provider DELETE was pending).
  if (attached && !attached.workId && attached.fileId === fileId) {
    await serializeGoogleDriveWorkCommitment(namespace, 'workspace', () => (
      removeDriveAttachment(namespace, value => !value?.workId && attachmentMatches(value, attached))
    ));
  }
  } catch {
    const cleanup = new GoogleDriveUnknownCommitError('Drive confirmed the file moved to Trash, but CardForge could not finish clearing its browser link. Your browser work remains available. Check Drive and reload before saving again.');
    unresolvedDriveTargetSaves.set(fileKey, cleanup);
    throw cleanup;
  }
  unresolvedDriveTargetSaves.delete(fileKey);
};

export const deleteGoogleDriveProjectFromLibrary = async (
  summary: GoogleDriveProjectSummary,
): Promise<void> => {
  if (!summary.projectRevision) throw new ProjectPackageError('Reload this Google Drive project before deleting it so CardForge has its exact revision.');
  await deleteGoogleDriveProjectRevision({
    fileId: summary.fileId,
    providerRevision: summary.providerRevision,
    projectRevision: summary.projectRevision,
    accountId: summary.accountId,
    fallback: 'Unable to delete the Google Drive project.',
  });
};

export const deleteGoogleDriveProjectCopy = async ({
  fileId,
  providerRevision,
  projectRevision,
  accountId,
}: {
  fileId: string;
  providerRevision: string;
  projectRevision: string;
  accountId?: string;
}): Promise<void> => {
  await deleteGoogleDriveProjectRevision({ fileId, providerRevision, projectRevision, accountId, fallback: 'Unable to remove the Google Drive copy.' });
};

export interface GoogleDriveDisconnectReview { generation: string | null; receipt: string | null }
const validDisconnectValue = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);

export const getGoogleDriveDisconnectReview = async (): Promise<GoogleDriveDisconnectReview | null> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const value = await readStructuredBrowserValue<unknown>(`${namespace}:${GOOGLE_DRIVE_DISCONNECT_REVIEW_KEY}`);
  assertBindingScope(namespace);
  if (value === null) return null;
  if (!value || typeof value !== 'object' || !('generation' in value) || !validDisconnectValue(value.generation)) return { generation: null, receipt: null };
  return { generation: value.generation, receipt: 'receipt' in value && validDisconnectValue(value.receipt) ? value.receipt : null };
};

export const getGoogleDriveDisconnectReviewRequired = async (): Promise<boolean> => (await getGoogleDriveDisconnectReview()) !== null;

export const inspectGoogleDriveDisconnectReview = async (review: GoogleDriveDisconnectReview): Promise<{ record: 'same' | 'changed' | 'absent'; google: 'confirmed' | 'unknown' }> => {
  if (!review.generation) throw new ProjectPackageError('The original connection identity is unavailable. Review Google access before continuing.');
  const response = await fetch('/api/project-sources/google-drive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'inspect_disconnect', generation: review.generation, receipt: review.receipt }) });
  if (!response.ok) throw await readApiError(response, 'CardForge could not check the saved connection.');
  const value: unknown = await response.json();
  if (!value || typeof value !== 'object' || !('record' in value) || !('google' in value) || !['same', 'changed', 'absent'].includes(String(value.record)) || !['confirmed', 'unknown'].includes(String(value.google))) throw new ProjectPackageError('CardForge could not check the saved connection.');
  return value as { record: 'same' | 'changed' | 'absent'; google: 'confirmed' | 'unknown' };
};

export const removeGoogleDriveDisconnectRecord = async (review: GoogleDriveDisconnectReview): Promise<'same' | 'changed' | 'absent'> => {
  if (!review.generation) throw new ProjectPackageError('The original connection identity is unavailable. No saved connection was removed.');
  const response = await fetch('/api/project-sources/google-drive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'remove_connection_only', generation: review.generation, acknowledged: true }) });
  if (!response.ok) throw await readApiError(response, 'CardForge could not confirm removal of the saved connection. Check the record again.');
  const value: unknown = await response.json();
  if (!value || typeof value !== 'object' || !('record' in value) || !['same', 'changed', 'absent'].includes(String(value.record))) throw new ProjectPackageError('CardForge could not confirm removal of the saved connection. Check the record again.');
  return value.record as 'same' | 'changed' | 'absent';
};

export const clearGoogleDriveDisconnectReview = async (): Promise<void> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  assertBindingScope(namespace);
  await removeStructuredBrowserValue(`${namespace}:${GOOGLE_DRIVE_DISCONNECT_REVIEW_KEY}`);
  assertBindingScope(namespace);
};

export const disconnectGoogleDriveStorage = async (): Promise<{ attachmentCleanup: 'complete' | 'incomplete'; recoveryPending?: boolean }> => {
  const namespace = getScopedProjectStorageNamespace('project-assets');
  const attached = await getGoogleDriveProjectBinding();
  assertBindingScope(namespace);
  const unconfirmed = () => new ApiClientError('The Google Drive disconnect needs review. Your Drive files are unchanged.', 503, 'google_drive_disconnect_unconfirmed', 'unavailable', false, null, 'Check Google Account third-party access, then review the saved CardForge connection. Do not disconnect again while the outcome is unknown.');
  const reviewKey = `${namespace}:${GOOGLE_DRIVE_DISCONNECT_REVIEW_KEY}`;
  if (await getGoogleDriveDisconnectReviewRequired()) throw unconfirmed();
  const snapshot = await fetch('/api/project-sources/google-drive?disconnect=1', { cache: 'no-store' });
  if (!snapshot.ok) throw await readApiError(snapshot, 'CardForge could not check the saved connection. Google access was not changed.');
  const original: unknown = await snapshot.json();
  if (!original || typeof original !== 'object' || !('generation' in original) || !validDisconnectValue(original.generation)) throw new ProjectPackageError('CardForge could not identify the saved connection. Google access was not changed.');
  const generation = original.generation;
  assertBindingScope(namespace);
  await writeStructuredBrowserValue(reviewKey, { version: 2, generation });
  assertBindingScope(namespace);
  let response: Response;
  try {
    response = await observeProviderBoundaryResponse('google_drive', 'disconnect', () => (
      fetch('/api/project-sources/google-drive', { method: 'DELETE', headers: { 'x-cardforge-disconnect-generation': generation } })
    ));
  } catch { throw unconfirmed(); }
  if (!response.ok) {
    const error = await readApiError(response, 'Unable to disconnect Google Drive.');
    if (error.code === 'google_drive_disconnect_unconfirmed') throw error;
    throw unconfirmed();
  }
  if (response.status === 202) {
    const pending: unknown = await response.json().catch(() => null);
    if (!pending || typeof pending !== 'object' || !('receipt' in pending) || !validDisconnectValue(pending.receipt)) throw unconfirmed();
    try { assertBindingScope(namespace); await writeStructuredBrowserValue(reviewKey, { version: 2, generation, receipt: pending.receipt }); }
    catch { throw unconfirmed(); }
    throw unconfirmed();
  }
  if (response.status !== 204) throw unconfirmed();
  let attachmentCleanup: 'complete' | 'incomplete' = 'complete';
  try {
    assertBindingScope(namespace);
    if (attached) await serializeGoogleDriveWorkCommitment(namespace, attached.workId ?? 'workspace', async () => {
      if (attached.workId) {
        const current = await getGoogleDriveWorkBinding(attached.workId, namespace);
        assertBindingScope(namespace);
        if (!isSameGoogleDriveTarget(current, attached)) return;
      }
      await removeDriveAttachment(namespace, value => attachmentMatches(value, attached));
    });
  } catch {
    // The server has already confirmed disconnect. Never report that as a
    // provider failure merely because the browser attachment could not clear.
    attachmentCleanup = 'incomplete';
  }
  try {
    assertBindingScope(namespace);
    await removeStructuredBrowserValue(reviewKey);
  } catch { return { attachmentCleanup, recoveryPending: true }; }
  return { attachmentCleanup };
};
