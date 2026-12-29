import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { Db, Query } from '../core/db';
import { can as allowed, UserError, type Ctx } from '../core/engine';
import type { AppUser, Company } from '../core/types';

interface Session { ctx: Ctx; user: AppUser; db: Db; signOut: () => void }
const SessionCtx = createContext<Session | null>(null);
export const SessionProvider = ({ value, children }: { value: Session; children: ReactNode }) => <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
export const useSession = () => useContext(SessionCtx)!;
export const useCan = () => { const { user } = useSession(); return useCallback((p: string) => allowed(user, p), [user]); };

/* One live listener per collection, shared by every screen that needs it. */
interface Entry { docs: any[] | null; error: string | null; subs: Set<() => void>; stop: () => void; version: { docs: any[] | null; error: string | null } }
const feeds = new WeakMap<Db, Map<string, Entry>>();
const EMPTY = { docs: null, error: null };

export function useCol<T>(col: string | null, q: Query = {}): { data: T[]; loading: boolean; error: string | null } {
  const { db } = useSession();
  const key = col ? `${col}|${JSON.stringify(q)}` : '';
  const subscribe = useCallback((cb: () => void) => {
    if (!col) return () => {};
    let m = feeds.get(db);
    if (!m) feeds.set(db, (m = new Map()));
    let e = m.get(key);
    if (!e) {
      const n: Entry = { docs: null, error: null, subs: new Set(), stop: () => {}, version: EMPTY };
      m.set(key, (e = n));
      const push = (docs: any[] | null, error: string | null) => { n.version = { docs, error }; n.subs.forEach((s) => s()); };
      n.stop = db.watch(col, q, (d) => push(d, null), (err) => push(n.version.docs, err.message));
    }
    e.subs.add(cb);
    return () => {
      e!.subs.delete(cb);
      // Keep the listener a little while, so moving between screens does not re-read everything.
      setTimeout(() => { if (!e!.subs.size && m!.get(key) === e) { e!.stop(); m!.delete(key); } }, 120_000);
    };
  }, [db, key]); // eslint-disable-line
  const v = useSyncExternalStore(subscribe, () => (col ? feeds.get(db)?.get(key)?.version ?? EMPTY : EMPTY));
  return { data: (v.docs ?? []) as T[], loading: !!col && !v.docs && !v.error, error: v.error };
}
const RECENT = (field = 'createdAt', limit = 300): Query => ({ orderBy: [field, 'desc'], limit });
export const useRecent = <T,>(col: string, perm: string, limit = 300) => { const can = useCan(); return useCol<T>(can(perm) ? col : null, RECENT('createdAt', limit)); };
export const useAll = <T,>(col: string, perm: string) => { const can = useCan(); return useCol<T>(can(perm) ? col : null); };
export const useCompany = () => (useCol<Company & { id: string }>('settings').data.find((x) => x.id === 'company') ?? null);

/* Toasts */
let push: ((t: { text: string; bad?: boolean }) => void) | null = null;
export const toast = (text: string, bad = false) => push?.({ text, bad });
export function Toasts() {
  const [list, set] = useState<{ id: number; text: string; bad?: boolean }[]>([]);
  useEffect(() => { let n = 0; push = (t) => { const id = ++n; set((l) => [...l, { ...t, id }]); setTimeout(() => set((l) => l.filter((x) => x.id !== id)), t.bad ? 8000 : 4000); }; return () => void (push = null); }, []);
  return <div className="toasts" role="status" aria-live="polite">{list.map((t) => <div key={t.id} className={t.bad ? 'toast bad' : 'toast'}>{t.text}</div>)}</div>;
}

/** Runs one action at a time, shows what went wrong in plain words, and stops double taps. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async <T,>(fn: () => Promise<T>, done?: string | ((r: T) => string)): Promise<T | undefined> => {
    setBusy(true); setError('');
    try {
      const r = await fn();
      dispatchEvent(new Event('nt-did'));
      if (done) toast(typeof done === 'function' ? done(r) : done);
      return r ?? (true as T);
    } catch (e: any) {
      if (!(e instanceof UserError)) console.error(e);
      setError(e.message || 'Something went wrong. Nothing was saved.');
      return undefined;
    } finally { setBusy(false); }
  }, []);
  return useMemo(() => ({ busy, error, run, setError }), [busy, error, run]);
}

/* Hash routes: #/orders/SO-2026-0001 */
export const go = (to: string) => { location.hash = `#/${to}`; };
const read = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''));
export function useRoute(): [page: string, id: string] {
  const h = useSyncExternalStore((cb) => { addEventListener('hashchange', cb); return () => removeEventListener('hashchange', cb); }, read);
  const i = h.indexOf('/');
  return i < 0 ? [h, ''] : [h.slice(0, i), h.slice(i + 1)];
}
