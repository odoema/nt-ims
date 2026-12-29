import { describe, expect, it } from 'vitest';
import { autoBins, group, months, short, ticks, total, weeks, type Fact } from '../../src/core/insight';

const f = (value: number, a: string, date?: string): Fact => ({ value, date, dims: { a } });
describe('chart figures', () => {
  it('groups, ranks, and keeps the total when small ones become Other', () => {
    const x = Array.from({ length: 12 }, (_, i) => f(i + 1, `P${i}`)), g = group(x, 'a', 5);
    expect(g.map((r) => r.label)).toEqual(['P11', 'P10', 'P9', 'P8', 'Other (8)']);
    expect(g.reduce((a, r) => a + r.value, 0)).toBe(total(x));
    expect(group([f(2, 'A'), f(-2, 'A'), f(3, '')], 'a')).toEqual([{ key: 'Not stated', label: 'Not stated', value: 3 }]);
  });
  it('cuts time into weeks and months with no gap and no overlap', () => {
    const w = weeks('2026-12-29', 8);
    expect(w[7]).toMatchObject({ from: '2026-12-23', to: '2026-12-29' });
    for (let i = 1; i < 8; i++) expect(Date.parse(w[i].from) - Date.parse(w[i - 1].to)).toBe(86400000);
    expect(months('2027-01-15', 3).map((m) => [m.from, m.to])).toEqual([['2026-11-01', '2026-11-30'], ['2026-12-01', '2026-12-31'], ['2027-01-01', '2027-01-15']]);
    expect(autoBins([f(1, '', '2026-12-01')], '2026-12-29')).toHaveLength(5);
    expect(autoBins([f(1, '', '2026-02-01')], '2026-12-29')[0].from <= '2026-02-01').toBe(true);
    expect(autoBins([], '2026-12-29')).toEqual([]);
  });
  it('writes short figures and round axis steps', () => {
    expect([950, 12500, 503068, 1234567, 2.5e9].map(short)).toEqual(['950', '12.5K', '503K', '1.23M', '2.5bn']);
    expect(ticks(95)).toEqual([0, 25, 50, 75, 100]);
    expect(ticks(0)).toEqual([0, 1]);
    for (const m of [1, 3, 7, 48, 1999, 503068]) expect(ticks(m).at(-1)).toBeGreaterThanOrEqual(m);
  });
});
