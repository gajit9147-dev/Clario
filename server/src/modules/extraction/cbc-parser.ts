import type { NormalizationService } from '../normalization/index.js';
import type {
  ExtractedObservationInput,
  ObservationReviewFlag,
  ObservationSource,
} from './extraction.types.js';

/** A line of report text with its origin. OCR lines also carry engine confidence scores. */
export interface ReportSourceLine {
  readonly text: string;
  readonly page: number | null;
  readonly source: ObservationSource;
  readonly confidence?: number | null;
  readonly minWordConfidence?: number | null;
}

export type UnmatchedLineReason = 'NOT_RECOGNIZED' | 'LOW_OCR_CONFIDENCE' | 'AMBIGUOUS_CHARACTERS';

/** A line that looks like it carries a result but could not be turned into a CBC row. */
export interface UnmatchedReportLine {
  readonly text: string;
  readonly page: number | null;
  readonly reason: UnmatchedLineReason;
}

export interface CbcParseResult {
  readonly observations: readonly ExtractedObservationInput[];
  readonly skippedLinesCount: number;
  readonly warnings: readonly string[];
  /** Possibly relevant lines that were not converted, surfaced for human review. */
  readonly unmatchedLines: readonly UnmatchedReportLine[];
}

/** OCR lines at or below these scores are shown for review only and never become rows. */
export const OCR_UNREADABLE_CONFIDENCE = 60;
/** OCR rows below these scores are kept but flagged for extra care. */
export const OCR_LOW_CONFIDENCE = 85;
export const OCR_LOW_WORD_CONFIDENCE = 80;
export const MAX_UNMATCHED_LINES = 40;
const MAX_UNMATCHED_LINE_LENGTH = 160;

const AMBIGUOUS_ALPHA_ONLY_VALUE = /^[OolISsBZz]+$/;
// A token that mixes digits with letters OCR commonly confuses with digits, for example "1O.6".
const MIXED_DIGIT_LETTER_TOKEN = /(?=[^\s]*\d)(?=[^\s]*[OolISsBZ])[0-9OolISsBZ.,]{2,}/;

const VALUE_AND_RANGE_LINE_PATTERN =
  /^([A-Za-z][A-Za-z0-9\s()/%-]{1,60}?)(?:\s*[:|]\s*|\s{2,}|\t|\s+(?=[+-]?(?:\d+\.?\d*|\.\d+)(?:\s|$)))([+-]?(?:\d+\.?\d*|\.\d+)|[A-Za-z]+)(?:\s+([A-Za-z0-9%^/*._-]+))?(?:\s+(?:\(\s*((?:<=|>=|<|>|≤|≥)\s*[+-]?(?:\d+\.?\d*|\.\d+)|[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:-|–|—)\s*[+-]?(?:\d+\.?\d*|\.\d+))\s*\)|((?:<=|>=|<|>|≤|≥)\s*[+-]?(?:\d+\.?\d*|\.\d+)|[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:-|–|—)\s*[+-]?(?:\d+\.?\d*|\.\d+))))?\s*$/;

const TRAILING_RANGE_PATTERN =
  /\s*(?:\(\s*((?:<=|>=|<|>|≤|≥)\s*[+-]?(?:\d+\.?\d*|\.\d+)|[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:-|–|—)\s*[+-]?(?:\d+\.?\d*|\.\d+))\s*\)|((?:<=|>=|<|>|≤|≥)\s*[+-]?(?:\d+\.?\d*|\.\d+)|[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:-|–|—)\s*[+-]?(?:\d+\.?\d*|\.\d+)))\s*$/;

function cleanCandidateTestName(raw: string): string {
  return raw
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/[:|]+$/g, '')
    .trim();
}

function splitUnitAndRange(
  candidateUnit: string | undefined,
  candidateRange: string | undefined,
): { unit: string | null; range: string | null } {
  const unit =
    candidateUnit !== undefined && candidateUnit.trim().length > 0 ? candidateUnit.trim() : null;
  const range =
    candidateRange !== undefined && candidateRange.trim().length > 0 ? candidateRange.trim() : null;
  return { unit, range };
}

const TRAILING_NOTE_PATTERN = /\s*\([A-Za-z][A-Za-z\s.,/-]{0,30}\)\s*$/;

function parseSingleLine(
  rawLine: string,
  normalizationService: NormalizationService,
): ExtractedObservationInput | null {
  const trimmed = rawLine.trim().replace(/\s*\|\s*/g, '  ');
  if (trimmed.length === 0) {
    return null;
  }

  let workingLine = trimmed.replace(TRAILING_NOTE_PATTERN, '').trim();
  let extractedRange: string | undefined;

  const trailingRangeMatch = TRAILING_RANGE_PATTERN.exec(workingLine);
  if (trailingRangeMatch !== null) {
    const parenRange = trailingRangeMatch[1];
    const bareRange = trailingRangeMatch[2];
    const matchedRange = parenRange ?? bareRange;
    if (matchedRange !== undefined && matchedRange.trim().length > 0) {
      extractedRange = matchedRange.trim();
      workingLine = workingLine.slice(0, trailingRangeMatch.index).trim();
    }
  }

  const match = VALUE_AND_RANGE_LINE_PATTERN.exec(workingLine);
  if (match === null) {
    return null;
  }

  const rawNamePart = match[1];
  const rawValuePart = match[2];
  const rawUnitPart = match[3];
  const inlineRange = match[4] ?? match[5];

  if (rawNamePart === undefined || rawValuePart === undefined) {
    return null;
  }

  const cleanedName = cleanCandidateTestName(rawNamePart);
  if (cleanedName.length === 0) {
    return null;
  }

  const conceptMatch = normalizationService.resolveConcept(cleanedName);
  if (conceptMatch === null) {
    return null;
  }

  const { unit, range } = splitUnitAndRange(rawUnitPart, extractedRange ?? inlineRange);

  return {
    rawTestName: cleanedName,
    rawValue: rawValuePart.trim(),
    rawUnit: unit,
    rawReferenceRange: range,
    verificationStatus: 'UNVERIFIED',
  };
}

function reviewFlagsFor(
  parsed: ExtractedObservationInput,
  line: ReportSourceLine,
): ObservationReviewFlag[] {
  const flags: ObservationReviewFlag[] = [];
  if (line.source === 'OCR') {
    const lineConfidence = line.confidence ?? 0;
    const wordConfidence = line.minWordConfidence ?? 0;
    if (lineConfidence < OCR_LOW_CONFIDENCE || wordConfidence < OCR_LOW_WORD_CONFIDENCE) {
      flags.push('LOW_OCR_CONFIDENCE');
    }
    if (typeof parsed.rawValue === 'string' && AMBIGUOUS_ALPHA_ONLY_VALUE.test(parsed.rawValue)) {
      flags.push('AMBIGUOUS_CHARACTERS');
    }
  }
  if (parsed.rawUnit === null || parsed.rawUnit === undefined) {
    flags.push('MISSING_UNIT');
  }
  if (parsed.rawReferenceRange === null || parsed.rawReferenceRange === undefined) {
    flags.push('MISSING_REFERENCE_RANGE');
  }
  return flags;
}

function classifyUnmatchedLine(line: ReportSourceLine): UnmatchedLineReason | null {
  const text = line.text.trim();
  if (!/\d/.test(text) || !/[A-Za-z]/.test(text)) {
    // No digits or no words: a heading, label or separator, not a possible result row.
    return null;
  }
  if (line.source === 'OCR') {
    const lineConfidence = line.confidence ?? 0;
    const wordConfidence = line.minWordConfidence ?? 0;
    if (
      lineConfidence <= OCR_UNREADABLE_CONFIDENCE ||
      wordConfidence <= OCR_UNREADABLE_CONFIDENCE
    ) {
      return 'LOW_OCR_CONFIDENCE';
    }
    if (MIXED_DIGIT_LETTER_TOKEN.test(text)) {
      return 'AMBIGUOUS_CHARACTERS';
    }
  }
  return 'NOT_RECOGNIZED';
}

export function parseCbcSourceLines(
  lines: readonly ReportSourceLine[],
  normalizationService: NormalizationService,
): CbcParseResult {
  const observations: ExtractedObservationInput[] = [];
  const unmatchedLines: UnmatchedReportLine[] = [];
  const warnings: string[] = [];
  let skippedLinesCount = 0;
  let droppedUnmatchedCount = 0;

  for (const line of lines) {
    const trimmed = line.text.trim();
    if (trimmed.length === 0) {
      continue;
    }

    // OCR text with very low confidence is never converted into a prefilled value.
    const unreadableOcr =
      line.source === 'OCR' &&
      ((line.confidence ?? 0) <= OCR_UNREADABLE_CONFIDENCE ||
        (line.minWordConfidence ?? 0) <= OCR_UNREADABLE_CONFIDENCE);
    const parsed = unreadableOcr ? null : parseSingleLine(trimmed, normalizationService);

    if (parsed !== null) {
      observations.push({
        ...parsed,
        verificationStatus: 'UNVERIFIED',
        provenance: {
          source: line.source,
          confidence: line.source === 'OCR' ? (line.confidence ?? null) : null,
          page: line.page,
          reviewFlags: reviewFlagsFor(parsed, line),
        },
      });
      continue;
    }

    skippedLinesCount += 1;
    const reason = classifyUnmatchedLine(line);
    if (reason !== null) {
      if (unmatchedLines.length < MAX_UNMATCHED_LINES) {
        unmatchedLines.push({
          text: trimmed.slice(0, MAX_UNMATCHED_LINE_LENGTH),
          page: line.page,
          reason,
        });
      } else {
        droppedUnmatchedCount += 1;
      }
    }
  }

  if (observations.length === 0) {
    warnings.push(
      'No known CBC test rows were automatically matched; please review or enter values manually.',
    );
  }
  if (unmatchedLines.length > 0) {
    warnings.push(
      'Some lines in the report could not be turned into CBC rows. They are listed for you to check; enter any relevant values manually.',
    );
  }
  if (droppedUnmatchedCount > 0) {
    warnings.push(
      `${String(droppedUnmatchedCount)} more unmatched lines were not listed; review the original report.`,
    );
  }

  return { observations, skippedLinesCount, warnings, unmatchedLines };
}

export function parseCbcReportLines(
  lines: readonly string[],
  normalizationService: NormalizationService,
  source: ObservationSource = 'PDF_TEXT',
  linePages?: readonly number[],
): CbcParseResult {
  return parseCbcSourceLines(
    lines.map((text, index) => ({ text, page: linePages?.[index] ?? null, source })),
    normalizationService,
  );
}

export function parseCbcReportText(
  rawText: string,
  normalizationService: NormalizationService,
): CbcParseResult {
  return parseCbcReportLines(rawText.split(/\r?\n/), normalizationService, 'TEXT_PASTE');
}
