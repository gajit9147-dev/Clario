import type { ReactElement } from 'react';
import { CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { AlertBanner } from '../../components/common/AlertBanner';
import type { ProcessingStage } from '../../hooks/useClarioWorkflow';

export interface ProcessingScreenProps {
  readonly stage: ProcessingStage;
  readonly errorMessage: string | null;
  readonly canRetry: boolean;
  readonly onRetry: () => void;
  readonly onReturnHome: () => void;
}

const STAGE_LABELS: Array<{ readonly key: ProcessingStage; readonly label: string }> = [
  { key: 'CREATING_SESSION', label: 'Creating temporary report session' },
  { key: 'RUNNING_ANALYSIS', label: 'Running deterministic reference-range comparison' },
  {
    key: 'GENERATING_EXPLANATIONS',
    label: 'Retrieving medical knowledge & generating explanations',
  },
];

export function ProcessingScreen({
  stage,
  errorMessage,
  canRetry,
  onRetry,
  onReturnHome,
}: ProcessingScreenProps): ReactElement {
  const isFailed = stage === 'FAILED';
  const activeIndex = STAGE_LABELS.findIndex((item) => item.key === stage);
  const currentLabel = STAGE_LABELS[activeIndex]?.label;

  return (
    <section className="mx-auto max-w-2xl space-y-6 rounded-3xl border border-[#D7F0E2] bg-white p-6 shadow-xs sm:p-8">
      <div className="flex items-center gap-3">
        {!isFailed && (
          <Loader2 className="h-6 w-6 animate-spin text-[#236B4D]" aria-hidden="true" />
        )}
        <div>
          <h1 className="font-[var(--font-heading)] text-2xl font-bold text-[#17251F]">
            {isFailed ? 'Processing Interrupted' : 'Analyzing Your Report'}
          </h1>
          <p className="mt-1 text-sm text-[#3C5247]">
            {isFailed
              ? 'We did not receive a completed response yet.'
              : 'Waiting for the Clario backend to finish deterministic checks and knowledge grounding.'}
          </p>
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {isFailed
          ? 'Processing stopped. Choose Retry Processing or Return to Home.'
          : currentLabel !== undefined
            ? `Step ${String(activeIndex + 1)} of ${String(STAGE_LABELS.length)}: ${currentLabel}`
            : ''}
      </p>

      <ol className="space-y-3" aria-label="Backend processing steps">
        {STAGE_LABELS.map((item, idx) => {
          const isCurrent = item.key === stage;
          const isComplete = !isFailed && activeIndex > idx;
          return (
            <li
              key={item.key}
              aria-current={isCurrent ? 'step' : undefined}
              className={`flex items-center gap-3 rounded-xl border p-3.5 text-sm ${
                isCurrent
                  ? 'border-[#236B4D] bg-[#D7F0E2]/40 font-semibold text-[#17251F]'
                  : isComplete
                    ? 'border-[#D7F0E2] bg-[#F8FAF8] text-[#236B4D]'
                    : 'border-slate-200 bg-white text-[#3C5247]'
              }`}
            >
              {isComplete ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#236B4D]" aria-hidden="true" />
              ) : isCurrent ? (
                <Loader2
                  className="h-4 w-4 shrink-0 animate-spin text-[#236B4D]"
                  aria-hidden="true"
                />
              ) : (
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-300" />
              )}
              <span>{item.label}</span>
              <span className="sr-only">
                {isComplete ? ' (done)' : isCurrent ? ' (in progress)' : ' (waiting)'}
              </span>
            </li>
          );
        })}
      </ol>

      {isFailed && errorMessage !== null && (
        <AlertBanner variant="error" title="Processing Error">
          {errorMessage}
        </AlertBanner>
      )}

      {isFailed && (
        <div className="flex flex-wrap gap-3">
          {canRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 rounded-xl bg-[#236B4D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#1B543C]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry Processing</span>
            </button>
          )}
          <button
            type="button"
            onClick={onReturnHome}
            className="rounded-xl border border-[#CBD8D1] bg-white px-4 py-2.5 text-sm font-semibold text-[#17251F] hover:bg-[#F8FAF8]"
          >
            Return to Home
          </button>
        </div>
      )}
    </section>
  );
}
