import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDocumentProxy, renderPageAsImage } from 'unpdf';
import { createWorker, type Block } from 'tesseract.js';
import type { OcrEngine, OcrLine, OcrPageRenderer, OcrRecognizer } from './ocr.types.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// Language data ships with the @tesseract.js-data/eng package so OCR never downloads anything.
const ENGLISH_LANG_PATH = path.resolve(
  currentDir,
  '..',
  '..',
  '..',
  '..',
  'node_modules',
  '@tesseract.js-data',
  'eng',
  '4.0.0_best_int',
);

const TARGET_LONG_SIDE_PX = 2200;
const MAX_RENDER_SCALE = 3;
const MIN_RENDER_SCALE = 0.5;
const MAX_RENDER_PIXELS = 6_000_000;

function chooseScale(widthPts: number, heightPts: number): number {
  const longSide = Math.max(widthPts, heightPts, 1);
  let scale = Math.min(MAX_RENDER_SCALE, TARGET_LONG_SIDE_PX / longSide);
  const pixels = widthPts * scale * heightPts * scale;
  if (pixels > MAX_RENDER_PIXELS) {
    scale = Math.sqrt(MAX_RENDER_PIXELS / (widthPts * heightPts));
  }
  return Math.max(MIN_RENDER_SCALE, scale);
}

function linesFromBlocks(blocks: readonly Block[] | null): Omit<OcrLine, 'page'>[] {
  const lines: Omit<OcrLine, 'page'>[] = [];
  for (const block of blocks ?? []) {
    for (const paragraph of block.paragraphs) {
      for (const line of paragraph.lines) {
        const text = line.text.replace(/\s+/g, ' ').trim();
        if (text.length === 0) {
          continue;
        }
        const wordConfidences = line.words.map((word) => word.confidence);
        lines.push({
          text,
          confidence: line.confidence,
          minWordConfidence: wordConfidences.length > 0 ? Math.min(...wordConfidences) : 0,
        });
      }
    }
  }
  return lines;
}

export function createTesseractEngine(): OcrEngine {
  return {
    async createRenderer(pdf: Uint8Array): Promise<OcrPageRenderer> {
      const proxy = await getDocumentProxy(new Uint8Array(pdf));
      return {
        async renderPage(pageNumber: number): Promise<Uint8Array> {
          const page = await proxy.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1 });
          const scale = chooseScale(viewport.width, viewport.height);
          return renderPageAsImage(proxy, pageNumber, {
            canvasImport: () => import('@napi-rs/canvas'),
            scale,
          });
        },
        async dispose(): Promise<void> {
          const destroyable = proxy as { destroy?: () => Promise<void> };
          await destroyable.destroy?.();
        },
      };
    },

    async createRecognizer(): Promise<OcrRecognizer> {
      const worker = await createWorker('eng', 1, {
        langPath: ENGLISH_LANG_PATH,
        gzip: true,
        cacheMethod: 'none',
      });
      return {
        async recognize(image: Uint8Array) {
          const result = await worker.recognize(Buffer.from(image), {}, { blocks: true });
          return linesFromBlocks(result.data.blocks);
        },
        async terminate(): Promise<void> {
          await worker.terminate();
        },
      };
    },
  };
}
