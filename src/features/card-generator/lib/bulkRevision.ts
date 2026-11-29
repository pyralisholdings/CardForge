import { getCardFaceCanvas, getGeneratorImageFieldKeyForElement, imageClearKey, resolveFreeformImageUrl, type DisplayCard } from '@/domain/rendering';
import { extractTemplateFieldDefinitions } from '@/domain/templates';
import { BACKING_BULK_FIELD_PREFIX } from '@/features/card-generator/lib/bulkContracts';

export type BulkRevisionMatch = { kind: 'unique-id' } | { kind: 'field'; key: string; label: string };

export interface BulkRevisionPlan {
  matchedCount: number;
  unmatchedRows: number[];
  ambiguousRows: number[];
  changedFields: string[];
  preservedFields: string[];
  finalArtifactCount: number;
  revisions: DisplayCard[];
}

const normalizedMatchValue = (value: unknown) => String(value ?? '').trim().toLocaleLowerCase();
const isImageClearMarker = (key: string) => key.startsWith('__cardforgeImageField.') && key.endsWith('.cleared');

const readMatchValue = (card: DisplayCard, match: BulkRevisionMatch) => (
  match.kind === 'unique-id' ? card.uniqueId : card.data[match.key]
);

export const buildBulkRevisionPlan = ({
  existing,
  incoming,
  match,
  scopeIds,
}: {
  existing: readonly DisplayCard[];
  incoming: readonly DisplayCard[];
  match: BulkRevisionMatch;
  scopeIds?: readonly string[];
}): BulkRevisionPlan => {
  // `undefined` means an intentional whole-Set revision. An explicit empty
  // array means the captured selection no longer resolves and must match
  // nothing; never widen that stale selection to the whole Set.
  const scope = scopeIds ? new Set(scopeIds) : null;
  const targets = new Map<string, DisplayCard[]>();
  existing.forEach((card) => {
    if (scope && !scope.has(card.uniqueId)) return;
    const value = normalizedMatchValue(readMatchValue(card, match));
    if (!value) return;
    targets.set(value, [...(targets.get(value) ?? []), card]);
  });
  const consumed = new Set<string>();
  const unmatchedRows: number[] = [];
  const ambiguousRows: number[] = [];
  const changedFields = new Set<string>();
  const preservedFields = new Set<string>();
  const revisions: DisplayCard[] = [];

  incoming.forEach((candidate, index) => {
    const value = normalizedMatchValue(readMatchValue(candidate, match));
    const matches = value ? targets.get(value) ?? [] : [];
    if (matches.length === 0) { unmatchedRows.push(index + 2); return; }
    if (matches.length > 1 || consumed.has(matches[0].uniqueId)) { ambiguousRows.push(index + 2); return; }
    const current = matches[0];
    consumed.add(current.uniqueId);
    Object.keys(current.data).forEach((key) => {
      if (!isImageClearMarker(key) && !(key in candidate.data)) preservedFields.add(key);
    });
    Object.keys(candidate.data).forEach((key) => {
      if (!isImageClearMarker(key) && candidate.data[key] !== current.data[key]) changedFields.add(key);
    });
    Object.keys(current.backingData ?? {}).forEach((key) => {
      if (!isImageClearMarker(key) && !Object.hasOwn(candidate.backingData ?? {}, key)) preservedFields.add(`${BACKING_BULK_FIELD_PREFIX}${key}`);
    });
    Object.keys(candidate.backingData ?? {}).forEach((key) => {
      if (!isImageClearMarker(key) && candidate.backingData?.[key] !== current.backingData?.[key]) changedFields.add(`${BACKING_BULK_FIELD_PREFIX}${key}`);
    });
    // A deliberate clear is a visible change even when the old legacy value
    // was already an empty string and rendered its Template fallback.
    const reportImageClearChanges = (before: DisplayCard['data'], changes: DisplayCard['data'], template: DisplayCard['template'], prefix = '') => {
      for (const field of extractTemplateFieldDefinitions(template)) {
        if (!field.isImage || !Object.hasOwn(changes, field.key)) continue;
        if ((before[imageClearKey(field.key)] === 'true') !== (changes[imageClearKey(field.key)] === 'true')) changedFields.add(`${prefix}${field.key}`);
      }
    };
    reportImageClearChanges(current.data, candidate.data, current.template);
    if (current.backingTemplate && candidate.backingData) {
      reportImageClearChanges(current.backingData ?? {}, candidate.backingData, current.backingTemplate, BACKING_BULK_FIELD_PREFIX);
    }
    // Updating values from data never changes design authority. Template
    // retargeting is an explicit Design/Save operation, not a side effect of
    // whichever Template happened to parse the incoming rows.
    const clearReplacedMarkers = (data: DisplayCard['data'], changes: DisplayCard['data'], template: DisplayCard['template']) => {
      const result = { ...data, ...changes };
      for (const field of extractTemplateFieldDefinitions(template)) {
        if (!field.isImage || !Object.hasOwn(changes, field.key) || !String(changes[field.key] ?? '').trim()) continue;
        if (result[imageClearKey(field.key)] === 'true') delete result[imageClearKey(field.key)];
      }
      return result;
    };
    revisions.push({
      ...current,
      data: clearReplacedMarkers(current.data, candidate.data, current.template),
      backingData: candidate.backingData
        ? current.backingTemplate
          ? clearReplacedMarkers(current.backingData ?? {}, candidate.backingData, current.backingTemplate)
          : { ...current.backingData, ...candidate.backingData }
        : current.backingData,
      updatedAt: new Date().toISOString(),
    });
  });

  return {
    matchedCount: revisions.length,
    unmatchedRows,
    ambiguousRows,
    changedFields: [...changedFields].sort(),
    preservedFields: [...preservedFields].sort(),
    finalArtifactCount: existing.length,
    revisions,
  };
};

export const buildBulkResourceRevisionPlan = ({
  existing,
  fieldKey,
  assignments,
}: {
  existing: readonly DisplayCard[];
  fieldKey: string;
  assignments: readonly { targetId: string; value: string }[];
}): BulkRevisionPlan => {
  const byId = new Map(existing.map((card) => [card.uniqueId, card]));
  const seen = new Set<string>();
  const revisions = assignments.map(({ targetId, value }) => {
    const current = byId.get(targetId);
    if (!current) throw new Error(`The selected Artifact ${targetId} is no longer in this Set.`);
    if (seen.has(targetId)) throw new Error(`The selected Artifact ${targetId} received more than one resource.`);
    seen.add(targetId);
    return {
      ...current,
      data: { ...current.data, [fieldKey]: value, ...(current.data[imageClearKey(fieldKey)] === 'true' ? { [imageClearKey(fieldKey)]: 'false' } : {}) },
      updatedAt: new Date().toISOString(),
    };
  });
  return {
    matchedCount: revisions.length,
    unmatchedRows: [],
    ambiguousRows: [],
    changedFields: revisions.some((card) => {
      const previous = byId.get(card.uniqueId);
      if (!previous) return false;
      if (card.data[fieldKey] !== previous.data[fieldKey]) return true;
      if (previous.data[imageClearKey(fieldKey)] !== 'true' || card.data[imageClearKey(fieldKey)] === 'true') return false;
      const resolve = (item: DisplayCard): string | undefined => {
        const elements = getCardFaceCanvas(item, 'front')?.elements;
        const image = elements?.find((element) => element.type === 'image' && getGeneratorImageFieldKeyForElement(item.template, element) === fieldKey);
        return image ? resolveFreeformImageUrl(image, item.data) : undefined;
      };
      const before = resolve(previous);
      const after = resolve(card);
      return before === undefined || after === undefined || before !== after;
    }) ? [fieldKey] : [],
    preservedFields: [...new Set(revisions.flatMap((card) => Object.keys(card.data).filter((key) => key !== fieldKey && !isImageClearMarker(key))))].sort(),
    finalArtifactCount: existing.length,
    revisions,
  };
};
