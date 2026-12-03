import { describe, expect, it } from 'vitest';
import {
  areUnitsCompatible,
  convertBetweenVerifiedUnits,
  normalizeUnitString,
  resolveVerifiedUnit,
} from '../../server/src/modules/normalization/index.js';

describe('unit registry normalization', () => {
  it('normalizes case, whitespace, and micro-sign variants before lookup', () => {
    expect(normalizeUnitString(' 10^9 / L ')).toBe('10^9/l');
    expect(normalizeUnitString('G/DL')).toBe('g/dl');
    // Both Unicode micro signs fold to ASCII "u" so OCR readings match.
    expect(normalizeUnitString('10^3/µL')).toBe('10^3/ul');
    expect(normalizeUnitString('10^3/μL')).toBe('10^3/ul');
  });

  it('resolves only verified aliases and rejects blank or unknown units', () => {
    expect(resolveVerifiedUnit('g/dL')?.canonicalUnit).toBe('g/dL');
    expect(resolveVerifiedUnit('K/uL')?.canonicalUnit).toBe('K/uL');
    expect(resolveVerifiedUnit('')).toBeNull();
    expect(resolveVerifiedUnit('   ')).toBeNull();
    // µg normalizes to ug, which is not a verified CBC unit: it must not be guessed.
    expect(resolveVerifiedUnit('µg')).toBeNull();
    expect(resolveVerifiedUnit('bananas')).toBeNull();
  });

  it('converts only within the same dimension and keeps exact factors', () => {
    const perLiter = resolveVerifiedUnit('L/L');
    const percent = resolveVerifiedUnit('%');
    expect(perLiter).not.toBeNull();
    expect(percent).not.toBeNull();
    if (perLiter === null || percent === null) {
      throw new Error('verified units missing');
    }
    expect(areUnitsCompatible(perLiter, percent)).toBe(true);
    // 0.45 L/L is 45%; the factor direction must be exact, never approximate.
    expect(convertBetweenVerifiedUnits(0.45, perLiter, percent)).toBeCloseTo(45, 10);
    expect(convertBetweenVerifiedUnits(45, percent, perLiter)).toBeCloseTo(0.45, 10);

    const gramsPerDl = resolveVerifiedUnit('g/dL');
    const femtoliter = resolveVerifiedUnit('fL');
    expect(gramsPerDl).not.toBeNull();
    expect(femtoliter).not.toBeNull();
    if (gramsPerDl === null || femtoliter === null) {
      throw new Error('verified units missing');
    }
    expect(areUnitsCompatible(gramsPerDl, femtoliter)).toBe(false);
    expect(convertBetweenVerifiedUnits(13, gramsPerDl, femtoliter)).toBeNull();
    // Identical units pass the value through unchanged.
    expect(convertBetweenVerifiedUnits(13.7, gramsPerDl, gramsPerDl)).toBe(13.7);
  });
});
