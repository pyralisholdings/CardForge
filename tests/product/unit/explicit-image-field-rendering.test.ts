import { describe, expect, it } from 'vitest';

import type { CardData } from '@/domain/cards';
import { reconstructMinimalTemplateObject, type FreeformCardElement } from '@/domain/templates';
import {
  buildImageFieldOverrideDataKey,
  getCardFaceCanvas,
  getImageFieldKeyForElement,
  resolveImageElementOverrides,
  setImageFieldValue,
  type DisplayCard,
} from '@/domain/rendering';
import { resolveFreeformImageUrl } from '@/features/card-rendering/model/elementStyles';

const fallbackArtwork = 'https://example.test/fallback.webp';
const cardArtwork = 'https://example.test/card-specific.webp';

const artworkElement: FreeformCardElement = {
  id: 'artwork',
  type: 'image',
  name: 'Artwork — Bottom Layer',
  x: 72,
  y: 66,
  width: 612,
  height: 570,
  zIndex: 0,
  locked: true,
  content: fallbackArtwork,
  imageSource: fallbackArtwork,
  imageObjectFit: 'cover',
};

const frameElement: FreeformCardElement = {
  id: 'frame-overlay',
  type: 'image',
  name: 'Frame Overlay',
  x: 0,
  y: 0,
  width: 750,
  height: 1050,
  zIndex: 1,
  locked: true,
  content: 'https://example.test/frame.webp',
  imageSource: 'https://example.test/frame.webp',
};

const template = reconstructMinimalTemplateObject({
  id: 'agent-template',
  name: 'Agent Template',
  aspectRatio: '750:1050',
  fieldContracts: [{
    key: 'artwork',
    type: 'image',
    label: 'Artwork',
    elementId: 'artwork',
    required: false,
    description: 'Optional per-card artwork override with a fixed Template fallback.',
  }],
  freeformCanvas: {
    width: 750,
    height: 1050,
    gridSize: 15,
    elements: [artworkElement, frameElement],
  },
});

const displayCard = (data: CardData): DisplayCard => ({
  uniqueId: 'card-1',
  template,
  backingTemplate: null,
  backingTemplateId: null,
  data,
});

describe('explicit image field rendering contracts', () => {
  it('renders card-specific artwork when an explicit image contract targets a fixed-source image element', () => {
    const card = displayCard({ artwork: cardArtwork });
    const canvas = getCardFaceCanvas(card, 'front');
    const artwork = canvas?.elements.find((element) => element.id === 'artwork');

    expect(artwork?.imageSource).toContain('{{artwork:');
    expect(artwork && getImageFieldKeyForElement(artwork)).toBe('artwork');
    expect(artwork && resolveFreeformImageUrl(artwork, card.data)).toBe(cardArtwork);
  });

  it('preserves the fixed Template artwork when the card has no per-card override', () => {
    const card = displayCard({});
    const canvas = getCardFaceCanvas(card, 'front');
    const artwork = canvas?.elements.find((element) => element.id === 'artwork');

    expect(artwork?.imageSource).toBe(fallbackArtwork);
    expect(artwork && resolveFreeformImageUrl(artwork, card.data)).toBe(fallbackArtwork);
  });

  it('retains legacy Template artwork for an existing empty image value', () => {
    const card = displayCard({ artwork: '' });
    const artwork = getCardFaceCanvas(card, 'front')?.elements.find((element) => element.id === 'artwork');
    expect(artwork && resolveFreeformImageUrl(artwork, card.data)).toBe(fallbackArtwork);
  });

  it('renders a scoped authored default for absent and legacy-empty image values', () => {
    const bound = { ...template, fieldContracts: [{ ...template.fieldContracts![0], defaultValue: fallbackArtwork }], freeformCanvas: { ...template.freeformCanvas!, elements: [{ ...artworkElement, imageSource: '{{artwork}}', content: '{{artwork}}' }] } };
    for (const data of [{}, { artwork: '' }]) {
      const card = { ...displayCard(data), template: bound };
      const artwork = getCardFaceCanvas(card, 'front')?.elements[0];
      expect(artwork && resolveFreeformImageUrl(artwork, data)).toBe(fallbackArtwork);
    }
    const cleared = setImageFieldValue({}, 'artwork', '');
    const artwork = getCardFaceCanvas({ ...displayCard(cleared), template: bound }, 'front')?.elements[0];
    expect(artwork && resolveFreeformImageUrl(artwork, cleared)).toBe('');
    const staticSource = { ...bound, freeformCanvas: { ...bound.freeformCanvas!, elements: [artworkElement] }, fieldContracts: [{ ...bound.fieldContracts[0], defaultValue: cardArtwork }] };
    const staticCard = { ...displayCard({}), template: staticSource };
    const projected = getCardFaceCanvas(staticCard, 'front')?.elements[0];
    expect(projected && resolveFreeformImageUrl(projected, staticCard.data)).toBe(cardArtwork);
  });

  it('uses the fixed artwork instead of a retained per-card value', () => {
    const fixed = { ...template, fieldContracts: [{ ...template.fieldContracts![0], fixed: true }] };
    const card = { ...displayCard({ artwork: cardArtwork }), template: fixed };
    const artwork = getCardFaceCanvas(card, 'front')?.elements.find((element) => element.id === 'artwork');
    expect(artwork && resolveFreeformImageUrl(artwork, card.data)).toBe(fallbackArtwork);
    expect(card.data.artwork).toBe(cardArtwork);
  });

  it('only removes the fallback after an explicit new clear', () => {
    const data = setImageFieldValue({ artwork: cardArtwork }, 'artwork', '');
    const artwork = getCardFaceCanvas(displayCard(data), 'front')?.elements.find((element) => element.id === 'artwork');
    expect(artwork && resolveFreeformImageUrl(artwork, data)).toBe('');
    const replaced = setImageFieldValue(data, 'artwork', cardArtwork);
    expect(replaced['__cardforgeImageField.artwork.cleared']).toBeUndefined();
    const next = getCardFaceCanvas(displayCard(replaced), 'front')?.elements.find((element) => element.id === 'artwork');
    expect(next && resolveFreeformImageUrl(next, replaced)).toBe(cardArtwork);
  });

  it('uses the explicit contract key for image crop and placement overrides even when the fallback image is fixed', () => {
    const data: CardData = {
      artwork: cardArtwork,
      [buildImageFieldOverrideDataKey('artwork', 'fit')]: 'contain',
      [buildImageFieldOverrideDataKey('artwork', 'positionX')]: '35%',
    };
    const card = displayCard(data);
    const canvas = getCardFaceCanvas(card, 'front');
    const artwork = canvas?.elements.find((element) => element.id === 'artwork');

    expect(artwork).toBeDefined();
    const fieldKey = artwork ? getImageFieldKeyForElement(artwork) : undefined;
    expect(fieldKey).toBe('artwork');
    const resolved = artwork ? resolveImageElementOverrides(artwork, data, fieldKey) : null;
    expect(resolved?.imageStyle.objectFit).toBe('contain');
    expect(resolved?.imageStyle.objectPosition).toBe('35% center');
  });

  it('does not turn an unrelated locked frame layer into card data', () => {
    const card = displayCard({ artwork: cardArtwork });
    const canvas = getCardFaceCanvas(card, 'front');
    const frame = canvas?.elements.find((element) => element.id === 'frame-overlay');

    expect(frame?.imageSource).toBe('https://example.test/frame.webp');
    expect(frame && resolveFreeformImageUrl(frame, card.data)).toBe('https://example.test/frame.webp');
  });

  it('leaves an unresolved optional image empty instead of requesting a remote placeholder', () => {
    expect(resolveFreeformImageUrl({
      ...artworkElement,
      content: '{{companyLogo}}',
      imageSource: '{{companyLogo}}',
    }, { companyLogo: '' }, 'Company logo')).toBe('');
  });
});
