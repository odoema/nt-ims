import { useState } from 'react';
import type { Order, Partner, Purchase } from '../../core/types';
import { date, ugx } from '../../core/format';
import { savePartner } from '../../core/flows/purchasing';
import { balance } from '../../core/flows/sales';
import { Area, Check, Facts, match, Page, Search, Section, Sheet, Status, Table, Tabs, Text } from '../kit';
import { useAll, useCan, useRecent, useRoute, useSession } from '../store';

type Kind = 'customers' | 'suppliers';
function Form({ kind, p, onClose }: { kind: Kind; p?: Partner; onClose: () => void }) {
  const { ctx } = useSession();
  const what = kind === 'customers' ? 'customer' : 'supplier';
  const [v, set] = useState<Omit<Partner, 'id'>>(p ?? { name: '', phone: '', email: '', address: '', contact: '', tin: '', notes: '', active: true });
  const up = (x: Partial<Partner>) => set({ ...v, ...x });
  return <Sheet title={p ? `Edit ${p.name}` : `Add ${what}`} onClose={onClose} saveLabel={p ? 'Save changes' : `Add ${what}`} done="Saved" onSave={() => savePartner(ctx, kind, p?.id ?? null, v)}>
    <div className="form"><Text label="Name" value={v.name} onChange={(name) => up({ name })} wide required /><Text label="Phone" type="tel" value={v.phone} onChange={(phone) => up({ phone })} /><Text label="Contact person" value={v.contact} onChange={(contact) => up({ contact })} /><Text label="Town or address" value={v.address} onChange={(address) => up({ address })} /><Text label="Email" type="email" value={v.email} onChange={(email) => up({ email })} /><Text label="TIN" value={v.tin} onChange={(tin) => up({ tin })} /><Area label="Notes" value={v.notes} onChange={(notes) => up({ notes })} />{p && <Check label="Active" value={v.active} onChange={(active) => up({ active })} />}</div></Sheet>;
}
function Detail({ p, kind }: { p: Partner; kind: Kind }) {
  const can = useCan();
  const [edit, setEdit] = useState(false);
  const orders = useRecent<Order>('orders', 'orders.view').data.filter((o) => o.customerId === p.id), purchases = useRecent<Purchase>('purchases', 'purchases.view').data.filter((x) => x.supplierId === p.id);
  const owed = kind === 'customers' ? orders.reduce((a, o) => a + balance(o), 0) : purchases.filter((x) => x.status !== 'cancelled').reduce((a, x) => a + Math.max(0, x.receivedValue - x.paid), 0);
  return (
    <Page title={p.name} about={`${kind === 'customers' ? 'Customer' : 'Supplier'} ${p.id}`} back="partners" actions={can(`${kind}.edit`) && <button className="btn" onClick={() => setEdit(true)}>Edit</button>}>
      <Section title="Details"><Facts items={[[kind === 'customers' ? 'Owes us' : 'We owe', ugx(owed)], ['Phone', p.phone && <a href={`tel:${p.phone}`}>{p.phone}</a>], ['Contact person', p.contact], ['Address', p.address], ['Email', p.email], ['TIN', p.tin], ['Notes', p.notes]]} /></Section>
      {kind === 'customers' && can('orders.view') && <Section title="Orders"><Table rows={orders} to={(o) => `orders/${o.id}`} empty="No orders yet." cols={[{ h: 'Order', c: (o) => o.id }, { h: 'Date', c: (o) => date(o.date) }, { h: 'Total', num: true, c: (o) => ugx(o.total) }, { h: 'Balance', num: true, c: (o) => ugx(balance(o)) }, { h: 'Status', c: (o) => <Status s={o.status} /> }]} /></Section>}
      {kind === 'suppliers' && can('purchases.view') && <Section title="Purchases"><Table rows={purchases} to={(x) => `purchases/${x.id}`} empty="No purchases yet." cols={[{ h: 'Order', c: (x) => x.id }, { h: 'Date', c: (x) => date(x.date) }, { h: 'Total', num: true, c: (x) => ugx(x.total) }, { h: 'Paid', num: true, c: (x) => ugx(x.paid) }, { h: 'Status', c: (x) => <Status s={x.status} /> }]} /></Section>}
      {edit && <Form kind={kind} p={p} onClose={() => setEdit(false)} />}
    </Page>
  );
}
export default function Partners() {
  const [, id] = useRoute();
  const can = useCan();
  const [kind, setKind] = useState<Kind>(can('customers.view') ? 'customers' : 'suppliers');
  const customers = useAll<Partner>('customers', 'customers.view'), suppliers = useAll<Partner>('suppliers', 'suppliers.view');
  const [q, setQ] = useState(''), [add, setAdd] = useState(false);
  if (id) { const k: Kind = id.startsWith('SUP') ? 'suppliers' : 'customers'; const p = (k === 'suppliers' ? suppliers : customers).data.find((x) => x.id === id); return p ? <Detail p={p} kind={k} /> : <Page title="Loading" back="partners">{null}</Page>; }
  const list = kind === 'customers' ? customers : suppliers;
  return (
    <Page title="Contacts" about="Customers, outlets and suppliers." actions={can(`${kind}.edit`) && <button className="btn primary" onClick={() => setAdd(true)}>Add {kind === 'customers' ? 'customer' : 'supplier'}</button>}>
      <Tabs value={kind} onChange={(k) => setKind(k as Kind)} tabs={[...(can('customers.view') ? [['customers', 'Customers']] : []), ...(can('suppliers.view') ? [['suppliers', 'Suppliers']] : [])] as [string, string][]} />
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search name, phone or place" /></div><Table rows={list.data.filter((p) => match(q, p.name, p.phone, p.address)).sort((a, b) => a.name.localeCompare(b.name))} loading={list.loading} to={(p) => `partners/${p.id}`} empty={`No ${kind} yet.`} cols={[{ h: 'Name', c: (p) => <>{p.name}{!p.active && <span className="sub">Not active</span>}</> }, { h: 'Phone', c: (p) => p.phone }, { h: 'Address', c: (p) => p.address }, { h: 'Contact', c: (p) => p.contact }]} /></Section>
      {add && <Form kind={kind} onClose={() => setAdd(false)} />}
    </Page>
  );
}
