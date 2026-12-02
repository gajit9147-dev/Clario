import type { NextFunction, Request, Response } from 'express';
import { AppError, type ErrorCode, type ErrorDetail } from '../utils/errors.js';

interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    details?: readonly ErrorDetail[];
    requestId: string;
  };
}

function isBodyParserSyntaxError(
  err: unknown,
): err is SyntaxError & { status?: number; type?: string } {
  return (
    err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400
  );
}

function isPayloadTooLargeError(err: unknown): err is Error & { status?: number; type?: string } {
  return (
    err instanceof Error &&
    (('status' in err && (err as { status?: number }).status === 413) ||
      ('type' in err && (err as { type?: string }).type === 'entity.too.large'))
  );
}

export function createErrorHandler(nodeEnv: 'development' | 'test' | 'production') {
  return (err: unknown, _req: Request, res: Response, _next: NextFunction): void => {
    const requestId =
      typeof res.locals['requestId'] === 'string' ? res.locals['requestId'] : 'unknown';

    if (err instanceof AppError) {
      const payload: ErrorEnvelope = {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
          requestId,
        },
      };
      res.status(err.statusCode).json(payload);
      return;
    }

    if (isPayloadTooLargeError(err)) {
      const payload: ErrorEnvelope = {
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request payload exceeds maximum allowed size',
          requestId,
        },
      };
      res.status(413).json(payload);
      return;
    }

    if (isBodyParserSyntaxError(err)) {
      const payload: ErrorEnvelope = {
        error: {
          code: 'BAD_REQUEST',
          message: 'Malformed JSON request body',
          requestId,
        },
      };
      res.status(400).json(payload);
      return;
    }

    if (nodeEnv !== 'test') {
      const safeMsg = err instanceof Error ? err.message : 'Unknown error';
      console.error(`[${requestId}] Unhandled error: ${safeMsg}`);
    }

    const payload: ErrorEnvelope = {
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
        requestId,
      },
    };
    res.status(500).json(payload);
  };
}
