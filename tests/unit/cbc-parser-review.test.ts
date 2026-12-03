import { describe, expect, it } from 'vitest';
import { loadEnvConfig } from '../../server/src/config/env.js';
import {
  parseCbcReportText,
  parseCbcSourceLines,
} from '../../server/src/modules/extraction/index.js';
import { loadKnowledgeServiceFromDirectory } from '../../server/src/modules/knowledge/index.js';
import { createNormalizationService } from '../../server/src/modules/normalization/index.js';

const env = loadEnvConfig({ NODE_ENV: 'test', PORT: '4000' });
const normalization = createNormalizationService(
  loadKnowledgeServiceFromDirectory(env.resolvedKnowledgeDir),
);

function ocrLine(text: string, confidence: number, minWordConfidence = confidence) {
  return { text, page: 2, source: 'OCR' as const, confidence, minWordConfidence };
}

describe('CBC parser human-review behavior', () => {
  it('surfaces unknown rows with digits instead of silently dropping them', () => {
    const parsed = parseCbcReportText(
      'Hemoglobin: 10.6 g/dL (12.0 - 16.0)\nFerritin: 22 ng/mL (15 - 150)\nPATIENT REPORT HEADER',
      normalization,
    );
    expect(parsed.observations).toHaveLength(1);
    expect(parsed.unmatchedLines).toEqual([
      { text: 'Ferritin: 22 ng/mL (15 - 150)', page: null, reason: 'NOT_RECOGNIZED' },
    ]);
    expect(parsed.warnings.join(' ')).toMatch(/could not be turned into CBC rows/);
  });

  it('does not invent missing units or reference ranges and flags them', () => {
    const parsed = parseCbcReportText('MCV: 91', normalization);
    const row = parsed.observations[0];
    expect(row?.rawUnit ?? null).toBeNull();
    expect(row?.rawReferenceRange ?? null).toBeNull();
    expect(row?.provenance?.reviewFlags).toEqual(
      expect.arrayContaining(['MISSING_UNIT', 'MISSING_REFERENCE_RANGE']),
    );
  });

  it('keeps OCR rows UNVERIFIED with source, page and confidence', () => {
    const parsed = parseCbcSourceLines(
      [ocrLine('Hemoglobin: 10.6 g/dL (12.0 - 16.0)', 96)],
      normalization,
    );
    const row = parsed.observations[0];
    expect(row?.verificationStatus).toBe('UNVERIFIED');
    expect(row?.provenance).toMatchObject({ source: 'OCR', page: 2, confidence: 96 });
    expect(row?.provenance?.reviewFlags).not.toContain('LOW_OCR_CONFIDENCE');
  });

  it('flags medium-confidence OCR rows but keeps the raw reading', () => {
    const parsed = parseCbcSourceLines(
      [ocrLine('Hemoglobin: 10.6 g/dL (12.0 - 16.0)', 78, 70)],
      normalization,
    );
    expect(parsed.observations[0]?.rawValue).toBe('10.6');
    expect(parsed.observations[0]?.provenance?.reviewFlags).toContain('LOW_OCR_CONFIDENCE');
  });

  it('never converts unreadable OCR lines into rows, and lists them for review', () => {
    const parsed = parseCbcSourceLines(
      [ocrLine('Hemoglobin: 1O.6 g/dL (12.0 - 16.0)', 41)],
      normalization,
    );
    expect(parsed.observations).toHaveLength(0);
    expect(parsed.unmatchedLines[0]?.reason).toBe('LOW_OCR_CONFIDENCE');
  });

  it('does not guess ambiguous digits: letters mixed into numbers are surfaced, not corrected', () => {
    const parsed = parseCbcSourceLines(
      [ocrLine('Hemoglobin: 1O.6 g/dL (12.0 - 16.0)', 92)],
      normalization,
    );
    expect(parsed.observations).toHaveLength(0);
    expect(parsed.unmatchedLines[0]).toMatchObject({ reason: 'AMBIGUOUS_CHARACTERS' });
    expect(parsed.unmatchedLines[0]?.text).toContain('1O.6');
  });

  it('flags a lone letter OCR value that could be a misread digit', () => {
    const parsed = parseCbcSourceLines([ocrLine('WBC: O 10^9/L', 95)], normalization);
    const flags = parsed.observations[0]?.provenance?.reviewFlags ?? [];
    expect(parsed.observations[0]?.rawValue).toBe('O');
    expect(flags).toContain('AMBIGUOUS_CHARACTERS');
  });

  it('caps listed unmatched lines', () => {
    const text = Array.from(
      { length: 80 },
      (_, i) => `Unknown test ${String(i)}: ${String(i)} u`,
    ).join('\n');
    const parsed = parseCbcReportText(text, normalization);
    expect(parsed.unmatchedLines).toHaveLength(40);
    expect(parsed.warnings.join(' ')).toMatch(/40 more unmatched lines/);
  });
});
