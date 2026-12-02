import type { ComparisonStatus, ParsedRangeBounds } from '../analysis/index.js';

const PII_PATTERNS: ReadonlyArray<{ readonly pattern: RegExp; readonly replacement: string }> = [
  {
    pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
    replacement: '[REDACTED_EMAIL]',
  },
  {
    pattern: /\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}\b/g,
    replacement: '[REDACTED_PHONE]',
  },
  {
    pattern: /\b\d{3}-\d{2}-\d{4}\b/g,
    replacement: '[REDACTED_ID]',
  },
  {
    pattern: /\b(?:patient\s*name|name|mrn|dob|date\s*of\s*birth|address|phone)\s*:\s*[^\r\n,;]+/gi,
    replacement: '[REDACTED_PATIENT_FIELD]',
  },
];

const SAFE_LOG_KEYS = new Set([
  'requestid',
  'method',
  'path',
  'statuscode',
  'durationms',
  'environment',
  'service',
  'errorcode',
  'sessionid',
  'observationcount',
  'groundingstatus',
  'promptversion',
  'totalpages',
  'skippedlinescount',
]);

const SAFE_CONCEPT_CODE_PATTERN = /^[A-Z0-9_-]{1,20}$/;
const SAFE_UNIT_PATTERN = /^[A-Za-z0-9%^/*._-]{1,20}$/;

export function redactPiiText(input: string): string {
  let sanitized = input;
  for (const { pattern, replacement } of PII_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

function sanitizeNestedLogValue(
  keyLower: string,
  value: unknown,
  seen: WeakSet<object>,
  depth: number,
): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'string') {
    return SAFE_LOG_KEYS.has(keyLower) ? redactPiiText(value) : '[REDACTED]';
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return SAFE_LOG_KEYS.has(keyLower) ? value : '[REDACTED]';
  }

  if (typeof value !== 'object' || depth >= 5) {
    return '[REDACTED]';
  }

  if (seen.has(value)) {
    return '[REDACTED_CYCLE]';
  }
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeNestedLogValue('', item, seen, depth + 1));
  }

  const out: Record<string, unknown> = {};
  for (const [nestedKey, nestedVal] of Object.entries(value as Record<string, unknown>)) {
    const nestedLower = nestedKey.toLowerCase();
    if (nestedVal !== null && typeof nestedVal === 'object') {
      out[nestedKey] = sanitizeNestedLogValue(nestedLower, nestedVal, seen, depth + 1);
    } else if (SAFE_LOG_KEYS.has(nestedLower)) {
      out[nestedKey] = sanitizeNestedLogValue(nestedLower, nestedVal, seen, depth + 1);
    } else {
      out[nestedKey] = '[REDACTED]';
    }
  }
  return out;
}

export function sanitizeForSafeLogging(metadata: Record<string, unknown>): Record<string, unknown> {
  const seen = new WeakSet();
  seen.add(metadata);

  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    const keyLower = key.toLowerCase();
    if (value !== null && typeof value === 'object') {
      safe[key] = sanitizeNestedLogValue(keyLower, value, seen, 1);
    } else if (SAFE_LOG_KEYS.has(keyLower)) {
      safe[key] = sanitizeNestedLogValue(keyLower, value, seen, 1);
    } else {
      safe[key] = '[REDACTED]';
    }
  }
  return safe;
}

export interface AllowlistedAiObservationInput {
  readonly conceptCode: string;
  readonly medicalName: string;
  readonly comparisonStatus: ComparisonStatus;
  readonly parsedNumericValue: number | null;
  readonly normalizedUnit: string | null;
  readonly parsedRangeBounds: ParsedRangeBounds | null;
}

export interface AllowlistedAiObservationPayload {
  readonly conceptCode: string;
  readonly medicalName: string;
  readonly comparisonStatus: ComparisonStatus;
  readonly parsedNumericValue: number | null;
  readonly normalizedUnit: string | null;
  readonly suppliedRangeSummary: string | null;
}

function formatVerifiedRangeSummary(bounds: ParsedRangeBounds | null): string | null {
  if (bounds === null) {
    return null;
  }

  switch (bounds.kind) {
    case 'BOUNDED':
      if (bounds.lowerBound !== null && bounds.upperBound !== null) {
        return `${String(bounds.lowerBound)} - ${String(bounds.upperBound)}`;
      }
      return null;
    case 'LESS_THAN':
      return bounds.upperBound !== null ? `< ${String(bounds.upperBound)}` : null;
    case 'LESS_THAN_OR_EQUAL':
      return bounds.upperBound !== null ? `<= ${String(bounds.upperBound)}` : null;
    case 'GREATER_THAN':
      return bounds.lowerBound !== null ? `> ${String(bounds.lowerBound)}` : null;
    case 'GREATER_THAN_OR_EQUAL':
      return bounds.lowerBound !== null ? `>= ${String(bounds.lowerBound)}` : null;
  }
}

export function buildAllowlistedAiObservationPayload(
  input: AllowlistedAiObservationInput,
): AllowlistedAiObservationPayload {
  const trimmedCode = input.conceptCode.trim().toUpperCase();
  if (!SAFE_CONCEPT_CODE_PATTERN.test(trimmedCode)) {
    throw new Error('Invalid canonical conceptCode for AI payload');
  }

  const trimmedName = input.medicalName.trim();
  const safeUnit =
    input.normalizedUnit !== null && SAFE_UNIT_PATTERN.test(input.normalizedUnit.trim())
      ? input.normalizedUnit.trim()
      : null;

  const safeValue =
    input.parsedNumericValue !== null && Number.isFinite(input.parsedNumericValue)
      ? input.parsedNumericValue
      : null;

  return {
    conceptCode: trimmedCode,
    medicalName: trimmedName,
    comparisonStatus: input.comparisonStatus,
    parsedNumericValue: safeValue,
    normalizedUnit: safeUnit,
    suppliedRangeSummary: formatVerifiedRangeSummary(input.parsedRangeBounds),
  };
}
