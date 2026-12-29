import { useContext, createContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { STATUS_LABEL } from '../core/format';
import { useAction } from './store';

const PATHS: Record<string, string> = {
  home: 'M3 11l9-7 9 7M5 10v10h14V10', materials: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10', pack: 'M8 3h8v4H8zM7 7h10l1 4v10H6V11z', purchases: 'M3 6h11v10H3zM14 9h4l3 4v3h-7M7 19a2 2 0 100-4 2 2 0 000 4M17 19a2 2 0 100-4 2 2 0 000 4',
  quality: 'M9 3h6M10 3v6l-5 9a2 2 0 002 3h10a2 2 0 002-3l-5-9V3M8 15h8', formulas: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7M9 7h3', production: 'M3 21V10l6 4v-4l6 4V4h6v17zM7 17h2M12 17h2M17 17h1', products: 'M9 3h6v3l2 3v12H7V9l2-3zM7 13h10',
  orders: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6', dispatch: 'M12 21s7-6 7-12a7 7 0 10-14 0c0 6 7 12 7 12M12 11a2 2 0 100-4 2 2 0 000 4', ledger: 'M4 4h16v16H4zM4 10h16M10 4v16', reports: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6',
  install: 'M12 3v11M7 10l5 5 5-5M4 16v4h16v-4', grow: 'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7', filter: 'M4 5h16l-6 8v6l-4 2v-8z', calc: 'M5 3h14v18H5zM8 7h8M8 12h1M12 12h1M16 12h0M8 16h1M12 16h1M16 16h0', door: 'M13 4h7v16h-7M3 12h11M10 8l4 4-4 4',
  records: 'M4 4h12v16H4zM16 8h4v12H8M7 8h6M7 12h6M7 16h3', outlets: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-5h4v5', trace: 'M5 5h5v5H5zM14 14h5v5h-5zM10 7.500h4.500a2 2 0 012 2V14', people: 'M9 11a4 4 0 100-8 4 4 0 000 8M2 21c0-4 3-7 7-7s7 3 7 7M17 4a4 4 0 010 7M19 14c2 1 3 4 3 7', partners: 'M3 21V8l9-5 9 5v13M9 21v-6h6v6', settings: 'M12 15a3 3 0 100-6 3 3 0 000 6M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3',
  bell: 'M6 16V10a6 6 0 1112 0v6l2 2H4zM10 21h4', more: 'M4 7h16M4 12h16M4 17h16', close: 'M5 5l14 14M19 5L5 19', back: 'M14 5l-7 7 7 7', search: 'M11 18a7 7 0 100-14 7 7 0 000 14M16 16l5 5', plus: 'M12 5v14M5 12h14', out: 'M10 4H4v16h6M15 8l4 4-4 4M9 12h10', activity: 'M3 12h4l3-8 4 16 3-8h4', camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 16a3 3 0 100-6 3 3 0 000 6',
};
export const Icon = ({ n, size = 20 }: { n: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
);

const TONE: Record<string, string> = {
  completed: 'good', delivered: 'good', received: 'good', approved: 'good', passed: 'good', rejected: 'bad', failed: 'bad', cancelled: 'off', returned: 'bad',
  qc: 'warn', testing: 'warn', draft: 'warn', part_passed: 'warn', partially_delivered: 'warn', part_received: 'flow', part_dispatched: 'flow', in_progress: 'flow', dispatched: 'flow', in_transit: 'flow', planned: 'off', pending: 'warn',
};
export const Status = ({ s, label }: { s: string; label?: string }) => <span className={`status ${TONE[s] ?? 'off'}`}>{label ?? STATUS_LABEL[s] ?? s}</span>;

export function Page({ title, about, actions, back, children }: { title: string; about?: ReactNode; actions?: ReactNode; back?: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title}, NT-IMS`; scrollTo(0, 0); }, [title]);
  return (
    <div className="page">
      <header className="page-head">
        <div>{back && <a className="backlink" href={`#/${back}`}><Icon n="back" size={16} />Back</a>}<h1>{title}</h1>{about && <p className="about">{about}</p>}</div>
        {actions && <div className="actions">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
export const Section = ({ title, children, side }: { title?: ReactNode; children: ReactNode; side?: ReactNode }) => (
  <section className="section">{(title || side) && <div className="section-head"><h2>{title}</h2>{side}</div>}{children}</section>
);
export const Facts = ({ items }: { items: [string, ReactNode][] }) => (
  <dl className="facts">{items.filter(([, v]) => v !== '' && v !== null && v !== undefined && v !== false).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
);
export const Empty = ({ children, action }: { children: ReactNode; action?: ReactNode }) => <div className="empty"><p>{children}</p>{action}</div>;
export const Note = ({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'bad'; children: ReactNode }) => <div className={`note ${tone}`} role={tone === 'bad' ? 'alert' : undefined}>{children}</div>;

export interface Col<T> { h: string; c: (r: T) => ReactNode; num?: boolean; main?: boolean; hide?: boolean }
export function Table<T extends { id?: string }>({ cols, rows, to, empty, loading, foot, limit = 100 }: { cols: Col<T>[]; rows: T[]; to?: (r: T) => string; empty?: ReactNode; loading?: boolean; foot?: ReactNode[]; limit?: number }) {
  const [shown, setShown] = useState(limit);
  if (loading) return <div className="loading" aria-busy="true">Loading</div>;
  if (!rows.length) return <Empty>{empty ?? 'Nothing here yet.'}</Empty>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{cols.map((c) => <th key={c.h} className={c.num ? 'num' : ''}>{c.h}</th>)}</tr></thead>
        <tbody>
          {rows.slice(0, shown).map((r, i) => (
            <tr key={r.id ?? i} className={to ? 'link' : ''} onClick={to ? (e) => { if (!(e.target as HTMLElement).closest('a,button')) location.hash = `#/${to(r)}`; } : undefined}>
              {cols.map((c, k) => <td key={c.h} data-h={c.h} className={`${c.num ? 'num' : ''} ${c.main || k === 0 ? 'main' : ''} ${c.hide ? 'hide-sm' : ''}`}>{to && k === 0 ? <a href={`#/${to(r)}`}>{c.c(r)}</a> : c.c(r)}</td>)}
            </tr>
          ))}
        </tbody>
        {foot && <tfoot><tr>{cols.map((c, i) => <td key={c.h} className={c.num ? 'num' : ''}>{foot[i]}</td>)}</tr></tfoot>}
      </table>
      {rows.length > shown && <button className="btn quiet wide" onClick={() => setShown(shown + limit)}>Show more ({rows.length - shown} left)</button>}
    </div>
  );
}

export function Tabs({ tabs, value, onChange }: { tabs: [string, string, number?][]; value: string; onChange: (v: string) => void }) {
  return <div className="tabs" role="tablist">{tabs.map(([k, label, n]) => <button key={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}>{label}{!!n && <span className="count">{n}</span>}</button>)}</div>;
}
export const Search = ({ value, onChange, placeholder = 'Search' }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
  <label className="search"><Icon n="search" size={18} /><input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></label>
);
export const match = (q: string, ...v: (string | null | undefined)[]) => !q.trim() || v.some((x) => x?.toLowerCase().includes(q.trim().toLowerCase()));

export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return <label className={`field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
type TextProps = { label: string; value: string | null | undefined; onChange: (v: string) => void; hint?: ReactNode; type?: string; wide?: boolean; placeholder?: string; list?: string[]; disabled?: boolean; required?: boolean; autoComplete?: string; max?: string };
/** Choices for text boxes, by their label. Filled by suggest.tsx from the company's own records. */
export const Choices = createContext<Record<string, string[]>>({});
const OTHER = '\u0000other';
export function Text(p: TextProps) {
  const known = useContext(Choices)[p.label];
  const list = [...new Set([...(p.list ?? []), ...(known ?? [])])];
  return list.length && (p.type ?? 'text') === 'text' && !p.disabled ? <Combo {...p} list={list} /> : <Plain {...p} />;
}
/** A dropdown that still accepts something new. */
function Combo({ label, value, onChange, hint, wide, list = [], placeholder, required, ...rest }: TextProps) {
  const [typing, setTyping] = useState(false);
  const v = value ?? '';
  if (typing) return <Field label={label} wide={wide} hint={<button type="button" className="linkish" onClick={() => { setTyping(false); onChange(''); }}>Choose from the list</button>}><input autoFocus value={v} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} {...rest} /></Field>;
  const all = v && !list.includes(v) ? [v, ...list] : list;
  return <Field label={label} hint={hint} wide={wide}><select value={v} aria-label={label} required={required} onChange={(e) => { if (e.target.value === OTHER) { setTyping(true); onChange(''); } else onChange(e.target.value); }}><option value="">Choose</option>{all.map((x) => <option key={x} value={x}>{x}</option>)}<option value={OTHER}>Type something else</option></select></Field>;
}
function Plain({ label, value, onChange, hint, type = 'text', wide, list: _list, ...rest }: TextProps) {
  return <Field label={label} hint={hint} wide={wide}><input type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} /></Field>;
}
export const Area = ({ label, value, onChange, hint }: { label: string; value: string | null | undefined; onChange: (v: string) => void; hint?: ReactNode }) => (
  <Field label={label} hint={hint} wide><textarea rows={3} value={value ?? ''} onChange={(e) => onChange(e.target.value)} /></Field>
);
/** Keeps what the person typed, so "1." and an empty box are not rewritten under their thumb. */
export function Num({ value, onChange, label, min = 0, ...rest }: { value: number; onChange: (v: number) => void; label: string; min?: number; disabled?: boolean; placeholder?: string }) {
  const [text, setText] = useState(value ? String(value) : '');
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { setText(value ? String(value) : ''); last.current = value; } }, [value]);
  return <input className="numin" inputMode="decimal" aria-label={label} placeholder="0" value={text} {...rest} onChange={(e) => {
    const t = e.target.value.replace(/,/g, '');
    if (!/^-?\d*\.?\d*$/.test(t) || (min >= 0 && t.startsWith('-'))) return;
    setText(t); const n = parseFloat(t); last.current = Number.isFinite(n) ? n : 0; onChange(last.current);
  }} />;
}
export const NumField = ({ label, hint, wide, ...p }: { label: string; hint?: ReactNode; wide?: boolean; value: number; onChange: (v: number) => void; disabled?: boolean }) => <Field label={label} hint={hint} wide={wide}><Num label={label} {...p} /></Field>;
export type Opt = [value: string, label: string, group?: string];
export function Pick({ value, onChange, options, label, placeholder = 'Choose', disabled }: { value: string; onChange: (v: string) => void; options: Opt[]; label: string; placeholder?: string | null; disabled?: boolean }) {
  const groups = [...new Set(options.map((o) => o[2] ?? ''))];
  const list = (g: string) => options.filter((o) => (o[2] ?? '') === g).map(([v, l]) => <option key={v} value={v}>{l}</option>);
  return <select value={value} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.value)}>{placeholder !== null && <option value="">{placeholder}</option>}{groups.map((g) => (g ? <optgroup key={g} label={g}>{list(g)}</optgroup> : list(g)))}</select>;
}
export const PickField = ({ hint, wide, ...p }: { label: string; hint?: ReactNode; wide?: boolean; value: string; onChange: (v: string) => void; options: Opt[]; placeholder?: string | null; disabled?: boolean }) => <Field label={p.label} hint={hint} wide={wide}><Pick {...p} /></Field>;
export const Check = ({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) => <label className="check"><input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>;

/** A form panel. It closes only after the save succeeds, so typed work is never lost to an error. */
export function Sheet({ title, onClose, onSave, saveLabel, done, children, danger, wide, extra }: {
  title: string; onClose: () => void; onSave?: () => Promise<any>; saveLabel?: string; done?: string | ((r: any) => string); children: ReactNode; danger?: boolean; wide?: boolean; extra?: ReactNode;
}) {
  const { busy, error, run } = useAction();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  useEffect(() => { if (error) ref.current?.querySelector('.note.bad')?.scrollIntoView({ block: 'nearest' }); }, [error]);
  return (
    <dialog ref={ref} className={`sheet ${wide ? 'wide' : ''}`} onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }} aria-label={title}>
      <form method="dialog" onSubmit={async (e) => { e.preventDefault(); if (busy || !onSave) return; if (await run(onSave, done)) onClose(); }}>
        <header><h2>{title}</h2><button type="button" className="iconbtn" onClick={onClose} disabled={busy} aria-label="Close"><Icon n="close" /></button></header>
        <div className="sheet-body">{children}</div>
        <footer>{error && <Note tone="bad">{error}</Note>}<div className="actions">{extra}<button type="button" className="btn quiet" onClick={onClose} disabled={busy}>{onSave ? 'Cancel' : 'Close'}</button>{onSave && <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy}>{busy ? 'Saving' : saveLabel ?? 'Save'}</button>}</div></footer>
      </form>
    </dialog>
  );
}
export function AskReason({ title, about, label = 'Reason', saveLabel, onClose, onSave, done, danger = true }: { title: string; about: ReactNode; label?: string; saveLabel: string; onClose: () => void; onSave: (reason: string) => Promise<any>; done: string; danger?: boolean }) {
  const [reason, set] = useState('');
  return <Sheet title={title} onClose={onClose} onSave={() => onSave(reason)} saveLabel={saveLabel} done={done} danger={danger}><p>{about}</p><Area label={label} value={reason} onChange={set} /></Sheet>;
}

/** Shows how far a record has travelled. The order is the real order of work. */
export function Steps({ steps, at, stopped }: { steps: string[]; at: number; stopped?: string }) {
  return <ol className={`steps ${stopped ? 'stopped' : ''}`}>{steps.map((s, i) => <li key={s} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>{i === at && stopped ? stopped : s}</li>)}</ol>;
}

export function SignaturePad({ onSave }: { onSave: (dataUrl: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [inked, setInked] = useState(false);
  const pos = (e: React.PointerEvent) => { const r = ref.current!.getBoundingClientRect(); return [(e.clientX - r.left) * (600 / r.width), (e.clientY - r.top) * (220 / r.height)] as const; };
  const clear = () => { const c = ref.current!.getContext('2d')!; c.fillStyle = '#fff'; c.fillRect(0, 0, 600, 220); setInked(false); };
  useEffect(clear, []);
  return (
    <div className="sign">
      <canvas ref={ref} width={600} height={220} aria-label="Signature box" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const c = ref.current!.getContext('2d')!; c.lineWidth = 3; c.lineCap = 'round'; c.strokeStyle = '#14255A'; c.beginPath(); c.moveTo(...pos(e)); }}
        onPointerMove={(e) => { if (!e.buttons) return; const c = ref.current!.getContext('2d')!; c.lineTo(...pos(e)); c.stroke(); setInked(true); }} />
      <div className="actions"><button type="button" className="btn quiet" onClick={clear}>Clear</button><button type="button" className="btn" disabled={!inked} onClick={() => onSave(ref.current!.toDataURL('image/jpeg', 0.7))}>Use this signature</button></div>
    </div>
  );
}
