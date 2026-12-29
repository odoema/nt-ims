import type { CostLine } from '../types';
import { costOf, type CostInput } from '../costing';
import { act, fail, need, type Ctx } from '../engine';

export async function saveCosting(ctx: Ctx, v: CostInput & { title: string; productId: string | null; date: string; paper: number; notes: string }) {
  need(ctx, 'costs.view', 'work with costs');
  const lines: CostLine[] = v.lines.filter((l) => l.name.trim()).map((l) => ({ m: l.m ?? null, name: l.name.trim(), kind: l.kind, qty: l.qty || 0, unit: l.unit, per: l.per, price: l.price || 0 }));
  if (!v.title.trim()) fail('Give this costing a name.');
  if (!lines.length) fail('Add at least one ingredient or packaging item.');
  if (!(v.good > 0)) fail('Enter how many good pieces the batch gives.');
  const n = (x: number) => (x >= 0 ? x : fail('Costs and prices cannot be below zero.'));
  const c = costOf({ ...v, lines });
  return act(ctx, async (t) => {
    const no = await t.next('CST');
    await t.create(`costings/${no}`, {
      title: v.title.trim(), productId: v.productId, date: v.date, planned: v.planned || v.good, good: v.good, lines,
      labour: n(v.labour || 0), power: n(v.power || 0), transport: n(v.transport || 0), other: n(v.other || 0),
      wholesale: n(v.wholesale || 0), retail: n(v.retail || 0), paper: n(v.paper || 0), notes: v.notes.trim() || null, total: c.total, each: c.each,
    });
    return { action: 'create', entity: 'costing', ref: no, summary: `Saved a costing: ${v.title.trim()}`, result: no };
  });
}
