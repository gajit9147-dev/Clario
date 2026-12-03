/** Hard product limits for scanned PDF OCR. Environment settings may only tighten them. */
export const OCR_MAX_PAGES_LIMIT = 5;
export const OCR_TIMEOUT_MS_LIMIT = 30_000;

export interface OcrLine {
  /** 1-based page number. */
  readonly page: number;
  readonly text: string;
  /** Line confidence from 0 to 100 as reported by the OCR engine. */
  readonly confidence: number;
  /** Lowest word confidence on the line, from 0 to 100. */
  readonly minWordConfidence: number;
}

export interface OcrResult {
  readonly pagesProcessed: number;
  readonly lines: readonly OcrLine[];
  /** Mean line confidence from 0 to 100, or 0 when no text was recognized. */
  readonly averageConfidence: number;
}

export interface OcrRecognizer {
  recognize(image: Uint8Array): Promise<readonly Omit<OcrLine, 'page'>[]>;
  terminate(): Promise<void>;
}

export interface OcrPageRenderer {
  renderPage(pageNumber: number): Promise<Uint8Array>;
  dispose(): Promise<void>;
}

/** Engine seam so limits, deadlines and cleanup can be tested without running real OCR. */
export interface OcrEngine {
  createRenderer(pdf: Uint8Array): Promise<OcrPageRenderer>;
  createRecognizer(): Promise<OcrRecognizer>;
}

export interface OcrService {
  readonly enabled: boolean;
  recognizePdf(pdf: Uint8Array, totalPages: number): Promise<OcrResult>;
  /** Number of OCR jobs currently running. */
  activeJobs(): number;
}
