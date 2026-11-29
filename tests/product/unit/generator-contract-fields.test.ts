import { describe, expect, it } from 'vitest';

import { extractTemplateFieldDefinitions, normalizeTemplateFieldContracts, reconstructMinimalTemplateObject } from '@/domain/templates';
import type { TCGCardTemplate } from '@/domain/templates';

describe('generator contract field behavior', () => {
  it('keeps explicit image choices independent of lock when a Template is saved and reopened', () => {
    const image = { id: 'art', name: 'Art', type: 'image' as const, x: 0, y: 0, width: 100, height: 100, zIndex: 0, imageSource: '{{artwork}}' };
    const template: TCGCardTemplate = { id: 'fixed', name: 'Fixed', aspectRatio: '63:88', fieldContracts: [{ key: 'artwork', elementId: 'art', type: 'image', fixed: true }], freeformCanvas: { width: 630, height: 880, elements: [image] } };
    const reopened = reconstructMinimalTemplateObject(normalizeTemplateFieldContracts(template));
    expect(reopened.fieldContracts?.[0]).toMatchObject({ key: 'artwork', elementId: 'art', fixed: true });
    expect(extractTemplateFieldDefinitions(reopened).map(field => field.key)).not.toContain('artwork');
    reopened.freeformCanvas!.elements[0].locked = true;
    expect(extractTemplateFieldDefinitions(reopened).map(field => field.key)).not.toContain('artwork');
    reopened.fieldContracts![0].fixed = false;
    expect(extractTemplateFieldDefinitions(reopened).map(field => field.key)).toContain('artwork');
    reopened.freeformCanvas!.elements[0].locked = false;
    expect(extractTemplateFieldDefinitions(reopened).map(field => field.key)).toContain('artwork');
  });
  it('keeps explicit image intent independent of the layout lock', () => {
    const template: TCGCardTemplate = { id: 'fixed', name: 'Fixed', aspectRatio: '63:88', fieldContracts: [{ key: 'artwork', elementId: 'art', type: 'image', fixed: true }], freeformCanvas: { width: 630, height: 880, elements: [{ id: 'art', name: 'Art', type: 'image', x: 0, y: 0, width: 100, height: 100, zIndex: 0, imageSource: '{{artwork}}' }] } };
    expect(extractTemplateFieldDefinitions(template).map(f => f.key)).not.toContain('artwork');
    template.freeformCanvas!.elements[0].locked = true;
    expect(extractTemplateFieldDefinitions(template).map(f => f.key)).not.toContain('artwork');
    template.fieldContracts![0].fixed = false;
    expect(extractTemplateFieldDefinitions(template).map(f => f.key)).toContain('artwork');
    template.freeformCanvas!.elements[0].locked = false;
    expect(extractTemplateFieldDefinitions(template).map(f => f.key)).toContain('artwork');
  });
  it('preserves an explicit empty formatting contract as plain text', () => {
    const template: TCGCardTemplate = {
      id: 'template-plain-text-contract',
      name: 'Plain Text Contract',
      aspectRatio: '63:88',
      fieldContracts: [
        {
          key: 'card_name',
          elementId: 'card-name',
          label: 'Card Name',
          type: 'text',
          required: true,
          allowedFormatting: [],
        },
      ],
      freeformCanvas: {
        width: 630,
        height: 880,
        elements: [
          {
            id: 'card-name',
            type: 'text',
            name: 'Card Name',
            x: 0,
            y: 0,
            width: 200,
            height: 40,
            zIndex: 1,
            content: '{{card_name:"ROCK"}}',
          },
        ],
      },
    };

    const [field] = extractTemplateFieldDefinitions(template);
    expect(field).toMatchObject({
      key: 'card_name',
      allowedFormatting: [],
      supportsRichText: false,
    });
  });

  it('uses explicit image contracts and excludes locked static decoration from generator fields', () => {
    const template: TCGCardTemplate = {
      id: 'template-layered-card',
      name: 'Layered Card',
      aspectRatio: '63:88',
      fieldContracts: [
        {
          key: 'artwork',
          elementId: 'artwork',
          label: 'Artwork',
          type: 'image',
          required: true,
        },
      ],
      freeformCanvas: {
        width: 630,
        height: 880,
        elements: [
          {
            id: 'artwork',
            type: 'image',
            name: 'Artwork — Bottom Layer',
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            zIndex: 0,
            locked: false,
            imageSource: 'https://example.com/rock-test-art.png',
          },
          {
            id: 'frame-overlay',
            type: 'image',
            name: 'Premium Frame Overlay — Locked',
            x: 0,
            y: 0,
            width: 200,
            height: 200,
            zIndex: 10,
            locked: true,
            imageSource: 'https://example.com/frame-overlay.png',
          },
        ],
      },
    };

    const fields = extractTemplateFieldDefinitions(template);
    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({
      key: 'artwork',
      label: 'Artwork',
      isImage: true,
      required: true,
      defaultValue: undefined,
      supportsRichText: false,
    });
  });
});
