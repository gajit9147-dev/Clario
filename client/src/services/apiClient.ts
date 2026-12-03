import type { z } from 'zod';
import {
  analysisResponseDataSchema,
  apiErrorEnvelopeSchema,
  createSessionDataSchema,
  createSuccessEnvelopeSchema,
  deleteSessionDataSchema,
  explanationsResponseDataSchema,
  updatedSessionDataSchema,
  uploadPdfSessionDataSchema,
  type AnalysisResponseData,
  type CreateSessionData,
  type DeleteSessionData,
  type ExplanationsResponseData,
  type ObservationDraftInput,
  type SessionCredentials,
  type UpdatedSessionData,
  type UploadPdfSessionData,
  type VerificationStatus,
} from '../types/api';

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isSessionExpired: boolean;

  constructor(options: {
    message: string;
    statusCode: number;
    code: string;
    isSessionExpired?: boolean;
  }) {
    super(options.message);
    this.name = 'ApiClientError';
    this.statusCode = options.statusCode;
    this.code = options.code;
    this.isSessionExpired = options.isSessionExpired ?? false;
  }
}

export interface ClarioApiClient {
  createManualSession(observations: readonly ObservationDraftInput[]): Promise<CreateSessionData>;
  uploadPdfReport(file: File): Promise<UploadPdfSessionData>;
  addManualObservation(
    credentials: SessionCredentials,
    observation: ObservationDraftInput,
  ): Promise<UpdatedSessionData>;
  confirmObservation(
    credentials: SessionCredentials,
    observationId: string,
    patch: {
      rawTestName?: string;
      rawValue?: string | number | null;
      rawUnit?: string | null;
      rawReferenceRange?: string | null;
      verificationStatus: Exclude<VerificationStatus, 'UNVERIFIED'>;
    },
  ): Promise<UpdatedSessionData>;
  runAnalysis(credentials: SessionCredentials): Promise<AnalysisResponseData>;
  generateExplanations(credentials: SessionCredentials): Promise<ExplanationsResponseData>;
  deleteSession(credentials: SessionCredentials): Promise<DeleteSessionData>;
}

export interface ApiClientConfig {
  readonly baseUrl?: string;
  readonly timeoutMs?: number;
  readonly longOperationTimeoutMs?: number;
  readonly fetchFn?: typeof fetch;
}

const DEFAULT_TIMEOUT_MS = 25_000;
const DEFAULT_LONG_OPERATION_TIMEOUT_MS = 60_000;

export function createClarioApiClient(config: ApiClientConfig = {}): ClarioApiClient {
  const baseUrl = config.baseUrl ?? '/api/v1';
  const defaultTimeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const longOperationTimeoutMs =
    config.longOperationTimeoutMs ?? config.timeoutMs ?? DEFAULT_LONG_OPERATION_TIMEOUT_MS;
  const fetchImpl = config.fetchFn ?? fetch;

  async function requestValidated<TOutput>(
    path: string,
    init: RequestInit,
    dataSchema: z.ZodType<TOutput>,
    requestTimeoutMs: number = defaultTimeoutMs,
  ): Promise<TOutput> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      controller.abort();
    }, requestTimeoutMs);

    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
      });

      let jsonBody: unknown;
      try {
        jsonBody = (await response.json()) as unknown;
      } catch {
        throw new ApiClientError({
          message: response.ok
            ? 'Received a malformed response from the server.'
            : `Request failed with status ${String(response.status)}.`,
          statusCode: response.status,
          code: 'INVALID_RESPONSE',
        });
      }

      if (!response.ok) {
        const parsedError = apiErrorEnvelopeSchema.safeParse(jsonBody);
        if (parsedError.success) {
          const { code, message } = parsedError.data.error;
          const isExpired =
            response.status === 404 &&
            (code === 'NOT_FOUND' || message.toLowerCase().includes('expired'));
          throw new ApiClientError({
            message: isExpired
              ? 'Your temporary report session has expired or was already deleted.'
              : message,
            statusCode: response.status,
            code,
            isSessionExpired: isExpired,
          });
        }

        throw new ApiClientError({
          message: `Request failed with status ${String(response.status)}.`,
          statusCode: response.status,
          code: 'HTTP_ERROR',
        });
      }

      const envelopeSchema = createSuccessEnvelopeSchema(dataSchema);
      const parsedSuccess = envelopeSchema.safeParse(jsonBody);
      if (!parsedSuccess.success) {
        throw new ApiClientError({
          message: 'Server response did not match the expected data format.',
          statusCode: 502,
          code: 'INVALID_RESPONSE',
        });
      }

      return parsedSuccess.data.data;
    } catch (err) {
      if (err instanceof ApiClientError) {
        throw err;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ApiClientError({
          message:
            'The request timed out while waiting for the server response. Server processing may still be completing—you can retry safely.',
          statusCode: 504,
          code: 'TIMEOUT',
        });
      }
      throw new ApiClientError({
        message: 'Unable to reach the Clario backend service.',
        statusCode: 0,
        code: 'NETWORK_ERROR',
      });
    } finally {
      clearTimeout(timeoutId);
    }
  }

  function mapDraftObservation(item: ObservationDraftInput) {
    return {
      rawTestName: item.rawTestName.trim(),
      rawValue: item.rawValue.trim(),
      rawUnit: item.rawUnit.trim().length > 0 ? item.rawUnit.trim() : null,
      rawReferenceRange:
        item.rawReferenceRange.trim().length > 0 ? item.rawReferenceRange.trim() : null,
    };
  }

  const api: ClarioApiClient = {
    async createManualSession(observations) {
      // The server always creates observations as UNVERIFIED. The user has already reviewed these
      // entries on the manual confirmation screen, so each one is confirmed through the explicit
      // confirmation endpoint.
      const created = await requestValidated(
        '/reports/sessions',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            observations: observations.map((item) => mapDraftObservation(item)),
          }),
        },
        createSessionDataSchema,
      );
      const credentials: SessionCredentials = {
        sessionId: created.sessionId,
        accessToken: created.accessToken,
        expiresAt: created.expiresAt,
      };
      let latest: CreateSessionData = created;
      for (const observation of created.observations) {
        const updated = await api.confirmObservation(credentials, observation.id, {
          verificationStatus: 'CONFIRMED',
        });
        latest = { ...latest, ...updated, accessToken: created.accessToken };
      }
      return latest;
    },

    uploadPdfReport(file) {
      const formData = new FormData();
      formData.append('file', file);
      return requestValidated(
        '/reports/sessions/upload-pdf',
        {
          method: 'POST',
          body: formData,
        },
        uploadPdfSessionDataSchema,
        longOperationTimeoutMs,
      );
    },

    async addManualObservation(credentials, observation) {
      const added = await requestValidated(
        `/reports/sessions/${encodeURIComponent(credentials.sessionId)}/observations`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-session-token': credentials.accessToken,
          },
          body: JSON.stringify(mapDraftObservation(observation)),
        },
        updatedSessionDataSchema,
      );
      const knownIds = new Set(
        // Newly added row is the last observation returned by the server.
        added.observations.slice(0, -1).map((item) => item.id),
      );
      const newRow = added.observations.find((item) => !knownIds.has(item.id));
      if (newRow === undefined) {
        return added;
      }
      return api.confirmObservation(credentials, newRow.id, { verificationStatus: 'CONFIRMED' });
    },

    confirmObservation(credentials, observationId, patch) {
      return requestValidated(
        `/reports/sessions/${encodeURIComponent(credentials.sessionId)}/observations/${encodeURIComponent(observationId)}/confirm`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-session-token': credentials.accessToken,
          },
          body: JSON.stringify(patch),
        },
        updatedSessionDataSchema,
      );
    },

    runAnalysis(credentials) {
      return requestValidated(
        `/reports/sessions/${encodeURIComponent(credentials.sessionId)}/analysis`,
        {
          method: 'GET',
          headers: {
            'x-session-token': credentials.accessToken,
          },
        },
        analysisResponseDataSchema,
      );
    },

    generateExplanations(credentials) {
      return requestValidated(
        `/reports/sessions/${encodeURIComponent(credentials.sessionId)}/explanations`,
        {
          method: 'POST',
          headers: {
            'x-session-token': credentials.accessToken,
          },
        },
        explanationsResponseDataSchema,
        longOperationTimeoutMs,
      );
    },

    deleteSession(credentials) {
      return requestValidated(
        `/reports/sessions/${encodeURIComponent(credentials.sessionId)}`,
        {
          method: 'DELETE',
          headers: {
            'x-session-token': credentials.accessToken,
          },
        },
        deleteSessionDataSchema,
      );
    },
  };
  return api;
}
