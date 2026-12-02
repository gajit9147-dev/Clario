import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors.js';

export interface RateLimiterOptions {
  readonly windowMs: number;
  readonly maxRequests: number;
  readonly maxTrackedClients?: number;
}

const DEFAULT_MAX_TRACKED_CLIENTS = 1000;

export function createRateLimiter(options: RateLimiterOptions) {
  const hitsByClient = new Map<string, number[]>();
  const maxTrackedClients = options.maxTrackedClients ?? DEFAULT_MAX_TRACKED_CLIENTS;

  function pruneExpiredClients(windowStart: number): void {
    for (const [key, timestamps] of hitsByClient.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) {
        hitsByClient.delete(key);
      } else {
        hitsByClient.set(key, active);
      }
    }
  }

  return (req: Request, res: Response, next: NextFunction): void => {
    const clientKey = req.ip ?? 'unknown';
    const now = Date.now();
    const windowStart = now - options.windowMs;

    if (hitsByClient.size > maxTrackedClients) {
      pruneExpiredClients(windowStart);
    }

    const recentHits = (hitsByClient.get(clientKey) ?? []).filter((ts) => ts > windowStart);
    if (recentHits.length >= options.maxRequests) {
      hitsByClient.set(clientKey, recentHits);
      const oldest = recentHits[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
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
