import { Router } from 'express';
import { createKnowledgeController } from '../controllers/knowledge.controller.js';
import { validateRequest } from '../middleware/validateRequest.js';
import type { KnowledgeService } from '../modules/knowledge/index.js';
import {
  conceptCodeParamsSchema,
  conceptLookupQuerySchema,
} from '../schemas/knowledge.request.schema.js';

export function createKnowledgeRouter(knowledgeService: KnowledgeService): Router {
  const router = Router();
  const controller = createKnowledgeController(knowledgeService);

  router.get('/concepts', controller.listConcepts);
  router.get(
    '/concepts/:code',
    validateRequest({ params: conceptCodeParamsSchema }),
    controller.getConceptByCode,
  );
  router.get(
    '/lookup',
    validateRequest({ query: conceptLookupQuerySchema }),
    controller.lookupConcept,
  );

  return router;
}
