import { useState, type ReactElement } from 'react';
import { Check, Pencil, XCircle } from 'lucide-react';
import type {
  ExtractedObservation,
  NormalizedObservation,
  VerificationStatus,
} from '../../types/api';

export interface ObservationReviewRowProps {
  readonly observation: ExtractedObservation;
  readonly normalized: NormalizedObservation | undefined;
  readonly isBusy: boolean;
  readonly onConfirmOrEdit: (
    observationId: string,
    patch: {
      rawTestName?: string;
      rawValue?: string | number | null;
      rawUnit?: string | null;
      rawReferenceRange?: string | null;
      verificationStatus: Exclude<VerificationStatus, 'UNVERIFIED'>;
    },
  ) => Promise<boolean>;
}

export function ObservationReviewRow({
  observation,
  normalized,
  isBusy,
  onConfirmOrEdit,
}: ObservationReviewRowProps): ReactElement {
  const [isEditing, setIsEditing] = useState(false);
  const [testName, setTestName] = useState(observation.rawTestName);
  const [value, setValue] = useState(
    observation.rawValue !== null ? String(observation.rawValue) : '',
  );
  const [unit, setUnit] = useState(observation.rawUnit ?? '');
  const [range, setRange] = useState(observation.rawReferenceRange ?? '');

  const isVerified =
    observation.verificationStatus === 'CONFIRMED' ||
    observation.verificationStatus === 'CORRECTED';

  return (
    <div className="rounded-xl border border-[#D7F0E2] bg-white p-4 shadow-2xs">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-[var(--font-heading)] text-base font-semibold text-[#17251F]">
              {observation.rawTestName}
            </h3>
            {normalized?.canonicalConceptCode !== null &&
              normalized?.canonicalConceptCode !== undefined && (
                <span className="rounded-md bg-[#F8FAF8] px-2 py-0.5 text-xs font-medium text-[#236B4D] ring-1 ring-[#D7F0E2]">
                  {normalized.canonicalConceptCode}
                </span>
              )}
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isVerified
                  ? 'bg-[#D7F0E2] text-[#236B4D]'
                  : observation.verificationStatus === 'REJECTED'
                    ? 'bg-slate-200 text-slate-700'
                    : 'bg-amber-100 text-amber-900'
              }`}
            >
              {observation.verificationStatus}
            </span>
          </div>
          {!isVerified && observation.verificationStatus !== 'REJECTED' && (
            <p className="text-xs font-semibold text-amber-900" role="note">
              {observation.provenance?.source === 'MANUAL' ||
              observation.provenance?.source === 'TEXT_PASTE'
                ? 'Entered by you. Not used for comparison until you confirm it.'
                : 'Extracted automatically and UNVERIFIED. Not used for comparison until you confirm it against your report.'}
            </p>
          )}
          {isVerified && (
            <p className="text-xs text-[#3C5247]">
              {observation.provenance?.source === 'MANUAL' ||
              observation.provenance?.source === 'TEXT_PASTE'
                ? 'Entered by you (not checked against a lab report).'
                : 'Extracted from your report, confirmed by you.'}
            </p>
          )}
          {observation.provenance?.source === 'OCR' && (
            <p className="text-xs text-[#3C5247]">
              Read by OCR
              {observation.provenance.page !== null
                ? ` from page ${String(observation.provenance.page)}`
                : ''}
              {observation.provenance.confidence !== null
                ? ` (${String(Math.round(observation.provenance.confidence))}% confidence)`
                : ''}
              . Compare with your original report.
            </p>
          )}
          {observation.provenance !== undefined &&
            observation.provenance.reviewFlags
              .filter((flag) => flag === 'LOW_OCR_CONFIDENCE' || flag === 'AMBIGUOUS_CHARACTERS')
              .map((flag) => (
                <p key={flag} className="text-xs font-semibold text-amber-800" role="note">
                  {flag === 'LOW_OCR_CONFIDENCE'
                    ? 'Low OCR confidence: double-check this row.'
                    : 'Unclear characters: the value may be misread. Please check it.'}
                </p>
              ))}
          <p className="text-sm text-[#3C5247]">
            Value:{' '}
            <strong className="text-[#17251F]">
              {observation.rawValue !== null ? String(observation.rawValue) : '—'}
            </strong>{' '}
            {observation.rawUnit ?? ''} • Reference Range:{' '}
            <strong className="text-[#17251F]">
              {observation.rawReferenceRange ?? 'Not supplied'}
            </strong>
          </p>
        </div>

        {!isEditing && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                void onConfirmOrEdit(observation.id, { verificationStatus: 'CONFIRMED' });
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-[#236B4D] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1B543C] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Confirm</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setTestName(observation.rawTestName);
                setValue(observation.rawValue !== null ? String(observation.rawValue) : '');
                setUnit(observation.rawUnit ?? '');
                setRange(observation.rawReferenceRange ?? '');
                setIsEditing(true);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-[#CBD8D1] bg-white px-3 py-1.5 text-xs font-semibold text-[#17251F] transition hover:bg-[#F8FAF8] disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                void onConfirmOrEdit(observation.id, { verificationStatus: 'REJECTED' });
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exclude</span>
            </button>
          </div>
        )}
      </div>

      {isEditing && (
        <form
          className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E6EFEA] pt-4 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            void onConfirmOrEdit(observation.id, {
              rawTestName: testName.trim(),
              rawValue: value.trim(),
              rawUnit: unit.trim().length > 0 ? unit.trim() : null,
              rawReferenceRange: range.trim().length > 0 ? range.trim() : null,
              verificationStatus: 'CORRECTED',
            }).then((succeeded) => {
              if (succeeded) {
                setIsEditing(false);
              }
            });
          }}
        >
          <div>
            <span className="mb-1 block text-xs font-medium text-[#3C5247]">Test Name</span>
            <input
              type="text"
              aria-label={`Edit test name for ${observation.rawTestName}`}
              value={testName}
              onChange={(e) => {
                setTestName(e.target.value);
              }}
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs font-medium text-[#3C5247]">Value</span>
            <input
              type="text"
              aria-label={`Edit result value for ${observation.rawTestName}`}
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
              }}
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs font-medium text-[#3C5247]">Unit</span>
            <input
              type="text"
              aria-label={`Edit unit for ${observation.rawTestName}`}
              value={unit}
              onChange={(e) => {
                setUnit(e.target.value);
              }}
              placeholder="Unit"
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <span className="mb-1 block text-xs font-medium text-[#3C5247]">Reference Range</span>
            <input
              type="text"
              aria-label={`Edit reference range for ${observation.rawTestName}`}
              value={range}
              onChange={(e) => {
                setRange(e.target.value);
              }}
              placeholder="Reference range"
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="flex gap-2 sm:col-span-2 lg:col-span-4">
            <button
              type="submit"
              disabled={isBusy || testName.trim().length === 0 || value.trim().length === 0}
              className="rounded-lg bg-[#236B4D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1B543C] disabled:opacity-50"
            >
              Save Correction
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setTestName(observation.rawTestName);
                setValue(observation.rawValue !== null ? String(observation.rawValue) : '');
                setUnit(observation.rawUnit ?? '');
                setRange(observation.rawReferenceRange ?? '');
                setIsEditing(false);
              }}
              className="rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-xs font-medium text-[#17251F] disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
