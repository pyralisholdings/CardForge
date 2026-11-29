import type { CardData } from '@/domain/cards';
import type { FreeformCardElement } from '@/domain/templates';
import { getImageFieldKeyForElement, replacePlaceholdersLocal } from './textBindings';

/** Transient rendering metadata, never written into the authored Template. */
const FIXED_IMAGE = Symbol('cardforge-fixed-image');
export const markFixedImage = (element: FreeformCardElement): FreeformCardElement => ({ ...element, [FIXED_IMAGE]: true } as FreeformCardElement & { [FIXED_IMAGE]: boolean });
export const isFixedImage = (element: FreeformCardElement): boolean => Boolean((element as FreeformCardElement & { [FIXED_IMAGE]?: boolean })[FIXED_IMAGE]);

export const imageClearKey = (fieldKey: string): string => `__cardforgeImageField.${fieldKey}.cleared`;
export const isImageClearKey = (key: string): boolean => key.startsWith('__cardforgeImageField.') && key.endsWith('.cleared');
export const setImageFieldValue = (data: CardData, fieldKey: string, value: string): CardData => {
  const next = { ...data, [fieldKey]: value };
  if (value.trim() === '') next[imageClearKey(fieldKey)] = 'true';
  else delete next[imageClearKey(fieldKey)];
  return next;
};

export const isRenderableImageSource = (value?: string): value is string =>
  !!value && (
    value.startsWith('http')
    || value.startsWith('data:')
    || value.startsWith('blob:')
    || value.startsWith('cardforge-browser-asset://')
    || value.startsWith('/')
  );

export const resolveFreeformImageUrl = (
  element: FreeformCardElement,
  data: CardData,
  _fallbackText = 'Artwork'
): string => {
  if (element.imageSource === '__cardforge_deleted_media_blank__') return '';
  if (isFixedImage(element)) {
    const source = replacePlaceholdersLocal(element.imageSource || element.content, {}, false);
    return isRenderableImageSource(source) ? source : '';
  }
  const imageFieldKey = getImageFieldKeyForElement(element);
  if (data[imageClearKey(imageFieldKey)] === 'true') return '';
  const keyedFieldValue = data[imageFieldKey];
  const legacyBlank = typeof keyedFieldValue === 'string' && !keyedFieldValue.trim();
  if (typeof keyedFieldValue === 'string' && isRenderableImageSource(keyedFieldValue)) {
    return keyedFieldValue;
  }

  // Older cards used an empty string to mean “use the Template picture”. An
  // explicit clear has its own marker and was handled above.
  let sourceData = data;
  if (legacyBlank) {
    sourceData = { ...data };
    delete sourceData[imageFieldKey];
  }
  const source = replacePlaceholdersLocal(element.imageSource || element.content, sourceData, false);
  if (isRenderableImageSource(source)) return source;

  const keyedValue = source ? data[source] : undefined;
  if (typeof keyedValue === 'string' && isRenderableImageSource(keyedValue)) return keyedValue;

  return '';
};
