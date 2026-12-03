import { extractTextItems, inspectPages } from 'unpdf';
import { BadRequestError } from '../../utils/errors.js';

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 20;
const PDF_MAGIC_HEADER = '%PDF-';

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

export async function extractTextFromPdfBuffer(buffer: Buffer): Promise<PdfExtractionResult> {
  const outcome = await inspectAndExtractPdf(buffer);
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
export async function inspectAndExtractPdf(buffer: Buffer): Promise<PdfInspectionOutcome> {
  assertValidPdfBuffer(buffer);

  try {
    const pageInspection = await inspectPages(new Uint8Array(buffer));
    if (pageInspection.totalPages > MAX_PDF_PAGES) {
      throw new BadRequestError(
        `Uploaded PDF exceeds maximum allowed limit of ${String(MAX_PDF_PAGES)} pages`,
      );
    }

    const extracted = await extractTextItems(new Uint8Array(buffer));
    if (extracted.totalPages > MAX_PDF_PAGES) {
      throw new BadRequestError(
        `Uploaded PDF exceeds maximum allowed limit of ${String(MAX_PDF_PAGES)} pages`,
      );
    }

    const lines: string[] = [];
    const linePages: number[] = [];
    extracted.items.forEach((pageItems, pageIndex) => {
      for (const line of reconstructLinesFromPageItems(pageItems)) {
        lines.push(line);
        linePages.push(pageIndex + 1);
      }
    });

    const fullText = lines.join('\n').trim();
    if (fullText.length === 0) {
      const hasImages = pageInspection.pages.some((p) => p.imageCount > 0);
      return hasImages
        ? { kind: 'SCANNED', totalPages: extracted.totalPages }
        : { kind: 'EMPTY', totalPages: extracted.totalPages };
    }

    return {
      kind: 'TEXT_LAYER',
      result: { totalPages: extracted.totalPages, lines, linePages, fullText },
    };
  } catch (err) {
    if (err instanceof BadRequestError) {
      throw err;
    }
    throw new BadRequestError(
      'Unable to parse PDF document; the file may be encrypted or malformed',
    );
  }
}
