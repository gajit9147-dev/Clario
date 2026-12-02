import { describe, expect, it } from 'vitest';
import { loadEnvConfig } from '../../server/src/config/env.js';
import {
  BadRequestError,
  InternalError,
  NotFoundError,
  ValidationError,
} from '../../server/src/utils/errors.js';

describe('Environment Validation & Error Hierarchy', () => {
  it('loads valid environment defaults', () => {
    const config = loadEnvConfig({});
    expect(config.NODE_ENV).toBe('development');
    expect(config.PORT).toBe(4000);
    expect(config.TRUST_PROXY).toBe(false);
    expect(config.CORS_ORIGIN).toBe('http://localhost:5173');
  });

  it('parses valid TRUST_PROXY topologies', () => {
    expect(loadEnvConfig({ TRUST_PROXY: 'false' }).TRUST_PROXY).toBe(false);
    expect(loadEnvConfig({ TRUST_PROXY: '0' }).TRUST_PROXY).toBe(false);
    expect(loadEnvConfig({ TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(loadEnvConfig({ TRUST_PROXY: 'loopback' }).TRUST_PROXY).toBe('loopback');
    expect(loadEnvConfig({ TRUST_PROXY: '127.0.0.1, 10.0.0.0/8' }).TRUST_PROXY).toEqual([
      '127.0.0.1',
      '10.0.0.0/8',
    ]);
  });

  it('throws on invalid environment values', () => {
    expect(() => loadEnvConfig({ PORT: '99999' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnvConfig({ NODE_ENV: 'staging' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ CORS_ORIGIN: '   ' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ TRUST_PROXY: 'true' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ TRUST_PROXY: '   ' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ TRUST_PROXY: '-1' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnvConfig({ TRUST_PROXY: '11' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnvConfig({ TRUST_PROXY: '1.5' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ TRUST_PROXY: 'invalid-proxy' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ TRUST_PROXY: '10.0.0.0/33' })).toThrow(
      /Invalid environment configuration/,
    );
    expect(() => loadEnvConfig({ TRUST_PROXY: '127.0.0.1,' })).toThrow(
      /Invalid environment configuration/,
    );
  });

  it('constructs typed operational and internal AppError subclasses', () => {
    const validationErr = new ValidationError('Invalid input', [
      { path: 'query.q', message: 'Required' },
    ]);
    expect(validationErr.statusCode).toBe(400);
    expect(validationErr.code).toBe('VALIDATION_ERROR');
    expect(validationErr.isOperational).toBe(true);

    const badReq = new BadRequestError('Malformed payload');
    expect(badReq.statusCode).toBe(400);
    expect(badReq.code).toBe('BAD_REQUEST');

    const notFound = new NotFoundError('Missing item');
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBe('NOT_FOUND');

    const internal = new InternalError();
    expect(internal.statusCode).toBe(500);
    expect(internal.isOperational).toBe(false);
  });
});
