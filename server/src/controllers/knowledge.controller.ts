import type { NextFunction, Request, Response } from 'express';
import type { KnowledgeService } from '../modules/knowledge/index.js';
import { NotFoundError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

export function createKnowledgeController(knowledgeService: KnowledgeService) {
  return {
    listConcepts: (_req: Request, res: Response): void => {
      const concepts = knowledgeService.listConcepts();
      sendSuccess(res, 200, {
        count: concepts.length,
        concepts,
      });
    },

    getConceptByCode: (req: Request, res: Response, next: NextFunction): void => {
      const validated = res.locals['validated'] as { params?: { code: string } } | undefined;
      const paramCode = typeof req.params['code'] === 'string' ? req.params['code'] : '';
      const rawCode = validated?.params?.code ?? paramCode;
      const result = knowledgeService.getConceptByCode(rawCode);

      if (!result) {
        next(new NotFoundError(`Medical concept not found for code "${rawCode.trim()}"`));
        return;
      }

      sendSuccess(res, 200, result);
    },

    lookupConcept: (req: Request, res: Response, next: NextFunction): void => {
      const validated = res.locals['validated'] as { query?: { q: string } } | undefined;
      const queryValue =
        validated?.query?.q ?? (typeof req.query['q'] === 'string' ? req.query['q'] : '');
      const result = knowledgeService.lookupConcept(queryValue);

      if (!result) {
        next(new NotFoundError(`No medical concept matched query "${queryValue.trim()}"`));
        return;
      }

      sendSuccess(res, 200, result);
    },
  };
}
