import { useMemo, useState } from 'react';
import type { Formula, FormulaLine, Material, Product } from '../../core/types';
import { dateTime, num, ugx } from '../../core/format';
import { compatibleUnits, convert } from '../../core/units';
import { saveFormula, scaleFormula } from '../../core/flows/production';
import { Area, Check, Facts, Icon, Note, Num, NumField, Page, Pick, PickField, Section, Sheet, Table, Text } from '../kit';
import { go, useAll, useCan, useCol, useRoute, useSession } from '../store';

const EMPTY: FormulaLine = { m: '', name: '', kind: 'raw', qty: 0, unit: '' };

function FormulaForm({ f, onClose }: { f?: Formula; onClose: () => void }) {
  const { ctx } = useSession();
  const mats = useAll<Material>('materials', 'materials.view').data.filter((m) => m.active).sort((a, b) => a.name.localeCompare(b.name));
  const products = useAll<Product>('products', 'products.view').data.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name));
  const [v, set] = useState({ productId: f?.productId ?? '', name: f?.name ?? 'Standard', batchQty: f?.batchQty ?? 0, overhead: f?.overhead ?? 0, method: f?.method ?? '', change: '', active: f?.active ?? true });
  const [lines, setLines] = useState<FormulaLine[]>(f?.lines ?? [{ ...EMPTY }]);
  const line = (i: number, p: Partial<FormulaLine>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const cost = lines.reduce((a, l) => { const m = mats.find((x) => x.id === l.m); try { return m ? a + convert(l.qty, l.unit, m.unit) * m.price : a; } catch { return a; } }, 0);
  return (
    <Sheet wide title={f ? `Change ${f.productName}` : 'New formula'} onClose={onClose} saveLabel={f ? 'Save as new version' : 'Save formula'} done="Formula saved" onSave={async () => { const id = await saveFormula(ctx, f?.id ?? null, { ...v, lines }); go(`formulas/${id}`); return true; }}>
      {f && <Note>Saving makes version {f.version + 1}. Batches already made keep the version they used.</Note>}
      <div className="form"><PickField label="Product" value={v.productId} onChange={(productId) => set({ ...v, productId })} options={products.map((p) => [p.id, `${p.name} ${p.size}`, p.category])} wide disabled={!!f} /><Text label="Formula name" value={v.name} onChange={(name) => set({ ...v, name })} /><NumField label="This formula makes (pieces)" value={v.batchQty} onChange={(batchQty) => set({ ...v, batchQty })} hint="The app scales to any batch size." /></div>
      <h3>Ingredients and packaging</h3>
      {!mats.length && <Note tone="warn">Add your raw materials and packaging first.</Note>}
      <div className="lines"><div className="row four head"><span>Material</span><span>Quantity</span><span>Unit</span><span /></div>
        {lines.map((l, i) => { const m = mats.find((x) => x.id === l.m); return <div className="row four" key={i}>
          <Pick label="Material" value={l.m} onChange={(id) => { const x = mats.find((y) => y.id === id); line(i, x ? { m: id, name: x.name, kind: x.kind, unit: x.unit } : { ...EMPTY }); }} options={mats.map((x) => [x.id, x.name, x.kind === 'raw' ? 'Raw materials' : 'Packaging'])} />
          <Num label="Quantity" value={l.qty} onChange={(qty) => line(i, { qty })} /><Pick label="Unit" value={l.unit} onChange={(unit) => line(i, { unit })} placeholder={null} options={m ? compatibleUnits(m.unit).map((u) => [u, u]) : [['', '']]} />
          <button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Icon n="close" size={16} /></button></div>; })}
        <button type="button" className="btn quiet" onClick={() => setLines([...lines, { ...EMPTY }])}><Icon n="plus" size={16} />Add another</button></div>
      <div className="form"><NumField label="Labour, energy and other cost (UGX)" value={v.overhead} onChange={(overhead) => set({ ...v, overhead })} hint="For the batch as written above" wide />
        <Area label="Method" value={v.method} onChange={(method) => set({ ...v, method })} hint="Steps, temperatures and times" /><Area label={f ? 'What changed and why' : 'Notes for this version'} value={v.change} onChange={(change) => set({ ...v, change })} hint={f ? 'Required' : undefined} />
        {f && <Check label="In use" value={v.active} onChange={(active) => set({ ...v, active })} hint="Only formulas in use can be planned for production." />}</div>
      <div className="totals"><div><span>Materials at latest prices</span><span>{ugx(cost)}</span></div><div className="big"><span>Cost per piece</span><span>{v.batchQty ? ugx((cost + v.overhead) / v.batchQty) : 'Enter pieces'}</span></div></div>
    </Sheet>
  );
}

function Detail({ f }: { f: Formula }) {
  const can = useCan();
  const mats = useAll<Material>('materials', 'materials.view').data;
  const product = useAll<Product>('products', 'products.view').data.find((p) => p.id === f.productId);
  const versions = useCol<Formula & { id: string }>(`formulas/${f.id}/versions`, { orderBy: ['version', 'desc'] }).data;
  const [qty, setQty] = useState(f.batchQty);
  const [edit, setEdit] = useState(false);
  const [old, setOld] = useState<Formula | null>(null);
  const calc = useMemo(() => {
    try {
      const rows = scaleFormula(f, qty || f.batchQty, (id) => mats.find((m) => m.id === id)?.unit).map((l) => { const m = mats.find((x) => x.id === l.m)!; return { ...l, id: l.m, cost: l.need * m.price, have: m.qty }; });
      const raw = rows.filter((r) => r.kind === 'raw').reduce((a, r) => a + r.cost, 0), pack = rows.filter((r) => r.kind === 'pack').reduce((a, r) => a + r.cost, 0), other = (f.overhead * (qty || f.batchQty)) / f.batchQty;
      return { rows, raw, pack, other, total: raw + pack + other, error: '' };
    } catch (e: any) { return { rows: [], raw: 0, pack: 0, other: 0, total: 0, error: mats.length ? e.message : '' }; }
  }, [f, qty, mats]);
  const each = calc.total / (qty || f.batchQty);
  const most = Math.min(...f.lines.map((l) => { const m = mats.find((x) => x.id === l.m); try { return m ? Math.floor((m.qty / convert(l.qty, l.unit, m.unit)) * f.batchQty + 1e-6) : 0; } catch { return 0; } }));
  return (
    <Page title={f.productName} about={`${f.name}, version ${f.version}, makes ${num(f.batchQty)} pieces${f.active ? '' : '. Not in use'}`} back="formulas" actions={<>{can('costs.view') && <a className="btn" href={`#/costing/from:${f.id}`}>Try other prices</a>}{can('formulas.edit') && <button className="btn" onClick={() => setEdit(true)}>Change formula</button>}{can('production.edit') && f.active && <a className="btn primary" href={`#/production/new:${f.id}:${qty || f.batchQty}`}>Plan a batch</a>}</>}>
      <Section title="Calculator" side={<div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span>Pieces to make</span><div style={{ width: 110 }}><Num label="Pieces to make" value={qty} onChange={setQty} /></div></div>}>
        {calc.error && <Note tone="bad">{calc.error}</Note>}
        <Table rows={calc.rows} cols={[{ h: 'Material', c: (r) => <>{r.name}<span className="sub">{r.kind === 'raw' ? 'Ingredient' : 'Packaging'}</span></> }, { h: 'Needed', num: true, c: (r) => `${num(r.need)} ${r.unit}` }, { h: 'In stock', num: true, c: (r) => <span className={r.have < r.need ? 'bad-t' : ''}>{num(r.have)} {r.unit}</span> }, ...(can('costs.view') ? [{ h: 'Cost at latest price', num: true, c: (r: any) => ugx(r.cost) }] : [])]} />
        <p style={{ paddingTop: 12 }}>With today’s stock you can make up to <b>{num(Number.isFinite(most) ? most : 0)}</b> pieces.</p>
        {can('costs.view') && <div className="totals"><div><span>Ingredients</span><span>{ugx(calc.raw)}</span></div><div><span>Packaging</span><span>{ugx(calc.pack)}</span></div><div><span>Labour and other</span><span>{ugx(calc.other)}</span></div><div className="big"><span>Total</span><span>{ugx(calc.total)}</span></div><div><span>Cost per piece</span><b>{ugx(each)}</b></div>{!!product?.price && <div><span>Margin at {ugx(product.price)}</span><b className={product.price > each ? 'good-t' : 'bad-t'}>{(((product.price - each) / product.price) * 100).toFixed(0)}%</b></div>}</div>}
      </Section>
      {f.method && <Section title="Method"><p style={{ whiteSpace: 'pre-line' }}>{f.method}</p></Section>}
      <Section title="Versions"><Table rows={versions} cols={[{ h: 'Version', c: (v) => `Version ${v.version}` }, { h: 'Saved', c: (v) => dateTime(v.createdAt) }, { h: 'By', c: (v) => v.createdByName }, { h: 'What changed', c: (v) => v.change }, { h: 'Formula', c: (v) => <button className="btn quiet small" onClick={() => setOld(v)}>View</button> }]} /></Section>
      {edit && <FormulaForm f={f} onClose={() => setEdit(false)} />}
      {old && <Sheet title={`Version ${old.version}`} onClose={() => setOld(null)}><Facts items={[['Makes', `${num(old.batchQty)} pieces`], ['Saved by', old.createdByName], ['Saved', dateTime(old.createdAt)]]} /><h3>Materials</h3>{old.lines.map((l) => <p key={l.m}>{l.name}: <b>{num(l.qty)} {l.unit}</b></p>)}</Sheet>}
    </Page>
  );
}

export default function Formulas() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useAll<Formula>('formulas', 'formulas.view');
  const [add, setAdd] = useState(false);
  if (id) { const f = data.find((x) => x.id === id); return f ? <Detail key={id} f={f} /> : <Page title={loading ? 'Loading' : 'Formula not found'} back="formulas">{null}</Page>; }
  return (
    <Page title="Formulas" about="The recipe for each product. Only people with permission can see them, and every version is kept." actions={can('formulas.edit') && <button className="btn primary" onClick={() => setAdd(true)}>New formula</button>}>
      <Section><Table rows={[...data].sort((a, b) => +b.active - +a.active || a.productName.localeCompare(b.productName))} loading={loading} to={(f) => `formulas/${f.id}`} empty={error ?? 'Add the first formula to calculate materials and costs automatically.'} cols={[{ h: 'Product', c: (f) => f.productName }, { h: 'Formula', c: (f) => `${f.name}${f.active ? '' : ', not in use'}` }, { h: 'Version', num: true, c: (f) => f.version }, { h: 'Makes', num: true, c: (f) => num(f.batchQty) }, { h: 'Materials', num: true, c: (f) => f.lines.length }, { h: 'Last changed', c: (f) => <>{dateTime(f.updatedAt)}<span className="sub">{f.updatedByName}</span></> }]} /></Section>
      {add && <FormulaForm onClose={() => setAdd(false)} />}
    </Page>
  );
}
