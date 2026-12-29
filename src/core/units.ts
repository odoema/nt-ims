export const UNITS = ['kg', 'g', 'mg', 'L', 'ml', 'pcs', 'pairs', 'rolls', 'sheets', 'm'] as const;

const FACTORS: Record<string, [family: string, factor: number]> = {
  kg: ['mass', 1000], g: ['mass', 1], mg: ['mass', 0.001],
  L: ['volume', 1000], ml: ['volume', 1],
};

/** Quantities are rounded to 6 decimals so 0.1 + 0.2 never drifts through the ledger. */
export const r6 = (n: number) => Math.round((n + Number.EPSILON) * 1e6) / 1e6;
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function compatibleUnits(unit: string): string[] {
  const f = FACTORS[unit];
  return f ? Object.keys(FACTORS).filter((u) => FACTORS[u][0] === f[0]) : [unit];
}

export function convert(qty: number, from: string, to: string): number {
  if (from === to) return r6(qty);
  const a = FACTORS[from], b = FACTORS[to];
  if (!a || !b || a[0] !== b[0]) throw new Error(`Cannot convert ${from} to ${to}. Change the unit on the formula line.`);
  return r6((qty * a[1]) / b[1]);
}

/** Things that are counted cannot be used in fractions, so they round up. */
export const isCounted = (unit: string) => ['pcs', 'pairs', 'rolls', 'sheets'].includes(unit);
