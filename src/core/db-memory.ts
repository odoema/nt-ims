import type { Db, Query, RawTx } from './db';

const NOW = '__server_time__';
const clone = <T,>(v: T): T => structuredClone(v);

export class MemoryDb implements Db {
  mode = 'demo' as const;
  private docs = new Map<string, any>();
  private watchers = new Set<{ col: string; q: Query; cb: (d: any[]) => void }>();
  private seq = 0;
  private queue: Promise<unknown> = Promise.resolve();
  /** Tests and sample data can move the clock. */
  clock = () => Date.now();

  serverTime() { return NOW; }
  newId() { return `id${(++this.seq).toString().padStart(6, '0')}`; }

  run<T>(fn: (tx: RawTx) => Promise<T>): Promise<T> {
    const job = this.queue.then(async () => {
      const writes: [string, any, boolean][] = [];
      const out = await fn({
        get: async (p) => {
          if (writes.length) throw new Error('A transaction must finish reading before it writes');
          const d = this.docs.get(p);
          return d ? { ...clone(d), id: p.split('/').pop() } : null;
        },
        set: (p, d) => void writes.push([p, clone(d), false]),
        update: (p, d) => void writes.push([p, clone(d), true]),
      });
      const cols = new Set<string>();
      for (const [p, d, patch] of writes) {
        for (const k of Object.keys(d)) {
          if (d[k] === undefined) throw new Error(`Field ${k} on ${p} is undefined`);
          if (d[k] === NOW) d[k] = this.clock();
        }
        if (patch && !this.docs.has(p)) throw new Error(`${p} does not exist`);
        this.docs.set(p, patch ? { ...this.docs.get(p), ...d } : d);
        cols.add(p.slice(0, p.lastIndexOf('/')));
      }
      for (const w of this.watchers) if (cols.has(w.col)) w.cb(this.query(w.col, w.q));
      return out;
    });
    this.queue = job.catch(() => undefined);
    return job;
  }

  private query(col: string, q: Query = {}) {
    let out: any[] = [];
    for (const [p, d] of this.docs) {
      const cut = p.lastIndexOf('/');
      if (p.slice(0, cut) === col) out.push({ ...clone(d), id: p.slice(cut + 1) });
    }
    for (const [f, op, v] of q.where ?? []) {
      out = out.filter((d) =>
        op === '==' ? d[f] === v : op === '>=' ? d[f] >= (v as any) : op === '<=' ? d[f] <= (v as any) : (v as any[]).includes(d[f]));
    }
    if (q.orderBy) {
      const [f, dir] = q.orderBy;
      out.sort((a, b) => (a[f] < b[f] ? -1 : a[f] > b[f] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
    }
    return q.limit ? out.slice(0, q.limit) : out;
  }
  watch(col: string, q: Query, cb: (d: any[]) => void) {
    const w = { col, q, cb };
    this.watchers.add(w);
    queueMicrotask(() => this.watchers.has(w) && cb(this.query(col, q)));
    return () => void this.watchers.delete(w);
  }
  async list(col: string, q: Query = {}) { return this.query(col, q); }
  async get(p: string) { const d = this.docs.get(p); return d ? { ...clone(d), id: p.split('/').pop() } : null; }
}
