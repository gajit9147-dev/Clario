import { Router, type RequestHandler } from 'express';
import { createReportsController } from '../controllers/reports.controller.js';
import { pdfUploadMiddleware } from '../middleware/pdfUpload.js';
import { validateRequest } from '../middleware/validateRequest.js';
import type { ExplanationService } from '../modules/ai/index.js';
import type { AnalysisService } from '../modules/analysis/index.js';
import type { ReportSessionStore } from '../modules/ingestion/index.js';
import type { NormalizationService } from '../modules/normalization/index.js';
import type { OcrService } from '../modules/ocr/index.js';
import {
  addManualObservationBodySchema,
  confirmObservationBodySchema,
  createReportSessionBodySchema,
  observationParamsSchema,
  parseTextReportBodySchema,
  sessionParamsSchema,
} from '../schemas/reports.request.schema.js';

export function createReportsRouter(deps: {
  sessionStore: ReportSessionStore;
  normalizationService: NormalizationService;
  analysisService: AnalysisService;
  explanationService: ExplanationService;
  explanationRateLimiter: RequestHandler;
  uploadRateLimiter: RequestHandler;
  sessionCreateRateLimiter: RequestHandler;
  ocrService: OcrService;
}): Router {
  const router = Router();
  const controller = createReportsController({
    sessionStore: deps.sessionStore,
    normalizationService: deps.normalizationService,
    analysisService: deps.analysisService,
    explanationService: deps.explanationService,
    ocrService: deps.ocrService,
  });

  router.post(
    '/sessions',
    deps.sessionCreateRateLimiter,
    validateRequest({ body: createReportSessionBodySchema }),
    controller.createSession,
  );

  router.post(
    '/sessions/upload-pdf',
    deps.uploadRateLimiter,
    pdfUploadMiddleware,
    (req, res, next) => {
      void controller.uploadPdfSession(req, res, next);
    },
  );

  router.post(
    '/sessions/parse-text',
    deps.uploadRateLimiter,
    validateRequest({ body: parseTextReportBodySchema }),
    controller.parseTextSession,
  );

  router.get(
    '/sessions/:sessionId',
    validateRequest({ params: sessionParamsSchema }),
    controller.getSession,
  );

  router.delete(
    '/sessions/:sessionId',
    validateRequest({ params: sessionParamsSchema }),
    controller.deleteSession,
  );

  router.post(
    '/sessions/:sessionId/observations',
    validateRequest({
      params: sessionParamsSchema,
      body: addManualObservationBodySchema,
    }),
    controller.addManualObservation,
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
    '/sessions/:sessionId/normalized',
    validateRequest({ params: sessionParamsSchema }),
    controller.getNormalizedObservations,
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
