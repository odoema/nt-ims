import { act, can, fail, need, pickLots, type Act, type Ctx, type Move } from '../engine';
import type { Dispatch, DispatchLine, Order, OrderLine, Partner, Payment, Product } from '../types';
import { num, today, ugx } from '../format';
import { r2, r6 } from '../units';

export const available = (p: Pick<Product, 'qty' | 'reserved'>) => Math.max(0, r6(p.qty - p.reserved));
export const balance = (o: Pick<Order, 'total' | 'returnsValue' | 'paid' | 'status'>) => (o.status === 'cancelled' ? 0 : o.total) - o.returnsValue - o.paid;
const stillOwed = (l: OrderLine) => l.qty - l.dispatched;

async function reserve(t: Act, l: OrderLine, want: number) {
  const p = await t.must<Product>(`products/${l.p}`, l.name);
  const take = Math.min(want, Math.floor(available(p)));
  if (take > 0) {
    l.reserved += take;
    t.update(`products/${l.p}`, { reserved: r6(p.reserved + take) });
  }
}
async function release(t: Act, l: OrderLine, n: number) {
  if (n <= 0) return;
  const p = await t.must<Product>(`products/${l.p}`, l.name);
  l.reserved -= n;
  t.update(`products/${l.p}`, { reserved: Math.max(0, r6(p.reserved - n)) });
}

export async function createOrder(ctx: Ctx, v: {
  customerId: string; date: string; due?: string; destination?: string; notes?: string; discount: number;
  lines: { p: string; qty: number; price: number }[];
}) {
  need(ctx, 'orders.edit', 'create orders');
  if (!v.customerId) fail('Choose a customer.');
  const wanted = v.lines.filter((l) => l.p);
  if (!wanted.length) fail('Add at least one product.');
  if (wanted.some((l) => !(l.qty > 0) || !Number.isInteger(l.qty))) fail('Quantities must be whole numbers above zero.');
  if (wanted.some((l) => l.price < 0) || v.discount < 0) fail('Prices and discounts cannot be negative.');
  if (new Set(wanted.map((l) => l.p)).size !== wanted.length) fail('The same product is listed twice. Combine the lines.');
  return act(ctx, async (t) => {
    const c = await t.must<Partner>(`customers/${v.customerId}`, 'Customer');
    const lines: OrderLine[] = [];
    for (const w of wanted) {
      const p = await t.must<Product>(`products/${w.p}`, 'Product');
      if (w.price < p.price && !can(ctx.user, 'orders.discount')) fail(`${p.name} sells at ${ugx(p.price)}. Your account cannot give discounts.`);
      const l: OrderLine = { p: w.p, name: p.name, qty: w.qty, list: p.price, price: w.price, reserved: 0, preparing: 0, dispatched: 0, returned: 0 };
      await reserve(t, l, w.qty);
      lines.push(l);
    }
    const subtotal = Math.round(lines.reduce((a, l) => a + l.qty * l.price, 0));
    const discount = Math.round(v.discount || 0);
    if (discount) need(ctx, 'orders.discount', 'give discounts');
    if (discount > subtotal) fail('The discount is more than the order total.');
    const no = await t.next('SO');
    await t.create(`orders/${no}`, {
      customerId: v.customerId, customerName: c.name, date: v.date, due: v.due || null, destination: v.destination || c.address || null,
      lines, subtotal, discount, total: subtotal - discount, paid: 0, returnsValue: 0, cogs: 0, status: 'pending', counter: false, notes: v.notes || null, cancelReason: null, _p: null,
    });
    const short = lines.filter((l) => l.reserved < l.qty);
    return {
      action: 'create', entity: 'order', ref: no, summary: `Order for ${c.name}, ${ugx(subtotal - discount)}${short.length ? `. Waiting for stock: ${short.map((l) => l.name).join(', ')}` : ''}`,
      result: { no, short: short.map((l) => ({ name: l.name, missing: l.qty - l.reserved })) },
    };
  });
}

/** Tops up reservations after new stock arrives. */
export async function reserveOrder(ctx: Ctx, no: string) {
  need(ctx, 'orders.edit', 'reserve stock');
  return act(ctx, async (t) => {
    const o = await t.must<Order>(`orders/${no}`, 'Order');
    if (!['pending', 'part_dispatched'].includes(o.status)) fail('This order is closed.');
    const lines = structuredClone(o.lines);
    let added = 0;
    for (const l of lines) {
      const before = l.reserved;
      await reserve(t, l, stillOwed(l) - l.reserved);
      added += l.reserved - before;
    }
    if (!added) fail('No free stock to reserve for this order yet.');
    t.update(`orders/${no}`, { lines });
    return { action: 'reserve', entity: 'order', ref: no, summary: `Reserved ${num(added)} more pieces for ${o.customerName}`, result: added };
  });
}

export async function cancelOrder(ctx: Ctx, no: string, reason: string) {
  need(ctx, 'orders.edit', 'cancel orders');
  if (!reason.trim()) fail('Give a reason for cancelling.');
  return act(ctx, async (t) => {
    const o = await t.must<Order>(`orders/${no}`, 'Order');
    if (o.status !== 'pending') fail('Only orders with nothing dispatched can be cancelled. Record a return instead.');
    if (o.lines.some((l) => l.preparing)) fail('A dispatch is being prepared for this order. Cancel it first.');
    if (o.paid > 0) fail(`${ugx(o.paid)} was paid on this order. Reverse the payment first.`);
    const lines = structuredClone(o.lines);
    for (const l of lines) await release(t, l, l.reserved);
    t.update(`orders/${no}`, { status: 'cancelled', cancelReason: reason.trim(), lines });
    return { action: 'cancel', entity: 'order', ref: no, summary: `Cancelled order for ${o.customerName}. ${reason.trim()}` };
  });
}

export async function recordPayment(ctx: Ctx, orderId: string, v: { amount: number; method: string; ref: string; date?: string }) {
  need(ctx, 'payments.record', 'record payments');
  if (!(v.amount > 0) || !Number.isInteger(v.amount)) fail('Enter the amount in whole shillings.');
  return act(ctx, async (t) => {
    const o = await t.must<Order>(`orders/${orderId}`, 'Order');
    if (o.status === 'cancelled') fail('This order was cancelled.');
    if (v.amount > balance(o)) fail(`The customer only owes ${ugx(balance(o))} on this order.`);
    const no = await t.next('RCT');
    await t.create(`payments/${no}`, { orderId, customerId: o.customerId, customerName: o.customerName, date: v.date ?? today(), amount: v.amount, method: v.method, ref: v.ref || null, reversalOf: null, reason: null });
    t.update(`orders/${orderId}`, { paid: o.paid + v.amount, _p: no });
    return { action: 'pay', entity: 'payment', ref: no, summary: `${o.customerName} paid ${ugx(v.amount)} by ${v.method} on ${orderId}`, result: no };
  });
}
/** Payments are never deleted. A wrong one is cancelled out by an equal negative entry. */
export async function reversePayment(ctx: Ctx, paymentId: string, reason: string) {
  need(ctx, 'payments.record', 'reverse payments');
  if (!reason.trim()) fail('Give a reason for reversing.');
  return act(ctx, async (t) => {
    const p = await t.must<Payment>(`payments/${paymentId}`, 'Payment');
    if (p.reversalOf) fail('This entry is itself a reversal.');
    const no = `${paymentId}-R`;
    if (await t.get(`payments/${no}`)) fail('This payment was already reversed.');
    const o = await t.must<Order>(`orders/${p.orderId}`, 'Order');
    await t.create(`payments/${no}`, { orderId: p.orderId, customerId: p.customerId, customerName: p.customerName, date: today(), amount: -p.amount, method: p.method, ref: p.ref ?? null, reversalOf: paymentId, reason: reason.trim() });
    t.update(`orders/${p.orderId}`, { paid: o.paid - p.amount, _p: no });
    return { action: 'reverse', entity: 'payment', ref: no, summary: `Reversed ${ugx(p.amount)} from ${p.customerName}. ${reason.trim()}` };
  });
}

export interface DispatchDetails { destination: string; method: string; vehicle?: string; driver?: string; phone?: string; recipient?: string; remarks?: string; date?: string }
export async function prepareDispatch(ctx: Ctx, orderId: string, v: DispatchDetails & { lines: { p: string; qty: number }[] }) {
  need(ctx, 'dispatch.edit', 'prepare dispatches');
  if (!v.destination.trim()) fail('Enter where the goods are going.');
  const wanted = v.lines.filter((l) => l.qty > 0);
  if (!wanted.length) fail('Enter the quantities to send.');
  return act(ctx, async (t) => {
    const o = await t.must<Order>(`orders/${orderId}`, 'Order');
    if (!['pending', 'part_dispatched'].includes(o.status)) fail('This order is closed.');
    const orderLines = structuredClone(o.lines);
    const share = o.subtotal ? o.total / o.subtotal : 1; // spreads an order discount over its lines
    const lines: DispatchLine[] = wanted.map((w) => {
      const l = orderLines.find((x) => x.p === w.p)!;
      const left = l.qty - l.dispatched - l.preparing;
      if (!Number.isInteger(w.qty) || w.qty > left) fail(`${l.name}: only ${num(left)} left to send on this order.`);
      l.preparing += w.qty;
      return { p: w.p, name: l.name, qty: w.qty, price: r2(l.price * share), lots: [], delivered: 0, returned: 0, damaged: 0 };
    });
    const no = await t.next('DN');
    await t.create(`dispatches/${no}`, {
      orderId, customerId: o.customerId, customerName: o.customerName, date: v.date || today(), lines, status: 'pending',
      destination: v.destination.trim(), method: v.method, vehicle: v.vehicle || null, driver: v.driver || null, phone: v.phone || null, parcelRef: null,
      authorizedBy: null, recipient: v.recipient || null, deliveredOn: null, remarks: v.remarks || null, photos: [], transportCost: 0, counter: false, legacy: false, signedBy: null,
    });
    t.update(`orders/${orderId}`, { lines: orderLines });
    return { action: 'create', entity: 'dispatch', ref: no, summary: `Prepared goods for ${o.customerName}, ${v.destination.trim()}`, result: no };
  });
}

export async function cancelDispatch(ctx: Ctx, no: string, reason: string) {
  need(ctx, 'dispatch.edit', 'cancel dispatches');
  if (!reason.trim()) fail('Give a reason for cancelling.');
  return act(ctx, async (t) => {
    const d = await t.must<Dispatch>(`dispatches/${no}`, 'Dispatch');
    if (d.legacy ? d.status === 'cancelled' : d.status !== 'pending') fail('These goods have already left. Record a return instead.');
    if (!d.legacy) {
      const o = await t.must<Order>(`orders/${d.orderId}`, 'Order');
      const lines = structuredClone(o.lines);
      for (const x of d.lines) lines.find((l) => l.p === x.p)!.preparing -= x.qty;
      t.update(`orders/${d.orderId}`, { lines });
    }
    t.update(`dispatches/${no}`, { status: 'cancelled', remarks: `Cancelled: ${reason.trim()}` });
    return { action: 'cancel', entity: 'dispatch', ref: no, summary: `Cancelled dispatch to ${d.customerName}. ${reason.trim()}` };
  });
}

/** Authorizing a dispatch takes the goods out of stock, batch by batch, soonest expiry first. */
export async function sendDispatch(ctx: Ctx, no: string) {
  need(ctx, 'dispatch.approve', 'authorize goods leaving the store');
  return act(ctx, async (t) => {
    const d = await t.must<Dispatch>(`dispatches/${no}`, 'Dispatch');
    if (d.status !== 'pending') fail('This dispatch was already authorized or cancelled.');
    const o = await t.must<Order>(`orders/${d.orderId}`, 'Order');
    const orderLines = structuredClone(o.lines);
    const moves: Move[] = [];
    const lines: DispatchLine[] = [];
    let cogs = o.cogs;
    for (const x of d.lines) {
      const p = await t.must<Product>(`products/${x.p}`, x.name);
      const l = orderLines.find((y) => y.p === x.p)!;
      const fromReserve = Math.min(l.reserved, x.qty);
      const free = available(p);
      if (x.qty - fromReserve > free) fail(`${x.name}: ${num(x.qty)} needed, but only ${num(fromReserve + free)} can be sent. The rest is reserved for other orders or not in stock.`);
      const pick = pickLots(p.lots, x.qty);
      if (pick.short) fail(`${x.name}: only ${num(x.qty - pick.short)} in date and in stock.`);
      moves.push(...pick.picked.map((y) => ({ k: 'p' as const, id: x.p, lotId: y.id, d: y.d })));
      cogs += pick.picked.reduce((a, y) => a + y.qty * y.cost, 0);
      l.reserved -= fromReserve; l.preparing -= x.qty; l.dispatched += x.qty;
      t.update(`products/${x.p}`, { reserved: Math.max(0, r6(p.reserved - fromReserve)) });
      lines.push({ ...x, lots: pick.picked.map(({ d: _d, ...y }) => y) });
    }
    await t.post({ type: 'DISPATCH', ref: no, party: d.customerName, reason: `Sent to ${d.customerName}, ${d.destination}`, date: d.date, moves });
    t.update(`dispatches/${no}`, { status: 'dispatched', lines, authorizedBy: ctx.user.name });
    t.update(`orders/${d.orderId}`, { lines: orderLines, cogs: r2(cogs), status: orderLines.every((l) => l.dispatched >= l.qty) ? 'completed' : 'part_dispatched' });
    return { action: 'authorize', entity: 'dispatch', ref: no, summary: `Goods left for ${d.customerName}, ${d.destination}` };
  });
}

export async function updateDispatch(ctx: Ctx, no: string, v: { inTransit?: boolean; parcelRef?: string; vehicle?: string; driver?: string; phone?: string; transportCost?: number }) {
  need(ctx, 'dispatch.edit', 'update deliveries');
  return act(ctx, async (t) => {
    const d = await t.must<Dispatch>(`dispatches/${no}`, 'Dispatch');
    if (['cancelled', 'delivered', 'returned'].includes(d.status)) fail('This dispatch is closed.');
    const patch: any = { parcelRef: v.parcelRef ?? d.parcelRef ?? null, vehicle: v.vehicle ?? d.vehicle ?? null, driver: v.driver ?? d.driver ?? null, phone: v.phone ?? d.phone ?? null, transportCost: v.transportCost ?? d.transportCost ?? 0 };
    if (v.inTransit) {
      if (d.status !== 'dispatched') fail('Only dispatched goods can be marked in transit.');
      patch.status = 'in_transit';
    }
    t.update(`dispatches/${no}`, patch);
    return { action: 'update', entity: 'dispatch', ref: no, summary: v.inTransit ? `In transit to ${d.customerName}` : `Transport details updated for ${d.customerName}` };
  });
}

/** Photos are shrunk on the phone first, so proof of delivery needs no paid storage. */
export async function attachPhoto(ctx: Ctx, no: string, kind: string, dataUrl: string) {
  need(ctx, 'dispatch.edit', 'add photos');
  if (dataUrl.length > 900_000) fail('The photo is too large. Take it again at a lower resolution.');
  return act(ctx, async (t) => {
    const d = await t.must<Dispatch>(`dispatches/${no}`, 'Dispatch');
    if (d.photos.length >= 8) fail('A dispatch can hold up to 8 photos.');
    const id = await t.next('IMG');
    await t.create(`attachments/${id}`, { ref: no, kind, data: dataUrl });
    t.update(`dispatches/${no}`, { photos: [...d.photos, { id, kind }] });
    return { action: 'attach', entity: 'dispatch', ref: no, summary: `Added photo: ${kind}`, result: id };
  });
}

export async function deliverDispatch(ctx: Ctx, no: string, v: { recipient: string; date: string; delivered: Record<string, number>; remarks: string }) {
  need(ctx, 'dispatch.edit', 'confirm deliveries');
  if (!v.recipient.trim()) fail('Enter who received the goods.');
  return act(ctx, async (t) => {
    const d = await t.must<Dispatch>(`dispatches/${no}`, 'Dispatch');
    if (!['dispatched', 'in_transit', 'partially_delivered'].includes(d.status)) fail('These goods have not left yet, or delivery was already confirmed.');
    const lines = d.lines.map((l) => {
      const n = v.delivered[l.p] ?? l.qty;
      if (n < 0 || n > l.qty - l.returned - l.damaged) fail(`${l.name}: delivered must be between 0 and ${num(l.qty - l.returned - l.damaged)}.`);
      return { ...l, delivered: n };
    });
    const full = lines.every((l) => l.delivered === l.qty);
    if (!full && !v.remarks.trim()) fail('Explain what was missing from the delivery.');
    t.update(`dispatches/${no}`, { lines, status: full ? 'delivered' : 'partially_delivered', recipient: v.recipient.trim(), deliveredOn: v.date, remarks: v.remarks.trim() || d.remarks || null });
    return { action: 'deliver', entity: 'dispatch', ref: no, summary: `${full ? 'Delivered' : 'Partly delivered'} to ${v.recipient.trim()} for ${d.customerName}` };
  });
}

export async function returnDispatch(ctx: Ctx, no: string, v: { good: Record<string, number>; damaged: Record<string, number>; reason: string; date: string }) {
  need(ctx, 'dispatch.edit', 'record returns');
  if (!v.reason.trim()) fail('Give the reason for the return.');
  return act(ctx, async (t) => {
    const d = await t.must<Dispatch>(`dispatches/${no}`, 'Dispatch');
    if (d.outlet) fail('These goods belong to an outlet. Record the return on the Outlets page.');
    if (d.legacy || ['pending', 'cancelled'].includes(d.status)) fail('Only goods sent through the system can be returned here.');
    const o = await t.must<Order>(`orders/${d.orderId}`, 'Order');
    const orderLines = structuredClone(o.lines);
    const moves: Move[] = [];
    let credit = 0, cogs = 0;
    const lines = d.lines.map((l) => {
      const good = v.good[l.p] ?? 0, bad = v.damaged[l.p] ?? 0;
      if (good < 0 || bad < 0 || !Number.isInteger(good) || !Number.isInteger(bad)) fail('Returned quantities must be whole numbers.');
      if (good + bad > l.qty - l.returned - l.damaged) fail(`${l.name}: more is being returned than was sent.`);
      let left = good + bad, goodLeft = good, skip = l.returned + l.damaged;
      for (const x of [...l.lots].reverse()) {
        const usable = Math.max(0, x.qty - skip); skip = Math.max(0, skip - x.qty);
        const n = Math.min(usable, left);
        if (!n) continue;
        const g = Math.min(n, goodLeft);
        moves.push({ k: 'p', id: l.p, lotId: x.id, d: g, damaged: n - g, lot: { no: x.no, cost: x.cost, exp: x.exp ?? null, in: v.date, src: x.id } });
        cogs += g * x.cost; left -= n; goodLeft -= g;
      }
      credit += (good + bad) * l.price;
      orderLines.find((y) => y.p === l.p)!.returned += good + bad;
      return { ...l, returned: l.returned + good, damaged: l.damaged + bad, delivered: Math.min(l.delivered, l.qty - l.returned - good - l.damaged - bad) };
    });
    if (!moves.length) fail('Enter the quantities that came back.');
    await t.post({ type: 'CUSTOMER_RETURN', ref: no, party: d.customerName, reason: v.reason.trim(), date: v.date, moves });
    const all = lines.every((l) => l.returned + l.damaged === l.qty);
    t.update(`dispatches/${no}`, { lines, status: all ? 'returned' : 'partially_delivered', remarks: `Return: ${v.reason.trim()}` });
    t.update(`orders/${d.orderId}`, { lines: orderLines, returnsValue: Math.round(o.returnsValue + credit), cogs: r2(o.cogs - cogs) });
    return { action: 'return', entity: 'dispatch', ref: no, summary: `Return from ${d.customerName}, credit ${ugx(credit)}. ${v.reason.trim()}` };
  });
}

/** Goods sold and handed over on the spot: sale, payment and stock in one step. */
export async function quickSale(ctx: Ctx, v: { customerId: string; date: string; lines: { p: string; qty: number; price: number }[]; paid: number; method: string; ref: string; soldBy: string; notes: string }) {
  need(ctx, 'sales.quick', 'record quick sales');
  if (!v.customerId) fail('Choose the customer. Use a "Walk-in customers" contact for people you do not register.');
  if (v.date > today()) fail('The date is in the future.');
  const wanted = v.lines.filter((l) => l.p);
  if (!wanted.length) fail('Add at least one product.');
  if (wanted.some((l) => !(l.qty > 0) || !Number.isInteger(l.qty) || l.price < 0)) fail('Every line needs a whole number and a price.');
  if (new Set(wanted.map((l) => l.p)).size !== wanted.length) fail('The same product is listed twice. Combine the lines.');
  return act(ctx, async (t) => {
    const c = await t.must<Partner>(`customers/${v.customerId}`, 'Customer');
    const moves: Move[] = [], lines: OrderLine[] = [], sent: DispatchLine[] = [];
    let cogs = 0;
    for (const w of wanted) {
      const p = await t.must<Product>(`products/${w.p}`, 'Product');
      if (w.price < p.price && !can(ctx.user, 'orders.discount')) fail(`${p.name} sells at ${ugx(p.price)}. Your account cannot give discounts.`);
      if (w.qty > available(p)) fail(`${p.name}: only ${num(available(p))} free to sell. The rest is reserved or not in stock.`);
      const pick = pickLots(p.lots, w.qty);
      if (pick.short) fail(`${p.name}: only ${num(w.qty - pick.short)} in date and in stock.`);
      moves.push(...pick.picked.map((y) => ({ k: 'p' as const, id: w.p, lotId: y.id, d: y.d })));
      cogs += pick.picked.reduce((a, y) => a + y.qty * y.cost, 0);
      lines.push({ p: w.p, name: p.name, qty: w.qty, list: p.price, price: w.price, reserved: 0, preparing: 0, dispatched: w.qty, returned: 0 });
      sent.push({ p: w.p, name: p.name, qty: w.qty, price: w.price, lots: pick.picked.map(({ d: _d, ...y }) => y), delivered: w.qty, returned: 0, damaged: 0 });
    }
    const total = Math.round(lines.reduce((a, l) => a + l.qty * l.price, 0));
    if (v.paid < 0 || v.paid > total || !Number.isInteger(v.paid)) fail(`The amount paid must be between 0 and ${ugx(total)}.`);
    const no = await t.next('SO'), dn = await t.next('DN'), rct = v.paid ? await t.next('RCT') : null;
    await t.post({ type: 'SALE', ref: no, party: c.name, reason: `Sold to ${c.name}`, date: v.date, moves });
    await t.create(`orders/${no}`, { customerId: v.customerId, customerName: c.name, date: v.date, due: v.date, destination: c.address || null, lines, subtotal: total, discount: 0, total, paid: v.paid, returnsValue: 0, cogs: r2(cogs), status: 'completed', counter: true, notes: v.notes || null, cancelReason: null, _p: rct, _j: t.journalId });
    await t.create(`dispatches/${dn}`, {
      orderId: no, customerId: v.customerId, customerName: c.name, date: v.date, lines: sent, status: 'delivered', destination: c.address || 'Handed over', method: 'By hand', vehicle: null, driver: null, phone: c.phone || null,
      parcelRef: null, authorizedBy: null, recipient: c.name, deliveredOn: v.date, remarks: null, photos: [], transportCost: 0, counter: true, legacy: false, signedBy: v.soldBy || ctx.user.name, _j: t.journalId,
    });
    if (rct) await t.create(`payments/${rct}`, { orderId: no, customerId: v.customerId, customerName: c.name, date: v.date, amount: v.paid, method: v.method, ref: v.ref || null, reversalOf: null, reason: null });
    return { action: 'sell', entity: 'order', ref: no, summary: `Quick sale to ${c.name}, ${ugx(total)}, paid ${ugx(v.paid)}: ${lines.map((l) => `${num(l.qty)} ${l.name}`).join(', ')}`, result: { no, total } };
  });
}

/** Copies an entry from the paper dispatch book. The goods already left, so stock is untouched. */
export async function recordPastDispatch(ctx: Ctx, v: {
  date: string; customerId: string; destination: string; method: string; signedBy: string; remarks: string; lines: { p: string; qty: number }[];
}) {
  need(ctx, 'dispatch.edit', 'record dispatches');
  if (!v.customerId) fail('Choose the customer or outlet.');
  if (v.date > today()) fail('The date is in the future.');
  const wanted = v.lines.filter((l) => l.p && l.qty > 0);
  if (!wanted.length) fail('Add at least one product with a quantity.');
  return act(ctx, async (t) => {
    const c = await t.must<Partner>(`customers/${v.customerId}`, 'Customer');
    const lines: DispatchLine[] = [];
    for (const w of wanted) {
      const p = await t.must<Product>(`products/${w.p}`, 'Product');
      lines.push({ p: w.p, name: p.name, qty: w.qty, price: 0, lots: [], delivered: 0, returned: 0, damaged: 0 });
    }
    const no = await t.next('DN');
    await t.create(`dispatches/${no}`, {
      orderId: '', customerId: v.customerId, customerName: c.name, date: v.date, lines, status: 'dispatched', destination: v.destination || c.address || '',
      method: v.method, vehicle: null, driver: null, phone: c.phone || null, parcelRef: null, authorizedBy: null, recipient: null, deliveredOn: null,
      remarks: v.remarks || null, photos: [], transportCost: 0, counter: false, legacy: true, signedBy: v.signedBy || null,
    });
    return { action: 'create', entity: 'dispatch', ref: no, summary: `Copied from dispatch book: ${v.date}, ${c.name}`, result: no };
  });
}
