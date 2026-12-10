import { useId, useRef, useState, type ReactElement } from 'react';
import { Check, CircleCheck, CircleDashed, Pencil, XCircle } from 'lucide-react';
import type {
  ExtractedObservation,
  NormalizedObservation,
  VerificationStatus,
} from '../../types/api';
import { verificationLabel } from '../../utils/patientLabels';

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
  const [announcement, setAnnouncement] = useState('');
  const idBase = useId();
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const [testName, setTestName] = useState(observation.rawTestName);
  const [value, setValue] = useState(
    observation.rawValue !== null ? String(observation.rawValue) : '',
  );
  const [unit, setUnit] = useState(observation.rawUnit ?? '');
  const [range, setRange] = useState(observation.rawReferenceRange ?? '');

  const isVerified =
    observation.verificationStatus === 'CONFIRMED' ||
    observation.verificationStatus === 'CORRECTED';
  const statusLabel = verificationLabel(observation.verificationStatus);
  const StatusIcon =
    statusLabel.tone === 'verified'
      ? CircleCheck
      : statusLabel.tone === 'excluded'
        ? XCircle
        : CircleDashed;

  async function applyStatus(
    patch: Parameters<ObservationReviewRowProps['onConfirmOrEdit']>[1],
  ): Promise<boolean> {
    const succeeded = await onConfirmOrEdit(observation.id, patch);
    setAnnouncement(
      succeeded
        ? `${observation.rawTestName} ${verificationLabel(patch.verificationStatus).announcement}.`
        : `${observation.rawTestName} could not be saved. Please try again.`,
    );
    return succeeded;
  }

  return (
    <div className="rounded-xl border border-[#D7F0E2] bg-white p-4 shadow-2xs">
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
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
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                isVerified
                  ? 'bg-[#D7F0E2] text-[#236B4D]'
                  : observation.verificationStatus === 'REJECTED'
                    ? 'bg-slate-200 text-slate-700'
                    : 'bg-amber-100 text-amber-900'
              }`}
            >
              <StatusIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{statusLabel.text}</span>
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
              aria-label={`Confirm ${observation.rawTestName} value`}
              onClick={() => {
                void applyStatus({ verificationStatus: 'CONFIRMED' });
              }}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#236B4D] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[#1B543C] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Confirm</span>
            </button>
            <button
              ref={editButtonRef}
              type="button"
              disabled={isBusy}
              aria-label={`Edit ${observation.rawTestName} value`}
              onClick={() => {
                setTestName(observation.rawTestName);
                setValue(observation.rawValue !== null ? String(observation.rawValue) : '');
                setUnit(observation.rawUnit ?? '');
                setRange(observation.rawReferenceRange ?? '');
                setIsEditing(true);
              }}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#CBD8D1] bg-white px-3 py-1.5 text-xs font-semibold text-[#17251F] transition hover:bg-[#F8FAF8] disabled:opacity-50"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              aria-label={`Exclude ${observation.rawTestName} from the analysis`}
              onClick={() => {
                void applyStatus({ verificationStatus: 'REJECTED' });
              }}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Exclude</span>
            </button>
          </div>
        )}
      </div>

      {isEditing && (
        <form
          aria-label={`Edit ${observation.rawTestName}`}
          className="mt-4 grid grid-cols-1 gap-3 border-t border-[#E6EFEA] pt-4 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            void applyStatus({
              rawTestName: testName.trim(),
              rawValue: value.trim(),
              rawUnit: unit.trim().length > 0 ? unit.trim() : null,
              rawReferenceRange: range.trim().length > 0 ? range.trim() : null,
              verificationStatus: 'CORRECTED',
            }).then((succeeded) => {
              if (succeeded) {
                setIsEditing(false);
                // The Edit button is mounted again after this render; return keyboard focus to it.
                setTimeout(() => editButtonRef.current?.focus(), 0);
              }
            });
          }}
        >
          <div>
            <label
              htmlFor={`${idBase}-name`}
              className="mb-1 block text-xs font-medium text-[#3C5247]"
            >
              Test Name
            </label>
            <input
              id={`${idBase}-name`}
              type="text"
              value={testName}
              onChange={(e) => {
                setTestName(e.target.value);
              }}
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`${idBase}-value`}
              className="mb-1 block text-xs font-medium text-[#3C5247]"
            >
              Value
            </label>
            <input
              id={`${idBase}-value`}
              type="text"
              autoFocus
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
              }}
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`${idBase}-unit`}
              className="mb-1 block text-xs font-medium text-[#3C5247]"
            >
              Unit
            </label>
            <input
              id={`${idBase}-unit`}
              type="text"
              value={unit}
              onChange={(e) => {
                setUnit(e.target.value);
              }}
              placeholder="Unit"
              className="w-full rounded-lg border border-[#CBD8D1] px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`${idBase}-range`}
              className="mb-1 block text-xs font-medium text-[#3C5247]"
            >
              Reference Range
            </label>
            <input
              id={`${idBase}-range`}
              type="text"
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
