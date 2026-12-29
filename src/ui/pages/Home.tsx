import { useMemo, useState } from 'react';
import type { Alert } from '../../core/alerts';
import type { Dispatch, Formula, Material, Order, Outlet, Product, Production, Purchase } from '../../core/types';
import { addDays, date, daysBetween, num, today, ugx } from '../../core/format';
import { AlertList } from '../App';
import { finishSetup } from '../../core/flows/admin';
import { group, inBin, months, short, total, weeks, type Bin, type Fact } from '../../core/insight';
import { Bars, binned, Blank, Card, Columns, Donut, HUES, sliceGrid, Tile } from '../charts';
import { InstallCard } from '../install';
import { Icon, Note, Page, Pick, Section, Status, Table } from '../kit';
import { useAction, useAll, useCan, useCol, useRecent, useSession } from '../store';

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

const PERIODS: [string, string][] = [['month', 'This month'], ['8w', 'Last 8 weeks'], ['6m', 'Last 6 months'], ['12m', 'Last 12 months']];
/** The dates on show, the same length of time before them, and how to cut them into columns. */
function periodOf(id: string) {
  const to = today();
  if (id === 'month') { const from = `${to.slice(0, 7)}-01`, n = daysBetween(from, to) + 1, before = months(to, 2)[0]; const bins: Bin[] = []; for (let d = from; d <= to; d = addDays(d, 7)) { const end = addDays(d, 6) < to ? addDays(d, 6) : to; bins.push({ key: d, from: d, to: end, label: `${+d.slice(8)} to ${+end.slice(8)}` }); } return { from, to, bins, was: { from: before.from, to: addDays(before.from, n - 1) < before.to ? addDays(before.from, n - 1) : before.to }, than: 'on last month to the same day' }; }
  const bins = id === '8w' ? weeks(to, 8) : months(to, id === '6m' ? 6 : 12), from = bins[0].from, n = daysBetween(from, to) + 1;
  return { from, to, bins, was: { from: addDays(from, -n), to: addDays(from, -1) }, than: 'on the period before' };
}
const SENT = (d: Dispatch) => !['pending', 'cancelled'].includes(d.status), MADE = (b: Production) => ['qc', 'completed'].includes(b.status);

export function Home({ alerts }: { alerts: Alert[] }) {
  const can = useCan();
  const { user, db } = useSession();
  const mats = useAll<Material>('materials', 'materials.view').data, prods = useAll<Product>('products', 'products.view').data;
  const production = useRecent<Production>('production', 'production.view').data, orders = useRecent<Order>('orders', 'orders.view').data;
  const dispatches = useRecent<Dispatch>('dispatches', 'dispatch.view').data, purchases = useRecent<Purchase>('purchases', 'purchases.view').data;
  const outlets = useAll<Outlet>('outlets', 'dispatch.view').data;
  const costs = can('costs.view');
  const [period, setPeriod] = useState('8w'), [cat, setCat] = useState('');
  const [pick, setPick] = useState<{ dim: 'product' | 'customer' | 'time'; key: string } | null>(null);
  const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0);
  const p = useMemo(() => periodOf(period), [period]);

  /* Every figure below is added up from these three lists, so the cards and the charts can never disagree. */
  const facts = useMemo(() => {
    const kind = new Map(prods.map((x) => [x.id, x.category])), row = (date: string, id: string, product: string, customer: string, value: number): Fact => ({ date, value, dims: { product, customer, category: kind.get(id) ?? '' } });
    return {
      sales: orders.filter((o) => o.status !== 'cancelled').flatMap((o) => { const k = o.subtotal ? o.total / o.subtotal : 1; return o.lines.map((l) => row(o.date, l.p, l.name, o.customerName, (l.qty - l.returned) * l.price * k)); }),
      sent: dispatches.filter(SENT).flatMap((d) => d.lines.map((l) => row(d.date, l.p, l.name, d.customerName, l.qty - l.returned - l.damaged))),
      made: production.filter((b) => MADE(b) && b.finishedOn).map((b) => row(b.finishedOn!, b.productId, b.productName, '', b.good)),
    };
  }, [orders, dispatches, production, prods]);
  const bin = pick?.dim === 'time' ? p.bins.find((b) => b.key === pick.key) : undefined;
  /** What is chosen elsewhere applies. A chart never filters itself, so the other bars stay there to choose. */
  const cut = (list: Fact[], own = '', when: { from: string; to: string } = own === 'time' ? p : bin ?? p) => list.filter((f) => inBin(f.date, when) && (!cat || f.dims.category === cat)
    && (!pick || pick.dim === own || pick.dim === 'time' || f.dims[pick.dim] === pick.key || (pick.dim === 'customer' && !f.dims.customer)));
  const choose = (dim: 'product' | 'customer' | 'time') => (key: string) => setPick(pick?.dim === dim && pick.key === key ? null : { dim, key });
  const mark = (dim: string) => (pick?.dim === dim ? pick.key : undefined);
  const delta = (list: Fact[]) => { if (bin) return null; const was = total(cut(list, '', p.was)); return was > 0 ? (total(cut(list)) - was) / was : null; };

  const shelf = prods.filter((x) => (!cat || x.category === cat) && (pick?.dim !== 'product' || x.name === pick.key));
  const raw = mats.filter((m) => m.kind === 'raw'), pack = mats.filter((m) => m.kind === 'pack');
  const wip = production.filter((b) => b.status === 'in_progress'), qc = production.filter((b) => b.status === 'qc');
  const road = dispatches.filter((d) => ['dispatched', 'in_transit'].includes(d.status) && !d.legacy && !d.outlet);
  const money = [
    { key: 'raw', label: 'Raw materials', value: sum(raw, (m) => m.value), to: 'materials', perm: 'materials.view' }, { key: 'pack', label: 'Packaging', value: sum(pack, (m) => m.value), to: 'packaging', perm: 'materials.view' },
    { key: 'wip', label: 'In production', value: sum(wip, (b) => sum(b.lines, (l) => sum(l.lots, (x) => x.qty * x.cost))) + sum(qc, (b) => b.costTotal), to: 'production', perm: 'production.view' },
    { key: 'fin', label: 'Finished stock', value: sum(prods, (x) => x.value), to: 'products', perm: 'products.view' },
    { key: 'road', label: 'On the road', value: sum(road, (d) => sum(d.lines, (l) => sum(l.lots, (x) => x.qty * x.cost))), to: 'dispatch', perm: 'dispatch.view' },
    { key: 'out', label: 'At outlets', value: sum(outlets, (o) => sum(Object.values(o.stock), (x) => sum(x.lots, (l) => l.qty * l.cost))), to: 'outlets', perm: 'dispatch.view' },
  ].map((x, i) => ({ ...x, color: HUES[i] })).filter((x) => can(x.perm));
  const live = orders.filter((o) => o.status !== 'cancelled'), due = (o: Order) => o.total - o.returnsValue - o.paid;
  const sales = cut(facts.sales), sent = cut(facts.sent), made = cut(facts.made);
  const salesBins = binned(cut(facts.sales, 'time'), p.bins), madeBins = binned(cut(facts.made, 'time'), p.bins), sentBins = binned(cut(facts.sent, 'time'), p.bins);
  const top = group(cut(facts.sent, 'product'), 'product', 7), who = group(cut(facts.sent, 'customer'), 'customer', 7);
  const best = group(cut(facts.sales, 'product'), 'product', 7), buyers = group(cut(facts.sales, 'customer'), 'customer', 7);
  const stock = [...shelf].filter((x) => x.qty > 0).map((x) => ({ key: x.name, label: `${x.name} ${x.size}`.trim(), value: x.qty })).sort((a, b) => b.value - a.value);
  const cats = [...new Set(prods.map((x) => x.category))].sort();
  const anyMade = can('production.view'), anySent = can('dispatch.view'), anySales = can('orders.view');
  return (
    <Page title="Overview" about={`Hello, ${user.name.split(' ')[0]}. ${date(p.from)} to ${date(p.to)}`}>
      {db.mode === 'live' && <InstallCard />}
      <div className="slicers" role="group" aria-label="Filters">
        <div className="chips" role="group" aria-label="Period">{PERIODS.map(([id, l]) => <button key={id} type="button" aria-pressed={period === id} onClick={() => { setPeriod(id); if (pick?.dim === 'time') setPick(null); }}>{l}</button>)}</div>
        {cats.length > 1 && <Pick label="Category" value={cat} onChange={(c) => { setCat(c); setPick(null); }} placeholder="All categories" options={cats.map((c) => [c, c])} />}
        {(pick || cat) && <button type="button" className="btn small" onClick={() => { setPick(null); setCat(''); }}><Icon n="filter" size={15} />Clear {pick ? `“${pick.dim === 'time' ? bin?.label : pick.key}”` : 'filters'}</button>}
        <span className="hint">Choose any bar to filter the page.</span>
      </div>
      <div className="kpis">
        {anySales && <Card label="Sales" value={ugx(total(sales))} delta={delta(facts.sales)} sub={delta(facts.sales) === null ? 'orders in this period' : p.than} to="orders" />}
        {anyMade && <Card label="Pieces made" value={num(total(made))} delta={delta(facts.made)} sub={delta(facts.made) === null ? 'in finished batches' : p.than} to="production" />}
        {anySent && <Card label="Pieces sent" value={num(total(sent))} delta={delta(facts.sent)} sub={delta(facts.sent) === null ? 'after returns' : p.than} to="dispatch" />}
        {can('products.view') && <Card label="Pieces in stock now" value={num(sum(shelf, (x) => x.qty))} sub={`${num(sum(shelf, (x) => x.reserved))} reserved for orders`} to="products" />}
        {costs && <Card label="Stock value now" value={ugx(sum(money, (m) => m.value))} sub="at cost, everywhere" to="reports/finished" />}
        {anySales && <Card label="Owed by customers now" value={ugx(sum(live, due))} sub={`${live.filter((o) => due(o) > 0).length} unpaid orders`} to="orders" />}
      </div>
      <div className="canvas">
        {anySales && <Tile span={6} title="Sales" grid={{ cols: ['Period to', 'Sales'], rows: p.bins.map((b, i) => [b.label, ugx(salesBins[i])]) }}>{salesBins.some(Boolean) ? <Columns fmt={ugx} series={[{ name: 'Sales', color: HUES[0] }]} bins={p.bins.map((b, i) => ({ ...b, values: [salesBins[i]] }))} picked={mark('time')} onPick={choose('time')} /> : <Blank>No sales in this period. They appear here with the first order or quick sale.</Blank>}</Tile>}
        {(anyMade || anySent) && <Tile span={6} title="Pieces made and sent" grid={{ cols: ['Period to', 'Made', 'Sent'], rows: p.bins.map((b, i) => [b.label, madeBins[i], sentBins[i]]) }}>{[...madeBins, ...sentBins].some(Boolean) ? <Columns series={[{ name: 'Made', color: HUES[0] }, { name: 'Sent', color: HUES[1] }]} bins={p.bins.map((b, i) => ({ ...b, values: [madeBins[i], sentBins[i]] }))} picked={mark('time')} onPick={choose('time')} /> : <Blank>Nothing made or sent in this period.</Blank>}</Tile>}
        {costs && money.length > 1 && <Tile span={4} title="Where the money is now" grid={sliceGrid('Place', 'Value at cost', money, ugx)}><Donut rows={money} fmt={ugx} middle={short(sum(money, (m) => m.value))} /></Tile>}
        {anySent && <Tile span={4} title="Pieces sent by product" grid={sliceGrid('Product', 'Pieces', group(cut(facts.sent, 'product'), 'product', 200), num)}>{top.length ? <Bars rows={top} picked={mark('product')} onPick={choose('product')} /> : <Blank>Nothing sent in this period.</Blank>}</Tile>}
        {anySent && <Tile span={4} title="Pieces sent by customer" grid={sliceGrid('Customer', 'Pieces', group(cut(facts.sent, 'customer'), 'customer', 200), num)}>{who.length ? <Bars rows={who} picked={mark('customer')} onPick={choose('customer')} /> : <Blank>Nothing sent in this period.</Blank>}</Tile>}
        {anySales && !!best.length && <Tile span={6} title="Sales by product" grid={sliceGrid('Product', 'Sales', group(cut(facts.sales, 'product'), 'product', 200), ugx)}><Bars rows={best} fmt={ugx} picked={mark('product')} onPick={choose('product')} /></Tile>}
        {anySales && !!buyers.length && <Tile span={6} title="Sales by customer" grid={sliceGrid('Customer', 'Sales', group(cut(facts.sales, 'customer'), 'customer', 200), ugx)}><Bars rows={buyers} fmt={ugx} picked={mark('customer')} onPick={choose('customer')} /></Tile>}
        {can('products.view') && <Tile span={6} title="Finished stock now" note={stock.length > 8 ? `The 8 largest of ${stock.length} products in stock` : undefined} grid={sliceGrid('Product', 'Pieces', stock, num)}>{stock.length ? <Bars rows={stock.slice(0, 8)} of={sum(stock, (x) => x.value)} /> : <Blank>No finished stock{cat ? ' in this category' : ' yet'}.</Blank>}</Tile>}
        <Tile span={6} title="Needs attention"><AlertList alerts={alerts} max={7} /></Tile>
        {anyMade && <Tile span={6} title="Recent production" side={<a href="#/production">See all</a>}><Table rows={production.slice(0, 5)} to={(b) => `production/${b.id}`} empty="No batches yet." cols={[{ h: 'Product', c: (b) => b.productName }, { h: 'Batch', c: (b) => b.batchNo ?? b.id }, { h: 'Pieces', num: true, c: (b) => num(b.good || b.qty) }, { h: 'Status', c: (b) => <Status s={b.status} /> }]} /></Tile>}
        {can('purchases.view') && <Tile span={6} title="Recent purchases" side={<a href="#/purchases">See all</a>}><Table rows={purchases.slice(0, 5)} to={(x) => `purchases/${x.id}`} empty="No purchases yet." cols={[{ h: 'Supplier', c: (x) => x.supplierName }, { h: 'Date', c: (x) => date(x.date) }, { h: 'Total', num: true, c: (x) => ugx(x.total) }, { h: 'Status', c: (x) => <Status s={x.lines.some((l) => l.testing) ? 'testing' : x.status} /> }]} /></Tile>}
      </div>
      {db.mode === 'live' && can('settings.edit') && <Launch mats={mats} prods={prods} />}
    </Page>
  );
}
