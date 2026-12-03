import type { NextFunction, Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter } from '../../server/src/middleware/rateLimiter.js';
import { AppError } from '../../server/src/utils/errors.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function invokeLimiter(
  limiter: ReturnType<typeof createRateLimiter>,
  ip: string,
): { error: unknown; setHeader: ReturnType<typeof vi.fn> } {
  const next = vi.fn<NextFunction>();
  const setHeader = vi.fn();
  limiter({ ip } as Request, { setHeader } as unknown as Response, next);
  return { error: next.mock.calls[0]?.[0], setHeader };
}

describe('rate limiter client-capacity protection', () => {
  it('never tracks more than maxTrackedClients and rejects new keys while full', () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      maxRequests: 10,
      maxTrackedClients: 2,
    });

    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();
    expect(invokeLimiter(limiter, '192.0.2.2').error).toBeUndefined();

    const saturated = invokeLimiter(limiter, '192.0.2.3');
    expect(saturated.error).toBeInstanceOf(AppError);
    expect((saturated.error as AppError).statusCode).toBe(503);
    expect((saturated.error as AppError).code).toBe('SERVICE_UNAVAILABLE');
    expect(saturated.setHeader).toHaveBeenCalledWith('Retry-After', '60');

    // Existing clients remain rate-limited normally while the map is at capacity.
    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();
  });

  it('reclaims expired client entries before admitting a new client', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'));
    const limiter = createRateLimiter({
      windowMs: 1_000,
      maxRequests: 10,
      maxTrackedClients: 1,
    });

    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();
    const full = invokeLimiter(limiter, '192.0.2.2');
    expect((full.error as AppError).statusCode).toBe(503);

    vi.advanceTimersByTime(1_001);
    expect(invokeLimiter(limiter, '192.0.2.2').error).toBeUndefined();
  });

  it('rejects an invalid client-map capacity at construction time', () => {
    expect(() =>
      createRateLimiter({ windowMs: 1_000, maxRequests: 1, maxTrackedClients: 0 }),
    ).toThrow(/maxTrackedClients must be a positive safe integer/);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid windowMs value %s',
    (windowMs) => {
      expect(() => createRateLimiter({ windowMs, maxRequests: 1 })).toThrow(
        /windowMs must be a positive safe integer/,
      );
    },
  );

  it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejects invalid maxRequests value %s',
    (maxRequests) => {
      expect(() => createRateLimiter({ windowMs: 1_000, maxRequests })).toThrow(
        /maxRequests must be a positive safe integer/,
      );
    },
  );
});
