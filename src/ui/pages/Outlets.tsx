import { useState } from 'react';
import type { Order, Outlet, OutletEvent, Partner, Product } from '../../core/types';
import { date, num, OUTLET_LABEL, today, ugx } from '../../core/format';
import { countOutlet, outletSale, returnFromOutlet, sendToOutlet } from '../../core/flows/outlets';
import { available, balance } from '../../core/flows/sales';
import { Area, Icon, Note, Num, NumField, Page, Pick, PickField, Section, Sheet, Status, Table, Text } from '../kit';
import { useAll, useCan, useCol, useRecent, useRoute, useSession } from '../store';

const HOW: [string, string][] = ['Bus parcel', 'Company vehicle', 'Boda boda', 'Courier', 'By hand'].map((x) => [x, x]);
const PAID: [string, string][] = ['MTN Mobile Money', 'Airtel Money', 'Cash', 'Bank transfer'].map((x) => [x, x]);
const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name);
const useOutletPick = () => useAll<Partner>('customers', 'customers.view').data.filter((c) => c.active).sort(byName).map((c): [string, string] => [c.id, c.name]);
const useProducts = () => useAll<Product>('products', 'products.view').data.filter((p) => p.active).sort(byName);

function SendSheet({ outletId, onClose }: { outletId: string; onClose: () => void }) {
  const { ctx } = useSession();
  const outlets = useOutletPick(), products = useProducts();
  const [v, set] = useState({ outletId, date: today(), method: 'Bus parcel', vehicle: '', driver: '', parcelRef: '', transportCost: 0, remarks: '' });
  const [lines, setLines] = useState([{ p: '', qty: 0 }]);
  const line = (i: number, x: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  return (
    <Sheet wide title="Send goods to an outlet" onClose={onClose} saveLabel="Send goods" done="Sent. The pieces are now on the outlet’s balance" onSave={() => sendToOutlet(ctx, { ...v, lines }).then(() => true)}>
      <p>The goods leave the store but stay ours until the outlet sells them. This is not counted as a sale.</p>
      <div className="form"><PickField label="Outlet" value={v.outletId} onChange={(id) => set({ ...v, outletId: id })} options={outlets} disabled={!!outletId} hint={outletId ? undefined : 'Add new outlets under Contacts'} /><Text label="Date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} max={today()} /></div>
      <div className="lines">{lines.map((l, i) => { const p = products.find((x) => x.id === l.p); return <div className="row three" key={i}><span><Pick label="Product" value={l.p} onChange={(id) => line(i, { p: id })} options={products.map((x) => [x.id, `${x.name} ${x.size}`, x.category])} />{p && <span className={`sub ${l.qty > available(p) ? 'bad-t' : ''}`}>{num(available(p))} free in the store</span>}</span><Num label="Number" value={l.qty} onChange={(qty) => line(i, { qty })} /><button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon n="close" size={16} /></button></div>; })}<button type="button" className="btn quiet" onClick={() => setLines([...lines, { p: '', qty: 0 }])}><Icon n="plus" size={16} />Add another</button></div>
      <div className="form"><PickField label="Sent by" value={v.method} onChange={(method) => set({ ...v, method })} options={HOW} placeholder={null} /><Text label="Parcel or receipt number" value={v.parcelRef} onChange={(parcelRef) => set({ ...v, parcelRef })} /><Text label="Bus, vehicle or number plate" value={v.vehicle} onChange={(vehicle) => set({ ...v, vehicle })} /><Text label="Driver or person carrying it" value={v.driver} onChange={(driver) => set({ ...v, driver })} /><NumField label="Transport cost (UGX)" value={v.transportCost} onChange={(transportCost) => set({ ...v, transportCost })} /><Area label="Remarks" value={v.remarks} onChange={(remarks) => set({ ...v, remarks })} /></div>
    </Sheet>
  );
}

function SoldSheet({ o, onClose }: { o: Outlet; onClose: () => void }) {
  const { ctx } = useSession();
  const products = useProducts();
  const held = Object.entries(o.stock).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const [qty, setQty] = useState<Record<string, number>>({}), [price, setPrice] = useState<Record<string, number>>({});
  const [v, set] = useState({ date: today(), method: 'MTN Mobile Money', ref: '', notes: '' });
  const [paid, setPaid] = useState<number | null>(null);
  const at = (p: string) => price[p] ?? products.find((x) => x.id === p)?.price ?? 0;
  const total = held.reduce((a, [p]) => a + (qty[p] ?? 0) * at(p), 0);
  const free = held.filter(([p]) => qty[p] && !at(p));
  return (
    <Sheet wide title={`What ${o.name} sold`} onClose={onClose} saveLabel="Record sales" done={(r) => `Sales recorded, ${ugx(r.total)}`} onSave={() => outletSale(ctx, { ...v, outletId: o.id, lines: held.filter(([p]) => qty[p]).map(([p]) => ({ p, qty: qty[p], price: at(p) })), paid: paid ?? total })}>
      <Text label="Date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} max={today()} />
      <div style={{ height: 14 }} />
      <div className="table-wrap keep"><table><thead><tr><th>Product</th><th className="num">Holds</th><th className="num">Sold</th><th className="num">Price each</th></tr></thead><tbody>{held.map(([p, s]) => <tr key={p}><td>{s.name}</td><td className="num">{num(s.qty)}</td><td style={{ width: 100 }}><Num label={`${s.name} sold`} value={qty[p] ?? 0} onChange={(n) => setQty({ ...qty, [p]: n })} /></td><td style={{ width: 120 }}><Num label={`${s.name} price`} value={at(p)} onChange={(n) => setPrice({ ...price, [p]: n })} /></td></tr>)}</tbody></table></div>
      {!!free.length && <Note tone="warn">No price for {free.map(([, s]) => s.name).join(', ')}. They would be recorded as given away.</Note>}
      <div className="totals"><div className="big"><span>Total</span><span>{ugx(total)}</span></div></div>
      <div className="form"><NumField label="Paid to us now (UGX)" value={paid ?? total} onChange={setPaid} hint={paid !== null && paid < total ? `${ugx(total - paid)} stays on the outlet’s balance` : 'Paid in full'} /><PickField label="Paid by" value={v.method} onChange={(method) => set({ ...v, method })} options={PAID} placeholder={null} /><Text label="Mobile money or bank reference" value={v.ref} onChange={(ref) => set({ ...v, ref })} /><Area label="Notes" value={v.notes} onChange={(notes) => set({ ...v, notes })} /></div>
    </Sheet>
  );
}

function BackSheet({ o, onClose }: { o: Outlet; onClose: () => void }) {
  const { ctx } = useSession();
  const [good, setGood] = useState<Record<string, number>>({}), [bad, setBad] = useState<Record<string, number>>({});
  const [reason, setReason] = useState(''), [day, setDay] = useState(today());
  return (
    <Sheet wide title={`Goods back from ${o.name}`} onClose={onClose} saveLabel="Record return" done="Return recorded" onSave={() => returnFromOutlet(ctx, { outletId: o.id, date: day, good, damaged: bad, reason }).then(() => true)}>
      <p>Good pieces go back to finished stock. Damaged pieces are written off.</p>
      <div className="table-wrap keep"><table><thead><tr><th>Product</th><th className="num">Holds</th><th className="num">Back, good</th><th className="num">Back, damaged</th></tr></thead><tbody>{Object.entries(o.stock).map(([p, s]) => <tr key={p}><td>{s.name}</td><td className="num">{num(s.qty)}</td><td style={{ width: 110 }}><Num label={`${s.name} good`} value={good[p] ?? 0} onChange={(n) => setGood({ ...good, [p]: n })} /></td><td style={{ width: 110 }}><Num label={`${s.name} damaged`} value={bad[p] ?? 0} onChange={(n) => setBad({ ...bad, [p]: n })} /></td></tr>)}</tbody></table></div>
      <div style={{ height: 16 }} /><div className="form"><Text label="Date" type="date" value={day} onChange={setDay} max={today()} /><Area label="Reason" value={reason} onChange={setReason} hint="Required" /></div>
    </Sheet>
  );
}

function CountSheet({ o, onClose }: { o?: Outlet; onClose: () => void }) {
  const { ctx } = useSession();
  const all = useAll<Outlet>('outlets', 'dispatch.view').data, outlets = useOutletPick(), products = useProducts();
  const [id, setId] = useState(o?.id ?? ''), [day, setDay] = useState(today()), [reason, setReason] = useState('');
  const [n, setN] = useState<Record<string, number>>({}), [extra, setExtra] = useState<string[]>([]);
  const stock = (o ?? all.find((x) => x.id === id))?.stock ?? {};
  const rows = [...Object.keys(stock), ...extra.filter((p) => !stock[p])];
  const name = (p: string) => { const x = products.find((y) => y.id === p); return stock[p]?.name ?? (x ? `${x.name} ${x.size}`.trim() : p); };
  return (
    <Sheet wide title={o ? `Count ${o.name}` : 'Count an outlet'} onClose={onClose} saveLabel="Save count" done="Count saved" onSave={() => countOutlet(ctx, { outletId: id, date: day, counted: Object.fromEntries(rows.map((p) => [p, n[p] ?? stock[p]?.qty ?? 0])), reason }).then(() => true)}>
      <p>Enter what is on the outlet’s shelf now. For a new outlet, this is how you enter goods sent before the system was in use. The store’s own stock does not change.</p>
      <div className="form"><PickField label="Outlet" value={id} onChange={(x) => { setId(x); setN({}); setExtra([]); }} options={outlets} disabled={!!o} /><Text label="Date" type="date" value={day} onChange={setDay} max={today()} /></div>
      {!!rows.length && <div className="table-wrap keep"><table><thead><tr><th>Product</th><th className="num">System says</th><th className="num">Counted</th></tr></thead><tbody>{rows.map((p) => <tr key={p}><td>{name(p)}</td><td className="num">{num(stock[p]?.qty ?? 0)}</td><td style={{ width: 120 }}><Num label={`${name(p)} counted`} value={n[p] ?? stock[p]?.qty ?? 0} onChange={(x) => setN({ ...n, [p]: x })} /></td></tr>)}</tbody></table></div>}
      <div style={{ height: 12 }} /><PickField label="Add a product to the count" value="" onChange={(p) => p && !rows.includes(p) && setExtra([...extra, p])} options={products.filter((x) => !rows.includes(x.id)).map((x) => [x.id, `${x.name} ${x.size}`, x.category])} />
      <div style={{ height: 12 }} /><Area label="Who counted, and why" value={reason} onChange={setReason} hint="Required" />
    </Sheet>
  );
}

function Detail({ o }: { o: Outlet }) {
  const can = useCan();
  const [sheet, setSheet] = useState('');
  const products = useProducts();
  const events = useCol<OutletEvent>('outletEvents', { where: [['outletId', '==', o.id]] }).data.sort((a, b) => b.id.localeCompare(a.id));
  const orders = useRecent<Order>('orders', 'orders.view').data.filter((x) => x.customerId === o.id && x.status !== 'cancelled');
  const rows = Object.entries(o.stock).map(([id, s]) => ({ id, ...s, price: products.find((p) => p.id === id)?.price ?? 0 })).sort(byName);
  const last = events.find((e) => e.type === 'SOLD'), close = () => setSheet('');
  return (
    <Page title={o.name} about="Our goods on this outlet’s shelf" back="outlets" actions={<>
      {can('sales.quick') && o.qty > 0 && <button className="btn primary" onClick={() => setSheet('sold')}>Record sales</button>}
      {can('dispatch.approve') && <button className="btn" onClick={() => setSheet('send')}>Send goods</button>}
      {can('dispatch.edit') && o.qty > 0 && <button className="btn" onClick={() => setSheet('back')}>Goods came back</button>}
      {can('stock.approve') && <button className="btn quiet" onClick={() => setSheet('count')}>Count</button>}
    </>}>
      <div className="figures"><div><span>Pieces held</span><b>{num(o.qty)}</b></div><div><span>Worth at our prices</span><b>{ugx(rows.reduce((a, r) => a + r.qty * r.price, 0))}</b>{rows.some((r) => !r.price) && <small>some products have no price</small>}</div>{can('orders.view') && <div><span>Owes us</span><b>{ugx(orders.reduce((a, x) => a + balance(x), 0))}</b><small>for goods already sold</small></div>}<div><span>Last sale reported</span><b>{last ? date(last.date) : 'None yet'}</b></div></div>
      <Section title="On the shelf"><Table rows={rows} empty="This outlet holds nothing of ours." foot={['Total', num(o.qty)]} cols={[{ h: 'Product', c: (r) => r.name }, { h: 'Pieces', num: true, c: (r) => num(r.qty) }, { h: 'Batches', c: (r) => r.lots.map((l) => `${l.no} (${num(l.qty)})`).join(', ') }, { h: 'Price', num: true, c: (r) => (r.price ? ugx(r.price) : 'Not set') }]} /></Section>
      <Section title="History"><Table rows={events} empty="Nothing yet." cols={[{ h: 'Date', c: (e) => <>{date(e.date)}<span className="sub">{e.createdByName}</span></> }, { h: 'What happened', c: (e) => <>{OUTLET_LABEL[e.type]}<span className="sub">{e.lines.map((l) => `${l.d > 0 ? '+' : ''}${num(l.d)} ${l.name}`).join(', ')}</span></> }, { h: 'Held after', num: true, c: (e) => num(e.bal) }, { h: 'Record', c: (e) => (e.type === 'SENT' ? <a href={`#/dispatch/${e.ref}`}>{e.ref}</a> : ['SOLD', 'UNDONE'].includes(e.type) && can('orders.view') ? <a href={`#/orders/${e.ref}`}>{e.ref}</a> : e.ref) }, { h: 'Note', c: (e) => e.note }]} /></Section>
      {can('orders.view') && !!orders.length && <Section title="Sales and payments"><Table rows={orders} to={(x) => `orders/${x.id}`} cols={[{ h: 'Sale', c: (x) => x.id }, { h: 'Date', c: (x) => date(x.date) }, { h: 'Total', num: true, c: (x) => ugx(x.total - x.returnsValue) }, { h: 'Balance', num: true, c: (x) => ugx(balance(x)) }, { h: 'Status', c: (x) => <Status s={x.status} label={x.outlet && x.returnsValue ? 'Undone' : undefined} /> }]} /></Section>}
      {sheet === 'sold' && <SoldSheet o={o} onClose={close} />}{sheet === 'send' && <SendSheet outletId={o.id} onClose={close} />}{sheet === 'back' && <BackSheet o={o} onClose={close} />}{sheet === 'count' && <CountSheet o={o} onClose={close} />}
    </Page>
  );
}

export default function Outlets() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useAll<Outlet>('outlets', 'dispatch.view');
  const [sheet, setSheet] = useState('');
  if (id) { const o = data.find((x) => x.id === id); return o ? <Detail key={id} o={o} /> : <Page title={loading ? 'Loading' : 'Outlet not found'} back="outlets">{null}</Page>; }
  return (
    <Page title="Outlets" about="Goods other people hold and sell for us. They count as sold only when the outlet reports the sale." actions={<>{can('stock.approve') && <button className="btn" onClick={() => setSheet('count')}>Count an outlet</button>}{can('dispatch.approve') && <button className="btn primary" onClick={() => setSheet('send')}>Send goods to an outlet</button>}</>}>
      <Section><Table rows={[...data].sort(byName)} loading={loading} to={(o) => `outlets/${o.id}`} empty={error ?? 'No outlet holds our goods yet. Send goods to one, or count what it already has.'} cols={[{ h: 'Outlet', c: (o) => o.name }, { h: 'Pieces held', num: true, c: (o) => num(o.qty) }, { h: 'Products', num: true, c: (o) => Object.keys(o.stock).length }, { h: 'Last change', c: (o) => <>{o.updatedByName}</> }]} /></Section>
      {sheet === 'send' && <SendSheet outletId="" onClose={() => setSheet('')} />}{sheet === 'count' && <CountSheet onClose={() => setSheet('')} />}
    </Page>
  );
}
