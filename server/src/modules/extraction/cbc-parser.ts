import type { NormalizationService } from '../normalization/index.js';
import { resolveVerifiedUnit } from '../normalization/index.js';
import type { ExtractedObservationInput } from './extraction.types.js';

export interface CbcParseResult {
  readonly observations: readonly ExtractedObservationInput[];
  readonly skippedLinesCount: number;
  readonly warnings: readonly string[];
}

const VALUE_AND_RANGE_LINE_PATTERN =
  /^([A-Za-z][A-Za-z0-9\s()/%-]{1,60}?)(?:\s*[:|]\s*|\s{2,}|\t|\s+(?=[+-]?(?:\d+\.?\d*|\.\d+)(?:\s|$)))([+-]?(?:\d+\.?\d*|\.\d+)|[A-Za-z]+)(?:\s+([A-Za-z0-9%^/*._-]+))?(?:\s+(?:\(([^)]+)\)|((?:<=|>=|<|>|≤|≥)\s*[+-]?(?:\d+\.?\d*|\.\d+)|[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:-|–|—)\s*[+-]?(?:\d+\.?\d*|\.\d+))))?\s*$/;

const TRAILING_RANGE_PATTERN =
  /\s*(?:\(([^)]+)\)|((?:<=|>=|<|>|≤|≥)\s*[+-]?(?:\d+\.?\d*|\.\d+)|[+-]?(?:\d+\.?\d*|\.\d+)\s*(?:-|–|—)\s*[+-]?(?:\d+\.?\d*|\.\d+)))\s*$/;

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
  if (candidateRange !== undefined && candidateRange.trim().length > 0) {
    return {
      unit:
        candidateUnit !== undefined && candidateUnit.trim().length > 0
          ? candidateUnit.trim()
          : null,
      range: candidateRange.trim(),
    };
  }
  if (candidateUnit === undefined || candidateUnit.trim().length === 0) {
    return { unit: null, range: null };
  }
  const trimmed = candidateUnit.trim();
  if (resolveVerifiedUnit(trimmed) !== null) {
    return { unit: trimmed, range: null };
  }
  return { unit: trimmed, range: null };
}

function parseSingleLine(
  rawLine: string,
  normalizationService: NormalizationService,
): ExtractedObservationInput | null {
  const trimmed = rawLine.trim().replace(/\s*\|\s*/g, '  ');
  if (trimmed.length === 0) {
    return null;
  }

  let workingLine = trimmed;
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

export function parseCbcReportLines(
  lines: readonly string[],
  normalizationService: NormalizationService,
): CbcParseResult {
  const observations: ExtractedObservationInput[] = [];
  const warnings: string[] = [];
  let skippedLinesCount = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const parsed = parseSingleLine(trimmed, normalizationService);
    if (parsed !== null) {
      observations.push(parsed);
    } else {
      skippedLinesCount += 1;
    }
  }

  if (observations.length === 0) {
    warnings.push(
      'No known CBC test rows were automatically matched; please review or enter values manually.',
    );
  }

  return {
    observations,
    skippedLinesCount,
    warnings,
  };
}

export function parseCbcReportText(
  rawText: string,
  normalizationService: NormalizationService,
): CbcParseResult {
  const lines = rawText.split(/\r?\n/);
  return parseCbcReportLines(lines, normalizationService);
}
