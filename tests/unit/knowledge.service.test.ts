import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadKnowledgeServiceFromDirectory } from '../../server/src/modules/knowledge/index.js';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoKnowledgeDir = path.resolve(currentDir, '..', '..', 'knowledge');

describe('Medical Knowledge Retrieval Service', () => {
  const service = loadKnowledgeServiceFromDirectory(repoKnowledgeDir);

  it('retrieves concepts by exact canonical code across all 9 CBC concepts', () => {
    const codes = ['HGB', 'RBC', 'WBC', 'PLT', 'HCT', 'MCV', 'MCH', 'MCHC', 'RDW'];
    for (const code of codes) {
      const result = service.getConceptByCode(code);
      expect(result).not.toBeNull();
      expect(result?.matchType).toBe('CANONICAL_CODE');
      expect(result?.concept.canonicalCode).toBe(code);
      expect(result?.chunks.length).toBeGreaterThan(0);
      expect(result?.sources.length).toBeGreaterThan(0);
    }
  });

  it('retrieves concepts by alias', () => {
    const hbResult = service.lookupConcept('Hb');
    expect(hbResult?.matchType).toBe('ALIAS');
    expect(hbResult?.concept.canonicalCode).toBe('HGB');

    const pcvResult = service.lookupConcept('Packed Cell Volume');
    expect(pcvResult?.matchType).toBe('ALIAS');
    expect(pcvResult?.concept.canonicalCode).toBe('HCT');

    const tlcResult = service.lookupConcept('TLC');
    expect(tlcResult?.matchType).toBe('ALIAS');
    expect(tlcResult?.concept.canonicalCode).toBe('WBC');
  });

  it('performs case-insensitive canonical and alias lookups', () => {
    expect(service.lookupConcept('mcv')?.concept.canonicalCode).toBe('MCV');
    expect(service.lookupConcept('mean cell hemoglobin')?.concept.canonicalCode).toBe('MCH');
    expect(service.getConceptByCode('rdw')?.concept.canonicalCode).toBe('RDW');
  });

  it('normalizes leading, trailing, and repeated internal whitespace', () => {
    const result = service.lookupConcept('   red   blood   cell   count  ');
    expect(result?.concept.canonicalCode).toBe('RBC');
    expect(result?.normalizedQuery).toBe('RED BLOOD CELL COUNT');

    const codeResult = service.lookupConcept('  plt  ');
    expect(codeResult?.matchType).toBe('CANONICAL_CODE');
    expect(codeResult?.concept.canonicalCode).toBe('PLT');
  });

  it('returns null deterministically for unknown or blank queries', () => {
    expect(service.lookupConcept('CHOLESTEROL')).toBeNull();
    expect(service.lookupConcept('   ')).toBeNull();
    expect(service.getConceptByCode('UNKNOWN')).toBeNull();
  });

  it('returns deterministic results across repeated calls', () => {
    const first = service.lookupConcept('platelet count');
    const second = service.lookupConcept('platelet count');
    expect(first).toEqual(second);
  });
});
