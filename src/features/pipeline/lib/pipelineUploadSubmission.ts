import { createHash } from 'node:crypto';
import { isReservedPipelineUploadPath, isPipelineUploadToken, runPipelineUploadCommand } from './pipelineUploadCommitments';
import sharp from 'sharp';
import { create as decodeFont } from 'fontkit';

import {
  isContributorUploadAssetType,
  type ContributorUploadAssetType,
} from '@/features/pipeline/lib/pipelineItems';
import {
  isStudioAssetDestination,
  type StudioAssetDestination,
} from '@/domain/templates';
import {
  createPipelineSubmission,
  buildPipelineSubmissionRecord,
  PipelineStoreError,
} from '@/features/pipeline/lib/pipelineStore';
import {
  PIPELINE_STORAGE_BUCKET,
  PIPELINE_UPLOAD_ALLOWED_MIME_TYPES,
  getPipelineUploadMaxBytes,
  type PipelineUploadedFile,
  type PipelineUploadPlan,
} from '@/features/pipeline/lib/pipelineUploadPolicy';
import { getSupabaseServerClient } from '@/infrastructure/database/supabaseServer';
import {
  decodeCardForgeProjectPackage,
  hydrateCardForgeProjectSnapshot,
  ProjectPackageError,
} from '@/features/project/server';
import { getPipelineStudioDestinationOptions } from './pipelineAssetTaxonomy';
import { sanitizePipelineSvg } from './safeSvg';

const ALLOWED_MIME_TYPES = new Set<string>(PIPELINE_UPLOAD_ALLOWED_MIME_TYPES);
const FONT_EXTENSIONS = new Set(['woff2', 'woff', 'ttf', 'otf']);
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'svg']);
const BORDER_OVERLAY_EXTENSIONS = new Set(['png', 'webp', 'svg']);
const SET_EXTENSIONS = new Set(['cardforge']);

const getFileExtension = (fileName: string, mimeType: string): string => {
  const nameExtension = fileName.match(/\.([a-z0-9]+)$/iu)?.[1]?.toLowerCase();
  if (nameExtension) return nameExtension === 'jpeg' ? 'jpg' : nameExtension;
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/webp') return 'webp';
  if (mimeType === 'image/svg+xml') return 'svg';
  if (mimeType === 'font/woff2') return 'woff2';
  if (mimeType === 'font/woff' || mimeType === 'application/font-woff') return 'woff';
  if (mimeType === 'font/ttf' || mimeType === 'application/x-font-ttf') return 'ttf';
  if (mimeType === 'font/otf' || mimeType === 'application/x-font-otf') return 'otf';
  if (mimeType === 'application/vnd.cardforge.project+zip') return 'cardforge';
  return '';
};

const isBorderOverlayDestination = (destination: StudioAssetDestination): boolean =>
  destination === 'image.border.front' || destination === 'image.border.back';

export interface ValidatedUploadDescriptor {
  assetType: ContributorUploadAssetType;
  studioDestination: StudioAssetDestination | null;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  extension: string;
  maxFileSizeBytes: number;
}

const MIME_TYPES_BY_EXTENSION: Readonly<Record<string, ReadonlySet<string>>> = {
  png: new Set(['image/png']),
  jpg: new Set(['image/jpeg']),
  webp: new Set(['image/webp']),
  svg: new Set(['image/svg+xml']),
  woff2: new Set(['font/woff2', 'application/octet-stream']),
  woff: new Set(['font/woff', 'application/font-woff', 'application/octet-stream']),
  ttf: new Set(['font/ttf', 'application/x-font-ttf', 'application/octet-stream']),
  otf: new Set(['font/otf', 'application/x-font-otf', 'application/octet-stream']),
  cardforge: new Set(['application/vnd.cardforge.project+zip', 'application/octet-stream']),
};

export const validatePipelineUploadDescriptor = ({
  assetType,
  studioDestination,
  fileName,
  fileSizeBytes,
  mimeType,
  maxFileSizeMb,
}: {
  assetType: unknown;
  studioDestination: unknown;
  fileName: unknown;
  fileSizeBytes: unknown;
  mimeType: unknown;
  maxFileSizeMb: number;
}): ValidatedUploadDescriptor => {
  if (!isContributorUploadAssetType(assetType)) {
    throw new PipelineStoreError(
      'Templates and Styles are authored in Studio. Use this upload form for media and font assets.',
      400,
    );
  }
  const normalizedDestination = assetType === 'sets'
    ? null
    : isStudioAssetDestination(studioDestination)
      ? studioDestination
      : null;
  if (assetType !== 'sets' && (
    !normalizedDestination
    || !getPipelineStudioDestinationOptions(assetType).includes(normalizedDestination)
  )) {
    throw new PipelineStoreError('Choose a Studio destination compatible with this asset type.', 400);
  }
  const normalizedFileName = typeof fileName === 'string' ? fileName.trim().slice(0, 240) : '';
  const normalizedMimeType = typeof mimeType === 'string' && mimeType.trim()
    ? mimeType.trim().toLowerCase()
    : 'application/octet-stream';
  const normalizedFileSize = Number(fileSizeBytes);
  const maxFileSizeBytes = getPipelineUploadMaxBytes(maxFileSizeMb);
  if (!normalizedFileName) {
    throw new PipelineStoreError('Choose a named source file to upload.', 400);
  }
  if (!Number.isInteger(normalizedFileSize) || normalizedFileSize <= 0 || normalizedFileSize > maxFileSizeBytes) {
    throw new PipelineStoreError(
      `Forge Review source files must be ${Math.round(maxFileSizeBytes / 1024 / 1024)} MB or smaller. This limit is chosen in protected owner operations in Profile.`,
      413,
      {
        kind: 'limit',
        nextAction: 'Choose a smaller source file or ask the owner to raise the Forge Review file ceiling.',
        limit: {
          resource: 'contributor_source_file_bytes',
          current: normalizedFileSize,
          maximum: maxFileSizeBytes,
          unit: 'bytes',
        },
      },
    );
  }

  const extension = getFileExtension(normalizedFileName, normalizedMimeType);
  const isFontUpload = assetType === 'fonts';
  const isSetUpload = assetType === 'sets';
  const isVectorUpload = extension === 'svg';
  const vectorDestinationAllowed = assetType === 'icons'
    || assetType === 'dividers'
    || (assetType === 'imageAssets' && normalizedDestination !== null && isBorderOverlayDestination(normalizedDestination));
  const extensionAllowed = isSetUpload
    ? SET_EXTENSIONS.has(extension)
    : isFontUpload
      ? FONT_EXTENSIONS.has(extension)
      : IMAGE_EXTENSIONS.has(extension);
  const mimeMatchesExtension = MIME_TYPES_BY_EXTENSION[extension]?.has(normalizedMimeType) ?? false;
  if (extensionAllowed && ALLOWED_MIME_TYPES.has(normalizedMimeType) && !mimeMatchesExtension) {
    throw new PipelineStoreError('The declared file type does not match the file extension.', 400, { kind: 'invalid' });
  }
  if (!extensionAllowed || !ALLOWED_MIME_TYPES.has(normalizedMimeType)) {
    throw new PipelineStoreError(
      isSetUpload
        ? 'Upload a portable .cardforge Set package.'
        : isFontUpload
        ? 'Upload WOFF2, WOFF, TTF, or OTF font assets.'
        : 'Upload PNG, JPG, WEBP, or a supported SVG vector asset.',
      400,
    );
  }
  if (isVectorUpload && !vectorDestinationAllowed) {
    throw new PipelineStoreError(
      'SVG is reserved for Icons, Dividers, and transparent Border Overlays, where vector resizing and tint controls improve Studio editing.',
      400,
    );
  }
  if (normalizedDestination && isBorderOverlayDestination(normalizedDestination) && !BORDER_OVERLAY_EXTENSIONS.has(extension)) {
    throw new PipelineStoreError(
      'Professional border overlays must use SVG, PNG, or WEBP so transparency can be preserved.',
      400,
    );
  }
  return {
    assetType,
    studioDestination: normalizedDestination,
    fileName: normalizedFileName,
    fileSizeBytes: normalizedFileSize,
    mimeType: normalizedMimeType,
    extension,
    maxFileSizeBytes,
  };
};

const requireSupabase = () => {
  const supabase = getSupabaseServerClient();
  if (!supabase) {
    throw new PipelineStoreError('Pipeline storage is not configured yet.', 503);
  }
  return supabase;
};

const requireStorage = () => requireSupabase().storage.from(PIPELINE_STORAGE_BUCKET);

export const preparePipelineUpload = async ({
  contributorId,
  maxFileSizeMb,
  assetType,
  studioDestination,
  fileName,
  fileSizeBytes,
  mimeType,
}: {
  contributorId: string;
  maxFileSizeMb: number;
  assetType: unknown;
  studioDestination: unknown;
  fileName: unknown;
  fileSizeBytes: unknown;
  mimeType: unknown;
}): Promise<PipelineUploadPlan> => {
  const descriptor = validatePipelineUploadDescriptor({
    assetType,
    studioDestination,
    fileName,
    fileSizeBytes,
    mimeType,
    maxFileSizeMb,
  });
  const reserved = await runPipelineUploadCommand('cardforge_reserve_pipeline_upload', {
    p_actor: contributorId, p_descriptor: uploadIdentity(descriptor),
  }) as { storagePath?: unknown };
  if (typeof reserved.storagePath !== 'string' || !isReservedPipelineUploadPath(reserved.storagePath)) {
    throw new PipelineStoreError('The upload reservation could not be confirmed.', 503);
  }
  const storagePath = reserved.storagePath;
  const { data, error } = await requireStorage().createSignedUploadUrl(storagePath, { upsert: false });
  if (error || !data?.signedUrl) {
    throw new PipelineStoreError('Unable to prepare the Forge Review source upload.', 503);
  }
  return {
    signedUrl: data.signedUrl,
    storagePath,
    fileName: descriptor.fileName,
    fileSizeBytes: descriptor.fileSizeBytes,
    mimeType: descriptor.mimeType,
    maxFileSizeBytes: descriptor.maxFileSizeBytes,
  };
};

export const uploadIdentity = (descriptor: ValidatedUploadDescriptor) => ({
  assetType: descriptor.assetType, fileName: descriptor.fileName, fileSizeBytes: descriptor.fileSizeBytes,
  mimeType: descriptor.mimeType, transportExtension: descriptor.extension === 'svg' ? 'cfsvg' : descriptor.extension,
});

const assertReservedPath = (storagePath: string): void => {
  if (!isReservedPipelineUploadPath(storagePath)) throw new PipelineStoreError(
    'This older upload has no verified cleanup history. Its bytes are retained; use a fresh upload to submit new work.', 409,
  );
};

/** Read only the terminal cleanup proof bound to this actor, reservation and descriptor. */
const readUploadCleanupReceipt = async (contributorId: string, storagePath: string, descriptor: ValidatedUploadDescriptor): Promise<'discarded' | 'other'> => {
  const supabase = requireSupabase();
  const { data, error } = await supabase.from('cardforge_pipeline_asset_lineages')
    .select('upload_state,upload_operation_token,upload_descriptor')
    .eq('upload_contributor_id', contributorId).eq('upload_source_path', storagePath).maybeSingle();
  if (error || !data) throw new PipelineStoreError('The exact upload receipt is unavailable. The saved attempt is retained.', 503);
  const expected = uploadIdentity(descriptor);
  const actual = data.upload_descriptor;
  if (!actual || typeof actual !== 'object' || Array.isArray(actual)
    || Object.keys(actual).length !== Object.keys(expected).length
    || Object.entries(expected).some(([key, value]) => (actual as Record<string, unknown>)[key] !== value)) {
    throw new PipelineStoreError('The exact upload identity could not be verified. The saved attempt is retained.', 503);
  }
  if (data.upload_state === 'cleanup_completed') {
    if (!isPipelineUploadToken(data.upload_operation_token)) throw new PipelineStoreError('The cleanup receipt is incomplete. The saved attempt is retained.', 503);
    return 'discarded';
  }
  if (data.upload_state === 'cleanup_committed') throw new PipelineStoreError('Upload cleanup is still unconfirmed. The saved attempt is retained.', 503);
  if (!['pending', 'submitting', 'owned'].includes(data.upload_state)) throw new PipelineStoreError('The upload receipt is unreadable. The saved attempt is retained.', 503);
  return 'other';
};

const getStoredObjectSize = (value: unknown): number | null => {
  if (!value || typeof value !== 'object') return null;
  const metadata = (value as { metadata?: unknown }).metadata;
  if (!metadata || typeof metadata !== 'object') return null;
  const size = Number((metadata as Record<string, unknown>).size);
  return Number.isFinite(size) ? size : null;
};

const assertUploadedObjectComplete = async (
  storagePath: string,
  expectedSize: number,
): Promise<void> => {
  const separator = storagePath.lastIndexOf('/');
  const directory = storagePath.slice(0, separator);
  const objectName = storagePath.slice(separator + 1);
  const { data, error } = await requireStorage().list(directory, {
    limit: 2,
    search: objectName,
  });
  const stored = data?.find((entry) => entry.name === objectName);
  if (error || !stored || getStoredObjectSize(stored) !== expectedSize) {
    throw new PipelineStoreError(
      'The Forge Review source upload is incomplete or changed. Upload the file again.',
      409,
    );
  }
};

const startsWithBytes = (bytes: Uint8Array, signature: readonly number[]): boolean => (
  signature.every((value, index) => bytes[index] === value)
);

export const validateUploadedAssetBytes = async (
  descriptor: Pick<ValidatedUploadDescriptor, 'assetType' | 'extension' | 'mimeType'>,
  data: Blob,
): Promise<Buffer | null> => {
  if (descriptor.assetType === 'sets') return null;
  const buffer = Buffer.from(await data.arrayBuffer());
  if (descriptor.extension === 'svg') {
    const sanitized = sanitizePipelineSvg(buffer.toString('utf8'));
    try {
      const metadata = await sharp(sanitized, { failOn: 'error' }).metadata();
      if (metadata.format !== 'svg' || !metadata.width || !metadata.height) throw new Error('Unexpected vector metadata.');
    } catch {
      throw new PipelineStoreError('The uploaded SVG cannot be rendered safely.', 400, { kind: 'invalid' });
    }
    return sanitized;
  }
  const bytes = new Uint8Array(buffer);
  const magicMatches = descriptor.extension === 'png'
    ? startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    : descriptor.extension === 'jpg'
      ? startsWithBytes(bytes, [0xff, 0xd8, 0xff])
      : descriptor.extension === 'webp'
        ? Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'RIFF' && Buffer.from(bytes.slice(8, 12)).toString('ascii') === 'WEBP'
        : descriptor.extension === 'woff2'
          ? Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'wOF2'
          : descriptor.extension === 'woff'
            ? Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'wOFF'
            : descriptor.extension === 'otf'
              ? Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'OTTO'
              : descriptor.extension === 'ttf'
                ? startsWithBytes(bytes, [0x00, 0x01, 0x00, 0x00]) || Buffer.from(bytes.slice(0, 4)).toString('ascii') === 'true'
                : false;
  if (!magicMatches) {
    throw new PipelineStoreError('The uploaded file contents do not match its declared file type.', 400, { kind: 'invalid' });
  }
  if (descriptor.assetType === 'fonts') {
    try {
      const font = decodeFont(buffer);
      if (!('characterSet' in font) || !font.numGlyphs || !font.unitsPerEm || !font.characterSet.length) {
        throw new Error('The font has no usable characters.');
      }
      // Fontkit decodes lazily. Materialize mapped outlines as well as the header
      // so truncated glyph tables cannot enter the published library.
      for (const codePoint of font.characterSet) {
        const glyph = font.glyphForCodePoint(codePoint);
        void glyph.path.commands;
        if (!Number.isFinite(glyph.advanceWidth)) throw new Error('Invalid glyph metrics.');
      }
    } catch {
      throw new PipelineStoreError('The uploaded font is malformed or cannot be decoded safely.', 400, { kind: 'invalid' });
    }
  } else {
    try {
      const image = sharp(buffer, { failOn: 'error' });
      const metadata = await image.metadata();
      const expectedFormat = descriptor.extension === 'jpg' ? 'jpeg' : descriptor.extension;
      if (metadata.format !== expectedFormat || !metadata.width || !metadata.height) throw new Error('Unexpected image metadata.');
      await image.stats();
    } catch {
      throw new PipelineStoreError('The uploaded image is malformed or cannot be decoded safely.', 400, { kind: 'invalid' });
    }
  }
  return null;
};

const downloadUploadedObject = async (storagePath: string): Promise<Blob> => {
  const { data, error } = await requireStorage().download(storagePath);
  if (error || !data) throw new PipelineStoreError('The uploaded Forge Review source could not be read for validation.', 503);
  return data;
};

export const assertUploadedSetPackage = async (data: Blob): Promise<void> => {
  try {
    const snapshot = await decodeCardForgeProjectPackage(data);
    const document = hydrateCardForgeProjectSnapshot(snapshot);
    if (document.cardSets.length !== 1) {
      throw new PipelineStoreError('Publish one Set per portable package.', 400);
    }
    const setId = document.cardSets[0]?.id;
    if (!setId || !document.storedCards.some((card) => card.setId === setId)) {
      throw new PipelineStoreError('Published Set packages must contain at least one card.', 400);
    }
  } catch (error) {
    if (error instanceof PipelineStoreError) throw error;
    throw new PipelineStoreError(
      error instanceof ProjectPackageError ? error.message : 'The uploaded file is not a valid portable CardForge Set.',
      400,
    );
  }
};

export const removePendingPipelineUpload = async ({
  contributorId,
  assetType,
  storagePath,
}: {
  contributorId: string;
  assetType: unknown;
  storagePath: unknown;
}): Promise<void> => {
  if (!isContributorUploadAssetType(assetType) || typeof storagePath !== 'string') return;
  assertReservedPath(storagePath);
  const token = await runPipelineUploadCommand('cardforge_claim_pipeline_upload_cleanup', { p_actor: contributorId, p_path: storagePath });
  if (!isPipelineUploadToken(token)) throw new PipelineStoreError('The cleanup commitment could not be confirmed. No deletion was attempted.', 503);
  // Authority is durable before I/O. Never release/reissue it on response loss,
  // timeout, Storage error or finalization failure.
  const { error } = await requireStorage().remove([storagePath]).catch(() => ({ error: true }));
  if (error) throw new PipelineStoreError('Cleanup outcome is uncertain. The exact source commitment is retained for reconciliation.', 503);
  const finalized = await runPipelineUploadCommand('cardforge_finalize_pipeline_upload_cleanup', { p_path: storagePath, p_token: token });
  if (finalized !== true) throw new PipelineStoreError('Cleanup could not be confirmed. Its commitment is retained.', 503);
};

export interface CreateUploadedPipelineSubmissionInput {
  contributorId: string;
  contributorEmail: string | null;
  maxFileSizeMb: number;
  assetType: unknown;
  studioDestination: unknown;
  specialtyTags: unknown;
  useCaseTags: unknown;
  semanticRole?: unknown;
  visualFamily?: unknown;
  variantKind?: unknown;
  variantLabel?: unknown;
  compatibilityTags?: unknown;
  name: unknown;
  description: unknown;
  sourceNotes?: unknown;
  previewUrl: unknown;
  uploadedFile: PipelineUploadedFile;
  /** Read the existing exact commitment without claiming submission or touching bytes. */
  inspectOnly?: boolean;
}

export const createUploadedPipelineSubmission = async ({
  contributorId,
  contributorEmail,
  maxFileSizeMb,
  assetType,
  studioDestination,
  specialtyTags,
  useCaseTags,
  semanticRole,
  visualFamily,
  variantKind,
  variantLabel,
  compatibilityTags,
  name,
  description,
  sourceNotes,
  previewUrl,
  uploadedFile,
  inspectOnly = false,
}: CreateUploadedPipelineSubmissionInput): Promise<void | { state: 'pending' | 'owned' | 'discarded'; submissionId: string | null }> => {
  const descriptor = validatePipelineUploadDescriptor({
    assetType,
    studioDestination,
    fileName: uploadedFile.fileName,
    fileSizeBytes: uploadedFile.fileSizeBytes,
    mimeType: uploadedFile.mimeType,
    maxFileSizeMb,
  });
  assertReservedPath(uploadedFile.storagePath);
  if (inspectOnly && await readUploadCleanupReceipt(contributorId, uploadedFile.storagePath, descriptor) === 'discarded') {
    return { state: 'discarded', submissionId: null };
  }
  const storage = requireStorage();

  const { data } = storage.getPublicUrl(uploadedFile.storagePath);
  const input = {
        assetType: descriptor.assetType,
        studioDestination: descriptor.studioDestination,
        specialtyTags,
        useCaseTags,
        semanticRole,
        visualFamily,
        variantKind,
        variantLabel,
        compatibilityTags,
        name,
        description,
        sourceNotes,
        previewUrl: typeof previewUrl === 'string' && previewUrl.trim() ? previewUrl.trim() : data.publicUrl,
        sourceUrl: data.publicUrl,
        sourceFileSizeBytes: descriptor.fileSizeBytes,
        sourceMimeType: descriptor.mimeType,
        sourceStorageBucket: PIPELINE_STORAGE_BUCKET,
        sourceStoragePath: uploadedFile.storagePath,
  };
  const request = buildPipelineSubmissionRecord({ contributorId, contributorEmail, input });
  const descriptorIdentity = uploadIdentity(descriptor);
  const prepare = async (claim: boolean, payload = request) => {
    const result = await runPipelineUploadCommand('cardforge_prepare_pipeline_upload_submission', {
      p_actor: contributorId, p_path: uploadedFile.storagePath, p_descriptor: descriptorIdentity, p_request: payload, p_claim: claim,
    }) as { state?: unknown; token?: unknown; submissionId?: unknown };
    if (result.state !== 'owned' && result.state !== 'pending' && !(result.state === 'submitting' && isPipelineUploadToken(result.token))) {
      throw new PipelineStoreError('The upload ownership receipt is unreadable. Its source is retained.', 503);
    }
    return result;
  };
  // An exact confirmed retry does not normalize or upload bytes again.
  const existing = await prepare(false);
  if (existing.state === 'owned') {
    if (inspectOnly) {
      if (!isPipelineUploadToken(existing.submissionId)) throw new PipelineStoreError('The exact submission receipt could not be verified.', 503);
      return { state: 'owned', submissionId: existing.submissionId };
    }
    return;
  }
  if (existing.state !== 'pending') throw new PipelineStoreError('Submission is still running or its outcome is uncertain. Keep this upload for reconciliation.', 503);
  if (inspectOnly) return { state: 'pending', submissionId: null };
  await assertUploadedObjectComplete(uploadedFile.storagePath, descriptor.fileSizeBytes);
  const uploadedBytes = await downloadUploadedObject(uploadedFile.storagePath);
  if (uploadedBytes.size !== descriptor.fileSizeBytes) throw new PipelineStoreError('The uploaded file bytes changed during validation.', 409);
  let normalizedBytes: Buffer | null = null;
  if (descriptor.assetType === 'sets') await assertUploadedSetPackage(uploadedBytes);
  else normalizedBytes = await validateUploadedAssetBytes(descriptor, uploadedBytes);
  const sourceContentSha256 = descriptor.assetType === 'imageAssets' && descriptor.extension !== 'svg'
    ? createHash('sha256').update(Buffer.from(await uploadedBytes.arrayBuffer())).digest('hex') : undefined;
  const committedRequest = { ...request, ...(sourceContentSha256 ? { source_content_sha256: sourceContentSha256 } : {}) };
  // Read-only validation may race cleanup. Recheck/commit native ownership
  // before normalization or submission so exactly one side obtains authority.
  const commitment = await prepare(true, committedRequest);
  if (commitment.state === 'owned') return;
  if (commitment.state !== 'submitting' || !isPipelineUploadToken(commitment.token)) throw new PipelineStoreError('Submission ownership was not confirmed.', 503);
  if (normalizedBytes) {
    const { error } = await storage.update(uploadedFile.storagePath, normalizedBytes, { contentType: 'image/svg+xml', cacheControl: '31536000' }).catch(() => ({ error: true }));
    if (error) throw new PipelineStoreError('Safe SVG storage could not be confirmed. Its submission commitment is retained.', 503);
    input.sourceFileSizeBytes = normalizedBytes.byteLength;
  }
  await createPipelineSubmission({ contributorId, contributorEmail, input, uploadToken: commitment.token, sourceContentSha256 });
  // No compensation on failure: the native insert may have committed even if
  // its response was lost. Cleanup can never cross this commitment.
};
