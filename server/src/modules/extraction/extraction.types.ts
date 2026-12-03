export type VerificationStatus = 'UNVERIFIED' | 'CONFIRMED' | 'CORRECTED' | 'REJECTED';

export type ObservationSource = 'MANUAL' | 'TEXT_PASTE' | 'PDF_TEXT' | 'OCR';

export type ObservationReviewFlag =
  'LOW_OCR_CONFIDENCE' | 'AMBIGUOUS_CHARACTERS' | 'MISSING_UNIT' | 'MISSING_REFERENCE_RANGE';

export interface ObservationProvenance {
  readonly source: ObservationSource;
  /** OCR line confidence from 0 to 100, or null when the source has no confidence score. */
  readonly confidence: number | null;
  /** 1-based page number for PDF sources, otherwise null. */
  readonly page: number | null;
  readonly reviewFlags: readonly ObservationReviewFlag[];
}

export interface ExtractedObservation {
  readonly id: string;
  readonly rawTestName: string;
  readonly rawValue: string | number | null;
  readonly rawUnit: string | null;
  readonly rawReferenceRange: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly confirmedAt: string | null;
  readonly provenance?: ObservationProvenance;
}

export interface ExtractedObservationInput {
  readonly rawTestName: string;
  readonly rawValue: string | number | null;
  readonly rawUnit?: string | null;
  readonly rawReferenceRange?: string | null;
  readonly verificationStatus?: VerificationStatus;
  readonly provenance?: ObservationProvenance;
}

export interface ObservationConfirmationPatch {
  readonly rawTestName?: string;
  readonly rawValue?: string | number | null;
  readonly rawUnit?: string | null;
  readonly rawReferenceRange?: string | null;
  readonly verificationStatus: 'CONFIRMED' | 'CORRECTED' | 'REJECTED';
}

export function isObservationVerified(status: VerificationStatus): boolean {
  return status === 'CONFIRMED' || status === 'CORRECTED';
}
