export type UnitDimension =
  | 'MASS_CONCENTRATION'
  | 'CELL_COUNT_RBC'
  | 'CELL_COUNT_WBC_PLT'
  | 'FRACTION_PERCENT'
  | 'VOLUME_FL'
  | 'MASS_PG';

export interface VerifiedUnitDefinition {
  readonly canonicalUnit: string;
  readonly dimension: UnitDimension;
  readonly toBaseFactor: number;
}

const VERIFIED_UNIT_ALIASES: Readonly<Record<string, VerifiedUnitDefinition>> = {
  'g/dl': { canonicalUnit: 'g/dL', dimension: 'MASS_CONCENTRATION', toBaseFactor: 10 },
  'gm/dl': { canonicalUnit: 'g/dL', dimension: 'MASS_CONCENTRATION', toBaseFactor: 10 },
  'g/l': { canonicalUnit: 'g/L', dimension: 'MASS_CONCENTRATION', toBaseFactor: 1 },
  'gm/l': { canonicalUnit: 'g/L', dimension: 'MASS_CONCENTRATION', toBaseFactor: 1 },

  '10^12/l': { canonicalUnit: '10^12/L', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },
  '10*12/l': { canonicalUnit: '10^12/L', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },
  't/l': { canonicalUnit: '10^12/L', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },
  '10^6/ul': { canonicalUnit: '10^6/uL', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },
  'm/ul': { canonicalUnit: 'M/uL', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },
  'mill/ul': { canonicalUnit: 'M/uL', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },
  'millions/ul': { canonicalUnit: 'M/uL', dimension: 'CELL_COUNT_RBC', toBaseFactor: 1 },

  '10^9/l': { canonicalUnit: '10^9/L', dimension: 'CELL_COUNT_WBC_PLT', toBaseFactor: 1 },
  '10*9/l': { canonicalUnit: '10^9/L', dimension: 'CELL_COUNT_WBC_PLT', toBaseFactor: 1 },
  '10^3/ul': { canonicalUnit: '10^3/uL', dimension: 'CELL_COUNT_WBC_PLT', toBaseFactor: 1 },
  'k/ul': { canonicalUnit: 'K/uL', dimension: 'CELL_COUNT_WBC_PLT', toBaseFactor: 1 },
  'thous/ul': { canonicalUnit: 'K/uL', dimension: 'CELL_COUNT_WBC_PLT', toBaseFactor: 1 },

  '%': { canonicalUnit: '%', dimension: 'FRACTION_PERCENT', toBaseFactor: 0.01 },
  'l/l': { canonicalUnit: 'L/L', dimension: 'FRACTION_PERCENT', toBaseFactor: 1 },

  fl: { canonicalUnit: 'fL', dimension: 'VOLUME_FL', toBaseFactor: 1 },
  pg: { canonicalUnit: 'pg', dimension: 'MASS_PG', toBaseFactor: 1 },
};

export function normalizeUnitString(rawUnit: string): string {
  return rawUnit.trim().replace(/\s+/g, '').replace(/µ/g, 'u').replace(/μ/g, 'u').toLowerCase();
}

export function resolveVerifiedUnit(rawUnit: string): VerifiedUnitDefinition | null {
  const key = normalizeUnitString(rawUnit);
  if (key.length === 0) {
    return null;
  }
  return VERIFIED_UNIT_ALIASES[key] ?? null;
}

export function areUnitsCompatible(
  unitA: VerifiedUnitDefinition,
  unitB: VerifiedUnitDefinition,
): boolean {
  return unitA.dimension === unitB.dimension;
}

export function convertBetweenVerifiedUnits(
  value: number,
  from: VerifiedUnitDefinition,
  to: VerifiedUnitDefinition,
): number | null {
  if (!areUnitsCompatible(from, to)) {
    return null;
  }
  if (from.canonicalUnit === to.canonicalUnit) {
    return value;
  }
  return (value * from.toBaseFactor) / to.toBaseFactor;
}
