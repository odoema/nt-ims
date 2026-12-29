import { act, fail, need, pickLots, type Ctx, type Move } from '../engine';
import type { Formula, FormulaLine, LotUse, Material, Product, Production, ProductionLine, QcResult } from '../types';
import { addMonths, batchNumber, num, today } from '../format';
import { convert, isCounted, r2, r6 } from '../units';

/** Works out what a run needs, in each material's own stock unit. */
export function scaleFormula(f: Pick<Formula, 'batchQty' | 'lines'>, qty: number, unitOf: (m: string) => string | undefined): ProductionLine[] {
  if (!(f.batchQty > 0)) fail('The formula has no batch size.');
  return f.lines.map((l) => {
    const unit = unitOf(l.m) ?? fail(`${l.name} is in the formula but not in the materials list.`);
    const raw = convert((l.qty * qty) / f.batchQty, l.unit, unit);
    return { m: l.m, name: l.name, kind: l.kind, unit, need: isCounted(unit) ? Math.ceil(raw - 1e-6) : raw, issued: 0, used: 0, wasted: 0, lots: [] };
  });
}

export async function saveFormula(ctx: Ctx, id: string | null, v: {
  productId: string; name: string; batchQty: number; lines: FormulaLine[]; overhead: number; method?: string; change: string; active: boolean;
}) {
  need(ctx, 'formulas.edit', 'change formulas');
  if (!v.productId) fail('Choose the product this formula makes.');
  if (!(v.batchQty > 0)) fail('Enter how many pieces the formula makes.');
  const lines = v.lines.filter((l) => l.m);
  if (!lines.length) fail('Add at least one ingredient.');
  if (lines.some((l) => !(l.qty > 0))) fail('Every line needs a quantity above zero.');
  if (new Set(lines.map((l) => l.m)).size !== lines.length) fail('The same material is listed twice. Combine the two lines.');
  if (id && !v.change.trim()) fail('Say what changed and why. It is kept with the version history.');
  return act(ctx, async (t) => {
    const product = await t.must<Product>(`products/${v.productId}`, 'Product');
    const no = id ?? (await t.next('FRM'));
    const old = id ? await t.must<Formula>(`formulas/${id}`, 'Formula') : null;
    const version = (old?.version ?? 0) + 1;
    const data = {
      productId: v.productId, productName: product.name, name: v.name.trim() || 'Standard', version, batchQty: v.batchQty,
      lines, overhead: v.overhead || 0, method: v.method || null, change: v.change.trim() || 'First version', active: v.active,
    };
    if (old) t.update(`formulas/${no}`, data); else await t.create(`formulas/${no}`, data);
    await t.create(`formulas/${no}/versions/${version}`, data);
    return { action: old ? 'update' : 'create', entity: 'formula', ref: no, summary: `${product.name}, ${data.name}: version ${version}. ${data.change}`, result: no };
  });
}

export async function planProduction(ctx: Ctx, v: { formulaId: string; qty: number; date: string; responsible: string; notes?: string }) {
  need(ctx, 'production.edit', 'plan production');
  if (!(v.qty > 0) || !Number.isInteger(v.qty)) fail('Enter a whole number of pieces to make.');
  if (!v.responsible.trim()) fail('Enter the person responsible for this batch.');
  return act(ctx, async (t) => {
    const f = await t.must<Formula>(`formulas/${v.formulaId}`, 'Formula');
    if (!f.active) fail('This formula is not in use. Confirm it on the Formulas page, or choose another.');
    const units: Record<string, string> = {};
    for (const l of f.lines) units[l.m] = (await t.must<Material>(`materials/${l.m}`, l.name)).unit;
    const no = await t.next('BN');
    const data: Omit<Production, 'id'> = {
      productId: f.productId, productName: f.productName, formulaId: f.id, formulaName: f.name, formulaVersion: f.version,
      qty: v.qty, date: v.date, responsible: v.responsible.trim(), notes: v.notes || null, status: 'planned',
      lines: scaleFormula(f, v.qty, (m) => units[m]), overhead: r2((f.overhead * v.qty) / f.batchQty),
      batchNo: null, startedOn: null, finishedOn: null, expiry: null, good: 0, lost: 0, lossReason: null, overrideReason: null, overrideBy: null,
      cancelReason: null, costRaw: 0, costPack: 0, costTotal: 0, unitCost: 0, qc: null,
    };
    await t.create(`production/${no}`, data);
    return { action: 'create', entity: 'production', ref: no, summary: `Planned ${num(v.qty)} × ${f.productName}`, result: no };
  });
}

export async function startProduction(ctx: Ctx, no: string, overrideReason = '') {
  need(ctx, 'stock.issue', 'issue materials to production');
  return act(ctx, async (t) => {
    const b = await t.must<Production>(`production/${no}`, 'Batch');
    if (b.status !== 'planned') fail('Materials were already issued for this batch.');
    const moves: Move[] = [];
    const short: string[] = [];
    const lines: ProductionLine[] = [];
    for (const l of b.lines) {
      const m = await t.must<Material>(`materials/${l.m}`, l.name);
      const p = pickLots(m.lots, l.need);
      if (p.short > 0) short.push(`${l.name}: short by ${num(p.short)} ${l.unit}`);
      moves.push(...p.picked.map((x) => ({ k: 'm' as const, id: l.m, lotId: x.id, d: x.d })));
      lines.push({ ...l, issued: r6(l.need - p.short), lots: p.picked.map(({ d: _d, ...x }) => x) });
    }
    if (short.length) {
      if (!overrideReason.trim()) fail(`Not enough material. ${short.join('; ')}.`);
      need(ctx, 'production.override', 'start production with materials short');
    }
    await t.post({ type: 'ISSUE', ref: no, reason: `Issued for ${num(b.qty)} × ${b.productName}`, moves });
    t.update(`production/${no}`, {
      status: 'in_progress', lines, startedOn: today(),
      overrideReason: short.length ? `${overrideReason.trim()} (${short.join('; ')})` : null, overrideBy: short.length ? ctx.user.name : null,
    });
    return { action: short.length ? 'override' : 'issue', entity: 'production', ref: no, summary: `Issued materials for ${b.productName}${short.length ? `. Override: ${overrideReason.trim()}. ${short.join('; ')}` : ''}` };
  });
}

/** Moves an issued line to its actual usage: takes more stock first-expiry-first, or puts the rest back where it came from. */
function settle(l: ProductionLine, used: number, m: Material): { moves: Move[]; lots: LotUse[] } {
  const lots = structuredClone(l.lots);
  let diff = r6(used - l.issued);
  if (diff > 0) {
    const p = pickLots(m.lots, diff);
    if (p.short > 0) fail(`You recorded ${num(used)} ${l.unit} of ${l.name}, but only ${num(used - p.short)} ${l.unit} was issued or in stock. Receive or correct the stock first.`);
    for (const x of p.picked) {
      const same = lots.find((y) => y.id === x.id);
      if (same) same.qty = r6(same.qty + x.qty);
      else lots.push({ id: x.id, no: x.no, qty: x.qty, cost: x.cost, exp: x.exp });
    }
    return { moves: p.picked.map((x) => ({ k: 'm', id: l.m, lotId: x.id, d: x.d })), lots };
  }
  const moves: Move[] = [];
  for (const x of [...lots].reverse()) {
    if (diff >= 0) break;
    const back = Math.min(x.qty, -diff);
    x.qty = r6(x.qty - back);
    diff = r6(diff + back);
    moves.push({ k: 'm', id: l.m, lotId: x.id, d: back, lot: { no: x.no, cost: x.cost, exp: x.exp ?? null, in: today(), src: 'Returned from production' } });
  }
  return { moves, lots: lots.filter((x) => x.qty > 0) };
}

export async function finishProduction(ctx: Ctx, no: string, v: {
  used: Record<string, number>; wasted: Record<string, number>; good: number; lost: number; lossReason: string; date: string; expiry?: string | null; overhead: number; batchNo?: string;
}) {
  need(ctx, 'production.edit', 'record production');
  if (!(v.good >= 0) || !Number.isInteger(v.good)) fail('Enter the number of good pieces made.');
  if (v.lost < 0) fail('Lost pieces cannot be negative.');
  if (v.good + v.lost <= 0) fail('Enter how many pieces were made.');
  if ((v.lost > 0 || Object.values(v.wasted).some((w) => w > 0)) && !v.lossReason.trim()) fail('Explain the losses or wastage.');
  return act(ctx, async (t) => {
    const b = await t.must<Production>(`production/${no}`, 'Batch');
    if (b.status !== 'in_progress') fail('This batch is not in production.');
    const moves: Move[] = [];
    const lines: ProductionLine[] = [];
    let costRaw = 0, costPack = 0;
    for (const l of b.lines) {
      const used = r6(v.used[l.m] ?? l.issued), wasted = r6(v.wasted[l.m] ?? 0);
      if (used < 0 || wasted < 0) fail(`Quantities for ${l.name} cannot be negative.`);
      if (wasted > used) fail(`Wastage of ${l.name} is part of what was used, so it cannot be higher.`);
      const s = settle(l, used, await t.must<Material>(`materials/${l.m}`, l.name));
      moves.push(...s.moves);
      const cost = s.lots.reduce((a, x) => a + x.qty * x.cost, 0);
      if (l.kind === 'raw') costRaw += cost; else costPack += cost;
      lines.push({ ...l, used, wasted, lots: s.lots });
    }
    await t.post({ type: 'USAGE', ref: no, reason: 'Actual usage compared with materials issued', date: v.date, moves });
    const p = await t.must<Product>(`products/${b.productId}`, 'Product');
    const batchNo = (v.batchNo?.trim() || batchNumber(p.batchCode, v.date)).toUpperCase();
    const total = r2(costRaw + costPack + v.overhead);
    t.update(`production/${no}`, {
      status: 'qc', batchNo, lines, good: v.good, lost: v.lost, lossReason: v.lossReason.trim() || null, finishedOn: v.date,
      expiry: v.expiry || (p.shelfMonths ? addMonths(v.date, p.shelfMonths) : null), overhead: v.overhead,
      costRaw: r2(costRaw), costPack: r2(costPack), costTotal: total, unitCost: v.good ? r2(total / v.good) : 0,
    });
    return { action: 'record', entity: 'production', ref: no, summary: `Made ${num(v.good)} × ${b.productName}, batch ${batchNo}, lost ${num(v.lost)}. Sent to quality check` };
  });
}

/** Approval is the only door into finished stock. */
export async function inspectBatch(ctx: Ctx, no: string, v: Omit<QcResult, 'inspector'>) {
  need(ctx, 'qc.approve', 'approve batches');
  return act(ctx, async (t) => {
    const b = await t.must<Production>(`production/${no}`, 'Batch');
    if (b.status !== 'qc') fail('This batch is not waiting for a quality check.');
    const accepted = v.approved ? v.accepted : 0;
    if (v.approved && !(accepted > 0 && accepted + v.sampleQty <= b.good && Number.isInteger(accepted) && Number.isInteger(v.sampleQty) && v.sampleQty >= 0)) fail(`Accepted pieces plus samples must be between 1 and ${num(b.good)}.`);
    if (v.sampleQty > 0 && !v.sampleAt.trim()) fail('Say where the samples are kept.');
    if ((!v.approved || accepted + v.sampleQty < b.good) && !v.remarks.trim()) fail('Add remarks explaining what failed.');
    const unitCost = accepted ? r2(b.costTotal / accepted) : 0;
    if (accepted) {
      await t.post({
        type: 'PRODUCTION', ref: no, reason: 'Passed quality check', date: v.date,
        moves: [{ k: 'p', id: b.productId, lotId: no, d: accepted, lot: { no: b.batchNo || no, cost: unitCost, exp: b.expiry ?? null, in: b.finishedOn ?? v.date, src: no } }],
      });
    }
    t.update(`production/${no}`, { status: v.approved ? 'completed' : 'rejected', unitCost, qc: { ...v, accepted, inspector: ctx.user.name } });
    return { action: v.approved ? 'approve' : 'reject', entity: 'quality', ref: no, summary: `${v.approved ? `Approved ${num(accepted)} of ${num(b.good)}` : 'Rejected'} ${b.productName}. ${v.remarks}` };
  });
}

export async function cancelProduction(ctx: Ctx, no: string, reason: string) {
  need(ctx, 'production.edit', 'cancel production');
  if (!reason.trim()) fail('Give a reason for cancelling.');
  return act(ctx, async (t) => {
    const b = await t.must<Production>(`production/${no}`, 'Batch');
    if (!['planned', 'in_progress'].includes(b.status)) fail('Only planned or running batches can be cancelled.');
    const moves: Move[] = [];
    for (const l of b.lines) if (l.issued) moves.push(...settle(l, 0, await t.must<Material>(`materials/${l.m}`, l.name)).moves);
    await t.post({ type: 'USAGE', ref: no, reason: `Batch cancelled: ${reason.trim()}`, moves });
    t.update(`production/${no}`, { status: 'cancelled', cancelReason: reason.trim() });
    return { action: 'cancel', entity: 'production', ref: no, summary: `Cancelled ${b.productName}. ${reason.trim()}` };
  });
}
