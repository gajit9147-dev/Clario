import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createExplanationService, type GeminiClient } from '../../server/src/modules/ai/index.js';
import {
  createAnalysisService,
  type AnalysisObservationInput,
} from '../../server/src/modules/analysis/index.js';
import {
  createKnowledgeServiceFromData,
  loadKnowledgeServiceFromDirectory,
} from '../../server/src/modules/knowledge/index.js';
import { createNormalizationService } from '../../server/src/modules/normalization/index.js';
import { createRagService } from '../../server/src/modules/rag/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledge = loadKnowledgeServiceFromDirectory(
  path.resolve(currentDir, '..', '..', 'knowledge'),
);
const analysis = createAnalysisService(createNormalizationService(repoKnowledge));

const base: AnalysisObservationInput = {
  rawTestName: 'Hemoglobin',
  rawValue: 10.5,
  rawUnit: 'g/dL',
  rawReferenceRange: '12.0 - 16.0',
  verificationStatus: 'CONFIRMED',
  provenance: { source: 'PDF_TEXT', confidence: null, page: 1, reviewFlags: [] },
};

describe('Unverified and rejected values never control status', () => {
  it.each(['UNVERIFIED', 'REJECTED'] as const)('%s values are NOT_ASSESSED', (status) => {
    const result = analysis.analyzeObservation({ ...base, verificationStatus: status });
    expect(result.comparisonStatus).toBe('NOT_ASSESSED');
    expect(result.assessmentReason).toMatch(/must be confirmed/);
  });

  it('confirmed values are compared only against the supplied range', () => {
    expect(analysis.analyzeObservation(base).comparisonStatus).toBe('BELOW_RANGE');
  });
});

describe('Missing, malformed and ambiguous reference ranges', () => {
  it.each([
    ['missing', null],
    ['blank', '   '],
    ['half open', '12-'],
    ['text', 'normal'],
    ['inverted', '16 - 12'],
    ['range with unit text', '12.0 - 16.0 g/dL'],
    ['two ranges', '12-16 / 13-17'],
  ])('%s range is NOT_ASSESSED and no range is invented', (_label, range) => {
    const result = analysis.analyzeObservation({ ...base, rawReferenceRange: range });
    expect(result.comparisonStatus).toBe('NOT_ASSESSED');
    expect(result.parsedRangeBounds).toBeNull();
  });
});

describe('Unit and value safety', () => {
  it.each([
    ['missing unit', null],
    ['unknown unit', 'mg/L'],
    ['unit for a different test', 'fL'],
  ])('%s is NOT_ASSESSED', (_label, unit) => {
    expect(analysis.analyzeObservation({ ...base, rawUnit: unit }).comparisonStatus).toBe(
      'NOT_ASSESSED',
    );
  });

  it.each(['abc', '', '1e3', '12,5', '10.5.1', 'NaN', 'Infinity', null])(
    'value %s is NOT_ASSESSED',
    (value) => {
      expect(analysis.analyzeObservation({ ...base, rawValue: value }).comparisonStatus).toBe(
        'NOT_ASSESSED',
      );
    },
  );

  it('negative values are NOT_ASSESSED', () => {
    const result = analysis.analyzeObservation({ ...base, rawValue: -10 });
    expect(result.comparisonStatus).toBe('NOT_ASSESSED');
    expect(result.assessmentReason).toMatch(/negative/);
  });

  it('impossible percentage and fraction values are NOT_ASSESSED', () => {
    const hct = { ...base, rawTestName: 'Hematocrit', rawReferenceRange: '40 - 50' };
    expect(
      analysis.analyzeObservation({ ...hct, rawValue: 450, rawUnit: '%' }).comparisonStatus,
    ).toBe('NOT_ASSESSED');
    expect(
      analysis.analyzeObservation({
        ...hct,
        rawValue: 45,
        rawUnit: 'L/L',
        rawReferenceRange: '0.40 - 0.50',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');
  });

  it('never converts units silently: a conversion is only made for a stated range unit and is disclosed', () => {
    const noRangeUnit = analysis.analyzeObservation({ ...base, rawValue: 130, rawUnit: 'g/L' });
    expect(noRangeUnit.normalizedUnit).toBe('g/L');
    expect(noRangeUnit.parsedNumericValue).toBe(130);

    const converted = analysis.analyzeObservation({
      ...base,
      rawValue: 130,
      rawUnit: 'g/L',
      rawReferenceRangeUnit: 'g/dL',
    });
    expect(converted.comparisonStatus).toBe('WITHIN_RANGE');
    expect(converted.assessmentReason).toMatch(/was converted to 13/);
    expect(converted.originalValue).toBe(130);
    expect(converted.originalUnit).toBe('g/L');
  });

  it('a stated range unit of a different kind blocks the comparison', () => {
    const result = analysis.analyzeObservation({ ...base, rawReferenceRangeUnit: 'fL' });
    expect(result.comparisonStatus).toBe('NOT_ASSESSED');
  });
});

describe('Inconsistent entries', () => {
  it('conflicting duplicates of one test are not compared', () => {
    const results = analysis.analyzeObservations([
      base,
      { ...base, rawTestName: 'HGB', rawValue: 14.2 },
    ]);
    expect(results.map((r) => r.comparisonStatus)).toEqual(['NOT_ASSESSED', 'NOT_ASSESSED']);
    expect(results[0]?.assessmentReason).toMatch(/more than once/);
  });

  it('identical duplicates keep their deterministic status', () => {
    const results = analysis.analyzeObservations([base, { ...base, rawTestName: 'HGB' }]);
    expect(results.map((r) => r.comparisonStatus)).toEqual(['BELOW_RANGE', 'BELOW_RANGE']);
  });
});

describe('Value origin is always stated', () => {
  const { provenance: _omitted, ...withoutProvenance } = base;
  it('labels manual, pasted, PDF and OCR values distinctly', () => {
    const source = (s: 'MANUAL' | 'TEXT_PASTE' | 'PDF_TEXT' | 'OCR') =>
      analysis.analyzeObservation({
        ...base,
        provenance: { source: s, confidence: null, page: null, reviewFlags: [] },
      });
    expect(source('MANUAL').valueSource).toBe('USER_ENTERED');
    expect(source('TEXT_PASTE').valueSource).toBe('USER_ENTERED');
    expect(source('MANUAL').valueSourceLabel).toMatch(/Entered by you/);
    expect(source('PDF_TEXT').valueSource).toBe('PDF_TEXT_EXTRACTED');
    expect(source('OCR').valueSource).toBe('OCR_EXTRACTED');
    expect(analysis.analyzeObservation(withoutProvenance).valueSource).toBe('UNKNOWN');
  });

  it('keeps the origin on NOT_ASSESSED results too', () => {
    const result = analysis.analyzeObservation({ ...base, verificationStatus: 'UNVERIFIED' });
    expect(result.valueSource).toBe('PDF_TEXT_EXTRACTED');
  });
});

describe('Knowledge base stays PENDING_REVIEW until clinical review', () => {
  it('ships every concept, chunk and source as PENDING_REVIEW', () => {
    for (const code of ['HGB', 'RBC', 'WBC', 'PLT', 'HCT', 'MCV', 'MCH', 'MCHC']) {
      const lookup = repoKnowledge.getConceptByCode(code);
      if (lookup === null) continue;
      expect(lookup.concept.review.status).toBe('PENDING_REVIEW');
      expect(lookup.chunks.every((c) => c.review.status === 'PENDING_REVIEW')).toBe(true);
      expect(lookup.sources.every((s) => s.review.status === 'PENDING_REVIEW')).toBe(true);
    }
  });

  it('pending knowledge never reaches Gemini as knowledge, and the AI summary carries the fixed notices', async () => {
    const generate = vi.fn().mockResolvedValue(
      JSON.stringify({
        plainLanguage:
          'Your report lists this measurement at 10.5 g/dL, and the range printed on the report is 12.0 to 16.0, so the value sits below that printed range.',
        doctorQuestions: ['What could explain this value being below the range on my report?'],
      }),
    );
    const gemini: GeminiClient = { generateStructuredJson: generate };
    const service = createExplanationService({
      ragService: createRagService(repoKnowledge),
      geminiClient: gemini,
    });
    const result = analysis.analyzeObservation(base);
    const explanation = await service.explainAnalysisResult(result);

    expect(generate).toHaveBeenCalledTimes(1);
    const prompt = generate.mock.calls[0]?.[0] as { userPrompt: string };
    // The pending clinical knowledge must not travel to the provider, only the user's own facts.
    expect(prompt.userPrompt).not.toContain('iron-containing protein');
    expect(prompt.userPrompt).not.toContain('src:medlineplus:cbc');
    expect(prompt.userPrompt).toContain('10.5');

    expect(explanation.groundingStatus).toBe('AI_PLAIN_LANGUAGE');
    expect(explanation.aiDisclaimer).toBe('AI-generated, informational only, not medical advice.');
    expect(explanation.comparisonStatus).toBe('BELOW_RANGE');
    expect(explanation.labResultStatement).toContain('Reported value: 10.5 g/dL');
    expect(explanation.labResultStatement).toContain('12.0 - 16.0');
    expect(explanation.interpretationNotice).toMatch(/not an interpretation of your own result/);
    expect(explanation.professionalReviewNotice).toMatch(/qualified healthcare professional/);
  });
});

function approvedKnowledge() {
  const review = {
    status: 'APPROVED' as const,
    lastReviewedAt: '2026-12-01T00:00:00.000Z',
    reviewerRole: 'Test fixture only',
    notes: null,
  };
  return createKnowledgeServiceFromData({
    sources: [
      {
        id: 'src:t',
        name: 'Test source',
        publisher: 'Test',
        url: 'https://example.org/t',
        relevantConcepts: ['HGB'],
        review,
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
        supportedUnits: ['g/dL', 'g/L'],
        terminology: [{ system: 'CLINICAL_TERM', label: 'Hemoglobin' }],
        synonyms: [],
        sourceIds: ['src:t'],
        review,
      },
    ],
    chunks: [
      {
        id: 'chunk:t',
        conceptCode: 'HGB',
        topic: 'OVERVIEW',
        title: 'Overview',
        content: 'Hemoglobin carries oxygen.',
        sourceIds: ['src:t'],
        review,
      },
    ],
  });
}

function geminiAnswer(overrides: Record<string, unknown>): string {
  return JSON.stringify({
    conceptCode: 'HGB',
    medicalName: 'Hemoglobin',
    simpleExplanation: 'Hemoglobin is a protein that carries oxygen.',
    measurementMeaning: 'Measures hemoglobin in blood.',
    comparisonStatus: 'BELOW_RANGE',
    limitations: ['A single laboratory result cannot establish a diagnosis.'],
    doctorQuestions: ['What does this hemoglobin result mean for me?'],
    chunkIds: ['chunk:t'],
    sourceIds: ['src:t'],
    ...overrides,
  });
}

async function explainWith(answer: string, input: AnalysisObservationInput = base) {
  const knowledge = approvedKnowledge();
  const localAnalysis = createAnalysisService(createNormalizationService(knowledge));
  const service = createExplanationService({
    ragService: createRagService(knowledge),
    geminiClient: { generateStructuredJson: () => Promise.resolve(answer) },
  });
  return service.explainAnalysisResult(localAnalysis.analyzeObservation(input));
}

describe('Gemini can never override or extend the deterministic result', () => {
  it('accepts a compliant answer and adds server-written notices', async () => {
    const result = await explainWith(geminiAnswer({}));
    expect(result.groundingStatus).toBe('GROUNDED_APPROVED_KNOWLEDGE');
    expect(result.comparisonStatus).toBe('BELOW_RANGE');
    expect(result.labResultStatement).toContain('Reported value');
    expect(result.interpretationNotice.length).toBeGreaterThan(20);
  });

  it('rejects a changed comparisonStatus', async () => {
    await expect(
      explainWith(geminiAnswer({ comparisonStatus: 'WITHIN_RANGE' })),
    ).rejects.toMatchObject({
      code: 'AI_INVALID_OUTPUT',
    });
  });

  it.each([
    'Your hemoglobin is within the normal range.',
    'There is nothing to worry about here.',
    'This is not abnormal.',
    'Your hemoglobin is high.',
  ])('rejects text that contradicts BELOW_RANGE: %s', async (text) => {
    await expect(explainWith(geminiAnswer({ simpleExplanation: text }))).rejects.toMatchObject({
      code: 'AI_INVALID_OUTPUT',
    });
  });

  it.each([
    'You have anemia.',
    'You may have iron deficiency.',
    'This means you are anaemic and should take iron supplements.',
    'You should start taking a vitamin B12 tablet.',
    'A transfusion may be needed.',
    'This suggests that you have an infection.',
    'It indicates that you need treatment.',
    'See https://example.com for the cure.',
    'Go to the emergency room now.',
    'Try a dietary change.',
  ])('rejects diagnosis, treatment or link text: %s', async (text) => {
    await expect(explainWith(geminiAnswer({ measurementMeaning: text }))).rejects.toMatchObject({
      code: 'AI_INVALID_OUTPUT',
    });
  });

  it('rejects an invented reference range when none was supplied', async () => {
    await expect(
      explainWith(
        geminiAnswer({
          comparisonStatus: 'NOT_ASSESSED',
          simpleExplanation: 'The normal range is 12 to 16 for adults.',
        }),
        { ...base, rawReferenceRange: null },
      ),
    ).rejects.toMatchObject({ code: 'AI_INVALID_OUTPUT' });
  });

  it('rejects any claim of a status when the value was never assessed', async () => {
    await expect(
      explainWith(
        geminiAnswer({
          comparisonStatus: 'NOT_ASSESSED',
          simpleExplanation: 'Your value is below the normal range.',
        }),
        {
          ...base,
          verificationStatus: 'UNVERIFIED',
        },
      ),
    ).rejects.toMatchObject({ code: 'AI_INVALID_OUTPUT' });
  });

  it('rejects unapproved sources, extra fields, and doctor questions that ask for treatment', async () => {
    await expect(explainWith(geminiAnswer({ sourceIds: ['src:made-up'] }))).rejects.toMatchObject({
      code: 'AI_INVALID_OUTPUT',
    });
    await expect(explainWith(geminiAnswer({ diagnosis: 'anemia' }))).rejects.toMatchObject({
      code: 'AI_INVALID_OUTPUT',
    });
    await expect(
      explainWith(geminiAnswer({ doctorQuestions: ['Which medicine should I take?'] })),
    ).rejects.toMatchObject({ code: 'AI_INVALID_OUTPUT' });
  });
});
