import { useId, useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { ObservationReviewRow } from '../../components/report/ObservationReviewRow';
import type {
  ExtractedObservation,
  NormalizedObservation,
  ObservationDraftInput,
  UnmatchedLine,
  VerificationStatus,
} from '../../types/api';
import { validateManualObservationRows } from '../../utils/validation';

export interface ExtractionReviewScreenProps {
  readonly observations: readonly ExtractedObservation[];
  readonly normalized: readonly NormalizedObservation[];
  readonly warnings: readonly string[];
  readonly unmatchedLines?: readonly UnmatchedLine[];
  readonly isBusy: boolean;
  readonly errorMessage: string | null;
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
  readonly onAddManualObservation: (row: ObservationDraftInput) => Promise<boolean>;
  readonly onProceedToAnalysis: () => Promise<void>;
}

function unmatchedReasonLabel(reason: UnmatchedLine['reason']): string {
  switch (reason) {
    case 'LOW_OCR_CONFIDENCE':
      return 'unreadable scan text';
    case 'AMBIGUOUS_CHARACTERS':
      return 'letters mixed into a number, not corrected';
    case 'NOT_RECOGNIZED':
      return 'not a recognized CBC test';
  }
}

export function ExtractionReviewScreen({
  observations,
  normalized,
  warnings,
  unmatchedLines = [],
  isBusy,
  errorMessage,
  onConfirmOrEdit,
  onAddManualObservation,
  onProceedToAnalysis,
}: ExtractionReviewScreenProps): ReactElement {
  const [showAddForm, setShowAddForm] = useState(observations.length === 0);
  const [draft, setDraft] = useState<ObservationDraftInput>({
    rawTestName: '',
    rawValue: '',
    rawUnit: '',
    rawReferenceRange: '',
  });
  const [draftError, setDraftError] = useState<string | null>(null);
  const [confirmingProceed, setConfirmingProceed] = useState(false);
  const addId = useId();
  const proceedGuardRef = useRef<HTMLDivElement>(null);

  const normalizedById = new Map(normalized.map((item) => [item.observationId, item]));
  const unverifiedCount = observations.filter((o) => o.verificationStatus === 'UNVERIFIED').length;
  const excludedCount = observations.filter((o) => o.verificationStatus === 'REJECTED').length;
  const checkedCount = observations.length - unverifiedCount;
  const usableCount = observations.length - unverifiedCount - excludedCount;

  function proceedNow(): void {
    setConfirmingProceed(false);
    void onProceedToAnalysis();
  }

  function handleProceed(): void {
    if (unverifiedCount > 0) {
      // Values the patient has not checked stay "Not Assessed". Say so before continuing, so that
      // nobody discovers it only on the results page.
      setConfirmingProceed(true);
      setTimeout(() => proceedGuardRef.current?.querySelector('button')?.focus(), 0);
      return;
    }
    proceedNow();
  }

  async function handleAddSubmit(event: SyntheticEvent): Promise<void> {
    event.preventDefault();
    if (isBusy) {
      return;
    }
    const check = validateManualObservationRows([draft]);
    if (!check.valid) {
      const firstRowErr = check.rowErrors[0];
      setDraftError(
        firstRowErr?.rawTestName ??
          firstRowErr?.rawValue ??
          check.formError ??
          'Invalid observation.',
      );
      return;
    }
    setDraftError(null);
    const succeeded = await onAddManualObservation(draft);
    if (succeeded) {
      setDraft({ rawTestName: '', rawValue: '', rawUnit: '', rawReferenceRange: '' });
      setShowAddForm(false);
    }
  }

  return (
    <section className="space-y-6 rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-8">
      <div>
        <h1 className="font-[var(--font-heading)] text-2xl font-bold text-[#17251F]">
          Review Extracted CBC Values
        </h1>
        <p className="mt-1.5 text-sm text-[#3C5247]">
          Confirm or correct each extracted value before range comparison. Unconfirmed rows remain{' '}
          <strong>Not Assessed</strong> for your safety.
        </p>
      </div>

      {observations.length > 0 && (
        <p
          role="status"
          className="rounded-xl bg-[#F8FAF8] px-4 py-3 text-sm font-semibold text-[#17251F]"
        >
          {String(checkedCount)} of {String(observations.length)} values checked by you.{' '}
          <span className="font-normal text-[#3C5247]">
            {unverifiedCount > 0
              ? `${String(unverifiedCount)} not checked yet will not be compared to the lab range.`
              : `${String(usableCount)} will be compared to your lab's range.`}
          </span>
        </p>
      )}

      {warnings.length > 0 && (
        <AlertBanner variant="warning" title="Extraction Notice">
          <ul className="list-disc pl-4">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </AlertBanner>
      )}

      {unmatchedLines.length > 0 && (
        <AlertBanner variant="warning" title="Lines Needing Your Attention">
          <p className="mb-2">
            These lines might contain results but were <strong>not</strong> turned into rows. Clario
            does not guess unclear text or digits. Check your original report and use{' '}
            <strong>Add Missing CBC Row</strong> for anything relevant.
          </p>
          <ul className="list-disc space-y-1 pl-4" aria-label="Lines not converted to rows">
            {unmatchedLines.map((line, index) => (
              <li key={`${String(index)}-${line.text}`}>
                <span className="font-mono text-xs">{line.text}</span>
                <span className="ml-2 text-xs">
                  ({unmatchedReasonLabel(line.reason)}
                  {line.page !== null ? `, page ${String(line.page)}` : ''})
                </span>
              </li>
            ))}
          </ul>
        </AlertBanner>
      )}

      {errorMessage !== null && (
        <AlertBanner variant="error" title="Action Failed">
          {errorMessage}
        </AlertBanner>
      )}

      {unverifiedCount > 0 && (
        <AlertBanner variant="info" title="Confirmation Required">
          {String(unverifiedCount)} value(s) are not checked yet. Compare each one with your lab
          report, then choose <strong>Confirm</strong> if it matches or <strong>Edit</strong> to
          correct it.
        </AlertBanner>
      )}

      <h2 className="sr-only">Extracted values to review</h2>
      <div className="space-y-3">
        {observations.map((obs) => (
          <ObservationReviewRow
            key={obs.id}
            observation={obs}
            normalized={normalizedById.get(obs.id)}
            isBusy={isBusy}
            onConfirmOrEdit={onConfirmOrEdit}
          />
        ))}
      </div>

      {showAddForm ? (
        <form
          onSubmit={(e) => {
            void handleAddSubmit(e);
          }}
          className="space-y-3 rounded-xl border border-[#D7F0E2] bg-[#F8FAF8] p-4"
        >
          <h2 className="font-[var(--font-heading)] text-sm font-bold text-[#17251F]">
            Add Missing CBC Observation
          </h2>
          {draftError !== null && (
            <p className="text-sm font-medium text-rose-800" role="alert">
              {draftError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor={`${addId}-name`}
                className="mb-1 block text-xs font-medium text-[#3C5247]"
              >
                Test Name *
              </label>
              <input
                type="text"
                id={`${addId}-name`}
                placeholder="Test name (e.g., MCV)"
                value={draft.rawTestName}
                onChange={(e) => {
                  setDraft({ ...draft, rawTestName: e.target.value });
                }}
                className="w-full rounded-lg border border-[#CBD8D1] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor={`${addId}-value`}
                className="mb-1 block text-xs font-medium text-[#3C5247]"
              >
                Value *
              </label>
              <input
                type="text"
                id={`${addId}-value`}
                placeholder="Value (e.g., 90)"
                value={draft.rawValue}
                onChange={(e) => {
                  setDraft({ ...draft, rawValue: e.target.value });
                }}
                className="w-full rounded-lg border border-[#CBD8D1] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor={`${addId}-unit`}
                className="mb-1 block text-xs font-medium text-[#3C5247]"
              >
                Unit
              </label>
              <input
                type="text"
                id={`${addId}-unit`}
                placeholder="Unit (e.g., fL)"
                value={draft.rawUnit}
                onChange={(e) => {
                  setDraft({ ...draft, rawUnit: e.target.value });
                }}
                className="w-full rounded-lg border border-[#CBD8D1] bg-white px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor={`${addId}-range`}
                className="mb-1 block text-xs font-medium text-[#3C5247]"
              >
                Reference Range
              </label>
              <input
                type="text"
                id={`${addId}-range`}
                placeholder="Range (e.g., 80 - 100)"
                value={draft.rawReferenceRange}
                onChange={(e) => {
                  setDraft({ ...draft, rawReferenceRange: e.target.value });
                }}
                className="w-full rounded-lg border border-[#CBD8D1] bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={isBusy}
              className="rounded-lg bg-[#236B4D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1B543C]"
            >
              Add Observation
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setDraftError(null);
                setShowAddForm(false);
              }}
              className="rounded-lg border border-[#CBD8D1] bg-white px-3.5 py-2 text-xs font-medium text-[#17251F] disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setShowAddForm(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#236B4D] bg-white px-4 py-2 text-sm font-semibold text-[#236B4D] hover:bg-[#D7F0E2]/40"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Missing CBC Row</span>
        </button>
      )}

      {confirmingProceed && unverifiedCount > 0 && (
        <div
          ref={proceedGuardRef}
          role="alertdialog"
          aria-labelledby={`${addId}-guard-title`}
          aria-describedby={`${addId}-guard-text`}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setConfirmingProceed(false);
            }
          }}
          className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"
        >
          <p id={`${addId}-guard-title`} className="font-semibold">
            Continue without checking {String(unverifiedCount)} value(s)?
          </p>
          <p id={`${addId}-guard-text`}>
            Values you have not checked will show as Not Assessed and will not be compared to the
            lab range. Clario never treats unchecked text as correct.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirmingProceed(false);
              }}
              className="min-h-9 rounded-lg bg-[#236B4D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1B543C]"
            >
              Go back and check values
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={proceedNow}
              className="min-h-9 rounded-lg border border-[#CBD8D1] bg-white px-3.5 py-2 text-xs font-semibold text-[#17251F] disabled:opacity-50"
            >
              Continue anyway
            </button>
          </div>
        </div>
      )}

      <div className="flex justify-end border-t border-[#E8F1EC] pt-4">
        <button
          type="button"
          disabled={isBusy || observations.length === 0}
          onClick={handleProceed}
          className="inline-flex items-center gap-2 rounded-xl bg-[#236B4D] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1B543C] disabled:opacity-50"
        >
          <span>Run Analysis & Explanations</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}
