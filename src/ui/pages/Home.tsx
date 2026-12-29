import { useMemo } from 'react';
import type { Alert } from '../../core/alerts';
import type { Dispatch, Formula, Material, Order, Outlet, Product, Production, Purchase } from '../../core/types';
import { addDays, date, num, today, ugx } from '../../core/format';
import { AlertList } from '../App';
import { finishSetup } from '../../core/flows/admin';
import { Note, Page, Section, Status, Table } from '../kit';
import { useAction, useAll, useCan, useCol, useRecent, useSession } from '../store';

/** The river: the same money, changing shape as it moves from raw material to the customer. Width shows value. */
function River({ stages }: { stages: { label: string; main: string; sub: string; v: number; to: string; c: string }[] }) {
  const max = Math.max(...stages.map((s) => s.v), 1);
  const W = 1000, seg = W / stages.length, mid = 75;
  const half = stages.map((s) => 7 + 58 * Math.sqrt(s.v / max));
  const x = (i: number) => seg * i + seg / 2;
  const edge = (sign: number, idx: number[]) => idx.map((i, k) => {
    const y = mid + sign * half[i];
    if (!k) return `L${sign < 0 ? 0 : W} ${y}L${x(i)} ${y}`;
    const p = idx[k - 1], m = (x(p) + x(i)) / 2;
    return `C${m} ${mid + sign * half[p]} ${m} ${y} ${x(i)} ${y}`;
  }).join('');
  const up = stages.map((_, i) => i), down = [...up].reverse();
  const d = `M0 ${mid - half[0]}${edge(-1, up)}L${W} ${mid - half[half.length - 1]}${edge(1, down)}L0 ${mid + half[0]}Z`;
  return (
    <section className="river" aria-label="Where the money is">
      <svg viewBox={`0 0 ${W} 150`} preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="flow">{stages.map((s, i) => <stop key={s.label} offset={(i + 0.5) / stages.length} stopColor={s.c} />)}</linearGradient></defs>
        <path d={d} fill="url(#flow)" />
        {stages.slice(1).map((s, i) => <line key={s.label} x1={seg * (i + 1)} x2={seg * (i + 1)} y1="0" y2="150" stroke="#fff" strokeWidth="3" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <ol>{stages.map((s) => <li key={s.label} style={{ ['--c' as string]: s.c }}><a href={`#/${s.to}`}><span>{s.label}</span><b>{s.main}</b><small>{s.sub}</small></a></li>)}</ol>
    </section>
  );
}

function Weeks({ production, dispatches }: { production: Production[]; dispatches: Dispatch[] }) {
  const weeks = useMemo(() => {
    const now = today();
    return Array.from({ length: 8 }, (_, k) => {
      const from = addDays(now, -7 * (8 - k) + 1), to = addDays(now, -7 * (7 - k));
      const inside = (d?: string | null) => !!d && d >= from && d <= to;
      return {
        to, made: production.filter((b) => ['qc', 'completed'].includes(b.status) && inside(b.finishedOn)).reduce((a, b) => a + b.good, 0),
        sent: dispatches.filter((d) => !['pending', 'cancelled'].includes(d.status) && inside(d.date)).reduce((a, d) => a + d.lines.reduce((s, l) => s + l.qty, 0), 0),
      };
    });
  }, [production, dispatches]);
  const max = Math.max(...weeks.flatMap((w) => [w.made, w.sent]), 1);
  const H = 150, step = 70;
  return (
    <div className="chart">
      <div className="key"><span><i style={{ background: '#233e85' }} />Made</span><span><i style={{ background: '#e6a921' }} />Sent</span></div>
      <svg viewBox={`0 0 ${step * 8} ${H + 42}`} role="img" aria-label={`Pieces made and sent per week. ${weeks.map((w) => `Week to ${date(w.to)}: ${w.made} made, ${w.sent} sent`).join('. ')}`}>
        <line x1="0" x2={step * 8} y1={H + 18} y2={H + 18} stroke="#d5ddeb" />
        {weeks.map((w, i) => (['made', 'sent'] as const).map((k, j) => { const h = (w[k] / max) * H; const x = i * step + 10 + j * 25; return <g key={k + i}><title>{`Week to ${date(w.to)}: ${num(w[k])} ${k}`}</title><rect x={x} y={H + 18 - h} width="22" height={h} fill={j ? '#e6a921' : '#233e85'} />{!!w[k] && <text x={x + 11} y={H + 13 - h} textAnchor="middle">{num(w[k])}</text>}</g>; }))}
        {weeks.map((w, i) => <text key={w.to} x={i * step + 33} y={H + 36} textAnchor="middle">{date(w.to).replace(/ \d{4}$/, '')}</text>)}
      </svg>
    </div>
  );
}

/** What is left before the team can rely on the figures. Goes away when an administrator says so. */
function Launch({ mats, prods }: { mats: Material[]; prods: Product[] }) {
  const { ctx } = useSession();
  const { run, busy, error } = useAction();
  const settings = useCol<any>('settings'), formulas = useAll<Formula>('formulas', 'formulas.view'), users = useAll<any>('users', 'users.manage').data, suppliers = useAll<any>('suppliers', 'suppliers.view').data;
  if (settings.loading || formulas.loading || settings.data.some((x) => x.id === 'launch')) return null;
  const company = settings.data.find((x) => x.id === 'company'), on = prods.filter((p) => p.active), stock = [...mats, ...prods].filter((x) => Object.keys(x.lots).length).length;
  const steps: [boolean, string, string, string][] = [
    [!!company?.phone && !!company?.payTo, 'Company details', company ? 'Add the phone and how customers pay' : 'They print on every invoice and receipt', 'settings'],
    [on.length > 0 && on.every((p) => p.price), 'Prices', `${on.filter((p) => p.price).length} of ${on.length} products have one`, 'setup'],
    [stock > 0, 'Opening stock', stock ? `${stock} items counted` : 'Count the shelves before anyone sells', 'setup'],
    [formulas.data.length > 0 && formulas.data.every((f) => f.active), 'Formulas', `${formulas.data.filter((f) => !f.active).length} waiting to be confirmed`, 'formulas'],
    [suppliers.length > 1, 'Suppliers', `${suppliers.length} added`, 'partners'],
    [users.length > 1, 'Team', users.length > 1 ? `${users.length} people have signed in` : 'Only you have signed in so far', 'people'],
  ];
  const left = steps.filter((s) => !s[0]).length;
  return (
    <Section title="Before you launch" side={<span>{steps.length - left} of {steps.length} done</span>}>
      <ul className="launch">{steps.map(([ok, title, note, to]) => <li key={title} className={ok ? 'ok' : ''}><a href={`#/${to}`}><i aria-hidden="true">{ok ? '✓' : ''}</i><div><b>{title}</b><small>{ok ? 'Done' : note}</small></div></a></li>)}</ul>
      {error && <Note tone="bad">{error}</Note>}
      <div className="pad"><button className="btn quiet small" disabled={busy} onClick={() => run(() => finishSetup(ctx), 'Checklist put away')}>{left ? 'Hide this list' : 'Finish set-up'}</button></div>
    </Section>
  );
}

export function Home({ alerts }: { alerts: Alert[] }) {
  const can = useCan();
  const { user, db } = useSession();
  const mats = useAll<Material>('materials', 'materials.view').data, prods = useAll<Product>('products', 'products.view').data;
  const production = useRecent<Production>('production', 'production.view').data, orders = useRecent<Order>('orders', 'orders.view').data;
  const dispatches = useRecent<Dispatch>('dispatches', 'dispatch.view').data, purchases = useRecent<Purchase>('purchases', 'purchases.view').data;
  const costs = can('costs.view');
  const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
  const raw = mats.filter((m) => m.kind === 'raw'), pack = mats.filter((m) => m.kind === 'pack');
  const wip = production.filter((b) => b.status === 'in_progress'), qc = production.filter((b) => b.status === 'qc');
  const wipValue = sum(wip, (b) => sum(b.lines, (l) => sum(l.lots, (x) => x.qty * x.cost))) + sum(qc, (b) => b.costTotal);
  const road = dispatches.filter((d) => ['dispatched', 'in_transit'].includes(d.status) && !d.legacy && !d.outlet);
  const outlets = useAll<Outlet>('outlets', 'dispatch.view').data, out = sum(outlets, (o) => sum(Object.values(o.stock), (x) => sum(x.lots, (l) => l.qty * l.cost)));
  const stages = [
    { label: 'Raw materials', v: sum(raw, (m) => m.value), main: costs ? ugx(sum(raw, (m) => m.value)) : `${raw.filter((m) => m.qty > 0).length} in stock`, sub: `${raw.filter((m) => m.min && m.qty <= m.min).length} low or out`, to: 'materials', c: '#8a6d1f', perm: 'materials.view' },
    { label: 'Packaging', v: sum(pack, (m) => m.value), main: costs ? ugx(sum(pack, (m) => m.value)) : `${pack.filter((m) => m.qty > 0).length} in stock`, sub: `${pack.filter((m) => m.min && m.qty <= m.min).length} low or out`, to: 'packaging', c: '#4f7d5b', perm: 'materials.view' },
    { label: 'In production', v: wipValue, main: costs ? ugx(wipValue) : `${wip.length + qc.length} batches`, sub: `${wip.length} running, ${qc.length} awaiting check`, to: 'production', c: '#2f7f93', perm: 'production.view' },
    { label: 'Finished stock', v: sum(prods, (p) => p.value), main: costs ? ugx(sum(prods, (p) => p.value)) : `${num(sum(prods, (p) => p.qty))} pieces`, sub: `${num(sum(prods, (p) => p.qty))} pieces, ${num(sum(prods, (p) => p.reserved))} reserved`, to: 'products', c: '#2f5bb5', perm: 'products.view' },
    { label: 'On the road', v: sum(road, (d) => sum(d.lines, (l) => sum(l.lots, (x) => x.qty * x.cost))), main: `${road.length} ${road.length === 1 ? 'dispatch' : 'dispatches'}`, sub: `${num(sum(road, (d) => sum(d.lines, (l) => l.qty)))} pieces to confirm`, to: 'dispatch', c: '#1a2f66', perm: 'dispatch.view' },
    ...(outlets.length ? [{ label: 'At outlets', v: out, main: `${num(sum(outlets, (o) => o.qty))} pieces`, sub: `with ${outlets.filter((o) => o.qty > 0).length} ${outlets.filter((o) => o.qty > 0).length === 1 ? 'outlet' : 'outlets'}`, to: 'outlets', c: '#6a4a86', perm: 'dispatch.view' }] : []),
  ].filter((s) => can(s.perm));
  const month = today().slice(0, 7), live = orders.filter((o) => o.status !== 'cancelled'), thisMonth = live.filter((o) => o.date.startsWith(month));
  const doneMonth = production.filter((b) => ['qc', 'completed'].includes(b.status) && b.finishedOn?.startsWith(month));
  return (
    <Page title={`Hello, ${user.name.split(' ')[0]}`} about={date(today())}>
      {db.mode === 'live' && can('settings.edit') && <Launch mats={mats} prods={prods} />}
      {stages.length > 1 && <River stages={stages} />}
      <div className="figures">
        {can('orders.view') && <><div><span>Sales this month</span><b>{ugx(sum(thisMonth, (o) => o.total - o.returnsValue))}</b><small>{thisMonth.length} orders</small></div><div><span>Owed by customers</span><b>{ugx(sum(live, (o) => o.total - o.returnsValue - o.paid))}</b><small>{live.filter((o) => o.total - o.returnsValue - o.paid > 0).length} unpaid orders</small></div><div><span>Orders waiting</span><b>{live.filter((o) => ['pending', 'part_dispatched'].includes(o.status)).length}</b><small>not fully dispatched</small></div></>}
        {can('production.view') && <div><span>Made this month</span><b>{num(sum(doneMonth, (b) => b.good))} pieces</b><small>{doneMonth.length} batches, {num(sum(doneMonth, (b) => b.lost))} lost</small></div>}
        {can('dispatch.view') && <div><span>Delivered this month</span><b>{dispatches.filter((d) => d.status === 'delivered' && d.date.startsWith(month)).length}</b><small>completed dispatches</small></div>}
      </div>
      <div className="cols">
        <div>
          {(can('production.view') || can('dispatch.view')) && <Section title="Pieces made and sent, last 8 weeks"><Weeks production={production} dispatches={dispatches} /></Section>}
          {can('production.view') && <Section title="Recent production" side={<a href="#/production">See all</a>}><Table rows={production.slice(0, 5)} to={(b) => `production/${b.id}`} empty="No batches yet." cols={[{ h: 'Product', c: (b) => b.productName }, { h: 'Batch', c: (b) => b.batchNo ?? b.id }, { h: 'Pieces', num: true, c: (b) => num(b.good || b.qty) }, { h: 'Status', c: (b) => <Status s={b.status} /> }]} /></Section>}
          {can('purchases.view') && <Section title="Recent purchases" side={<a href="#/purchases">See all</a>}><Table rows={purchases.slice(0, 5)} to={(p) => `purchases/${p.id}`} empty="No purchases yet." cols={[{ h: 'Supplier', c: (p) => p.supplierName }, { h: 'Date', c: (p) => date(p.date) }, { h: 'Total', num: true, c: (p) => ugx(p.total) }, { h: 'Status', c: (p) => <Status s={p.lines.some((l) => l.testing) ? 'testing' : p.status} /> }]} /></Section>}
        </div>
        <Section title="Needs attention"><AlertList alerts={alerts} max={12} /></Section>
      </div>
    </Page>
  );
}
