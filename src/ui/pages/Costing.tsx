import { useMemo, useState } from 'react';
import type { CostLine, Costing as Saved, Formula, Material, Product } from '../../core/types';
import { costOf, lineCost, priceFor, rescale } from '../../core/costing';
import { saveCosting } from '../../core/flows/costing';
import { setPrices } from '../../core/flows/stock';
import { compatibleUnits, UNITS } from '../../core/units';
import { date, num, today, ugx } from '../../core/format';
import { Area, Facts, Icon, Note, Num, NumField, Page, Pick, PickField, Section, Sheet, Table, Text } from '../kit';
import { go, toast, useAll, useCan, useCol, useRoute, useSession } from '../store';

type Draft = Pick2<Saved, 'title' | 'productId' | 'date' | 'planned' | 'good' | 'lines' | 'labour' | 'power' | 'transport' | 'other' | 'wholesale' | 'retail' | 'paper'> & { notes: string };
type Pick2<T, K extends keyof T> = { [P in K]: T[P] };
const BLANK: CostLine = { m: null, name: '', kind: 'raw', qty: 0, unit: 'kg', per: 'kg', price: 0 };
const empty = (): Draft => ({ title: '', productId: null, date: today(), planned: 0, good: 0, lines: [{ ...BLANK }], labour: 0, power: 0, transport: 0, other: 0, wholesale: 0, retail: 0, paper: 0, notes: '' });
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

function Result({ v, retail = true }: { v: Draft; retail?: boolean }) {
  const c = costOf(v);
  const Sell = ({ name, s }: { name: string; s: typeof c.retail }) => s.price ? <tr><td className="main" data-h="Sold at">{name}, {ugx(s.price)}</td><td data-h="Profit a piece" className={`num ${s.profit < 0 ? 'bad-t' : 'good-t'}`}>{ugx(s.profit)}</td><td data-h="Profit on the batch" className="num">{ugx(s.batch)}</td><td data-h="Margin" className="num">{pct(s.margin)}</td><td data-h="Markup" className="num">{pct(s.markup)}</td></tr> : null;
  return <>
    <div className="figures"><div><span>Total batch cost</span><b>{ugx(c.total)}</b></div><div><span>Cost of one good piece</span><b>{v.good ? ugx(c.each) : 'Enter pieces'}</b></div><div><span>Ingredients</span><b>{ugx(c.raw)}</b></div><div><span>Packaging</span><b>{ugx(c.pack)}</b></div><div><span>Labour, power and other</span><b>{ugx(c.extra)}</b></div></div>
    {v.planned > 0 && v.good > v.planned && <Note tone="warn">There are more good pieces than planned. Check both numbers, or the cost of a piece will look too low.</Note>}
    {c.lost > 0 && <Note tone="warn">{num(c.lost)} of {num(v.planned)} pieces were lost. They carried {ugx(c.lostCost)} of cost, which the good pieces now have to earn back.</Note>}
    {!!v.paper && Math.abs(v.paper - c.total) >= 1 && <Note tone="warn">The paper says {ugx(v.paper)}. The lines above add up to {ugx(c.total)}, which is {ugx(Math.abs(v.paper - c.total))} {v.paper > c.total ? 'less' : 'more'}. Check each line against the paper.</Note>}
    {!!v.paper && Math.abs(v.paper - c.total) < 1 && <Note>The total matches the paper.</Note>}
    {retail && v.good > 0 && (v.wholesale > 0 || v.retail > 0) && <Section title="Profit"><div className="table-wrap"><table><thead><tr><th>Sold at</th><th className="num">Profit a piece</th><th className="num">Profit on the batch</th><th className="num">Margin</th><th className="num">Markup</th></tr></thead><tbody><Sell name="Wholesale" s={c.wholesale} /><Sell name="Retail" s={c.retail} /></tbody></table></div><p>Margin is profit as a share of the selling price. Markup is profit as a share of the cost.</p></Section>}
  </>;
}

function Calculator({ from }: { from: string }) {
  const { ctx } = useSession();
  const can = useCan();
  const mats = useAll<Material>('materials', 'materials.view').data.filter((m) => m.active).sort((a, b) => a.name.localeCompare(b.name));
  const products = useAll<Product>('products', 'products.view').data.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name));
  const formulas = useAll<Formula>('formulas', 'formulas.view');
  const saved = useCol<Saved>('costings', { orderBy: ['createdAt', 'desc'], limit: 100 });
  const [v, set] = useState<Draft>(empty);
  const [formula, setFormula] = useState('');
  const [goal, setGoal] = useState(30);
  const [sheet, setSheet] = useState('');
  const up = (p: Partial<Draft>) => set((x) => ({ ...x, ...p }));

  const fromFormula = (id: string) => {
    setFormula(id);
    const f = formulas.data.find((x) => x.id === id);
    if (!f) return;
    const p = products.find((x) => x.id === f.productId);
    set({ ...empty(), title: `${f.productName}, ${date(today())}`, productId: f.productId, planned: f.batchQty, good: f.batchQty, other: f.overhead, retail: p?.price ?? 0,
      lines: f.lines.map((l) => { const m = mats.find((x) => x.id === l.m); return { m: l.m, name: l.name, kind: l.kind, qty: l.qty, unit: l.unit, per: m?.unit ?? l.unit, price: m?.price ?? 0 }; }) });
  };
  // Opened from a formula, or from an earlier costing: fill in once, when its records have arrived.
  const [done, setDone] = useState('');
  if (from && done !== from) {
    const [kind, id] = [from.slice(0, from.indexOf(':')), from.slice(from.indexOf(':') + 1)];
    if (kind === 'from' && formulas.data.length && mats.length) { setDone(from); fromFormula(id); }
    const s = kind === 'copy' && saved.data.find((x) => x.id === id);
    if (s) { setDone(from); set({ ...empty(), ...Object.fromEntries((Object.keys(empty()) as (keyof Draft)[]).map((k) => [k, s[k]])), date: today(), paper: 0, notes: '' } as Draft); }
  }

  const line = (i: number, p: Partial<CostLine>) => up({ lines: v.lines.map((l, k) => (k === i ? { ...l, ...p } : l)) });
  const resize = (planned: number) => up(v.planned > 0 && planned > 0 ? { planned, good: v.good === v.planned ? planned : Math.round((v.good * planned) / v.planned), lines: rescale(v.lines, planned / v.planned), ...Object.fromEntries((['labour', 'power', 'transport', 'other'] as const).map((k) => [k, Math.round((v[k] * planned) / v.planned)])) } : { planned, good: v.good || planned });
  const c = useMemo(() => costOf(v), [v]);
  const product = products.find((p) => p.id === v.productId);
  const price = priceFor(c.each, goal / 100);
  const changed = v.lines.filter((l) => l.m && mats.some((m) => m.id === l.m && m.price !== l.price)).length;

  return (
    <Page title="Costing calculator" about="Work out what a batch really costs and what to sell it for. Change any price or quantity to see what happens. Nothing here changes your stock, formulas or prices." actions={<><button className="btn" onClick={() => { set(empty()); setFormula(''); }}>Clear</button><button className="btn primary" onClick={() => setSheet('save')}>Save costing</button></>}>
      <Section title="The batch"><div className="form pad">
        {can('formulas.view') && <PickField label="Start from a formula" value={formula} onChange={fromFormula} placeholder="Start empty" wide options={[...formulas.data].sort((a, b) => a.productName.localeCompare(b.productName)).map((f) => [f.id, `${f.productName}, ${f.name}${f.active ? '' : ' (not in use)'}`])} hint="Fills in the ingredients at their latest prices." />}
        <NumField label="Pieces planned" value={v.planned} onChange={(planned) => up({ planned, good: v.good === v.planned ? planned : v.good })} /><NumField label="Good pieces made" value={v.good} onChange={(good) => up({ good })} hint="Fewer than planned if some were spoiled" />
        <div className="wide actions">{[0.5, 2, 5].map((k) => <button key={k} type="button" className="btn quiet small" disabled={!v.planned} onClick={() => resize(Math.round(v.planned * k))}>{k === 0.5 ? 'Half the batch' : `${k} times the batch`}</button>)}</div></div></Section>
      <Section title="Ingredients and packaging"><div className="pad"><div className="lines"><div className="row cost head"><span>Item</span><span>Quantity</span><span>Unit</span><span>Price for one</span><span className="num">Cost</span><span /></div>
        {v.lines.map((l, i) => { const m = mats.find((x) => x.id === l.m); return <div className="row cost" key={i}>
          <span className="stack"><Pick label="Item" value={l.m ?? (l.name || l.kind === 'pack' ? `*${l.kind}` : '')} onChange={(id) => { const x = mats.find((y) => y.id === id); line(i, x ? { m: id, name: x.name, kind: x.kind, unit: x.unit, per: x.unit, price: x.price } : { ...BLANK, kind: id === '*pack' ? 'pack' : 'raw', ...(id === '*pack' ? { unit: 'pcs', per: 'pcs' } : {}), name: id ? l.m ? '' : l.name : '' }); }} options={[['*raw', 'Another ingredient', 'Not in the store'], ['*pack', 'Another packaging item', 'Not in the store'], ...mats.map((x): [string, string, string] => [x.id, x.name, x.kind === 'raw' ? 'Raw materials' : 'Packaging'])]} />
            {!l.m && <input aria-label="Name of the item" placeholder="Name of the item" value={l.name} onChange={(e) => line(i, { name: e.target.value })} />}</span>
          <Num label={`Quantity of ${l.name || 'item'}`} value={l.qty} onChange={(qty) => line(i, { qty })} />
          <Pick label="Unit" value={l.unit} onChange={(unit) => line(i, l.m ? { unit } : { unit, per: unit })} placeholder={null} options={(m ? compatibleUnits(m.unit) : [...UNITS]).map((u) => [u, u])} />
          <span className="stack"><Num label={`Price for one ${l.per}`} value={l.price} onChange={(p) => line(i, { price: p })} /><small>{m && m.price !== l.price ? <>per {l.per}, was {num(m.price)}</> : <>per {l.per}</>}</small></span>
          <b className="num">{num(lineCost(l), 0)}</b>
          <button type="button" className="iconbtn" aria-label={`Remove ${l.name || 'line'}`} onClick={() => up({ lines: v.lines.filter((_, k) => k !== i) })}><Icon n="close" size={16} /></button></div>; })}
        <div className="actions"><button type="button" className="btn quiet" onClick={() => up({ lines: [...v.lines, { ...BLANK }] })}><Icon n="plus" size={16} />Add another</button>{changed > 0 && <button type="button" className="btn quiet" onClick={() => up({ lines: v.lines.map((l) => ({ ...l, price: mats.find((m) => m.id === l.m)?.price ?? l.price })) })}>Put back the store’s prices</button>}</div></div></div></Section>
      <Section title="Other costs for the batch"><div className="form pad"><NumField label="Labour (UGX)" value={v.labour} onChange={(labour) => up({ labour })} /><NumField label="Electricity, gas and water (UGX)" value={v.power} onChange={(power) => up({ power })} /><NumField label="Transport (UGX)" value={v.transport} onChange={(transport) => up({ transport })} /><NumField label="Anything else (UGX)" value={v.other} onChange={(other) => up({ other })} hint={formula ? 'Filled in from the formula. Move it to the right box if you know the split.' : undefined} /></div></Section>
      <Section title="Selling"><div className="form pad"><NumField label="Wholesale price a piece (UGX)" value={v.wholesale} onChange={(wholesale) => up({ wholesale })} /><NumField label="Retail price a piece (UGX)" value={v.retail} onChange={(retail) => up({ retail })} hint={product?.price ? `Now selling at ${ugx(product.price)}` : undefined} />
        <NumField label="Profit you want, as % of the price" value={goal} onChange={setGoal} hint={v.good && c.total && price ? <>Sell at <b>{ugx(price)}</b> or more. <button type="button" className="linkish" onClick={() => up({ retail: price })}>Use it as the retail price</button></> : 'Suggests a price once the costs are in'} /><NumField label="Total on the paper, to check (UGX)" value={v.paper} onChange={(paper) => up({ paper })} hint="Optional. Finds adding-up mistakes." /></div></Section>
      <div aria-live="polite" className="result"><Result v={v} /></div>
      {product && v.retail > 0 && v.retail !== product.price && can('products.edit') && can('products.price') && <p style={{ marginBottom: 18 }}><button className="btn" onClick={() => setSheet('price')}>Make {ugx(v.retail)} the selling price of {product.name} {product.size}</button></p>}
      <Section title="Saved costings"><Table rows={saved.data} loading={saved.loading} to={(x) => `costing/${x.id}`} empty={saved.error ?? 'Save a costing to compare it with the next one.'} cols={[{ h: 'Costing', c: (x) => <>{x.title}<span className="sub">{x.id}</span></> }, { h: 'Date', c: (x) => date(x.date) }, { h: 'Good pieces', num: true, c: (x) => num(x.good) }, { h: 'Total cost', num: true, c: (x) => ugx(x.total) }, { h: 'Cost a piece', num: true, c: (x) => ugx(x.each) }, { h: 'Saved by', c: (x) => x.createdByName }]} /></Section>
      {sheet === 'save' && <Sheet title="Save this costing" onClose={() => setSheet('')} saveLabel="Save costing" done="Costing saved" onSave={async () => { go(`costing/${await saveCosting(ctx, v)}`); return true; }}><p>A saved costing keeps today’s prices and cannot be changed later. You can copy it into a new one.</p><div className="form" style={{ marginTop: 14 }}><Text label="Name" value={v.title} onChange={(title) => up({ title })} wide placeholder="White Fox, December batch" /><PickField label="Product" value={v.productId ?? ''} onChange={(id) => up({ productId: id || null })} placeholder="Not linked" options={products.map((p) => [p.id, `${p.name} ${p.size}`, p.category])} /><Text label="Date" type="date" value={v.date} onChange={(d) => up({ date: d })} max={today()} /><Area label="Notes" value={v.notes} onChange={(notes) => up({ notes })} /></div><div className="totals"><div className="big"><span>Cost a piece</span><span>{ugx(c.each)}</span></div></div></Sheet>}
      {sheet === 'price' && product && <Sheet title="Change the selling price" onClose={() => setSheet('')} saveLabel="Change price" onSave={async () => { await setPrices(ctx, [{ id: product.id, price: Math.round(v.retail), min: product.min }]); toast('Selling price changed'); return true; }}><p>{product.name} {product.size} will sell at <b>{ugx(v.retail)}</b> instead of {product.price ? ugx(product.price) : 'no price'}. New orders use it from now on. Orders already made keep their price.</p></Sheet>}
    </Page>
  );
}

function Detail({ s }: { s: Saved }) {
  const v = { ...s, notes: s.notes ?? '' };
  return (
    <Page title={s.title} about={`${s.id}, ${date(s.date)}, saved by ${s.createdByName}`} back="costing" actions={<a className="btn primary" href={`#/costing/copy:${s.id}`}>Copy into a new costing</a>}>
      <Result v={v} />
      <Section title="Ingredients and packaging"><Table rows={s.lines.map((l, i) => ({ ...l, id: String(i) }))} cols={[{ h: 'Item', c: (l) => <>{l.name}<span className="sub">{l.kind === 'raw' ? 'Ingredient' : 'Packaging'}</span></> }, { h: 'Quantity', num: true, c: (l) => `${num(l.qty)} ${l.unit}` }, { h: 'Price', num: true, c: (l) => `${ugx(l.price)} per ${l.per}` }, { h: 'Cost', num: true, c: (l) => ugx(lineCost(l)) }]} /></Section>
      <Section title="Other costs"><Facts items={[['Labour', ugx(s.labour)], ['Electricity, gas and water', ugx(s.power)], ['Transport', ugx(s.transport)], ['Anything else', ugx(s.other)], ['Pieces planned', num(s.planned)], ['Good pieces', num(s.good)], ['Notes', s.notes]]} /></Section>
    </Page>
  );
}

export default function Costing() {
  const [, id] = useRoute();
  const { data, loading } = useCol<Saved>('costings', { orderBy: ['createdAt', 'desc'], limit: 100 });
  if (id && !id.includes(':')) { const s = data.find((x) => x.id === id); return s ? <Detail s={s} /> : <Page title={loading ? 'Loading' : 'Costing not found'} back="costing">{null}</Page>; }
  return <Calculator key={id} from={id} />;
}
