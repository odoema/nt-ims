import type { Adjustment, Company, Dispatch, Intake, Material, Order, Product, Production, Purchase } from './types';
import { addDays, date, daysBetween, num, today, ugx } from './format';
import { balance } from './flows/sales';

export interface Alert { level: 'bad' | 'warn' | 'info'; group: string; title: string; detail: string; to: string }
export interface AlertInput {
  materials: Material[]; products: Product[]; production: Production[]; orders: Order[]; dispatches: Dispatch[];
  adjustments: Adjustment[]; intakes: Intake[]; purchases: Purchase[]; company: Company | null;
}

export function buildAlerts(d: AlertInput): Alert[] {
  const out: Alert[] = [];
  const now = today();
  const soon = addDays(now, d.company?.expiryDays || 60);
  for (const m of d.materials.filter((x) => x.active)) {
    const group = m.kind === 'raw' ? 'Raw materials' : 'Packaging';
    if (m.min > 0 && m.qty <= 0) out.push({ level: 'bad', group, title: `${m.name} is out of stock`, detail: `Minimum is ${num(m.min)} ${m.unit}`, to: `materials/${m.id}` });
    else if (m.min > 0 && m.qty <= m.min) out.push({ level: 'warn', group, title: `${m.name} is running low`, detail: `${num(m.qty)} ${m.unit} left, minimum ${num(m.min)}`, to: `materials/${m.id}` });
    for (const l of Object.values(m.lots)) if (l.qty > 0 && l.exp && l.exp <= soon) {
      const gone = l.exp < now;
      out.push({ level: gone ? 'bad' : 'warn', group: 'Expiry', title: gone ? `${m.name} has expired` : `${m.name} expires in ${daysBetween(now, l.exp)} days`, detail: `Lot ${l.no}, ${num(l.qty)} ${m.unit}, ${date(l.exp)}`, to: `materials/${m.id}` });
    }
  }
  for (const p of d.products.filter((x) => x.active)) {
    if (p.min > 0 && p.qty - p.reserved <= p.min) out.push({ level: p.qty - p.reserved <= 0 ? 'bad' : 'warn', group: 'Finished stock', title: p.qty - p.reserved <= 0 ? `No ${p.name} left to sell` : `${p.name} ${p.size} is running low`, detail: `${num(Math.max(0, p.qty - p.reserved))} free to sell, minimum ${num(p.min)}`, to: `products/${p.id}` });
    for (const l of Object.values(p.lots)) if (l.qty > 0 && l.exp && l.exp <= soon) {
      const gone = l.exp < now;
      out.push({ level: gone ? 'bad' : 'warn', group: 'Expiry', title: gone ? `${p.name} has expired` : `${p.name} expires in ${daysBetween(now, l.exp)} days`, detail: `Batch ${l.no}, ${num(l.qty)} pieces, ${date(l.exp)}`, to: `products/${p.id}` });
    }
  }
  for (const g of d.intakes) if (g.status === 'testing') out.push({ level: 'warn', group: 'Quality', title: `Delivery from ${g.supplierName} needs testing`, detail: `${g.id}, arrived ${date(g.date)}`, to: `quality/${g.id}` });
  for (const b of d.production) {
    if (b.status === 'qc') out.push({ level: 'warn', group: 'Quality', title: `${b.productName} batch needs a quality check`, detail: `${b.id}, ${num(b.good)} pieces`, to: `quality/${b.id}` });
    if (b.status === 'planned' && b.date < now) out.push({ level: 'warn', group: 'Production', title: `${b.productName} batch is late`, detail: `${b.id} was planned for ${date(b.date)}`, to: `production/${b.id}` });
    if (b.status === 'planned' && b.date === now) out.push({ level: 'info', group: 'Production', title: `${b.productName} batch is planned today`, detail: `${b.id}, ${num(b.qty)} pieces`, to: `production/${b.id}` });
    if (b.status === 'in_progress' && b.startedOn && daysBetween(b.startedOn, now) > 2) out.push({ level: 'warn', group: 'Production', title: `${b.productName} batch has been open ${daysBetween(b.startedOn, now)} days`, detail: b.id, to: `production/${b.id}` });
  }
  for (const a of d.adjustments) if (a.status === 'pending') out.push({ level: 'warn', group: 'Approvals', title: 'Stock adjustment needs approval', detail: `${a.id} by ${a.createdByName}: ${a.reason}`, to: `ledger/${a.id}` });
  for (const p of d.purchases) {
    if (p.status === 'draft') out.push({ level: 'warn', group: 'Approvals', title: `Purchase from ${p.supplierName} needs approval`, detail: `${p.id}, ${ugx(p.total)}`, to: `purchases/${p.id}` });
    if (['approved', 'part_received'].includes(p.status) && p.expected && p.expected < now && p.lines.some((l) => l.qty - l.received - l.testing - l.rejected > 0)) out.push({ level: 'warn', group: 'Purchases', title: `${p.supplierName} delivery is late`, detail: `${p.id}, expected ${date(p.expected)}`, to: `purchases/${p.id}` });
  }
  for (const o of d.orders) {
    if (['pending', 'part_dispatched'].includes(o.status)) out.push({ level: o.due && o.due < now ? 'warn' : 'info', group: 'Orders', title: `Order for ${o.customerName} is waiting`, detail: `${o.id}${o.due ? `, due ${date(o.due)}` : ''}`, to: `orders/${o.id}` });
    if (o.status !== 'cancelled' && balance(o) > 0 && (o.due ?? addDays(o.date, 14)) < now) out.push({ level: 'warn', group: 'Money', title: `${o.customerName} owes ${ugx(balance(o))}`, detail: `${o.id}, due ${date(o.due ?? addDays(o.date, 14))}`, to: `orders/${o.id}` });
  }
  for (const x of d.dispatches) {
    if (x.status === 'pending') out.push({ level: 'info', group: 'Dispatch', title: `Goods for ${x.customerName} need authorizing`, detail: x.id, to: `dispatch/${x.id}` });
    if (['dispatched', 'in_transit'].includes(x.status)) out.push({ level: daysBetween(x.date, now) > 3 ? 'warn' : 'info', group: 'Dispatch', title: `Confirm delivery to ${x.customerName}`, detail: `${x.id}, sent ${date(x.date)}`, to: `dispatch/${x.id}` });
  }
  const rank = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}
