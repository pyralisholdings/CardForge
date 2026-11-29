'use client';

import { checkCanvasDimensions } from 'html-to-image/es/util';
import type { CardExportWatermark } from './cardPreviewExport';

// Decoded SVGs can remain resident after the image and canvas are released.
// Replacing an opaque-origin frame lets browsers retire its rendering context.
// Bound both the number of faces and their decoded pixel area in each frame.
const FRAME_FACE_LIMIT = 25;
const FRAME_PIXEL_BUDGET = 20_000_000;
const FRAME_START_TIMEOUT_MS = 10_000;
const FRAME_RENDER_TIMEOUT_MS = 120_000;

const FRAME_DOCUMENT = `<!doctype html><script>
window.addEventListener('message', async (event) => {
  if (event.source !== parent) return;
  try {
    const { id, svg, width, height, watermark, mimeType } = event.data;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.decoding = 'async';
    image.src = svg;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas rendering is unavailable.');
    context.drawImage(image, 0, 0, width, height);
    if (watermark) {
      const mark = new Image();
      mark.src = watermark.url;
      await mark.decode();
      context.save();
      context.globalAlpha = watermark.opacity;
      context.drawImage(mark, watermark.x, watermark.y, watermark.width, watermark.height);
      context.restore();
    }
    const blob = await new Promise((resolve) => mimeType === 'image/jpeg'
      ? canvas.toBlob(resolve, 'image/jpeg', 0.95)
      : canvas.toBlob(resolve, 'image/png'));
    canvas.width = 0;
    canvas.height = 0;
    if (!blob || blob.type !== mimeType) throw new Error('Card preview could not encode the selected image format.');
    parent.postMessage({ id, blob }, '*');
  } catch (error) {
    parent.postMessage({ id: event.data?.id, error: String(error) }, '*');
  }
});
parent.postMessage({ type: 'cardforge-png-ready' }, '*');
<\/script>`;

type EncodedWatermark = CardExportWatermark & { dataUrl: string };

async function readWatermark(watermark: CardExportWatermark, signal?: AbortSignal): Promise<EncodedWatermark> {
  const response = await fetch(watermark.url, { signal });
  if (!response.ok) throw new Error('The CardForge watermark could not be loaded for export.');
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The CardForge watermark could not be read for export.'));
    reader.onload = () => typeof reader.result === 'string'
      ? resolve(reader.result)
      : reject(new Error('The CardForge watermark could not be read for export.'));
    response.blob().then((blob) => reader.readAsDataURL(blob), reject);
  });
  return { ...watermark, dataUrl };
}

export function createIsolatedCardRasterEncoder(
  watermark: CardExportWatermark | undefined,
  placement: (width: number, height: number, watermark: CardExportWatermark) => { x: number; y: number; width: number; height: number },
) {
  let frame: HTMLIFrameElement | undefined;
  let watermarkPromise: Promise<EncodedWatermark> | undefined;
  let faces = 0;
  let pixels = 0;
  let requestId = 0;

  const release = () => {
    frame?.remove();
    frame = undefined;
    faces = 0;
    pixels = 0;
  };

  const ensureFrame = async (signal?: AbortSignal) => {
    if (frame) return frame;
    signal?.throwIfAborted();
    const next = document.createElement('iframe');
    next.sandbox.add('allow-scripts');
    next.style.display = 'none';
    next.srcdoc = FRAME_DOCUMENT;
    frame = next;
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        window.clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        window.removeEventListener('message', onReady);
        next.onerror = null;
        if (error) reject(error); else resolve();
      };
      const onAbort = () => finish(signal?.reason ?? new DOMException('Export cancelled.', 'AbortError'));
      const onReady = (event: MessageEvent) => {
        if (event.source === next.contentWindow && event.data?.type === 'cardforge-png-ready') finish();
      };
      const timer = window.setTimeout(() => finish(new Error('The isolated card renderer could not start.')), FRAME_START_TIMEOUT_MS);
      signal?.addEventListener('abort', onAbort, { once: true });
      window.addEventListener('message', onReady);
      next.onerror = () => finish(new Error('The isolated card renderer could not start.'));
      document.body.appendChild(next);
    });
    return next;
  };

  return {
    async encode(svg: string, width: number, height: number, mimeType: 'image/png' | 'image/jpeg', signal?: AbortSignal): Promise<Blob> {
      signal?.throwIfAborted();
      try {
        // Use the same dimension limit as html-to-image's normal toCanvas path.
        const size = document.createElement('canvas');
        size.width = width;
        size.height = height;
        checkCanvasDimensions(size);
        width = size.width;
        height = size.height;
        size.width = 0;
        size.height = 0;
        const target = await ensureFrame(signal);
        signal?.throwIfAborted();
        const mark = watermark ? await (watermarkPromise ??= readWatermark(watermark, signal)) : undefined;
        signal?.throwIfAborted();
        const placedMark = mark ? {
          url: mark.dataUrl,
          opacity: mark.opacity,
          ...placement(width, height, mark),
        } : undefined;
        const id = ++requestId;
        const blob = await new Promise<Blob>((resolve, reject) => {
          const finish = (error?: unknown, result?: Blob) => {
            window.clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            window.removeEventListener('message', onMessage);
            if (error) reject(error); else resolve(result!);
          };
          const onAbort = () => finish(signal?.reason ?? new DOMException('Export cancelled.', 'AbortError'));
          const onMessage = (event: MessageEvent) => {
            if (event.source !== target.contentWindow || event.data?.id !== id) return;
            if (event.data.blob instanceof Blob) finish(undefined, event.data.blob);
            else finish(new Error('The isolated card renderer could not create the selected image.'));
          };
          const timer = window.setTimeout(() => finish(new Error('The isolated card renderer did not respond.')), FRAME_RENDER_TIMEOUT_MS);
          signal?.addEventListener('abort', onAbort, { once: true });
          window.addEventListener('message', onMessage);
          target.contentWindow?.postMessage({ id, svg, width, height, mimeType, watermark: placedMark }, '*');
        });
        faces += 1;
        pixels += width * height;
        if (faces >= FRAME_FACE_LIMIT || pixels >= FRAME_PIXEL_BUDGET) release();
        return blob;
      } catch (error) {
        release();
        throw error;
      }
    },
    cleanup: release,
  };
}
