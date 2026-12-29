import type { Outlet, OutletEvent, AuditEntry, Dispatch, Formula, Intake, Journal, Material, Order, Partner, Payment, Product, Production, Purchase } from './types';
import { OUTLET_LABEL, JOURNAL_LABEL, STATUS_LABEL, today } from './format';
import { balance } from './flows/sales';
import { r2, r6 } from './units';

export interface ReportData {
  materials: Material[]; products: Product[]; journals: Journal[]; production: Production[]; formulas: Formula[]; orders: Order[];
  payments: Payment[]; dispatches: Dispatch[]; purchases: Purchase[]; intakes: Intake[]; customers: Partner[]; suppliers: Partner[]; audit: AuditEntry[]; outlets: Outlet[]; outletEvents: OutletEvent[];
}
export interface Filters { from: string; to: string; product: string; batch: string; customer: string; supplier: string; search: string; group: 'day' | 'week' | 'month' | 'year' }
export type Cell = string | number;
export interface Column { h: string; t?: 'n' | 'ugx' | 'date' | 'pct'; w?: number; total?: boolean }
export interface Report {
  id: string; title: string; about: string; needs: (keyof ReportData)[]; perm?: string; dated: boolean; filters: (keyof Filters)[];
  columns: Column[]; rows: (d: ReportData, f: Filters) => Cell[][];
}

const n = (h: string, total = true): Column => ({ h, t: 'n', total });
const u = (h: string, total = true): Column => ({ h, t: 'ugx', total });
const day = (h: string): Column => ({ h, t: 'date', w: 12 });
const s = (h: string, w = 18): Column => ({ h, w });
const within = (d: string | null | undefined, f: Filters) => !!d && d >= f.from && d <= f.to;
/** Reported by an outlet and not undone. */
const outletSale = (o: Order) => !!o.outlet && !o.returnsValue;
const supplierName = (d: ReportData, id?: string | null) => d.suppliers.find((x) => x.id === id)?.name ?? '';
const nextExp = (lots: Material['lots']) => Object.values(lots).filter((l) => l.qty > 0 && l.exp).map((l) => l.exp!).sort()[0] ?? '';

const materialRows = (kind: 'raw' | 'pack') => (d: ReportData, f: Filters) =>
  d.materials.filter((m) => m.kind === kind && (!f.supplier || m.supplierId === f.supplier))
    .map((m) => [m.id, m.name, m.category, m.unit, m.qty, m.min, m.qty <= 0 ? 'Out' : m.min && m.qty <= m.min ? 'Low' : 'OK', m.price, m.value, supplierName(d, m.supplierId), nextExp(m.lots)]);
const materialCols = [s('Code', 12), s('Material', 26), s('Category'), s('Unit', 8), n('In stock', false), n('Minimum', false), s('Level', 8), u('Latest price', false), u('Stock value'), s('Supplier', 22), day('Next expiry')];

export function periodKey(d: string, g: Filters['group']) {
  if (g === 'day') return d;
  if (g === 'month') return d.slice(0, 7);
  if (g === 'year') return d.slice(0, 4);
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
  return `Week of ${t.toISOString().slice(0, 10)}`;
}

export const REPORTS: Report[] = [
  { id: 'raw', title: 'Raw materials stock', about: 'What is on the shelf now, and what it is worth.', needs: ['materials', 'suppliers'], perm: 'materials.view', dated: false, filters: ['supplier'], columns: materialCols, rows: materialRows('raw') },
  { id: 'pack', title: 'Packaging stock', about: 'Bottles, jars, caps, labels and cartons on hand.', needs: ['materials', 'suppliers'], perm: 'materials.view', dated: false, filters: ['supplier'], columns: materialCols, rows: materialRows('pack') },
  { id: 'finished', title: 'Finished products stock', about: 'Every batch in stock, with expiry and value.', needs: ['products'], perm: 'products.view', dated: false, filters: ['product', 'batch'],
    columns: [s('Code', 12), s('Product', 28), s('Size', 10), s('Batch', 14), day('Made'), day('Expires'), n('In stock'), u('Unit cost', false), u('Value at cost'), u('Selling price', false), u('Value at price')],
    rows: (d, f) => d.products.filter((p) => !f.product || p.id === f.product).flatMap((p) => Object.values(p.lots).filter((l) => l.qty > 0 && (!f.batch || l.no.includes(f.batch))).map((l) => [p.id, p.name, p.size, l.no, l.in, l.exp ?? '', l.qty, l.cost, r2(l.qty * l.cost), p.price, l.qty * p.price])) },
  { id: 'movement', title: 'Stock movements', about: 'Every addition and removal, who did it and why.', needs: ['journals'], dated: true, filters: ['product', 'batch'],
    columns: [day('Date'), s('Entry', 14), s('Movement', 22), s('Code', 12), s('Item', 26), s('Lot or batch', 16), n('Change', false), s('Unit', 8), n('Balance after', false), s('Reference', 14), s('Reason', 34), s('By')],
    rows: (d, f) => d.journals.filter((j) => within(j.date, f)).flatMap((j) => Object.values(j.lines).filter((l) => !f.product || l.id === f.product).flatMap((l) => l.lots.filter((x) => !f.batch || x.no.includes(f.batch)).map((x) => [j.date, j.id, JOURNAL_LABEL[j.type], l.id, l.name, x.no, x.d, l.unit, l.bal, j.ref, j.reason, j.byName]))) },
  { id: 'production', title: 'Production', about: 'Planned against made, for every batch.', needs: ['production'], perm: 'production.view', dated: true, filters: ['product', 'batch'],
    columns: [day('Date'), s('Batch', 14), s('Product', 28), s('Formula', 20), n('Planned'), n('Good'), n('Lost'), { h: 'Yield', t: 'pct' }, s('Status'), s('Responsible'), s('Loss reason', 26)],
    rows: (d, f) => d.production.filter((b) => within(b.finishedOn ?? b.date, f) && (!f.product || b.productId === f.product) && (!f.batch || `${b.id} ${b.batchNo}`.includes(f.batch))).map((b) => [b.finishedOn ?? b.date, b.batchNo ?? b.id, b.productName, `${b.formulaName} v${b.formulaVersion}`, b.qty, b.good, b.lost, b.good + b.lost ? b.good / (b.good + b.lost) : 0, STATUS_LABEL[b.status], b.responsible, b.lossReason ?? '']) },
  { id: 'costing', title: 'Production costing', about: 'What each batch and each piece really cost.', needs: ['production'], perm: 'costs.view', dated: true, filters: ['product', 'batch'],
    columns: [day('Date'), s('Batch', 14), s('Product', 28), n('Good'), u('Ingredients'), u('Packaging'), u('Labour and other'), u('Total cost'), u('Cost per piece', false), u('Packaging per piece', false)],
    rows: (d, f) => d.production.filter((b) => ['qc', 'completed', 'rejected'].includes(b.status) && within(b.finishedOn, f) && (!f.product || b.productId === f.product) && (!f.batch || `${b.id} ${b.batchNo}`.includes(f.batch))).map((b) => [b.finishedOn!, b.batchNo ?? b.id, b.productName, b.good, b.costRaw, b.costPack, b.overhead, b.costTotal, b.unitCost, b.good ? r2(b.costPack / b.good) : 0]) },
  { id: 'usage', title: 'Expected and actual usage', about: 'Where production used more or less than the formula.', needs: ['production'], perm: 'production.view', dated: true, filters: ['product', 'batch'],
    columns: [day('Date'), s('Batch', 14), s('Product', 26), s('Material', 24), n('Expected', false), n('Used', false), n('Difference', false), s('Unit', 8), { h: 'Difference %', t: 'pct' }, n('Wasted', false)],
    rows: (d, f) => d.production.filter((b) => ['qc', 'completed', 'rejected'].includes(b.status) && within(b.finishedOn, f) && (!f.product || b.productId === f.product) && (!f.batch || `${b.id} ${b.batchNo}`.includes(f.batch))).flatMap((b) => b.lines.map((l) => [b.finishedOn!, b.batchNo ?? b.id, b.productName, l.name, l.need, l.used, r6(l.used - l.need), l.unit, l.need ? (l.used - l.need) / l.need : 0, l.wasted])) },
  { id: 'formulas', title: 'Product formulas', about: 'Current formula for every product, at today\u2019s prices.', needs: ['formulas', 'materials'], perm: 'formulas.view', dated: false, filters: ['product'],
    columns: [s('Formula', 14), s('Product', 26), s('Name', 18), n('Version', false), n('Makes', false), s('Material', 26), n('Quantity', false), s('Unit', 8)],
    rows: (d, f) => d.formulas.filter((x) => x.active && (!f.product || x.productId === f.product)).flatMap((x) => x.lines.map((l) => [x.id, x.productName, x.name, x.version, x.batchQty, l.name, l.qty, l.unit])) },
  { id: 'quality', title: 'Batch quality checks', about: 'Inspection results for finished batches.', needs: ['production'], perm: 'production.view', dated: true, filters: ['product', 'batch'],
    columns: [day('Date'), s('Batch', 14), s('Product', 26), s('Result', 11), n('Checked'), n('Accepted'), n('Samples kept'), s('Colour'), s('Aroma'), s('Texture'), s('pH', 7), s('Brix', 7), s('Remarks', 28), s('Inspector')],
    rows: (d, f) => d.production.filter((b) => b.qc && within(b.qc.date, f) && (!f.product || b.productId === f.product) && (!f.batch || `${b.id} ${b.batchNo}`.includes(f.batch))).map((b) => [b.qc!.date, b.batchNo ?? b.id, b.productName, b.qc!.approved ? 'Approved' : 'Rejected', b.good, b.qc!.accepted, b.qc!.sampleQty, b.qc!.colour, b.qc!.aroma, b.qc!.texture, b.qc!.ph, b.qc!.brix, b.qc!.remarks, b.qc!.inspector]) },
  { id: 'intake', title: 'Incoming material tests', about: 'What arrived, what passed, what was turned away, and the sample kept.', needs: ['intakes'], perm: 'purchases.view', dated: true, filters: ['supplier'],
    columns: [day('Arrived'), s('Delivery', 14), s('Supplier', 22), s('Material', 24), n('Arrived', false), n('Accepted', false), n('Rejected', false), s('Unit', 8), n('Sample', false), s('Sample kept at'), s('Colour'), s('Smell'), s('Purity'), s('Remarks', 28), s('Tested by')],
    rows: (d, f) => d.intakes.filter((g) => within(g.date, f) && (!f.supplier || g.supplierId === f.supplier)).flatMap((g) => g.lines.map((l) => [g.date, g.id, g.supplierName, l.name, l.arrived, l.accepted, l.rejected, l.unit, l.sample, l.sampleAt, l.tests.colour, l.tests.smell, l.tests.purity, l.remarks, g.testedBy ?? 'Waiting'])) },
  { id: 'sales', title: 'Sales', about: 'Orders, payments and what is still owed.', needs: ['orders'], perm: 'orders.view', dated: true, filters: ['customer', 'product'],
    columns: [day('Date'), s('Order', 14), s('Customer', 24), s('Products', 40), u('Subtotal'), u('Discount'), u('Total'), u('Returns'), u('Paid'), u('Balance'), s('Status')],
    rows: (d, f) => d.orders.filter((o) => o.status !== 'cancelled' && within(o.date, f) && (!f.customer || o.customerId === f.customer) && (!f.product || o.lines.some((l) => l.p === f.product))).map((o) => [o.date, o.id, o.customerName, o.lines.map((l) => `${l.qty} × ${l.name}`).join(', '), o.subtotal, o.discount, o.total, o.returnsValue, o.paid, balance(o), STATUS_LABEL[o.status]]) },
  { id: 'dispatch', title: 'Dispatch book', about: 'The same columns as the paper book, with batches and delivery.', needs: ['dispatches'], perm: 'dispatch.view', dated: true, filters: ['customer', 'product', 'batch'],
    columns: [day('Date'), s('Product', 30), n('No'), s('Destination', 18), s('Sent to', 24), s('Signed by'), s('Dispatch', 14), s('Batch', 20), s('Status'), s('Received by')],
    rows: (d, f) => d.dispatches.filter((x) => !['cancelled', 'pending'].includes(x.status) && within(x.date, f) && (!f.customer || x.customerId === f.customer)).flatMap((x) => x.lines.filter((l) => (!f.product || l.p === f.product) && (!f.batch || l.lots.some((b) => b.no.includes(f.batch)))).map((l) => [x.date, l.name, l.qty, x.destination, x.customerName, x.signedBy || x.authorizedBy || '', x.id, l.lots.map((b) => b.no).join(', ') || 'From paper book', STATUS_LABEL[x.status], x.recipient ?? ''])) },
  { id: 'outlets', title: 'Stock held by outlets', about: 'Our goods on other people\u2019s shelves. Not yet sold.', needs: ['outlets', 'products'], perm: 'dispatch.view', dated: false, filters: ['customer', 'product'],
    columns: [s('Outlet', 24), s('Code', 14), s('Product', 32), n('Pieces held'), u('Selling price', false), u('Value at price')],
    rows: (d, f) => d.outlets.filter((o) => !f.customer || o.id === f.customer).flatMap((o) => Object.entries(o.stock).filter(([p]) => !f.product || p === f.product).map(([p, x]) => { const price = d.products.find((y) => y.id === p)?.price ?? 0; return [o.name, p, x.name, x.qty, price, x.qty * price]; })) },
  { id: 'outletmoves', title: 'Outlet history', about: 'What each outlet was sent, sold, returned and was counted holding.', needs: ['outletEvents'], perm: 'dispatch.view', dated: true, filters: ['customer', 'product'],
    columns: [day('Date'), s('Outlet', 24), s('What happened'), s('Product', 30), n('Change', false), n('Held after', false), u('Sales'), s('Reference', 14), s('Note', 30), s('By')],
    rows: (d, f) => d.outletEvents.filter((e) => within(e.date, f) && (!f.customer || e.outletId === f.customer)).flatMap((e) => e.lines.filter((l) => !f.product || l.p === f.product).map((l) => [e.date, e.outletName, OUTLET_LABEL[e.type], l.name, l.d, l.bal, e.type === 'SOLD' ? l.value : e.type === 'UNDONE' ? -l.value : 0, e.ref, e.note, e.createdByName ?? ''])) },
  { id: 'balances', title: 'Customer balances', about: 'Who owes what, across all orders.', needs: ['orders', 'customers'], perm: 'orders.view', dated: false, filters: ['customer'],
    columns: [s('Customer', 28), s('Phone', 16), n('Orders'), u('Ordered'), u('Returns'), u('Paid'), u('Balance')],
    rows: (d, f) => d.customers.filter((c) => !f.customer || c.id === f.customer).map((c) => { const o = d.orders.filter((x) => x.customerId === c.id && x.status !== 'cancelled'); return [c.name, c.phone ?? '', o.length, o.reduce((a, x) => a + x.total, 0), o.reduce((a, x) => a + x.returnsValue, 0), o.reduce((a, x) => a + x.paid, 0), o.reduce((a, x) => a + balance(x), 0)]; }).filter((r) => r[2]).sort((a, b) => (b[6] as number) - (a[6] as number)) },
  { id: 'payments', title: 'Payments received', about: 'Every receipt and reversal.', needs: ['payments'], perm: 'orders.view', dated: true, filters: ['customer'],
    columns: [day('Date'), s('Receipt', 16), s('Customer', 24), s('Order', 14), s('Method', 20), s('Reference', 20), u('Amount'), s('Recorded by'), s('Note', 24)],
    rows: (d, f) => d.payments.filter((p) => within(p.date, f) && (!f.customer || p.customerId === f.customer)).map((p) => [p.date, p.id, p.customerName, p.orderId, p.method, p.ref ?? '', p.amount, p.createdByName ?? '', p.reason ?? '']) },
  { id: 'purchases', title: 'Supplier purchases', about: 'What was ordered, received and paid.', needs: ['purchases'], perm: 'purchases.view', dated: true, filters: ['supplier'],
    columns: [day('Date'), s('Order', 14), s('Supplier', 24), s('Materials', 40), s('Invoice', 14), u('Ordered'), u('Received'), u('Paid'), u('Owed for goods received'), s('Status')],
    rows: (d, f) => d.purchases.filter((p) => p.status !== 'cancelled' && within(p.date, f) && (!f.supplier || p.supplierId === f.supplier)).map((p) => [p.date, p.id, p.supplierName, p.lines.map((l) => `${l.qty} ${l.unit} ${l.name}`).join(', '), p.invoiceNo ?? '', p.total, p.receivedValue, p.paid, Math.max(0, p.receivedValue - p.paid), STATUS_LABEL[p.status]]) },
  { id: 'losses', title: 'Wastage and losses', about: 'Damage, expiry, wastage in production and rejected goods.', needs: ['journals', 'production', 'intakes'], perm: 'reports.view', dated: true, filters: ['product', 'batch'],
    columns: [day('Date'), s('Kind', 24), s('Item', 28), s('Lot or batch', 16), n('Quantity', false), s('Unit', 8), u('Cost lost'), s('Reason', 34), s('Reference', 14)],
    rows: (d, f) => {
      const rows: Cell[][] = [];
      for (const j of d.journals) if (within(j.date, f)) for (const l of Object.values(j.lines)) {
        if (f.product && l.id !== f.product) continue;
        if (['DAMAGE', 'EXPIRED', 'WASTAGE'].includes(j.type)) for (const x of l.lots) rows.push([j.date, JOURNAL_LABEL[j.type], l.name, x.no, -x.d, l.unit, r2(-x.d * x.cost), j.reason, j.ref]);
        if (j.type === 'CUSTOMER_RETURN' && l.damaged) rows.push([j.date, 'Returned damaged', l.name, l.lots.map((x) => x.no).join(', '), l.damaged, l.unit, r2(l.damaged * (l.lots[0]?.cost ?? 0)), j.reason, j.ref]);
      }
      for (const b of d.production) if (within(b.finishedOn, f) && (!f.product || b.productId === f.product)) {
        for (const l of b.lines) if (l.wasted) { const avg = l.lots.reduce((a, x) => a + x.qty * x.cost, 0) / (l.used || 1); rows.push([b.finishedOn!, 'Wasted in production', l.name, b.id, l.wasted, l.unit, r2(l.wasted * avg), b.lossReason ?? '', b.id]); }
        if (b.lost) rows.push([b.finishedOn!, 'Pieces lost in production', b.productName, b.id, b.lost, 'pcs', 0, b.lossReason ?? '', b.id]);
        if (b.status === 'rejected') rows.push([b.qc?.date ?? b.finishedOn!, 'Batch rejected', b.productName, b.id, b.good, 'pcs', b.costTotal, b.qc?.remarks ?? '', b.id]);
      }
      if (!f.product) for (const g of d.intakes) if (within(g.date, f)) for (const l of g.lines) if (l.rejected) rows.push([g.date, 'Rejected from supplier', l.name, l.lotNo, l.rejected, l.unit, 0, l.remarks, g.id]);
      return rows.filter((r) => !f.batch || String(r[3]).includes(f.batch)).sort((a, b) => String(b[0]).localeCompare(String(a[0])));
    } },
  { id: 'expiry', title: 'Expired and expiring', about: 'Materials and products by expiry date, soonest first.', needs: ['materials', 'products'], perm: 'reports.view', dated: false, filters: ['product'],
    columns: [day('Expires'), s('State', 14), s('Type', 18), s('Item', 28), s('Lot or batch', 16), n('Quantity', false), s('Unit', 8), u('Value')],
    rows: (d, f) => [
      ...d.materials.flatMap((m) => Object.values(m.lots).map((l) => ({ l, type: m.kind === 'raw' ? 'Raw material' : 'Packaging', name: m.name, unit: m.unit, id: m.id }))),
      ...d.products.flatMap((p) => Object.values(p.lots).map((l) => ({ l, type: 'Finished product', name: `${p.name} ${p.size}`, unit: 'pcs', id: p.id }))),
    ].filter((x) => x.l.qty > 0 && x.l.exp && (!f.product || x.id === f.product)).map((x) => [x.l.exp!, x.l.exp! < today() ? 'Expired' : 'In date', x.type, x.name, x.l.no, x.l.qty, x.unit, r2(x.l.qty * x.l.cost)]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))) },
  { id: 'profit', title: 'Profitability by product', about: 'Sales of goods sent or sold by outlets, less what they cost to make.', needs: ['dispatches', 'orders'], perm: 'costs.view', dated: true, filters: ['customer', 'product'],
    columns: [s('Code', 12), s('Product', 30), n('Sent, less returns'), u('Sales'), u('Cost'), u('Gross profit'), { h: 'Margin', t: 'pct' }],
    rows: (d, f) => {
      const by = new Map<string, { name: string; q: number; s: number; c: number }>();
      for (const o of d.orders) if (outletSale(o) && within(o.date, f) && (!f.customer || o.customerId === f.customer)) for (const l of o.lines) {
        if (f.product && l.p !== f.product) continue;
        const e = by.get(l.p) ?? { name: l.name, q: 0, s: 0, c: 0 };
        e.q += l.qty; e.s += l.qty * l.price; e.c += (l.lots ?? []).reduce((a, b) => a + b.qty * b.cost, 0); by.set(l.p, e);
      }
      for (const x of d.dispatches) if (!x.legacy && !x.outlet && !['pending', 'cancelled'].includes(x.status) && within(x.date, f) && (!f.customer || x.customerId === f.customer)) for (const l of x.lines) {
        if (f.product && l.p !== f.product) continue;
        const e = by.get(l.p) ?? { name: l.name, q: 0, s: 0, c: 0 };
        const kept = l.qty - l.returned - l.damaged, unit = l.lots.reduce((a, b) => a + b.qty * b.cost, 0) / (l.qty || 1);
        e.q += kept; e.s += kept * l.price; e.c += (l.qty - l.returned) * unit; by.set(l.p, e);
      }
      return [...by].map(([id, e]) => [id, e.name, e.q, Math.round(e.s), Math.round(e.c), Math.round(e.s - e.c), e.s ? (e.s - e.c) / e.s : 0]).sort((a, b) => (b[5] as number) - (a[5] as number));
    } },
  { id: 'orderprofit', title: 'Profit by order', about: 'Goods sent on each order, less their cost.', needs: ['dispatches', 'orders'], perm: 'costs.view', dated: true, filters: ['customer'],
    columns: [day('Sent'), s('Order', 14), s('Customer', 26), u('Sales'), u('Cost'), u('Gross profit'), { h: 'Margin', t: 'pct' }],
    rows: (d, f) => {
      const by = new Map<string, { date: string; c: string; s: number; k: number }>();
      for (const o of d.orders) if (outletSale(o) && within(o.date, f) && (!f.customer || o.customerId === f.customer)) by.set(o.id, { date: o.date, c: o.customerName, s: o.total, k: o.cogs });
      for (const x of d.dispatches) if (!x.legacy && !x.outlet && !['pending', 'cancelled'].includes(x.status) && within(x.date, f) && (!f.customer || x.customerId === f.customer)) {
        const e = by.get(x.orderId) ?? { date: x.date, c: x.customerName, s: 0, k: 0 };
        for (const l of x.lines) { e.s += (l.qty - l.returned - l.damaged) * l.price; e.k += (l.qty - l.returned) * (l.lots.reduce((a, b) => a + b.qty * b.cost, 0) / (l.qty || 1)); }
        by.set(x.orderId, e);
      }
      return [...by].map(([id, e]) => [e.date, id, e.c, Math.round(e.s), Math.round(e.k), Math.round(e.s - e.k), e.s ? (e.s - e.k) / e.s : 0]);
    } },
  { id: 'summary', title: 'Period summary', about: 'Production, sales, money in and purchases by day, week, month or year.', needs: ['production', 'orders', 'payments', 'purchases', 'dispatches'], perm: 'reports.view', dated: true, filters: ['group'],
    columns: [s('Period', 22), n('Batches finished'), n('Pieces made'), n('Orders'), u('Sales ordered'), u('Money received'), n('Pieces sent'), u('Purchases')],
    rows: (d, f) => {
      const by = new Map<string, number[]>();
      const add = (dt: string | null | undefined, i: number, v: number) => { if (!within(dt, f)) return; const k = periodKey(dt!, f.group); const r = by.get(k) ?? Array(7).fill(0); r[i] += v; by.set(k, r); };
      for (const b of d.production) if (['qc', 'completed'].includes(b.status)) { add(b.finishedOn, 0, 1); add(b.finishedOn, 1, b.good); }
      for (const o of d.orders) if (o.status !== 'cancelled' && (!o.outlet || outletSale(o))) { add(o.date, 2, 1); add(o.date, 3, o.total); }
      for (const p of d.payments) add(p.date, 4, p.amount);
      for (const x of d.dispatches) if (!['pending', 'cancelled'].includes(x.status)) add(x.date, 5, x.lines.reduce((a, l) => a + l.qty, 0));
      for (const p of d.purchases) if (!['draft', 'cancelled'].includes(p.status)) add(p.date, 6, p.total);
      return [...by].sort((a, b) => b[0].localeCompare(a[0])).map(([k, r]) => [k, ...r]);
    } },
];

export function runReport(r: Report, d: ReportData, f: Filters): Cell[][] {
  const q = f.search.trim().toLowerCase();
  const rows = r.rows(d, f);
  return q ? rows.filter((x) => x.some((c) => String(c).toLowerCase().includes(q))) : rows;
}
