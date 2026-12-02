import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  KnowledgeValidationError,
  createKnowledgeServiceFromData,
  loadKnowledgeServiceFromDirectory,
} from '../../server/src/modules/knowledge/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledgeDir = path.resolve(currentDir, '..', '..', 'knowledge');

const EXPECTED_CBC_CODES = ['HCT', 'HGB', 'MCH', 'MCHC', 'MCV', 'PLT', 'RBC', 'RDW', 'WBC'];

function buildValidDataset() {
  return {
    sources: [
      {
        id: 'src:medlineplus:cbc',
        name: 'MedlinePlus — CBC',
        publisher: 'MedlinePlus',
        url: 'https://medlineplus.gov/lab-tests/complete-blood-count-cbc/',
        relevantConcepts: ['HGB', 'WBC'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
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
        patientDescription: 'Oxygen-carrying protein in red blood cells.',
        aliases: [
          { alias: 'Hemoglobin', kind: 'COMMON_NAME' },
          { alias: 'Hb', kind: 'ABBREVIATION' },
        ],
        supportedUnits: ['g/dL'],
        terminology: [{ system: 'CLINICAL_TERM', label: 'Hemoglobin' }],
        synonyms: ['Haemoglobin'],
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
          notes: null,
        },
      },
      {
        id: 'concept:cbc:WBC',
        canonicalCode: 'WBC',
        fullName: 'White Blood Cell Count',
        category: 'CBC',
        patientDescription: 'Counts immune cells in blood.',
        aliases: [{ alias: 'White Blood Cells', kind: 'COMMON_NAME' }],
        supportedUnits: ['10^9/L'],
        terminology: [{ system: 'CLINICAL_TERM', label: 'Leukocytes' }],
        synonyms: ['Leukocytes'],
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
          notes: null,
        },
      },
    ],
    chunks: [
      {
        id: 'chunk:cbc:HGB:overview',
        conceptCode: 'HGB',
        topic: 'OVERVIEW',
        title: 'Hemoglobin Overview',
        content: 'Measures hemoglobin in blood.',
        sourceIds: ['src:medlineplus:cbc'],
        review: {
          status: 'PENDING_REVIEW',
          lastReviewedAt: null,
          reviewerRole: null,
          notes: null,
        },
      },
    ],
  };
}

describe('CBC Medical Knowledge Seed & Validation', () => {
  it('loads all 9 CBC concept records from the version-controlled knowledge directory', () => {
    const service = loadKnowledgeServiceFromDirectory(repoKnowledgeDir);
    const concepts = service.listConcepts();

    expect(concepts).toHaveLength(9);
    expect(concepts.map((c) => c.canonicalCode)).toEqual(EXPECTED_CBC_CODES);

    for (const concept of concepts) {
      expect(concept.review.status).toBe('PENDING_REVIEW');
      expect(concept.review.lastReviewedAt).toBeNull();
      expect(concept.sourceIds.length).toBeGreaterThan(0);
      expect(concept.aliases.length).toBeGreaterThan(0);
    }

    const sources = service.listSources();
    expect(sources.length).toBe(4);
    for (const source of sources) {
      expect(source.review.status).toBe('PENDING_REVIEW');
      expect(source.review.lastReviewedAt).toBeNull();
    }
  });

  it('rejects duplicate canonical codes', () => {
    const data = buildValidDataset();
    const secondConcept = data.concepts[1];
    if (!secondConcept) {
      throw new Error('Test fixture must contain two concepts');
    }
    data.concepts[1] = {
      ...secondConcept,
      id: 'concept:cbc:HGB-dup',
      canonicalCode: 'HGB',
    };

    expect(() => createKnowledgeServiceFromData(data)).toThrowError(KnowledgeValidationError);
    expect(() => createKnowledgeServiceFromData(data)).toThrowError(/Duplicate canonical code/);
  });

  it('rejects duplicate aliases within the same concept', () => {
    const data = buildValidDataset();
    const firstConcept = data.concepts[0];
    if (!firstConcept) {
      throw new Error('Test fixture must contain first concept');
    }
    firstConcept.aliases.push({ alias: '  hb ', kind: 'ABBREVIATION' });

    expect(() => createKnowledgeServiceFromData(data)).toThrowError(KnowledgeValidationError);
    expect(() => createKnowledgeServiceFromData(data)).toThrowError(/Duplicate alias/);
  });

  it('rejects duplicate aliases colliding across different concepts', () => {
    const data = buildValidDataset();
    const secondConcept = data.concepts[1];
    if (!secondConcept) {
      throw new Error('Test fixture must contain second concept');
    }
    secondConcept.aliases.push({ alias: 'HEMOGLOBIN', kind: 'COMMON_NAME' });

    expect(() => createKnowledgeServiceFromData(data)).toThrowError(KnowledgeValidationError);
    expect(() => createKnowledgeServiceFromData(data)).toThrowError(/collides across concepts/);
  });

  it('rejects invalid source URL metadata', () => {
    const data = buildValidDataset();
    const firstSource = data.sources[0];
    if (!firstSource) {
      throw new Error('Test fixture must contain first source');
    }
    firstSource.url = 'ftp://medlineplus.gov/lab-tests/';

    expect(() => createKnowledgeServiceFromData(data)).toThrowError(KnowledgeValidationError);
    expect(() => createKnowledgeServiceFromData(data)).toThrowError(/http or https/);
  });

  it('rejects invalid review statuses', () => {
    const data = buildValidDataset();
    const firstConcept = data.concepts[0];
    if (!firstConcept) {
      throw new Error('Test fixture must contain first concept');
    }
    (firstConcept.review as { status: string }).status = 'VERIFIED_BY_AI';

    expect(() => createKnowledgeServiceFromData(data)).toThrowError(KnowledgeValidationError);
  });

  it('rejects chunks referencing an unknown conceptCode or unknown sourceId', () => {
    const badConceptRef = buildValidDataset();
    const badConceptChunk = badConceptRef.chunks[0];
    if (!badConceptChunk) {
      throw new Error('Test fixture must contain first chunk');
    }
    badConceptChunk.conceptCode = 'UNKNOWN_CODE';
    expect(() => createKnowledgeServiceFromData(badConceptRef)).toThrowError(/unknown conceptCode/);

    const badSourceRef = buildValidDataset();
    const badSourceChunk = badSourceRef.chunks[0];
    if (!badSourceChunk) {
      throw new Error('Test fixture must contain first chunk');
    }
    badSourceChunk.sourceIds = ['src:nonexistent'];
    expect(() => createKnowledgeServiceFromData(badSourceRef)).toThrowError(/unknown sourceId/);
  });

  it('rejects invalid seed records missing required fields', () => {
    const data = buildValidDataset();
    const firstConcept = data.concepts[0];
    if (!firstConcept) {
      throw new Error('Test fixture must contain first concept');
    }
    (firstConcept as { fullName: string }).fullName = '   ';

    expect(() => createKnowledgeServiceFromData(data)).toThrowError(KnowledgeValidationError);
  });

  it('rejects empty or malformed knowledge datasets and directories', () => {
    expect(() =>
      createKnowledgeServiceFromData({ concepts: [], chunks: [], sources: [] }),
    ).toThrowError(KnowledgeValidationError);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clario-knowledge-test-'));
    try {
      fs.mkdirSync(path.join(tmpDir, 'concepts'));
      fs.mkdirSync(path.join(tmpDir, 'explanations'));
      fs.mkdirSync(path.join(tmpDir, 'sources'));
      fs.writeFileSync(path.join(tmpDir, 'concepts', 'bad.json'), '{not valid json');

      expect(() => loadKnowledgeServiceFromDirectory(tmpDir)).toThrowError(
        KnowledgeValidationError,
      );

      fs.writeFileSync(path.join(tmpDir, 'concepts', 'bad.json'), '   ');
      expect(() => loadKnowledgeServiceFromDirectory(tmpDir)).toThrowError(
        KnowledgeValidationError,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
