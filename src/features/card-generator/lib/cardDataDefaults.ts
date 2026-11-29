import type { CardData } from '@/domain/cards';
import type { TCGCardTemplate } from '@/domain/templates';
import { toTitleCase } from '@/shared/text';
import { extractTemplateFieldDefinitions, type TemplateFieldDefinition } from '@/domain/templates';
import { buildStructuredRowsDataKey, getCardFaceCanvas, getGeneratorImageFieldKeyForElement, imageClearKey, parseStructuredRowsValue, resolveFreeformImageUrl, stringifyStructuredRowsValue } from '@/domain/rendering';

const imagePlaceholderForField = (fieldKey: string): string =>
  `https://placehold.co/600x400.png?text=${encodeURIComponent(toTitleCase(fieldKey))}`;

export const valueForTemplateField = (
  field: TemplateFieldDefinition,
  existingData?: CardData | null
): string | number => {
  const currentValue = existingData?.[field.key];
  if (currentValue !== undefined) return currentValue;
  if (field.defaultValue !== undefined) return field.defaultValue;
  if (field.isImage) return imagePlaceholderForField(field.key);
  return '';
};

export const initializeCardDataFromTemplate = (
  template?: TCGCardTemplate | null,
  existingData?: CardData | null,
  preserveImageSources = false,
): [TemplateFieldDefinition[], CardData] => {
  if (!template) return [[], {}];

  const fields = extractTemplateFieldDefinitions(template);
  const data = fields.reduce<CardData>((acc, field) => {
    // An absent override in an existing card means the Template owns the image.
    if (preserveImageSources && field.isImage && existingData?.[field.key] === undefined) return acc;
    // Existing-card editing must not materialize Template preview examples,
    // including when a newly paired back has no backing data yet.
    const previewValue = preserveImageSources ? undefined : template.templatePreviewData?.[field.key];
    acc[field.key] = valueForTemplateField(field, existingData ?? (previewValue !== undefined ? { [field.key]: previewValue } : null));
    return acc;
  }, { ...existingData });

  const structuredGroups = new Map<string, TemplateFieldDefinition[]>();
  fields.forEach((field) => {
    if (field.contentModel !== 'structuredRows' || !field.sourceElementId) return;
    const group = structuredGroups.get(field.sourceElementId) ?? [];
    group.push(field);
    structuredGroups.set(field.sourceElementId, group);
  });

  structuredGroups.forEach((groupFields, elementId) => {
    const dataKey = buildStructuredRowsDataKey(elementId);
    if (existingData?.[dataKey] !== undefined) {
      data[dataKey] = existingData[dataKey];
      return;
    }
    data[dataKey] = stringifyStructuredRowsValue([
      Object.fromEntries(groupFields.map((field) => [field.key, String(data[field.key] ?? '')])),
    ]);
  });

  return [fields, data];
};

export const completeCardDataWithTemplateDefaults = (
  fields: TemplateFieldDefinition[],
  data: CardData,
  preserveImageSources = false,
): CardData => {
  const finalData = { ...data };

  fields.forEach((field) => {
    if (field.isImage && data[field.key] === undefined && (preserveImageSources || field.defaultValue === undefined)) return;
    if (finalData[field.key] === undefined || String(finalData[field.key]).trim() === `{{${field.key}}}`) {
      finalData[field.key] = valueForTemplateField(field);
    }
  });

  const structuredGroups = new Map<string, TemplateFieldDefinition[]>();
  fields.forEach((field) => {
    if (field.contentModel !== 'structuredRows' || !field.sourceElementId) return;
    const group = structuredGroups.get(field.sourceElementId) ?? [];
    group.push(field);
    structuredGroups.set(field.sourceElementId, group);
  });

  structuredGroups.forEach((groupFields, elementId) => {
    const dataKey = buildStructuredRowsDataKey(elementId);
    if (finalData[dataKey] !== undefined) return;
    finalData[dataKey] = stringifyStructuredRowsValue([
      Object.fromEntries(groupFields.map((field) => [field.key, String(finalData[field.key] ?? '')])),
    ]);
  });

  return finalData;
};

export const getMissingRequiredFieldLabels = (
  fields: TemplateFieldDefinition[],
  data: CardData,
  template?: TCGCardTemplate | null,
): string[] => fields
  .filter((field) => field.required)
  .filter((field) => {
    if (field.contentModel !== 'structuredRows' || !field.sourceElementId) {
      if (field.isImage && !String(data[field.key] ?? '').trim() && data[imageClearKey(field.key)] !== 'true' && template) {
        const canvas = getCardFaceCanvas({ uniqueId: 'required-field-validation', template, data }, 'front');
        const source = canvas?.elements.find((element) => element.type === 'image' && getGeneratorImageFieldKeyForElement(template, element) === field.key);
        if (source && resolveFreeformImageUrl(source, data)) return false;
      }
      return String(data[field.key] ?? '').trim().length === 0;
    }
    const rows = parseStructuredRowsValue(data[buildStructuredRowsDataKey(field.sourceElementId)]);
    return rows.length === 0 || rows.every((row) => String(row[field.key] ?? '').trim().length === 0);
  })
  .map((field) => field.label || field.key);
