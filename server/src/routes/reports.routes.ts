import { Router, type RequestHandler } from 'express';
import { createReportsController } from '../controllers/reports.controller.js';
import { validateRequest } from '../middleware/validateRequest.js';
import type { ExplanationService } from '../modules/ai/index.js';
import type { AnalysisService } from '../modules/analysis/index.js';
import type { ReportSessionStore } from '../modules/ingestion/index.js';
import {
  confirmObservationBodySchema,
  createReportSessionBodySchema,
  observationParamsSchema,
  sessionParamsSchema,
} from '../schemas/reports.request.schema.js';

export function createReportsRouter(deps: {
  sessionStore: ReportSessionStore;
  analysisService: AnalysisService;
  explanationService: ExplanationService;
  explanationRateLimiter: RequestHandler;
}): Router {
  const router = Router();
  const controller = createReportsController({
    sessionStore: deps.sessionStore,
    analysisService: deps.analysisService,
    explanationService: deps.explanationService,
  });

  router.post(
    '/sessions',
    validateRequest({ body: createReportSessionBodySchema }),
    controller.createSession,
  );

  router.get(
    '/sessions/:sessionId',
    validateRequest({ params: sessionParamsSchema }),
    controller.getSession,
  );

  router.patch(
    '/sessions/:sessionId/observations/:observationId/confirm',
    validateRequest({
      params: observationParamsSchema,
      body: confirmObservationBodySchema,
    }),
    controller.confirmObservation,
  );

  router.get(
    '/sessions/:sessionId/analysis',
    validateRequest({ params: sessionParamsSchema }),
    controller.analyzeSession,
  );

  router.post(
    '/sessions/:sessionId/explanations',
    deps.explanationRateLimiter,
    validateRequest({ params: sessionParamsSchema }),
    (req, res, next) => {
      void controller.explainSession(req, res, next);
    },
  );

  return router;
}
