import { useEffect, useState } from 'react';
import type { Adjustment, Material, Product } from '../../core/types';
import { num, today, ugx } from '../../core/format';
import { setPrices, submitAdjustment } from '../../core/flows/stock';
import { Area, match, Note, Num, Page, Search, Section, Tabs } from '../kit';
import { useAction, useAll, useCan, useRecent, useSession } from '../store';

type Draft = Record<string, { qty?: number; cost?: number; exp?: string; price?: number; min?: number }>;
/** Kept on this device, so a count on the shop floor survives a closed tab or a flat battery. */
const KEY = 'nt-ims-quick-entry';
const read = (mode: string): Draft => { try { return JSON.parse(localStorage.getItem(`${KEY}-${mode}`) ?? '{}'); } catch { return {}; } };
const SIZE = 10;

function Count({ kind, draft, set }: { kind: 'raw' | 'pack' | 'product'; draft: Draft; set: (d: Draft | ((d: Draft) => Draft)) => void }) {
  const { ctx } = useSession();
  const can = useCan();
  const { busy, error, run } = useAction();
  const [q, setQ] = useState(''), [reason, setReason] = useState(''), [done, setDone] = useState('');
  const materials = useAll<Material>('materials', 'materials.view'), products = useAll<Product>('products', 'products.view');
  const waiting = new Set(useRecent<Adjustment>('adjustments', 'stock.adjust').data.filter((a) => a.status === 'pending' && a.type === 'OPENING').flatMap((a) => a.lines.map((l) => l.id)));
  const items = kind === 'product'
    ? products.data.filter((p) => p.active).map((p) => ({ id: p.id, name: `${p.name} ${p.size}`.trim(), group: p.category, unit: 'pcs', qty: p.qty, cost: 0, has: Object.keys(p.lots).length > 0 }))
    : materials.data.filter((m) => m.active && m.kind === kind).map((m) => ({ id: m.id, name: m.name, group: m.category, unit: m.unit, qty: m.qty, cost: m.price, has: Object.keys(m.lots).length > 0 }));
  items.sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
  const rows = items.filter((x) => match(q, x.name, x.id, x.group));
  const ready = items.filter((x) => !x.has && !waiting.has(x.id) && (draft[x.id]?.qty ?? 0) > 0);
  const up = (id: string, p: Draft[string]) => set((d) => ({ ...d, [id]: { ...d[id], ...p } }));
  const costOf = (x: (typeof items)[number]) => draft[x.id]?.cost ?? x.cost;
  const free = ready.filter((x) => !costOf(x));
  const save = () => run(async () => {
    setDone('');
    let n = 0;
    for (let i = 0; i < ready.length; i += SIZE) {
      const part = ready.slice(i, i + SIZE);
      await submitAdjustment(ctx, { type: 'OPENING', reason: `Opening count. ${reason}`.trim(), lines: part.map((x) => ({ k: kind === 'product' ? 'p' : 'm', id: x.id, name: x.name, unit: x.unit, lotId: null, lotNo: '', d: draft[x.id].qty!, cost: costOf(x), exp: draft[x.id].exp || null, loc: null })) });
      set((d) => { const c = { ...d }; for (const x of part) delete c[x.id]; return c; });
      n += part.length;
    }
    setDone(can('stock.approve') ? `${n} items are now in stock.` : `${n} items were sent for approval.`);
  });
  return (
    <Section>
      <p style={{ paddingTop: 16 }}>Enter what is on the shelf today. Leave a line empty if there is none. Each item can be done once here. After that, use <b>Count or adjust</b> on the item.</p>
      <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search name or code" /><span>{num(items.filter((x) => x.has).length)} of {num(items.length)} counted</span></div>
      <div className="table-wrap keep"><table className="quick"><thead><tr><th>Item</th><th className="num">On the shelf</th><th className="num">Cost each (UGX)</th><th>Expires</th></tr></thead><tbody>
        {rows.map((x, i) => <tr key={x.id}><td>{x.name}<span className="sub">{i === 0 || rows[i - 1].group !== x.group ? x.group : x.id}</span></td>
          {x.has ? <><td className="num">{num(x.qty)} {x.unit}</td><td colSpan={2}>Counted</td></> : waiting.has(x.id) ? <td colSpan={3}>Waiting for approval</td>
            : <><td data-h="On the shelf"><span className="unit"><Num label={`${x.name}, on the shelf`} value={draft[x.id]?.qty ?? 0} onChange={(qty) => up(x.id, { qty })} /><i>{x.unit}</i></span></td><td data-h="Cost each (UGX)"><Num label={`${x.name}, cost each`} value={costOf(x)} onChange={(cost) => up(x.id, { cost })} /></td><td data-h="Expires"><input type="date" aria-label={`${x.name}, expiry date`} min={today()} value={draft[x.id]?.exp ?? ''} onChange={(e) => up(x.id, { exp: e.target.value })} /></td></>}</tr>)}
      </tbody></table></div>
      <div className="pad savebar">
        {!!free.length && <Note tone="warn">No cost for {free.slice(0, 3).map((x) => x.name).join(', ')}{free.length > 3 ? ` and ${free.length - 3} more` : ''}. Stock value and profit will be wrong for these until they run out. Enter your best estimate.</Note>}
        <div className="form"><Area label="Who counted" value={reason} onChange={setReason} hint="Kept with the stock history" /></div>
        {error && <Note tone="bad">{error}</Note>}{done && <Note>{done}</Note>}
        <button className="btn primary" disabled={busy || !ready.length} onClick={save}>{busy ? 'Saving' : ready.length ? `Save ${num(ready.length)} ${ready.length === 1 ? 'item' : 'items'}` : 'Nothing entered yet'}</button>
      </div>
    </Section>
  );
}

function Prices({ draft, set }: { draft: Draft; set: (d: Draft | ((d: Draft) => Draft)) => void }) {
  const { ctx } = useSession();
  const { busy, error, run } = useAction();
  const [q, setQ] = useState(''), [done, setDone] = useState('');
  const items = useAll<Product>('products', 'products.view').data.filter((p) => p.active).sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const rows = items.filter((p) => match(q, p.name, p.id, p.category, p.size));
  const changed = items.filter((p) => { const d = draft[p.id]; return d && ((d.price !== undefined && d.price !== p.price) || (d.min !== undefined && d.min !== p.min)); });
  const up = (id: string, p: Draft[string]) => set((d) => ({ ...d, [id]: { ...d[id], ...p } }));
  const save = () => run(async () => {
    setDone(''); let n = 0;
    for (let i = 0; i < changed.length; i += SIZE) {
      const part = changed.slice(i, i + SIZE);
      await setPrices(ctx, part.map((p) => ({ id: p.id, price: draft[p.id].price ?? p.price, min: draft[p.id].min ?? p.min })));
      set((d) => { const c = { ...d }; for (const p of part) delete c[p.id]; return c; });
      n += part.length;
    }
    setDone(`${n} ${n === 1 ? 'product' : 'products'} updated.`);
  });
  return (
    <Section>
      <p style={{ paddingTop: 16 }}>The selling price fills in by itself on every order and sale. You are alerted when stock falls to the minimum.</p>
      <div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search name or code" /><span>{num(items.filter((p) => p.price).length)} of {num(items.length)} have a price</span></div>
      <div className="table-wrap keep"><table className="quick"><thead><tr><th>Product</th><th className="num">Now</th><th className="num">Selling price (UGX)</th><th className="num">Minimum stock</th></tr></thead><tbody>
        {rows.map((p, i) => <tr key={p.id}><td>{p.name} {p.size}<span className="sub">{i === 0 || rows[i - 1].category !== p.category ? p.category : p.id}</span></td><td data-h="Now">{p.price ? ugx(p.price) : 'Not set'}</td><td data-h="Selling price"><Num label={`${p.name} ${p.size}, price`} value={draft[p.id]?.price ?? p.price} onChange={(price) => up(p.id, { price })} /></td><td data-h="Minimum"><Num label={`${p.name} ${p.size}, minimum`} value={draft[p.id]?.min ?? p.min} onChange={(min) => up(p.id, { min })} /></td></tr>)}
      </tbody></table></div>
      <div className="pad savebar">{error && <Note tone="bad">{error}</Note>}{done && <Note>{done}</Note>}<button className="btn primary" disabled={busy || !changed.length} onClick={save}>{busy ? 'Saving' : changed.length ? `Save ${num(changed.length)} ${changed.length === 1 ? 'change' : 'changes'}` : 'No changes yet'}</button></div>
    </Section>
  );
}

export default function Setup() {
  const can = useCan();
  const { db } = useSession();
  const tabs = [...(can('stock.adjust') && can('materials.view') ? [['raw', 'Raw materials'], ['pack', 'Packaging']] : []), ...(can('stock.adjust') && can('products.view') ? [['product', 'Finished stock']] : []), ...(can('products.edit') && can('products.price') ? [['prices', 'Prices']] : [])] as [string, string][];
  const [tab, setTab] = useState(tabs[0]?.[0] ?? '');
  const [draft, set] = useState<Draft>(() => read(db.mode));
  useEffect(() => { try { localStorage.setItem(`${KEY}-${db.mode}`, JSON.stringify(draft)); } catch { /* private window: the entries still work until the page closes */ } }, [draft, db.mode]);
  return (
    <Page title="Quick entry" about="Count opening stock and set prices for many items at once. What you type stays on this device until you save.">
      <Tabs value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'prices' ? <Prices draft={draft} set={set} /> : tab && <Count key={tab} kind={tab as 'raw'} draft={draft} set={set} />}
    </Page>
  );
}
