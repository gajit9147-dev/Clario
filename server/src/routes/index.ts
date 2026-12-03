import { Router, type RequestHandler } from 'express';
import type { EnvConfig } from '../config/env.js';
import type { ExplanationService } from '../modules/ai/index.js';
import type { AnalysisService } from '../modules/analysis/index.js';
import type { ReportSessionStore } from '../modules/ingestion/index.js';
import type { KnowledgeService } from '../modules/knowledge/index.js';
import type { NormalizationService } from '../modules/normalization/index.js';
import type { OcrService } from '../modules/ocr/index.js';
import { createHealthRouter } from './health.routes.js';
import { createKnowledgeRouter } from './knowledge.routes.js';
import { createReportsRouter } from './reports.routes.js';

export function createApiRouter(deps: {
  env: EnvConfig;
  knowledgeService: KnowledgeService;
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

  router.use('/health', createHealthRouter(deps.env));
  router.use('/knowledge', createKnowledgeRouter(deps.knowledgeService));
  router.use(
    '/reports',
    createReportsRouter({
      sessionStore: deps.sessionStore,
      normalizationService: deps.normalizationService,
      analysisService: deps.analysisService,
      explanationService: deps.explanationService,
      explanationRateLimiter: deps.explanationRateLimiter,
      uploadRateLimiter: deps.uploadRateLimiter,
      sessionCreateRateLimiter: deps.sessionCreateRateLimiter,
      ocrService: deps.ocrService,
    }),
  );

  return router;
}
