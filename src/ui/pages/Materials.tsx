import { useState } from 'react';
import type { Material, Partner } from '../../core/types';
import { date, num, ugx } from '../../core/format';
import { UNITS } from '../../core/units';
import { saveMaterial, type MaterialInput } from '../../core/flows/stock';
import { Area, Check, Facts, match, NumField, Page, PickField, Search, Section, Sheet, Table, Text } from '../kit';
import { Insights } from '../charts';
import { go, useAll, useCan, useRoute, useSession } from '../store';
import { AdjustSheet, OpeningSheet } from '../adjust';
import { ItemLedger } from './Ledger';

const CATS = { raw: ['Butters and oils', 'Botanicals', 'Fragrance', 'Colour', 'Processing', 'Preservatives', 'Other'], pack: ['Bottles', 'Jars', 'Caps', 'Labels', 'Cartons', 'Seals', 'Packaging bags', 'Other'] };
export const Level = ({ qty, min }: { qty: number; min: number }) => min ? <span className={`level ${qty <= 0 ? 'out' : qty <= min ? 'low' : ''}`} title={`Minimum ${num(min)}`}><i style={{ width: `${Math.min(100, (qty / (min * 3)) * 100)}%` }} /></span> : null;

function MaterialForm({ item, kind, onClose }: { item?: Material; kind: 'raw' | 'pack'; onClose: () => void }) {
  const { ctx } = useSession();
  const suppliers = useAll<Partner>('suppliers', 'suppliers.view').data;
  const all = useAll<Material>('materials', 'materials.view').data;
  const [id, setId] = useState(item?.id ?? (kind === 'raw' ? 'RM-' : 'PK-'));
  const [v, set] = useState<MaterialInput>(item ?? { name: '', kind, category: CATS[kind][0], unit: kind === 'raw' ? 'kg' : 'pcs', min: 0, price: 0, supplierId: null, location: '', notes: '', active: true });
  const up = (p: Partial<MaterialInput>) => set({ ...v, ...p });
  return (
    <Sheet title={item ? `Edit ${item.name}` : kind === 'raw' ? 'Add raw material' : 'Add packaging item'} onClose={onClose} saveLabel={item ? 'Save changes' : 'Add item'} done={item ? 'Changes saved' : 'Item added'} onSave={async () => { const c = await saveMaterial(ctx, id, !item, v); if (!item) go(`${kind === 'raw' ? 'materials' : 'packaging'}/${c}`); return true; }}>
      <div className="form">
        <Text label="Name" value={v.name} onChange={(name) => up({ name })} wide required />
        <Text label="Code" value={id} onChange={setId} disabled={!!item} hint="Unique. It cannot change later." required />
        <Text label="Category" value={v.category} onChange={(category) => up({ category })} list={[...new Set([...CATS[kind], ...all.filter((m) => m.kind === kind).map((m) => m.category)])].sort()} />
        <PickField label="Stock unit" value={v.unit} onChange={(unit) => up({ unit })} options={UNITS.map((u) => [u, u])} placeholder={null} disabled={!!item} hint="Formulas can use g while stock is in kg." />
        <NumField label="Minimum stock" value={v.min} onChange={(min) => up({ min })} hint={`You are alerted at or below this many ${v.unit}.`} />
        {!item && <NumField label={`Price per ${v.unit} (UGX)`} value={v.price} onChange={(price) => up({ price })} />}
        <PickField label="Usual supplier" value={v.supplierId ?? ''} onChange={(supplierId) => up({ supplierId })} options={suppliers.map((s) => [s.id, s.name])} placeholder="None" />
        <Text label="Storage location" value={v.location} onChange={(location) => up({ location })} placeholder="Raw Material Storage Area" />
        <Area label="Notes" value={v.notes} onChange={(notes) => up({ notes })} />
        {item && <Check label="In use" hint="Switch off to hide it from new purchases and formulas." value={v.active} onChange={(active) => up({ active })} />}
      </div>
    </Sheet>
  );
}

function Detail({ m, page }: { m: Material; page: string }) {
  const can = useCan();
  const [sheet, setSheet] = useState('');
  const supplier = useAll<Partner>('suppliers', 'suppliers.view').data.find((s) => s.id === m.supplierId);
  const lots = Object.entries(m.lots).map(([id, l]) => ({ id, ...l })).sort((a, b) => (b.qty > 0 ? 1 : 0) - (a.qty > 0 ? 1 : 0) || (a.exp ?? '9').localeCompare(b.exp ?? '9'));
  const close = () => setSheet('');
  return (
    <Page title={m.name} about={`${m.id}, ${m.category}`} back={page} actions={<>
      {can('stock.adjust') && <button className="btn" onClick={() => setSheet('open')}>Add opening stock</button>}
      {can('stock.adjust') && <button className="btn" onClick={() => setSheet('adjust')} disabled={!lots.some((l) => l.qty)}>Count or adjust</button>}
      {can('materials.edit') && <button className="btn" onClick={() => setSheet('edit')}>Edit</button>}
    </>}>
      <Section><div style={{ height: 14 }} /><Facts items={[
        ['In stock', <>{num(m.qty)} {m.unit}<Level qty={m.qty} min={m.min} /></>], ['Minimum', m.min ? `${num(m.min)} ${m.unit}` : 'Not set'], ['Latest price', `${ugx(m.price)} per ${m.unit}`],
        ['Stock value', can('costs.view') && ugx(m.value)], ['Usual supplier', supplier?.name], ['Location', m.location], ['Notes', m.notes], ['In use', m.active ? 'Yes' : 'No'],
      ]} /></Section>
      <Section title="Lots"><Table rows={lots} empty="No stock yet. Receive a purchase, or add opening stock." cols={[
        { h: 'Lot', c: (l) => l.no }, { h: 'In stock', num: true, c: (l) => `${num(l.qty)} ${m.unit}` }, { h: 'Received', c: (l) => date(l.in) }, { h: 'Expires', c: (l) => date(l.exp) || 'No expiry' },
        ...(can('costs.view') ? [{ h: 'Cost per unit', num: true, c: (l: any) => ugx(l.cost) }] : []), { h: 'Location', c: (l) => l.loc ?? '' }, { h: 'Came from', c: (l) => l.src ?? '' },
      ]} /></Section>
      {can('ledger.view') && <ItemLedger k="m" id={m.id} />}
      {sheet === 'edit' && <MaterialForm item={m} kind={m.kind} onClose={close} />}
      {sheet === 'adjust' && <AdjustSheet k="m" item={m} unit={m.unit} onClose={close} />}
      {sheet === 'open' && <OpeningSheet k="m" item={m} unit={m.unit} price={m.price} onClose={close} />}
    </Page>
  );
}

export default function Materials() {
  const [page, id] = useRoute();
  const kind = page === 'packaging' ? 'pack' : 'raw';
  const can = useCan();
  const { data, loading, error } = useAll<Material>('materials', 'materials.view');
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(false);
  const item = data.find((m) => m.id === id);
  if (id) return item ? <Detail key={id} m={item} page={item.kind === 'raw' ? 'materials' : 'packaging'} /> : <Page title={loading ? 'Loading' : 'Material not found'} back="materials">{null}</Page>;
  const rows = data.filter((m) => m.kind === kind && match(q, m.name, m.id, m.category)).sort((a, b) => +b.active - +a.active || a.name.localeCompare(b.name));
  return (
    <Page title={kind === 'raw' ? 'Raw materials' : 'Packaging'} about={kind === 'raw' ? 'Stock rises when a delivery passes its quality test, and falls when materials go to production.' : 'Bottles, jars, caps, labels, cartons, seals and bags.'} actions={can('materials.edit') && <button className="btn primary" onClick={() => setAdd(true)}>Add {kind === 'raw' ? 'material' : 'packaging'}</button>}>
      {can('costs.view') && <Insights money measure="Stock value" dims={['Name', 'Category']} onFilter={setQ} facts={data.filter((m) => m.kind === kind && m.active).map((m) => ({ value: m.value, dims: { Name: m.name, Category: m.category } }))} />}
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search name or code" /></div>
        <Table rows={rows} loading={loading} to={(m) => `${page}/${m.id}`} empty={error ?? (q ? 'Nothing matches that search.' : 'Add the first item to start tracking it.')} cols={[
          { h: 'Name', c: (m) => <>{m.name}<span className="sub">{m.id}{m.active ? '' : ', not in use'}</span></> }, { h: 'Category', c: (m) => m.category, hide: true },
          { h: 'In stock', num: true, c: (m) => <>{num(m.qty)} {m.unit}<Level qty={m.qty} min={m.min} /></> }, { h: 'Minimum', num: true, c: (m) => (m.min ? num(m.min) : '') },
          { h: 'Latest price', num: true, c: (m) => ugx(m.price) }, ...(can('costs.view') ? [{ h: 'Value', num: true, c: (m: Material) => ugx(m.value) }] : []),
        ]} /></Section>
      {add && <MaterialForm kind={kind} onClose={() => setAdd(false)} />}
    </Page>
  );
}
