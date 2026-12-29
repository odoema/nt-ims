import { useEffect, useMemo, useState } from 'react';
import { REPORTS, runReport, type Filters, type Report, type ReportData } from '../../core/reports';
import { reportPdf, reportXlsx, save, show } from '../../core/files';
import { addDays, date, num, today, ugx } from '../../core/format';
import type { Partner, Product } from '../../core/types';
import type { Query } from '../../core/db';
import { Note, Page, PickField, Section, Search, Text } from '../kit';
import { toast, useAction, useAll, useCan, useRoute, useSession } from '../store';

const EMPTY: ReportData = { materials: [], products: [], journals: [], production: [], formulas: [], orders: [], payments: [], dispatches: [], purchases: [], intakes: [], customers: [], suppliers: [], audit: [], outlets: [], outletEvents: [] };
const DATED = ['journals', 'orders', 'payments', 'dispatches', 'purchases', 'intakes', 'outletEvents'];
/** Business dates decide what is read, so a year of history is never pulled in to show one week. */
const queryFor = (r: Report, col: string, f: Filters): Query => (r.dated && DATED.includes(col) ? { where: [['date', '>=', f.from], ['date', '<=', f.to]], orderBy: ['date', 'desc'] } : {});

function View({ r }: { r: Report }) {
  const { db } = useSession();
  const can = useCan();
  const { run, busy, error } = useAction();
  const products = useAll<Product>('products', 'products.view').data, customers = useAll<Partner>('customers', 'customers.view').data, suppliers = useAll<Partner>('suppliers', 'suppliers.view').data;
  const [f, set] = useState<Filters>({ from: addDays(today(), -30), to: today(), product: '', batch: '', customer: '', supplier: '', search: '', group: r.id === 'summary' ? 'week' : 'day' });
  const [data, setData] = useState<ReportData | null>(null);
  const [fault, setFault] = useState('');
  const up = (p: Partial<Filters>) => set({ ...f, ...p });
  useEffect(() => {
    let on = true; setData(null); setFault('');
    Promise.all(r.needs.map((c) => db.list(c, queryFor(r, c, f)))).then((x) => on && setData({ ...EMPTY, ...Object.fromEntries(r.needs.map((c, i) => [c, x[i]])) })).catch((e) => on && setFault(e.code === 'permission-denied' ? 'Your account cannot read everything this report needs.' : e.message));
    return () => { on = false; };
  }, [db, r, r.dated ? f.from : '', r.dated ? f.to : '']); // eslint-disable-line
  const rows = useMemo(() => (data ? runReport(r, data, f) : []), [data, f, r]);
  const [cut, setCut] = useState(200);
  const note = r.dated ? `${date(f.from)} to ${date(f.to)}` : `As at ${date(today())}`;
  const name = `${r.title} ${r.dated ? `${f.from} to ${f.to}` : today()}`;
  const has = (k: keyof Filters) => r.filters.includes(k);
  const quick: [string, string, string][] = [['Today', today(), today()], ['7 days', addDays(today(), -6), today()], ['This month', `${today().slice(0, 7)}-01`, today()], ['This year', `${today().slice(0, 4)}-01-01`, today()]];
  const drive = async (kind: 'xlsx' | 'pdf') => { const m = await import('../../core/firebase'); const link = await m.saveToDrive(kind === 'pdf' ? await reportPdf(r.title, note, r.columns, rows) : await reportXlsx(r.title, note, r.columns, rows), `${name}.${kind}`); toast('Saved in the NT-IMS folder in your Google Drive'); return link; };
  return (
    <Page title={r.title} about={r.about} back="reports" actions={<><button className="btn" disabled={busy || !rows.length} onClick={() => run(async () => save(await reportXlsx(r.title, note, r.columns, rows), `${name}.xlsx`), 'Excel file ready')}>Excel</button><button className="btn" disabled={busy || !rows.length} onClick={() => run(async () => save(await reportPdf(r.title, note, r.columns, rows), `${name}.pdf`), 'PDF ready')}>PDF</button>{db.mode === 'live' && <button className="btn" disabled={busy || !rows.length} onClick={() => run(() => drive('xlsx'))}>Save to Google Drive</button>}</>}>
      {(error || fault) && <><Note tone="bad">{error || fault}</Note><div style={{ height: 14 }} /></>}
      <Section><div className="pad" style={{ paddingTop: 16 }}><div className="form three">
        {r.dated && <><Text label="From" type="date" value={f.from} onChange={(from) => from && up({ from })} /><Text label="To" type="date" value={f.to} onChange={(to) => to && up({ to })} /></>}
        {has('group') && <PickField label="Group by" value={f.group} onChange={(g) => up({ group: g as Filters['group'] })} placeholder={null} options={[['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']]} />}
        {has('product') && can('products.view') && <PickField label="Product" value={f.product} onChange={(product) => up({ product })} placeholder="All products" options={products.map((p) => [p.id, `${p.name} ${p.size}`])} />}
        {has('customer') && <PickField label="Customer" value={f.customer} onChange={(customer) => up({ customer })} placeholder="All customers" options={customers.map((p) => [p.id, p.name])} />}
        {has('supplier') && <PickField label="Supplier" value={f.supplier} onChange={(supplier) => up({ supplier })} placeholder="All suppliers" options={suppliers.map((p) => [p.id, p.name])} />}
        {has('batch') && <Text label="Batch or lot" value={f.batch} onChange={(batch) => up({ batch })} placeholder="Any" />}</div>
        <div className="actions" style={{ marginTop: 12 }}>{r.dated && quick.map(([l, from, to]) => <button key={l} className="btn small" onClick={() => up({ from, to })}>{l}</button>)}<Search value={f.search} onChange={(search) => up({ search })} placeholder="Search in this report" /></div></div></Section>
      <Section title={data ? `${num(rows.length)} ${rows.length === 1 ? 'row' : 'rows'}` : 'Loading'}>
        {data && !rows.length && <p>Nothing matches. Try a wider date range or fewer filters.</p>}
        {!!rows.length && <div className="table-wrap keep" tabIndex={0} role="region" aria-label={r.title}><table><thead><tr>{r.columns.map((c) => <th key={c.h} className={c.t && c.t !== 'date' ? 'num' : ''}>{c.h}</th>)}</tr></thead><tbody>{rows.slice(0, cut).map((x, i) => <tr key={i}>{x.map((v, k) => <td key={k} className={r.columns[k].t && r.columns[k].t !== 'date' ? 'num' : ''} style={r.columns[k].t ? { whiteSpace: 'nowrap' } : { minWidth: Math.min(240, (r.columns[k].w ?? 14) * 8.5) }}>{show(v, r.columns[k].t)}</td>)}</tr>)}</tbody>
          {r.columns.some((c) => c.total) && <tfoot><tr>{r.columns.map((c, i) => <td key={c.h} className={c.t && c.t !== 'date' ? 'num' : ''}>{c.total ? (c.t === 'ugx' ? ugx : num)(rows.reduce((a, x) => a + +x[i], 0)) : i === 0 ? 'Total' : ''}</td>)}</tr></tfoot>}</table>{rows.length > cut && <button className="btn quiet wide" onClick={() => setCut(cut + 500)}>Show more ({rows.length - cut} left)</button>}</div>}
      </Section>
    </Page>
  );
}

const GROUPS: [string, string[]][] = [['Stock', ['raw', 'pack', 'finished', 'movement', 'expiry', 'losses']], ['Production and quality', ['production', 'usage', 'costing', 'formulas', 'quality', 'intake']], ['Sales and dispatch', ['sales', 'dispatch', 'outlets', 'outletmoves', 'payments', 'balances']], ['Money and management', ['summary', 'profit', 'orderprofit', 'purchases']]];
export default function Reports() {
  const [, id] = useRoute();
  const can = useCan();
  const ok = (r?: Report) => r && (!r.perm || can(r.perm));
  const r = REPORTS.find((x) => x.id === id);
  if (r && ok(r)) return <View key={r.id} r={r} />;
  return <Page title="Reports" about="Filter any report, then download it as Excel or PDF, or save it to Google Drive.">{GROUPS.map(([g, ids]) => { const list = ids.map((i) => REPORTS.find((x) => x.id === i)!).filter(ok); return list.length ? <Section key={g} title={g}><div className="reports">{list.map((x) => <a key={x.id} href={`#/reports/${x.id}`}><b>{x.title}</b><span>{x.about}</span></a>)}</div></Section> : null; })}</Page>;
}
