import type { ParsedRangeBounds } from './analysis.types.js';

const STRICT_NUMERIC_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

const BOUNDED_RANGE_PATTERN =
  /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*(?:-|–|—)\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*$/;

const ONE_SIDED_RANGE_PATTERN = /^\s*(<=|>=|<|>|≤|≥)\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*$/;

export type RangeParseOutcome =
  | { readonly ok: true; readonly bounds: ParsedRangeBounds }
  | { readonly ok: false; readonly reason: string };

export function parseStrictFiniteNumber(rawValue: string | number | null): number | null {
  if (rawValue === null) {
    return null;
  }
  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue) ? rawValue : null;
  }
  const trimmed = rawValue.trim();
  if (trimmed.length === 0 || !STRICT_NUMERIC_PATTERN.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseReferenceRange(rawRangeText: string | null): RangeParseOutcome {
  if (rawRangeText === null || rawRangeText.trim().length === 0) {
    return { ok: false, reason: 'Reference range is missing' };
  }

  const boundedMatch = BOUNDED_RANGE_PATTERN.exec(rawRangeText);
  if (boundedMatch !== null) {
    const rawLower = boundedMatch[1];
    const rawUpper = boundedMatch[2];
    if (rawLower === undefined || rawUpper === undefined) {
      return { ok: false, reason: 'Unsupported reference range format' };
    }

    const lower = Number(rawLower);
    const upper = Number(rawUpper);
    if (!Number.isFinite(lower) || !Number.isFinite(upper)) {
      return { ok: false, reason: 'Reference range bounds must be finite numbers' };
    }
    if (lower > upper) {
      return {
        ok: false,
        reason: `Reference range lower bound (${String(lower)}) exceeds upper bound (${String(upper)})`,
      };
    }

    return {
      ok: true,
      bounds: {
        kind: 'BOUNDED',
        lowerBound: lower,
        lowerInclusive: true,
        upperBound: upper,
        upperInclusive: true,
      },
    };
  }

  const oneSidedMatch = ONE_SIDED_RANGE_PATTERN.exec(rawRangeText);
  if (oneSidedMatch !== null) {
    const operator = oneSidedMatch[1];
    const rawThreshold = oneSidedMatch[2];
    if (operator === undefined || rawThreshold === undefined) {
      return { ok: false, reason: 'Unsupported reference range format' };
    }

    const threshold = Number(rawThreshold);
    if (!Number.isFinite(threshold)) {
      return { ok: false, reason: 'Reference range bound must be a finite number' };
    }

    switch (operator) {
      case '<':
        return {
          ok: true,
          bounds: {
            kind: 'LESS_THAN',
            lowerBound: null,
            lowerInclusive: false,
            upperBound: threshold,
            upperInclusive: false,
          },
        };
      case '<=':
      case '≤':
        return {
          ok: true,
          bounds: {
            kind: 'LESS_THAN_OR_EQUAL',
            lowerBound: null,
            lowerInclusive: false,
            upperBound: threshold,
            upperInclusive: true,
          },
        };
      case '>':
        return {
          ok: true,
          bounds: {
            kind: 'GREATER_THAN',
            lowerBound: threshold,
            lowerInclusive: false,
            upperBound: null,
            upperInclusive: false,
          },
        };
      case '>=':
      case '≥':
        return {
          ok: true,
          bounds: {
            kind: 'GREATER_THAN_OR_EQUAL',
            lowerBound: threshold,
            lowerInclusive: true,
            upperBound: null,
            upperInclusive: false,
          },
        };
      default:
        return { ok: false, reason: 'Unsupported reference range operator' };
    }
  }

  return { ok: false, reason: 'Unsupported reference range format' };
}
