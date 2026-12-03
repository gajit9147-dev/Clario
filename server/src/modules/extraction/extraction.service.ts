import crypto from 'node:crypto';
import { BadRequestError } from '../../utils/errors.js';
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
    ...(input.provenance !== undefined ? { provenance: input.provenance } : {}),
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
    ...(existing.provenance !== undefined ? { provenance: existing.provenance } : {}),
  };
}

function sameText(a: string | null, b: string | null): boolean {
  return (a ?? '').trim() === (b ?? '').trim();
}

/**
 * Server-side rules for a user review action. A review may confirm values exactly as extracted,
 * or correct them. It cannot silently change values while claiming plain confirmation, and it
 * cannot confirm or correct an observation that has no value.
 */
export function assertValidConfirmationPatch(
  existing: ExtractedObservation,
  patch: ObservationConfirmationPatch,
): void {
  if (patch.verificationStatus === 'REJECTED') {
    return;
  }

  const next = applyObservationConfirmation(existing, patch);
  const hasValue =
    next.rawValue !== null && (typeof next.rawValue === 'number' || next.rawValue.trim() !== '');
  if (!hasValue) {
    throw new BadRequestError('An observation without a value cannot be confirmed or corrected');
  }

  const changed =
    !sameText(existing.rawTestName, next.rawTestName) ||
    String(existing.rawValue ?? '') !== String(next.rawValue) ||
    !sameText(existing.rawUnit, next.rawUnit) ||
    !sameText(existing.rawReferenceRange, next.rawReferenceRange);

  if (patch.verificationStatus === 'CONFIRMED' && changed) {
    throw new BadRequestError(
      'CONFIRMED cannot change extracted values; submit status CORRECTED with the corrected values',
    );
  }
  if (patch.verificationStatus === 'CORRECTED' && !changed) {
    throw new BadRequestError('CORRECTED requires at least one changed value; use CONFIRMED');
  }
}
