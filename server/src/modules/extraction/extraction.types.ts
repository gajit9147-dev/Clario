export type VerificationStatus = 'UNVERIFIED' | 'CONFIRMED' | 'CORRECTED' | 'REJECTED';

export interface ExtractedObservation {
  readonly id: string;
  readonly rawTestName: string;
  readonly rawValue: string | number | null;
  readonly rawUnit: string | null;
  readonly rawReferenceRange: string | null;
  readonly verificationStatus: VerificationStatus;
  readonly confirmedAt: string | null;
}

export interface ExtractedObservationInput {
  readonly rawTestName: string;
  readonly rawValue: string | number | null;
  readonly rawUnit?: string | null;
  readonly rawReferenceRange?: string | null;
  readonly verificationStatus?: VerificationStatus;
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
