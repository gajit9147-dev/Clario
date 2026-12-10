import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { createRateLimiter } from '../../server/src/middleware/rateLimiter.js';
import { createProcessLocalExplanationJobCache } from '../../server/src/modules/ai/explanation-job.cache.js';
import type { ExtractedObservation } from '../../server/src/modules/extraction/index.js';
import { AppError } from '../../server/src/utils/errors.js';

function createMockReqRes(ip: string): {
  req: Request;
  res: Response;
  headers: Record<string, string>;
} {
  const headers: Record<string, string> = {};
  const req = { ip } as unknown as Request;
  const res = {
    setHeader(name: string, value: string) {
      headers[name] = value;
    },
  } as unknown as Response;
  return { req, res, headers };
}

function makeObservation(value: string): ExtractedObservation {
  return {
    id: 'obs-1',
    rawTestName: 'Hemoglobin',
    rawValue: value,
    rawUnit: 'g/dL',
    rawReferenceRange: '12.0 - 16.0',
    verificationStatus: 'CONFIRMED',
    confirmedAt: '2026-12-10T00:00:00.000Z',
  };
}

describe('Rate Limiter & Explanation Job Cache', () => {
  it('sets Retry-After and resets after sliding window expires, pruning stale clients', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-10T00:00:00.000Z'));
      const limiter = createRateLimiter({
        windowMs: 10_000,
        maxRequests: 1,
        maxTrackedClients: 4,
      });

      const okCalls: unknown[] = [];
      const nextOk: NextFunction = (err?: unknown) => {
        okCalls.push(err);
      };
      const first = createMockReqRes('10.0.0.1');
      limiter(first.req, first.res, nextOk);
      expect(okCalls).toEqual([undefined]);

      const limitedCalls: unknown[] = [];
      const nextLimited: NextFunction = (err?: unknown) => {
        limitedCalls.push(err);
      };
      const second = createMockReqRes('10.0.0.1');
      limiter(second.req, second.res, nextLimited);
      const err = limitedCalls[0];
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).statusCode).toBe(429);
      expect(Number(second.headers['Retry-After'])).toBeGreaterThanOrEqual(1);

      // Advance past window and add more clients to exercise pruning above maxTrackedClients
      vi.advanceTimersByTime(11_000);
      for (const ip of ['10.0.0.2', '10.0.0.3', '10.0.0.4']) {
        const clientCalls: unknown[] = [];
        const nextClient: NextFunction = (clientErr?: unknown) => {
          clientCalls.push(clientErr);
        };
        const client = createMockReqRes(ip);
        limiter(client.req, client.res, nextClient);
        expect(clientCalls).toEqual([undefined]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('deduplicates in-flight explanation jobs, evicts oldest COMPLETED entries, and supports invalidation', async () => {
    const cache = createProcessLocalExplanationJobCache(2);
    const obsA = [makeObservation('13.5')];
    const emptyResult = { analysisResults: [], explanations: [] };

    let resolveInFlight: ((value: typeof emptyResult) => void) | undefined;
    const computeA = vi.fn(
      () =>
        new Promise<typeof emptyResult>((resolve) => {
          resolveInFlight = resolve;
        }),
    );

    const p1 = cache.runOrReuse('s1', obsA, computeA);
    const p2 = cache.runOrReuse('s1', obsA, computeA);
    await Promise.resolve();
    expect(computeA).toHaveBeenCalledTimes(1);

    resolveInFlight?.(emptyResult);
    await expect(Promise.all([p1, p2])).resolves.toEqual([emptyResult, emptyResult]);
    expect(cache.size()).toBe(1);

    // Fill cache to maxEntries (2), then add a 3rd completed session to trigger COMPLETED eviction
    await cache.runOrReuse('s2', obsA, () => Promise.resolve(emptyResult));
    await cache.runOrReuse('s3', obsA, () => Promise.resolve(emptyResult));
    expect(cache.size()).toBe(2);

    cache.invalidate('s3');
    expect(cache.size()).toBe(1);
  });
});
