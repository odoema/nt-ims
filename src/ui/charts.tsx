import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { autoBins, group, inBin, short, ticks, type Bin, type Fact, type Slice } from '../core/insight';
import { num, today, ugx } from '../core/format';
import { Icon, Sheet } from './kit';

/* Fixed order, checked for colour blindness. A thing keeps its colour whatever is filtered. */
export const HUES = ['#118DFF', '#C24E1B', '#6B2FA0', '#0E8A6D', '#D6409F', '#7A6300'];
type Fmt = (n: number) => string;
const share = (v: number, t: number) => (t > 0 ? `${((v / t) * 100).toFixed(1)}%` : '');

/** One tooltip for every mark on the page. It follows the pointer, and shows on keyboard focus too. */
export function Tips() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current! as HTMLDivElement & { showPopover?(): void; hidePopover?(): void };
    let on: Element | null = null;
    const hide = () => { if (on) { on = null; try { el.hidePopover?.(); } catch { /* already closed */ } } };
    const show = (t: Element | null, x: number, y: number) => {
      if (!t) return hide();
      if (t !== on) { on = t; el.textContent = t.getAttribute('data-tip'); try { el.hidePopover?.(); el.showPopover?.(); } catch { /* not supported: labels still carry the value */ } }
      const w = el.offsetWidth, h = el.offsetHeight;
      el.style.left = `${Math.max(6, Math.min(innerWidth - w - 6, x + 14))}px`; el.style.top = `${y - h - 12 < 6 ? y + 18 : y - h - 12}px`;
    };
    const move = (e: PointerEvent) => show((e.target as Element).closest?.('[data-tip]') ?? null, e.clientX, e.clientY);
    const focus = (e: FocusEvent) => { const t = (e.target as Element).closest?.('[data-tip]'); if (t?.matches(':focus-visible')) { const r = t.getBoundingClientRect(); show(t, r.left + r.width / 2, r.top + 10); } };
    document.addEventListener('pointermove', move, { passive: true }); document.addEventListener('focusin', focus); document.addEventListener('scroll', hide, true); addEventListener('hashchange', hide);
    return () => { document.removeEventListener('pointermove', move); document.removeEventListener('focusin', focus); document.removeEventListener('scroll', hide, true); removeEventListener('hashchange', hide); };
  }, []);
  return <div ref={ref} className="tip" popover="manual" role="tooltip" />;
}

export interface Grid { cols: string[]; rows: (string | number)[][] }
/** A report visual: title, the picture, the same figures as a table, and a larger view. */
export function Tile({ title, note, children, grid, span = 6, side }: { title: string; note?: ReactNode; children: ReactNode; grid?: Grid; span?: number; side?: ReactNode }) {
  const [table, setTable] = useState(false), [big, setBig] = useState(false);
  const body = table && grid ? <div className="table-wrap keep mini" tabIndex={0} role="region" aria-label={title}><table><thead><tr>{grid.cols.map((c, i) => <th key={c} className={i ? 'num' : ''}>{c}</th>)}</tr></thead><tbody>{grid.rows.map((r, i) => <tr key={i}>{r.map((c, k) => <td key={k} className={k ? 'num' : ''}>{typeof c === 'number' ? num(c) : c}</td>)}</tr>)}</tbody></table></div> : children;
  return (
    <section className={span === 4 ? 'tile s4' : 'tile'} style={{ ['--span' as string]: span }}>
      <header><h2>{title}</h2><div className="tile-tools">{side}{grid && !!grid.rows.length && <><button className="iconbtn" aria-pressed={table} aria-label={table ? `Show ${title} as a chart` : `Show ${title} as a table`} title={table ? 'Show as a chart' : 'Show as a table'} onClick={() => setTable(!table)}><Icon n={table ? 'reports' : 'ledger'} size={16} /></button><button className="iconbtn" aria-label={`Enlarge ${title}`} title="Enlarge" onClick={() => setBig(true)}><Icon n="grow" size={16} /></button></>}</div></header>
      {note && <p className="tile-note">{note}</p>}
      <div className="tile-body">{body}</div>
      {big && <Sheet wide title={title} onClose={() => setBig(false)}><div className="bigchart">{body}</div></Sheet>}
    </section>
  );
}
export const Blank = ({ children }: { children: ReactNode }) => <p className="blank">{children}</p>;

export function Card({ label, value, sub, delta, to }: { label: string; value: string; sub?: ReactNode; delta?: number | null; to?: string }) {
  const inner = <><span>{label}</span><b>{value.startsWith('UGX ') ? <><em>UGX</em> {value.slice(4)}</> : value}</b><small>{delta !== undefined && delta !== null && <i className={delta < 0 ? 'down' : 'up'}>{delta < 0 ? '▼' : '▲'} {Math.abs(delta * 100).toFixed(0)}%</i>}{sub}</small></>;
  return to ? <a className="kpi" href={`#/${to}`}>{inner}</a> : <div className="kpi">{inner}</div>;
}

/** Bars side by side over time. */
export function Columns({ bins, series, fmt = num, picked, onPick }: { bins: { key: string; label: string; values: number[] }[]; series: { name: string; color: string }[]; fmt?: Fmt; picked?: string; onPick?: (key: string) => void }) {
  const t = ticks(Math.max(0, ...bins.flatMap((b) => b.values))), top = t[t.length - 1];
  const few = series.length === 1 && bins.length <= 13;
  return (
    <div className="colchart">
      {series.length > 1 && <div className="key">{series.map((s) => <span key={s.name}><i style={{ background: s.color }} />{s.name}</span>)}</div>}
      <div className="plot"><div className="yaxis" aria-hidden="true">{t.map((v) => <span key={v} style={{ bottom: `${(v / top) * 100}%` }}>{short(v)}</span>)}</div>
        <div className="field-of-bars">{t.map((v) => <i key={v} className="gridline" style={{ bottom: `${(v / top) * 100}%` }} />)}
          <div className="bins">{bins.map((b) => {
            const tip = `${b.label}\n${series.map((s, i) => `${s.name}: ${fmt(b.values[i])}`).join('\n')}`;
            const bars = b.values.map((v, i) => <span key={i} className="bar" style={{ height: `${(Math.max(0, v) / top) * 100}%`, background: series[i].color }}>{few && v > 0 && <em>{short(v)}</em>}</span>);
            const cls = `bin ${picked && picked !== b.key ? 'dim' : ''}`;
            return onPick ? <button type="button" key={b.key} className={cls} data-tip={tip} aria-label={tip.replace(/\n/g, ', ')} aria-pressed={picked === b.key} onClick={() => onPick(b.key)}>{bars}</button> : <div key={b.key} className={cls} data-tip={tip} role="img" aria-label={tip.replace(/\n/g, ', ')}>{bars}</div>;
          })}</div></div></div>
      <div className="xaxis" aria-hidden="true">{bins.map((b, i) => <span key={b.key} className={bins.length > 5 && (bins.length - 1 - i) % 2 ? 'skip' : ''}>{b.label}</span>)}</div>
    </div>
  );
}

/** Ranked bars with the exact figure beside each one. */
export function Bars({ rows, fmt = num, picked, onPick, color = HUES[0], of }: { rows: Slice[]; fmt?: Fmt; picked?: string; onPick?: (key: string) => void; color?: string; of?: number }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.value)), 1e-9), all = of ?? rows.reduce((a, r) => a + r.value, 0);
  return <ul className="bars">{rows.map((r) => {
    const tip = `${r.label}\n${fmt(r.value)}${r.value > 0 && all > r.value ? `\n${share(r.value, all)} of the total` : ''}`;
    const inner = <><span className="name">{r.label}</span><span className="track"><i style={{ width: `${Math.max(0.6, (Math.abs(r.value) / max) * 100)}%`, background: r.value < 0 ? '#D64550' : color }} /></span><b>{short(r.value)}</b></>;
    const cls = picked && picked !== r.key ? 'dim' : '';
    return <li key={r.key || 'other'} className={cls}>{onPick && r.key ? <button type="button" data-tip={tip} aria-label={tip.replace(/\n/g, ', ')} aria-pressed={picked === r.key} onClick={() => onPick(r.key)}>{inner}</button> : <div data-tip={tip}>{inner}</div>}</li>;
  })}</ul>;
}

/** Parts of one whole, six at most, each named with its value. */
export function Donut({ rows, fmt = num, middle }: { rows: (Slice & { color: string; to?: string })[]; fmt?: Fmt; middle: string }) {
  const all = rows.reduce((a, r) => a + Math.max(0, r.value), 0), R = 40, C = 2 * Math.PI * R, live = rows.filter((r) => r.value > 0);
  let at = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 120 120" role="img" aria-label={live.map((r) => `${r.label} ${fmt(r.value)}`).join(', ') || 'Nothing yet'}>
        {!all && <circle cx="60" cy="60" r={R} fill="none" stroke="#edebe9" strokeWidth="20" />}
        {live.map((r) => { const len = (r.value / all) * C, gap = live.length > 1 ? 1.6 : 0, from = at; at += len; return <circle key={r.key} data-tip={`${r.label}\n${fmt(r.value)}\n${share(r.value, all)} of the total`} cx="60" cy="60" r={R} fill="none" stroke={r.color} strokeWidth="20" strokeDasharray={`${Math.max(0.4, len - gap)} ${C}`} strokeDashoffset={-from} transform="rotate(-90 60 60)" />; })}
        <text x="60" y="64" textAnchor="middle">{middle}</text>
      </svg>
      <ul>{rows.map((r) => { const x = <><i style={{ background: r.color }} /><span>{r.label}</span><b>{short(r.value)}</b><small>{share(Math.max(0, r.value), all) || '0%'}</small></>; return <li key={r.key}>{r.to ? <a href={`#/${r.to}`}>{x}</a> : x}</li>; })}</ul>
    </div>
  );
}

export const sliceGrid = (head: string, value: string, rows: Slice[], fmt: Fmt): Grid => ({ cols: [head, value], rows: rows.map((r) => [r.label, fmt(r.value)]) });
export const binned = (facts: Fact[], bins: Bin[]) => bins.map((b) => facts.filter((f) => inBin(f.date, b)).reduce((a, f) => a + f.value, 0));

/** Charts for a list page. Choosing a bar filters the other charts, and the list below through onFilter. */
export function Insights({ facts, dims, measure, money, over, onFilter }: { facts: Fact[]; dims: string[]; measure: string; money?: boolean; over?: boolean; onFilter?: (text: string) => void }) {
  const [pick, setPick] = useState<{ dim: string; key: string } | null>(null);
  const fmt: Fmt = money ? ugx : num;
  // On a phone the list comes first, and the charts wait behind a button.
  const small = useMemo(() => matchMedia('(max-width: 640px)').matches, []), [open, setOpen] = useState(!small);
  const bins = useMemo(() => (over ? autoBins(facts, today()) : []), [facts, over]);
  if (!facts.some((f) => f.value)) return null;
  if (!open) return <button className="btn wide charts-on" onClick={() => setOpen(true)}><Icon n="reports" size={18} />Show charts</button>;
  const hit = (f: Fact, but: string) => !pick || pick.dim === but || (pick.dim === 'time' ? inBin(f.date, bins.find((b) => b.key === pick.key) ?? { from: '', to: '9' }) : (f.dims[pick.dim] || 'Not stated') === pick.key);
  const choose = (dim: string) => (key: string) => { const same = pick?.dim === dim && pick.key === key; setPick(same ? null : { dim, key }); if (dim !== 'time') onFilter?.(same ? '' : key); else if (pick) onFilter?.(''); };
  const shown = dims.filter((d) => new Set(facts.map((f) => f.dims[d])).size > 1 || dims.length === 1), n = shown.length + (over ? 1 : 0), span = n >= 3 ? 4 : n === 2 ? 6 : 12;
  const time = over ? binned(facts.filter((f) => hit(f, 'time')), bins) : [];
  return (
    <div className="canvas">
      {over && <Tile span={span} title={`${measure} over time`} grid={{ cols: ['Period to', measure], rows: bins.map((b, i) => [b.label, fmt(time[i])]) }}><Columns fmt={fmt} bins={bins.map((b, i) => ({ ...b, values: [time[i]] }))} series={[{ name: measure, color: HUES[0] }]} picked={pick?.dim === 'time' ? pick.key : undefined} onPick={choose('time')} /></Tile>}
      {shown.map((d) => { const mine = facts.filter((f) => hit(f, d)), rows = group(mine, d, 7); return <Tile key={d} span={span} title={`${measure} by ${d.toLowerCase()}`} grid={sliceGrid(d, measure, group(mine, d, 200), fmt)}>{rows.length ? <Bars rows={rows} fmt={fmt} picked={pick?.dim === d ? pick.key : undefined} onPick={choose(d)} /> : <Blank>Nothing for this choice.</Blank>}</Tile>; })}
    </div>
  );
}
