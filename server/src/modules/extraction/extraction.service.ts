import crypto from 'node:crypto';
import type {
  ExtractedObservation,
  ExtractedObservationInput,
  ObservationConfirmationPatch,
} from './extraction.types.js';

export function buildExtractedObservation(input: ExtractedObservationInput): ExtractedObservation {
  const status = input.verificationStatus ?? 'UNVERIFIED';
  const confirmed = status === 'CONFIRMED' || status === 'CORRECTED';
  return {
    id: crypto.randomUUID(),
    rawTestName: input.rawTestName.trim(),
    rawValue: typeof input.rawValue === 'string' ? input.rawValue.trim() : input.rawValue,
    rawUnit: input.rawUnit !== undefined && input.rawUnit !== null ? input.rawUnit.trim() : null,
    rawReferenceRange:
      input.rawReferenceRange !== undefined && input.rawReferenceRange !== null
        ? input.rawReferenceRange.trim()
        : null,
    verificationStatus: status,
    confirmedAt: confirmed ? new Date().toISOString() : null,
  };
}

export function applyObservationConfirmation(
  existing: ExtractedObservation,
  patch: ObservationConfirmationPatch,
): ExtractedObservation {
  const nowIso = new Date().toISOString();
  const isConfirmed =
    patch.verificationStatus === 'CONFIRMED' || patch.verificationStatus === 'CORRECTED';

  return {
    id: existing.id,
    rawTestName: patch.rawTestName !== undefined ? patch.rawTestName.trim() : existing.rawTestName,
    rawValue:
      patch.rawValue !== undefined
        ? typeof patch.rawValue === 'string'
          ? patch.rawValue.trim()
          : patch.rawValue
        : existing.rawValue,
    rawUnit:
      patch.rawUnit !== undefined
        ? patch.rawUnit !== null
          ? patch.rawUnit.trim()
          : null
        : existing.rawUnit,
    rawReferenceRange:
      patch.rawReferenceRange !== undefined
        ? patch.rawReferenceRange !== null
          ? patch.rawReferenceRange.trim()
          : null
        : existing.rawReferenceRange,
    verificationStatus: patch.verificationStatus,
    confirmedAt: isConfirmed ? nowIso : null,
  };
}
