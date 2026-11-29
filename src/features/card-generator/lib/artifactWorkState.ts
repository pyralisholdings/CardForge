import { getCardFaceData, type DisplayCard } from '@/domain/rendering';
import { extractTemplateFieldDefinitions } from '@/domain/templates';
import { getMissingRequiredFieldLabels } from './cardDataDefaults';

export interface ArtifactWorkState {
  needsWork: boolean;
  missingFrontFields: string[];
  missingBackFields: string[];
}

const missingRequired = (template: DisplayCard['template'] | DisplayCard['backingTemplate'], data: DisplayCard['data'] | DisplayCard['backingData']) => {
  if (!template) return [];
  return extractTemplateFieldDefinitions(template)
    .filter((field) => !field.isStaticBaseText && field.required && (field.isImage || field.defaultValue === undefined))
    .filter((field) => field.isImage
      ? getMissingRequiredFieldLabels([field], data ?? {}, template).length > 0
      : data?.[field.key] === undefined || String(data?.[field.key] ?? '').trim() === '')
    .map((field) => field.label || field.key);
};

/** Derived creator attention state. It is never persisted as a second owner. */
export const getArtifactWorkState = (card: DisplayCard): ArtifactWorkState => {
  const missingFrontFields = missingRequired(card.template, card.data);
  const missingBackFields = missingRequired(card.backingTemplate, card.backingTemplate ? getCardFaceData(card, 'back') : undefined);
  return {
    needsWork: missingFrontFields.length > 0 || missingBackFields.length > 0,
    missingFrontFields,
    missingBackFields,
  };
};
