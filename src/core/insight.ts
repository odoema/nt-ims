import { addDays, date } from './format';

/** One amount that can be added up along any of its labels. */
export interface Fact { date?: string; value: number; dims: Record<string, string> }
export interface Slice { key: string; label: string; value: number }
export interface Bin { key: string; label: string; from: string; to: string }

/** Totals per label, largest first. Everything past the limit is added into Other, so the bars still sum to the whole. */
export function group(facts: Fact[], dim: string, limit = 8): Slice[] {
  const m = new Map<string, number>();
  for (const f of facts) { const k = f.dims[dim] || 'Not stated'; m.set(k, (m.get(k) ?? 0) + f.value); }
  const all = [...m].map(([key, value]) => ({ key, label: key, value })).filter((x) => x.value !== 0).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  if (all.length <= limit) return all;
  const rest = all.slice(limit - 1);
  return [...all.slice(0, limit - 1), { key: '', label: `Other (${rest.length})`, value: rest.reduce((a, x) => a + x.value, 0) }];
}

/** Weeks that end on the last day, so the newest one is always whole up to today. */
export function weeks(to: string, n: number): Bin[] {
  return Array.from({ length: n }, (_, k) => { const end = addDays(to, -7 * (n - 1 - k)), from = addDays(end, -6); return { key: end, from, to: end, label: date(end).replace(/ \d{4}$/, '') }; });
}
export function months(to: string, n: number): Bin[] {
  const [y, m] = to.split('-').map(Number);
  return Array.from({ length: n }, (_, k) => {
    const a = new Date(Date.UTC(y, m - n + k, 1)), key = a.toISOString().slice(0, 7), last = new Date(Date.UTC(y, m - n + k + 1, 0)).toISOString().slice(0, 10);
    return { key, from: `${key}-01`, to: last < to ? last : to, label: a.toLocaleDateString('en-GB', { month: 'short', ...(n > 12 || a.getUTCMonth() === 0 ? { year: '2-digit' } : {}), timeZone: 'UTC' }) };
  });
}
/** Weeks for a short spread of dates, months for a long one. */
export function autoBins(facts: Fact[], today: string): Bin[] {
  const d = facts.map((f) => f.date).filter(Boolean).sort() as string[];
  if (!d.length) return [];
  const last = d[d.length - 1] > today ? d[d.length - 1] : today, days = (Date.parse(last) - Date.parse(d[0])) / 86400000;
  return days <= 56 ? weeks(last, Math.max(4, Math.ceil((days + 1) / 7))) : months(last, Math.min(12, Math.max(3, Math.round(days / 30.4) + 1)));
}
export const inBin = (d: string | undefined | null, b: { from: string; to: string }) => !!d && d >= b.from && d <= b.to;
export const total = (facts: Fact[]) => facts.reduce((a, f) => a + f.value, 0);

/** 1,234,567 becomes 1.23M. For axes and small spaces only: the exact figure is always one tap away. */
export function short(n: number): string {
  const a = Math.abs(n), f = (x: number, s: string) => `${(n / x).toLocaleString('en-UG', { maximumFractionDigits: a / x >= 100 ? 0 : a / x >= 10 ? 1 : 2 })}${s}`;
  return a >= 1e9 ? f(1e9, 'bn') : a >= 1e6 ? f(1e6, 'M') : a >= 1e4 ? f(1e3, 'K') : n.toLocaleString('en-UG', { maximumFractionDigits: 2 });
}
/** Round steps for the axis: 0, 20, 40, 60. */
export function ticks(max: number, n = 4): number[] {
  if (!(max > 0)) return [0, 1];
  const raw = max / n, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= raw)!;
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6);
}
