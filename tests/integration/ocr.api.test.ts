import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import { createOcrService, type OcrEngine } from '../../server/src/modules/ocr/index.js';
import { buildMultiPageSyntheticPdf } from '../fixtures/synthetic-pdf.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const scannedPdf = fs.readFileSync(path.join(root, 'docs/demo/synthetic-cbc-scanned-report.pdf'));
const blankScan = fs.readFileSync(path.join(here, '..', 'fixtures', 'blank-scan.pdf'));
const sixPageScan = fs.readFileSync(path.join(here, '..', 'fixtures', 'scanned-6-pages.pdf'));

const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000', UPLOAD_RATE_LIMIT_MAX: '1000' });

interface UploadData {
  sessionId: string;
  accessToken: string;
  extractionMethod: string;
  ocr?: { pagesProcessed: number; averageConfidence: number };
  totalPages: number;
  warnings: string[];
  unmatchedLines: Array<{ text: string; reason: string }>;
  observations: Array<{
    id: string;
    rawTestName: string;
    rawValue: string;
    verificationStatus: string;
    provenance?: { source: string; page: number | null; confidence: number | null };
  }>;
}

function upload(app: ReturnType<typeof createApp>, file: Buffer) {
  return request(app)
    .post('/api/v1/reports/sessions/upload-pdf')
    .attach('file', file, { filename: 'report.pdf', contentType: 'application/pdf' });
}

describe('Scanned PDF OCR through the HTTP API (real tesseract.js)', () => {
  it('reads a scanned report, keeps every row UNVERIFIED and out of analysis until confirmed', async () => {
    const app = createApp({ env });
    const res = await upload(app, scannedPdf);
    expect(res.status).toBe(201);
    const data = (res.body as { data: UploadData }).data;

    expect(data.extractionMethod).toBe('OCR');
    expect(data.ocr?.pagesProcessed).toBe(1);
    expect(data.warnings[0]).toMatch(/OCR/);
    expect(data.observations.length).toBeGreaterThanOrEqual(4);
    expect(data.observations.every((row) => row.verificationStatus === 'UNVERIFIED')).toBe(true);
    expect(data.observations.every((row) => row.provenance?.source === 'OCR')).toBe(true);
    expect(data.observations.every((row) => row.provenance?.page === 1)).toBe(true);
    const hemoglobin = data.observations.find((row) => /hemoglobin/i.test(row.rawTestName));
    expect(hemoglobin?.rawValue).toBe('10.6');

    const analysis = await request(app)
      .get(`/api/v1/reports/sessions/${data.sessionId}/analysis`)
      .set('x-session-token', data.accessToken);
    const results = (
      analysis.body as {
        data: { results: Array<{ comparisonStatus: string; verificationStatus: string }> };
      }
    ).data.results;
    expect(results.every((r) => r.comparisonStatus === 'NOT_ASSESSED')).toBe(true);
  }, 60_000);

  it('rejects scanned PDFs over the 5 page OCR limit before running OCR', async () => {
    const app = createApp({ env });
    const res = await upload(app, sixPageScan);
    expect(res.status).toBe(400);
    expect((res.body as { error: { message: string } }).error.message).toMatch(/at most 5 pages/);
  });

  it('returns a clear error for an unreadable (blank) scan', async () => {
    const app = createApp({ env });
    const res = await upload(app, blankScan);
    expect(res.status).toBe(400);
    expect((res.body as { error: { message: string } }).error.message).toMatch(
      /No readable text|Unable to read/,
    );
  }, 60_000);

  it('keeps digital PDF extraction on the text layer and never calls OCR', async () => {
    const engine: OcrEngine = {
      createRenderer: () => Promise.reject(new Error('OCR must not run for digital PDFs')),
      createRecognizer: () => Promise.reject(new Error('OCR must not run for digital PDFs')),
    };
    const app = createApp({ env, ocrService: createOcrService({ engine }) });
    const pdf = buildMultiPageSyntheticPdf(1, ['Hemoglobin: 10.6 g/dL (12.0 - 16.0)']);
    const res = await upload(app, pdf);
    expect(res.status).toBe(201);
    const data = (res.body as { data: UploadData }).data;
    expect(data.extractionMethod).toBe('TEXT_LAYER');
    expect(data.observations[0]?.provenance?.source).toBe('PDF_TEXT');
    expect(data.observations[0]?.verificationStatus).toBe('UNVERIFIED');
  });

  it('surfaces ambiguous and low-confidence OCR output for review without guessing', async () => {
    const engine: OcrEngine = {
      createRenderer: () =>
        Promise.resolve({
          renderPage: () => Promise.resolve(new Uint8Array([1])),
          dispose: () => Promise.resolve(),
        }),
      createRecognizer: () =>
        Promise.resolve({
          recognize: () =>
            Promise.resolve([
              {
                text: 'Hemoglobin: 1O.6 g/dL (12.0 - 16.0)',
                confidence: 90,
                minWordConfidence: 88,
              },
              { text: 'WBC: 7.2 10^9/L (4.0 - 11.0)', confidence: 72, minWordConfidence: 55 },
              { text: 'Platelets: 485 K/uL (150 - 450)', confidence: 80, minWordConfidence: 76 },
            ]),
          terminate: () => Promise.resolve(),
        }),
    };
    const app = createApp({ env, ocrService: createOcrService({ engine }) });
    const res = await upload(app, scannedPdf);
    expect(res.status).toBe(201);
    const data = (res.body as { data: UploadData }).data;
    expect(data.observations.map((row) => row.rawTestName)).toEqual(['Platelets']);
    expect(data.unmatchedLines.map((line) => line.reason).sort()).toEqual([
      'AMBIGUOUS_CHARACTERS',
      'LOW_OCR_CONFIDENCE',
    ]);
    expect(data.observations[0]?.verificationStatus).toBe('UNVERIFIED');
  });
});

describe('Upload rate limiting', () => {
  it('returns 429 after the configured number of upload attempts', async () => {
    const limitedEnv = loadEnvConfig({
      NODE_ENV: 'test',
      PORT: '4000',
      UPLOAD_RATE_LIMIT_MAX: '2',
      UPLOAD_RATE_LIMIT_WINDOW_MS: '60000',
    });
    const app = createApp({ env: limitedEnv });
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const res = await request(app)
        .post('/api/v1/reports/sessions/parse-text')
        .send({ reportText: 'Hemoglobin: 10.6 g/dL (12.0 - 16.0)' });
      statuses.push(res.status);
    }
    expect(statuses).toEqual([201, 201, 429]);
  });
});
