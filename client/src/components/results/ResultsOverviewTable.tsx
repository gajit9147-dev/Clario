import type { ReactElement } from 'react';
import type { AnalysisResult } from '../../types/api';
import { StatusBadge } from '../common/StatusBadge';

export interface ResultsOverviewTableProps {
  readonly results: readonly AnalysisResult[];
  /** Maps an observation to the id of its detailed card, so each row can link to it. */
  readonly cardId: (result: AnalysisResult, index: number) => string;
}

function valueText(result: AnalysisResult): string {
  if (result.originalValue === null || String(result.originalValue).trim().length === 0) {
    return 'Not supplied';
  }
  return `${String(result.originalValue)}${result.originalUnit !== null ? ` ${result.originalUnit}` : ''}`;
}

function rangeText(result: AnalysisResult): string {
  const text = result.originalReferenceRangeText;
  return text !== null && text.trim().length > 0 ? text : 'Not supplied';
}

/**
 * All values on one screen, grouped by what a patient needs to read first: outside the lab range,
 * then within range, then not assessed. Status is always words plus an icon, never colour alone.
 */
export function ResultsOverviewTable({ results, cardId }: ResultsOverviewTableProps): ReactElement {
  const order = { BELOW_RANGE: 0, ABOVE_RANGE: 0, WITHIN_RANGE: 1, NOT_ASSESSED: 2 } as const;
  const rows = results
    .map((result, index) => ({ result, index }))
    .sort(
      (a, b) =>
        order[a.result.comparisonStatus] - order[b.result.comparisonStatus] || a.index - b.index,
    );

  return (
    <div className="overflow-x-auto rounded-xl border border-[#D7F0E2]">
      <table className="w-full min-w-[34rem] border-collapse text-left text-sm">
        <caption className="bg-[#F8FAF8] px-4 py-3 text-left text-sm font-semibold text-[#17251F]">
          Your CBC values at a glance
          <span className="block text-xs font-normal text-[#3C5247]">
            Sorted so values outside your lab&apos;s range come first. Each test name links to its
            full explanation below.
          </span>
        </caption>
        <thead className="bg-white text-xs text-[#3C5247]">
          <tr>
            <th scope="col" className="px-4 py-2 font-semibold">
              Test
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Your value
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Lab reference range
            </th>
            <th scope="col" className="px-4 py-2 font-semibold">
              Result
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ result, index }) => (
            <tr
              key={`${result.observationId}-${String(index)}`}
              className="border-t border-[#E8F1EC]"
            >
              <th scope="row" className="px-4 py-2.5 font-semibold text-[#17251F]">
                <a
                  href={`#${cardId(result, index)}`}
                  className="underline underline-offset-2 hover:text-[#236B4D]"
                >
                  {result.medicalName ?? 'Unmapped laboratory test'}
                </a>
              </th>
              <td className="px-4 py-2.5 text-[#17251F]">{valueText(result)}</td>
              <td className="px-4 py-2.5 text-[#17251F]">{rangeText(result)}</td>
              <td className="px-4 py-2.5">
                <StatusBadge status={result.comparisonStatus} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
