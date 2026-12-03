import type { ReactElement } from 'react';
import { AlertBanner } from '../../components/common/AlertBanner';
import { PrivacySessionPanel } from '../../components/results/PrivacySessionPanel';
import { ResultCard } from '../../components/results/ResultCard';
import { ResultsOverviewTable } from '../../components/results/ResultsOverviewTable';
import type { AnalysisResult, GroundedExplanation, SessionCredentials } from '../../types/api';
import { matchExplanationsToResults } from '../../utils/explanationMatcher';

export interface ResultsDashboardScreenProps {
  readonly credentials: SessionCredentials | null;
  readonly analysisResults: readonly AnalysisResult[];
  readonly explanations: readonly GroundedExplanation[];
  readonly isDeleting: boolean;
  readonly errorMessage: string | null;
  readonly sessionExpiredNotice: string | null;
  readonly onDeleteSession: () => void;
  readonly onStartNew: () => void;
}

export function ResultsDashboardScreen({
  credentials,
  analysisResults,
  explanations,
  isDeleting,
  errorMessage,
  sessionExpiredNotice,
  onDeleteSession,
  onStartNew,
}: ResultsDashboardScreenProps): ReactElement {
  const withinCount = analysisResults.filter((r) => r.comparisonStatus === 'WITHIN_RANGE').length;
  const outsideCount = analysisResults.filter(
    (r) => r.comparisonStatus === 'BELOW_RANGE' || r.comparisonStatus === 'ABOVE_RANGE',
  ).length;
  const notAssessedCount = analysisResults.filter(
    (r) => r.comparisonStatus === 'NOT_ASSESSED',
  ).length;

  const matchedItems = matchExplanationsToResults(analysisResults, explanations);
  const cardId = (_result: AnalysisResult, index: number): string => `result-card-${String(index)}`;

  return (
    <div className="space-y-6">
      {sessionExpiredNotice !== null && (
        <AlertBanner variant="warning" title="Session Expired">
          <p>{sessionExpiredNotice}</p>
          <button
            type="button"
            onClick={onStartNew}
            className="mt-2 text-xs font-semibold underline underline-offset-2"
          >
            Start a new temporary session
          </button>
        </AlertBanner>
      )}

      {errorMessage !== null && (
        <AlertBanner variant="error" title="Notice">
          {errorMessage}
        </AlertBanner>
      )}

      <section
        aria-label="Report summary"
        className="rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-8"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-[var(--font-heading)] text-2xl font-bold text-[#17251F]">
              CBC Report Summary
            </h1>
            <p className="mt-1 text-sm text-[#3C5247]">
              All comparison statuses are computed deterministically from your supplied reference
              ranges.
            </p>
          </div>
          <button
            type="button"
            disabled={isDeleting}
            onClick={onStartNew}
            className="self-start rounded-xl border border-[#CBD8D1] bg-[#F8FAF8] px-4 py-2 text-sm font-semibold text-[#17251F] hover:bg-[#D7F0E2]/40 disabled:opacity-50"
          >
            Analyze Another Report
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-[#F8FAF8] p-3.5">
            <p className="text-xs font-medium text-[#3C5247]">Total Observations</p>
            <p className="mt-1 text-2xl font-extrabold text-[#17251F]">
              {String(analysisResults.length)}
            </p>
          </div>
          <div className="rounded-xl bg-[#D7F0E2]/60 p-3.5">
            <p className="text-xs font-medium text-[#236B4D]">Within Range</p>
            <p className="mt-1 text-2xl font-extrabold text-[#17251F]">{String(withinCount)}</p>
          </div>
          <div className="rounded-xl bg-amber-50 p-3.5">
            <p className="text-xs font-medium text-amber-900">Outside Lab Range</p>
            <p className="mt-1 text-2xl font-extrabold text-amber-950">{String(outsideCount)}</p>
          </div>
          <div className="rounded-xl bg-slate-100 p-3.5">
            <p className="text-xs font-medium text-slate-700">Not Assessed</p>
            <p className="mt-1 text-2xl font-extrabold text-slate-900">
              {String(notAssessedCount)}
            </p>
          </div>
        </div>
      </section>

      {analysisResults.length === 0 ? (
        <AlertBanner variant="info" title="No Observations Returned">
          The backend returned zero observations for this session.
        </AlertBanner>
      ) : (
        <>
          <section aria-labelledby="cbc-overview-heading" className="space-y-3">
            <h2 id="cbc-overview-heading" className="sr-only">
              Results overview
            </h2>
            <ResultsOverviewTable results={analysisResults} cardId={cardId} />
          </section>
          <section aria-labelledby="cbc-results-heading" className="space-y-4">
            <h2 id="cbc-results-heading" className="sr-only">
              Individual CBC results
            </h2>
            {matchedItems.map((item, idx) => (
              <div
                key={`${item.analysis.observationId}-${String(idx)}`}
                id={cardId(item.analysis, idx)}
                className="scroll-mt-4"
              >
                <ResultCard
                  analysis={item.analysis}
                  explanation={item.explanation}
                  unavailableReason={item.unavailableReason}
                />
              </div>
            ))}
          </section>
        </>
      )}

      {credentials !== null && (
        <PrivacySessionPanel
          sessionId={credentials.sessionId}
          expiresAt={credentials.expiresAt}
          isDeleting={isDeleting}
          onDeleteSession={onDeleteSession}
        />
      )}
    </div>
  );
}
