import { useState } from 'react';
import type { Intake, Material, Partner, Purchase } from '../../core/types';
import { addDays, date, num, today, ugx } from '../../core/format';
import { approvePurchase, cancelPurchase, createPurchase, paySupplier, receiveGoods } from '../../core/flows/purchasing';
import { r6 } from '../../core/units';
import { Area, AskReason, Facts, Icon, match, Note, Num, NumField, Page, Pick, PickField, Search, Section, Sheet, Status, Steps, Table, Text } from '../kit';
import { Insights } from '../charts';
import { go, useAction, useAll, useCan, useRecent, useRoute, useSession } from '../store';

export const METHODS: [string, string][] = ['Cash', 'MTN Mobile Money', 'Airtel Money', 'Bank transfer', 'Cheque'].map((m) => [m, m]);

export function PaySheet({ title, left, onClose, onSave }: { title: string; left: number; onClose: () => void; onSave: (v: { amount: number; method: string; ref: string; date: string }) => Promise<any> }) {
  const [v, set] = useState({ amount: left, method: 'MTN Mobile Money', ref: '', date: today() });
  return <Sheet title={title} onClose={onClose} saveLabel="Record payment" done="Payment recorded" onSave={() => onSave(v)}>
    <div className="form"><NumField label="Amount (UGX)" value={v.amount} onChange={(amount) => set({ ...v, amount })} hint={`${ugx(left)} is still owed`} /><Text label="Date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} max={today()} />
      <PickField label="Paid by" value={v.method} onChange={(method) => set({ ...v, method })} options={METHODS} placeholder={null} /><Text label="Transaction reference" value={v.ref} onChange={(ref) => set({ ...v, ref })} placeholder="If there is one" /></div>
  </Sheet>;
}

function NewPurchase({ onClose }: { onClose: () => void }) {
  const { ctx } = useSession();
  const can = useCan();
  const mats = useAll<Material>('materials', 'materials.view').data.filter((m) => m.active).sort((a, b) => a.name.localeCompare(b.name));
  const suppliers = useAll<Partner>('suppliers', 'suppliers.view').data.filter((s) => s.active);
  const [v, set] = useState({ supplierId: '', date: today(), expected: addDays(today(), 7), notes: '' });
  const [lines, setLines] = useState([{ m: '', qty: 0, price: 0 }]);
  const line = (i: number, p: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  return (
    <Sheet wide title="New purchase" onClose={onClose} saveLabel="Save order" done="Purchase saved" onSave={async () => { go(`purchases/${await createPurchase(ctx, { ...v, lines })}`); return true; }}>
      <p>Write down what you agreed with the supplier.{!can('purchases.approve') && ' An administrator approves it before goods can be received.'}</p>
      {!suppliers.length && <Note tone="warn">Add the supplier first, on the Contacts page.</Note>}
      <div className="form"><PickField label="Supplier" value={v.supplierId} onChange={(supplierId) => set({ ...v, supplierId })} options={suppliers.map((s) => [s.id, s.name])} wide /><Text label="Ordered on" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} /><Text label="Expected" type="date" value={v.expected} onChange={(expected) => set({ ...v, expected })} /></div>
      <div className="lines"><div className="row head"><span>Material</span><span>Quantity</span><span>Unit</span><span>Price per unit</span><span /></div>
        {lines.map((l, i) => { const m = mats.find((x) => x.id === l.m); return <div className="row" key={i}>
          <Pick label="Material" value={l.m} onChange={(id) => line(i, { m: id, price: mats.find((x) => x.id === id)?.price ?? 0 })} options={mats.map((x) => [x.id, x.name, x.kind === 'raw' ? 'Raw materials' : 'Packaging'])} />
          <Num label="Quantity" value={l.qty} onChange={(qty) => line(i, { qty })} /><span>{m?.unit}</span><Num label="Price per unit" value={l.price} onChange={(price) => line(i, { price })} />
          <button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon n="close" size={16} /></button></div>; })}
        <button type="button" className="btn quiet" onClick={() => setLines([...lines, { m: '', qty: 0, price: 0 }])}><Icon n="plus" size={16} />Add another</button></div>
      <div className="totals"><div className="big"><span>Total</span><span>{ugx(lines.reduce((a, l) => a + l.qty * l.price, 0))}</span></div></div>
      <div className="form"><Area label="Notes" value={v.notes} onChange={(notes) => set({ ...v, notes })} /></div>
    </Sheet>
  );
}

function ReceiveSheet({ p, onClose }: { p: Purchase; onClose: () => void }) {
  const { ctx } = useSession();
  const due = p.lines.filter((l) => l.qty - l.received - l.testing > 0);
  const [v, set] = useState({ date: today(), invoiceNo: p.invoiceNo ?? '', deliveredBy: '', note: '' });
  const [lines, setLines] = useState(due.map((l) => ({ m: l.m, arrived: r6(l.qty - l.received - l.testing), lotNo: '', exp: '', loc: '' })));
  const line = (i: number, x: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...x } : l)));
  return (
    <Sheet wide title={`Goods arrived from ${p.supplierName}`} onClose={onClose} saveLabel="Record arrival" done="Arrival recorded. Now it needs a quality test" onSave={async () => { go(`quality/${await receiveGoods(ctx, p.id, { ...v, lines })}`); return true; }}>
      <Note>The goods are held until someone tests them. They cannot be used in production before that.</Note>
      <div className="form"><Text label="Arrived on" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} max={today()} /><Text label="Supplier invoice or receipt number" value={v.invoiceNo} onChange={(invoiceNo) => set({ ...v, invoiceNo })} /><Text label="Brought by" value={v.deliveredBy} onChange={(deliveredBy) => set({ ...v, deliveredBy })} wide /></div>
      <h3>What arrived</h3>
      {due.map((l, i) => <div className="blockline" key={l.m}><h3>{l.name}</h3><div className="form">
        <NumField label={`Quantity (${l.unit})`} value={lines[i].arrived} onChange={(arrived) => line(i, { arrived })} hint={`${num(l.qty - l.received - l.testing)} ${l.unit} still on order`} /><Text label="Expiry date" type="date" value={lines[i].exp} onChange={(exp) => line(i, { exp })} />
        <Text label="Supplier lot number" value={lines[i].lotNo} onChange={(lotNo) => line(i, { lotNo })} placeholder="If marked" /><Text label="Stored at" value={lines[i].loc} onChange={(loc) => line(i, { loc })} /></div></div>)}
      <div className="form"><Area label="Notes" value={v.note} onChange={(note) => set({ ...v, note })} /></div>
    </Sheet>
  );
}

function Detail({ p }: { p: Purchase }) {
  const { ctx } = useSession();
  const can = useCan();
  const [sheet, setSheet] = useState('');
  const { run, busy, error } = useAction();
  const intakes = useRecent<Intake>('intakes', 'purchases.view', 100).data.filter((g) => g.purchaseId === p.id);
  const open = ['approved', 'part_received'].includes(p.status), testing = p.lines.some((l) => l.testing);
  const at = p.status === 'draft' ? 1 : p.status === 'received' ? 4 : testing ? 3 : 2;
  const close = () => setSheet('');
  return (
    <Page title={p.supplierName} about={`${p.id}, ordered ${date(p.date)}`} back="purchases" actions={<>
      {p.status === 'draft' && can('purchases.approve') && <button className="btn primary" disabled={busy} onClick={() => run(() => approvePurchase(ctx, p.id), 'Order approved')}>Approve order</button>}
      {open && can('stock.receive') && p.lines.some((l) => l.qty - l.received - l.testing > 0) && <button className="btn primary" onClick={() => setSheet('receive')}>Goods arrived</button>}
      {!['draft', 'cancelled'].includes(p.status) && p.paid < p.total && can('purchases.pay') && <button className="btn" onClick={() => setSheet('pay')}>Record payment</button>}
      {['draft', 'approved'].includes(p.status) && !testing && can('purchases.approve') && <button className="btn quiet" onClick={() => setSheet('cancel')}>Cancel order</button>}
    </>}>
      {error && <Note tone="bad">{error}</Note>}
      <Steps steps={['Ordered', 'Approved', 'Goods arrive', 'Quality test', 'In stock']} at={at} stopped={p.status === 'cancelled' ? 'Cancelled' : undefined} />
      <Section title="Materials ordered"><Table rows={p.lines.map((l) => ({ ...l, id: l.m }))} foot={['Total', '', '', '', '', '', ugx(p.total)]} cols={[
        { h: 'Material', c: (l) => l.name }, { h: 'Ordered', num: true, c: (l) => `${num(l.qty)} ${l.unit}` }, { h: 'Being tested', num: true, c: (l) => (l.testing ? num(l.testing) : '') }, { h: 'Accepted', num: true, c: (l) => num(l.received) }, { h: 'Rejected', num: true, c: (l) => (l.rejected ? <span className="bad-t">{num(l.rejected)}</span> : '') },
        { h: 'Price', num: true, c: (l) => ugx(l.price) }, { h: 'Amount', num: true, c: (l) => ugx(l.qty * l.price) }]} /></Section>
      <div className="cols"><Section title="Deliveries"><Table rows={intakes} to={(g) => `quality/${g.id}`} empty="Nothing has arrived yet." cols={[{ h: 'Delivery', c: (g) => g.id }, { h: 'Arrived', c: (g) => date(g.date) }, { h: 'Tested by', c: (g) => g.testedBy ?? '' }, { h: 'Result', c: (g) => <Status s={g.status} /> }]} /></Section>
        <Section title="Details"><Facts items={[['Status', <Status s={p.status} />], ['Expected', date(p.expected)], ['Approved by', p.approvedBy], ['Supplier invoice', p.invoiceNo], ['Accepted value', ugx(p.receivedValue)], ['Paid', ugx(p.paid)], ['Left on order', ugx(p.total - p.paid)], ['Recorded by', p.createdByName], ['Notes', p.notes]]} /></Section></div>
      {!!p.payments.length && <Section title="Payments"><Table rows={p.payments.map((x, i) => ({ ...x, id: String(i) }))} cols={[{ h: 'Date', c: (x) => date(x.date) }, { h: 'Amount', num: true, c: (x) => ugx(x.amount) }, { h: 'Paid by', c: (x) => x.method }, { h: 'Reference', c: (x) => x.ref }, { h: 'Recorded by', c: (x) => x.by }]} /></Section>}
      {sheet === 'receive' && <ReceiveSheet p={p} onClose={close} />}
      {sheet === 'pay' && <PaySheet title={`Pay ${p.supplierName}`} left={p.total - p.paid} onClose={close} onSave={(v) => paySupplier(ctx, p.id, v).then(() => true)} />}
      {sheet === 'cancel' && <AskReason title="Cancel this order" about="The order stays on record as cancelled." saveLabel="Cancel order" done="Order cancelled" onClose={close} onSave={(r) => cancelPurchase(ctx, p.id, r).then(() => true)} />}
    </Page>
  );
}

export default function Purchases() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useRecent<Purchase>('purchases', 'purchases.view');
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(false);
  if (id) { const p = data.find((x) => x.id === id); return p ? <Detail p={p} /> : <Page title={loading ? 'Loading' : 'Order not found'} back="purchases">{null}</Page>; }
  return (
    <Page title="Purchases" about="Order from the supplier, receive the goods, test them, then they enter stock." actions={can('purchases.edit') && <button className="btn primary" onClick={() => setAdd(true)}>New purchase</button>}>
      <Insights money over measure="Purchases" dims={['Supplier', 'Material']} onFilter={setQ} facts={data.filter((p) => p.status !== 'cancelled').flatMap((p) => p.lines.map((l) => ({ date: p.date, value: l.qty * l.price, dims: { Supplier: p.supplierName, Material: l.name } })))} />
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search supplier, order or material" /></div>
        <Table rows={data.filter((p) => match(q, p.supplierName, p.id, p.invoiceNo, ...p.lines.map((l) => l.name)))} loading={loading} to={(p) => `purchases/${p.id}`} empty={error ?? 'No purchases yet.'} cols={[
          { h: 'Supplier', c: (p) => <>{p.supplierName}<span className="sub">{p.lines.map((l) => l.name).join(', ')}</span></> }, { h: 'Order', c: (p) => p.id }, { h: 'Ordered', c: (p) => date(p.date) }, { h: 'Total', num: true, c: (p) => ugx(p.total) }, { h: 'Paid', num: true, c: (p) => ugx(p.paid) },
          { h: 'Status', c: (p) => (p.lines.some((l) => l.testing) ? <Status s="testing" /> : <Status s={p.status} />) }]} /></Section>
      {add && <NewPurchase onClose={() => setAdd(false)} />}
    </Page>
  );
}
