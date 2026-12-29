import { useState } from 'react';
import type { Dispatch, Order, Partner, Payment, Product } from '../../core/types';
import { addDays, date, num, today, ugx } from '../../core/format';
import { undoOutletSale } from '../../core/flows/outlets';
import { available, balance, cancelOrder, createOrder, quickSale, recordPayment, reserveOrder, reversePayment } from '../../core/flows/sales';
import { invoicePdf, receiptPdf, save } from '../../core/files';
import { Area, AskReason, Facts, Icon, match, Note, Num, NumField, Page, Pick, PickField, Search, Section, Sheet, Status, Table, Tabs, Text } from '../kit';
import { Insights } from '../charts';
import { go, useAction, useAll, useCan, useCol, useCompany, useRecent, useRoute, useSession } from '../store';
import { METHODS, PaySheet } from './Purchases';
import { PrepareSheet } from './Dispatch';

export function NewOrder({ onClose }: { onClose: () => void }) {
  const { ctx } = useSession();
  const can = useCan();
  const customers = useAll<Partner>('customers', 'customers.view').data.filter((c) => c.active).sort((a, b) => a.name.localeCompare(b.name));
  const products = useAll<Product>('products', 'products.view').data.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name));
  const [v, set] = useState({ customerId: '', date: today(), due: addDays(today(), 14), destination: '', notes: '', discount: 0 });
  const [lines, setLines] = useState([{ p: '', qty: 0, price: 0 }]);
  const line = (i: number, p: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const sub = lines.reduce((a, l) => a + l.qty * l.price, 0);
  return (
    <Sheet wide title="New order" onClose={onClose} saveLabel="Save order" onSave={async () => { const r = await createOrder(ctx, { ...v, lines }); go(`orders/${r.no}`); return r; }} done={(r) => (r.short?.length ? `Order saved. Waiting for stock: ${r.short.map((s: any) => `${s.name} (${s.missing})`).join(', ')}` : 'Order saved and stock reserved')}>
      {!customers.length && <Note tone="warn">Add the customer first, on the Contacts page.</Note>}
      <div className="form"><PickField label="Customer or outlet" value={v.customerId} onChange={(id) => set({ ...v, customerId: id, destination: customers.find((c) => c.id === id)?.address ?? '' })} options={customers.map((c) => [c.id, c.name])} wide /><Text label="Order date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} /><Text label="Payment due" type="date" value={v.due} onChange={(due) => set({ ...v, due })} /><Text label="Destination" value={v.destination} onChange={(destination) => set({ ...v, destination })} wide /></div>
      <div className="lines"><div className="row head"><span>Product</span><span>Quantity</span><span>Free stock</span><span>Price each</span><span /></div>
        {lines.map((l, i) => { const p = products.find((x) => x.id === l.p); const free = p ? available(p) : 0; return <div className="row" key={i}><Pick label="Product" value={l.p} onChange={(id) => line(i, { p: id, price: products.find((x) => x.id === id)?.price ?? 0 })} options={products.map((x) => [x.id, `${x.name} ${x.size}`, x.category])} /><Num label="Quantity" value={l.qty} onChange={(qty) => line(i, { qty })} /><span className={l.qty > free ? 'warn-t' : ''}>{p ? `${num(free)} free` : ''}</span><Num label="Price each" value={l.price} onChange={(price) => line(i, { price })} /><button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon n="close" size={16} /></button></div>; })}
        <button type="button" className="btn quiet" onClick={() => setLines([...lines, { p: '', qty: 0, price: 0 }])}><Icon n="plus" size={16} />Add another</button></div>
      <div className="form">{can('orders.discount') && <NumField label="Discount on the whole order (UGX)" value={v.discount} onChange={(discount) => set({ ...v, discount })} wide />}<Area label="Notes" value={v.notes} onChange={(notes) => set({ ...v, notes })} /></div>
      <div className="totals"><div><span>Subtotal</span><span>{ugx(sub)}</span></div>{!!v.discount && <div><span>Discount</span><span>- {ugx(v.discount)}</span></div>}<div className="big"><span>Total</span><span>{ugx(sub - v.discount)}</span></div></div>
    </Sheet>
  );
}

export function QuickSale({ onClose }: { onClose: () => void }) {
  const { ctx, user } = useSession();
  const customers = useAll<Partner>('customers', 'customers.view').data.filter((c) => c.active).sort((a, b) => a.name.localeCompare(b.name));
  const products = useAll<Product>('products', 'products.view').data.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name));
  const [v, set] = useState({ customerId: '', date: today(), method: 'MTN Mobile Money', ref: '', soldBy: user.name, notes: '' });
  const [paid, setPaid] = useState<number | null>(null);
  const [lines, setLines] = useState([{ p: '', qty: 0, price: 0 }]);
  const line = (i: number, p: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const total = lines.reduce((a, l) => a + l.qty * l.price, 0);
  return (
    <Sheet wide title="Quick sale" onClose={onClose} saveLabel="Record sale" done={(r) => `Sale recorded, ${ugx(r.total)}. Stock has gone down`} onSave={() => quickSale(ctx, { ...v, lines, paid: paid ?? total })}>
      <p>For goods already handed over. The sale, the payment and the stock are recorded together.</p>
      {!customers.length && <Note tone="warn">Add a contact first. One called “Walk-in customers” is enough for small sales.</Note>}
      <div className="form"><PickField label="Customer" value={v.customerId} onChange={(customerId) => set({ ...v, customerId })} options={customers.map((c) => [c.id, c.name])} /><Text label="Date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} max={today()} /></div>
      <div className="lines"><div className="row head"><span>Product</span><span>Quantity</span><span>Free stock</span><span>Price each</span><span /></div>
        {lines.map((l, i) => { const p = products.find((x) => x.id === l.p); const free = p ? available(p) : 0; return <div className="row" key={i}><Pick label="Product" value={l.p} onChange={(id) => line(i, { p: id, price: products.find((x) => x.id === id)?.price ?? 0 })} options={products.map((x) => [x.id, `${x.name} ${x.size}`, x.category])} /><Num label="Quantity" value={l.qty} onChange={(qty) => line(i, { qty })} /><span className={l.qty > free ? 'bad-t' : ''}>{p ? `${num(free)} free` : ''}</span><Num label="Price each" value={l.price} onChange={(price) => line(i, { price })} /><button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon n="close" size={16} /></button></div>; })}
        <button type="button" className="btn quiet" onClick={() => setLines([...lines, { p: '', qty: 0, price: 0 }])}><Icon n="plus" size={16} />Add another</button></div>
      <div className="totals"><div className="big"><span>Total</span><span>{ugx(total)}</span></div></div>
      <div className="form"><NumField label="Paid now (UGX)" value={paid ?? total} onChange={setPaid} hint={paid !== null && paid < total ? `${ugx(total - paid)} stays on the customer’s balance` : 'Paid in full'} /><PickField label="Paid by" value={v.method} onChange={(method) => set({ ...v, method })} options={METHODS} placeholder={null} /><Text label="Mobile money or bank reference" value={v.ref} onChange={(ref) => set({ ...v, ref })} /><Text label="Sold by" value={v.soldBy} onChange={(soldBy) => set({ ...v, soldBy })} /><Area label="Notes" value={v.notes} onChange={(notes) => set({ ...v, notes })} /></div>
    </Sheet>
  );
}

function Detail({ o }: { o: Order }) {
  const { ctx } = useSession();
  const can = useCan();
  const co = useCompany();
  const [sheet, setSheet] = useState('');
  const { run, busy, error } = useAction();
  const payments = useCol<Payment>('payments', { where: [['orderId', '==', o.id]] }).data.sort((a, b) => a.id.localeCompare(b.id));
  const dispatches = useCol<Dispatch>(can('dispatch.view') ? 'dispatches' : null, { where: [['orderId', '==', o.id]] }).data;
  const open = ['pending', 'part_dispatched'].includes(o.status);
  const short = open && o.lines.some((l) => l.qty - l.dispatched > l.reserved);
  const close = () => setSheet('');
  const sent = o.lines.reduce((a, l) => a + l.dispatched, 0), all = o.lines.reduce((a, l) => a + l.qty, 0);
  return (
    <Page title={o.customerName} about={`${o.id}, ordered ${date(o.date)}`} back="orders" actions={<>
      {open && can('dispatch.edit') && o.lines.some((l) => l.qty - l.dispatched - l.preparing > 0) && <button className="btn primary" onClick={() => setSheet('dispatch')}>Prepare dispatch</button>}
      {o.status !== 'cancelled' && balance(o) > 0 && can('payments.record') && <button className="btn" onClick={() => setSheet('pay')}>Record payment</button>}
      <button className="btn" disabled={busy} onClick={() => run(async () => save(await invoicePdf(co, o), `Invoice ${o.id}.pdf`))}>Invoice PDF</button>
      {short && can('orders.edit') && <button className="btn" disabled={busy} onClick={() => run(() => reserveOrder(ctx, o.id), (n) => `${n} more pieces reserved`)}>Reserve new stock</button>}
      {o.outlet && !o.returnsValue && can('dispatch.edit') && <button className="btn quiet" onClick={() => setSheet('undo')}>Undo this sale</button>}
      {o.status === 'pending' && can('orders.edit') && <button className="btn quiet" onClick={() => setSheet('cancel')}>Cancel order</button>}
    </>}>
      {o.outlet && <><Note>{o.returnsValue ? 'This sale was undone. The pieces are back on the outlet’s balance.' : 'Sold by an outlet from goods it was holding.'} <a href={`#/outlets/${o.customerId}`}>Open the outlet</a></Note><div style={{ height: 16 }} /></>}
      {error && <Note tone="bad">{error}</Note>}{short && <><Note tone="warn">Some of this order is waiting for stock. Reserve it when the next batch is approved.</Note><div style={{ height: 16 }} /></>}
      <div className="figures"><div><span>Status</span><b><Status s={o.status} /></b></div><div><span>Order total</span><b>{ugx(o.total)}</b></div><div><span>Paid</span><b>{ugx(o.paid)}</b></div><div><span>Balance</span><b className={balance(o) > 0 ? 'warn-t' : 'good-t'}>{ugx(balance(o))}</b><small>{o.due && balance(o) > 0 ? `due ${date(o.due)}` : ''}</small></div><div><span>Sent</span><b>{num(sent)} of {num(all)}</b></div></div>
      <Section title="Products"><Table rows={o.lines.map((l) => ({ ...l, id: l.p }))} cols={[{ h: 'Product', c: (l) => l.name }, { h: 'Ordered', num: true, c: (l) => num(l.qty) }, { h: 'Reserved', num: true, c: (l) => (l.reserved ? num(l.reserved) : '') }, { h: 'Sent', num: true, c: (l) => num(l.dispatched) }, { h: 'Returned', num: true, c: (l) => (l.returned ? num(l.returned) : '') }, { h: 'Price', num: true, c: (l) => <>{ugx(l.price)}{l.price < l.list && <span className="sub">list {ugx(l.list)}</span>}</> }, { h: 'Amount', num: true, c: (l) => ugx(l.qty * l.price) }]} />
        <div className="totals"><div><span>Subtotal</span><span>{ugx(o.subtotal)}</span></div>{!!o.discount && <div><span>Discount</span><span>- {ugx(o.discount)}</span></div>}<div className="big"><span>Total</span><span>{ugx(o.total)}</span></div>{!!o.returnsValue && <div><span>Goods returned</span><span>- {ugx(o.returnsValue)}</span></div>}{can('costs.view') && !!o.cogs && <div><span>Cost of goods sent</span><span>{ugx(o.cogs)}</span></div>}</div></Section>
      <div className="cols"><Section title="Payments"><Table rows={payments} empty="No payments yet." cols={[{ h: 'Receipt', c: (p) => p.id }, { h: 'Date', c: (p) => date(p.date) }, { h: 'Amount', num: true, c: (p) => <span className={p.amount < 0 ? 'bad-t' : ''}>{ugx(p.amount)}</span> }, { h: 'Paid by', c: (p) => <>{p.method}<span className="sub">{p.reason ?? p.ref}</span></> }, { h: 'Receipt PDF', c: (p) => (p.amount > 0 ? <button className="btn quiet small" onClick={() => run(async () => save(await receiptPdf(co, p, o), `Receipt ${p.id}.pdf`))}>Download</button> : '') }, { h: 'Correct', c: (p) => (p.amount > 0 && can('payments.record') && !payments.some((x) => x.reversalOf === p.id) ? <button className="btn quiet small" onClick={() => setSheet(`rev:${p.id}`)}>Reverse</button> : '') }]} /></Section>
        <Section title="Dispatches"><Table rows={dispatches} to={(d) => `dispatch/${d.id}`} empty="Nothing sent yet." cols={[{ h: 'Dispatch', c: (d) => d.id }, { h: 'Date', c: (d) => date(d.date) }, { h: 'Status', c: (d) => <Status s={d.status} /> }]} /></Section></div>
      <Section title="Details"><Facts items={[['Destination', o.destination], ['Recorded by', o.createdByName], ['Notes', o.notes], ['Cancelled because', o.cancelReason]]} /></Section>
      {sheet === 'pay' && <PaySheet title={`Payment from ${o.customerName}`} left={balance(o)} onClose={close} onSave={(v) => recordPayment(ctx, o.id, v)} />}{sheet === 'dispatch' && <PrepareSheet o={o} onClose={close} />}
      {sheet === 'undo' && <AskReason title="Undo this sale" about="The pieces go back on the outlet’s balance. The sale stays on record as undone." saveLabel="Undo sale" done="Sale undone" onClose={close} onSave={(r) => undoOutletSale(ctx, o.id, r).then(() => true)} />}
      {sheet === 'cancel' && <AskReason title="Cancel this order" about="Reserved stock is freed for other customers." saveLabel="Cancel order" done="Order cancelled" onClose={close} onSave={(r) => cancelOrder(ctx, o.id, r).then(() => true)} />}
      {sheet.startsWith('rev:') && <AskReason title={`Reverse ${sheet.slice(4)}`} about="The original stays on record, with an equal negative entry against it." saveLabel="Reverse payment" done="Payment reversed" onClose={close} onSave={(r) => reversePayment(ctx, sheet.slice(4), r).then(() => true)} />}
    </Page>
  );
}

export default function Orders() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useRecent<Order>('orders', 'orders.view');
  const [tab, setTab] = useState('open');
  const [q, setQ] = useState('');
  const [add, setAdd] = useState('');
  if (id) { const o = data.find((x) => x.id === id); return o ? <Detail o={o} /> : <Page title={loading ? 'Loading' : 'Order not found'} back="orders">{null}</Page>; }
  const open = data.filter((o) => ['pending', 'part_dispatched'].includes(o.status)), owed = data.filter((o) => balance(o) > 0 && o.status !== 'cancelled');
  const rows = (tab === 'open' ? open : tab === 'owed' ? owed : data).filter((o) => match(q, o.customerName, o.id, ...o.lines.map((l) => l.name)));
  return (
    <Page title="Orders" about="Saving an order reserves the stock, so the same pieces are never promised twice." actions={<>{can('sales.quick') && <button className="btn" onClick={() => setAdd('quick')}>Quick sale</button>}{can('orders.edit') && <button className="btn primary" onClick={() => setAdd('order')}>New order</button>}</>}>
      <Tabs value={tab} onChange={setTab} tabs={[['open', 'To send', open.length], ['owed', 'Not fully paid', owed.length], ['all', 'All orders']]} />
      <Insights money over measure="Sales" dims={['Customer', 'Product']} onFilter={setQ} facts={data.filter((o) => o.status !== 'cancelled').flatMap((o) => o.lines.map((l) => ({ date: o.date, value: (l.qty - l.returned) * l.price * (o.subtotal ? o.total / o.subtotal : 1), dims: { Customer: o.customerName, Product: l.name } })))} />
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search customer, order or product" /></div>
        <Table rows={rows} loading={loading} to={(o) => `orders/${o.id}`} empty={error ?? (tab === 'open' ? 'No orders waiting to be sent.' : 'No orders here.')} cols={[{ h: 'Customer', c: (o) => <>{o.customerName}<span className="sub">{o.lines.map((l) => `${num(l.qty)} ${l.name}`).join(', ')}</span></> }, { h: 'Order', c: (o) => o.id }, { h: 'Date', c: (o) => date(o.date) }, { h: 'Total', num: true, c: (o) => ugx(o.total) }, { h: 'Balance', num: true, c: (o) => ugx(balance(o)) }, { h: 'Status', c: (o) => <Status s={o.status} /> }]} /></Section>
      {add === 'order' && <NewOrder onClose={() => setAdd('')} />}{add === 'quick' && <QuickSale onClose={() => setAdd('')} />}
    </Page>
  );
}
