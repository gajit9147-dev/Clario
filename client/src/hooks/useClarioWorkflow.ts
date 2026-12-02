import { useCallback, useState } from 'react';
import { ApiClientError, createClarioApiClient, type ClarioApiClient } from '../services/apiClient';
import type {
  AnalysisResult,
  ExtractedObservation,
  GroundedExplanation,
  NormalizedObservation,
  ObservationDraftInput,
  SessionCredentials,
  VerificationStatus,
} from '../types/api';

export type WorkflowScreen = 'landing' | 'upload' | 'manual' | 'review' | 'processing' | 'results';

export type ProcessingStage =
  | 'IDLE'
  | 'UPLOADING_PDF'
  | 'CREATING_SESSION'
  | 'RUNNING_ANALYSIS'
  | 'GENERATING_EXPLANATIONS'
  | 'COMPLETED'
  | 'FAILED';

export interface ClarioWorkflowState {
  readonly screen: WorkflowScreen;
  readonly processingStage: ProcessingStage;
  readonly credentials: SessionCredentials | null;
  readonly observations: readonly ExtractedObservation[];
  readonly normalized: readonly NormalizedObservation[];
  readonly uploadWarnings: readonly string[];
  readonly analysisResults: readonly AnalysisResult[];
  readonly explanations: readonly GroundedExplanation[];
  readonly errorMessage: string | null;
  readonly sessionExpiredNotice: string | null;
  readonly deletionConfirmedMessage: string | null;
  readonly isBusy: boolean;
}

const INITIAL_STATE: ClarioWorkflowState = {
  screen: 'landing',
  processingStage: 'IDLE',
  credentials: null,
  observations: [],
  normalized: [],
  uploadWarnings: [],
  analysisResults: [],
  explanations: [],
  errorMessage: null,
  sessionExpiredNotice: null,
  deletionConfirmedMessage: null,
  isBusy: false,
};

function toFriendlyError(err: unknown): { message: string; expired: boolean } {
  if (err instanceof ApiClientError) {
    return {
      message: err.message,
      expired: err.isSessionExpired,
    };
  }
  return {
    message: 'An unexpected error occurred while communicating with the server.',
    expired: false,
  };
}

export function useClarioWorkflow(apiClient: ClarioApiClient = createClarioApiClient()) {
  const [state, setState] = useState<ClarioWorkflowState>(INITIAL_STATE);

  const navigateTo = useCallback((screen: WorkflowScreen) => {
    setState((prev) => ({
      ...prev,
      screen,
      errorMessage: null,
      deletionConfirmedMessage: null,
    }));
  }, []);

  const resetToHome = useCallback(() => {
    setState(INITIAL_STATE);
  }, []);

  const runAnalysisAndExplanations = useCallback(
    async (credentials: SessionCredentials) => {
      setState((prev) => ({
        ...prev,
        screen: 'processing',
        processingStage: 'RUNNING_ANALYSIS',
        errorMessage: null,
        sessionExpiredNotice: null,
        isBusy: true,
      }));

      try {
        const analysisData = await apiClient.runAnalysis(credentials);
        setState((prev) => ({
          ...prev,
          analysisResults: analysisData.results,
          processingStage: 'GENERATING_EXPLANATIONS',
        }));

        const explanationsData = await apiClient.generateExplanations(credentials);
        setState((prev) => ({
          ...prev,
          screen: 'results',
          processingStage: 'COMPLETED',
          analysisResults: explanationsData.analysisResults,
          explanations: explanationsData.explanations,
          isBusy: false,
        }));
      } catch (err) {
        const { message, expired } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          screen: 'processing',
          processingStage: 'FAILED',
          errorMessage: message,
          sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
          credentials: expired ? null : prev.credentials,
          isBusy: false,
        }));
      }
    },
    [apiClient],
  );

  const uploadPdf = useCallback(
    async (file: File) => {
      setState((prev) => ({
        ...prev,
        processingStage: 'UPLOADING_PDF',
        errorMessage: null,
        deletionConfirmedMessage: null,
        sessionExpiredNotice: null,
        isBusy: true,
      }));

      try {
        const created = await apiClient.uploadPdfReport(file);
        setState((prev) => ({
          ...prev,
          screen: 'review',
          processingStage: 'IDLE',
          credentials: {
            sessionId: created.sessionId,
            accessToken: created.accessToken,
            expiresAt: created.expiresAt,
          },
          observations: created.observations,
          normalized: created.normalized,
          uploadWarnings: created.warnings,
          analysisResults: [],
          explanations: [],
          isBusy: false,
        }));
      } catch (err) {
        const { message } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          processingStage: 'FAILED',
          errorMessage: message,
          isBusy: false,
        }));
      }
    },
    [apiClient],
  );

  const submitManualObservations = useCallback(
    async (rows: readonly ObservationDraftInput[]) => {
      setState((prev) => ({
        ...prev,
        screen: 'processing',
        processingStage: 'CREATING_SESSION',
        errorMessage: null,
        deletionConfirmedMessage: null,
        sessionExpiredNotice: null,
        isBusy: true,
      }));

      try {
        const created = await apiClient.createManualSession(rows);
        const credentials: SessionCredentials = {
          sessionId: created.sessionId,
          accessToken: created.accessToken,
          expiresAt: created.expiresAt,
        };
        setState((prev) => ({
          ...prev,
          credentials,
          observations: created.observations,
          normalized: created.normalized,
          uploadWarnings: [],
        }));
        await runAnalysisAndExplanations(credentials);
      } catch (err) {
        const { message } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          screen: 'manual',
          processingStage: 'FAILED',
          errorMessage: message,
          isBusy: false,
        }));
      }
    },
    [apiClient, runAnalysisAndExplanations],
  );

  const confirmOrEditObservation = useCallback(
    async (
      observationId: string,
      patch: {
        rawTestName?: string;
        rawValue?: string | number | null;
        rawUnit?: string | null;
        rawReferenceRange?: string | null;
        verificationStatus: Exclude<VerificationStatus, 'UNVERIFIED'>;
      },
    ) => {
      if (state.credentials === null) {
        return;
      }

      setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
      try {
        const updated = await apiClient.confirmObservation(state.credentials, observationId, patch);
        setState((prev) => ({
          ...prev,
          observations: updated.observations,
          normalized: updated.normalized,
          isBusy: false,
        }));
      } catch (err) {
        const { message, expired } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          errorMessage: message,
          sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
          credentials: expired ? null : prev.credentials,
          isBusy: false,
        }));
      }
    },
    [apiClient, state.credentials],
  );

  const addObservationToSession = useCallback(
    async (row: ObservationDraftInput) => {
      if (state.credentials === null) {
        return;
      }

      setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
      try {
        const updated = await apiClient.addManualObservation(state.credentials, row);
        setState((prev) => ({
          ...prev,
          observations: updated.observations,
          normalized: updated.normalized,
          isBusy: false,
        }));
      } catch (err) {
        const { message, expired } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          errorMessage: message,
          sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
          credentials: expired ? null : prev.credentials,
          isBusy: false,
        }));
      }
    },
    [apiClient, state.credentials],
  );

  const processReviewedSession = useCallback(async () => {
    if (state.credentials === null) {
      return;
    }
    await runAnalysisAndExplanations(state.credentials);
  }, [runAnalysisAndExplanations, state.credentials]);

  const deleteCurrentSession = useCallback(async () => {
    if (state.credentials === null) {
      return;
    }

    setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
    try {
      await apiClient.deleteSession(state.credentials);
      setState({
        ...INITIAL_STATE,
        screen: 'landing',
        deletionConfirmedMessage:
          'Your temporary report session has been permanently deleted from the server.',
      });
    } catch (err) {
      const { message, expired } = toFriendlyError(err);
      setState((prev) => ({
        ...prev,
        errorMessage: message,
        sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
        credentials: expired ? null : prev.credentials,
        isBusy: false,
      }));
    }
  }, [apiClient, state.credentials]);

  return {
    state,
    navigateTo,
    resetToHome,
    uploadPdf,
    submitManualObservations,
    confirmOrEditObservation,
    addObservationToSession,
    processReviewedSession,
    deleteCurrentSession,
  };
}
