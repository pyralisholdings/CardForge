/**
 * A Desk entry records where its Set lives, not only a browser-local id.
 *
 * The earlier record was a bare `localSetId`. That id can outlive the browser
 * copy that produced it, which is why a Set could sit on the Desk and still need
 * opening before it displayed: the entry pointed at nothing. Naming the source
 * keeps an entry resolvable, and lets the same list hold a folder or Drive Set.
 *
 * Keys are plain strings so the stored preference stays a `string[]` and an
 * existing device-only list migrates by prefixing, with nothing lost.
 */

export interface DeskMembershipReference {
  localSetId?: string;
  localFolderWorkId?: string;
  driveFileId?: string;
  driveAccountId?: string;
}

const DEVICE_PREFIX = 'device:';
const FOLDER_PREFIX = 'folder:';
const DRIVE_PREFIX = 'drive:';

const SOURCE_PREFIXES = [DEVICE_PREFIX, FOLDER_PREFIX, DRIVE_PREFIX] as const;

/** Device work outranks the external copies a Set may also have been saved to. */
export const deskMembershipKey = (references: DeskMembershipReference): string | null => {
  if (references.localSetId) return `${DEVICE_PREFIX}${references.localSetId}`;
  if (references.localFolderWorkId) return `${FOLDER_PREFIX}${references.localFolderWorkId}`;
  if (references.driveFileId && references.driveAccountId) {
    return `${DRIVE_PREFIX}${references.driveAccountId}:${references.driveFileId}`;
  }
  return null;
};

export const deviceDeskMembershipKey = (setId: string) => `${DEVICE_PREFIX}${setId}`;

export const hasDeskMembershipSource = (entry: string) =>
  SOURCE_PREFIXES.some((prefix) => entry.startsWith(prefix));

/**
 * Entries written before source keys existed held a bare device Set id. Reading
 * them as device work keeps an existing Desk exactly as it was.
 */
export const normalizeDeskMembershipEntry = (entry: string) =>
  hasDeskMembershipSource(entry) ? entry : `${DEVICE_PREFIX}${entry}`;

export const normalizeDeskMembershipIds = (entries: readonly string[]) =>
  Array.from(new Set(entries.map(normalizeDeskMembershipEntry)));
