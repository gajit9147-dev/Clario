import type { Request, Response } from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter, normalizeClientKey } from '../../server/src/middleware/rateLimiter.js';
import { AppError } from '../../server/src/utils/errors.js';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function invokeLimiter(
  limiter: ReturnType<typeof createRateLimiter>,
  ip: string,
): { error: unknown; setHeader: ReturnType<typeof vi.fn> } {
  const next = vi.fn();
  const setHeader = vi.fn();
  limiter({ ip } as unknown as Request, { setHeader } as unknown as Response, next);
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

describe('rate limiter sliding-window behavior', () => {
  it('rejects requests past the per-client budget and admits them again after the window passes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-03T12:00:00.000Z'));
    const limiter = createRateLimiter({ windowMs: 1_000, maxRequests: 2 });

    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();
    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();

    const limited = invokeLimiter(limiter, '192.0.2.1');
    expect(limited.error).toBeInstanceOf(AppError);
    expect((limited.error as AppError).statusCode).toBe(429);
    expect((limited.error as AppError).code).toBe('RATE_LIMITED');
    expect(limited.setHeader).toHaveBeenCalledWith('Retry-After', '1');

    // A rejected retry must not extend the window: after the original window
    // expires the client is admitted again.
    vi.advanceTimersByTime(500);
    expect((invokeLimiter(limiter, '192.0.2.1').error as AppError).statusCode).toBe(429);
    vi.advanceTimersByTime(501);
    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();
  });

  it('shares one bucket across requests without a client IP', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 1 });

    const next = vi.fn();
    const setHeader = vi.fn();
    const anonymousRequest = {} as unknown as Request;
    const response = { setHeader } as unknown as Response;

    limiter(anonymousRequest, response, next);
    limiter(anonymousRequest, response, next);

    expect((next.mock.calls[1]?.[0] as AppError).statusCode).toBe(429);
  });
});

describe('rate limiter client key normalization', () => {
  it('buckets IPv6 clients by /64 so rotating host addresses cannot dodge the limit', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 2, maxTrackedClients: 5 });
    expect(invokeLimiter(limiter, '2001:db8:1:2::1').error).toBeUndefined();
    expect(invokeLimiter(limiter, '2001:db8:1:2:aaaa:bbbb:cccc:dddd').error).toBeUndefined();
    const third = invokeLimiter(limiter, '2001:0db8:0001:0002:ffff::9');
    expect((third.error as AppError).statusCode).toBe(429);
    // A different /64 is a different client.
    expect(invokeLimiter(limiter, '2001:db8:1:3::1').error).toBeUndefined();
  });

  it('cannot fill the client table from one IPv6 /64', () => {
    const limiter = createRateLimiter({ windowMs: 60_000, maxRequests: 100, maxTrackedClients: 2 });
    for (let i = 1; i <= 50; i += 1) {
      expect(invokeLimiter(limiter, `2001:db8:9:9::${i.toString(16)}`).error).toBeUndefined();
    }
    expect(invokeLimiter(limiter, '192.0.2.1').error).toBeUndefined();
  });

  it('treats IPv4-mapped IPv6 addresses as their IPv4 address', () => {
    expect(normalizeClientKey('::ffff:192.0.2.7')).toBe('192.0.2.7');
    expect(normalizeClientKey('192.0.2.7')).toBe('192.0.2.7');
    expect(normalizeClientKey(undefined)).toBe('unknown');
    expect(normalizeClientKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  });
});
