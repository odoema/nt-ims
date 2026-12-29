import { act, can, fail, need, pickLots, type Act, type Ctx, type Move } from '../engine';
import type { DispatchLine, LotUse, Order, OrderLine, Outlet, OutletEventType, Partner, Product } from '../types';
import { num, today, ugx } from '../format';
import { r2, r6 } from '../units';
import { available } from './sales';

/*
 * Outlets hold our goods and pay as they sell. Sending goods to one is not a sale: the pieces leave the store
 * and move to the outlet's own balance. Revenue starts when the outlet reports what it sold.
 */
type Lines = { p: string; qty: number }[];
type Stock = Outlet['stock'];
interface EventLine { p: string; name: string; d: number; bal: number; value: number }

const cost = (lots: LotUse[]) => lots.reduce((a, l) => a + l.qty * l.cost, 0);
const total = (s: Stock) => r6(Object.values(s).reduce((a, x) => a + x.qty, 0));

function clean(lines: Lines) {
  const wanted = lines.filter((l) => l.p && l.qty);
  if (!wanted.length) fail('Add at least one product with a quantity.');
  if (wanted.some((l) => !(l.qty > 0) || !Number.isInteger(l.qty))) fail('Quantities must be whole numbers above zero.');
  if (new Set(wanted.map((l) => l.p)).size !== wanted.length) fail('The same product is listed twice. Combine the lines.');
  return wanted;
}
/** Takes pieces off the outlet, soonest expiry first. */
function take(stock: Stock, p: string, qty: number, outlet: string): LotUse[] {
  const s = stock[p];
  if (!s || s.qty < qty) fail(`${outlet} holds only ${num(s?.qty ?? 0)} ${s?.name ?? p}. Count the outlet first if that is wrong.`);
  let left = qty;
  const used: LotUse[] = [];
  for (const l of s.lots.sort((a, b) => (a.exp ?? '9999').localeCompare(b.exp ?? '9999'))) {
    const n = Math.min(l.qty, left);
    if (n > 0) { used.push({ ...l, qty: n }); l.qty = r6(l.qty - n); left = r6(left - n); }
  }
  s.lots = s.lots.filter((l) => l.qty > 0);
  s.qty = r6(s.qty - qty);
  return used;
}
function give(stock: Stock, p: string, name: string, lots: LotUse[]) {
  const s = (stock[p] ??= { name, qty: 0, lots: [] });
  for (const l of lots) {
    const same = s.lots.find((x) => x.id === l.id);
    if (same) same.qty = r6(same.qty + l.qty); else s.lots.push({ ...l });
    s.qty = r6(s.qty + l.qty);
  }
}
async function open(t: Act, id: string) {
  const c = await t.must<Partner>(`customers/${id}`, 'Outlet');
  const o = await t.get<Outlet>(`outlets/${id}`);
  return { c, exists: !!o, before: o?.qty ?? 0, stock: structuredClone(o?.stock ?? {}) as Stock };
}
/** Writes the new balance and the history entry that explains it. The rules refuse one without the other. */
async function settle(t: Act, id: string, o: Awaited<ReturnType<typeof open>>, e: { type: OutletEventType; date: string; ref: string; note: string; lines: EventLine[] }) {
  const no = await t.next('OT');
  for (const [p, s] of Object.entries(o.stock)) if (!s.qty) delete o.stock[p];
  const qty = total(o.stock);
  await t.create(`outletEvents/${no}`, { ...e, outletId: id, outletName: o.c.name, prev: o.before, bal: qty, _j: t.journalId });
  const data = { name: o.c.name, stock: o.stock, qty, _o: no };
  if (o.exists) t.update(`outlets/${id}`, data); else await t.create(`outlets/${id}`, data);
  return no;
}
const line = (stock: Stock, p: string, name: string, d: number, value: number): EventLine => ({ p, name, d, bal: stock[p]?.qty ?? 0, value: r2(value) });
const notFuture = (d: string) => { if (d > today()) fail('The date is in the future.'); };

export async function sendToOutlet(ctx: Ctx, v: { outletId: string; date: string; lines: Lines; method: string; vehicle: string; driver: string; parcelRef: string; transportCost: number; remarks: string }) {
  need(ctx, 'dispatch.approve', 'send goods out of the store');
  if (!v.outletId) fail('Choose the outlet.');
  notFuture(v.date);
  const wanted = clean(v.lines);
  return act(ctx, async (t) => {
    const o = await open(t, v.outletId);
    const moves: Move[] = [], sent: DispatchLine[] = [], lines: EventLine[] = [];
    for (const w of wanted) {
      const p = await t.must<Product>(`products/${w.p}`, 'Product');
      if (w.qty > available(p)) fail(`${p.name}: only ${num(available(p))} free to send. The rest is reserved or not in stock.`);
      const pick = pickLots(p.lots, w.qty);
      if (pick.short) fail(`${p.name}: only ${num(w.qty - pick.short)} in date and in stock.`);
      const lots = pick.picked.map(({ d: _d, ...y }) => y), name = `${p.name} ${p.size}`.trim();
      moves.push(...pick.picked.map((y) => ({ k: 'p' as const, id: w.p, lotId: y.id, d: y.d })));
      sent.push({ p: w.p, name: p.name, qty: w.qty, price: 0, lots, delivered: 0, returned: 0, damaged: 0 });
      give(o.stock, w.p, name, lots);
      lines.push(line(o.stock, w.p, name, w.qty, cost(lots)));
    }
    const dn = await t.next('DN');
    await t.post({ type: 'DISPATCH', ref: dn, party: o.c.name, reason: `Sent to ${o.c.name} to sell`, date: v.date, moves });
    await t.create(`dispatches/${dn}`, {
      orderId: '', customerId: v.outletId, customerName: o.c.name, date: v.date, lines: sent, status: 'dispatched', destination: o.c.address || o.c.name, method: v.method,
      vehicle: v.vehicle || null, driver: v.driver || null, phone: o.c.phone || null, parcelRef: v.parcelRef || null, authorizedBy: ctx.user.name, recipient: null, deliveredOn: null,
      remarks: v.remarks || null, photos: [], transportCost: v.transportCost || 0, counter: false, legacy: false, outlet: true, signedBy: null, _j: t.journalId,
    });
    await settle(t, v.outletId, o, { type: 'SENT', date: v.date, ref: dn, note: v.remarks, lines });
    return { action: 'send', entity: 'outlet', ref: dn, summary: `Sent ${num(wanted.reduce((a, l) => a + l.qty, 0))} pieces to ${o.c.name} to sell`, result: dn };
  });
}

export async function outletSale(ctx: Ctx, v: { outletId: string; date: string; lines: { p: string; qty: number; price: number }[]; paid: number; method: string; ref: string; notes: string }) {
  need(ctx, 'sales.quick', 'record outlet sales');
  notFuture(v.date);
  const wanted = clean(v.lines) as typeof v.lines;
  if (wanted.some((l) => !(l.price >= 0))) fail('Every line needs a price.');
  return act(ctx, async (t) => {
    const o = await open(t, v.outletId);
    const lines: OrderLine[] = [], ev: EventLine[] = [];
    let cogs = 0;
    for (const w of wanted) {
      const p = await t.must<Product>(`products/${w.p}`, 'Product');
      if (w.price < p.price && !can(ctx.user, 'orders.discount')) fail(`${p.name} sells at ${ugx(p.price)}. Your account cannot give discounts.`);
      const lots = take(o.stock, w.p, w.qty, o.c.name);
      cogs += cost(lots);
      lines.push({ p: w.p, name: p.name, qty: w.qty, list: p.price, price: w.price, reserved: 0, preparing: 0, dispatched: w.qty, returned: 0, lots });
      ev.push(line(o.stock, w.p, `${p.name} ${p.size}`.trim(), -w.qty, w.qty * w.price));
    }
    const sum = Math.round(lines.reduce((a, l) => a + l.qty * l.price, 0));
    if (v.paid < 0 || v.paid > sum || !Number.isInteger(v.paid)) fail(`The amount paid must be between 0 and ${ugx(sum)}.`);
    const no = await t.next('SO'), rct = v.paid ? await t.next('RCT') : null;
    const e = await settle(t, v.outletId, o, { type: 'SOLD', date: v.date, ref: no, note: v.notes, lines: ev });
    await t.create(`orders/${no}`, { customerId: v.outletId, customerName: o.c.name, date: v.date, due: null, destination: o.c.address || null, lines, subtotal: sum, discount: 0, total: sum, paid: v.paid, returnsValue: 0, cogs: r2(cogs), status: 'completed', counter: true, outlet: true, notes: v.notes || null, cancelReason: null, _p: rct, _o: e });
    if (rct) await t.create(`payments/${rct}`, { orderId: no, customerId: v.outletId, customerName: o.c.name, date: v.date, amount: v.paid, method: v.method, ref: v.ref || null, reversalOf: null, reason: null });
    return { action: 'sell', entity: 'outlet', ref: no, summary: `${o.c.name} sold ${num(lines.reduce((a, l) => a + l.qty, 0))} pieces for ${ugx(sum)}, paid ${ugx(v.paid)}`, result: { no, total: sum } };
  });
}

/** Undoes a sale entered by mistake. The pieces go back on the outlet's balance and the amount is credited. */
export async function undoOutletSale(ctx: Ctx, orderId: string, reason: string) {
  need(ctx, 'dispatch.edit', 'undo outlet sales');
  if (!reason.trim()) fail('Give the reason.');
  return act(ctx, async (t) => {
    const s = await t.must<Order>(`orders/${orderId}`, 'Sale');
    if (!s.outlet) fail('Only sales reported by an outlet can be undone here.');
    if (s.returnsValue) fail('This sale was already undone.');
    if (s.paid) fail(`${ugx(s.paid)} was paid on this sale. Reverse the payment first.`);
    const o = await open(t, s.customerId);
    const ev = s.lines.map((l) => { give(o.stock, l.p, l.name, l.lots ?? []); return line(o.stock, l.p, l.name, l.qty, l.qty * l.price); });
    await settle(t, s.customerId, o, { type: 'UNDONE', date: today(), ref: orderId, note: reason.trim(), lines: ev });
    t.update(`orders/${orderId}`, { lines: s.lines.map((l) => ({ ...l, returned: l.qty })), returnsValue: s.total, cogs: 0 });
    return { action: 'undo', entity: 'outlet', ref: orderId, summary: `Undid the sale ${orderId} by ${s.customerName}. ${reason.trim()}` };
  });
}

export async function returnFromOutlet(ctx: Ctx, v: { outletId: string; date: string; good: Record<string, number>; damaged: Record<string, number>; reason: string }) {
  need(ctx, 'dispatch.edit', 'record returns');
  if (!v.reason.trim()) fail('Give the reason the goods came back.');
  notFuture(v.date);
  return act(ctx, async (t) => {
    const o = await open(t, v.outletId);
    const moves: Move[] = [], lines: EventLine[] = [];
    for (const p of new Set([...Object.keys(v.good), ...Object.keys(v.damaged)])) {
      const good = v.good[p] ?? 0, bad = v.damaged[p] ?? 0;
      if (good < 0 || bad < 0 || !Number.isInteger(good) || !Number.isInteger(bad)) fail('Returned quantities must be whole numbers.');
      if (!(good + bad)) continue;
      const name = o.stock[p]?.name ?? p;
      const lots = take(o.stock, p, good + bad, o.c.name);
      let g = good;
      for (const l of lots) { const n = Math.min(g, l.qty); g -= n; moves.push({ k: 'p', id: p, lotId: l.id, d: n, damaged: l.qty - n, lot: { no: l.no, cost: l.cost, exp: l.exp ?? null, in: v.date, src: l.id } }); }
      lines.push(line(o.stock, p, name, -(good + bad), cost(lots)));
    }
    if (!moves.length) fail('Enter the quantities that came back.');
    const no = await t.next('RT');
    await t.post({ type: 'CUSTOMER_RETURN', ref: no, party: o.c.name, reason: v.reason.trim(), date: v.date, moves });
    await settle(t, v.outletId, o, { type: 'BACK', date: v.date, ref: no, note: v.reason.trim(), lines });
    return { action: 'return', entity: 'outlet', ref: no, summary: `${num(lines.reduce((a, l) => a - l.d, 0))} pieces came back from ${o.c.name}. ${v.reason.trim()}` };
  });
}

/** Sets the balance to what was counted on the outlet's shelf. Also used for goods sent before the system was in use. */
export async function countOutlet(ctx: Ctx, v: { outletId: string; date: string; counted: Record<string, number>; reason: string }) {
  need(ctx, 'stock.approve', 'change stock by counting');
  if (!v.outletId) fail('Choose the outlet.');
  if (!v.reason.trim()) fail('Say who counted and why. It is kept with the history.');
  notFuture(v.date);
  return act(ctx, async (t) => {
    const o = await open(t, v.outletId);
    const lines: EventLine[] = [];
    for (const [p, n] of Object.entries(v.counted)) {
      if (n < 0 || !Number.isInteger(n)) fail('Counts must be whole numbers.');
      const have = o.stock[p]?.qty ?? 0, d = n - have;
      if (!d) continue;
      const x = await t.must<Product>(`products/${p}`, 'Product'), name = `${x.name} ${x.size}`.trim();
      const value = d > 0 ? 0 : -cost(take(o.stock, p, -d, o.c.name));
      if (d > 0) give(o.stock, p, name, [{ id: 'counted', no: 'Counted', qty: d, cost: 0, exp: null }]);
      lines.push(line(o.stock, p, name, d, value));
    }
    if (!lines.length) fail('The count matches the system. There is nothing to change.');
    const no = await settle(t, v.outletId, o, { type: 'COUNT', date: v.date, ref: 'Count', note: v.reason.trim(), lines });
    return { action: 'count', entity: 'outlet', ref: no, summary: `Counted ${o.c.name}: ${lines.map((l) => `${l.name} ${l.d > 0 ? '+' : ''}${num(l.d)}`).join(', ')}. ${v.reason.trim()}` };
  });
}
