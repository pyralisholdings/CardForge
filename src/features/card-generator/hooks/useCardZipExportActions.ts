"use client";

import { useCallback, useState } from 'react';
import { requestOutputDownload, useOutputActivity, type PrintPngArtworkReview } from '../components/OutputActivity';
import { createOutputStage, readReadyOutput, type OutputStage } from '../lib/outputReadyStorage';
import { publishReadyOutput } from '../lib/outputReadyHandoff';
import { getProjectPersistenceScope } from '@/features/project/client/persistence-workspace';
import { validateCleanOutputAccess } from '../lib/outputCleanAccess';

import {
  getExportProfile,
  getPressCandidateDpi,
  getRasterExportQualityOption,
  type ExportMode,
} from '@/features/card-generator/lib/printValidation';

import type { useToast } from '@/components/ui/use-toast';
import {
  assertTabletopSimulatorRenderedFaceAspect,
  createCardZipExportItems,
  createCardGridSheets,
  createPrintProductionManifest,
  createTabletopSimulatorManifest,
  createTabletopSimulatorSheets,
  createZipExportCopy,
  getTabletopSimulatorCardCellSize,
  getTabletopSimulatorExportPreset,
  getTabletopSimulatorExportProfile,
  getTabletopSimulatorSheetFileName,
  getPrintProductionFileName,
  getZipExportFileName,
  type TabletopSimulatorExportQuality,
} from '@/features/card-generator/lib/zipExport';
import { getCardFaceTemplate, getTemplateProductionGeometryMm, hasCardBacking } from '@/domain/rendering';
import type { DisplayCard } from '@/domain/rendering';
import { trackExportCompleted, trackExportFailed, trackExportStarted } from '@/features/analytics/client/tracking';
import { useBrandPresentation } from '@/features/brand-presentation/client';
import { resolveCardExportWatermark } from '@/features/card-generator/lib/cardPreviewExport';
import { createPrintProductionPreflight, type PrintProductionPreflightReport } from '@/features/card-generator/lib/printProductionPreflight';
import { PRESS_COLOR_REFERENCE } from '../lib/pressColorProfile';
import { MAX_PDF_PAGES_PER_FILE, MAX_TOTAL_PDF_EXPORT_CARDS } from '../lib/pdfExportLimits';
import { packPdfPageGroups } from '../lib/pdfProductionLayout';
import type { PressRasterFace } from '../lib/pressPdfCandidate';

type ToastFn = ReturnType<typeof useToast>['toast'];
export type ZipExportKind = 'png-set' | 'jpeg-set' | 'print-png-set' | 'press-candidate' | 'tabletop-simulator' | 'spritesheet';

function printPngArtworkReview(report: PrintProductionPreflightReport, cards: DisplayCard[], setName?: string): PrintPngArtworkReview {
  const warnings = report.issues.filter(issue => issue.code === 'resolution.source_below_300_ppi');
  const examples = warnings.slice(0, 3).flatMap(issue => {
    const image = report.sourceImageDetail.images.find(detail => detail.scope === issue.scope);
    if (!image) return [];
    const matches = cards.flatMap((card, index) => (['front', 'back'] as const).flatMap(face => {
      const prefix = `card:${card.uniqueId}:${face}:`;
      return issue.scope.startsWith(prefix) && /^(image|background):\d+$/.test(issue.scope.slice(prefix.length))
        ? [`Card ${index + 1} ${face}`] : [];
    }));
    return [{ label: matches.length === 1 ? matches[0] : undefined, ppi: Math.floor(image.effectivePpi) }];
  });
  return { setName, warningCount: warnings.length, examples };
}

interface UseCardZipExportActionsInput {
  setName?: string;
  canExportClean: boolean;
  exportDpi: number;
  exportMode: ExportMode;
  generatedDisplayCards: DisplayCard[];
  beforeExport?: () => Promise<void>;
  richTextHighlightColor: string;
  toast: ToastFn;
}

export function useCardZipExportActions({
  setName,
  canExportClean,
  exportDpi,
  exportMode,
  generatedDisplayCards,
  beforeExport,
  richTextHighlightColor,
  toast,
}: UseCardZipExportActionsInput) {
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(null);
  const [isZipExporting, setIsZipExporting] = useState(false);
  const [zipExportKind, setZipExportKind] = useState<ZipExportKind | null>(null);
  const outputActivity = useOutputActivity();
  const brand = useBrandPresentation();
  const exportWatermark = resolveCardExportWatermark(canExportClean, brand);

  const handleExportPressCandidate = useCallback(async () => {
    if (!generatedDisplayCards.length) return;
    if (generatedDisplayCards.length > MAX_TOTAL_PDF_EXPORT_CARDS) {
      toast({ title: 'PDF export size limit reached', description: `Export at most ${MAX_TOTAL_PDF_EXPORT_CARDS} cards per download; split this Set into smaller export batches.`, variant: 'destructive' });
      return;
    }
    const pressDpi = getPressCandidateDpi(exportDpi);
    let preflight = createPrintProductionPreflight(generatedDisplayCards, pressDpi, undefined, PRESS_COLOR_REFERENCE.id);
    if (!preflight.productionPrepared) {
      toast({ title: 'Press candidate preflight blocked', description: preflight.issues.find((issue) => issue.severity === 'blocker')?.message, variant: 'destructive' });
      return;
    }
    const items = createCardZipExportItems(generatedDisplayCards);
    const activity = outputActivity?.begin(`Press candidate${setName ? ` · ${setName}` : ''}`, { retained: true });
    if (outputActivity && !activity) return;
    setZipExportKind('press-candidate'); setIsZipExporting(true); setZipProgress({ done: 0, total: items.length }); activity?.progress(0, items.length);
    trackExportStarted('pdf', generatedDisplayCards.length);
    const scope = getProjectPersistenceScope();
    const fileName = `cardforge-press-candidate${canExportClean ? '' : '-watermarked'}.zip`;
    let stage: OutputStage | null = null;
    let published = false;
    try {
      await beforeExport?.();
      if (activity && (!activity.isCurrent() || scope !== getProjectPersistenceScope())) throw new Error('The active workspace changed. Start the export again.');
      const [zipModule, { createCardFaceExportRenderer }, { createPressPdfCandidate, compositeWhiteRgb }, { loadPressColorProfiles }] = await Promise.all([
        import('@zip.js/zip.js'), import('../lib/cardPreviewExport'), import('../lib/pressPdfCandidate'), import('../lib/pressColorProfile'),
      ]);
      if (activity) stage = await createOutputStage(scope, `Press candidate${setName ? ` · ${setName}` : ''}`, fileName, Boolean(beforeExport), activity.isCurrent, canExportClean);
      const blobWriter = stage ? null : new zipModule.BlobWriter('application/zip');
      const zip = new zipModule.ZipWriter(stage ? stage.writable : blobWriter!);
      const profiles = await loadPressColorProfiles();
      const renderer = createCardFaceExportRenderer(getExportProfile('physical', pressDpi), richTextHighlightColor, exportWatermark);
      const createdAt = new Date().toISOString();
      const cardGroups = generatedDisplayCards.map((_, cardIndex) => items.filter((item) => item.cardIndex === cardIndex));
      const parts = packPdfPageGroups(cardGroups, MAX_PDF_PAGES_PER_FILE);
      const partCount = parts.length;
      let done = 0;
      try {
        for (let part = 0; part < partCount; part++) {
          const partItems = parts[part];
          async function* renderedFaces(): AsyncGenerator<PressRasterFace> {
            for (const item of partItems) {
              const canvas = await renderer.renderProductionToCanvas(item.card, item.face);
              const context = canvas.getContext('2d', { colorSpace: 'srgb', willReadFrequently: true });
              if (!context) throw new Error('The browser cannot read the rendered production pixels. Retry in a supported browser.');
              const { width: widthPx, height: heightPx } = canvas;
              let rgb: Uint8Array;
              try { rgb = compositeWhiteRgb(context.getImageData(0, 0, widthPx, heightPx).data); }
              finally { canvas.width = 0; canvas.height = 0; }
              setZipProgress({ done: ++done, total: items.length }); activity?.progress(done, items.length);
              yield { uniqueId: item.card.uniqueId, cardIndex: item.cardIndex, face: item.face,
                widthPx, heightPx, rgb,
                geometry: getTemplateProductionGeometryMm(getCardFaceTemplate(item.card, item.face)) };
            }
          }
          const result = await createPressPdfCandidate(renderedFaces(), profiles, {
            title: `CardForge press candidate${partCount > 1 ? ` · part ${part + 1}` : ''}`, createdAt,
          });
          const name = partCount > 1 ? `candidate-part-${String(part + 1).padStart(3, '0')}` : 'candidate';
          await zip.add(`${name}.pdf`, new zipModule.Uint8ArrayReader(result.pdf), { level: 0 });
          await zip.add(`${name}-report.json`, new zipModule.TextReader(JSON.stringify({ ...result.report, watermarkApplied: !canExportClean }, null, 2)), { level: 0 });
        }
        preflight = createPrintProductionPreflight(generatedDisplayCards, pressDpi, renderer.getSourceImageDetails(), PRESS_COLOR_REFERENCE.id);
      } finally { renderer.cleanup(); }
      if (!preflight.productionPrepared) throw new Error('The rendered production preflight failed. No candidate was exported.');
      await zip.add('cardforge-print-preflight.json', new zipModule.TextReader(JSON.stringify(preflight, null, 2)), { level: 0 });
      await zip.add('profiles/sRGB.icc', new zipModule.Uint8ArrayReader(profiles.source), { level: 0 });
      await zip.add('profiles/FOGRA39L_coated.icc', new zipModule.Uint8ArrayReader(profiles.output), { level: 0 });
      await zip.add('profiles/NOTICE.txt', new zipModule.Uint8ArrayReader(profiles.notice), { level: 0 });
      await zip.add('README.txt', new zipModule.TextReader([
        'CardForge color-managed press candidate — independent validation pending',
        'PDF/X-4 is a declared target, not a conformance certificate. Press ready: no.',
        'One available card face per bleed-bearing page, front followed by its available back. This is not an imposed duplex sheet.',
        'TrimBox/BleedBox and report geometry use the canonical Template format; edge-extended bleed still requires artwork review.',
        'Canonical rendered pixels are composited onto white paper, tagged sRGB and paired with an embedded FOGRA39L coated-offset reference OutputIntent.',
        'This is color-managed RGB, not preconverted CMYK. FOGRA39L is an older reference condition, not PSO Coated v3, universal card-stock calibration or a printer guarantee.',
        'No fonts, selectable text, alpha masks, attachments or actions are embedded in the PDFs. Existing PNG, digital PDF and imposed sheet PDF exports are unchanged.',
        'Reports bind exact PDF/RGB/profile hashes, physical boxes and page order. Inspect the exact PDF with independent PDF/X prepress validation, then obtain representative professional-workflow acceptance.',
        'Complete profile redistribution notices are retained under profiles/.',
        ...(canExportClean ? [] : ['This Free export retains the CardForge watermark.']),
      ].join('\n')), { level: 0 });
      activity?.stage('Finishing press package');
      const result = await zip.close();
      await beforeExport?.();
      if (activity && (!activity.isCurrent() || scope !== getProjectPersistenceScope())) throw new Error('The active workspace changed. Start the export again.');
      if (stage && activity) {
        const prepared = await publishReadyOutput(stage, activity.isCurrent, beforeExport); published = true;
        if (!prepared.ok) { activity.hold(prepared.output, 'The source could not be revalidated. Remove this prepared copy before trying again.'); throw prepared.error; }
        if (!activity.complete(prepared.output, beforeExport)) throw new Error('The active workspace changed. Start the export again.');
      } else if (result instanceof Blob) { requestOutputDownload(result, fileName); activity?.finish('requested'); }
      else throw new Error('The press package was incomplete.');
      trackExportCompleted('pdf', generatedDisplayCards.length);
      toast({ title: 'Press candidate download requested', description: `${items.length} color-managed faces were generated with hashes, geometry and pending-validation reports. Check your browser downloads. Press ready: not yet.` });
    } catch (error) {
      trackExportFailed('pdf', 'press_candidate', generatedDisplayCards.length);
      activity?.finish('failed', error instanceof Error ? error.message : 'Retry from Output.');
      toast({ title: 'Press candidate export failed', description: error instanceof Error ? error.message : 'The candidate could not be built. Your Set is unchanged; retry after resolving the export failure.', variant: 'destructive' });
    } finally {
      try { if (stage && !published) await stage.abort(); }
      catch {
        const remaining = await readReadyOutput(scope).catch(() => null);
        if (remaining?.partial && activity?.isCurrent()) activity.hold(remaining, 'The browser could not clear it automatically.');
        else activity?.finish('failed', 'The interrupted output could not be cleared. Reload Output to check it; your Set is unchanged.');
      }
      setIsZipExporting(false); setZipProgress(null); setZipExportKind(null);
    }
  }, [beforeExport, canExportClean, exportDpi, exportWatermark, generatedDisplayCards, outputActivity, richTextHighlightColor, setName, toast]);

  const handleExportAllAsZip = useCallback(async (format: 'png' | 'jpeg' = 'png') => {
    if (generatedDisplayCards.length === 0) return;
    const exportItems = createCardZipExportItems(generatedDisplayCards);
    const exportCopy = createZipExportCopy(exportMode, exportItems.length);
    const formatLabel = format === 'png' ? 'PNG' : 'JPEG';
    const activity = outputActivity?.begin(`${formatLabel} set${setName ? ` · ${setName}` : ''}`, { retained: true, cancellable: true });
    if (outputActivity && !activity) return;
    setZipExportKind(format === 'png' ? 'png-set' : 'jpeg-set');
    setIsZipExporting(true);
    setZipProgress({ done: 0, total: exportItems.length }); activity?.progress(0, exportItems.length);
    trackExportStarted(format === 'png' ? 'png_set' : 'image', generatedDisplayCards.length);
    const scope = getProjectPersistenceScope();
    const fileNamePrefix = `${format === 'png' ? exportCopy.fileNamePrefix : `cardforge-${exportMode === 'physical' ? 'physical' : 'digital'}-jpeg-faces`}${canExportClean ? '' : '-watermarked'}`;
    const fileName = `${fileNamePrefix}.zip`;
    let stage: OutputStage | null = null;
    let published = false;
    let cancelled = false;
    let failure: unknown;
    let failed = false;

    try {
      await beforeExport?.();
      activity?.signal.throwIfAborted();
      if (activity && (!activity.isCurrent() || scope !== getProjectPersistenceScope())) throw new Error('The active workspace changed. Start the export again.');
      const exportProfile = getExportProfile(exportMode, exportDpi);
      const zipModule = await import('@zip.js/zip.js');
      const { createCardFaceExportRenderer } = await import('@/features/card-generator/lib/cardPreviewExport');
      if (activity) stage = await createOutputStage(scope, `${formatLabel} set${setName ? ` · ${setName}` : ''}`, fileName, Boolean(beforeExport), activity.isCurrent, canExportClean);
      // Browsers without device staging retain the existing in-memory ZIP
      // fallback rather than inheriting the prepared-output session cap.
      if (stage?.destination === 'memory') { await stage.abort(); stage = null; }
      activity?.signal.throwIfAborted();
      const blobWriter = stage ? null : new zipModule.BlobWriter('application/zip');
      const zip = new zipModule.ZipWriter(stage ? stage.writable : blobWriter!);
      const renderer = createCardFaceExportRenderer(exportProfile, richTextHighlightColor, exportWatermark, { isolatedFormat: format });

      try {
        for (let i = 0; i < exportItems.length; i++) {
          activity?.signal.throwIfAborted();
          const exportItem = exportItems[i];
          const blob = await renderer.renderToBlob(exportItem.card, exportItem.face, activity?.signal);
          activity?.signal.throwIfAborted();
          await zip.add(`${format === 'png' ? exportCopy.folderName : 'jpeg-card-faces'}/${getZipExportFileName(exportItem).replace(/\.png$/u, format === 'png' ? '.png' : '.jpg')}`, new zipModule.BlobReader(blob), { level: 0, signal: activity?.signal });
          setZipProgress({ done: i + 1, total: exportItems.length }); activity?.progress(i + 1, exportItems.length);
        }
      } finally {
        renderer.cleanup();
      }

      activity?.stage('Finishing ZIP');
      activity?.signal.throwIfAborted();
      const content = await zip.close();
      activity?.signal.throwIfAborted();
      const validateHandoff = async () => {
        await beforeExport?.();
        if (canExportClean) await validateCleanOutputAccess(scope);
      };
      await validateHandoff();
      if (activity && (!activity.isCurrent() || scope !== getProjectPersistenceScope())) throw new Error('The active workspace changed. Start the export again.');
      activity?.stopAcceptingCancellation();
      if (stage && activity) {
        const prepared = await publishReadyOutput(stage, activity.isCurrent, validateHandoff); published = true;
        if (!prepared.ok) { activity.hold(prepared.output, 'The source could not be revalidated. Remove this prepared copy before trying again.'); throw prepared.error; }
        if (!activity.complete(prepared.output, validateHandoff)) {
          if (activity.isCurrent()) return; // complete() already reports a failed download request.
          throw new Error('The active workspace changed. Start the export again.');
        }
      } else if (content instanceof Blob) { requestOutputDownload(content, fileName); activity?.finish('requested'); }
      else throw new Error(`The ${formatLabel} ZIP was incomplete.`);
      trackExportCompleted(format === 'png' ? 'png_set' : 'image', generatedDisplayCards.length);
      toast({
        title: 'ZIP download requested',
        description: `${exportItems.length} ${format === 'png' ? exportCopy.outputLabel : 'JPEG faces'} generated for ${fileName} using ${getRasterExportQualityOption(exportDpi).label.toLowerCase()} raster quality${canExportClean ? '' : ' with the CardForge watermark'}. Check browser downloads.`,
      });
    } catch (err) {
      if (activity?.signal.aborted) cancelled = true;
      else {
        failed = true;
        failure = err instanceof DOMException && err.name === 'QuotaExceededError'
          ? new Error('The browser could not store this ZIP. Free browser storage or export a smaller Set; your Set is unchanged.')
          : err;
      }
    } finally {
      let heldPartial = false;
      try { if (stage && !published) await stage.abort(); }
      catch {
        failure = new Error('The interrupted output could not be cleared. Check Output or reload to remove it; your Set is unchanged.'); failed = true; cancelled = false;
        const remaining = await readReadyOutput(scope).catch(() => null);
        if (remaining?.partial && activity?.isCurrent()) { activity.hold(remaining, 'The browser could not clear it automatically.'); heldPartial = true; }
      }
      setIsZipExporting(false);
      setZipProgress(null);
      setZipExportKind(null);
      if (cancelled) activity?.finish('cancelled', 'Export cancelled. No download was requested.');
      else if (failed) {
        trackExportFailed(format === 'png' ? 'png_set' : 'image', 'render_or_archive', generatedDisplayCards.length);
        const message = failure instanceof Error ? failure.message : 'Retry from Output.';
        if (!heldPartial) activity?.finish('failed', message);
        toast({ title: 'Export Failed', description: message, variant: 'destructive' });
      }
    }
  }, [beforeExport, canExportClean, exportDpi, exportMode, exportWatermark, generatedDisplayCards, outputActivity, richTextHighlightColor, setName, toast]);

  const handleExportPrintPngSet = useCallback(async () => {
    if (generatedDisplayCards.length === 0) return;
    let preflight = createPrintProductionPreflight(generatedDisplayCards, exportDpi);
    if (!preflight.productionPrepared) {
      const firstBlocker = preflight.issues.find((issue) => issue.severity === 'blocker');
      toast({
        title: 'Print production preflight blocked',
        description: firstBlocker?.message ?? 'Resolve the print production blockers before exporting.',
        variant: 'destructive',
      });
      return;
    }
    const exportItems = createCardZipExportItems(generatedDisplayCards);
    const activity = outputActivity?.begin(`Print production PNG${setName ? ` · ${setName}` : ''}`);
    if (outputActivity && !activity) return;
    setZipExportKind('print-png-set');
    setIsZipExporting(true);
    setZipProgress({ done: 0, total: exportItems.length }); activity?.progress(0, exportItems.length);
    trackExportStarted('print_png_set', generatedDisplayCards.length);

    try {
      await beforeExport?.();
      const exportProfile = getExportProfile('physical', exportDpi);
      const JSZip = (await import('jszip')).default;
      const { createCardFaceExportRenderer } = await import('@/features/card-generator/lib/cardPreviewExport');
      const zip = new JSZip();
      const folder = zip.folder('print-production-png-faces')!;
      const renderer = createCardFaceExportRenderer(exportProfile, richTextHighlightColor, exportWatermark);

      try {
        for (let i = 0; i < exportItems.length; i++) {
          const exportItem = exportItems[i];
          const blob = await renderer.renderProductionToBlob(exportItem.card, exportItem.face);
          folder.file(getPrintProductionFileName(exportItem), blob);
          setZipProgress({ done: i + 1, total: exportItems.length }); activity?.progress(i + 1, exportItems.length);
        }
        preflight = createPrintProductionPreflight(generatedDisplayCards, exportDpi, renderer.getSourceImageDetails());
      } finally {
        renderer.cleanup();
      }

      folder.file(
        'cardforge-print-production-manifest.json',
        JSON.stringify(createPrintProductionManifest(exportItems, preflight), null, 2),
      );
      folder.file(
        'cardforge-print-preflight.json',
        JSON.stringify(preflight, null, 2),
      );
      folder.file(
        'README.txt',
        [
          'CardForge print production PNG faces',
          '',
          'Each face keeps the authored trim composition and adds the CardForge format bleed outside the trim edge.',
          'Bleed repeats the resolved authored background edge pixels without reflecting finished-card bands, scaling or shifting the trim design. Digital corner masking does not define a physical cut radius.',
          'Use cardforge-print-production-manifest.json for exact trim, bleed, safe-margin, and production dimensions.',
          'Use cardforge-print-preflight.json for deterministic production-prepared and press-ready status.',
          `Production prepared: ${preflight.productionPrepared ? 'yes' : 'no'}.`,
          `Press ready: ${preflight.pressReady ? 'yes' : 'no'}.`,
          'Inspect full-bleed artwork before professional production.',
          'These files are RGB raster PNGs. They are not yet a PDF/X or printer-specific ICC/color-output contract.',
          ...(canExportClean ? [] : ['This Free export includes the CardForge watermark.']),
        ].join('\n'),
      );

      const content = await zip.generateAsync({ type: 'blob' });
      await beforeExport?.();
      const url = URL.createObjectURL(content);
      const link = document.createElement('a');
      link.href = url;
      const fileName = `cardforge-print-production-png-faces${canExportClean ? '' : '-watermarked'}.zip`;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      trackExportCompleted('print_png_set', generatedDisplayCards.length);
      activity?.finish('requested', undefined, printPngArtworkReview(preflight, generatedDisplayCards, setName));
      toast({
        title: 'Print production download requested',
        description: `${exportItems.length} bleed-bearing face${exportItems.length === 1 ? '' : 's'} generated with geometry and preflight reports. Check browser downloads. Production prepared: yes. Press ready: ${preflight.pressReady ? 'yes' : 'not yet'}${canExportClean ? '' : ' · CardForge watermark included'}.`,
      });
    } catch (err) {
      trackExportFailed('print_png_set', 'render_or_archive', generatedDisplayCards.length);
      activity?.finish('failed', err instanceof Error ? err.message : 'Retry from Output.');
      toast({ title: 'Print production export failed', description: (err as Error).message, variant: 'destructive' });
    } finally {
      setIsZipExporting(false);
      setZipProgress(null);
      setZipExportKind(null);
    }
  }, [beforeExport, canExportClean, exportDpi, exportWatermark, generatedDisplayCards, outputActivity, richTextHighlightColor, setName, toast]);

  const handleExportTabletopSimulatorSpritesheets = useCallback(async (
    quality: TabletopSimulatorExportQuality = 'standard', grid?: { columns: number; rows: number },
  ) => {
    if (generatedDisplayCards.length === 0) return;
    const generic = Boolean(grid);
    const preset = getTabletopSimulatorExportPreset(quality);
    // Reject incompatible authored fronts/backs before allocating a ZIP or
    // reporting a partial export. All creator-owned card data stays unchanged.
    let sheets: ReturnType<typeof createTabletopSimulatorSheets>;
    try {
      sheets = grid ? createCardGridSheets(generatedDisplayCards, { ...grid, cardsPerSheet: grid.columns * grid.rows }, true) : createTabletopSimulatorSheets(generatedDisplayCards, quality);
    } catch (error) {
      toast({ title: generic ? 'Spritesheet export blocked' : 'Tabletop Simulator export blocked', description: error instanceof Error ? error.message : 'Card geometry is incompatible.', variant: 'destructive' });
      return;
    }
    const totalRenderJobs = sheets.reduce((total, sheet) => total + 1 + (sheet.hasBacks ? 1 : 0), 0);
    const activity = outputActivity?.begin(`${generic ? 'PNG spritesheet' : 'Tabletop Simulator'}${setName ? ` · ${setName}` : ''}`);
    if (outputActivity && !activity) return;
    const startScope = getProjectPersistenceScope();
    setZipExportKind(generic ? 'spritesheet' : 'tabletop-simulator');
    setIsZipExporting(true);
    setZipProgress({ done: 0, total: totalRenderJobs }); activity?.progress(0, totalRenderJobs);
    trackExportStarted(generic ? 'png_set' : 'tabletop_simulator', generatedDisplayCards.length);

    try {
      await beforeExport?.();
      if (generic && (startScope !== getProjectPersistenceScope() || (activity && !activity.isCurrent()))) throw new Error('The active workspace changed. Start the export again.');
      const exportProfile = generic ? getExportProfile('virtual', exportDpi) : getTabletopSimulatorExportProfile(quality);
      const JSZip = (await import('jszip')).default;
      const { createCardFaceExportRenderer } = await import('@/features/card-generator/lib/cardPreviewExport');
      const zip = new JSZip();
      const folder = zip.folder(generic ? 'spritesheets' : 'tabletop-simulator-spritesheets')!;
      const sheetFile = (sheet: typeof sheets[number], face: 'front' | 'back') => generic ? `sheet-${String(sheet.sheetIndex + 1).padStart(3, '0')}-${face}.png` : getTabletopSimulatorSheetFileName(sheet, face);
      const renderer = createCardFaceExportRenderer(exportProfile, richTextHighlightColor, exportWatermark);
      let completed = 0;
      const renderedSheetSizes: Array<{ sheetIndex: number; cardWidthPx: number; cardHeightPx: number }> = [];

      const renderSheet = async (
        sheet: typeof sheets[number],
        face: 'front' | 'back',
        requestedCellSize?: ReturnType<typeof getTabletopSimulatorCardCellSize>
      ) => {
        const firstFace = face === 'back' && hasCardBacking(sheet.cards[0].card) ? 'back' : 'front';
        const firstCanvas = await renderer.renderToCanvas(sheet.cards[0].card, firstFace);
        let cellSize: ReturnType<typeof getTabletopSimulatorCardCellSize>;
        try {
          cellSize = requestedCellSize ?? (generic
            ? { cardWidthPx: firstCanvas.width, cardHeightPx: firstCanvas.height, sheetWidthPx: firstCanvas.width * sheet.grid.columns, sheetHeightPx: firstCanvas.height * sheet.grid.rows }
            : getTabletopSimulatorCardCellSize(firstCanvas.width, firstCanvas.height, sheet.grid));
          if (!generic) assertTabletopSimulatorRenderedFaceAspect(cellSize, firstCanvas, sheet.cards[0].sourceIndex, face);
        } catch (error) {
          firstCanvas.width = 0; firstCanvas.height = 0;
          throw error;
        }
        const sheetCanvas = document.createElement('canvas');
        // Own backing storage from allocation through every render/encoding failure.
        // A rejected later face must release the full sheet immediately.
        try {
          sheetCanvas.width = cellSize.sheetWidthPx;
          sheetCanvas.height = cellSize.sheetHeightPx;
          const context = sheetCanvas.getContext('2d');
          if (!context) {
            firstCanvas.width = 0; firstCanvas.height = 0;
            throw new Error('Unable to create Tabletop Simulator spritesheet canvas.');
          }
          if (!generic) { context.fillStyle = '#ffffff'; context.fillRect(0, 0, sheetCanvas.width, sheetCanvas.height); }
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';
          try {
            if (!generic || face === 'front' || hasCardBacking(sheet.cards[0].card)) {
              const scale = generic ? Math.min(cellSize.cardWidthPx / firstCanvas.width, cellSize.cardHeightPx / firstCanvas.height) : 1;
              const width = generic ? firstCanvas.width * scale : cellSize.cardWidthPx, height = generic ? firstCanvas.height * scale : cellSize.cardHeightPx;
              context.drawImage(firstCanvas, (cellSize.cardWidthPx - width) / 2, (cellSize.cardHeightPx - height) / 2, width, height);
            }
          } finally {
            firstCanvas.width = 0; firstCanvas.height = 0;
          }

          for (let i = 1; i < sheet.cards.length; i++) {
            const item = sheet.cards[i];
            if (generic && face === 'back' && !hasCardBacking(item.card)) continue;
            const cardFace = face === 'back' && hasCardBacking(item.card) ? 'back' : 'front';
            const faceCanvas = await renderer.renderToCanvas(item.card, cardFace);
            const column = item.sheetCardIndex % sheet.grid.columns;
            const row = Math.floor(item.sheetCardIndex / sheet.grid.columns);
            try {
              if (!generic) assertTabletopSimulatorRenderedFaceAspect(cellSize, faceCanvas, item.sourceIndex, face);
              const scale = generic ? Math.min(cellSize.cardWidthPx / faceCanvas.width, cellSize.cardHeightPx / faceCanvas.height) : 1;
              const width = generic ? faceCanvas.width * scale : cellSize.cardWidthPx, height = generic ? faceCanvas.height * scale : cellSize.cardHeightPx;
              context.drawImage(
                faceCanvas,
                column * cellSize.cardWidthPx + (cellSize.cardWidthPx - width) / 2,
                row * cellSize.cardHeightPx + (cellSize.cardHeightPx - height) / 2,
                width,
                height
              );
            } finally {
              faceCanvas.width = 0; faceCanvas.height = 0;
            }
          }

          const sheetBlob = await new Promise<Blob | null>((resolve) => sheetCanvas.toBlob(resolve, 'image/png'));
          if (!sheetBlob) throw new Error('Tabletop Simulator spritesheet did not produce a PNG blob.');
          folder.file(sheetFile(sheet, face), sheetBlob);
          completed += 1;
          setZipProgress({ done: completed, total: totalRenderJobs }); activity?.progress(completed, totalRenderJobs);
          return cellSize;
        } finally {
          firstCanvas.width = 0;
          firstCanvas.height = 0;
          sheetCanvas.width = 0;
          sheetCanvas.height = 0;
        }
      };

      try {
        for (const sheet of sheets) {
          const cellSize = await renderSheet(sheet, 'front');
          renderedSheetSizes.push({
            sheetIndex: sheet.sheetIndex,
            cardWidthPx: cellSize.cardWidthPx,
            cardHeightPx: cellSize.cardHeightPx,
          });
          if (sheet.hasBacks) {
            await renderSheet(sheet, 'back', cellSize);
          }
        }
      } finally {
        renderer.cleanup();
      }

      if (generic) {
        folder.file('manifest.json', JSON.stringify({ format: 'cardforge-spritesheets-v1', columns: grid!.columns, rows: grid!.rows,
          sheets: sheets.map(sheet => ({ sheet: sheet.sheetIndex + 1, frontFile: sheetFile(sheet, 'front'), backFile: sheet.hasBacks ? sheetFile(sheet, 'back') : null,
            ...renderedSheetSizes.find(size => size.sheetIndex === sheet.sheetIndex), cards: sheet.cards.map(item => ({ slot: item.sheetCardIndex + 1, sourceIndex: item.sourceIndex + 1, id: item.card.uniqueId, hasBack: hasCardBacking(item.card) })) })) }, null, 2));
      } else {
      folder.file(
        'tabletop-simulator-manifest.json',
        JSON.stringify(createTabletopSimulatorManifest(sheets, renderedSheetSizes), null, 2)
      );
      folder.file(
        'README.txt',
        [
          'CardForge Tabletop Simulator spritesheets',
          '',
          'Use each front PNG as a Custom Deck face sheet in Tabletop Simulator.',
          `Set Width to ${preset.grid.columns} and Height to ${preset.grid.rows}. Each sheet contains at most ${preset.grid.cardsPerSheet} playable cards.`,
          'Import sheets in their numbered order to preserve the authored card order across portrait, landscape and square cards.',
          'When a back PNG is present, use it as Back and enable Unique Backs so each card keeps its corresponding back.',
          'Enable Back is Hidden to use the back instead of the reserved last face-grid slot.',
          'Set Sideways for landscape sheets (see sideways per sheet in the manifest); TTS uses that setting for landscape ALT zoom.',
          'The JSON manifest lists each card slot, original Set position and CardForge ID.',
          ...(canExportClean ? [] : ['This free-tier proof export includes the CardForge watermark on every card face.']),
        ].join('\n')
      );
      }

      const content = await zip.generateAsync({ type: 'blob' });
      await beforeExport?.();
      if (generic && canExportClean) await validateCleanOutputAccess(startScope);
      if (generic && (startScope !== getProjectPersistenceScope() || (activity && !activity.isCurrent()))) throw new Error('The active workspace changed. Start the export again.');
      const url = URL.createObjectURL(content);
      const link = document.createElement('a');
      link.href = url;
      link.download = generic ? `cardforge-spritesheets${canExportClean ? '' : '-watermarked'}.zip` : `cardforge-tabletop-simulator-${quality}${canExportClean ? '' : '-watermarked'}-spritesheets.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      trackExportCompleted(generic ? 'png_set' : 'tabletop_simulator', generatedDisplayCards.length);
      activity?.finish('requested');
      toast({
        title: generic ? 'Spritesheet download requested' : 'Tabletop Simulator download requested',
        description: generic ? `${sheets.length} sheet${sheets.length === 1 ? '' : 's'} generated with a manifest. Check browser downloads.` : `${sheets.length} ${preset.label.toLowerCase()} sheet${sheets.length === 1 ? '' : 's'} generated with a manifest. Check browser downloads${canExportClean ? '' : ' and the CardForge watermark'}. Create each custom deck with ${preset.grid.columns} columns and ${preset.grid.rows} rows.`,
      });
    } catch (err) {
      trackExportFailed(generic ? 'png_set' : 'tabletop_simulator', 'render_or_archive', generatedDisplayCards.length);
      activity?.finish('failed', err instanceof Error ? err.message : 'Retry from Output.');
      toast({ title: generic ? 'Spritesheet export failed' : 'Tabletop Simulator export failed', description: (err as Error).message, variant: 'destructive' });
    } finally {
      setIsZipExporting(false);
      setZipProgress(null);
      setZipExportKind(null);
    }
  }, [beforeExport, canExportClean, exportDpi, exportWatermark, generatedDisplayCards, outputActivity, richTextHighlightColor, setName, toast]);

  return {
    handleExportPressCandidate,
    handleExportAllAsZip,
    handleExportPrintPngSet,
    handleExportTabletopSimulatorSpritesheets,
    isZipExporting,
    zipExportKind,
    zipProgress,
  };
}
