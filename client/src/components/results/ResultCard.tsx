import type { ReactElement } from 'react';
import { BookOpen, ExternalLink, HelpCircle, Info } from 'lucide-react';
import type { AnalysisResult, GroundedExplanation } from '../../types/api';
import { humanizeStatusTokens, verificationLabel } from '../../utils/patientLabels';
import { StatusBadge } from '../common/StatusBadge';

export interface ResultCardProps {
  readonly analysis: AnalysisResult;
  readonly explanation: GroundedExplanation | undefined;
  readonly unavailableReason?: string | null;
}

export function ResultCard({
  analysis,
  explanation,
  unavailableReason,
}: ResultCardProps): ReactElement {
  const title = analysis.medicalName ?? explanation?.medicalName ?? 'Unmapped Laboratory Test';
  const code = analysis.canonicalConceptCode ?? explanation?.conceptCode ?? null;
  const formattedValue =
    analysis.originalValue !== null && String(analysis.originalValue).trim().length > 0
      ? `${String(analysis.originalValue)}${analysis.originalUnit !== null ? ` ${analysis.originalUnit}` : ''}`
      : 'Not supplied';
  const formattedRange =
    analysis.originalReferenceRangeText !== null &&
    analysis.originalReferenceRangeText.trim().length > 0
      ? analysis.originalReferenceRangeText
      : 'Not supplied on report';

  return (
    <article className="rounded-2xl border border-[#D7F0E2] bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-col gap-3 border-b border-[#E8F1EC] pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-[var(--font-heading)] text-lg font-bold text-[#17251F]">{title}</h3>
            {code !== null && code !== 'UNKNOWN' && (
              <span className="rounded-md bg-[#F8FAF8] px-2 py-0.5 text-xs font-semibold text-[#236B4D] ring-1 ring-[#D7F0E2]">
                {code}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-[#3C5247]">
            Verification status:{' '}
            <span className="font-semibold">
              {verificationLabel(analysis.verificationStatus).text}
            </span>
          </p>
          {analysis.valueSourceLabel !== undefined && (
            <p className="mt-0.5 text-xs text-[#3C5247]">{analysis.valueSourceLabel}</p>
          )}
        </div>
        <StatusBadge status={analysis.comparisonStatus} />
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-[#F8FAF8] p-4 sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-[#3C5247]">Your Reported Value</dt>
          <dd className="mt-0.5 text-base font-bold text-[#17251F]">{formattedValue}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-[#3C5247]">Laboratory Reference Range</dt>
          <dd className="mt-0.5 text-base font-semibold text-[#17251F]">{formattedRange}</dd>
        </div>
      </dl>

      <div className="mt-4 space-y-4 text-sm leading-relaxed text-[#17251F]">
        <div>
          <h4 className="font-[var(--font-heading)] text-xs font-bold tracking-wide text-[#236B4D] uppercase">
            Range Comparison
          </h4>
          <p className="mt-1">
            {humanizeStatusTokens(explanation?.comparisonExplanation ?? analysis.assessmentReason)}
          </p>
        </div>

        {explanation !== undefined ? (
          <>
            {explanation.interpretationNotice !== undefined && (
              <p
                className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-950"
                role="note"
              >
                {explanation.interpretationNotice}
              </p>
            )}
            <div>
              {explanation.groundingStatus === 'AI_PLAIN_LANGUAGE' && (
                <p
                  className="mb-2 flex items-start gap-1.5 rounded-lg border border-sky-200 bg-sky-50 p-2.5 text-xs font-semibold text-sky-950"
                  role="note"
                >
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
                  <span>{explanation.aiDisclaimer}</span>
                </p>
              )}
              <h4 className="font-[var(--font-heading)] text-xs font-bold tracking-wide text-[#236B4D] uppercase">
                Plain-Language Explanation
              </h4>
              <p className="mt-1">{explanation.simpleExplanation}</p>
              {explanation.groundingStatus === 'FALLBACK_UNVERIFIED_KNOWLEDGE' && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-[#F8FAF8] p-2.5 text-xs text-[#3C5247]">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#236B4D]" aria-hidden="true" />
                  <span>{humanizeStatusTokens(explanation.measurementMeaning)}</span>
                </p>
              )}
            </div>

            {explanation.professionalReviewNotice !== undefined && (
              <p className="text-xs font-semibold text-[#17251F]">
                {explanation.professionalReviewNotice}
              </p>
            )}

            {explanation.limitations.length > 0 && (
              <div>
                <h4 className="font-[var(--font-heading)] text-xs font-bold tracking-wide text-[#236B4D] uppercase">
                  Important Limitations
                </h4>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-[#3C5247]">
                  {explanation.limitations.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {explanation.doctorQuestions.length > 0 && (
              <div className="rounded-xl border border-[#D7F0E2] bg-[#F8FAF8] p-4">
                <h4 className="flex items-center gap-1.5 font-[var(--font-heading)] text-xs font-bold tracking-wide text-[#236B4D] uppercase">
                  <HelpCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Questions for Your Doctor</span>
                </h4>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#17251F]">
                  {explanation.doctorQuestions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 font-[var(--font-heading)] text-xs font-bold tracking-wide text-[#236B4D] uppercase">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Medical Knowledge Sources</span>
                </h4>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    explanation.groundingStatus === 'GROUNDED_APPROVED_KNOWLEDGE'
                      ? 'bg-[#D7F0E2] text-[#236B4D]'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {explanation.groundingStatus === 'GROUNDED_APPROVED_KNOWLEDGE'
                    ? 'Verified Approved Knowledge'
                    : explanation.groundingStatus === 'AI_PLAIN_LANGUAGE'
                      ? 'AI Summary (No Clinician Review)'
                      : 'Pending Review (Safe Fallback)'}
                </span>
              </div>
              {explanation.sources.length > 0 ? (
                <ul className="mt-1.5 space-y-1">
                  {explanation.sources.map((src) => (
                    <li key={src.id}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#236B4D] underline underline-offset-2 hover:text-[#1B543C]"
                      >
                        <span>{src.name}</span>
                        <span className="sr-only"> (opens in a new tab)</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-xs text-[#3C5247]">
                  No medically approved external sources are attached yet for this concept.
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-800">
            <p className="font-semibold">Educational explanation unavailable</p>
            <p className="mt-1">
              {unavailableReason ??
                'A verified matching explanation could not be attached to this observation.'}
            </p>
          </div>
        )}
      </div>
    </article>
  );
}
