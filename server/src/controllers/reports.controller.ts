import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { ExplanationService, GroundedExplanation } from '../modules/ai/index.js';
import type { AnalysisResult, AnalysisService } from '../modules/analysis/index.js';
import {
  extractTextFromPdfBuffer,
  parseCbcReportLines,
  parseCbcReportText,
  type ExtractedObservation,
  type ExtractedObservationInput,
  type ObservationConfirmationPatch,
} from '../modules/extraction/index.js';
import { SessionAccessDeniedError, type ReportSessionStore } from '../modules/ingestion/index.js';
import type { NormalizationService } from '../modules/normalization/index.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

interface SessionExplanationResult {
  readonly analysisResults: readonly AnalysisResult[];
  readonly explanations: readonly GroundedExplanation[];
}

type ExplanationJobEntry =
  | {
      readonly fingerprint: string;
      readonly status: 'IN_FLIGHT';
      readonly promise: Promise<SessionExplanationResult>;
    }
  | {
      readonly fingerprint: string;
      readonly status: 'COMPLETED';
      readonly result: SessionExplanationResult;
    };

const MAX_CACHED_EXPLANATION_SESSIONS = 500;

function buildObservationsFingerprint(observations: readonly ExtractedObservation[]): string {
  const canonical = observations.map((obs) => ({
    id: obs.id,
    rawTestName: obs.rawTestName,
    rawValue: obs.rawValue,
    rawUnit: obs.rawUnit,
    rawReferenceRange: obs.rawReferenceRange,
    verificationStatus: obs.verificationStatus,
  }));
  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

function readSessionAccessToken(req: Request): string {
  const token = req.header('x-session-token');
  return typeof token === 'string' ? token.trim() : '';
}

export function createReportsController(deps: {
  sessionStore: ReportSessionStore;
  normalizationService: NormalizationService;
  analysisService: AnalysisService;
  explanationService: ExplanationService;
}) {
  const explanationJobsBySession = new Map<string, ExplanationJobEntry>();

  function setExplanationJob(sessionId: string, entry: ExplanationJobEntry): void {
    if (
      !explanationJobsBySession.has(sessionId) &&
      explanationJobsBySession.size >= MAX_CACHED_EXPLANATION_SESSIONS
    ) {
      const oldestKey = explanationJobsBySession.keys().next().value;
      if (oldestKey !== undefined) {
        explanationJobsBySession.delete(oldestKey);
      }
    }
    explanationJobsBySession.set(sessionId, entry);
  }

  return {
    createSession: (req: Request, res: Response): void => {
      const validated = res.locals['validated'] as
        { body?: { observations: ExtractedObservationInput[] } } | undefined;
      const body = validated?.body ?? (req.body as { observations: ExtractedObservationInput[] });
      const session = deps.sessionStore.createSession(body.observations);
      const normalized = deps.normalizationService.normalizeObservations(session.observations);
      sendSuccess(res, 201, {
        ...session,
        normalized,
      });
    },

    uploadPdfSession: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const uploadedFile = req.file;
        if (uploadedFile === undefined) {
          throw new BadRequestError('PDF file is required in multipart field "file"');
        }

        const pdfResult = await extractTextFromPdfBuffer(uploadedFile.buffer);
        const parsed = parseCbcReportLines(pdfResult.lines, deps.normalizationService);
        const session = deps.sessionStore.createSession(parsed.observations);
        const normalized = deps.normalizationService.normalizeObservations(session.observations);

        sendSuccess(res, 201, {
          ...session,
          totalPages: pdfResult.totalPages,
          skippedLinesCount: parsed.skippedLinesCount,
          warnings: parsed.warnings,
          normalized,
        });
      } catch (err) {
        next(err);
      }
    },

    parseTextSession: (_req: Request, res: Response): void => {
      const validated = res.locals['validated'] as { body?: { reportText: string } } | undefined;
      const reportText = validated?.body?.reportText ?? '';
      const parsed = parseCbcReportText(reportText, deps.normalizationService);
      const session = deps.sessionStore.createSession(parsed.observations);
      const normalized = deps.normalizationService.normalizeObservations(session.observations);

      sendSuccess(res, 201, {
        ...session,
        skippedLinesCount: parsed.skippedLinesCount,
        warnings: parsed.warnings,
        normalized,
      });
    },

    getSession: (req: Request, res: Response, next: NextFunction): void => {
      try {
        const validated = res.locals['validated'] as { params?: { sessionId: string } } | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        sendSuccess(res, 200, session);
      } catch (err) {
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },

    deleteSession: (req: Request, res: Response, next: NextFunction): void => {
      try {
        const validated = res.locals['validated'] as { params?: { sessionId: string } } | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const token = readSessionAccessToken(req);
        deps.sessionStore.deleteSession(sessionId, token);
        explanationJobsBySession.delete(sessionId);
        sendSuccess(res, 200, { deleted: true, sessionId });
      } catch (err) {
        if (err instanceof NotFoundError) {
          const sessionId =
            typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '';
          explanationJobsBySession.delete(sessionId);
        }
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },

    addManualObservation: (req: Request, res: Response, next: NextFunction): void => {
      try {
        const validated = res.locals['validated'] as
          | {
              params?: { sessionId: string };
              body?: ExtractedObservationInput;
            }
          | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const observationInput = validated?.body ?? (req.body as ExtractedObservationInput);
        const token = readSessionAccessToken(req);

        const updated = deps.sessionStore.addObservation(sessionId, token, {
          ...observationInput,
          verificationStatus: observationInput.verificationStatus ?? 'CONFIRMED',
        });
        explanationJobsBySession.delete(sessionId);
        const normalized = deps.normalizationService.normalizeObservations(updated.observations);
        sendSuccess(res, 201, {
          ...updated,
          normalized,
        });
      } catch (err) {
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },

    confirmObservation: (req: Request, res: Response, next: NextFunction): void => {
      try {
        const validated = res.locals['validated'] as
          | {
              params?: { sessionId: string; observationId: string };
              body?: ObservationConfirmationPatch;
            }
          | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const observationId =
          validated?.params?.observationId ??
          (typeof req.params['observationId'] === 'string' ? req.params['observationId'] : '');
        const patch = validated?.body ?? (req.body as ObservationConfirmationPatch);
        const token = readSessionAccessToken(req);

        const updated = deps.sessionStore.confirmObservation(
          sessionId,
          token,
          observationId,
          patch,
        );
        explanationJobsBySession.delete(sessionId);
        const normalized = deps.normalizationService.normalizeObservations(updated.observations);
        sendSuccess(res, 200, {
          ...updated,
          normalized,
        });
      } catch (err) {
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },

    getNormalizedObservations: (req: Request, res: Response, next: NextFunction): void => {
      try {
        const validated = res.locals['validated'] as { params?: { sessionId: string } } | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        const normalized = deps.normalizationService.normalizeObservations(session.observations);

        sendSuccess(res, 200, {
          sessionId: session.sessionId,
          normalized,
        });
      } catch (err) {
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },

    analyzeSession: (req: Request, res: Response, next: NextFunction): void => {
      try {
        const validated = res.locals['validated'] as { params?: { sessionId: string } } | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        const results = deps.analysisService.analyzeObservations(session.observations);

        sendSuccess(res, 200, {
          sessionId: session.sessionId,
          results,
        });
      } catch (err) {
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },

    explainSession: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const validated = res.locals['validated'] as { params?: { sessionId: string } } | undefined;
      const sessionId =
        validated?.params?.sessionId ??
        (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
      const token = readSessionAccessToken(req);

      try {
        const session = deps.sessionStore.getSession(sessionId, token);
        const fingerprint = buildObservationsFingerprint(session.observations);
        const existingJob = explanationJobsBySession.get(sessionId);

        let result: SessionExplanationResult;
        if (existingJob?.fingerprint === fingerprint) {
          if (existingJob.status === 'COMPLETED') {
            result = existingJob.result;
          } else {
            result = await existingJob.promise;
            deps.sessionStore.getSession(sessionId, token);
          }
        } else {
          const jobHolder: { promise?: Promise<SessionExplanationResult> } = {};
          const jobPromise = (async (): Promise<SessionExplanationResult> => {
            await Promise.resolve();
            try {
              const analysisResults = deps.analysisService.analyzeObservations(
                session.observations,
              );
              const explanations =
                await deps.explanationService.explainAnalysisResults(analysisResults);
              const computed: SessionExplanationResult = { analysisResults, explanations };
              const current = explanationJobsBySession.get(sessionId);
              if (current?.status === 'IN_FLIGHT' && current.promise === jobHolder.promise) {
                setExplanationJob(sessionId, {
                  fingerprint,
                  status: 'COMPLETED',
                  result: computed,
                });
              }
              return computed;
            } catch (jobErr) {
              const current = explanationJobsBySession.get(sessionId);
              if (current?.status === 'IN_FLIGHT' && current.promise === jobHolder.promise) {
                explanationJobsBySession.delete(sessionId);
              }
              throw jobErr;
            }
          })();

          jobHolder.promise = jobPromise;
          setExplanationJob(sessionId, {
            fingerprint,
            status: 'IN_FLIGHT',
            promise: jobPromise,
          });
          result = await jobPromise;
          deps.sessionStore.getSession(sessionId, token);
        }

        if (!res.writableEnded) {
          sendSuccess(res, 200, {
            sessionId: session.sessionId,
            analysisResults: result.analysisResults,
            explanations: result.explanations,
          });
        }
      } catch (err) {
        if (err instanceof NotFoundError) {
          explanationJobsBySession.delete(sessionId);
        }
        if (res.writableEnded) {
          return;
        }
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },
  };
}
