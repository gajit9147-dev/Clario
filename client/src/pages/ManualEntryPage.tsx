import { useState, type ReactElement, type SyntheticEvent } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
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
  const [formError, setFormError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<Readonly<Record<number, RowValidationErrors>>>({});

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
  }

  function handleSubmit(event: SyntheticEvent): void {
    event.preventDefault();
    const validation = validateManualObservationRows(rows);
    if (!validation.valid) {
      setFormError(validation.formError);
      setRowErrors(validation.rowErrors);
      return;
    }
    setFormError(null);
    setRowErrors({});
    void onSubmitRows(rows);
  }

  const displayError = formError ?? serverError;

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

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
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
            <span>{isSubmitting ? 'Submitting...' : 'Analyze & Explain'}</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </section>
  );
}
