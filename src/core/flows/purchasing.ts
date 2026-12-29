import { act, can, fail, need, type Ctx, type Move } from '../engine';
import type { Intake, IntakeLine, Material, Partner, Purchase, PurchaseLine } from '../types';
import { num, today, ugx } from '../format';
import { r6 } from '../units';

type PartnerInput = Omit<Partner, 'id'>;
export async function savePartner(ctx: Ctx, kind: 'suppliers' | 'customers', id: string | null, v: PartnerInput) {
  need(ctx, `${kind}.edit`, `edit ${kind}`);
  if (!v.name.trim()) fail('Name is required.');
  const what = kind === 'suppliers' ? 'supplier' : 'customer';
  return act(ctx, async (t) => {
    const no = id ?? (await t.next(kind === 'suppliers' ? 'SUP' : 'CUS'));
    const data = {
      name: v.name.trim(), phone: v.phone ?? '', email: v.email ?? '', address: v.address ?? '', contact: v.contact ?? '',
      tin: v.tin ?? '', notes: v.notes ?? '', active: v.active,
    };
    if (id) t.update(`${kind}/${no}`, data); else await t.create(`${kind}/${no}`, data);
    return { action: id ? 'update' : 'create', entity: what, ref: no, summary: `${id ? 'Edited' : 'Registered'} ${what} ${data.name}`, result: no };
  });
}

export async function createPurchase(ctx: Ctx, v: {
  supplierId: string; date: string; expected?: string; notes?: string; lines: { m: string; qty: number; price: number }[];
}) {
  need(ctx, 'purchases.edit', 'create purchase orders');
  if (!v.supplierId) fail('Choose a supplier.');
  const wanted = v.lines.filter((l) => l.m);
  if (!wanted.length) fail('Add at least one material.');
  if (wanted.some((l) => !(l.qty > 0) || l.price < 0)) fail('Every line needs a quantity and a price.');
  if (new Set(wanted.map((l) => l.m)).size !== wanted.length) fail('The same material is listed twice. Combine the lines.');
  const ok = can(ctx.user, 'purchases.approve'); // people who approve orders do not have to approve their own twice
  return act(ctx, async (t) => {
    const s = await t.must<Partner>(`suppliers/${v.supplierId}`, 'Supplier');
    const lines: PurchaseLine[] = [];
    for (const l of wanted) {
      const m = await t.must<Material>(`materials/${l.m}`, 'Material');
      lines.push({ m: l.m, name: m.name, unit: m.unit, qty: l.qty, price: l.price, received: 0, rejected: 0, testing: 0 });
    }
    const total = Math.round(lines.reduce((a, l) => a + l.qty * l.price, 0));
    const no = await t.next('PO');
    await t.create(`purchases/${no}`, {
      supplierId: v.supplierId, supplierName: s.name, date: v.date, expected: v.expected || null, notes: v.notes || null, lines,
      status: ok ? 'approved' : 'draft', total, receivedValue: 0, paid: 0, invoiceNo: null, approvedBy: ok ? ctx.user.name : null, payments: [],
    });
    return { action: 'create', entity: 'purchase', ref: no, summary: `Ordered from ${s.name}, ${ugx(total)}`, result: no };
  });
}

export async function approvePurchase(ctx: Ctx, no: string) {
  need(ctx, 'purchases.approve', 'approve purchase orders');
  return act(ctx, async (t) => {
    const p = await t.must<Purchase>(`purchases/${no}`, 'Purchase order');
    if (p.status !== 'draft') fail('This order was already approved or closed.');
    t.update(`purchases/${no}`, { status: 'approved', approvedBy: ctx.user.name });
    return { action: 'approve', entity: 'purchase', ref: no, summary: `Approved order to ${p.supplierName}, ${ugx(p.total)}` };
  });
}
export async function cancelPurchase(ctx: Ctx, no: string, reason: string) {
  need(ctx, 'purchases.approve', 'cancel purchase orders');
  if (!reason.trim()) fail('Give a reason for cancelling.');
  return act(ctx, async (t) => {
    const p = await t.must<Purchase>(`purchases/${no}`, 'Purchase order');
    if (!['draft', 'approved'].includes(p.status) || p.lines.some((l) => l.testing)) fail('Goods already arrived on this order, so it cannot be cancelled.');
    t.update(`purchases/${no}`, { status: 'cancelled', notes: [p.notes, `Cancelled: ${reason.trim()}`].filter(Boolean).join('\n') });
    return { action: 'cancel', entity: 'purchase', ref: no, summary: `Cancelled order to ${p.supplierName}. ${reason.trim()}` };
  });
}

/** Step 1: goods arrive. They are recorded and held. Nothing enters usable stock yet. */
export async function receiveGoods(ctx: Ctx, no: string, v: {
  date: string; invoiceNo?: string; deliveredBy?: string; note?: string; lines: { m: string; arrived: number; lotNo?: string; exp?: string; loc?: string }[];
}) {
  need(ctx, 'stock.receive', 'receive goods');
  const got = v.lines.filter((l) => l.arrived > 0);
  if (!got.length) fail('Enter the quantities that arrived.');
  return act(ctx, async (t) => {
    const p = await t.must<Purchase>(`purchases/${no}`, 'Purchase order');
    if (!['approved', 'part_received'].includes(p.status)) fail('Only approved orders can be received.');
    const lines = structuredClone(p.lines);
    const grn = await t.next('GRN');
    const held: IntakeLine[] = got.map((g) => {
      const l = lines.find((x) => x.m === g.m)!;
      const left = r6(l.qty - l.received - l.testing);
      if (g.arrived > left) fail(`${l.name}: ${num(g.arrived)} ${l.unit} is more than the ${num(left)} ${l.unit} still on order. Raise another order for the extra.`);
      l.testing = r6(l.testing + g.arrived);
      return {
        m: g.m, name: l.name, unit: l.unit, price: l.price, arrived: g.arrived, lotNo: g.lotNo?.trim() || grn, exp: g.exp || null, loc: g.loc || null,
        accepted: 0, rejected: 0, sample: 0, sampleAt: '', sampleUntil: null, remarks: '',
        tests: { colour: '', smell: '', appearance: '', purity: '', moisture: '', packaging: '' },
      };
    });
    await t.create(`intakes/${grn}`, {
      purchaseId: no, supplierId: p.supplierId, supplierName: p.supplierName, date: v.date, invoiceNo: v.invoiceNo?.trim() || null,
      deliveredBy: v.deliveredBy?.trim() || null, note: v.note?.trim() || null, lines: held, status: 'testing', testedBy: null, testedOn: null,
    });
    t.update(`purchases/${no}`, { lines, invoiceNo: v.invoiceNo?.trim() || p.invoiceNo || null });
    return { action: 'receive', entity: 'intake', ref: grn, summary: `Goods arrived from ${p.supplierName}, waiting for quality test: ${held.map((h) => `${h.name} ${num(h.arrived)} ${h.unit}`).join(', ')}`, result: grn };
  });
}

/** Step 2: test, keep a sample, and release what passed into stock. */
export type TestResult = Pick<IntakeLine, 'm' | 'accepted' | 'sample' | 'sampleAt' | 'sampleUntil' | 'tests' | 'remarks'>;
export async function testGoods(ctx: Ctx, grn: string, v: { date: string; results: TestResult[] }) {
  need(ctx, 'materials.test', 'test incoming materials');
  return act(ctx, async (t) => {
    const g = await t.must<Intake>(`intakes/${grn}`, 'Delivery');
    if (g.status !== 'testing') fail('This delivery was already tested.');
    const p = await t.must<Purchase>(`purchases/${g.purchaseId}`, 'Purchase order');
    const orderLines = structuredClone(p.lines);
    const moves: Move[] = [];
    let value = 0;
    const lines = g.lines.map((l) => {
      const r = v.results.find((x) => x.m === l.m) ?? fail(`Record a result for ${l.name}.`);
      if (!(r.accepted >= 0) || r.accepted > l.arrived) fail(`${l.name}: accepted must be between 0 and ${num(l.arrived)} ${l.unit}.`);
      if (!(r.sample >= 0) || r.sample > r.accepted) fail(`${l.name}: the sample comes out of the accepted quantity.`);
      if (r.sample > 0 && !r.sampleAt.trim()) fail(`Say where the ${l.name} sample is kept.`);
      const rejected = r6(l.arrived - r.accepted);
      if (rejected > 0 && !r.remarks.trim()) fail(`Say why ${num(rejected)} ${l.unit} of ${l.name} was rejected.`);
      const o = orderLines.find((x) => x.m === l.m)!;
      o.testing = r6(o.testing - l.arrived); o.received = r6(o.received + r.accepted); o.rejected = r6(o.rejected + rejected);
      value += r.accepted * l.price;
      const stock = r6(r.accepted - r.sample);
      if (stock > 0) moves.push({ k: 'm', id: l.m, lotId: grn, d: stock, lot: { no: l.lotNo, cost: l.price, exp: l.exp, in: g.date, src: grn, loc: l.loc } });
      return { ...l, ...r, rejected };
    });
    await t.post({ type: 'RECEIPT', ref: grn, party: g.supplierName, reason: `Passed quality test, from ${g.supplierName}`, date: v.date, moves });
    for (const mv of moves) t.update(`materials/${mv.id}`, { price: lines.find((l) => l.m === mv.id)!.price });
    const accepted = lines.some((l) => l.accepted > 0), rejected = lines.some((l) => l.rejected > 0);
    t.update(`intakes/${grn}`, { lines, status: !accepted ? 'failed' : rejected ? 'part_passed' : 'passed', testedBy: ctx.user.name, testedOn: v.date });
    const full = orderLines.every((l) => l.received >= l.qty);
    t.update(`purchases/${g.purchaseId}`, { lines: orderLines, status: full ? 'received' : orderLines.some((l) => l.received > 0) ? 'part_received' : p.status, receivedValue: Math.round(p.receivedValue + value) });
    return { action: 'test', entity: 'intake', ref: grn, summary: `Tested delivery from ${g.supplierName}: ${lines.map((l) => `${l.name} accepted ${num(l.accepted)}, rejected ${num(l.rejected)}, sample ${num(l.sample)} ${l.unit}`).join('; ')}` };
  });
}

export async function paySupplier(ctx: Ctx, no: string, v: { amount: number; method: string; ref: string; date?: string }) {
  need(ctx, 'purchases.pay', 'record supplier payments');
  if (!(v.amount > 0) || !Number.isInteger(v.amount)) fail('Enter the amount paid in whole shillings.');
  return act(ctx, async (t) => {
    const p = await t.must<Purchase>(`purchases/${no}`, 'Purchase order');
    if (['draft', 'cancelled'].includes(p.status)) fail('This order is not approved.');
    if (p.paid + v.amount > p.total) fail(`Only ${ugx(p.total - p.paid)} is left to pay on this order.`);
    t.update(`purchases/${no}`, { paid: p.paid + v.amount, payments: [...p.payments, { date: v.date ?? today(), amount: v.amount, method: v.method, ref: v.ref, by: ctx.user.name }] });
    return { action: 'pay', entity: 'purchase', ref: no, summary: `Paid ${p.supplierName} ${ugx(v.amount)} by ${v.method}` };
  });
}
