import { Router } from 'express';
import type { EnvConfig } from '../config/env.js';
import type { KnowledgeService } from '../modules/knowledge/index.js';
import { createHealthRouter } from './health.routes.js';
import { createKnowledgeRouter } from './knowledge.routes.js';

export function createApiRouter(deps: {
  env: EnvConfig;
  knowledgeService: KnowledgeService;
}): Router {
  const router = Router();

  router.use('/health', createHealthRouter(deps.env));
  router.use('/knowledge', createKnowledgeRouter(deps.knowledgeService));

  return router;
}
