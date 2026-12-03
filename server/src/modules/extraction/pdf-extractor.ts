import { Worker } from 'node:worker_threads';
import { AppError, BadRequestError, ServiceUnavailableError } from '../../utils/errors.js';

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;
const PDF_MAGIC_HEADER = '%PDF-';
export const PDF_EXTRACTION_TIMEOUT_MS = 10_000;
const PDF_WORKER_MAX_HEAP_MB = 256;
const MAX_CONCURRENT_PDF_EXTRACTIONS = 2;
const PDF_WORKER_URL = new URL('./pdf-extract.worker.js', import.meta.url);

export interface PdfInspectionOptions {
  /** Wall-clock budget for parsing; the worker thread is terminated when it is exceeded. */
  readonly timeoutMs?: number;
}

type WorkerMessage =
  | { readonly status: 'TOO_MANY_PAGES'; readonly totalPages: number }
  | { readonly status: 'PARSE_ERROR' }
  | {
      readonly status: 'OK';
      readonly totalPages: number;
      readonly hasImages: boolean;
      readonly pages: readonly (readonly PositionedItem[])[];
    };

let activeExtractions = 0;

function runExtractionWorker(buffer: Buffer, timeoutMs: number): Promise<WorkerMessage> {
  return new Promise<WorkerMessage>((resolve, reject) => {
    const worker = new Worker(PDF_WORKER_URL, {
      workerData: { pdf: new Uint8Array(buffer), maxPages: MAX_PDF_PAGES },
      resourceLimits: { maxOldGenerationSizeMb: PDF_WORKER_MAX_HEAP_MB },
    });
    let settled = false;
    const finish = (action: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      action();
    };
    const timer = setTimeout(() => {
      finish(() => {
        reject(
          new AppError({
            message:
              'Reading this PDF took too long; please try a simpler file or enter CBC values manually',
            statusCode: 504,
            code: 'PDF_TIMEOUT',
          }),
        );
      });
    }, timeoutMs);
    worker.once('message', (message: WorkerMessage) => {
      finish(() => {
        resolve(message);
      });
    });
    // Out-of-memory and crashes inside the worker end here, never in the API process.
    worker.once('error', () => {
      finish(() => {
        resolve({ status: 'PARSE_ERROR' });
      });
    });
    worker.once('exit', () => {
      finish(() => {
        resolve({ status: 'PARSE_ERROR' });
      });
    });
  });
}

export interface PdfExtractionResult {
  readonly totalPages: number;
  readonly lines: readonly string[];
  /** 1-based page number for each entry in `lines`, so page boundaries are preserved. */
  readonly linePages: readonly number[];
  readonly fullText: string;
}

export type PdfInspectionOutcome =
  | { readonly kind: 'TEXT_LAYER'; readonly result: PdfExtractionResult }
  | { readonly kind: 'SCANNED'; readonly totalPages: number }
  | { readonly kind: 'EMPTY'; readonly totalPages: number };

interface PositionedItem {
  readonly str: string;
  readonly x: number;
  readonly y: number;
}

function reconstructLinesFromPageItems(items: readonly PositionedItem[]): string[] {
  const nonEmpty = items.filter((item) => item.str.trim().length > 0);
  if (nonEmpty.length === 0) {
    return [];
  }

  const sorted = [...nonEmpty].sort((a, b) => {
    const yDiff = b.y - a.y;
    if (Math.abs(yDiff) > 3) {
      return yDiff;
    }
    return a.x - b.x;
  });

  const rows: PositionedItem[][] = [];
  for (const item of sorted) {
    const lastRow = rows[rows.length - 1];
    const anchor = lastRow?.[0];
    if (lastRow !== undefined && anchor !== undefined && Math.abs(anchor.y - item.y) <= 3) {
      lastRow.push(item);
    } else {
      rows.push([item]);
    }
  }

  return rows
    .map((row) =>
      [...row]
        .sort((a, b) => a.x - b.x)
        .map((item) => item.str.trim())
        .join('  '),
    )
    .filter((line) => line.trim().length > 0);
}

export function assertValidPdfBuffer(buffer: Buffer): void {
  if (buffer.length === 0) {
    throw new BadRequestError('Uploaded PDF file is empty');
  }
  if (buffer.length > MAX_PDF_BYTES) {
    throw new BadRequestError(
      `Uploaded PDF exceeds maximum size of ${String(MAX_PDF_BYTES / (1024 * 1024))} MB`,
    );
  }
  const header = buffer.subarray(0, PDF_MAGIC_HEADER.length).toString('ascii');
  if (header !== PDF_MAGIC_HEADER) {
    throw new BadRequestError('Uploaded file is not a valid PDF document');
  }
}

export async function extractTextFromPdfBuffer(
  buffer: Buffer,
  options: PdfInspectionOptions = {},
): Promise<PdfExtractionResult> {
  const outcome = await inspectAndExtractPdf(buffer, options);
  if (outcome.kind === 'TEXT_LAYER') {
    return outcome.result;
  }
  throw new BadRequestError(
    outcome.kind === 'SCANNED'
      ? 'PDF appears to be a scanned image without selectable text; please enter CBC values manually'
      : 'PDF contains no extractable text',
  );
}

/**
 * Extracts the digital text layer when there is one. A PDF with no text but with images is reported
 * as SCANNED so the caller can decide whether to run OCR. Digital extraction is never replaced by OCR.
 */
export async function inspectAndExtractPdf(
  buffer: Buffer,
  options: PdfInspectionOptions = {},
): Promise<PdfInspectionOutcome> {
  assertValidPdfBuffer(buffer);

  if (activeExtractions >= MAX_CONCURRENT_PDF_EXTRACTIONS) {
    throw new ServiceUnavailableError('PDF reading is busy; please retry shortly');
  }

  activeExtractions += 1;
  let message: WorkerMessage;
  try {
    message = await runExtractionWorker(buffer, options.timeoutMs ?? PDF_EXTRACTION_TIMEOUT_MS);
  } finally {
    activeExtractions -= 1;
  }

  if (message.status === 'TOO_MANY_PAGES') {
    throw new BadRequestError(
      `Uploaded PDF exceeds maximum allowed limit of ${String(MAX_PDF_PAGES)} pages`,
    );
  }
  if (message.status === 'PARSE_ERROR') {
    throw new BadRequestError(
      'Unable to parse PDF document; the file may be encrypted or malformed',
    );
  }

  const lines: string[] = [];
  const linePages: number[] = [];
  message.pages.forEach((pageItems, pageIndex) => {
    for (const line of reconstructLinesFromPageItems(pageItems)) {
      lines.push(line);
      linePages.push(pageIndex + 1);
    }
  });

  const fullText = lines.join('\n').trim();
  if (fullText.length === 0) {
    return message.hasImages
      ? { kind: 'SCANNED', totalPages: message.totalPages }
      : { kind: 'EMPTY', totalPages: message.totalPages };
  }
  return {
    kind: 'TEXT_LAYER',
    result: { totalPages: message.totalPages, lines, linePages, fullText },
  };
}
