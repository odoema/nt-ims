import { useEffect } from 'react';
import type { Ctx } from '../core/engine';
import { deviceName, GAP, startVisit, touchVisit } from '../core/flows/visits';
import { useSession } from './store';

/* One visit per person and device, shared by every tab. Recording is quiet: it never blocks or interrupts work. */
const KEY = 'nt-ims-visit', BEAT = 4 * 60_000;
let ctx: Ctx | null = null, page = '', used = true, timer = 0;
let cur: { uid: string; id: string; seen: number } | null = null;
let opened = new Set<string>(), files: { at: number; what: string }[] = [];
let job: Promise<unknown> = Promise.resolve();

const live = () => ctx?.db.mode === 'live';
const keep = () => { if (live()) try { if (cur) localStorage.setItem(KEY, JSON.stringify(cur)); else localStorage.removeItem(KEY); } catch { /* storage blocked */ } };
const recall = () => { if (live()) try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (v?.uid === ctx!.user.uid) cur = v; } catch { /* storage blocked */ } };

async function write(out: boolean) {
  const c = ctx;
  if (!c || !navigator.onLine) return;
  recall();
  if (cur && (cur.uid !== c.user.uid || Date.now() - cur.seen > GAP)) cur = null;
  if (out && !cur) return;
  const part = { opened: [...opened], files };
  opened = new Set(); files = []; used = false;
  try {
    if (!cur || !(await touchVisit(c, cur.id, { ...part, out }))) {
      if (out) return;
      const fresh = live() ? Math.abs(Date.now() - (await import('../core/firebase')).signedInAt()) < 5 * 60_000 : true;
      const id = await startVisit(c, { fresh, device: deviceName(navigator.userAgent), opened: [...new Set([...part.opened, page].filter(Boolean))], files: part.files });
      cur = { uid: c.user.uid, id, seen: 0 };
    }
    cur.seen = Date.now();
    if (out) cur = null;
    keep();
  } catch (e) {
    // Put it back and try again at the next beat.
    part.opened.forEach((x) => opened.add(x)); files = [...part.files, ...files]; used = true;
    console.warn('This visit could not be recorded yet', e);
  }
}
const flush = (out = false) => (job = job.then(() => write(out)));
/** Writes within this time. A sooner write already planned is kept. */
let due = Infinity;
const soon = (ms: number) => {
  if (Date.now() + ms >= due) return;
  due = Date.now() + ms; clearTimeout(timer);
  timer = window.setTimeout(() => { due = Infinity; flush(); }, ms);
};

/** Closes the visit before signing out, but never holds the person up. */
export const endVisit = () => Promise.race([flush(true), new Promise((r) => setTimeout(r, 2000))]);

export function useVisit(label: string) {
  const { ctx: c } = useSession();
  useEffect(() => { ctx = c; }, [c]);
  useEffect(() => {
    flush();
    const touch = () => { used = true; };
    const beat = setInterval(() => { if (used && document.visibilityState === 'visible') flush(); }, BEAT);
    const show = () => { if (document.visibilityState === 'visible' ? Date.now() - (cur?.seen ?? 0) > BEAT : used || opened.size) flush(); };
    const file = (e: Event) => { files.push({ at: Date.now(), what: String((e as CustomEvent).detail).slice(0, 120) }); soon(800); };
    const did = () => { used = true; soon(8000); };
    addEventListener('nt-did', did); addEventListener('pointerdown', touch); addEventListener('keydown', touch); addEventListener('nt-file', file); document.addEventListener('visibilitychange', show);
    return () => { clearInterval(beat); clearTimeout(timer); due = Infinity; removeEventListener('nt-did', did); removeEventListener('pointerdown', touch); removeEventListener('keydown', touch); removeEventListener('nt-file', file); document.removeEventListener('visibilitychange', show); ctx = null; };
  }, [c.user.uid, c.db]);
  useEffect(() => { page = label; if (label) { opened.add(label); soon(12_000); } }, [label]);
}
