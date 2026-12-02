import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { ValidationError, type ErrorDetail } from '../utils/errors.js';

export interface RequestValidationSchemas {
  params?: ZodTypeAny;
  query?: ZodTypeAny;
  body?: ZodTypeAny;
}

export function validateRequest(schemas: RequestValidationSchemas) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const details: ErrorDetail[] = [];
    const validated: { params?: unknown; query?: unknown; body?: unknown } = {};

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            path: ['params', ...issue.path.map(String)].join('.'),
            message: issue.message,
          });
        }
      } else {
        validated.params = result.data;
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            path: ['query', ...issue.path.map(String)].join('.'),
            message: issue.message,
          });
        }
      } else {
        validated.query = result.data;
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (!result.success) {
        for (const issue of result.error.issues) {
          details.push({
            path: ['body', ...issue.path.map(String)].join('.'),
            message: issue.message,
          });
        }
      } else {
        validated.body = result.data;
      }
    }

    if (details.length > 0) {
      next(new ValidationError('Invalid request parameters', details));
      return;
    }

    res.locals['validated'] = validated;
    next();
  };
}
