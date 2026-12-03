import { useMemo, type ReactElement } from 'react';
import { BrandHeader } from '../components/common/BrandHeader';
import { DisclaimerFooter } from '../components/common/DisclaimerFooter';
import { ProcessingScreen } from '../features/analysis/ProcessingScreen';
import { ResultsDashboardScreen } from '../features/explanations/ResultsDashboardScreen';
import { ExtractionReviewScreen } from '../features/extraction-review/ExtractionReviewScreen';
import { ReportUploadScreen } from '../features/report-upload/ReportUploadScreen';
import { useClarioWorkflow } from '../hooks/useClarioWorkflow';
import { LandingPage } from '../pages/LandingPage';
import { ManualEntryPage } from '../pages/ManualEntryPage';
import { createClarioApiClient, type ClarioApiClient } from '../services/apiClient';

export interface AppProps {
  readonly apiClient?: ClarioApiClient;
}

export function App({ apiClient }: AppProps): ReactElement {
  const client = useMemo(() => apiClient ?? createClarioApiClient(), [apiClient]);
  const workflow = useClarioWorkflow(client);
  const { state } = workflow;

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAF8] text-[#17251F]">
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

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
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
