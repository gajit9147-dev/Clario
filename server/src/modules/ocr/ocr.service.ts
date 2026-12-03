import { AppError, BadRequestError, ServiceUnavailableError } from '../../utils/errors.js';
import {
  OCR_MAX_PAGES_LIMIT,
  OCR_TIMEOUT_MS_LIMIT,
  type OcrEngine,
  type OcrLine,
  type OcrPageRenderer,
  type OcrRecognizer,
  type OcrResult,
  type OcrService,
} from './ocr.types.js';

export interface OcrServiceOptions {
  readonly engine: OcrEngine;
  readonly enabled?: boolean;
  readonly maxPages?: number;
  readonly timeoutMs?: number;
  readonly maxConcurrentJobs?: number;
  /** Refuse to start OCR when process resident memory is already above this many MB. */
  readonly maxRssMb?: number;
  readonly rssMbFn?: () => number;
}

class OcrDeadlineError extends Error {}

function defaultRssMb(): number {
  return process.memoryUsage().rss / (1024 * 1024);
}

export function createOcrService(options: OcrServiceOptions): OcrService {
  const enabled = options.enabled ?? true;
  const maxPages = Math.min(options.maxPages ?? OCR_MAX_PAGES_LIMIT, OCR_MAX_PAGES_LIMIT);
  const timeoutMs = Math.min(options.timeoutMs ?? OCR_TIMEOUT_MS_LIMIT, OCR_TIMEOUT_MS_LIMIT);
  const maxConcurrentJobs = Math.max(1, options.maxConcurrentJobs ?? 1);
  const maxRssMb = options.maxRssMb ?? 1536;
  const rssMbFn = options.rssMbFn ?? defaultRssMb;
  let active = 0;

  interface JobResources {
    renderer?: OcrPageRenderer;
    recognizer?: OcrRecognizer;
  }

  async function releaseResources(resources: JobResources): Promise<void> {
    const { recognizer, renderer } = resources;
    if (recognizer !== undefined) {
      await safely(() => recognizer.terminate());
    }
    if (renderer !== undefined) {
      await safely(() => renderer.dispose());
    }
  }

  async function runJob(
    pdf: Uint8Array,
    totalPages: number,
    isExpired: () => boolean,
    resources: JobResources,
  ): Promise<OcrResult> {
    try {
      resources.renderer = await options.engine.createRenderer(pdf);
      const renderer = resources.renderer;
      resources.recognizer = await options.engine.createRecognizer();
      const recognizer = resources.recognizer;
      try {
        const lines: OcrLine[] = [];
        for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
          if (isExpired()) {
            throw new OcrDeadlineError();
          }
          const image = await renderer.renderPage(pageNumber);
          if (isExpired()) {
            throw new OcrDeadlineError();
          }
          const pageLines = await recognizer.recognize(image);
          for (const line of pageLines) {
            lines.push({ ...line, page: pageNumber });
          }
        }
        const averageConfidence =
          lines.length === 0
            ? 0
            : lines.reduce((sum, line) => sum + line.confidence, 0) / lines.length;
        return { pagesProcessed: totalPages, lines, averageConfidence };
      } finally {
        await releaseResources(resources);
      }
    } catch (err) {
      await releaseResources(resources);
      throw err;
    }
  }

  return {
    enabled,

    activeJobs(): number {
      return active;
    },

    async recognizePdf(pdf: Uint8Array, totalPages: number): Promise<OcrResult> {
      if (!enabled) {
        throw new BadRequestError(
          'Scanned PDF OCR is disabled on this server; please enter CBC values manually',
        );
      }
      if (totalPages > maxPages) {
        throw new BadRequestError(
          `Scanned PDFs can have at most ${String(maxPages)} pages for OCR; please enter CBC values manually or upload fewer pages`,
        );
      }
      if (active >= maxConcurrentJobs) {
        throw new ServiceUnavailableError('OCR is busy with another report; please retry shortly');
      }
      if (rssMbFn() > maxRssMb) {
        throw new ServiceUnavailableError(
          'The server is low on memory for OCR; please retry shortly or enter values manually',
        );
      }

      active += 1;
      let expired = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true;
          reject(new OcrDeadlineError());
        }, timeoutMs);
      });
      const resources: JobResources = {};
      const job = runJob(pdf, totalPages, () => expired, resources);
      // If the deadline wins, the job keeps unwinding in the background; swallow its late error.
      job.catch(() => undefined);

      try {
        return await Promise.race([job, deadline]);
      } catch (err) {
        if (err instanceof OcrDeadlineError) {
          // Terminate the OCR worker now: this also rejects any recognition still in flight.
          await releaseResources(resources);
          throw new AppError({
            message: `OCR did not finish within ${String(timeoutMs / 1000)} seconds; please enter CBC values manually`,
            statusCode: 504,
            code: 'OCR_TIMEOUT',
          });
        }
        if (err instanceof AppError) {
          throw err;
        }
        throw new BadRequestError(
          'Unable to read this scanned PDF; please enter CBC values manually',
        );
      } finally {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        active -= 1;
      }
    },
  };
}

async function safely(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch {
    // Cleanup must never mask the original result or error.
  }
}
