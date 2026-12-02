import type { NextFunction, Request, Response } from 'express';
import type { ExplanationService } from '../modules/ai/index.js';
import type { AnalysisService } from '../modules/analysis/index.js';
import type {
  ExtractedObservationInput,
  ObservationConfirmationPatch,
} from '../modules/extraction/index.js';
import { SessionAccessDeniedError, type ReportSessionStore } from '../modules/ingestion/index.js';
import { ForbiddenError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

function readSessionAccessToken(req: Request): string {
  const token = req.header('x-session-token');
  return typeof token === 'string' ? token.trim() : '';
}

export function createReportsController(deps: {
  sessionStore: ReportSessionStore;
  analysisService: AnalysisService;
  explanationService: ExplanationService;
}) {
  return {
    createSession: (req: Request, res: Response): void => {
      const validated = res.locals['validated'] as
        { body?: { observations: ExtractedObservationInput[] } } | undefined;
      const body = validated?.body ?? (req.body as { observations: ExtractedObservationInput[] });
      const session = deps.sessionStore.createSession(body.observations);
      sendSuccess(res, 201, session);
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
        sendSuccess(res, 200, updated);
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
      try {
        const validated = res.locals['validated'] as { params?: { sessionId: string } } | undefined;
        const sessionId =
          validated?.params?.sessionId ??
          (typeof req.params['sessionId'] === 'string' ? req.params['sessionId'] : '');
        const token = readSessionAccessToken(req);
        const session = deps.sessionStore.getSession(sessionId, token);
        const analysisResults = deps.analysisService.analyzeObservations(session.observations);
        const explanations = await deps.explanationService.explainAnalysisResults(analysisResults);

        sendSuccess(res, 200, {
          sessionId: session.sessionId,
          analysisResults,
          explanations,
        });
      } catch (err) {
        if (err instanceof SessionAccessDeniedError) {
          next(new ForbiddenError(err.message));
          return;
        }
        next(err);
      }
    },
  };
}
