import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClarioApiClient, resolveApiBaseUrl } from '../src/services/apiClient';

const okEnvelope = { data: { deleted: true, sessionId: 's1' }, meta: { requestId: 'r1' } };

function mockFetch() {
  return vi.fn((_input: string | URL | Request) =>
    Promise.resolve(
      new Response(JSON.stringify(okEnvelope), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  );
}

const credentials = { sessionId: 's1', accessToken: 't1', expiresAt: '2099-01-01T00:00:00.000Z' };

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('resolveApiBaseUrl', () => {
  it('defaults to /api/v1 for undefined, empty, blank and stringified-undefined values', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('/api/v1');
    expect(resolveApiBaseUrl('')).toBe('/api/v1');
    expect(resolveApiBaseUrl('   ')).toBe('/api/v1');
    expect(resolveApiBaseUrl('undefined')).toBe('/api/v1');
  });

  it('accepts a configured absolute https URL and trims it', () => {
    expect(resolveApiBaseUrl('  https://clario.onrender.com/api/v1  ')).toBe(
      'https://clario.onrender.com/api/v1',
    );
  });

  it('removes trailing slashes', () => {
    expect(resolveApiBaseUrl('https://clario.onrender.com/api/v1/')).toBe(
      'https://clario.onrender.com/api/v1',
    );
    expect(resolveApiBaseUrl('/api/v1/')).toBe('/api/v1');
  });

  it('rejects invalid values', () => {
    expect(() => resolveApiBaseUrl('clario.onrender.com/api/v1')).toThrow(
      /Invalid VITE_API_BASE_URL/,
    );
    expect(() => resolveApiBaseUrl('ftp://clario.example/api')).toThrow(/http\(s\)/);
    expect(() => resolveApiBaseUrl('//evil.example/api')).toThrow();
    expect(() => resolveApiBaseUrl('https://user:pw@clario.example/api')).toThrow();
    expect(() => resolveApiBaseUrl('https://clario.example/api?x=1')).toThrow();
  });
});

describe('createClarioApiClient base URL', () => {
  it('uses /api/v1 when VITE_API_BASE_URL is not set', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    const fetchFn = mockFetch();
    await createClarioApiClient({ fetchFn }).deleteSession(credentials);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/api/v1/reports/sessions/s1');
  });

  it('uses VITE_API_BASE_URL when configured', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://clario.onrender.com/api/v1/');
    const fetchFn = mockFetch();
    await createClarioApiClient({ fetchFn }).deleteSession(credentials);
    expect(fetchFn.mock.calls[0]?.[0]).toBe(
      'https://clario.onrender.com/api/v1/reports/sessions/s1',
    );
  });

  it('explicit baseUrl config overrides the env value', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://clario.onrender.com/api/v1');
    const fetchFn = mockFetch();
    await createClarioApiClient({ baseUrl: '/custom', fetchFn }).deleteSession(credentials);
    expect(fetchFn.mock.calls[0]?.[0]).toBe('/custom/reports/sessions/s1');
  });
});
