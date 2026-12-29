import { useMemo, useState } from 'react';
import type { Formula, Material, Product, Production as Batch } from '../../core/types';
import { usableQty } from '../../core/engine';
import { addMonths, batchNumber, date, num, today, ugx } from '../../core/format';
import { r6 } from '../../core/units';
import { cancelProduction, finishProduction, planProduction, scaleFormula, startProduction } from '../../core/flows/production';
import { Area, AskReason, Facts, match, Note, Num, NumField, Page, PickField, Search, Section, Sheet, Status, Steps, Table, Tabs, Text } from '../kit';
import { Insights } from '../charts';
import { go, useAll, useCan, useRecent, useRoute, useSession } from '../store';
import { QcFacts } from './Quality';

function PlanSheet({ preset, onClose }: { preset: [string, number]; onClose: () => void }) {
  const { ctx, user } = useSession();
  const every = useAll<Formula>('formulas', 'formulas.view').data, waiting = every.filter((f) => !f.active).length;
  const formulas = every.filter((f) => f.active).sort((a, b) => a.productName.localeCompare(b.productName));
  const mats = useAll<Material>('materials', 'materials.view').data;
  const [v, set] = useState({ formulaId: preset[0], qty: preset[1], date: today(), responsible: user.name, notes: '' });
  const f = formulas.find((x) => x.id === v.formulaId);
  const need = useMemo(() => { try { return f && v.qty > 0 ? scaleFormula(f, v.qty, (id) => mats.find((m) => m.id === id)?.unit).map((l) => ({ ...l, id: l.m, have: usableQty(mats.find((m) => m.id === l.m)!.lots) })) : []; } catch { return []; } }, [f, v.qty, mats]);
  const short = need.filter((n) => n.have < n.need);
  return (
    <Sheet wide title="Plan a batch" onClose={onClose} saveLabel="Plan batch" done="Batch planned" onSave={async () => { go(`production/${await planProduction(ctx, v)}`); return true; }}>
      {!!waiting && <Note>{waiting} {waiting === 1 ? 'formula is' : 'formulas are'} not listed because nobody has confirmed them. <a href="#/formulas">Check them</a> and switch on “In use”.</Note>}
      {!formulas.length && !waiting && <Note tone="warn">Write a formula first. The plan is calculated from it.</Note>}
      <div className="form"><PickField label="Product and formula" value={v.formulaId} onChange={(formulaId) => set({ ...v, formulaId, qty: v.qty || formulas.find((x) => x.id === formulaId)?.batchQty || 0 })} options={formulas.map((x) => [x.id, `${x.productName}, ${x.name} v${x.version}`])} wide />
        <NumField label="Pieces to make" value={v.qty} onChange={(qty) => set({ ...v, qty })} /><Text label="Production date" type="date" value={v.date} onChange={(d) => set({ ...v, date: d })} /><Text label="Person responsible" value={v.responsible} onChange={(responsible) => set({ ...v, responsible })} wide /></div>
      {!!need.length && <><h3>Materials this needs</h3><div className="table-wrap keep"><table><thead><tr><th>Material</th><th className="num">Needed</th><th className="num">Usable stock</th></tr></thead><tbody>{need.map((n) => <tr key={n.m}><td>{n.name}</td><td className="num">{num(n.need)} {n.unit}</td><td className={`num ${n.have < n.need ? 'bad-t' : 'good-t'}`}>{num(n.have)}</td></tr>)}</tbody></table></div>
        <div style={{ height: 12 }} />{short.length ? <Note tone="warn">{short.length === 1 ? `${short[0].name} is short.` : `${short.length} materials are short.`} You can still plan the batch. It cannot start until stock arrives or someone authorized overrides it.</Note> : <Note>Everything needed is in stock.</Note>}</>}
      <div className="form"><Area label="Notes" value={v.notes} onChange={(notes) => set({ ...v, notes })} /></div>
    </Sheet>
  );
}

function StartSheet({ b, onClose }: { b: Batch; onClose: () => void }) {
  const { ctx } = useSession();
  const can = useCan();
  const mats = useAll<Material>('materials', 'materials.view').data;
  const [why, setWhy] = useState('');
  const short = b.lines.map((l) => ({ ...l, have: usableQty(mats.find((m) => m.id === l.m)?.lots ?? {}) })).filter((l) => l.have < l.need);
  const blocked = !!short.length && !can('production.override');
  return (
    <Sheet title="Issue materials and start" onClose={onClose} saveLabel={short.length ? 'Override and start' : 'Issue materials'} danger={!!short.length} done="Materials issued. The batch is in production" onSave={blocked ? undefined : () => startProduction(ctx, b.id, why).then(() => true)}>
      <p>These leave the store for {num(b.qty)} × {b.productName}. The lots that expire soonest go first.</p>
      <div className="table-wrap keep"><table><tbody>{b.lines.map((l) => <tr key={l.m}><td>{l.name}</td><td className="num">{num(l.need)} {l.unit}</td></tr>)}</tbody></table></div><div style={{ height: 14 }} />
      {!!short.length && <Note tone="bad">{`Not enough stock:\n${short.map((s) => `${s.name}: need ${num(s.need)}, have ${num(s.have)} ${s.unit}`).join('\n')}`}</Note>}
      {blocked && <p>Ask an administrator to override, or receive more stock first.</p>}
      {!!short.length && !blocked && <div className="form"><Area label="Why start anyway?" value={why} onChange={setWhy} hint="Required. It is recorded with your name. Only the stock available will be issued." /></div>}
    </Sheet>
  );
}

function FinishSheet({ b, onClose }: { b: Batch; onClose: () => void }) {
  const { ctx } = useSession();
  const product = useAll<Product>('products', 'products.view').data.find((p) => p.id === b.productId);
  const [used, setUsed] = useState<Record<string, number>>(Object.fromEntries(b.lines.map((l) => [l.m, l.issued])));
  const [wasted, setWasted] = useState<Record<string, number>>({});
  const [v, set] = useState({ good: b.qty, lost: 0, lossReason: '', date: today(), expiry: product?.shelfMonths ? addMonths(today(), product.shelfMonths) : '', overhead: b.overhead, batchNo: product ? batchNumber(product.batchCode, today()) : '' });
  return (
    <Sheet wide title={`Finish batch ${b.id}`} onClose={onClose} saveLabel="Finish and send to quality" done="Batch finished. It now needs a quality check" onSave={() => finishProduction(ctx, b.id, { ...v, used, wasted }).then(() => true)}>
      <div className="form"><NumField label="Good pieces made" value={v.good} onChange={(good) => set({ ...v, good })} hint={`${num(b.qty)} planned`} /><NumField label="Pieces lost" value={v.lost} onChange={(lost) => set({ ...v, lost })} /><Text label="Finished on" type="date" value={v.date} onChange={(d) => set({ ...v, date: d, expiry: product?.shelfMonths ? addMonths(d, product.shelfMonths) : v.expiry, batchNo: product ? batchNumber(product.batchCode, d) : v.batchNo })} max={today()} /><Text label="Expiry date on the product" type="date" value={v.expiry} onChange={(expiry) => set({ ...v, expiry })} /><Text label="Batch number on the label" value={v.batchNo} onChange={(batchNo) => set({ ...v, batchNo })} hint="Write this on every product. Add A or B if you make two batches in one day." wide /></div>
      <h3>What was really used</h3><p>If less was used than issued, the rest goes back to the store. If more was used, it is taken from stock.</p>
      <div className="table-wrap keep"><table><thead><tr><th>Material</th><th className="num">Issued</th><th className="num">Used</th><th className="num">Of which wasted</th></tr></thead><tbody>{b.lines.map((l) => <tr key={l.m}><td>{l.name}<span className="sub">{l.unit}</span></td><td className="num">{num(l.issued)}</td><td style={{ width: 120 }}><Num label={`${l.name} used`} value={used[l.m]} onChange={(n) => setUsed({ ...used, [l.m]: n })} /></td><td style={{ width: 120 }}><Num label={`${l.name} wasted`} value={wasted[l.m] ?? 0} onChange={(n) => setWasted({ ...wasted, [l.m]: n })} /></td></tr>)}</tbody></table></div>
      <div style={{ height: 18 }} /><div className="form"><NumField label="Labour, energy and other cost (UGX)" value={v.overhead} onChange={(overhead) => set({ ...v, overhead })} wide /><Area label="Reason for losses or waste" value={v.lossReason} onChange={(lossReason) => set({ ...v, lossReason })} hint="Required if anything was lost or wasted" /></div>
    </Sheet>
  );
}

function Detail({ b }: { b: Batch }) {
  const { ctx } = useSession();
  const can = useCan();
  const [sheet, setSheet] = useState('');
  const close = () => setSheet('');
  const at = { planned: 0, in_progress: 1, qc: 2, completed: 4, rejected: 2, cancelled: b.startedOn ? 1 : 0 }[b.status];
  const done = ['qc', 'completed', 'rejected'].includes(b.status);
  return (
    <Page title={b.productName} about={b.batchNo ? `Batch ${b.batchNo}, record ${b.id}` : `Record ${b.id}`} back="production" actions={<>
      {b.status === 'planned' && can('stock.issue') && <button className="btn primary" onClick={() => setSheet('start')}>Issue materials and start</button>}
      {b.status === 'in_progress' && can('production.edit') && <button className="btn primary" onClick={() => setSheet('finish')}>Finish batch</button>}
      {b.status === 'qc' && can('qc.approve') && <a className="btn primary" href={`#/quality/${b.id}`}>Go to quality check</a>}
      {done && <a className="btn" href={`#/trace/${b.id}`}>Trace this batch</a>}
      {['planned', 'in_progress'].includes(b.status) && can('production.edit') && <button className="btn quiet" onClick={() => setSheet('cancel')}>Cancel batch</button>}
    </>}>
      <Steps steps={['Planned', 'In production', 'Quality check', 'In finished stock']} at={at} stopped={b.status === 'rejected' ? 'Rejected' : b.status === 'cancelled' ? 'Cancelled' : undefined} />
      {b.overrideReason && <><Note tone="warn">Started with materials short. {b.overrideReason}. Authorized by {b.overrideBy}.</Note><div style={{ height: 16 }} /></>}
      {b.cancelReason && <><Note>Cancelled: {b.cancelReason}</Note><div style={{ height: 16 }} /></>}
      <Section title="Batch"><Facts items={[['Status', <Status s={b.status} />], ['Planned pieces', num(b.qty)], ['Good pieces', done && num(b.good)], ['Lost pieces', done && num(b.lost)], ['Reason for loss', b.lossReason], ['Responsible', b.responsible], ['Production date', date(b.date)], ['Finished', date(b.finishedOn)], ['Expires', date(b.expiry)], ['Formula', `${b.formulaName}, version ${b.formulaVersion}`], ['Notes', b.notes]]} /></Section>
      <Section title={done ? 'Expected and actual materials' : 'Materials'}><Table rows={b.lines.map((l) => ({ ...l, id: l.m }))} cols={[
        { h: 'Material', c: (l) => <>{l.name}<span className="sub">{l.lots.map((x) => `Lot ${x.no}: ${num(x.qty)}`).join(', ')}</span></> }, { h: 'Expected', num: true, c: (l) => `${num(l.need)} ${l.unit}` }, ...(b.startedOn ? [{ h: 'Issued', num: true, c: (l: any) => num(l.issued) }] : []),
        ...(done ? [{ h: 'Used', num: true, c: (l: any) => num(l.used) }, { h: 'Difference', num: true, c: (l: any) => { const d = r6(l.used - l.need); return <span className={d > 0 ? 'bad-t' : d < 0 ? 'good-t' : ''}>{d > 0 ? '+' : ''}{num(d)} ({l.need ? ((d / l.need) * 100).toFixed(1) : 0}%)</span>; } }, { h: 'Wasted', num: true, c: (l: any) => (l.wasted ? num(l.wasted) : '') }] : []),
        ...(done && can('costs.view') ? [{ h: 'Cost', num: true, c: (l: any) => ugx(l.lots.reduce((a: number, x: any) => a + x.qty * x.cost, 0)) }] : [])]} /></Section>
      <div className="cols"><div>{b.qc && <Section title="Quality check"><QcFacts q={b.qc} /></Section>}</div>
        {done && can('costs.view') && <Section title="Cost"><div className="totals" style={{ width: '100%' }}><div><span>Ingredients</span><span>{ugx(b.costRaw)}</span></div><div><span>Packaging</span><span>{ugx(b.costPack)}</span></div><div><span>Labour and other</span><span>{ugx(b.overhead)}</span></div><div className="big"><span>Total</span><span>{ugx(b.costTotal)}</span></div><div><span>Cost per piece</span><b>{ugx(b.unitCost)}</b></div></div></Section>}</div>
      {sheet === 'start' && <StartSheet b={b} onClose={close} />}{sheet === 'finish' && <FinishSheet b={b} onClose={close} />}
      {sheet === 'cancel' && <AskReason title="Cancel this batch" about={b.startedOn ? 'All issued materials go back to the store. If some were already used, finish the batch instead and record the losses.' : 'The plan stays on record as cancelled.'} saveLabel="Cancel batch" done="Batch cancelled" onClose={close} onSave={(r) => cancelProduction(ctx, b.id, r).then(() => true)} />}
    </Page>
  );
}

export default function ProductionPage() {
  const [, id] = useRoute();
  const can = useCan();
  const { data, loading, error } = useRecent<Batch>('production', 'production.view');
  const [tab, setTab] = useState('open');
  const [q, setQ] = useState('');
  const [add, setAdd] = useState(false);
  const preset: [string, number] = id.startsWith('new:') ? [id.split(':')[1], +id.split(':')[2]] : ['', 0];
  if (id && !preset[0]) { const b = data.find((x) => x.id === id); return b ? <Detail b={b} /> : <Page title={loading ? 'Loading' : 'Batch not found'} back="production">{null}</Page>; }
  const open = data.filter((b) => ['planned', 'in_progress', 'qc'].includes(b.status));
  const rows = (tab === 'open' ? open : data.filter((b) => !open.includes(b))).filter((b) => match(q, b.productName, b.id, b.batchNo, b.responsible));
  return (
    <Page title="Production" about="Plan a batch, issue the materials, record what was made, then send it to quality." actions={can('production.edit') && <button className="btn primary" onClick={() => setAdd(true)}>Plan a batch</button>}>
      <Tabs value={tab} onChange={setTab} tabs={[['open', 'Open batches', open.length], ['done', 'Finished and closed']]} />
      <Insights over measure="Pieces made" dims={['Product', 'Person']} onFilter={setQ} facts={data.filter((b) => ['qc', 'completed'].includes(b.status) && b.finishedOn).map((b) => ({ date: b.finishedOn!, value: b.good, dims: { Product: b.productName, Person: b.responsible } }))} />
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search product, batch or person" /></div>
        <Table rows={rows} loading={loading} to={(b) => `production/${b.id}`} empty={error ?? (tab === 'open' ? 'No open batches. Plan one to start.' : 'No finished batches yet.')} cols={[{ h: 'Product', c: (b) => b.productName }, { h: 'Batch', c: (b) => b.batchNo ?? b.id }, { h: 'Date', c: (b) => date(b.finishedOn ?? b.date) }, { h: 'Planned', num: true, c: (b) => num(b.qty) }, { h: 'Good', num: true, c: (b) => (b.good ? num(b.good) : '') }, { h: 'Responsible', c: (b) => b.responsible }, { h: 'Status', c: (b) => <Status s={b.status} /> }]} /></Section>
      {(add || preset[0]) && <PlanSheet preset={preset} onClose={() => { setAdd(false); if (location.hash.includes('new:')) go('production'); }} />}
    </Page>
  );
}
