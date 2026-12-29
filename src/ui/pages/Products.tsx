import { useState } from 'react';
import type { Product } from '../../core/types';
import { date, num, today, ugx } from '../../core/format';
import { available } from '../../core/flows/sales';
import { saveProduct, type ProductInput } from '../../core/flows/stock';
import { Area, Check, Facts, Icon, match, NumField, Page, Pick, Search, Section, Sheet, Table, Text } from '../kit';
import { Insights } from '../charts';
import { go, useAll, useCan, useRoute, useSession } from '../store';
import { AdjustSheet, OpeningSheet } from '../adjust';
import { ProductPhotos, Thumb } from '../photos';
import { ItemLedger } from './Ledger';
import { Level } from './Materials';

function ProductForm({ item, cats, onClose }: { item?: Product; cats: string[]; onClose: () => void }) {
  const { ctx } = useSession();
  const can = useCan();
  const [id, setId] = useState(item?.id ?? '');
  const [v, set] = useState<ProductInput>(item ?? { name: '', category: '', size: '', price: 0, min: 0, shelfMonths: 24, batchCode: '', notes: '', active: true });
  const up = (p: Partial<ProductInput>) => set({ ...v, ...p });
  return (
    <Sheet title={item ? `Edit ${item.name}` : 'Add product'} onClose={onClose} saveLabel={item ? 'Save changes' : 'Add product'} done={item ? 'Changes saved' : 'Product added'} onSave={async () => { const c = await saveProduct(ctx, id, !item, v); if (!item) go(`products/${c}`); return true; }}>
      <div className="form"><Text label="Product name" value={v.name} onChange={(name) => up({ name })} wide required /><Text label="Code" value={id} onChange={setId} disabled={!!item} hint="Unique. It cannot change later." placeholder="SOAP-TM" required /><Text label="Category" value={v.category} onChange={(category) => up({ category })} list={cats} />
        <Text label="Unit size" value={v.size} onChange={(size) => up({ size })} placeholder="250 g" /><NumField label="Selling price (UGX)" value={v.price} onChange={(price) => up({ price })} disabled={!can('products.price')} /><NumField label="Minimum stock (pieces)" value={v.min} onChange={(min) => up({ min })} /><NumField label="Shelf life (months)" value={v.shelfMonths} onChange={(shelfMonths) => up({ shelfMonths })} hint="Sets the expiry date on new batches" /><Text label="Batch letters" value={v.batchCode} onChange={(batchCode) => up({ batchCode })} placeholder="WFW" hint={`A batch made on 14 Dec 2026 is numbered ${(v.batchCode || 'WFW').toUpperCase()}141226.`} />
        <Area label="Notes" value={v.notes} onChange={(notes) => up({ notes })} />{item && <Check label="On sale" value={v.active} onChange={(active) => up({ active })} />}</div>
    </Sheet>
  );
}

function Detail({ p, cats }: { p: Product; cats: string[] }) {
  const can = useCan();
  const [sheet, setSheet] = useState('');
  const close = () => setSheet('');
  const lots = Object.entries(p.lots).map(([id, l]) => ({ id, ...l })).sort((a, b) => (b.qty > 0 ? 1 : 0) - (a.qty > 0 ? 1 : 0) || (a.exp ?? '9').localeCompare(b.exp ?? '9'));
  const cost = p.qty ? p.value / p.qty : 0;
  return (
    <Page title={`${p.name} ${p.size}`} about={`${p.id}, ${p.category}`} back="products" actions={<>{can('stock.adjust') && <button className="btn" onClick={() => setSheet('open')}>Add opening stock</button>}{can('stock.adjust') && <button className="btn" disabled={!p.qty} onClick={() => setSheet('adjust')}>Count or adjust</button>}{can('products.edit') && <button className="btn" onClick={() => setSheet('edit')}>Edit</button>}</>}>
      <div className="figures"><div><span>Free to sell</span><b>{num(available(p))}</b><Level qty={available(p)} min={p.min} /></div><div><span>In stock</span><b>{num(p.qty)}</b><small>{num(p.reserved)} reserved for orders</small></div><div><span>Selling price</span><b>{p.price ? ugx(p.price) : 'Not set'}</b>{can('costs.view') && !!p.qty && <small>costs {ugx(cost)} to make</small>}</div>{can('costs.view') && <div><span>Stock value at cost</span><b>{ugx(p.value)}</b></div>}</div>
      <ProductPhotos p={p} />
      <Section title="Batches in stock"><Table rows={lots} empty="No stock yet. Approve a production batch, or add opening stock." cols={[{ h: 'Batch', c: (l) => (l.id.startsWith('BN-') && can('production.view') ? <a href={`#/trace/${l.id}`}>{l.no}</a> : l.no) }, { h: 'In stock', num: true, c: (l) => num(l.qty) }, { h: 'Made', c: (l) => date(l.in) }, { h: 'Expires', c: (l) => <span className={l.exp && l.exp < today() ? 'bad-t' : ''}>{date(l.exp) || 'No expiry'}</span> }, ...(can('costs.view') ? [{ h: 'Cost per piece', num: true, c: (l: any) => ugx(l.cost) }] : [])]} /></Section>
      <Section title="Since the start"><Facts items={[['Made and approved', num(p.produced)], ['Dispatched', num(p.dispatched)], ['Damaged or written off', num(p.damaged)], ['Batch letters', p.batchCode], ['Minimum stock', p.min ? num(p.min) : 'Not set'], ['Shelf life', p.shelfMonths ? `${p.shelfMonths} months` : 'Not set'], ['Notes', p.notes]]} /></Section>
      {can('ledger.view') && <ItemLedger k="p" id={p.id} />}
      {sheet === 'edit' && <ProductForm item={p} cats={cats} onClose={close} />}{sheet === 'adjust' && <AdjustSheet k="p" item={p} unit="pcs" onClose={close} />}{sheet === 'open' && <OpeningSheet k="p" item={p} unit="pcs" price={0} shelfMonths={p.shelfMonths} onClose={close} />}
    </Page>
  );
}

export default function Products() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useAll<Product>('products', 'products.view');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [view, setView] = useState<'list' | 'photos'>('list');
  const [add, setAdd] = useState(false);
  const cats = [...new Set(data.map((p) => p.category))].sort();
  if (id) { const p = data.find((x) => x.id === id); return p ? <Detail key={id} p={p} cats={cats} /> : <Page title={loading ? 'Loading' : 'Product not found'} back="products">{null}</Page>; }
  const rows = data.filter((p) => (!cat || p.category === cat) && match(q, p.name, p.id, p.size)).sort((a, b) => +b.active - +a.active || a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  return (
    <Page title="Finished stock" about="Stock rises when a batch passes its quality check, and falls when goods are dispatched." actions={can('products.edit') && <button className="btn primary" onClick={() => setAdd(true)}>Add product</button>}>
      <Insights measure="Pieces in stock" dims={['Product', 'Category']} onFilter={(t) => { const c = cats.includes(t); setCat(c ? t : ''); setQ(c ? '' : t); }} facts={data.map((p) => ({ value: p.qty, dims: { Product: p.name, Category: p.category } }))} />
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search product or code" /><Pick label="Category" value={cat} onChange={setCat} placeholder="All categories" options={cats.map((c) => [c, c])} /><button className="btn" aria-pressed={view === 'photos'} onClick={() => setView(view === 'list' ? 'photos' : 'list')}><Icon n={view === 'list' ? 'camera' : 'ledger'} size={18} />{view === 'list' ? 'Show as photos' : 'Show as a list'}</button></div>
        {view === 'photos' && !loading && <div className="shelf">{[...rows].sort((a, b) => +!!b.thumb - +!!a.thumb).map((p) => <a key={p.id} href={`#/products/${p.id}`}><Thumb p={p} size={150} /><b>{p.name}</b><span>{p.size}{p.price ? `, ${ugx(p.price)}` : ''}</span><span className={available(p) > 0 ? '' : 'warn-t'}>{available(p) > 0 ? `${num(available(p))} free to sell` : 'None in stock'}</span></a>)}</div>}
        {view === 'list' && <Table rows={rows} loading={loading} to={(p) => `products/${p.id}`} empty={error ?? (q || cat ? 'Nothing matches.' : 'No products yet. Load the Nile Tropical list from Settings, or add one.')} cols={[{ h: 'Product', c: (p) => <span className="withthumb"><Thumb p={p} /><span>{p.name} {p.size}<span className="sub">{p.id}{p.active ? '' : ', not on sale'}</span></span></span> }, { h: 'Category', c: (p) => p.category, hide: true }, { h: 'Free to sell', num: true, c: (p) => <>{num(available(p))}<Level qty={available(p)} min={p.min} /></> }, { h: 'Reserved', num: true, c: (p) => (p.reserved ? num(p.reserved) : '') }, { h: 'In stock', num: true, c: (p) => num(p.qty) }, { h: 'Price', num: true, c: (p) => (p.price ? ugx(p.price) : <span className="warn-t">Not set</span>) }, ...(can('costs.view') ? [{ h: 'Value at cost', num: true, c: (p: Product) => ugx(p.value) }] : [])]} />}</Section>
      {add && <ProductForm cats={cats} onClose={() => setAdd(false)} />}
    </Page>
  );
}
