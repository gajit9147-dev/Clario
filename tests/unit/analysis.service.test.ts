import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createAnalysisService } from '../../server/src/modules/analysis/index.js';
import { loadKnowledgeServiceFromDirectory } from '../../server/src/modules/knowledge/index.js';
import { createNormalizationService } from '../../server/src/modules/normalization/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledgeDir = path.resolve(currentDir, '..', '..', 'knowledge');

const knowledgeService = loadKnowledgeServiceFromDirectory(repoKnowledgeDir);
const normalizationService = createNormalizationService(knowledgeService);
const analysisService = createAnalysisService(normalizationService);

describe('Deterministic CBC Reference-Range Comparison Engine', () => {
  it('classifies values below, equal to, within, and above inclusive bounded ranges (12.0–16.0 and 12 - 16)', () => {
    const below = analysisService.analyzeObservation({
      rawTestName: 'Hemoglobin',
      rawValue: 11.9,
      rawUnit: 'g/dL',
      rawReferenceRange: '12.0–16.0',
      verificationStatus: 'CONFIRMED',
    });
    expect(below.canonicalConceptCode).toBe('HGB');
    expect(below.comparisonStatus).toBe('BELOW_RANGE');
    expect(below.parsedRangeBounds).toEqual({
      kind: 'BOUNDED',
      lowerBound: 12,
      lowerInclusive: true,
      upperBound: 16,
      upperInclusive: true,
    });

    const atLower = analysisService.analyzeObservation({
      rawTestName: 'HGB',
      rawValue: '12.0',
      rawUnit: 'g/dL',
      rawReferenceRange: '12 - 16',
      verificationStatus: 'CONFIRMED',
    });
    expect(atLower.comparisonStatus).toBe('WITHIN_RANGE');

    const atUpper = analysisService.analyzeObservation({
      rawTestName: 'HGB',
      rawValue: 16,
      rawUnit: 'g/dL',
      rawReferenceRange: '12 - 16',
      verificationStatus: 'CORRECTED',
    });
    expect(atUpper.comparisonStatus).toBe('WITHIN_RANGE');
    expect(atUpper.verificationStatus).toBe('CORRECTED');

    const above = analysisService.analyzeObservation({
      rawTestName: 'Hb',
      rawValue: 16.1,
      rawUnit: 'g/dL',
      rawReferenceRange: '12.0–16.0',
      verificationStatus: 'CONFIRMED',
    });
    expect(above.comparisonStatus).toBe('ABOVE_RANGE');
    expect(above.originalReferenceRangeText).toBe('12.0–16.0');
  });

  it('handles exclusive and inclusive one-sided bounds (<, <=, >, >=)', () => {
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'WBC',
        rawValue: 5.0,
        rawUnit: '10^9/L',
        rawReferenceRange: '< 5.0',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('ABOVE_RANGE');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'WBC',
        rawValue: 4.99,
        rawUnit: '10^9/L',
        rawReferenceRange: '< 5.0',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('WITHIN_RANGE');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'WBC',
        rawValue: 5.0,
        rawUnit: '10^9/L',
        rawReferenceRange: '<= 5.0',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('WITHIN_RANGE');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'PLT',
        rawValue: 150,
        rawUnit: '10^9/L',
        rawReferenceRange: '> 150',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('BELOW_RANGE');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'PLT',
        rawValue: 150.1,
        rawUnit: '10^9/L',
        rawReferenceRange: '> 150',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('WITHIN_RANGE');

    expect(
      analysisService.analyzeObservation({
        rawTestName: 'PLT',
        rawValue: 150,
        rawUnit: '10^9/L',
        rawReferenceRange: '>= 150',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('WITHIN_RANGE');
  });

  it('applies explicit verified unit conversion when range unit differs within same dimension', () => {
    const result = analysisService.analyzeObservation({
      rawTestName: 'HGB',
      rawValue: 135,
      rawUnit: 'g/L',
      rawReferenceRange: '12.0 - 16.0',
      rawReferenceRangeUnit: 'g/dL',
      verificationStatus: 'CONFIRMED',
    });

    expect(result.comparisonStatus).toBe('WITHIN_RANGE');
    expect(result.originalUnit).toBe('g/L');
    expect(result.normalizedUnit).toBe('g/L');
    expect(result.parsedNumericValue).toBe(135);
  });

  it('returns NOT_ASSESSED for missing ranges, missing values, invalid numbers, NaN, Infinity, and qualitative results', () => {
    const cases = [
      { rawValue: 14, rawUnit: 'g/dL', rawReferenceRange: null },
      { rawValue: 14, rawUnit: 'g/dL', rawReferenceRange: '   ' },
      { rawValue: null, rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
      { rawValue: '  ', rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
      { rawValue: '14.2.1', rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
      { rawValue: Number.NaN, rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
      { rawValue: Number.POSITIVE_INFINITY, rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
      { rawValue: Number.NEGATIVE_INFINITY, rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
      { rawValue: 'Positive', rawUnit: 'g/dL', rawReferenceRange: '12 - 16' },
    ];

    for (const item of cases) {
      const res = analysisService.analyzeObservation({
        rawTestName: 'HGB',
        ...item,
        verificationStatus: 'CONFIRMED',
      });
      expect(res.comparisonStatus).toBe('NOT_ASSESSED');
    }
  });

  it('returns NOT_ASSESSED for incompatible units, unknown units, invalid ranges, unsupported range formats, and unverified values', () => {
    // Incompatible unit for concept
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'HGB',
        rawValue: 14,
        rawUnit: '%',
        rawReferenceRange: '12 - 16',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    // Incompatible range unit
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'HGB',
        rawValue: 14,
        rawUnit: 'g/dL',
        rawReferenceRange: '12 - 16',
        rawReferenceRangeUnit: '10^9/L',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    // Unknown unit
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'HGB',
        rawValue: 14,
        rawUnit: 'widgets/L',
        rawReferenceRange: '12 - 16',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    // Inverted range (lower > upper)
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'HGB',
        rawValue: 14,
        rawUnit: 'g/dL',
        rawReferenceRange: '16 - 12',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    // Unsupported range format
    expect(
      analysisService.analyzeObservation({
        rawTestName: 'HGB',
        rawValue: 14,
        rawUnit: 'g/dL',
        rawReferenceRange: '12 to 16 normal',
        verificationStatus: 'CONFIRMED',
      }).comparisonStatus,
    ).toBe('NOT_ASSESSED');

    // Unverified extracted value
    const unverified = analysisService.analyzeObservation({
      rawTestName: 'HGB',
      rawValue: 14,
      rawUnit: 'g/dL',
      rawReferenceRange: '12 - 16',
      verificationStatus: 'UNVERIFIED',
    });
    expect(unverified.comparisonStatus).toBe('NOT_ASSESSED');
    expect(unverified.verificationStatus).toBe('UNVERIFIED');
  });
});
