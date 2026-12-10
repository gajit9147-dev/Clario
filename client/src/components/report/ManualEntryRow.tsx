import { useId, type ReactElement } from 'react';
import { Trash2 } from 'lucide-react';
import type { ObservationDraftInput } from '../../types/api';
import type { RowValidationErrors } from '../../utils/validation';

export interface ManualEntryRowProps {
  readonly index: number;
  readonly row: ObservationDraftInput;
  readonly errors: RowValidationErrors | undefined;
  readonly canRemove: boolean;
  readonly onChange: (index: number, next: ObservationDraftInput) => void;
  readonly onRemove: (index: number) => void;
}

export function ManualEntryRow({
  index,
  row,
  errors,
  canRemove,
  onChange,
  onRemove,
}: ManualEntryRowProps): ReactElement {
  const baseId = useId();
  const rowNumber = String(index + 1);

  return (
    <fieldset className="rounded-xl border border-[#D7F0E2] bg-white p-4 shadow-2xs">
      <div className="mb-3 flex items-center justify-between">
        <legend className="text-sm font-semibold text-[#17251F]">Observation #{rowNumber}</legend>
        {canRemove && (
          <button
            type="button"
            onClick={() => {
              onRemove(index);
            }}
            aria-label={`Remove observation ${rowNumber}`}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-700 transition hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-700"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Remove</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label
            htmlFor={`${baseId}-name`}
            className="mb-1 block text-xs font-medium text-[#3C5247]"
          >
            CBC Test Name *
          </label>
          <input
            id={`${baseId}-name`}
            type="text"
            list="clario-cbc-tests"
            value={row.rawTestName}
            placeholder="e.g., Hemoglobin"
            onChange={(e) => {
              onChange(index, { ...row, rawTestName: e.target.value });
            }}
            aria-required="true"
            aria-invalid={errors?.rawTestName !== undefined}
            aria-describedby={
              errors?.rawTestName !== undefined ? `${baseId}-name-error` : undefined
            }
            className="w-full rounded-lg border border-[#CBD8D1] bg-[#F8FAF8] px-3 py-2 text-sm text-[#17251F]"
          />
          {errors?.rawTestName !== undefined && (
            <p id={`${baseId}-name-error`} className="mt-1 text-xs text-rose-700" role="alert">
              {errors.rawTestName}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`${baseId}-value`}
            className="mb-1 block text-xs font-medium text-[#3C5247]"
          >
            Result Value *
          </label>
          <input
            id={`${baseId}-value`}
            type="text"
            value={row.rawValue}
            placeholder="e.g., 13.5"
            onChange={(e) => {
              onChange(index, { ...row, rawValue: e.target.value });
            }}
            aria-required="true"
            aria-invalid={errors?.rawValue !== undefined}
            aria-describedby={errors?.rawValue !== undefined ? `${baseId}-value-error` : undefined}
            className="w-full rounded-lg border border-[#CBD8D1] bg-[#F8FAF8] px-3 py-2 text-sm text-[#17251F]"
          />
          {errors?.rawValue !== undefined && (
            <p id={`${baseId}-value-error`} className="mt-1 text-xs text-rose-700" role="alert">
              {errors.rawValue}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`${baseId}-unit`}
            className="mb-1 block text-xs font-medium text-[#3C5247]"
          >
            Unit
          </label>
          <input
            id={`${baseId}-unit`}
            type="text"
            value={row.rawUnit}
            placeholder="e.g., g/dL"
            onChange={(e) => {
              onChange(index, { ...row, rawUnit: e.target.value });
            }}
            aria-invalid={errors?.rawUnit !== undefined}
            aria-describedby={errors?.rawUnit !== undefined ? `${baseId}-unit-error` : undefined}
            className="w-full rounded-lg border border-[#CBD8D1] bg-[#F8FAF8] px-3 py-2 text-sm text-[#17251F]"
          />
          {errors?.rawUnit !== undefined && (
            <p id={`${baseId}-unit-error`} className="mt-1 text-xs text-rose-700" role="alert">
              {errors.rawUnit}
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor={`${baseId}-range`}
            className="mb-1 block text-xs font-medium text-[#3C5247]"
          >
            Lab Reference Range
          </label>
          <input
            id={`${baseId}-range`}
            type="text"
            value={row.rawReferenceRange}
            placeholder="e.g., 12.0 - 16.0"
            onChange={(e) => {
              onChange(index, { ...row, rawReferenceRange: e.target.value });
            }}
            aria-invalid={errors?.rawReferenceRange !== undefined}
            aria-describedby={
              errors?.rawReferenceRange !== undefined ? `${baseId}-range-error` : undefined
            }
            className="w-full rounded-lg border border-[#CBD8D1] bg-[#F8FAF8] px-3 py-2 text-sm text-[#17251F]"
          />
          {errors?.rawReferenceRange !== undefined && (
            <p id={`${baseId}-range-error`} className="mt-1 text-xs text-rose-700" role="alert">
              {errors.rawReferenceRange}
            </p>
          )}
        </div>
      </div>
    </fieldset>
  );
}
