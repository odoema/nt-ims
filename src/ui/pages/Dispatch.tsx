import { useEffect, useState } from 'react';
import type { Dispatch as D, Order, Partner, Product } from '../../core/types';
import { date, num, today, ugx } from '../../core/format';
import { attachPhoto, cancelDispatch, deliverDispatch, prepareDispatch, recordPastDispatch, returnDispatch, sendDispatch, updateDispatch } from '../../core/flows/sales';
import { deliveryNotePdf, save, shrinkPhoto } from '../../core/files';
import { Area, AskReason, Facts, Icon, match, Note, Num, NumField, Page, Pick, PickField, Search, Section, Sheet, SignaturePad, Status, Steps, Table, Tabs, Text } from '../kit';
import { Insights } from '../charts';
import { go, toast, useAction, useAll, useCan, useCompany, useRecent, useRoute, useSession } from '../store';

const HOW: [string, string][] = ['Bus parcel', 'Company vehicle', 'Boda boda', 'Courier', 'Collected by customer', 'By hand'].map((x) => [x, x]);

export function PrepareSheet({ o, onClose }: { o: Order; onClose: () => void }) {
  const { ctx } = useSession();
  const customer = useAll<Partner>('customers', 'customers.view').data.find((c) => c.id === o.customerId);
  const left = o.lines.filter((l) => l.qty - l.dispatched - l.preparing > 0);
  const [qty, setQty] = useState<Record<string, number>>(Object.fromEntries(left.map((l) => [l.p, l.qty - l.dispatched - l.preparing])));
  const [v, set] = useState({ destination: o.destination ?? '', method: 'Bus parcel', vehicle: '', driver: '', phone: '', recipient: '', remarks: '', date: today() });
  return (
    <Sheet wide title={`Prepare goods for ${o.customerName}`} onClose={onClose} saveLabel="Save dispatch" done="Dispatch prepared. It now needs authorizing" onSave={async () => { go(`dispatch/${await prepareDispatch(ctx, o.id, { ...v, phone: v.phone || customer?.phone || '', lines: Object.entries(qty).map(([p, n]) => ({ p, qty: n })) })}`); return true; }}>
      <p>Stock goes down when someone authorizes the goods to leave.</p>
      <div className="lines">{left.map((l) => <div className="row three" key={l.p}><span>{l.name}<span className="sub">{num(l.qty - l.dispatched - l.preparing)} left to send</span></span><Num label={`${l.name} to send`} value={qty[l.p]} onChange={(n) => setQty({ ...qty, [l.p]: n })} /><span /></div>)}</div>
      <div className="form"><Text label="Destination" value={v.destination} onChange={(destination) => set({ ...v, destination })} /><Text label="Date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} /><PickField label="Sent by" value={v.method} onChange={(method) => set({ ...v, method })} options={HOW} placeholder={null} /><Text label="Bus, vehicle or number plate" value={v.vehicle} onChange={(vehicle) => set({ ...v, vehicle })} /><Text label="Driver or person carrying it" value={v.driver} onChange={(driver) => set({ ...v, driver })} /><Text label="Recipient’s phone" type="tel" value={v.phone} onChange={(phone) => set({ ...v, phone })} placeholder={customer?.phone} /><Text label="Who will receive it" value={v.recipient} onChange={(recipient) => set({ ...v, recipient })} wide /><Area label="Remarks" value={v.remarks} onChange={(remarks) => set({ ...v, remarks })} /></div>
    </Sheet>
  );
}

function PastSheet({ onClose }: { onClose: () => void }) {
  const { ctx } = useSession();
  const customers = useAll<Partner>('customers', 'customers.view').data, products = useAll<Product>('products', 'products.view').data.sort((a, b) => a.name.localeCompare(b.name));
  const [v, set] = useState({ date: today(), customerId: '', destination: '', method: 'Bus parcel', signedBy: '', remarks: '' });
  const [lines, setLines] = useState([{ p: '', qty: 0 }]);
  const line = (i: number, x: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  return (
    <Sheet wide title="Copy an entry from the dispatch book" onClose={onClose} saveLabel="Save past dispatch" done="Past dispatch saved" onSave={async () => { go(`dispatch/${await recordPastDispatch(ctx, { ...v, lines })}`); return true; }}>
      <Note>For goods that left before the system was in use. Today’s stock does not change.</Note>
      <div className="form"><Text label="Date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} max={today()} /><PickField label="Customer or outlet" value={v.customerId} onChange={(id) => set({ ...v, customerId: id, destination: customers.find((c) => c.id === id)?.address ?? '' })} options={customers.map((c) => [c.id, c.name])} /><Text label="Destination" value={v.destination} onChange={(destination) => set({ ...v, destination })} /><Text label="Signed by" value={v.signedBy} onChange={(signedBy) => set({ ...v, signedBy })} /></div>
      <div className="lines">{lines.map((l, i) => <div className="row three" key={i}><Pick label="Product" value={l.p} onChange={(p) => line(i, { p })} options={products.map((x) => [x.id, `${x.name} ${x.size}`, x.category])} /><Num label="Number" value={l.qty} onChange={(qty) => line(i, { qty })} /><button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon n="close" size={16} /></button></div>)}<button type="button" className="btn quiet" onClick={() => setLines([...lines, { p: '', qty: 0 }])}><Icon n="plus" size={16} />Add another</button></div>
      <div className="form"><Area label="Remarks" value={v.remarks} onChange={(remarks) => set({ ...v, remarks })} /></div>
    </Sheet>
  );
}

function DeliverSheet({ d, onClose }: { d: D; onClose: () => void }) {
  const { ctx } = useSession();
  const [v, set] = useState({ recipient: d.recipient ?? '', date: today(), remarks: '' });
  const [n, setN] = useState<Record<string, number>>(Object.fromEntries(d.lines.map((l) => [l.p, l.qty - l.returned - l.damaged])));
  const [signature, setSig] = useState('');
  return (
    <Sheet title="Confirm delivery" onClose={onClose} saveLabel="Confirm delivery" done="Delivery confirmed" onSave={async () => { await deliverDispatch(ctx, d.id, { ...v, delivered: n }); if (signature) await attachPhoto(ctx, d.id, `Signature of ${v.recipient}`, signature); return true; }}>
      <div className="form"><Text label="Received by" value={v.recipient} onChange={(recipient) => set({ ...v, recipient })} required /><Text label="Date" type="date" value={v.date} onChange={(x) => set({ ...v, date: x })} max={today()} /></div><h3>Pieces received</h3>
      <div className="lines">{d.lines.map((l) => <div className="row three" key={l.p}><span>{l.name}<span className="sub">{num(l.qty)} sent</span></span><Num label={`${l.name} received`} value={n[l.p]} onChange={(x) => setN({ ...n, [l.p]: x })} /><span /></div>)}</div>
      <div className="form"><Area label="Remarks" value={v.remarks} onChange={(remarks) => set({ ...v, remarks })} hint="Required if anything was missing" /></div>
      <h3>Signature, if they are with you</h3>{signature ? <><img src={signature} alt="Signature" width="220" /><button type="button" className="btn quiet" onClick={() => setSig('')}>Sign again</button></> : <SignaturePad onSave={setSig} />}
    </Sheet>
  );
}
function ReturnSheet({ d, onClose }: { d: D; onClose: () => void }) {
  const { ctx } = useSession();
  const [good, setGood] = useState<Record<string, number>>({}), [bad, setBad] = useState<Record<string, number>>({});
  const [reason, setReason] = useState(''), [day, setDay] = useState(today());
  return (
    <Sheet wide title="Record returned goods" onClose={onClose} saveLabel="Record return" done="Return recorded and the customer credited" onSave={() => returnDispatch(ctx, d.id, { good, damaged: bad, reason, date: day }).then(() => true)}>
      <p>Good pieces go back to stock in their own batch. Damaged pieces are written off. The customer’s balance goes down by both.</p>
      <div className="table-wrap keep"><table><thead><tr><th>Product</th><th className="num">Sent</th><th className="num">Back, good</th><th className="num">Back, damaged</th></tr></thead><tbody>{d.lines.map((l) => <tr key={l.p}><td>{l.name}</td><td className="num">{num(l.qty - l.returned - l.damaged)}</td><td style={{ width: 110 }}><Num label={`${l.name} good`} value={good[l.p] ?? 0} onChange={(x) => setGood({ ...good, [l.p]: x })} /></td><td style={{ width: 110 }}><Num label={`${l.name} damaged`} value={bad[l.p] ?? 0} onChange={(x) => setBad({ ...bad, [l.p]: x })} /></td></tr>)}</tbody></table></div>
      <div style={{ height: 16 }} /><div className="form"><Text label="Date" type="date" value={day} onChange={setDay} max={today()} /><Area label="Reason" value={reason} onChange={setReason} hint="Required" /></div>
    </Sheet>
  );
}
function TransportSheet({ d, onClose }: { d: D; onClose: () => void }) {
  const { ctx } = useSession();
  const [v, set] = useState({ parcelRef: d.parcelRef ?? '', vehicle: d.vehicle ?? '', driver: d.driver ?? '', phone: d.phone ?? '', transportCost: d.transportCost ?? 0, inTransit: d.status === 'dispatched' });
  return <Sheet title="Transport details" onClose={onClose} done="Transport details saved" onSave={() => updateDispatch(ctx, d.id, v).then(() => true)}><div className="form"><Text label="Parcel or receipt number" value={v.parcelRef} onChange={(parcelRef) => set({ ...v, parcelRef })} /><Text label="Bus, vehicle or number plate" value={v.vehicle} onChange={(vehicle) => set({ ...v, vehicle })} /><Text label="Driver or person carrying it" value={v.driver} onChange={(driver) => set({ ...v, driver })} /><Text label="Recipient’s phone" type="tel" value={v.phone} onChange={(phone) => set({ ...v, phone })} /><NumField label="Transport cost (UGX)" value={v.transportCost} onChange={(transportCost) => set({ ...v, transportCost })} />{d.status === 'dispatched' && <label className="check wide"><input type="checkbox" checked={v.inTransit} onChange={(e) => set({ ...v, inTransit: e.target.checked })} /><span>The goods are on the way</span></label>}</div></Sheet>;
}

function Photo({ p, onLoad }: { p: { id: string; kind: string }; onLoad: (id: string, data: string) => void }) {
  const { db } = useSession();
  const [src, setSrc] = useState('');
  useEffect(() => { let on = true; db.get(`attachments/${p.id}`).then((a) => { if (on && a) { setSrc(a.data); onLoad(p.id, a.data); } }).catch(() => {}); return () => { on = false; }; }, [db, p.id]); // eslint-disable-line
  const [big, setBig] = useState(false);
  return <figure>{src ? <img src={src} alt={p.kind} onClick={() => setBig(true)} /> : <div className="loading">Loading</div>}<figcaption>{p.kind}</figcaption>{big && <Sheet wide title={p.kind} onClose={() => setBig(false)}><img src={src} alt={p.kind} style={{ width: '100%' }} /></Sheet>}</figure>;
}

function Detail({ d }: { d: D }) {
  const { ctx } = useSession();
  const can = useCan();
  const co = useCompany();
  const customer = useAll<Partner>('customers', 'customers.view').data.find((c) => c.id === d.customerId);
  const [sheet, setSheet] = useState('');
  const [kind, setKind] = useState('Transport receipt');
  const [images, setImages] = useState<Record<string, string>>({});
  const { run, busy, error } = useAction();
  const close = () => setSheet('');
  const moving = ['dispatched', 'in_transit', 'partially_delivered'].includes(d.status);
  const at = { pending: 1, dispatched: 2, in_transit: 2, partially_delivered: 3, delivered: 4, returned: 3, cancelled: 1 }[d.status];
  const phone = (d.phone || customer?.phone || '').replace(/\D/g, '').replace(/^0/, '256');
  const message = [`Hello ${d.recipient || d.customerName}, your goods from ${co?.name || 'Nile Tropical Industries Ltd'} were sent on ${date(d.date)}.`, '', ...d.lines.map((l) => `${num(l.qty)} x ${l.name}`), '', `To: ${d.destination}`, ...(d.method ? [`Sent by: ${[d.method, d.driver, d.vehicle].filter(Boolean).join(', ')}`] : []), ...(d.parcelRef ? [`Parcel receipt: ${d.parcelRef}`] : []), `Our reference: ${d.id}`, '', 'Please confirm when you receive them.'].join('\n');
  const photo = async (f?: File) => { if (f) await run(async () => attachPhoto(ctx, d.id, kind, await shrinkPhoto(f)), 'Photo saved'); };
  const share = () => run(async () => {
    const files = await Promise.all(Object.entries(images).map(async ([id, src]) => new File([await (await fetch(src)).blob()], `${id}.jpg`, { type: 'image/jpeg' })));
    if (files.length && navigator.canShare?.({ files })) { try { await navigator.share({ files, text: message }); } catch (e: any) { if (e.name !== 'AbortError') throw e; } }
    else { open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener'); if (files.length) toast('This device can only share the text. Add the receipt photo in WhatsApp.'); }
  });
  return (
    <Page title={`${d.customerName}, ${d.destination}`} about={`${d.id}, ${date(d.date)}`} back="dispatch" actions={<>
      {d.status === 'pending' && can('dispatch.approve') && <button className="btn primary" disabled={busy} onClick={() => setSheet('send')}>Authorize goods to leave</button>}
      {moving && can('dispatch.edit') && <button className="btn primary" onClick={() => setSheet('deliver')}>Confirm delivery</button>}
      {!['pending', 'cancelled'].includes(d.status) && <button className="btn" onClick={share}>Tell customer on WhatsApp</button>}
      <button className="btn" disabled={busy} onClick={() => run(async () => save(await deliveryNotePdf(co, d), `Delivery note ${d.id}.pdf`))}>Delivery note</button>
      {(d.status === 'dispatched' || d.status === 'in_transit') && can('dispatch.edit') && <button className="btn" onClick={() => setSheet('transport')}>Transport details</button>}
      {!d.legacy && !d.outlet && !['pending', 'cancelled', 'returned'].includes(d.status) && can('dispatch.edit') && <button className="btn quiet" onClick={() => setSheet('return')}>Goods returned</button>}
      {(d.status === 'pending' || (d.legacy && d.status !== 'cancelled')) && can('dispatch.edit') && <button className="btn quiet" onClick={() => setSheet('cancel')}>Cancel</button>}
    </>}>
      {error && <><Note tone="bad">{error}</Note><div style={{ height: 14 }} /></>}{d.outlet && <><Note>These goods are at an outlet to be sold. <a href={`#/outlets/${d.customerId}`}>Record sales and returns there</a>.</Note><div style={{ height: 16 }} /></>}{d.legacy && <><Note>Copied from the paper dispatch book. It did not change stock.</Note><div style={{ height: 16 }} /></>}
      <Steps steps={['Prepared', 'Authorize', 'On the way', 'Delivered']} at={at} stopped={d.status === 'cancelled' ? 'Cancelled' : d.status === 'returned' ? 'Returned' : undefined} />
      <Section title="Goods"><Table rows={d.lines.map((l) => ({ ...l, id: l.p }))} foot={['Total', num(d.lines.reduce((a, l) => a + l.qty, 0))]} cols={[{ h: 'Product', c: (l) => l.name }, { h: 'Number', num: true, c: (l) => num(l.qty) }, { h: 'Batches', c: (l) => l.lots.map((b, i) => <span key={b.id}>{i ? ', ' : ''}{can('production.view') && b.id.startsWith('BN-') ? <a href={`#/trace/${b.id}`}>{b.no}</a> : b.no} ({num(b.qty)})</span>) }, { h: 'Received', num: true, c: (l) => (l.delivered ? num(l.delivered) : '') }, { h: 'Returned', num: true, c: (l) => (l.returned + l.damaged ? `${num(l.returned)} good, ${num(l.damaged)} damaged` : '') }]} /></Section>
      <div className="cols"><Section title="Receipts and proof of delivery" side={can('dispatch.edit') && d.status !== 'cancelled' && <div className="actions"><Pick label="Photo of" value={kind} onChange={setKind} placeholder={null} options={['Transport receipt', 'Packed goods', 'Label on the box', 'Proof of delivery'].map((x) => [x, x])} /><label className="btn small"><Icon n="camera" size={18} />{busy ? 'Saving' : 'Add photo'}<input className="sr" type="file" accept="image/*" disabled={busy} onChange={(e) => { photo(e.target.files?.[0]); e.target.value = ''; }} /></label></div>}>
        {d.photos.length ? <div className="photos">{d.photos.map((p) => <Photo key={p.id} p={p} onLoad={(id, data) => setImages((m) => ({ ...m, [id]: data }))} />)}</div> : <p>No photos yet. Take one of the bus receipt so the customer can collect the parcel.</p>}</Section>
        <Section title="Details"><Facts items={[['Status', <Status s={d.status} />], ['Order', d.orderId && (can('orders.view') ? <a href={`#/orders/${d.orderId}`}>{d.orderId}</a> : d.orderId)], ['Sent by', d.method], ['Vehicle', d.vehicle], ['Carried by', d.driver], ['Parcel receipt', d.parcelRef], ['Phone', d.phone], ['Transport cost', d.transportCost ? ugx(d.transportCost) : ''], ['Prepared by', d.createdByName], ['Authorized by', d.authorizedBy], ['Signed by', d.signedBy], ['Received by', d.recipient], ['Delivered on', date(d.deliveredOn)], ['Remarks', d.remarks]]} /></Section></div>
      {sheet === 'send' && <Sheet title="Authorize goods to leave" onClose={close} saveLabel="Authorize" done="Authorized. Stock has gone down" onSave={() => sendDispatch(ctx, d.id).then(() => true)}><p>Count the goods first. Stock goes down now, taking the batches that expire soonest. Your name is recorded.</p>{d.lines.map((l) => <p key={l.p}><b>{num(l.qty)}</b> × {l.name}</p>)}{d.lines.some((l) => l.price) && <p>Value {ugx(d.lines.reduce((a, l) => a + l.qty * l.price, 0))}</p>}</Sheet>}
      {sheet === 'deliver' && <DeliverSheet d={d} onClose={close} />}{sheet === 'return' && <ReturnSheet d={d} onClose={close} />}{sheet === 'transport' && <TransportSheet d={d} onClose={close} />}
      {sheet === 'cancel' && <AskReason title="Cancel this dispatch" about="It stays on record as cancelled." saveLabel="Cancel dispatch" done="Dispatch cancelled" onClose={close} onSave={(r) => cancelDispatch(ctx, d.id, r).then(() => true)} />}
    </Page>
  );
}

function StartSheet({ onClose }: { onClose: () => void }) {
  const orders = useRecent<Order>('orders', 'orders.view').data.filter((o) => ['pending', 'part_dispatched'].includes(o.status) && o.lines.some((l) => l.qty - l.dispatched - l.preparing > 0));
  const [id, setId] = useState('');
  const o = orders.find((x) => x.id === id);
  if (o) return <PrepareSheet o={o} onClose={onClose} />;
  return <Sheet title="Which order is going out?" onClose={onClose}><Table rows={orders} empty="No orders are waiting. Create the order first, then prepare its dispatch." cols={[{ h: 'Customer', c: (x) => <>{x.customerName}<span className="sub">{x.lines.map((l) => `${num(l.qty - l.dispatched - l.preparing)} ${l.name}`).join(', ')}</span></> }, { h: 'Order', c: (x) => x.id }, { h: 'Choose', c: (x) => <button type="button" className="btn small" onClick={() => setId(x.id)}>Prepare</button> }]} /></Sheet>;
}

export default function Dispatch() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useRecent<D>('dispatches', 'dispatch.view');
  const [tab, setTab] = useState('open'), [q, setQ] = useState(''), [sheet, setSheet] = useState('');
  if (id) { const d = data.find((x) => x.id === id); return d ? <Detail key={id} d={d} /> : <Page title={loading ? 'Loading' : 'Dispatch not found'} back="dispatch">{null}</Page>; }
  const open = data.filter((d) => ['pending', 'dispatched', 'in_transit'].includes(d.status));
  const hit = (d: D) => match(q, d.customerName, d.destination, d.id, d.parcelRef, ...d.lines.map((l) => l.name));
  const book = data.filter((d) => !['pending', 'cancelled'].includes(d.status) && hit(d)).sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).flatMap((d) => d.lines.map((l) => ({ id: `${d.id}-${l.p}`, d, l })));
  const cols = [{ h: 'Going to', c: (d: D) => <>{d.customerName}<span className="sub">{d.lines.map((l) => `${num(l.qty)} ${l.name}`).join(', ')}</span></> }, { h: 'Dispatch', c: (d: D) => d.id }, { h: 'Date', c: (d: D) => date(d.date) }, { h: 'Destination', c: (d: D) => d.destination }, { h: 'Sent by', c: (d: D) => d.method }, { h: 'Status', c: (d: D) => <Status s={d.status} label={d.status === 'pending' ? 'Needs authorizing' : undefined} /> }];
  return (
    <Page title="Dispatch" about="Prepare the goods, have them authorized, send the receipt, then confirm delivery." actions={can('dispatch.edit') && <><button className="btn" onClick={() => setSheet('past')}>Copy from paper book</button><button className="btn primary" onClick={() => setSheet('new')}>Prepare dispatch</button></>}>
      <Tabs value={tab} onChange={setTab} tabs={[['open', 'Open', open.length], ['book', 'Dispatch book'], ['all', 'All dispatches']]} />
      <Insights over measure="Pieces sent" dims={['Product', 'Destination']} onFilter={setQ} facts={data.filter((d) => !['pending', 'cancelled'].includes(d.status)).flatMap((d) => d.lines.map((l) => ({ date: d.date, value: l.qty - l.returned - l.damaged, dims: { Product: l.name, Destination: d.destination } })))} />
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search customer, place, product or parcel" /></div>
        {tab === 'book' ? <Table rows={book} loading={loading} to={(r) => `dispatch/${r.d.id}`} empty="Nothing has been sent yet." cols={[{ h: 'Date', c: (r) => date(r.d.date) }, { h: 'Product', c: (r) => r.l.name }, { h: 'No', num: true, c: (r) => num(r.l.qty) }, { h: 'Destination', c: (r) => <>{r.d.destination}<span className="sub">{r.d.customerName}</span></> }, { h: 'Signed', c: (r) => r.d.signedBy || r.d.authorizedBy || '' }]} />
          : <Table rows={(tab === 'open' ? open : data).filter(hit)} loading={loading} to={(d) => `dispatch/${d.id}`} empty={error ?? (tab === 'open' ? 'No open dispatches.' : 'No dispatches yet.')} cols={cols} />}</Section>
      {sheet === 'new' && <StartSheet onClose={() => setSheet('')} />}{sheet === 'past' && <PastSheet onClose={() => setSheet('')} />}
    </Page>
  );
}
