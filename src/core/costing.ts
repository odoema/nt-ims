import type { CostLine } from './types';
import { convert, r2 } from './units';

export interface CostInput { lines: CostLine[]; planned: number; good: number; labour: number; power: number; transport: number; other: number; wholesale: number; retail: number }

/** What one line costs. The price is for one `per` unit, so 500 g at 8,000 a kg is 4,000. */
export const lineCost = (l: CostLine) => r2(convert(l.qty || 0, l.unit, l.per) * (l.price || 0));

/** Total cost is shared over the good pieces only, so spoilage makes every good piece dearer. */
export function costOf(v: CostInput) {
  const sum = (k: CostLine['kind']) => r2(v.lines.filter((l) => l.kind === k).reduce((a, l) => a + lineCost(l), 0));
  const raw = sum('raw'), pack = sum('pack'), extra = r2((v.labour || 0) + (v.power || 0) + (v.transport || 0) + (v.other || 0));
  const total = r2(raw + pack + extra), each = v.good > 0 ? r2(total / v.good) : 0;
  const at = (price: number) => ({ price, profit: r2(price - each), batch: r2((price - each) * v.good), margin: price ? (price - each) / price : 0, markup: each ? (price - each) / each : 0 });
  const lost = Math.max(0, (v.planned || 0) - (v.good || 0));
  return { raw, pack, extra, total, each, wholesale: at(v.wholesale || 0), retail: at(v.retail || 0), lost, lostCost: v.planned > 0 ? r2((total / v.planned) * lost) : 0 };
}

/** The price that leaves this share of itself as profit, rounded up to the next 100 shillings. */
export const priceFor = (each: number, margin: number) => (margin >= 0 && margin < 1 ? Math.ceil(r2(each / (1 - margin)) / 100) * 100 : 0);

/** The same batch, bigger or smaller. */
export const rescale = (lines: CostLine[], k: number) => lines.map((l) => ({ ...l, qty: Math.round(l.qty * k * 1e4) / 1e4 }));
