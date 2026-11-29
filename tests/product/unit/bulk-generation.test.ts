import { describe, expect, it } from 'vitest';

import {
  buildInitialColumnMapping,
  autoMapRequiredFields,
  createBulkContractSummary,
  createBulkDisplayCards,
  createBulkFaceFieldDefinitions,
  createBulkExampleCsv,
  createBulkExampleJson,
  createBulkExampleStructuredText,
  createBulkImportContract,
  createBulkPreview,
  getBulkGenerationBlockingIssues,
  getUnmappedRequiredFieldKeys,
  normalizeJsonObjectsToRows,
  parseBulkDataSource,
  parseStructuredTextToRows,
  resolveDuplicateFieldMapping,
  shouldBlockBulkGeneration,
  updateColumnMapping,
} from '@/features/card-generator/lib/bulkGeneration';
import type { TCGCardTemplate } from '@/domain/templates';
import { buildBulkRevisionPlan } from '@/features/card-generator/lib/bulkRevision';

describe('bulk generation helpers', () => {
  it('allows an omitted required field with an authored default but rejects a supplied blank', () => {
    const field = { key: 'Title', label: 'Title', control: 'input' as const, editor: 'text-editor' as const, contentModel: 'text' as const, required: true, isImage: false, isMultiline: false, supportsRichText: true, defaultValue: 'Ace' };
    const omitted = createBulkPreview({ rows: [['Other'], ['value']], columnMapping: { Other: '' }, fieldDefinitions: [field] });
    expect(omitted.globalWarnings.some((warning) => warning.includes('Required template fields'))).toBe(false);
    const blank = createBulkPreview({ rows: [['Title'], ['']], columnMapping: { Title: 'Title' }, fieldDefinitions: [field] });
    expect(blank.rowWarnings).toContain('Row 2: Missing value for Title');
  });
  it('builds initial column mapping with case-insensitive matching', () => {
    const headers = ['RulesText', 'TYPELINE', 'unknownCol'];
    const fieldKeys = ['rulesText', 'typeLine', 'setCode'];

    expect(buildInitialColumnMapping(headers, fieldKeys)).toEqual({
      RulesText: 'rulesText',
      TYPELINE: 'typeLine',
    });
  });

  it('builds initial column mapping from field labels and spaced headers', () => {
    const headers = ['Center Mark', 'New Text', 'Artwork Url'];
    const fields = [
      {
        key: 'CenterMark',
        label: 'Center Mark',
        control: 'input' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: false,
      },
      {
        key: 'newText',
        label: 'New Text',
        control: 'textarea' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: false,
        isImage: false,
        isMultiline: true,
        supportsRichText: true,
      },
      {
        key: 'artworkUrl',
        label: 'Artwork Url',
        control: 'input' as const,
        editor: 'image-input' as const,
        contentModel: 'image' as const,
        required: false,
        isImage: true,
        isMultiline: false,
        supportsRichText: false,
      },
    ];

    expect(buildInitialColumnMapping(headers, fields)).toEqual({
      'Center Mark': 'CenterMark',
      'New Text': 'newText',
      'Artwork Url': 'artworkUrl',
    });
  });

  it('updates column mapping for advanced interactions', () => {
    const current = {
      rulesText: 'rulesText',
      typeLine: 'typeLine',
    };

    const remapped = updateColumnMapping(current, 'typeLine', 'setCode');
    expect(remapped).toEqual({
      rulesText: 'rulesText',
      typeLine: 'setCode',
    });

    const ignored = updateColumnMapping(remapped, 'rulesText', '__unmapped__');
    expect(ignored).toEqual({
      rulesText: '',
      typeLine: 'setCode',
    });
  });

  it('blocks generation only when strict mode has warnings', () => {
    expect(shouldBlockBulkGeneration(false, 1, 0)).toBe(false);
    expect(shouldBlockBulkGeneration(true, 0, 0)).toBe(false);
    expect(shouldBlockBulkGeneration(true, 1, 0)).toBe(true);
    expect(shouldBlockBulkGeneration(true, 0, 2)).toBe(true);
  });

  it('flags structurally invalid CSV before generation', () => {
    expect(
      getBulkGenerationBlockingIssues(
        ['Rank', 'Suit'],
        [
          ['Rank', 'Suit'],
          ['A'],
          ['K', 'Hearts', 'Extra'],
        ],
        { Rank: 'rank', Suit: 'suit' }
      )
    ).toEqual([
      'Row 2 has 1 column; expected 2.',
      'Row 3 has 3 columns; expected 2.',
    ]);
  });

  it('flags duplicate headers and missing mappings as blocking issues', () => {
    expect(
      getBulkGenerationBlockingIssues(
        ['Rank', 'rank', 'Suit'],
        [['Rank', 'rank', 'Suit'], ['A', 'Ace', 'Spades']],
        { Rank: '', rank: '', Suit: '' }
      )
    ).toEqual([
      'Duplicate CSV header detected: Rank',
      'Map at least one CSV column to a template field before generating.',
    ]);
  });

  it('creates template-specific example CSV data from field definitions', () => {
    const template: TCGCardTemplate = {
      id: 'example-template',
      name: 'Example Template',
      aspectRatio: '63:88',
      templatePreviewData: {
        cardName: 'Preview Name',
      },
    };

    expect(createBulkExampleCsv({
      template,
      fieldDefinitions: [
        {
          key: 'cardName',
          label: 'Card Name',
          control: 'input',
          editor: 'text-editor',
          contentModel: 'text',
          required: true,
          isImage: false,
          isMultiline: false,
          supportsRichText: false,
        },
        {
          key: 'artworkUrl',
          label: 'Artwork URL',
          control: 'input',
          editor: 'text-editor',
          contentModel: 'image',
          required: false,
          isImage: true,
          isMultiline: false,
          supportsRichText: false,
        },
      ],
    })).toContain('Preview Name');
  });

  it('auto-maps unmapped required fields from matching keys, labels, or label words', () => {
    const fields = [
      {
        key: 'cardName',
        label: 'Card Name',
        control: 'input' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: false,
      },
      {
        key: 'rulesText',
        label: 'Rules Text',
        control: 'textarea' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: true,
        isImage: false,
        isMultiline: true,
        supportsRichText: true,
      },
    ];

    const nextMapping = autoMapRequiredFields(
      ['Name', 'Rules Text', 'Notes'],
      fields,
      { Name: '', 'Rules Text': '', Notes: '' }
    );

    expect(nextMapping).toEqual({
      Name: 'cardName',
      'Rules Text': 'rulesText',
      Notes: '',
    });
    expect(getUnmappedRequiredFieldKeys(fields, nextMapping)).toEqual([]);
  });

  it('resolves duplicate field mapping by keeping the first mapped header', () => {
    expect(resolveDuplicateFieldMapping({
      Name: 'cardName',
      Title: 'cardName',
      Rules: 'rulesText',
    }, 'cardName')).toEqual({
      Name: 'cardName',
      Title: '',
      Rules: 'rulesText',
    });
  });

  it('creates template-specific import-ready JSON data from field definitions', () => {
    const template: TCGCardTemplate = {
      id: 'example-template',
      name: 'Example Template',
      aspectRatio: '63:88',
      templatePreviewData: {
        cardName: 'Preview Name',
      },
    };

    const json = createBulkExampleJson({
      template,
      fieldDefinitions: [
        {
          key: 'cardName',
          label: 'Card Name',
          control: 'input',
          editor: 'text-editor',
          contentModel: 'text',
          required: true,
          isImage: false,
          isMultiline: false,
          supportsRichText: false,
        },
        {
          key: 'rulesText',
          label: 'Rules Text',
          control: 'textarea',
          editor: 'text-editor',
          contentModel: 'text',
          required: false,
          isImage: false,
          isMultiline: true,
          supportsRichText: true,
          defaultValue: 'Default rules',
        },
      ],
    });

    expect(JSON.parse(json)).toEqual([
      {
        cardName: 'Preview Name',
        rulesText: 'Default rules',
      },
    ]);
  });

  it('creates structured Field: value example text from field definitions', () => {
    expect(createBulkExampleStructuredText({
      template: {
        id: 'structured-example-template',
        name: 'Structured Example',
        aspectRatio: '63:88',
      },
      fieldDefinitions: [
        {
          key: 'cardName',
          label: 'Card Name',
          control: 'input',
          editor: 'text-editor',
          contentModel: 'text',
          required: true,
          isImage: false,
          isMultiline: false,
          supportsRichText: false,
          defaultValue: 'Ashen Crown',
        },
        {
          key: 'rulesText',
          label: 'Rules Text',
          control: 'textarea',
          editor: 'text-editor',
          contentModel: 'text',
          required: false,
          isImage: false,
          isMultiline: true,
          supportsRichText: true,
        },
      ],
    })).toContain('cardName: Ashen Crown');
  });

  it('summarizes contract fields for the bulk setup panel', () => {
    expect(createBulkContractSummary([
      {
        key: 'name',
        label: 'Name',
        control: 'input',
        editor: 'text-editor',
        contentModel: 'text',
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: true,
      },
      {
        key: 'art',
        label: 'Art',
        control: 'input',
        editor: 'image-input',
        contentModel: 'image',
        required: false,
        isImage: true,
        isMultiline: false,
        supportsRichText: false,
      },
      {
        key: 'trait',
        label: 'Trait',
        control: 'input',
        editor: 'structured-rows',
        contentModel: 'structuredRows',
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: true,
        sourceElementId: 'trait-row',
        sourceElementName: 'Trait Row',
      },
      {
        key: 'value',
        label: 'Value',
        control: 'input',
        editor: 'structured-rows',
        contentModel: 'structuredRows',
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: true,
        sourceElementId: 'trait-row',
        sourceElementName: 'Trait Row',
      },
    ])).toMatchObject({
      fieldCount: 4,
      requiredFieldCount: 3,
      optionalFieldCount: 1,
      richTextFieldCount: 3,
      imageFieldCount: 1,
      structuredRowFieldCount: 2,
      structuredRowGroupCount: 1,
      requiredFields: [
        { key: 'name', label: 'Name', type: 'text' },
        { key: 'trait', label: 'Trait', type: 'structuredRows' },
        { key: 'value', label: 'Value', type: 'structuredRows' },
      ],
      optionalFields: [
        { key: 'art', label: 'Art', type: 'image' },
      ],
      structuredRowGroups: [
        {
          id: 'trait-row',
          label: 'Trait Row',
          columns: [
            { key: 'trait', label: 'Trait' },
            { key: 'value', label: 'Value' },
          ],
        },
      ],
    });
  });

  it('normalizes JSON object arrays into bulk rows', () => {
    expect(normalizeJsonObjectsToRows([
      { Name: 'Badge One', Company: 'Northstar' },
      { Company: 'ForgeWorks', Role: 'Speaker' },
    ])).toEqual([
      ['Name', 'Company', 'Role'],
      ['Badge One', 'Northstar', ''],
      ['', 'ForgeWorks', 'Speaker'],
    ]);
  });

  it('rejects nested JSON values for bulk rows', () => {
    expect(() => normalizeJsonObjectsToRows([
      { Name: 'Nested', Stats: { Power: 2 } },
    ])).toThrow('JSON row 1 field "Stats" must be a string, number, boolean, or empty value.');
  });

  it('parses structured text records into bulk rows', () => {
    expect(parseStructuredTextToRows(`
Name: Emberclaw Whelp
Type Line: Creature - Dragon
Rules Text:
Flying.
When this enters play, deal 1 damage.
Transitions[1].Position: 908

---

Name: Moonlit Ranger
Type Line: Hero - Scout
Rules Text: Draw a card.
Transitions[1].Position: 421
    `)).toEqual([
      ['Name', 'Type Line', 'Rules Text', 'Transitions[1].Position'],
      ['Emberclaw Whelp', 'Creature - Dragon', 'Flying.\nWhen this enters play, deal 1 damage.', '908'],
      ['Moonlit Ranger', 'Hero - Scout', 'Draw a card.', '421'],
    ]);
  });

  it('auto-detects CSV, JSON, and structured text data sources', () => {
    expect(parseBulkDataSource('Name,Role\nAvery,Designer', 'auto')).toEqual([
      ['Name', 'Role'],
      ['Avery', 'Designer'],
    ]);
    expect(parseBulkDataSource('[{"Name":"Avery","Role":"Designer"}]', 'auto')).toEqual([
      ['Name', 'Role'],
      ['Avery', 'Designer'],
    ]);
    expect(parseBulkDataSource('Name: Avery\nRole: Designer', 'auto')).toEqual([
      ['Name', 'Role'],
      ['Avery', 'Designer'],
    ]);
  });

  it('parses numbered and bulleted Field value text as readable bulk input', () => {
    expect(parseBulkDataSource([
      '1. Name: Aetherglass Vanguard',
      '- Type: Creature',
      '* Rules Text: Flying',
      '',
      '2. Name: Ember Archive',
      '- Type: Artifact',
      '- Rules Text: Draw a card.',
    ].join('\n'), 'structured')).toEqual([
      ['Name', 'Type', 'Rules Text'],
      ['Aetherglass Vanguard', 'Creature', 'Flying'],
      ['Ember Archive', 'Artifact', 'Draw a card.'],
    ]);
  });

  it('creates preview warnings and row overrides from mapped CSV data', () => {
    expect(createBulkPreview({
      rows: [
        ['Name', 'Rules', 'Ignored'],
        ['Card 1', '', 'unused'],
      ],
      columnMapping: {
        Name: 'name',
        Rules: 'rulesText',
      },
      fieldDefinitions: [
        {
          key: 'name',
          label: 'Name',
          control: 'input',
          editor: 'text-editor',
          contentModel: 'text',
          required: true,
          isImage: false,
          isMultiline: false,
          supportsRichText: false,
        },
        {
          key: 'rulesText',
          label: 'Rules Text',
          control: 'textarea',
          editor: 'text-editor',
          contentModel: 'text',
          required: true,
          isImage: false,
          isMultiline: true,
          supportsRichText: true,
        },
      ],
      previewOverrides: {
        2: {
          rulesText: 'Overridden rules',
        },
      },
    })).toMatchObject({
      globalWarnings: ['Unmapped CSV columns will be skipped: Ignored'],
      rows: [
        {
          rowNumber: 2,
          mappedData: {
            name: 'Card 1',
            rulesText: 'Overridden rules',
          },
          warnings: [],
        },
      ],
    });
  });

  it('validates all rows while keeping the visible sample bounded and honors explicit Ignore', () => {
    const field = { key: 'rank', label: 'Rank', control: 'input' as const, editor: 'text-editor' as const,
      contentModel: 'text' as const, required: true, isImage: false, isMultiline: false, supportsRichText: false };
    const rows = [['Rank', 'Production Notes'], ...Array.from({ length: 26 }, (_, index) => [index === 25 ? '' : 'A', 'unused'])];
    const unresolved = createBulkPreview({ rows, columnMapping: { Rank: 'rank' }, fieldDefinitions: [field], maxPreviewRows: 25 });
    expect(unresolved.rows).toHaveLength(25);
    expect(unresolved.rowWarnings).toContain('Row 27: Missing value for rank');
    expect(unresolved.globalWarnings).toContain('Unmapped CSV columns will be skipped: Production Notes');
    rows[26][0] = 'K';
    const ignored = createBulkPreview({ rows, columnMapping: { Rank: 'rank', 'Production Notes': '' }, fieldDefinitions: [field], maxPreviewRows: 25 });
    expect(ignored.globalWarnings).toEqual([]);
    expect(ignored.rowWarnings).toEqual([]);
  });

  it('keeps per-row omitted revision fields while honoring explicit blanks and new-card defaults', () => {
    const template = { id: 'fixture', name: 'Fixture', aspectRatio: '63:88' } as TCGCardTemplate;
    const text = { control: 'input' as const, editor: 'text-editor' as const, contentModel: 'text' as const,
      isImage: false, isMultiline: false, supportsRichText: false };
    const fields = [
      { ...text, key: 'rank', label: 'Rank', required: true },
      { ...text, key: 'title', label: 'Title', required: true, defaultValue: 'Default title' },
      { ...text, key: 'notes', label: 'Notes', required: false, defaultValue: 'Default note' },
    ];
    const rows = parseBulkDataSource('[{"ID":"one","rank":"A","notes":""},{"ID":"two","rank":"K","title":"Changed"}]', 'json', true);
    const columnMapping = { ID: '', rank: 'rank', title: 'title', notes: 'notes' };
    const preview = createBulkPreview({ rows, columnMapping, fieldDefinitions: fields, partialRevision: true });
    expect(preview.globalWarnings).toEqual([]);
    expect(preview.rowWarnings).toEqual([]);
    const incoming = createBulkDisplayCards({ template, fieldDefinitions: fields, rows, columnMapping,
      partialRevision: true, createId: (row) => rows[row - 1][0] });
    expect(incoming.map(card => card.data)).toEqual([{ rank: 'A', notes: '' }, { rank: 'K', title: 'Changed' }]);
    const existing = [
      { ...incoming[0], data: { rank: 'A', title: 'Keep title', notes: 'Old note', artwork: 'keep-art' } },
      { ...incoming[1], data: { rank: 'K', title: 'Old title', notes: 'Keep note', artwork: 'keep-art-2' } },
    ];
    const plan = buildBulkRevisionPlan({ existing, incoming, match: { kind: 'unique-id' } });
    expect(plan.revisions.map(card => card.data)).toEqual([
      { rank: 'A', title: 'Keep title', notes: '', artwork: 'keep-art' },
      { rank: 'K', title: 'Changed', notes: 'Keep note', artwork: 'keep-art-2' },
    ]);
    expect(plan.revisions.map(card => card.uniqueId)).toEqual(['one', 'two']);
    const structured = parseBulkDataSource('ID: one\nnotes:\n---\nID: two\ntitle: Changed', 'structured', true);
    expect(Object.hasOwn(structured[1], structured[0].indexOf('title'))).toBe(false);
    expect(structured[1][structured[0].indexOf('notes')]).toBe('');
    expect(parseBulkDataSource('[{" title ":"Updated"}]', 'json', true)).toEqual([['title'], ['Updated']]);
    expect(() => parseBulkDataSource('[{"title":"One"," title ":"Two"}]', 'json', true)).toThrow('duplicate field "title"');
    const frontOnly = createBulkDisplayCards({ template, backingTemplate: template, fieldDefinitions: fields, rows: [['rank'], ['A']], columnMapping: { rank: 'rank' }, partialRevision: true });
    expect(frontOnly[0].backingData).toBeUndefined();
    const backPlan = buildBulkRevisionPlan({ existing: [{ ...frontOnly[0], backingData: { motto: 'Old', art: 'Keep' } }], incoming: [{ ...frontOnly[0], backingData: { motto: 'New' } }], match: { kind: 'unique-id' } });
    expect(backPlan.changedFields).toContain('back.motto');
    expect(backPlan.preservedFields).toContain('back.art');
    expect(backPlan.revisions[0].backingData).toEqual({ motto: 'New', art: 'Keep' });
    const append = createBulkDisplayCards({ template, fieldDefinitions: fields, rows: [['rank'], ['A']], columnMapping: { rank: 'rank' } });
    expect(append[0].data).toMatchObject({ rank: 'A', title: 'Default title', notes: 'Default note' });
    const explicitRequiredBlank = createBulkPreview({ rows: [['rank'], ['']], columnMapping: { rank: 'rank' }, fieldDefinitions: fields, partialRevision: true });
    expect(explicitRequiredBlank.rowWarnings).toContain('Row 2: Missing value for rank');
  });

  it('generates at least 1000 cards from mapped CSV rows without dropping row data', () => {
    const template: TCGCardTemplate = {
      id: 'bulk-1000-template',
      name: 'Bulk 1000 Template',
      aspectRatio: '63:88',
      freeformCanvas: {
        width: 630,
        height: 880,
        elements: [],
      },
    };
    const fieldDefinitions = [
      {
        key: 'Rank',
        label: 'Rank',
        control: 'input' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: false,
      },
      {
        key: 'Suit',
        label: 'Suit',
        control: 'input' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: false,
      },
      {
        key: 'RulesText',
        label: 'Rules Text',
        control: 'textarea' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: false,
        isImage: false,
        isMultiline: true,
        supportsRichText: true,
        defaultValue: 'Default rules text',
      },
    ];
    const rows = [
      ['Rank', 'Suit', 'RulesText'],
      ...Array.from({ length: 1000 }, (_, index) => [
        String(index + 1),
        index % 2 === 0 ? 'Hearts' : 'Spades',
        `Rules line ${index + 1}`,
      ]),
    ];

    const cards = createBulkDisplayCards({
      template,
      fieldDefinitions,
      rows,
      columnMapping: {
        Rank: 'Rank',
        Suit: 'Suit',
        RulesText: 'RulesText',
      },
      createId: (rowNumber) => `bulk-card-${rowNumber}`,
    });

    expect(cards).toHaveLength(1000);
    expect(cards[0]).toMatchObject({
      uniqueId: 'bulk-card-2',
      data: {
        Rank: '1',
        Suit: 'Hearts',
        RulesText: 'Rules line 1',
      },
    });
    expect(cards[999]).toMatchObject({
      uniqueId: 'bulk-card-1001',
      data: {
        Rank: '1000',
        Suit: 'Spades',
        RulesText: 'Rules line 1000',
      },
    });
  });

  it('warns when mapped values exceed field contract max length', () => {
    expect(createBulkPreview({
      rows: [
        ['Name'],
        ['Overlong Card Name'],
      ],
      columnMapping: {
        Name: 'name',
      },
      fieldDefinitions: [
        {
          key: 'name',
          label: 'Name',
          control: 'input',
          editor: 'text-editor',
          contentModel: 'text',
          required: true,
          isImage: false,
          isMultiline: false,
          supportsRichText: false,
          maxLength: 8,
        },
      ],
    })).toMatchObject({
      rows: [
        {
          rowNumber: 2,
          warnings: ['Name is 18 characters; maximum is 8.'],
        },
      ],
    });
  });

  it('preserves recognized per-field style override columns as generated output metadata', () => {
    const template: TCGCardTemplate = {
      id: 'style-data-template',
      name: 'Style Data Template',
      aspectRatio: '63:88',
    };
    const fieldDefinitions = [
      {
        key: 'Name',
        label: 'Name',
        control: 'input' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: true,
        isImage: false,
        isMultiline: false,
        supportsRichText: true,
      },
      {
        key: 'Stat',
        label: 'Stat',
        control: 'input' as const,
        editor: 'text-editor' as const,
        contentModel: 'text' as const,
        required: false,
        isImage: false,
        isMultiline: false,
        supportsRichText: false,
      },
    ];

    const cards = createBulkDisplayCards({
      template,
      fieldDefinitions,
      rows: [
        ['Name', 'Name.textColor', 'Name.fontWeight', 'Stat.style.fontSizePx', 'Ignored.textColor'],
        ['Avery', '#00ffaa', 'font-semibold', '28', '#ff0000'],
      ],
      columnMapping: {
        Name: 'Name',
      },
      createId: (rowNumber) => `style-card-${rowNumber}`,
    });

    expect(cards).toHaveLength(1);
    expect(cards[0].data).toMatchObject({
      Name: 'Avery',
      '__cardforgeFieldStyle.Name.textColor': '#00ffaa',
      '__cardforgeFieldStyle.Name.fontWeight': 'font-semibold',
      '__cardforgeFieldStyle.Stat.fontSizePx': '28',
    });
    expect(cards[0].data['__cardforgeFieldStyle.Ignored.textColor']).toBeUndefined();
    const ignoredOverride = createBulkDisplayCards({
      template, fieldDefinitions,
      rows: [['Name', 'Name.textColor'], ['Avery', '#00ffaa']],
      columnMapping: { Name: 'Name', 'Name.textColor': '' },
    });
    expect(ignoredOverride[0].data['__cardforgeFieldStyle.Name.textColor']).toBeUndefined();
  });

  it('generates independent front and back values from one list row', () => {
    const frontTemplate: TCGCardTemplate = {
      id: 'front-template',
      name: 'Front',
      aspectRatio: '63:88',
    };
    const backingTemplate: TCGCardTemplate = {
      id: 'back-template',
      name: 'Back',
      aspectRatio: '63:88',
      templateUsage: 'back-preset',
    };
    const frontFields = [{
      key: 'Title',
      label: 'Title',
      control: 'input' as const,
      editor: 'text-editor' as const,
      contentModel: 'text' as const,
      required: true,
      isImage: false,
      isMultiline: false,
      supportsRichText: true,
    }];
    const backFields = [
      { ...frontFields[0], key: 'Title', label: 'Back title' },
      {
        key: 'Artwork',
        label: 'Back artwork',
        control: 'input' as const,
        editor: 'image-input' as const,
        contentModel: 'image' as const,
        required: false,
        isImage: true,
        isMultiline: false,
        supportsRichText: false,
      },
    ];
    const combinedFields = createBulkFaceFieldDefinitions(frontFields, backFields);

    const cards = createBulkDisplayCards({
      template: frontTemplate,
      backingTemplate,
      fieldDefinitions: frontFields,
      backingFieldDefinitions: backFields,
      rows: [
        ['Title', 'back.Title', 'back.Artwork', 'back.Artwork.image.fit'],
        ['Front value', 'Back value', 'data:image/png;base64,abc', 'contain'],
      ],
      columnMapping: {
        Title: 'Title',
        'back.Title': 'back.Title',
        'back.Artwork': 'back.Artwork',
      },
      createId: () => 'two-face-card',
    });

    expect(combinedFields.map((field) => field.key)).toEqual(['Title', 'back.Title', 'back.Artwork']);
    expect(combinedFields.map((field) => field.label)).toEqual(['Title', 'Back · Back title', 'Back · Back artwork']);
    expect(cards).toHaveLength(1);
    expect(cards[0].data).toMatchObject({ Title: 'Front value' });
    expect(cards[0].backingData).toMatchObject({
      Title: 'Back value',
      Artwork: 'data:image/png;base64,abc',
      '__cardforgeImageField.Artwork.fit': 'contain',
    });
  });

  it('accepts style override fields from JSON object arrays and structured text imports', () => {
    expect(parseBulkDataSource('[{"Name":"Avery","Name.textColor":"#00ffaa","Name.style.fontWeight":"font-semibold"}]', 'json')).toEqual([
      ['Name', 'Name.textColor', 'Name.style.fontWeight'],
      ['Avery', '#00ffaa', 'font-semibold'],
    ]);

    expect(parseBulkDataSource('Name: Avery\nName.textColor: #00ffaa\nName.style.fontWeight: font-semibold', 'structured')).toEqual([
      ['Name', 'Name.textColor', 'Name.style.fontWeight'],
      ['Avery', '#00ffaa', 'font-semibold'],
    ]);
  });

  it('documents optional style override columns in the downloadable bulk contract', () => {
    const contract = createBulkImportContract({
      template: {
        id: 'contract-template',
        name: 'Contract Template',
        aspectRatio: '63:88',
      },
      fieldDefinitions: [
        {
          key: 'Name',
          label: 'Name',
          control: 'input' as const,
          editor: 'text-editor' as const,
          contentModel: 'text' as const,
          required: true,
          isImage: false,
          isMultiline: false,
          supportsRichText: true,
          description: 'Primary card name.',
          example: 'Ashen Crown',
          maxLength: 40,
          allowedFormatting: ['bold', 'italic', 'color'],
        },
        {
          key: 'Portrait',
          label: 'Portrait',
          control: 'input' as const,
          editor: 'text-editor' as const,
          contentModel: 'image' as const,
          required: false,
          isImage: true,
          isMultiline: false,
          supportsRichText: false,
        },
      ],
      generatedAt: '2026-05-21T00:00:00.000Z',
    });

    expect(contract).toMatchObject({
      contractVersion: 1,
      templateId: 'contract-template',
      templateName: 'Contract Template',
      generatedAt: '2026-05-21T00:00:00.000Z',
      styleOverrideSyntax: {
        summary: expect.stringContaining('Optional row-level styling'),
        supportedProperties: ['textColor', 'fontFamily', 'fontSizePx', 'fontWeight', 'fontStyle', 'textDecoration', 'lineHeight', 'letterSpacing'],
        examples: ['Name.textColor', 'Name.style.fontWeight'],
      },
      imageOverrideSyntax: {
        supportedProperties: ['fit', 'positionX', 'positionY', 'flipX', 'flipY', 'scale', 'offsetX', 'offsetY', 'rotation', 'frameX', 'frameY', 'frameWidth', 'frameHeight'],
        examples: ['Portrait.image.fit', 'Portrait.image.scale'],
      },
      fields: [
        {
          key: 'Name',
          description: 'Primary card name.',
          example: 'Ashen Crown',
          maxLength: 40,
          allowedFormatting: ['bold', 'italic', 'color'],
          styleOverrideColumns: ['Name.textColor', 'Name.fontFamily', 'Name.fontSizePx', 'Name.fontWeight', 'Name.fontStyle', 'Name.textDecoration', 'Name.lineHeight', 'Name.letterSpacing'],
        },
        {
          key: 'Portrait',
          styleOverrideColumns: [],
          imageOverrideColumns: ['Portrait.image.fit', 'Portrait.image.positionX', 'Portrait.image.positionY', 'Portrait.image.flipX', 'Portrait.image.flipY', 'Portrait.image.scale', 'Portrait.image.offsetX', 'Portrait.image.offsetY', 'Portrait.image.rotation', 'Portrait.image.frameX', 'Portrait.image.frameY', 'Portrait.image.frameWidth', 'Portrait.image.frameHeight'],
        },
      ],
    });
  });

  it('imports image override columns into generated card data', () => {
    const template = {
      id: 'image-template',
      name: 'Image Template',
      aspectRatio: '63:88',
    };
    const cards = createBulkDisplayCards({
      template,
      fieldDefinitions: [
        {
          key: 'Portrait',
          label: 'Portrait',
          control: 'input',
          editor: 'image-input',
          contentModel: 'image',
          required: false,
          isImage: true,
          isMultiline: false,
          supportsRichText: false,
        },
      ],
      rows: [
        ['Portrait', 'Portrait.image.fit', 'Portrait.image.scale'],
        ['https://example.test/portrait.png', 'contain', '1.25'],
      ],
      columnMapping: { Portrait: 'Portrait' },
      createId: () => 'bulk-image-1',
    });

    expect(cards[0].data).toMatchObject({
      Portrait: 'https://example.test/portrait.png',
      '__cardforgeImageField.Portrait.fit': 'contain',
      '__cardforgeImageField.Portrait.scale': '1.25',
    });
  });
});
