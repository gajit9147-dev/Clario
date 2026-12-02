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

export function redactPiiText(input: string): string {
  let sanitized = input;
  for (const { pattern, replacement } of PII_PATTERNS) {
    sanitized = sanitized.replace(pattern, replacement);
  }
  return sanitized;
}

export function sanitizeForSafeLogging(metadata: Record<string, unknown>): Record<string, unknown> {
  const forbiddenKeys = new Set([
    'patientname',
    'name',
    'phone',
    'email',
    'address',
    'dob',
    'mrn',
    'rawtext',
    'apikey',
    'authorization',
    'observations',
    'reporttext',
  ]);

  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (forbiddenKeys.has(key.toLowerCase())) {
      safe[key] = '[REDACTED]';
      continue;
    }
    if (typeof value === 'string') {
      safe[key] = redactPiiText(value);
      continue;
    }
    safe[key] = value;
  }
  return safe;
}

export interface SafeObservationInput {
  readonly conceptCode: string;
  readonly medicalName: string;
  readonly comparisonStatus: string;
  readonly parsedNumericValue: number | null;
  readonly normalizedUnit: string | null;
  readonly originalReferenceRangeText: string | null;
}

export function buildMinimizedAiObservationPayload(
  input: SafeObservationInput,
): SafeObservationInput {
  return {
    conceptCode: input.conceptCode,
    medicalName: redactPiiText(input.medicalName),
    comparisonStatus: input.comparisonStatus,
    parsedNumericValue: input.parsedNumericValue,
    normalizedUnit: input.normalizedUnit !== null ? redactPiiText(input.normalizedUnit) : null,
    originalReferenceRangeText:
      input.originalReferenceRangeText !== null
        ? redactPiiText(input.originalReferenceRangeText)
        : null,
  };
}
