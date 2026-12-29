import { act, can, fail, need, type Ctx, type Move } from '../engine';
import type { AdjustmentLine, AdjustType, Adjustment, Material, Product } from '../types';
import { JOURNAL_LABEL, num, today } from '../format';
import { r6 } from '../units';

const code = (s: string) => {
  const c = s.trim().toUpperCase().replace(/\s+/g, '-');
  if (!/^[A-Z0-9][A-Z0-9.-]{0,29}$/.test(c)) fail('Codes use letters, numbers and dashes, up to 30 characters.');
  return c;
};
const required = (v: string | undefined, label: string) => (v?.trim() ? v.trim() : fail(`${label} is required.`));

export type MaterialInput = Pick<Material, 'name' | 'kind' | 'category' | 'unit' | 'min' | 'price' | 'supplierId' | 'location' | 'notes' | 'active'>;
export async function saveMaterial(ctx: Ctx, id: string, isNew: boolean, v: MaterialInput) {
  need(ctx, 'materials.edit', 'edit materials');
  const c = code(id);
  const data = {
    name: required(v.name, 'Name'), kind: v.kind, category: v.category || 'General', min: v.min || 0,
    supplierId: v.supplierId || null, location: v.location || null, notes: v.notes || null, active: v.active,
  };
  return act(ctx, async (t) => {
    if (isNew) await t.create(`materials/${c}`, { ...data, unit: v.unit, price: v.price || 0, qty: 0, value: 0, lots: {}, _j: null }, 'material');
    else {
      const old = await t.must<Material>(`materials/${c}`, 'Material');
      if (old.unit !== v.unit) fail('The stock unit cannot change once a material exists. Add a new material instead.');
      t.update(`materials/${c}`, data);
    }
    return { action: isNew ? 'create' : 'update', entity: 'material', ref: c, summary: `${isNew ? 'Added' : 'Edited'} material ${data.name}`, result: c };
  });
}

export type ProductInput = Pick<Product, 'name' | 'category' | 'size' | 'price' | 'min' | 'shelfMonths' | 'batchCode' | 'notes' | 'active'>;
export async function saveProduct(ctx: Ctx, id: string, isNew: boolean, v: ProductInput) {
  need(ctx, 'products.edit', 'edit products');
  const c = code(id);
  const data = {
    name: required(v.name, 'Name'), category: v.category || 'General', size: v.size || '', min: v.min || 0,
    shelfMonths: v.shelfMonths || 0, batchCode: (v.batchCode || c.replace(/[^A-Z]/g, '').slice(0, 4)).toUpperCase().replace(/[^A-Z0-9]/g, ''), notes: v.notes || null, active: v.active,
  };
  return act(ctx, async (t) => {
    let note = '';
    if (isNew) {
      if (v.price) need(ctx, 'products.price', 'set selling prices');
      await t.create(`products/${c}`, { ...data, price: v.price || 0, qty: 0, reserved: 0, value: 0, lots: {}, produced: 0, dispatched: 0, damaged: 0, _j: null }, 'product');
    } else {
      const old = await t.must<Product>(`products/${c}`, 'Product');
      const patch: any = { ...data };
      if (old.price !== v.price) {
        need(ctx, 'products.price', 'change selling prices');
        patch.price = v.price;
        note = `, price ${num(old.price)} to ${num(v.price)}`;
      }
      t.update(`products/${c}`, patch);
    }
    return { action: isNew ? 'create' : 'update', entity: 'product', ref: c, summary: `${isNew ? 'Added' : 'Edited'} product ${data.name}${note}`, result: c };
  });
}

const MAX_PHOTOS = 6;
/** The full picture is its own record. The product keeps the list, and a small copy of the first one.
 *  With `instead`, the new picture takes the place of an old one, which stays on record but is no longer shown. */
export async function addProductPhoto(ctx: Ctx, id: string, v: { label: string; data: string; thumb: string; instead?: string }) {
  need(ctx, 'products.edit', 'add product photos');
  if (!v.data.startsWith('data:image/')) fail('Choose a picture file.');
  if (v.data.length > 900_000 || v.thumb.length > 29_000) fail('The photo is too large. Take it again at a lower resolution.');
  return act(ctx, async (t) => {
    const p = await t.must<Product>(`products/${id}`, 'Product');
    const photos = p.photos ?? [];
    const at = v.instead ? photos.findIndex((x) => x.id === v.instead) : -1;
    if (v.instead && at < 0) fail('That photo is no longer on this product.');
    if (at < 0 && photos.length >= MAX_PHOTOS) fail(`A product can hold up to ${MAX_PHOTOS} photos. Take one off first.`);
    const img = await t.next('IMG'), label = v.label.trim() || 'Product';
    await t.create(`attachments/${img}`, { ref: id, of: 'product', kind: label, data: v.data });
    t.update(`products/${id}`, { photos: at < 0 ? [...photos, { id: img, label }] : photos.map((x, i) => (i === at ? { id: img, label } : x)), ...(!photos.length || at === 0 ? { thumb: v.thumb } : {}) });
    return { action: 'attach', entity: 'product', ref: id, summary: `${at < 0 ? 'Added' : 'Replaced'} a photo of ${`${p.name} ${p.size}`.trim()}: ${label}`, result: img };
  });
}
/** Makes a photo the main one, renames it, or takes it off the product. The picture itself is never deleted. */
export async function changeProductPhoto(ctx: Ctx, id: string, photo: string, v: { main?: boolean; off?: boolean; label?: string; thumb: string | null }) {
  need(ctx, 'products.edit', 'change product photos');
  return act(ctx, async (t) => {
    const p = await t.must<Product>(`products/${id}`, 'Product');
    const old = p.photos ?? [], it = old.find((x) => x.id === photo) ?? fail('That photo is no longer on this product.');
    const rest = old.filter((x) => x.id !== photo), next = { id: it.id, label: v.label?.trim() || it.label };
    const photos = v.off ? rest : v.main ? [next, ...rest] : old.map((x) => (x.id === photo ? next : x));
    t.update(`products/${id}`, { photos, thumb: photos.length ? (photos[0].id === old[0].id ? p.thumb ?? null : v.thumb) : null });
    return { action: 'update', entity: 'product', ref: id, summary: `${v.off ? 'Took a photo off' : v.main ? 'Changed the main photo of' : 'Renamed a photo of'} ${`${p.name} ${p.size}`.trim()}` };
  });
}

/** Prices and minimums for several products in one step. */
export async function setPrices(ctx: Ctx, rows: { id: string; price: number; min: number }[]) {
  need(ctx, 'products.edit', 'edit products');
  need(ctx, 'products.price', 'change selling prices');
  if (rows.some((r) => !(r.price >= 0) || !(r.min >= 0) || !Number.isInteger(r.price))) fail('Prices must be whole shillings, and nothing can be below zero.');
  return act(ctx, async (t) => {
    const what: string[] = [];
    for (const r of rows) {
      const p = await t.must<Product>(`products/${r.id}`, 'Product');
      if (p.price !== r.price) what.push(`${p.name} ${p.size} ${num(p.price)} to ${num(r.price)}`);
      t.update(`products/${r.id}`, { price: r.price, min: r.min });
    }
    return { action: 'update', entity: 'product', ref: rows.length === 1 ? rows[0].id : `${rows.length} products`, summary: what.length ? `Prices: ${what.join(', ')}` : 'Updated minimum stock' };
  });
}

/**
 * Counts, damages, expiries, corrections and opening stock.
 * People with approval rights post at once. Everyone else sends a request that moves nothing until approved.
 */
export async function submitAdjustment(ctx: Ctx, v: { type: AdjustType; date?: string; reason: string; lines: AdjustmentLine[] }) {
  need(ctx, 'stock.adjust', 'adjust stock');
  const reason = required(v.reason, 'A reason');
  const lines = v.lines.filter((l) => l.d !== 0);
  if (!lines.length) fail('Nothing changes: the quantities match what the system already shows.');
  for (const l of lines) {
    if (['DAMAGE', 'EXPIRED', 'WASTAGE'].includes(v.type) && l.d > 0) fail('Damage, expiry and wastage can only reduce stock.');
    if (v.type === 'OPENING' && l.d < 0) fail('Opening stock must be more than zero.');
    if (!l.lotId && (l.cost === undefined || l.cost < 0)) fail(`Enter the unit cost for ${l.name}.`);
  }
  const post = can(ctx.user, 'stock.approve');
  return act(ctx, async (t) => {
    const no = await t.next('ADJ');
    await t.create(`adjustments/${no}`, {
      type: v.type, date: v.date ?? today(), reason, lines, status: post ? 'approved' : 'pending',
      decidedBy: post ? ctx.user.name : null, decisionNote: null,
    });
    if (post) await t.post({ type: v.type, ref: no, reason, date: v.date, moves: toMoves(no, lines, v.date ?? today()) });
    return { action: post ? 'post' : 'request', entity: 'adjustment', ref: no, summary: `${JOURNAL_LABEL[v.type]}: ${describe(lines)}. ${reason}`, result: { no, posted: post } };
  });
}
export async function decideAdjustment(ctx: Ctx, no: string, approve: boolean, note: string) {
  need(ctx, 'stock.approve', 'approve stock adjustments');
  if (!approve) required(note, 'A reason for rejecting');
  return act(ctx, async (t) => {
    const a = await t.must<Adjustment>(`adjustments/${no}`, 'Adjustment');
    if (a.status !== 'pending') fail(`This request was already ${a.status}.`);
    t.update(`adjustments/${no}`, { status: approve ? 'approved' : 'rejected', decidedBy: ctx.user.name, decisionNote: note || null });
    if (approve) await t.post({ type: a.type, ref: no, reason: a.reason, date: a.date, moves: toMoves(no, a.lines, a.date) });
    return { action: approve ? 'approve' : 'reject', entity: 'adjustment', ref: no, summary: `${approve ? 'Approved' : 'Rejected'} ${JOURNAL_LABEL[a.type].toLowerCase()} by ${a.createdByName}: ${describe(a.lines)}` };
  });
}
const describe = (lines: AdjustmentLine[]) =>
  lines.map((l) => `${l.name} ${l.d > 0 ? '+' : ''}${num(l.d)} ${l.unit}`).slice(0, 4).join(', ') + (lines.length > 4 ? ` and ${lines.length - 4} more` : '');
const toMoves = (no: string, lines: AdjustmentLine[], on: string): Move[] =>
  lines.map((l, i) => ({
    k: l.k, id: l.id, lotId: l.lotId ?? `${no}-${i + 1}`, d: r6(l.d),
    lot: l.lotId ? undefined : { no: l.lotNo || no, cost: l.cost ?? 0, exp: l.exp ?? null, in: on, src: no, loc: l.loc ?? null },
  }));
