import type { Db } from './db';
import type { AppUser, Journal, JournalLine, JournalType, Lot, Lots, LotUse, StockKind } from './types';
import { r2, r6 } from './units';
import { num, today } from './format';

export class UserError extends Error {}
export const fail = (msg: string): never => { throw new UserError(msg); };

export interface Ctx { db: Db; user: AppUser }
export const can = (user: AppUser | null | undefined, perm: string) => !!user && user.active && user.perms.includes(perm);
export function need(ctx: Ctx, perm: string, what: string) {
  if (!can(ctx.user, perm)) fail(`Your account is not allowed to ${what}. Ask an administrator.`);
}

export interface Move {
  k: StockKind; id: string; lotId: string; d: number;
  /** Used when the lot is new, or was cleared from the shelf and is coming back. */
  lot?: Omit<Lot, 'qty' | 'got'>;
  damaged?: number;
}

const COL: Record<StockKind, string> = { m: 'materials', p: 'products' };

/**
 * One business action = one atomic transaction = one audit entry.
 * Writes are buffered and flushed together, stamped with who and when. If anything fails, nothing is saved.
 */
export class Act {
  private cache = new Map<string, any | null>();
  private pending = new Map<string, { data: any; create: boolean }>();
  journalId: string | null = null;
  constructor(private ctx: Ctx, private raw: { get(p: string): Promise<any | null> }, private auditId: string) {}

  async get<T = any>(path: string): Promise<T | null> {
    if (!this.cache.has(path)) this.cache.set(path, await this.raw.get(path));
    const base = this.cache.get(path);
    const w = this.pending.get(path);
    return w ? { ...(base ?? {}), ...w.data, id: path.split('/').pop() } : base;
  }
  async must<T = any>(path: string, what: string): Promise<T> {
    return (await this.get<T>(path)) ?? fail(`${what} was not found. It may have been changed on another device.`);
  }
  async create(path: string, data: any, what = 'record') {
    if (await this.get(path)) fail(`The code ${path.split('/').pop()} is already used by another ${what}.`);
    const { user, db } = this.ctx;
    this.pending.set(path, { create: true, data: { ...data, createdAt: db.serverTime(), createdBy: user.uid, createdByName: user.name } });
  }
  update(path: string, patch: any) {
    const w = this.pending.get(path);
    this.pending.set(path, { create: w?.create ?? false, data: { ...(w?.data ?? {}), ...patch } });
  }
  async next(prefix: string): Promise<string> {
    const key = `${prefix}-${today().slice(0, 4)}`;
    const path = `counters/${key}`;
    const n = ((await this.get(path))?.n ?? 0) + 1;
    this.pending.set(path, { create: !this.cache.get(path), data: { n } });
    return `${key}-${String(n).padStart(4, '0')}`;
  }

  /** The only way stock quantities change. Writes the ledger entry and the new balances together. */
  async post(j: { type: JournalType; ref: string; reason: string; party?: string | null; date?: string; moves: Move[] }) {
    if (this.journalId) throw new Error('One stock posting per action');
    const moves = j.moves.filter((m) => m.d !== 0 || m.damaged);
    if (!moves.length) return null;
    const jid = (this.journalId = await this.next('SM'));
    const lines: Record<string, JournalLine> = {};
    const items = new Map<string, any>();

    for (const mv of moves) {
      const key = `${mv.k}:${mv.id}`;
      const item = items.get(key) ?? structuredClone(await this.must(`${COL[mv.k]}/${mv.id}`, `Stock item ${mv.id}`));
      items.set(key, item);
      const line = (lines[key] ??= {
        k: mv.k, id: mv.id, name: item.name, unit: mv.k === 'm' ? item.unit : 'pcs', kind: mv.k === 'm' ? item.kind : 'product',
        prev: item.qty, bal: item.qty, d: 0, value: 0, lots: [],
      });
      const lots: Lots = item.lots;
      const lot = (lots[mv.lotId] ??= mv.lot
        ? { ...mv.lot, qty: 0, got: 0 }
        : fail(`Lot ${mv.lotId} of ${item.name} is no longer in stock.`));
      const after = r6(lot.qty + mv.d);
      if (after < 0) fail(`Only ${num(lot.qty)} ${line.unit} of ${item.name} is left in lot ${lot.no}. You asked for ${num(-mv.d)}.`);
      if (mv.d > 0 && lot.got === 0) lot.got = mv.d;
      lot.qty = after;
      line.lots.push({ id: mv.lotId, no: lot.no, d: mv.d, cost: lot.cost, exp: lot.exp ?? null });
      line.value = r2(line.value + mv.d * lot.cost);
      if (mv.damaged) line.damaged = r6((line.damaged ?? 0) + mv.damaged);
    }

    for (const [key, item] of items) {
      const line = lines[key];
      // Empty lots stay visible for a while, then are cleared from the item. The ledger keeps them forever.
      const empty = Object.entries(item.lots as Lots).filter(([, l]) => l.qty === 0).sort((a, b) => a[1].in.localeCompare(b[1].in));
      for (const [id] of empty.slice(0, Math.max(0, empty.length - 15))) delete item.lots[id];
      const all = Object.values(item.lots as Lots);
      line.bal = r6(all.reduce((s, l) => s + l.qty, 0));
      line.d = r6(line.bal - line.prev);
      const patch: any = { lots: item.lots, qty: line.bal, value: r2(all.reduce((s, l) => s + l.qty * l.cost, 0)), _j: jid };
      if (line.k === 'p') {
        if (j.type === 'PRODUCTION') patch.produced = r6(item.produced + line.d);
        if (j.type === 'DISPATCH' || j.type === 'SALE') patch.dispatched = r6(item.dispatched - line.d);
        if (j.type === 'CUSTOMER_RETURN') {
          patch.dispatched = r6(item.dispatched - line.d - (line.damaged ?? 0));
          patch.damaged = r6(item.damaged + (line.damaged ?? 0));
        }
        if (['DAMAGE', 'EXPIRED', 'WASTAGE'].includes(j.type)) patch.damaged = r6(item.damaged - line.d);
      }
      this.update(`${COL[line.k]}/${line.id}`, patch);
    }
    const { user, db } = this.ctx;
    const entry: Omit<Journal, 'id' | 'createdAt'> & { createdAt: any } = {
      createdAt: db.serverTime(), createdBy: user.uid, createdByName: user.name,
      type: j.type, date: j.date ?? today(), ref: j.ref, reason: j.reason, party: j.party ?? null,
      at: db.serverTime(), by: user.uid, byName: user.name, lines,
    };
    this.pending.set(`journals/${jid}`, { create: true, data: entry });
    return { id: jid, lines };
  }

  writes() { return this.pending; }
  stamp(data: any) {
    const { user, db } = this.ctx;
    return { ...data, updatedAt: db.serverTime(), updatedBy: user.uid, updatedByName: user.name, _a: this.auditId };
  }
}

export interface Done<T> { action: string; entity: string; ref: string; summary: string; result?: T }

export async function act<T = void>(ctx: Ctx, fn: (t: Act) => Promise<Done<T>>): Promise<T> {
  const auditId = ctx.db.newId();
  return ctx.db.run(async (raw) => {
    const t = new Act(ctx, raw, auditId);
    const done = await fn(t);
    for (const [path, w] of t.writes()) {
      const data = t.stamp(w.data);
      if (w.create) raw.set(path, data); else raw.update(path, data);
    }
    raw.set(`audit/${auditId}`, {
      at: ctx.db.serverTime(), uid: ctx.user.uid, name: ctx.user.name,
      action: done.action, entity: done.entity, ref: done.ref, summary: done.summary,
    });
    return done.result as T;
  });
}

/** First expiry first out. Expired lots are never picked. */
export function pickLots(lots: Lots, qty: number, on = today()): { picked: (LotUse & { d: number })[]; short: number } {
  let left = r6(qty);
  const picked: (LotUse & { d: number })[] = [];
  const usable = Object.entries(lots)
    .filter(([, l]) => l.qty > 0 && !(l.exp && l.exp < on))
    .sort((a, b) => (a[1].exp ?? '9999').localeCompare(b[1].exp ?? '9999') || a[1].in.localeCompare(b[1].in) || a[0].localeCompare(b[0]));
  for (const [id, l] of usable) {
    if (left <= 0) break;
    const take = Math.min(l.qty, left);
    picked.push({ id, no: l.no, qty: take, cost: l.cost, exp: l.exp ?? null, d: -take });
    left = r6(left - take);
  }
  return { picked, short: left };
}
export const usableQty = (lots: Lots, on = today()) =>
  r6(Object.values(lots).reduce((s, l) => s + (l.exp && l.exp < on ? 0 : l.qty), 0));
