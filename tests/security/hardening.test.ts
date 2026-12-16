import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/src/app.js';
import { loadEnvConfig } from '../../server/src/config/env.js';
import {
  AI_PLAIN_LANGUAGE_DISCLAIMER,
  createExplanationService,
  type GeminiClient,
} from '../../server/src/modules/ai/index.js';
import type { AnalysisResult } from '../../server/src/modules/analysis/index.js';
import { inspectAndExtractPdf, MAX_PDF_PAGES } from '../../server/src/modules/extraction/index.js';
import {
  createKnowledgeServiceFromData,
  loadKnowledgeServiceFromDirectory,
} from '../../server/src/modules/knowledge/index.js';
import { createRagService } from '../../server/src/modules/rag/index.js';
import { AppError } from '../../server/src/utils/errors.js';
import { buildMultiPageSyntheticPdf, buildSyntheticCbcPdf } from '../fixtures/synthetic-pdf.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const knowledge = loadKnowledgeServiceFromDirectory(
  path.resolve(currentDir, '..', '..', 'knowledge'),
);

describe('PDF extraction runs in a bounded worker', () => {
  const cbcLines = ['Hemoglobin 13.2 g/dL 12.0 - 16.0'];

  it('extracts a digital PDF through the worker thread', async () => {
    const outcome = await inspectAndExtractPdf(buildSyntheticCbcPdf(cbcLines));
    expect(outcome.kind).toBe('TEXT_LAYER');
    if (outcome.kind === 'TEXT_LAYER') {
      expect(outcome.result.fullText).toContain('Hemoglobin');
    }
  });

  it('terminates parsing that exceeds its wall-clock budget with a 504 PDF_TIMEOUT', async () => {
    const error = await inspectAndExtractPdf(buildSyntheticCbcPdf(cbcLines), {
      timeoutMs: 1,
    }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(504);
    expect((error as AppError).code).toBe('PDF_TIMEOUT');
  });

  it('keeps the event loop responsive while a PDF is being parsed', async () => {
    let ticks = 0;
    const interval = setInterval(() => {
      ticks += 1;
    }, 1);
    try {
      await inspectAndExtractPdf(buildMultiPageSyntheticPdf(MAX_PDF_PAGES, cbcLines));
    } finally {
      clearInterval(interval);
    }
    expect(ticks).toBeGreaterThan(0);
  });

  it('rejects a PDF over the page limit before extracting any text', async () => {
    const tooLong = buildMultiPageSyntheticPdf(MAX_PDF_PAGES + 1, cbcLines);
    await expect(inspectAndExtractPdf(tooLong)).rejects.toThrow(/20 pages/);
  });

  it('turns a malformed PDF body into a clean 400 without crashing the process', async () => {
    const garbage = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Broken true\nthis is not a pdf at all');
    const error = await inspectAndExtractPdf(garbage).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).statusCode).toBe(400);
  });

  it('refuses extra parallel extractions with 503 instead of queueing unbounded work', async () => {
    const pdf = buildSyntheticCbcPdf(cbcLines);
    const results = await Promise.allSettled([
      inspectAndExtractPdf(pdf),
      inspectAndExtractPdf(pdf),
      inspectAndExtractPdf(pdf),
      inspectAndExtractPdf(pdf),
    ]);
    const busy = results.filter(
      (result) => result.status === 'rejected' && (result.reason as AppError).statusCode === 503,
    );
    expect(busy.length).toBeGreaterThanOrEqual(1);
    expect(results.some((result) => result.status === 'fulfilled')).toBe(true);
  });
});

describe('Session creation is rate limited', () => {
  it('returns 429 with Retry-After once the per-client session creation budget is used', async () => {
    const env = loadEnvConfig({
      NODE_ENV: 'test',
      SESSION_CREATE_RATE_LIMIT_MAX: '3',
      SESSION_CREATE_RATE_LIMIT_WINDOW_MS: '60000',
    });
    const app = createApp({ env, knowledgeService: knowledge });
    const body = { observations: [{ rawTestName: 'Hemoglobin', rawValue: 13 }] };
    for (let i = 0; i < 3; i += 1) {
      const ok = await request(app).post('/api/v1/reports/sessions').send(body);
      expect(ok.status).toBe(201);
    }
    const limited = await request(app).post('/api/v1/reports/sessions').send(body);
    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
  });
});

describe('Explanation generation keeps order and falls back safely', () => {
  it('returns one explanation per result in input order and calls the provider once per result', async () => {
    const generate = vi.fn().mockResolvedValue(
      JSON.stringify({
        plainLanguage:
          'This measurement was not matched to a known CBC test, so only the value you entered is shown.',
        doctorQuestions: ['What does this test measure?'],
      }),
    );
    const gemini: GeminiClient = { generateStructuredJson: generate };
    const service = createExplanationService({
      ragService: createRagService(knowledge),
      geminiClient: gemini,
    });
    const results: AnalysisResult[] = Array.from({ length: 7 }, (_, index): AnalysisResult => ({
      observationId: `obs-${String(index)}`,
      canonicalConceptCode: null,
      medicalName: null,
      originalValue: index,
      originalUnit: null,
      parsedNumericValue: index,
      normalizedUnit: null,
      originalReferenceRangeText: null,
      parsedRangeBounds: null,
      comparisonStatus: 'NOT_ASSESSED',
      assessmentReason: 'No concept',
      verificationStatus: 'CONFIRMED',
      valueSource: 'USER_ENTERED',
      valueSourceLabel: 'Entered by you.',
    }));

    const explanations = await service.explainAnalysisResults(results);

    expect(explanations.map((item) => item.observationId)).toEqual(
      results.map((item) => item.observationId),
    );
    expect(explanations.every((item) => item.groundingStatus === 'AI_PLAIN_LANGUAGE')).toBe(true);
    expect(explanations.every((item) => item.aiDisclaimer === AI_PLAIN_LANGUAGE_DISCLAIMER)).toBe(
      true,
    );
    expect(generate).toHaveBeenCalledTimes(results.length);
    for (const call of generate.mock.calls) {
      const prompt = call[0] as { userPrompt: string };
      expect(prompt.userPrompt).not.toContain('src:');
    }
  });
});

function approvedHemoglobinData() {
  return {
    sources: [
      {
        id: 'src:medlineplus:cbc',
        name: 'MedlinePlus — CBC',
        publisher: 'MedlinePlus',
        url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
        relevantConcepts: ['HGB'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Reviewer',
          notes: null,
        },
      },
    ],
    concepts: [
      {
        id: 'concept:cbc:HGB',
        canonicalCode: 'HGB',
        fullName: 'Hemoglobin',
        category: 'CBC',
        patientDescription: 'Oxygen-carrying protein.',
        aliases: [{ alias: 'Hemoglobin', kind: 'COMMON_NAME' }],
        supportedUnits: ['g/dL'],
        terminology: [],
        synonyms: [],
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Reviewer',
          notes: null,
        },
      },
    ],
    chunks: [
      {
        id: 'chunk:cbc:HGB:overview',
        conceptCode: 'HGB',
        topic: 'OVERVIEW',
        title: 'Overview',
        content: 'Hemoglobin carries oxygen.',
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'APPROVED',
          lastReviewedAt: '2026-12-01T00:00:00.000Z',
          reviewerRole: 'Reviewer',
          notes: null,
        },
      },
    ],
  };
}

describe('Gemini output validation rejects unsafe or invented content', () => {
  const analysis: AnalysisResult = {
    observationId: 'obs-1',
    canonicalConceptCode: 'HGB',
    medicalName: 'Hemoglobin',
    originalValue: 10.5,
    originalUnit: 'g/dL',
    parsedNumericValue: 10.5,
    normalizedUnit: 'g/dL',
    originalReferenceRangeText: '12.0 - 16.0',
    parsedRangeBounds: {
      kind: 'BOUNDED',
      lowerBound: 12,
      lowerInclusive: true,
      upperBound: 16,
      upperInclusive: true,
    },
    comparisonStatus: 'BELOW_RANGE',
    assessmentReason: 'Value (10.5) is below 12',
    verificationStatus: 'CONFIRMED',
    valueSource: 'USER_ENTERED',
    valueSourceLabel: 'Entered by you.',
  };

  const unsafePhrases = [
    'You may have anemia based on this value.',
    'This is a sign of anemia.',
    'You should start taking more iron.',
    'Iron supplements are often used for this.',
    'A transfusion might be considered.',
    'See https://example.test/miracle-cure for details.',
  ];

  it.each(unsafePhrases)('rejects: %s', async (phrase) => {
    const bundleService = createRagService(
      createKnowledgeServiceFromData(approvedHemoglobinData()),
    );
    const generate = vi.fn().mockResolvedValue(
      JSON.stringify({
        conceptCode: 'HGB',
        medicalName: 'Hemoglobin',
        simpleExplanation: phrase,
        measurementMeaning: 'Measures hemoglobin.',
        comparisonStatus: 'BELOW_RANGE',
        limitations: ['A single result cannot establish a diagnosis.'],
        doctorQuestions: ['What could affect this Hemoglobin result?'],
        chunkIds: ['chunk:cbc:HGB:overview'],
        sourceIds: ['src:medlineplus:cbc'],
      }),
    );
    const service = createExplanationService({
      ragService: bundleService,
      geminiClient: { generateStructuredJson: generate },
    });
    await expect(service.explainAnalysisResult(analysis)).rejects.toThrow(
      /medical safety validation/,
    );
  });
});
