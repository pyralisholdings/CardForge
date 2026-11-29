'use client';

import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { getCardExportDimensionsPx, getCardProductionGeometryMm, hasCardBacking } from '@/domain/rendering';
import type { DisplayCard, PaperSize, PdfDuplexLayout } from '@/domain/rendering';
import { PaperSizeSelector } from '@/features/card-generator/components/PaperSizeSelector';
import { NativePrintButton } from '@/features/card-generator/components/NativePrintButton';
import { CardPreview, CardWatermarkOverlay } from '@/features/card-rendering/client';
import { DEFAULT_OUTPUT_FORM_CHOICES, useOutputActivity, type OutputFormChoices } from './OutputActivity';
import type { ZipExportKind } from '@/features/card-generator/hooks/useCardZipExportActions';
import { createPrintProductionPreflight } from '@/features/card-generator/lib/printProductionPreflight';
import {
  RASTER_EXPORT_QUALITY_OPTIONS,
  getRasterExportDimensionsPx,
  getRasterExportQualityOption,
  type ExportMode,
} from '@/features/card-generator/lib/printValidation';
import {
  createCardGridSheets,
  createTabletopSimulatorSheets,
  getTabletopSimulatorCardCellSize,
  getTabletopSimulatorExportPreset,
  getTabletopSimulatorExportProfile,
  type TabletopSimulatorExportQuality,
} from '@/features/card-generator/lib/zipExport';

interface ExportControlsPanelProps {
  setId: string;
  setName?: string;
  beforeExport?: () => Promise<void>;
  canExportClean: boolean;
  isEntitlementPending: boolean;
  exportDpi: number;
  exportEntitlementLabel: string;
  exportEntitlementMessage: string;
  exportGateMessage?: string | null;
  exportMode: ExportMode;
  generatedDisplayCards: DisplayCard[];
  isCheckoutStarting: boolean;
  isZipExporting: boolean;
  pdfCardSpacingMm: number;
  pdfDuplexLayout: PdfDuplexLayout;
  pdfIncludeCutLines: boolean;
  pdfMarginMm: number;
  richTextHighlightColor: string;
  selectedPaperSize: PaperSize;
  zipExportKind: ZipExportKind | null;
  zipProgress: { done: number; total: number } | null;
  onExportAllAsZip: (format?: 'png' | 'jpeg') => void;
  onExportPrintPngSet: () => void;
  onExportPressCandidate: () => void;
  onExportTabletopSimulatorSpritesheets: (
    quality: TabletopSimulatorExportQuality,
    grid?: { columns: number; rows: number },
  ) => void;
  onSelectPaperSize: (size: PaperSize) => void;
  onSetExportDpi: (dpi: number) => void;
  onSetExportMode: (mode: ExportMode) => void;
  onSetPdfOptions: (options: {
    margin?: number;
    spacing?: number;
    cutLines?: boolean;
    duplexLayout?: PdfDuplexLayout;
  }) => void;
  onStartCheckout: () => void;
}

function GridPreview({
  cards,
  columns,
  rows,
  forTabletop,
  canExportClean,
  highlightColor,
}: {
  cards: DisplayCard[];
  columns: number;
  rows: number;
  forTabletop: boolean;
  canExportClean: boolean;
  highlightColor: string;
}) {
  const [open, setOpen] = useState(false);
  const [face, setFace] = useState<'front' | 'back'>('front');
  const geometry = cards[0] ? getCardProductionGeometryMm(cards[0]) : null;
  const previewCells = Math.min(columns * rows, 16);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-medium">Preview {forTabletop ? 'TTS ' : ''}grid</summary>
      <p className="text-xs text-muted-foreground">
        Showing up to the first 16 slots on the first sheet.
        {forTabletop ? ' The final TTS slot is reserved.' : ' Empty slots are transparent.'}
      </p>
      {open ? (
        <>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={face === 'front' ? 'default' : 'outline'}
              onClick={() => setFace('front')}
            >
              Preview fronts
            </Button>
            {cards.some(hasCardBacking) ? (
              <Button
                type="button"
                size="sm"
                variant={face === 'back' ? 'default' : 'outline'}
                onClick={() => setFace('back')}
              >
                Preview backs
              </Button>
            ) : null}
          </div>
          <div className="max-w-full overflow-auto">
            <div
              className="grid w-max gap-0"
              style={{
                gridTemplateColumns: `repeat(${Math.min(columns, 16)}, 72px)`,
              }}
            >
              {Array.from({ length: previewCells }, (_, index) => {
                const card = cards[index];
                const blank = !card || (face === 'back' && !hasCardBacking(card) && !forTabletop);
                const visibleFace = card && face === 'back' && hasCardBacking(card) ? 'back' : 'front';
                return (
                  <div
                    key={index}
                    aria-label={blank ? 'Empty grid slot' : undefined}
                    className={`relative w-[72px] overflow-hidden ${forTabletop ? 'bg-white' : 'bg-muted/30'}`}
                    style={{
                      aspectRatio: geometry ? `${geometry.trimWidthMm} / ${geometry.trimHeightMm}` : undefined,
                    }}
                  >
                    {card && !blank ? (
                      <>
                        <CardPreview
                          card={card}
                          face={visibleFace}
                          isPrintMode
                          targetWidthPx={72}
                          highlightColor={highlightColor}
                        />
                        {!canExportClean ? <CardWatermarkOverlay /> : null}
                      </>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
          {face === 'back' && forTabletop ? (
            <p className="text-xs text-muted-foreground">
              For cards without a back, the front is used in the TTS back sheet.
            </p>
          ) : null}
        </>
      ) : null}
    </details>
  );
}

export function ExportControlsPanel({
  setId,
  beforeExport,
  canExportClean,
  isEntitlementPending,
  exportDpi,
  exportEntitlementLabel,
  exportEntitlementMessage,
  exportGateMessage,
  exportMode,
  generatedDisplayCards,
  isCheckoutStarting,
  isZipExporting,
  pdfCardSpacingMm,
  pdfDuplexLayout,
  pdfIncludeCutLines,
  pdfMarginMm,
  richTextHighlightColor,
  selectedPaperSize,
  zipExportKind,
  zipProgress,
  onExportAllAsZip,
  onExportPrintPngSet,
  onExportTabletopSimulatorSpritesheets,
  onSelectPaperSize,
  onSetExportDpi,
  onSetPdfOptions,
  onStartCheckout,
}: ExportControlsPanelProps) {
  const outputActivity = useOutputActivity();
  const [localChoices, setLocalChoices] = useState<OutputFormChoices>(DEFAULT_OUTPUT_FORM_CHOICES);
  const choices = outputActivity ? outputActivity.formChoices.get(setId) ?? DEFAULT_OUTPUT_FORM_CHOICES : localChoices;
  const { fileType, pngLayout, tabletopQuality, pdfLayout, spriteColumns, spriteRows } = choices;
  const updateChoices = (update: Partial<OutputFormChoices>) => {
    if (outputActivity) outputActivity.updateFormChoices(setId, update);
    else setLocalChoices(previous => ({ ...previous, ...update }));
  };
  const setFileType = (value: OutputFormChoices['fileType']) => updateChoices({ fileType: value });
  const setPngLayout = (value: OutputFormChoices['pngLayout']) => updateChoices({ pngLayout: value });
  const setTabletopQuality = (value: TabletopSimulatorExportQuality) => updateChoices({ tabletopQuality: value });
  const setPdfLayout = (value: OutputFormChoices['pdfLayout']) => updateChoices({ pdfLayout: value });
  const setSpriteColumns = (value: number) => updateChoices({ spriteColumns: value });
  const setSpriteRows = (value: number) => updateChoices({ spriteRows: value });
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
  const [imagePreviewFace, setImagePreviewFace] = useState<'front' | 'back'>('front');
  const firstCard = generatedDisplayCards[0];
  const exportFaceCount = generatedDisplayCards.reduce((count, card) => count + (hasCardBacking(card) ? 2 : 1), 0);
  const rasterQuality = getRasterExportQualityOption(exportDpi);
  const productionGeometry = firstCard ? getCardProductionGeometryMm(firstCard) : null;
  const printPreflight = useMemo(
    () => createPrintProductionPreflight(generatedDisplayCards, exportDpi),
    [exportDpi, generatedDisplayCards],
  );
  const rasterDimensions = firstCard ? getRasterExportDimensionsPx(firstCard, exportMode, exportDpi) : null;
  const spritePlan = useMemo(() => {
    try {
      return {
        sheets: createCardGridSheets(
          generatedDisplayCards,
          {
            columns: spriteColumns,
            rows: spriteRows,
            cardsPerSheet: spriteColumns * spriteRows,
          },
          true,
        ),
        error: null,
      };
    } catch (error) {
      return {
        sheets: [],
        error: error instanceof Error ? error.message : 'The grid could not be prepared.',
      };
    }
  }, [generatedDisplayCards, spriteColumns, spriteRows]);
  const tabletopSummary = useMemo(() => {
    const preset = getTabletopSimulatorExportPreset(tabletopQuality);
    let sheets: ReturnType<typeof createTabletopSimulatorSheets> = [];
    let geometryError: string | null = null;
    try {
      sheets = createTabletopSimulatorSheets(generatedDisplayCards, tabletopQuality);
    } catch (error) {
      geometryError = error instanceof Error ? error.message : 'Card face geometry is incompatible.';
    }
    const textureCount = sheets.reduce((count, sheet) => count + 1 + (sheet.hasBacks ? 1 : 0), 0);
    if (!firstCard) {
      return { preset, sheets, textureCount, cellSize: null, geometryError };
    }
    const profile = getTabletopSimulatorExportProfile(tabletopQuality);
    const sourceSize = getCardExportDimensionsPx(firstCard, profile.dpi);
    const cellSize = getTabletopSimulatorCardCellSize(
      sourceSize.widthPx * profile.canvasPixelRatio,
      sourceSize.heightPx * profile.canvasPixelRatio,
      preset.grid,
    );
    return { preset, sheets, textureCount, cellSize, geometryError };
  }, [firstCard, generatedDisplayCards, tabletopQuality]);

  const progressPercent =
    zipProgress && zipProgress.total > 0 ? Math.round((zipProgress.done / zipProgress.total) * 100) : 0;
  const printPngReview = outputActivity?.activity?.printPngArtworkReview;
  const runningOutput = outputActivity?.activity?.phase === 'running' ? outputActivity.activity : null;
  const exportsDisabled =
    isEntitlementPending ||
    generatedDisplayCards.length === 0 ||
    isZipExporting ||
    outputActivity?.activity?.phase === 'running' ||
    outputActivity?.activity?.phase === 'checking' ||
    outputActivity?.activity?.phase === 'removing';

  const exportProgress =
    isZipExporting && zipProgress ? (
      <div className="rounded-md border bg-background p-3" role="status" aria-live="polite">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold">
              {zipExportKind === 'tabletop-simulator' || zipExportKind === 'spritesheet'
                ? zipExportKind === 'spritesheet'
                  ? 'PNG spritesheet export running'
                  : 'Tabletop Simulator export running'
                : zipExportKind === 'print-png-set'
                  ? 'Print production PNG export running'
                  : zipExportKind === 'press-candidate'
                    ? 'Press candidate export running'
                    : `${zipExportKind === 'jpeg-set' ? 'JPEG' : 'PNG'} set export running`}
            </p>
            <p className="text-xs text-muted-foreground">
              {zipExportKind === 'tabletop-simulator' || zipExportKind === 'spritesheet'
                ? `Rendering ${zipProgress.done} of ${zipProgress.total} spritesheet faces.`
                : zipExportKind === 'print-png-set' || zipExportKind === 'press-candidate'
                  ? `Rendering ${zipProgress.done} of ${zipProgress.total} bleed-bearing production faces.`
                  : `Rendering ${zipProgress.done} of ${zipProgress.total} individual card faces.`}
            </p>
          </div>
          <p className="text-sm font-semibold tabular-nums">{progressPercent}%</p>
        </div>
        <Progress value={progressPercent} className="h-2" />
        <p className="mt-2 text-[11px] text-muted-foreground">
          Keep CardForge open until the browser download begins. CardForge creates the archive locally and does not
          upload a second copy.
        </p>
        {outputActivity?.activity?.canCancel ? (
          <Button type="button" variant="outline" size="sm" onClick={outputActivity.cancel}>
            Cancel export
          </Button>
        ) : null}
      </div>
    ) : null;

  const layoutError =
    fileType === 'png' && pngLayout === 'spritesheet'
      ? spritePlan.error
      : fileType === 'png' && pngLayout === 'tabletop'
        ? tabletopSummary.geometryError
        : null;
  const isPrintPng = fileType === 'png' && pngLayout === 'print';
  const isRaster = fileType !== 'pdf' && !(fileType === 'png' && pngLayout === 'tabletop');

  return (
    <Card>
      <CardHeader>
        <CardTitle id="generator-export-heading" className="text-xl">
          {firstCard ? 'Export the finished set' : 'Prepare this Set for export'}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {!firstCard ? (
          <div className="rounded-md border border-dashed p-3 text-sm">
            <p className="font-semibold">Add cards before exporting</p>
            <p>Return to Desk, then create a design or generate cards.</p>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <Label htmlFor="output-file-type">File type</Label>
              <Select
                value={fileType}
                disabled={isZipExporting}
                onValueChange={(value) => setFileType(value as 'pdf' | 'png' | 'jpeg')}
              >
                <SelectTrigger id="output-file-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pdf">PDF</SelectItem>
                  <SelectItem value="png">PNG</SelectItem>
                  <SelectItem value="jpeg">JPEG</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {fileType === 'pdf' ? (
              <>
                <div className="space-y-1">
                  <Label htmlFor="browserPdfLayout">Layout</Label>
                  <Select value={pdfLayout} onValueChange={(value) => setPdfLayout(value as 'sheets' | 'cards')}>
                    <SelectTrigger id="browserPdfLayout">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sheets">Cards on paper sheets</SelectItem>
                      <SelectItem value="cards">One face per card-sized page</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {pdfLayout === 'sheets' ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium">Paper and duplex settings</summary>
                    <div className="mt-2 space-y-3">
                      <PaperSizeSelector selectedSize={selectedPaperSize} onSelectSize={onSelectPaperSize} />
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label htmlFor="pdfMargin">Margins (mm)</Label>
                          <Input
                            id="pdfMargin"
                            type="number"
                            min="0"
                            value={pdfMarginMm}
                            onChange={(event) =>
                              onSetPdfOptions({
                                margin: parseInt(event.target.value, 10) || 0,
                              })
                            }
                          />
                        </div>
                        <div>
                          <Label htmlFor="pdfCardSpacing">Card spacing (mm)</Label>
                          <Input
                            id="pdfCardSpacing"
                            type="number"
                            min="0"
                            value={pdfCardSpacingMm}
                            onChange={(event) =>
                              onSetPdfOptions({
                                spacing: parseInt(event.target.value, 10) || 0,
                              })
                            }
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Switch
                          id="pdfIncludeCutLines"
                          checked={pdfIncludeCutLines}
                          onCheckedChange={(checked) => onSetPdfOptions({ cutLines: checked })}
                          aria-label="Toggle cut lines in PDF"
                        />
                        <Label htmlFor="pdfIncludeCutLines">Include cut lines</Label>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="pdfDuplexLayout">Front/back layout</Label>
                        <Select
                          value={pdfDuplexLayout}
                          onValueChange={(value) =>
                            onSetPdfOptions({
                              duplexLayout: value as PdfDuplexLayout,
                            })
                          }
                        >
                          <SelectTrigger id="pdfDuplexLayout">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="separate-pages">Duplex sheets · flip long edge</SelectItem>
                            <SelectItem value="separate-pages-short-edge">Duplex sheets · flip short edge</SelectItem>
                            <SelectItem value="same-page">Front + back on same sheet</SelectItem>
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          Match the flip edge in your printer settings and print a two-sided alignment proof at actual
                          size.
                        </p>
                      </div>
                    </div>
                  </details>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Each face is a separate trim-sized page; no bleed or crop marks are added.
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Your browser controls printing or saving a PDF. Check paper size, margins and scale in its dialog.
                </p>
                <NativePrintButton
                  cards={generatedDisplayCards}
                  paper={selectedPaperSize}
                  margin={pdfMarginMm}
                  spacing={pdfCardSpacingMm}
                  cutLines={pdfIncludeCutLines}
                  duplex={pdfDuplexLayout}
                  highlightColor={richTextHighlightColor}
                  canExportClean={canExportClean}
                  disabled={exportsDisabled}
                  beforeExport={beforeExport}
                  layout={pdfLayout}
                />
              </>
            ) : (
              <>
                {fileType === 'png' ? (
                  <div className="space-y-1">
                    <Label htmlFor="png-layout">Layout</Label>
                    <Select value={pngLayout} onValueChange={(value) => setPngLayout(value as typeof pngLayout)}>
                      <SelectTrigger id="png-layout">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="individual">Individual images</SelectItem>
                        <SelectItem value="print">Print images with bleed</SelectItem>
                        <SelectItem value="spritesheet">Spritesheets</SelectItem>
                        <SelectItem value="tabletop">Tabletop Simulator</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    One JPEG per face, including backs, in one ZIP. JPEG does not preserve transparency.
                  </p>
                )}
                {isRaster ? (
                  <div className="space-y-1">
                    <Label htmlFor="exportDpi">Image detail</Label>
                    <Select value={String(exportDpi)} onValueChange={(value) => onSetExportDpi(parseInt(value, 10))}>
                      <SelectTrigger id="exportDpi">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {RASTER_EXPORT_QUALITY_OPTIONS.map((option) => (
                          <SelectItem key={option.value} value={String(option.value)}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">{rasterQuality.description}</p>
                    {rasterDimensions ? (
                      <p className="text-xs text-muted-foreground">
                        {rasterDimensions.widthPx} × {rasterDimensions.heightPx} pixels across the trimmed face of the first template;
                        approximately {rasterDimensions.effectivePixelsPerInch} PPI at its intended size. A larger
                        export cannot restore detail missing from original artwork.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                {fileType === 'jpeg' || pngLayout === 'individual' || isPrintPng ? (
                  <details onToggle={(event) => setImagePreviewOpen(event.currentTarget.open)}>
                    <summary className="cursor-pointer text-sm font-medium">Preview first card image</summary>
                    {imagePreviewOpen ? (
                      <>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            variant={imagePreviewFace === 'front' ? 'default' : 'outline'}
                            onClick={() => setImagePreviewFace('front')}
                          >
                            Front
                          </Button>
                          {hasCardBacking(firstCard) ? (
                            <Button
                              type="button"
                              variant={imagePreviewFace === 'back' ? 'default' : 'outline'}
                              onClick={() => setImagePreviewFace('back')}
                            >
                              Back
                            </Button>
                          ) : null}
                        </div>
                        <div className="relative w-[180px] overflow-hidden">
                          <CardPreview
                            card={firstCard}
                            face={imagePreviewFace === 'back' && hasCardBacking(firstCard) ? 'back' : 'front'}
                            isPrintMode
                            targetWidthPx={180}
                            highlightColor={richTextHighlightColor}
                          />
                          {!canExportClean ? <CardWatermarkOverlay /> : null}
                        </div>
                      </>
                    ) : null}
                  </details>
                ) : null}
                {fileType === 'png' && pngLayout === 'tabletop' ? (
                  <div className="space-y-1">
                    <Label htmlFor="tabletopQuality">TTS sheet detail</Label>
                    <Select
                      value={tabletopQuality}
                      onValueChange={(value) => setTabletopQuality(value as TabletopSimulatorExportQuality)}
                    >
                      <SelectTrigger id="tabletopQuality">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="standard">Standard · 10 × 7, fewer sheets</SelectItem>
                        <SelectItem value="high-detail">High detail · 5 × 4, sharper cards</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {tabletopSummary.preset.description} The final slot is reserved; backs use the same order.
                    </p>
                  </div>
                ) : null}
                {fileType === 'png' &&
                pngLayout === 'tabletop' &&
                tabletopSummary.cellSize &&
                !tabletopSummary.geometryError ? (
                  <p className="text-xs text-muted-foreground">
                    {tabletopSummary.sheets.length} deck sheets; approximately {tabletopSummary.cellSize.cardWidthPx} ×{' '}
                    {tabletopSummary.cellSize.cardHeightPx} pixels per card for the first template.
                  </p>
                ) : null}
                {fileType === 'png' && pngLayout === 'spritesheet' ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label htmlFor="spriteColumns">Columns</Label>
                        <Input
                          id="spriteColumns"
                          type="number"
                          min="1"
                          value={spriteColumns}
                          onChange={(event) => {
                            const n = Number(event.target.value);
                            setSpriteColumns(Number.isSafeInteger(n) && n > 0 ? n : 1);
                          }}
                        />
                      </div>
                      <div>
                        <Label htmlFor="spriteRows">Rows</Label>
                        <Input
                          id="spriteRows"
                          type="number"
                          min="1"
                          value={spriteRows}
                          onChange={(event) => {
                            const n = Number(event.target.value);
                            setSpriteRows(Number.isSafeInteger(n) && n > 0 ? n : 1);
                          }}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Fronts and backs are separate; missing backs remain transparent.
                    </p>
                  </div>
                ) : null}
                {fileType === 'png' && pngLayout === 'spritesheet' && rasterDimensions && !spritePlan.error ? (
                  <p className="text-xs text-muted-foreground">
                    {spritePlan.sheets.length} front sheets; approximately {rasterDimensions.widthPx * spriteColumns} ×{' '}
                    {rasterDimensions.heightPx * spriteRows} pixels per sheet for the first template. Larger sheets use
                    more memory.
                  </p>
                ) : null}
                {fileType === 'png' && (pngLayout === 'spritesheet' || pngLayout === 'tabletop') ? (
                  <GridPreview
                    cards={
                      (pngLayout === 'tabletop' ? tabletopSummary.sheets[0]?.cards : spritePlan.sheets[0]?.cards)?.map(
                        (item) => item.card,
                      ) ?? []
                    }
                    columns={pngLayout === 'tabletop' ? tabletopSummary.preset.grid.columns : spriteColumns}
                    rows={pngLayout === 'tabletop' ? tabletopSummary.preset.grid.rows : spriteRows}
                    forTabletop={pngLayout === 'tabletop'}
                    canExportClean={canExportClean}
                    highlightColor={richTextHighlightColor}
                  />
                ) : null}
                {layoutError ? (
                  <p role="alert" className="text-xs text-[var(--cf-danger)]">
                    {layoutError}
                  </p>
                ) : null}
                {isPrintPng && productionGeometry ? (
                  <div className="space-y-1 text-xs">
                    <p>
                      Trim {productionGeometry.trimWidthMm} × {productionGeometry.trimHeightMm} mm · bleed{' '}
                      {productionGeometry.bleedMm} mm per edge.
                    </p>
                    <p>
                      Source artwork detail is measured while preparing Print PNGs. Inspect bleed and confirm your
                      printer’s requirements.
                    </p>
                    {printPreflight.issues
                      .filter((issue) => issue.severity === 'blocker')
                      .map((issue) => (
                        <p key={issue.code} role="alert">
                          {issue.message}
                        </p>
                      ))}
                  </div>
                ) : null}
                {isPrintPng && printPngReview ? (
                  <div className="space-y-1 rounded-md border p-3 text-xs" role="status">
                    <p className="font-semibold">
                      Artwork review for the last Print PNG export
                      {printPngReview.setName ? ` · ${printPngReview.setName}` : ''}
                    </p>
                    <p>This describes that export and may not reflect the current Set or selection.</p>
                    {printPngReview.warningCount ? (
                      <>
                        <p>
                          {printPngReview.warningCount} low-detail artwork warning
                          {printPngReview.warningCount === 1 ? '' : 's'} in measured images. Card numbers refer to
                          export order.
                        </p>
                        {printPngReview.examples.map((example, index) => (
                          <p key={index}>
                            {example.label ? `${example.label}: ` : 'Artwork: '}
                            approximately {example.ppi} PPI at its placed size.
                          </p>
                        ))}
                        <p>
                          Consider a higher-resolution original or placing the artwork smaller. See the preflight report
                          in the ZIP.
                        </p>
                      </>
                    ) : (
                      <p>
                        No low-detail warnings were reported for measured raster images in that export. This is not a
                        complete artwork-quality check.
                      </p>
                    )}
                  </div>
                ) : null}
                <Button
                  className="w-full gap-2"
                  disabled={
                    exportsDisabled ||
                    Boolean(layoutError) ||
                    (isPrintPng && !printPreflight.productionPrepared) ||
                    ((fileType === 'jpeg' || pngLayout === 'individual') &&
                      outputActivity?.activity?.phase === 'restoring')
                  }
                  onClick={() => {
                    if (fileType === 'jpeg') onExportAllAsZip('jpeg');
                    else if (pngLayout === 'individual') onExportAllAsZip('png');
                    else if (pngLayout === 'print') onExportPrintPngSet();
                    else if (pngLayout === 'spritesheet')
                      onExportTabletopSimulatorSpritesheets('standard', {
                        columns: spriteColumns,
                        rows: spriteRows,
                      });
                    else onExportTabletopSimulatorSpritesheets(tabletopQuality);
                  }}
                >
                  <Download className="h-4 w-4" />
                  {isZipExporting
                    ? 'Preparing download…'
                    : fileType === 'jpeg'
                      ? `Download JPEG ZIP (${exportFaceCount} faces)`
                      : pngLayout === 'individual'
                        ? `Download PNG set (${exportFaceCount} files)`
                        : pngLayout === 'print'
                          ? `Download print PNG ZIP (${exportFaceCount} faces)`
                          : pngLayout === 'spritesheet'
                            ? 'Download PNG spritesheets'
                            : 'Download Tabletop Simulator ZIP'}
                </Button>
              </>
            )}
            {isZipExporting ? (
              exportProgress
            ) : runningOutput ? (
              <div className="space-y-2 rounded-md border bg-background p-3 text-xs" role="status" aria-live="polite">
                <p className="font-semibold">{runningOutput.name} export running</p>
                <p>
                  {runningOutput.detail ??
                    (runningOutput.total
                      ? `Rendering ${runningOutput.done ?? 0} of ${runningOutput.total}`
                      : 'Preparing output')}
                  . Keep this page open.
                </p>
                {runningOutput.total ? (
                  <Progress
                    value={Math.round(((runningOutput.done ?? 0) / runningOutput.total) * 100)}
                    className="h-2"
                  />
                ) : null}
                {runningOutput.canCancel ? (
                  <Button type="button" variant="outline" size="sm" onClick={outputActivity?.cancel}>
                    Cancel export
                  </Button>
                ) : null}
              </div>
            ) : null}
            {!isEntitlementPending ? (
              <p className="text-xs text-muted-foreground">
                {canExportClean
                  ? 'This output has no CardForge watermark.'
                  : 'This output includes the CardForge watermark.'}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {isEntitlementPending ? 'Checking download access…' : exportEntitlementLabel} · {exportEntitlementMessage}
            </p>
            {!isEntitlementPending && !canExportClean && exportGateMessage ? (
              <details>
                <summary className="cursor-pointer text-xs">Watermark-free downloads</summary>
                <p className="text-xs">{exportGateMessage}</p>
                <Button type="button" size="sm" onClick={onStartCheckout} disabled={isCheckoutStarting}>
                  {isCheckoutStarting ? 'Checking access...' : 'Get watermark-free downloads'}
                </Button>
              </details>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
