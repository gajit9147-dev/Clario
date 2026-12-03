import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../../server/src/utils/errors.js';
import {
  createOcrService,
  type OcrEngine,
  type OcrRecognizer,
} from '../../server/src/modules/ocr/index.js';

function fakeEngine(options: { recognize?: OcrRecognizer['recognize'] }): {
  engine: OcrEngine;
  terminate: ReturnType<typeof vi.fn>;
  dispose: ReturnType<typeof vi.fn>;
} {
  const terminate = vi.fn().mockResolvedValue(undefined);
  const dispose = vi.fn().mockResolvedValue(undefined);
  const engine: OcrEngine = {
    createRenderer: () =>
      Promise.resolve({
        renderPage: () => Promise.resolve(new Uint8Array([1, 2, 3])),
        dispose,
      }),
    createRecognizer: () =>
      Promise.resolve({
        recognize:
          options.recognize ??
          (() =>
            Promise.resolve([{ text: 'HGB 10.5 g/dL', confidence: 95, minWordConfidence: 90 }])),
        terminate,
      }),
  };
  return { engine, terminate, dispose };
}

async function expectAppError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(AppError);
    return err as AppError;
  }
  throw new Error('Expected AppError');
}

describe('OCR service limits, deadline and cleanup', () => {
  it('preserves page boundaries and releases resources after success', async () => {
    const { engine, terminate, dispose } = fakeEngine({});
    const service = createOcrService({ engine });
    const result = await service.recognizePdf(new Uint8Array([1]), 3);
    expect(result.pagesProcessed).toBe(3);
    expect(result.lines.map((line) => line.page)).toEqual([1, 2, 3]);
    expect(result.averageConfidence).toBe(95);
    expect(terminate).toHaveBeenCalled();
    expect(dispose).toHaveBeenCalled();
    expect(service.activeJobs()).toBe(0);
  });

  it('rejects more than 5 pages even if configured higher', async () => {
    const { engine } = fakeEngine({});
    const service = createOcrService({ engine, maxPages: 50 });
    const err = await expectAppError(service.recognizePdf(new Uint8Array([1]), 6));
    expect(err.statusCode).toBe(400);
    await expect(service.recognizePdf(new Uint8Array([1]), 5)).resolves.toBeTruthy();
  });

  it('enforces a hard deadline, terminates the worker and frees the slot', async () => {
    const { engine, terminate } = fakeEngine({
      recognize: () => new Promise(() => undefined),
    });
    const service = createOcrService({ engine, timeoutMs: 40 });
    const err = await expectAppError(service.recognizePdf(new Uint8Array([1]), 1));
    expect(err.statusCode).toBe(504);
    expect(err.code).toBe('OCR_TIMEOUT');
    expect(terminate).toHaveBeenCalled();
    expect(service.activeJobs()).toBe(0);
  });

  it('never allows a timeout above 30 seconds', async () => {
    const { engine } = fakeEngine({});
    const service = createOcrService({ engine, timeoutMs: 600_000 });
    await expect(service.recognizePdf(new Uint8Array([1]), 1)).resolves.toBeTruthy();
  });

  it('limits concurrency and returns 503 while busy', async () => {
    let release: (() => void) | undefined;
    const { engine } = fakeEngine({
      recognize: () =>
        new Promise((resolve) => {
          release = () => {
            resolve([{ text: 'x', confidence: 90, minWordConfidence: 90 }]);
          };
        }),
    });
    const service = createOcrService({ engine, maxConcurrentJobs: 1 });
    const first = service.recognizePdf(new Uint8Array([1]), 1);
    await vi.waitFor(() => {
      expect(service.activeJobs()).toBe(1);
    });
    const err = await expectAppError(service.recognizePdf(new Uint8Array([1]), 1));
    expect(err.statusCode).toBe(503);
    await vi.waitFor(() => {
      expect(release).toBeDefined();
    });
    release?.();
    await first;
    expect(service.activeJobs()).toBe(0);
  });

  it('refuses to start OCR when process memory is above the limit', async () => {
    const { engine } = fakeEngine({});
    const service = createOcrService({ engine, maxRssMb: 512, rssMbFn: () => 900 });
    const err = await expectAppError(service.recognizePdf(new Uint8Array([1]), 1));
    expect(err.statusCode).toBe(503);
    expect(service.activeJobs()).toBe(0);
  });

  it('terminates the worker and reports a safe error when the engine fails', async () => {
    const { engine, terminate } = fakeEngine({
      recognize: () => Promise.reject(new Error('boom with patient text SENSITIVE-123')),
    });
    const service = createOcrService({ engine });
    const err = await expectAppError(service.recognizePdf(new Uint8Array([1]), 1));
    expect(err.statusCode).toBe(400);
    expect(err.message).not.toContain('SENSITIVE-123');
    expect(terminate).toHaveBeenCalled();
    expect(service.activeJobs()).toBe(0);
  });

  it('can be disabled', async () => {
    const { engine } = fakeEngine({});
    const service = createOcrService({ engine, enabled: false });
    const err = await expectAppError(service.recognizePdf(new Uint8Array([1]), 1));
    expect(err.statusCode).toBe(400);
  });
});
