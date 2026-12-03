import type { NextFunction, Request, Response } from 'express';
import { AppError, ServiceUnavailableError } from '../utils/errors.js';

export interface RateLimiterOptions {
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly maxTrackedClients?: number;
}

const DEFAULT_MAX_TRACKED_CLIENTS = 1000;

export function createRateLimiter(options: RateLimiterOptions) {
  const hitsByClient = new Map<string, number[]>();
  const maxTrackedClients =
    options.maxTrackedClients ?? DEFAULT_MAX_TRACKED_CLIENTS;

  if (!Number.isSafeInteger(options.windowMs) || options.windowMs < 1) {
    throw new RangeError('windowMs must be a positive safe integer');
  }
  if (!Number.isSafeInteger(options.maxRequests) || options.maxRequests < 1) {
    throw new RangeError('maxRequests must be a positive safe integer');
  }
  if (!Number.isSafeInteger(maxTrackedClients) || maxTrackedClients < 1) {
    throw new RangeError('maxTrackedClients must be a positive safe integer');
  }

  function pruneExpiredClients(windowStart: number): void {
    for (const [key, timestamps] of hitsByClient.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) {
        hitsByClient.delete(key);
      } else if (active.length !== timestamps.length) {
        hitsByClient.set(key, active);
      }
    }
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const clientKey = req.ip ?? 'unknown';
    const now = Date.now();
    const windowStart = now - options.windowMs;
    const knownClient = hitsByClient.has(clientKey);

    // Only scan the bounded map when a new key arrives and capacity is reached.
    // If every slot still has live traffic, fail closed instead of growing memory.
    if (!knownClient && hitsByClient.size >= maxTrackedClients) {
      pruneExpiredClients(windowStart);
      if (hitsByClient.size >= maxTrackedClients) {
        res.setHeader(
          'Retry-After',
          String(Math.max(1, Math.ceil(options.windowMs / 1000))),
        );
        next(
          new ServiceUnavailableError(
            'Rate limiter is at client capacity; please retry shortly',
          ),
        );
        return;
      }
    }

    const recentHits = (hitsByClient.get(clientKey) ?? []).filter(
      (ts) => ts > windowStart,
    );
    if (recentHits.length >= options.maxRequests) {
      hitsByClient.set(clientKey, recentHits);
      const oldest = recentHits[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + options.windowMs - now) / 1000),
      );
      res.setHeader('Retry-After', String(retryAfterSeconds));
      next(
        new AppError({
          message: 'Too many requests; please retry shortly',
          statusCode: 429,
          code: 'RATE_LIMITED',
        }),
      );
      return;
    }

    recentHits.push(now);
    hitsByClient.set(clientKey, recentHits);
    next();
  };
}
