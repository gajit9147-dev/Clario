import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createAnalysisService } from '../../server/src/modules/analysis/index.js';
import {
  buildExtractedObservation,
  extractTextFromPdfBuffer,
  parseCbcReportLines,
  parseCbcReportText,
} from '../../server/src/modules/extraction/index.js';
import { loadKnowledgeServiceFromDirectory } from '../../server/src/modules/knowledge/index.js';
import { createNormalizationService } from '../../server/src/modules/normalization/index.js';
import { BadRequestError } from '../../server/src/utils/errors.js';
import { buildMultiPageSyntheticPdf, buildSyntheticCbcPdf } from '../fixtures/synthetic-pdf.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledgeDir = path.resolve(currentDir, '..', '..', 'knowledge');

const knowledgeService = loadKnowledgeServiceFromDirectory(repoKnowledgeDir);
const normalizationService = createNormalizationService(knowledgeService);

describe('STEP 1 — PDF Extraction, CBC Parsing & Normalization', () => {
  it('extracts text lines from a real synthetic PDF buffer and parses CBC observations', async () => {
    const pdfBuffer = buildSyntheticCbcPdf([
      'Patient Name: Synthetic Test',
      'Report Date: 2026-12-01',
      'Hemoglobin (Hb)   13.4   g/dL   12.0 - 16.0',
      'WBC Count: 6.8 10^9/L (4.0 - 11.0)',
      'Platelets   240   10^9/L   >= 150',
      'RDW-CV   13.2   %   11.5 - 14.5',
    ]);

    const pdfResult = await extractTextFromPdfBuffer(pdfBuffer);
    expect(pdfResult.totalPages).toBe(1);
    expect(pdfResult.lines.length).toBeGreaterThanOrEqual(4);

    const parsed = parseCbcReportLines(pdfResult.lines, normalizationService);
    expect(parsed.observations).toHaveLength(4);
    expect(parsed.skippedLinesCount).toBe(2);
    expect(parsed.observations.map((o) => o.rawTestName)).toEqual([
      'Hemoglobin',
      'WBC Count',
      'Platelets',
      'RDW-CV',
    ]);
    for (const obs of parsed.observations) {
      expect(obs.verificationStatus).toBe('UNVERIFIED');
    }
  });

  it('rejects empty buffers, non-PDF files, corrupted PDFs, and empty-text PDFs', async () => {
    await expect(extractTextFromPdfBuffer(Buffer.alloc(0))).rejects.toThrow(BadRequestError);
    await expect(extractTextFromPdfBuffer(Buffer.from('not a pdf', 'utf8'))).rejects.toThrow(
      /not a valid PDF/,
    );
    await expect(
      extractTextFromPdfBuffer(Buffer.from('%PDF-1.4\ncorrupted-bytes', 'utf8')),
    ).rejects.toThrow(BadRequestError);

    const blankPdf = buildSyntheticCbcPdf([]);
    await expect(extractTextFromPdfBuffer(blankPdf)).rejects.toThrow(/no extractable text/);
  });

  it('parses pipe-delimited, colon-delimited, qualitative, and unitless CBC lines accurately', () => {
    const text = [
      'RBC | 4.8 | 10^12/L | 4.2 - 5.4',
      'PCV: 41 % < 50',
      'MCV   88.5   fL   80 - 100',
      'MCH   29.0   pg   27 - 32',
      'MCHC   33.5   g/dL   32 - 36',
      'WBC   Negative',
      'Hemoglobin   14.1   12.0 - 16.0',
    ].join('\n');

    const parsed = parseCbcReportText(text, normalizationService);
    expect(parsed.observations).toHaveLength(7);
    expect(parsed.observations[0]).toMatchObject({
      rawTestName: 'RBC',
      rawValue: '4.8',
      rawUnit: '10^12/L',
      rawReferenceRange: '4.2 - 5.4',
    });
    expect(parsed.observations[5]).toMatchObject({
      rawTestName: 'WBC',
      rawValue: 'Negative',
      rawUnit: null,
      rawReferenceRange: null,
    });
    expect(parsed.observations[6]).toMatchObject({
      rawTestName: 'Hemoglobin',
      rawValue: '14.1',
      rawUnit: null,
      rawReferenceRange: '12.0 - 16.0',
    });
  });

  it('normalizes matched, missing-unit, unknown-unit, incompatible-unit, and unmapped observations', () => {
    const observations = [
      buildExtractedObservation({
        rawTestName: 'Hb',
        rawValue: 13.5,
        rawUnit: 'gm/dl',
        rawReferenceRange: '12 - 16',
        verificationStatus: 'CONFIRMED',
      }),
      buildExtractedObservation({
        rawTestName: 'MCV',
        rawValue: 88,
        rawUnit: null,
        rawReferenceRange: '80 - 100',
      }),
      buildExtractedObservation({
        rawTestName: 'PLT',
        rawValue: 220,
        rawUnit: 'unknown_u',
        rawReferenceRange: '150 - 450',
      }),
      buildExtractedObservation({
        rawTestName: 'HGB',
        rawValue: 14,
        rawUnit: '%',
        rawReferenceRange: '12 - 16',
      }),
      buildExtractedObservation({
        rawTestName: 'Glucose',
        rawValue: 95,
        rawUnit: 'mg/dL',
        rawReferenceRange: '70 - 99',
      }),
    ];

    const normalized = normalizationService.normalizeObservations(observations);
    expect(normalized.map((n) => n.normalizationStatus)).toEqual([
      'MATCHED',
      'MISSING_UNIT',
      'UNKNOWN_UNIT',
      'INCOMPATIBLE_UNIT',
      'UNMAPPED_CONCEPT',
    ]);
    expect(normalized[0]?.canonicalConceptCode).toBe('HGB');
    expect(normalized[0]?.normalizedUnit).toBe('g/dL');
  });

  it('rejects PDFs exceeding MAX_PDF_PAGES and parses varied layouts safely without auto-confirming', async () => {
    const oversizedPagePdf = buildMultiPageSyntheticPdf(21, ['Hemoglobin 13.5 g/dL 12.0 - 16.0']);
    await expect(extractTextFromPdfBuffer(oversizedPagePdf)).rejects.toThrow(
      /maximum allowed limit of 20 pages/i,
    );

    const parsed = parseCbcReportText(
      [
        'Patient Name: Alice Example',
        'Hemoglobin (EDTA): 13.2 g/dL (12.0 - 16.0)',
        'MCV\t92\tfL\t80 - 100',
        'Platelets | 210 | K/uL | 150 - 450 (Verified)',
        'Unknown Marker 99 mg/dL 50 - 100',
      ].join('\n'),
      normalizationService,
    );

    expect(parsed.observations).toHaveLength(3);
    for (const obs of parsed.observations) {
      expect(obs.verificationStatus).toBe('UNVERIFIED');
    }
    expect(parsed.observations[2]).toMatchObject({
      rawTestName: 'Platelets',
      rawValue: '210',
      rawUnit: 'K/uL',
      rawReferenceRange: '150 - 450',
      verificationStatus: 'UNVERIFIED',
    });
  });

  it('extracts the fictional synthetic hackathon demo PDF and produces BELOW, WITHIN, ABOVE, and NOT_ASSESSED statuses', async () => {
    const demoPdfPath = path.resolve(
      currentDir,
      '..',
      '..',
      'docs',
      'demo',
      'synthetic-cbc-demo-report.pdf',
    );
    const pdfBuffer = fs.readFileSync(demoPdfPath);
    const extracted = await extractTextFromPdfBuffer(pdfBuffer);
    const parsed = parseCbcReportLines(extracted.lines, normalizationService);

    expect(parsed.observations).toHaveLength(5);
    const analysisService = createAnalysisService(normalizationService);

    // Simulate presenter confirming HGB, WBC, PLT, MCV while leaving RDW UNVERIFIED
    const reviewedObservations = parsed.observations.map((obs, index) =>
      buildExtractedObservation({
        ...obs,
        verificationStatus: index < 4 ? 'CONFIRMED' : 'UNVERIFIED',
      }),
    );
    const analyzed = analysisService.analyzeObservations(reviewedObservations);

    expect(analyzed.map((item) => [item.canonicalConceptCode, item.comparisonStatus])).toEqual([
      ['HGB', 'BELOW_RANGE'],
      ['WBC', 'WITHIN_RANGE'],
      ['PLT', 'ABOVE_RANGE'],
      ['MCV', 'NOT_ASSESSED'],
      ['RDW', 'NOT_ASSESSED'],
    ]);
  });
});
