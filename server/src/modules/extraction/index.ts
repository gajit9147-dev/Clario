export {
  OCR_LOW_CONFIDENCE,
  OCR_UNREADABLE_CONFIDENCE,
  parseCbcReportLines,
  parseCbcReportText,
  parseCbcSourceLines,
  type CbcParseResult,
  type ReportSourceLine,
  type UnmatchedLineReason,
  type UnmatchedReportLine,
} from './cbc-parser.js';
export {
  applyObservationConfirmation,
  assertValidConfirmationPatch,
  buildExtractedObservation,
} from './extraction.service.js';
export {
  isObservationVerified,
  type ExtractedObservation,
  type ExtractedObservationInput,
  type ObservationConfirmationPatch,
  type ObservationProvenance,
  type ObservationReviewFlag,
  type ObservationSource,
  type VerificationStatus,
} from './extraction.types.js';
export {
  MAX_PDF_BYTES,
  MAX_PDF_PAGES,
  assertValidPdfBuffer,
  extractTextFromPdfBuffer,
  inspectAndExtractPdf,
  type PdfExtractionResult,
  type PdfInspectionOutcome,
} from './pdf-extractor.js';
