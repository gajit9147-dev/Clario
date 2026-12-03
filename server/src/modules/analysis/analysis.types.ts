import type { ObservationProvenance, VerificationStatus } from '../extraction/index.js';

export type ComparisonStatus = 'BELOW_RANGE' | 'WITHIN_RANGE' | 'ABOVE_RANGE' | 'NOT_ASSESSED';

export type RangeKind =
  'BOUNDED' | 'LESS_THAN' | 'LESS_THAN_OR_EQUAL' | 'GREATER_THAN' | 'GREATER_THAN_OR_EQUAL';

export type ValueSourceKind = 'USER_ENTERED' | 'PDF_TEXT_EXTRACTED' | 'OCR_EXTRACTED' | 'UNKNOWN';

export interface ParsedRangeBounds {
  readonly kind: RangeKind;
  readonly lowerBound: number | null;
  readonly lowerInclusive: boolean;
  readonly upperBound: number | null;
  readonly upperInclusive: boolean;
}

export interface AnalysisObservationInput {
  readonly id?: string;
  readonly observationId?: string;
  readonly rawTestName: string;
  readonly rawValue: string | number | null;
  readonly rawUnit: string | null;
  readonly rawReferenceRange: string | null;
  readonly rawReferenceRangeUnit?: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly provenance?: ObservationProvenance;
}

export interface AnalysisResult {
  readonly observationId?: string;
  readonly canonicalConceptCode: string | null;
  readonly medicalName: string | null;
  readonly originalValue: string | number | null;
  readonly originalUnit: string | null;
  readonly parsedNumericValue: number | null;
  readonly normalizedUnit: string | null;
  readonly originalReferenceRangeText: string | null;
  readonly parsedRangeBounds: ParsedRangeBounds | null;
  readonly comparisonStatus: ComparisonStatus;
  readonly assessmentReason: string;
  readonly verificationStatus: VerificationStatus;
  readonly valueSource: ValueSourceKind;
  readonly valueSourceLabel: string;
}
