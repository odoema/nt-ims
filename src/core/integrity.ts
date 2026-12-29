import type { Journal, Material, Order, Product } from './types';
import { num } from './format';
import { r6 } from './units';

/** Adds up the whole ledger and compares it with every balance on the shelf. An empty result means the books agree. */
export function integrityCheck(materials: Material[], products: Product[], journals: Journal[], orders: Order[]): string[] {
  const issues: string[] = [];
  const sums = new Map<string, number>();
  for (const j of journals) for (const [k, l] of Object.entries(j.lines)) {
    sums.set(k, r6((sums.get(k) ?? 0) + l.d));
    if (r6(l.bal - l.prev) !== l.d) issues.push(`${j.id}: ${l.name} moved ${num(l.d)} but the balance changed by ${num(l.bal - l.prev)}`);
  }
  const check = (k: string, item: Material | Product) => {
    const ledger = sums.get(`${k}:${item.id}`) ?? 0;
    const lots = r6(Object.values(item.lots).reduce((s, l) => s + l.qty, 0));
    if (ledger !== item.qty) issues.push(`${item.name} (${item.id}): shows ${num(item.qty)}, ledger adds up to ${num(ledger)}`);
    if (lots !== item.qty) issues.push(`${item.name} (${item.id}): shows ${num(item.qty)}, lots add up to ${num(lots)}`);
  };
  for (const m of materials) check('m', m);
  for (const p of products) {
    check('p', p);
    const held = orders.filter((o) => o.status !== 'cancelled').flatMap((o) => o.lines).filter((l) => l.p === p.id).reduce((s, l) => s + l.reserved, 0);
    if (held !== p.reserved) issues.push(`${p.name} (${p.id}): ${num(p.reserved)} reserved, but open orders hold ${num(held)}`);
  }
  return issues;
}
