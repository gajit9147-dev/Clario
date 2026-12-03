import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { BrandHeader } from '../components/common/BrandHeader';
import { DisclaimerFooter } from '../components/common/DisclaimerFooter';
import { ProcessingScreen } from '../features/analysis/ProcessingScreen';
import { ResultsDashboardScreen } from '../features/explanations/ResultsDashboardScreen';
import { ExtractionReviewScreen } from '../features/extraction-review/ExtractionReviewScreen';
import { ReportUploadScreen } from '../features/report-upload/ReportUploadScreen';
import { useClarioWorkflow, type WorkflowScreen } from '../hooks/useClarioWorkflow';
import { LandingPage } from '../pages/LandingPage';
import { ManualEntryPage } from '../pages/ManualEntryPage';
import { createClarioApiClient, type ClarioApiClient } from '../services/apiClient';

const SCREEN_TITLES: Record<WorkflowScreen, string> = {
  landing: 'Clario — Medical Reports, Made Understandable',
  upload: 'Upload your CBC report — Clario',
  manual: 'Enter CBC values — Clario',
  review: 'Review extracted values — Clario',
  processing: 'Analysing your report — Clario',
  results: 'Your results — Clario',
};

export interface AppProps {
  readonly apiClient?: ClarioApiClient;
}

export function App({ apiClient }: AppProps): ReactElement {
  const client = useMemo(() => apiClient ?? createClarioApiClient(), [apiClient]);
  const workflow = useClarioWorkflow(client);
  const { state } = workflow;
  const mainRef = useRef<HTMLElement>(null);
  const shownScreen = useRef<WorkflowScreen | null>(null);

  // Single-page navigation never reloads the page, so tell assistive technology about it: update
  // the document title and move focus to the new screen's heading (or the main region).
  useEffect(() => {
    document.title = SCREEN_TITLES[state.screen];
    // Compare with the screen already shown instead of using a "first render" flag: React
    // StrictMode runs effects twice in development and a flag would move focus on page load.
    const previous = shownScreen.current;
    shownScreen.current = state.screen;
    if (previous === null || previous === state.screen) {
      return;
    }
    const heading = mainRef.current?.querySelector<HTMLElement>('h1');
    const target = heading ?? mainRef.current;
    if (target === null) {
      return;
    }
    if (!target.hasAttribute('tabindex')) {
      target.setAttribute('tabindex', '-1');
    }
    target.focus({ preventScroll: false });
  }, [state.screen]);

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAF8] text-[#17251F]">
      <a
        href="#main-content"
        className="sr-only rounded-lg bg-white px-4 py-2 text-sm font-semibold text-[#236B4D] shadow-md focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50"
      >
        Skip to main content
      </a>
      <BrandHeader
        showBackHome={state.screen !== 'landing'}
        hasActiveSession={state.credentials !== null}
        isBusy={state.isBusy}
        startOverConfirmOpen={state.startOverConfirmOpen}
        onRequestStartOver={workflow.requestStartOver}
        onConfirmStartOver={() => {
          void workflow.confirmStartOverAndDelete();
        }}
        onCancelStartOver={workflow.cancelStartOver}
      />

      <main
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
      >
        {state.screen === 'landing' && (
          <LandingPage
            deletionConfirmedMessage={state.deletionConfirmedMessage}
            sessionExpiredNotice={state.sessionExpiredNotice}
            onStartUpload={() => {
              workflow.navigateTo('upload');
            }}
            onStartManual={() => {
              workflow.navigateTo('manual');
            }}
          />
        )}

        {state.screen === 'upload' && (
          <ReportUploadScreen
            isUploading={state.isBusy}
            serverError={state.errorMessage}
            onUploadPdf={workflow.uploadPdf}
            onSwitchToManual={() => {
              workflow.navigateTo('manual');
            }}
          />
        )}

        {state.screen === 'manual' && (
          <ManualEntryPage
            isSubmitting={state.isBusy}
            serverError={state.errorMessage}
            onSubmitRows={workflow.submitManualObservations}
            onSwitchToUpload={() => {
              workflow.navigateTo('upload');
            }}
          />
        )}

        {state.screen === 'review' && (
          <ExtractionReviewScreen
            observations={state.observations}
            normalized={state.normalized}
            warnings={state.uploadWarnings}
            unmatchedLines={state.unmatchedLines}
            isBusy={state.isBusy}
            errorMessage={state.errorMessage}
            onConfirmOrEdit={workflow.confirmOrEditObservation}
            onAddManualObservation={workflow.addObservationToSession}
            onProceedToAnalysis={workflow.processReviewedSession}
          />
        )}

        {state.screen === 'processing' && (
          <ProcessingScreen
            stage={state.processingStage}
            errorMessage={state.errorMessage}
            canRetry={state.credentials !== null}
            onRetry={() => {
              void workflow.processReviewedSession();
            }}
            onReturnHome={workflow.requestStartOver}
          />
        )}

        {state.screen === 'results' && (
          <ResultsDashboardScreen
            credentials={state.credentials}
            analysisResults={state.analysisResults}
            explanations={state.explanations}
            isDeleting={state.isBusy}
            errorMessage={state.errorMessage}
            sessionExpiredNotice={state.sessionExpiredNotice}
            onDeleteSession={() => {
              void workflow.deleteCurrentSession();
            }}
            onStartNew={workflow.requestStartOver}
          />
        )}
      </main>

      <DisclaimerFooter />
    </div>
  );
}
