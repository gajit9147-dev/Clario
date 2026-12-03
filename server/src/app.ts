import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { EnvConfig } from './config/env.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFoundHandler.js';
import { createRateLimiter } from './middleware/rateLimiter.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import {
  createExplanationService,
  createHttpGeminiClient,
  type GeminiClient,
} from './modules/ai/index.js';
import { createAnalysisService } from './modules/analysis/index.js';
import {
  createInMemoryReportSessionStore,
  type ReportSessionStore,
} from './modules/ingestion/index.js';
import {
  loadKnowledgeServiceFromDirectory,
  type KnowledgeService,
} from './modules/knowledge/index.js';
import { createNormalizationService } from './modules/normalization/index.js';
import { createOcrService, createTesseractEngine, type OcrService } from './modules/ocr/index.js';
import { createRagService } from './modules/rag/index.js';
import { createApiRouter } from './routes/index.js';

export interface CreateAppOptions {
  env: EnvConfig;
  knowledgeService?: KnowledgeService;
  geminiClient?: GeminiClient;
  sessionStore?: ReportSessionStore;
  ocrService?: OcrService;
}

export function createApp(options: CreateAppOptions): Express {
  const { env } = options;
  const knowledgeService =
    options.knowledgeService ?? loadKnowledgeServiceFromDirectory(env.resolvedKnowledgeDir);
  const normalizationService = createNormalizationService(knowledgeService);
  const analysisService = createAnalysisService(normalizationService);
  const ragService = createRagService(knowledgeService);
  const geminiClient =
    options.geminiClient ??
    createHttpGeminiClient({
      apiKey: env.GEMINI_API_KEY,
      model: env.GEMINI_MODEL,
      timeoutMs: env.GEMINI_TIMEOUT_MS,
      maxRetries: env.GEMINI_MAX_RETRIES,
    });
  const explanationService = createExplanationService({ ragService, geminiClient });
  const sessionStore =
    options.sessionStore ??
    createInMemoryReportSessionStore({
      ttlMs: env.SESSION_TTL_MS,
      cleanupIntervalMs: env.SESSION_CLEANUP_INTERVAL_MS,
    });
  const ocrService =
    options.ocrService ??
    createOcrService({
      engine: createTesseractEngine(),
      enabled: env.OCR_ENABLED,
      maxPages: env.OCR_MAX_PAGES,
      timeoutMs: env.OCR_TIMEOUT_MS,
      maxConcurrentJobs: env.OCR_MAX_CONCURRENT_JOBS,
      maxRssMb: env.OCR_MAX_RSS_MB,
    });
  const uploadRateLimiter = createRateLimiter({
    windowMs: env.UPLOAD_RATE_LIMIT_WINDOW_MS,
    maxRequests: env.UPLOAD_RATE_LIMIT_MAX,
  });
  const sessionCreateRateLimiter = createRateLimiter({
    windowMs: env.SESSION_CREATE_RATE_LIMIT_WINDOW_MS,
    maxRequests: env.SESSION_CREATE_RATE_LIMIT_MAX,
  });
  const explanationRateLimiter = createRateLimiter({
    windowMs: env.AI_RATE_LIMIT_WINDOW_MS,
    maxRequests: env.AI_RATE_LIMIT_MAX,
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY);

  app.use(requestIdMiddleware);
  app.use(helmet());

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);

  app.use(
    cors({
      origin(origin, callback) {
        if (origin === undefined || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: false,
    }),
  );

  app.use(express.json({ limit: '100kb' }));

  // Responses carry medical report values and session data: never let browsers or shared
  // caches keep them.
  app.use('/api/v1', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  app.use(
    '/api/v1',
    createApiRouter({
      env,
      knowledgeService,
      sessionStore,
      normalizationService,
      analysisService,
      explanationService,
      explanationRateLimiter,
      uploadRateLimiter,
      sessionCreateRateLimiter,
      ocrService,
    }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(env.NODE_ENV));

  return app;
}
