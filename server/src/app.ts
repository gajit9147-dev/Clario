import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { EnvConfig } from './config/env.js';
import { createErrorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFoundHandler.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import {
  loadKnowledgeServiceFromDirectory,
  type KnowledgeService,
} from './modules/knowledge/index.js';
import { createApiRouter } from './routes/index.js';

export interface CreateAppOptions {
  env: EnvConfig;
  knowledgeService?: KnowledgeService;
}

export function createApp(options: CreateAppOptions): Express {
  const { env } = options;
  const knowledgeService =
    options.knowledgeService ?? loadKnowledgeServiceFromDirectory(env.resolvedKnowledgeDir);

  const app = express();
  app.disable('x-powered-by');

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

  app.use('/api/v1', createApiRouter({ env, knowledgeService }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(env.NODE_ENV));

  return app;
}
