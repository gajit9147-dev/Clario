import { useRef, useState, type ReactElement, type SyntheticEvent } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, Plus } from 'lucide-react';
import { AlertBanner } from '../components/common/AlertBanner';
import { ManualEntryRow } from '../components/report/ManualEntryRow';
import type { ObservationDraftInput } from '../types/api';
import {
  MAX_OBSERVATIONS_PER_SESSION,
  validateManualObservationRows,
  type RowValidationErrors,
} from '../utils/validation';

const CBC_SUGGESTIONS = [
  'Hemoglobin (HGB)',
  'Red Blood Cell Count (RBC)',
  'White Blood Cell Count (WBC)',
  'Platelet Count (PLT)',
  'Hematocrit (HCT)',
  'Mean Corpuscular Volume (MCV)',
  'Mean Corpuscular Hemoglobin (MCH)',
  'Mean Corpuscular Hemoglobin Concentration (MCHC)',
  'Red Cell Distribution Width (RDW)',
];

function createEmptyRow(): ObservationDraftInput {
  return {
    rawTestName: '',
    rawValue: '',
    rawUnit: '',
    rawReferenceRange: '',
  };
}

export interface ManualEntryPageProps {
  readonly isSubmitting: boolean;
  readonly serverError: string | null;
  readonly onSubmitRows: (rows: readonly ObservationDraftInput[]) => Promise<void>;
  readonly onSwitchToUpload: () => void;
}

export function ManualEntryPage({
  isSubmitting,
  serverError,
  onSubmitRows,
  onSwitchToUpload,
}: ManualEntryPageProps): ReactElement {
  const [rows, setRows] = useState<ObservationDraftInput[]>([createEmptyRow()]);
  const [isReviewing, setIsReviewing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Readonly<Record<number, RowValidationErrors>>>({});
  const formRef = useRef<HTMLFormElement>(null);
  const addRowRef = useRef<HTMLButtonElement>(null);

  function handleRowChange(index: number, next: ObservationDraftInput): void {
    setRows((prev) => prev.map((item, idx) => (idx === index ? next : item)));
    setFormError(null);
  }

  function handleAddRow(): void {
    if (rows.length >= MAX_OBSERVATIONS_PER_SESSION) {
      return;
    }
    setRows((prev) => [...prev, createEmptyRow()]);
  }

  function handleRemoveRow(index: number): void {
    if (rows.length <= 1) {
      return;
    }
    setRows((prev) => prev.filter((_, idx) => idx !== index));
    setRowErrors({});
    setFormError(null);
    // The removed row's button disappears with it. Put keyboard focus somewhere stable.
    setTimeout(() => addRowRef.current?.focus(), 0);
  }

  function handleProceedToReview(event: SyntheticEvent): void {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }
    const validation = validateManualObservationRows(rows);
    if (!validation.valid) {
      setFormError(validation.formError);
      setRowErrors(validation.rowErrors);
      // Move focus to the first invalid field so keyboard and screen-reader users land on the problem.
      setTimeout(() => {
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      }, 0);
      return;
    }
    setFormError(null);
    setRowErrors({});
    setIsReviewing(true);
  }

  function handleConfirmAndSubmit(): void {
    if (isSubmitting) {
      return;
    }
    void onSubmitRows(rows);
  }

  const displayError = formError ?? serverError;

  if (isReviewing) {
    return (
      <section className="space-y-6 rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-8">
        <div>
          <h1 className="font-[var(--font-heading)] text-2xl font-bold text-[#17251F]">
            Confirm Your Manual Entries
          </h1>
          <p className="mt-1.5 text-sm text-[#3C5247]">
            Verify that each test name, value, unit, and lab reference range matches your printed
            report before submitting. Missing units or ranges remain blank and will not be invented.
          </p>
        </div>

        {serverError !== null && (
          <AlertBanner variant="error" title="Submission Failed">
            {serverError}
          </AlertBanner>
        )}

        <div className="space-y-3" aria-label="Manual entry confirmation summary">
          {rows.map((row, idx) => {
            const trimmedUnit = row.rawUnit.trim();
            const trimmedRange = row.rawReferenceRange.trim();
            return (
              <div
                key={`${row.rawTestName}-${String(idx)}`}
                className="rounded-xl border border-[#D7F0E2] bg-[#F8FAF8] p-4"
              >
                <p className="font-[var(--font-heading)] text-base font-bold text-[#17251F]">
                  {row.rawTestName.trim()}
                </p>
                <p className="mt-1 text-sm text-[#3C5247]">
                  Value: <strong className="text-[#17251F]">{row.rawValue.trim()}</strong> • Unit:{' '}
                  <strong className="text-[#17251F]">
                    {trimmedUnit.length > 0 ? trimmedUnit : 'Not supplied'}
                  </strong>{' '}
                  • Reference Range:{' '}
                  <strong className="text-[#17251F]">
                    {trimmedRange.length > 0 ? trimmedRange : 'Not supplied'}
                  </strong>
                </p>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              setIsReviewing(false);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#CBD8D1] bg-white px-4 py-2.5 text-sm font-semibold text-[#17251F] hover:bg-[#F8FAF8] disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Edit</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirmAndSubmit}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#236B4D] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1B543C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D] disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            <span>{isSubmitting ? 'Submitting...' : 'Confirm & Submit'}</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6 rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-8">
      <div>
        <h1 className="font-[var(--font-heading)] text-2xl font-bold text-[#17251F]">
          Manual CBC Entry
        </h1>
        <p className="mt-1.5 text-sm text-[#3C5247]">
          Enter the test names, values, units, and reference ranges exactly as printed on your
          laboratory report.
        </p>
      </div>

      <datalist id="clario-cbc-tests">
        {CBC_SUGGESTIONS.map((label) => (
          <option key={label} value={label.replace(/\s*\([^)]+\)$/, '')} />
        ))}
      </datalist>

      {displayError !== null && (
        <AlertBanner variant="error" title="Please Check Your Entry">
          {displayError}
        </AlertBanner>
      )}

      <p className="text-xs text-[#3C5247]">
        Fields marked * are required. Unit and reference range can stay empty if your report does
        not print them.
      </p>

      <form ref={formRef} onSubmit={handleProceedToReview} className="space-y-4" noValidate>
        {rows.map((row, index) => (
          <ManualEntryRow
            key={index}
            index={index}
            row={row}
            errors={rowErrors[index]}
            canRemove={rows.length > 1}
            onChange={handleRowChange}
            onRemove={handleRemoveRow}
          />
        ))}

        <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              ref={addRowRef}
              disabled={rows.length >= MAX_OBSERVATIONS_PER_SESSION || isSubmitting}
              onClick={handleAddRow}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#236B4D] bg-white px-4 py-2 text-sm font-semibold text-[#236B4D] transition hover:bg-[#D7F0E2]/40 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add CBC Row</span>
            </button>

            <button
              type="button"
              onClick={onSwitchToUpload}
              className="text-sm font-semibold text-[#3C5247] underline underline-offset-2 hover:text-[#17251F]"
            >
              Upload a PDF instead
            </button>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#236B4D] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1B543C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#236B4D] disabled:opacity-50"
          >
            <span>Review Entries</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
