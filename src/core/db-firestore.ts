import {
  collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, Timestamp, where,
  type Firestore, type Query as FsQuery,
} from 'firebase/firestore';
import type { Db, Query, RawTx } from './db';
import { UserError } from './engine';

/** Timestamps become plain milliseconds at the edge, so the rest of the app never sees a Firestore type. */
function plain(v: any): any {
  if (v instanceof Timestamp) return v.toMillis();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

export function friendly(e: any): Error {
  if (e instanceof UserError) return e;
  if (e?.code === 'permission-denied') return new UserError('The database refused this. Your account may not have permission, or the record changed on another device. Refresh and try again.', { cause: e });
  if (e?.code === 'unavailable' || e?.code === 'deadline-exceeded') return new UserError('No connection to the database. Nothing was saved. Check your internet and try again.');
  if (e?.code === 'aborted' || e?.code === 'failed-precondition') return new UserError('Someone else changed this record at the same moment. Nothing was saved. Try again.');
  if (e?.code === 'resource-exhausted') return new UserError('The free daily limit of the database has been reached. It resets overnight.');
  return e instanceof Error ? e : new Error(String(e));
}

export class FirestoreDb implements Db {
  mode = 'live' as const;
  constructor(private fs: Firestore) {}
  serverTime() { return serverTimestamp(); }
  newId() { return doc(collection(this.fs, 'audit')).id; }

  async run<T>(fn: (tx: RawTx) => Promise<T>): Promise<T> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      throw new UserError('You are offline. You can look things up, but saving needs a connection so stock stays correct for everyone.');
    }
    try {
      return await runTransaction(this.fs, (tx) => fn({
        get: async (p) => { const s = await tx.get(doc(this.fs, p)); return s.exists() ? { ...plain(s.data()), id: s.id } : null; },
        set: (p, d) => void tx.set(doc(this.fs, p), d),
        update: (p, d) => void tx.update(doc(this.fs, p), d),
      }));
    } catch (e) { throw friendly(e); }
  }
  private build(col: string, q: Query = {}): FsQuery {
    return query(collection(this.fs, col), ...(q.where ?? []).map(([f, op, v]) => where(f, op, v)),
      ...(q.orderBy ? [orderBy(...q.orderBy)] : []), ...(q.limit ? [limit(q.limit)] : []));
  }
  watch(col: string, q: Query, cb: (d: any[]) => void, onError: (e: Error) => void) {
    return onSnapshot(this.build(col, q), (s) => cb(s.docs.map((d) => ({ ...plain(d.data({ serverTimestamps: 'estimate' })), id: d.id }))), (e) => onError(friendly(e)));
  }
  async list(col: string, q: Query = {}) { return (await getDocs(this.build(col, q))).docs.map((d) => ({ ...plain(d.data()), id: d.id })); }
  async get(p: string) { const s = await getDoc(doc(this.fs, p)); return s.exists() ? { ...plain(s.data()), id: s.id } : null; }
}
