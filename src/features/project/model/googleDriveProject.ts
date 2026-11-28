export const GOOGLE_DRIVE_PROJECT_PROVIDER = 'google-drive' as const;
export const GOOGLE_DRIVE_PROJECT_MIME_TYPE = 'application/vnd.cardforge.project+zip';
export const GOOGLE_DRIVE_FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
export const GOOGLE_DRIVE_ROOT_FOLDER_NAME = 'CardForge';
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_DRIVE_IDENTITY_SCOPES = ['openid', 'email'] as const;
const GOOGLE_DRIVE_SCOPE_PREFIX = 'https://www.googleapis.com/auth/drive';

export const getUnexpectedGoogleDriveScopes = (scopes: readonly string[]): string[] => (
  [...new Set(scopes
    .map((scope) => scope.trim())
    .filter((scope) => scope.startsWith(GOOGLE_DRIVE_SCOPE_PREFIX) && scope !== GOOGLE_DRIVE_FILE_SCOPE))]
    .sort()
);

export interface GoogleDriveProjectConnectionSummary {
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  configured: boolean;
  connected: boolean;
  /** Stable connected Google identity; separate from the display name. */
  accountId?: string | null;
  displayName: string | null;
  rootFolderId: string | null;
  status: 'active' | 'error' | 'unconfigured' | 'disconnected';
  statusNote: string | null;
  lastVerifiedAt: string | null;
}

export interface GoogleDriveProjectCapabilities {
  canDownload: boolean;
  canEdit: boolean;
  canModifyContent: boolean;
  canTrash: boolean;
  canDelete: boolean;
}

export interface GoogleDriveProjectSummary {
  accountId?: string;
  /** Browser projection only: exact provider binding, never portable workId. */
  localWorkId?: string;
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  fileId: string;
  name: string;
  providerRevision: string;
  projectRevision: string | null;
  modifiedAt: string;
  size: number;
  webViewLink: string | null;
  /** Short-lived provider thumbnail URL when Drive authorizes one for this binary. */
  thumbnailLink?: string | null;
  workId: string | null;
  /** Present when the native file belongs to a Workspace shared drive. */
  driveId?: string | null;
  resourceKey?: string | null;
  capabilities?: GoogleDriveProjectCapabilities;
}

export interface GoogleDriveFolderSelection {
  id: string;
  name: string;
  driveId?: string | null;
  resourceKey?: string | null;
  canAddChildren?: boolean;
}

export interface GoogleDriveProjectListResult {
  connection: GoogleDriveProjectConnectionSummary;
  projects: GoogleDriveProjectSummary[];
  /** Verified active destination when the provider connection is healthy. */
  selectedFolder?: GoogleDriveFolderSelection | null;
  /** Native Drive cursor. Clients may follow it until no page remains. */
  nextPageToken?: string | null;
}

export interface GoogleDrivePickerConfiguration {
  accessToken: string;
  contributorKey: string;
  appId: string;
  initialFolderId: string | null;
}

export interface GoogleDriveUploadPrepareResult {
  accountId?: string;
  uploadSessionUrl: string;
  provider: typeof GOOGLE_DRIVE_PROJECT_PROVIDER;
  fileId: string | null;
  name: string;
  projectRevision: string;
  workId: string | null;
}

export interface GoogleDriveUploadCompletion {
  id: string;
  name: string;
  version: string;
  parents?: string[];
  headRevisionId?: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
}

export interface GoogleDriveProjectDownload {
  summary: GoogleDriveProjectSummary;
  bytes: Uint8Array;
}

export const isGoogleDriveFileId = (value: string): boolean => /^[A-Za-z0-9_-]{8,255}$/u.test(value);

export const isGoogleDriveProviderRevision = (value: string): boolean => /^head:[a-f0-9]{64}$/u.test(value);

/** Native content identity, bounded to the existing 80-character storage contract. */
export const createGoogleDriveProviderRevision = async (headRevisionId: string): Promise<string> => {
  if (!headRevisionId || !headRevisionId.trim()) throw new Error('Drive did not return its binary content head revision.');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(headRevisionId));
  return 'head:' + Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const isGoogleDriveWorkId = (value: string): boolean => {
  const normalized = value.trim();
  return normalized.length > 0 && normalized.length <= 128 && !/[\u0000-\u001f]/u.test(normalized);
};

export const hasGoogleDriveProjectRevisionConflict = ({
  currentProviderRevision,
  currentProjectRevision,
  expectedProviderRevision,
  expectedProjectRevision,
}: {
  currentProviderRevision: string;
  currentProjectRevision: string | null;
  expectedProviderRevision: string | null;
  expectedProjectRevision: string | null;
}): boolean => (
  !expectedProviderRevision
  || !expectedProjectRevision
  || currentProviderRevision !== expectedProviderRevision
  || currentProjectRevision !== expectedProjectRevision
);
