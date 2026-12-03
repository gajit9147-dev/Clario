import { useCallback, useRef, useState } from 'react';
import { ApiClientError, createClarioApiClient, type ClarioApiClient } from '../services/apiClient';
import type {
  AnalysisResult,
  ExtractedObservation,
  GroundedExplanation,
  NormalizedObservation,
  ObservationDraftInput,
  SessionCredentials,
  UnmatchedLine,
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
  readonly unmatchedLines: readonly UnmatchedLine[];
  readonly analysisResults: readonly AnalysisResult[];
  readonly analysisCompletedForSession: boolean;
  readonly explanations: readonly GroundedExplanation[];
  readonly errorMessage: string | null;
  readonly sessionExpiredNotice: string | null;
  readonly deletionConfirmedMessage: string | null;
  readonly startOverConfirmOpen: boolean;
  readonly isBusy: boolean;
}

const INITIAL_STATE: ClarioWorkflowState = {
  screen: 'landing',
  processingStage: 'IDLE',
  credentials: null,
  observations: [],
  normalized: [],
  uploadWarnings: [],
  unmatchedLines: [],
  analysisResults: [],
  analysisCompletedForSession: false,
  explanations: [],
  errorMessage: null,
  sessionExpiredNotice: null,
  deletionConfirmedMessage: null,
  startOverConfirmOpen: false,
  isBusy: false,
};

function toFriendlyError(err: unknown): { message: string; expired: boolean } {
  if (err instanceof ApiClientError) {
    if (err.code === 'TIMEOUT') {
      return {
        message:
          'The request timed out while waiting for the server response. Server processing may still be completing—click Retry Processing to check safely without restarting duplicate work.',
        expired: false,
      };
    }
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
  const inFlightActionRef = useRef(false);

  const navigateTo = useCallback((screen: WorkflowScreen) => {
    if (inFlightActionRef.current) {
      return;
    }
    setState((prev) => ({
      ...prev,
      screen,
      errorMessage: null,
      deletionConfirmedMessage: null,
      startOverConfirmOpen: false,
    }));
  }, []);

  const requestStartOver = useCallback(() => {
    if (inFlightActionRef.current) {
      return;
    }
    setState((prev) => {
      if (prev.isBusy) {
        return prev;
      }
      if (prev.credentials === null) {
        return INITIAL_STATE;
      }
      return {
        ...prev,
        startOverConfirmOpen: true,
        errorMessage: null,
      };
    });
  }, []);

  const cancelStartOver = useCallback(() => {
    setState((prev) => ({
      ...prev,
      startOverConfirmOpen: false,
    }));
  }, []);

  const confirmStartOverAndDelete = useCallback(async () => {
    if (inFlightActionRef.current) {
      return;
    }
    const activeCredentials = state.credentials;
    if (activeCredentials === null) {
      setState(INITIAL_STATE);
      return;
    }

    inFlightActionRef.current = true;
    setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
    try {
      await apiClient.deleteSession(activeCredentials);
      setState({
        ...INITIAL_STATE,
        screen: 'landing',
        deletionConfirmedMessage:
          'Your active report session has been removed from temporary application memory.',
      });
    } catch (err) {
      const { message, expired } = toFriendlyError(err);
      if (expired) {
        setState({
          ...INITIAL_STATE,
          screen: 'landing',
          sessionExpiredNotice: message,
        });
        return;
      }
      setState((prev) => ({
        ...prev,
        startOverConfirmOpen: false,
        errorMessage: `Unable to confirm session removal from application memory: ${message}`,
        isBusy: false,
      }));
    } finally {
      inFlightActionRef.current = false;
    }
  }, [apiClient, state.credentials]);

  const executeAnalysisAndExplanations = useCallback(
    async (credentials: SessionCredentials, skipAnalysisIfAlreadyCompleted: boolean) => {
      setState((prev) => ({
        ...prev,
        screen: 'processing',
        processingStage: skipAnalysisIfAlreadyCompleted
          ? 'GENERATING_EXPLANATIONS'
          : 'RUNNING_ANALYSIS',
        errorMessage: null,
        sessionExpiredNotice: null,
        startOverConfirmOpen: false,
        isBusy: true,
      }));

      try {
        if (!skipAnalysisIfAlreadyCompleted) {
          const analysisData = await apiClient.runAnalysis(credentials);
          setState((prev) => ({
            ...prev,
            analysisResults: analysisData.results,
            analysisCompletedForSession: true,
            processingStage: 'GENERATING_EXPLANATIONS',
          }));
        }

        const explanationsData = await apiClient.generateExplanations(credentials);
        setState((prev) => ({
          ...prev,
          screen: 'results',
          processingStage: 'COMPLETED',
          analysisResults: explanationsData.analysisResults,
          analysisCompletedForSession: true,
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
          analysisCompletedForSession: expired ? false : prev.analysisCompletedForSession,
          isBusy: false,
        }));
      }
    },
    [apiClient],
  );

  const uploadPdf = useCallback(
    async (file: File) => {
      if (inFlightActionRef.current) {
        return;
      }
      inFlightActionRef.current = true;
      setState((prev) => ({
        ...prev,
        processingStage: 'UPLOADING_PDF',
        errorMessage: null,
        deletionConfirmedMessage: null,
        sessionExpiredNotice: null,
        startOverConfirmOpen: false,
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
          unmatchedLines: created.unmatchedLines,
          analysisResults: [],
          analysisCompletedForSession: false,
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
      } finally {
        inFlightActionRef.current = false;
      }
    },
    [apiClient],
  );

  const submitManualObservations = useCallback(
    async (rows: readonly ObservationDraftInput[]) => {
      if (inFlightActionRef.current) {
        return;
      }
      inFlightActionRef.current = true;
      // Keep the user on the manual confirmation screen while createManualSession runs
      // so any network/validation/timeout failure preserves all entered rows for retry.
      setState((prev) => ({
        ...prev,
        processingStage: 'CREATING_SESSION',
        errorMessage: null,
        deletionConfirmedMessage: null,
        sessionExpiredNotice: null,
        startOverConfirmOpen: false,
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
          analysisCompletedForSession: false,
        }));
        await executeAnalysisAndExplanations(credentials, false);
      } catch (err) {
        const { message } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          screen: 'manual',
          processingStage: 'FAILED',
          errorMessage: message,
          isBusy: false,
        }));
      } finally {
        inFlightActionRef.current = false;
      }
    },
    [apiClient, executeAnalysisAndExplanations],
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
    ): Promise<boolean> => {
      if (state.credentials === null || inFlightActionRef.current) {
        return false;
      }

      inFlightActionRef.current = true;
      setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
      try {
        const updated = await apiClient.confirmObservation(state.credentials, observationId, patch);
        setState((prev) => ({
          ...prev,
          observations: updated.observations,
          normalized: updated.normalized,
          analysisCompletedForSession: false,
          isBusy: false,
        }));
        return true;
      } catch (err) {
        const { message, expired } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          errorMessage: message,
          sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
          credentials: expired ? null : prev.credentials,
          analysisCompletedForSession: false,
          isBusy: false,
        }));
        return false;
      } finally {
        inFlightActionRef.current = false;
      }
    },
    [apiClient, state.credentials],
  );

  const addObservationToSession = useCallback(
    async (row: ObservationDraftInput): Promise<boolean> => {
      if (state.credentials === null || inFlightActionRef.current) {
        return false;
      }

      inFlightActionRef.current = true;
      setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
      try {
        const updated = await apiClient.addManualObservation(state.credentials, row);
        setState((prev) => ({
          ...prev,
          observations: updated.observations,
          normalized: updated.normalized,
          analysisCompletedForSession: false,
          isBusy: false,
        }));
        return true;
      } catch (err) {
        const { message, expired } = toFriendlyError(err);
        setState((prev) => ({
          ...prev,
          errorMessage: message,
          sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
          credentials: expired ? null : prev.credentials,
          analysisCompletedForSession: false,
          isBusy: false,
        }));
        return false;
      } finally {
        inFlightActionRef.current = false;
      }
    },
    [apiClient, state.credentials],
  );

  const processReviewedSession = useCallback(async () => {
    if (state.credentials === null || inFlightActionRef.current) {
      return;
    }
    inFlightActionRef.current = true;
    try {
      await executeAnalysisAndExplanations(state.credentials, state.analysisCompletedForSession);
    } finally {
      inFlightActionRef.current = false;
    }
  }, [executeAnalysisAndExplanations, state.analysisCompletedForSession, state.credentials]);

  const deleteCurrentSession = useCallback(async () => {
    if (state.credentials === null || inFlightActionRef.current) {
      return;
    }

    inFlightActionRef.current = true;
    setState((prev) => ({ ...prev, isBusy: true, errorMessage: null }));
    try {
      await apiClient.deleteSession(state.credentials);
      setState({
        ...INITIAL_STATE,
        screen: 'landing',
        deletionConfirmedMessage:
          'Your active report session has been removed from temporary application memory.',
      });
    } catch (err) {
      const { message, expired } = toFriendlyError(err);
      setState((prev) => ({
        ...prev,
        errorMessage: expired
          ? message
          : `Session removal could not be confirmed by the backend: ${message}`,
        sessionExpiredNotice: expired ? message : prev.sessionExpiredNotice,
        credentials: expired ? null : prev.credentials,
        isBusy: false,
      }));
    } finally {
      inFlightActionRef.current = false;
    }
  }, [apiClient, state.credentials]);

  return {
    state,
    navigateTo,
    requestStartOver,
    cancelStartOver,
    confirmStartOverAndDelete,
    uploadPdf,
    submitManualObservations,
    confirmOrEditObservation,
    addObservationToSession,
    processReviewedSession,
    deleteCurrentSession,
  };
}
