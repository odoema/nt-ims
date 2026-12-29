import { useMemo, useState } from 'react';
import type { Intake, Production, QcResult } from '../../core/types';
import { addDays, date, num, today, ugx } from '../../core/format';
import { testGoods, type TestResult } from '../../core/flows/purchasing';
import { inspectBatch } from '../../core/flows/production';
import { Area, Facts, Note, NumField, Page, PickField, Section, Sheet, Status, Table, Tabs, Text } from '../kit';
import { useCan, useCol, useRoute, useSession } from '../store';

const TESTS: [keyof TestResult['tests'], string][] = [['colour', 'Colour'], ['smell', 'Smell'], ['appearance', 'Appearance'], ['purity', 'Purity'], ['moisture', 'Moisture'], ['packaging', 'Packaging']];

function TestSheet({ g, onClose }: { g: Intake; onClose: () => void }) {
  const { ctx } = useSession();
  const [day, setDay] = useState(today());
  const [r, setR] = useState<TestResult[]>(g.lines.map((l) => ({ m: l.m, accepted: l.arrived, sample: 0, sampleAt: '', sampleUntil: l.exp ?? addDays(today(), 365), remarks: '', tests: { ...l.tests } })));
  const up = (i: number, p: Partial<TestResult>) => setR(r.map((x, k) => (k === i ? { ...x, ...p } : x)));
  return (
    <Sheet wide title={`Test delivery ${g.id}`} onClose={onClose} saveLabel="Save results and release" done="Results saved. Accepted goods are now in stock" onSave={() => testGoods(ctx, g.id, { date: day, results: r }).then(() => true)}>
      <div className="form"><Text label="Tested on" type="date" value={day} onChange={setDay} max={today()} /></div><div style={{ height: 14 }} />
      {g.lines.map((l, i) => <div className="blockline" key={l.m}><h3>{l.name}: {num(l.arrived)} {l.unit} arrived</h3>
        <div className="form three">{TESTS.map(([k, label]) => <Text key={k} label={label} value={r[i].tests[k]} onChange={(v) => up(i, { tests: { ...r[i].tests, [k]: v } })} />)}</div>
        <div className="form"><NumField label={`Accepted (${l.unit})`} value={r[i].accepted} onChange={(accepted) => up(i, { accepted })} hint={l.arrived - r[i].accepted > 0 ? `${num(l.arrived - r[i].accepted)} ${l.unit} will be rejected` : 'All accepted'} />
          <NumField label={`Sample kept (${l.unit})`} value={r[i].sample} onChange={(sample) => up(i, { sample })} hint="Taken out of the accepted quantity" />
          <Text label="Sample kept at" value={r[i].sampleAt} onChange={(sampleAt) => up(i, { sampleAt })} placeholder="Quality Control Mini Laboratory" /><Text label="Keep sample until" type="date" value={r[i].sampleUntil} onChange={(sampleUntil) => up(i, { sampleUntil })} />
          <Area label="Remarks" value={r[i].remarks} onChange={(remarks) => up(i, { remarks })} hint={l.arrived > r[i].accepted ? 'Required: say why some was rejected.' : undefined} /></div></div>)}
    </Sheet>
  );
}

function InspectSheet({ b, onClose }: { b: Production; onClose: () => void }) {
  const { ctx } = useSession();
  const [v, set] = useState<Omit<QcResult, 'inspector'>>({ colour: '', aroma: '', appearance: '', texture: '', ph: '', brix: '', weight: '', packaging: '', remarks: '', approved: true, accepted: b.good, sampleQty: 0, sampleAt: '', sampleUntil: b.expiry ?? addDays(today(), 365), date: today() });
  const up = (p: Partial<typeof v>) => set({ ...v, ...p });
  const F: [keyof QcResult, string, string][] = [['colour', 'Colour', ''], ['aroma', 'Aroma', ''], ['appearance', 'Appearance', ''], ['texture', 'Texture', ''], ['ph', 'pH', 'If it applies'], ['brix', 'Brix', 'If it applies'], ['weight', 'Weight or volume', '250 g'], ['packaging', 'Packaging condition', '']];
  return (
    <Sheet wide title={`Check batch ${b.batchNo ?? b.id}`} onClose={onClose} saveLabel={v.approved ? 'Approve and add to stock' : 'Reject batch'} danger={!v.approved} done={v.approved ? 'Approved. Pieces are now in finished stock' : 'Batch rejected. Stock is unchanged'} onSave={() => inspectBatch(ctx, b.id, v).then(() => true)}>
      <p>{num(b.good)} pieces of <b>{b.productName}</b>, made {date(b.finishedOn)}.</p>
      <div className="form three">{F.map(([k, label, ph]) => <Text key={k} label={label} placeholder={ph} value={String(v[k as keyof typeof v] ?? '')} onChange={(x) => up({ [k]: x })} />)}<Text label="Checked on" type="date" value={v.date} onChange={(d) => up({ date: d })} max={today()} /></div>
      <div className="form"><PickField label="Decision" value={v.approved ? 'y' : 'n'} onChange={(x) => up({ approved: x === 'y' })} options={[['y', 'Approve'], ['n', 'Reject the batch']]} placeholder={null} wide />
        {v.approved && <><NumField label="Pieces going to stock" value={v.accepted} onChange={(accepted) => up({ accepted })} hint={b.good - v.accepted - v.sampleQty > 0 ? `${num(b.good - v.accepted - v.sampleQty)} will count as failed` : undefined} /><NumField label="Samples kept (pieces)" value={v.sampleQty} onChange={(sampleQty) => up({ sampleQty, accepted: Math.min(v.accepted, b.good - sampleQty) })} />
          <Text label="Samples kept at" value={v.sampleAt} onChange={(sampleAt) => up({ sampleAt })} placeholder="QC shelf 1" /><Text label="Keep samples until" type="date" value={v.sampleUntil} onChange={(sampleUntil) => up({ sampleUntil })} /></>}
        <Area label="Remarks" value={v.remarks} onChange={(remarks) => up({ remarks })} hint={v.approved ? undefined : 'Required: say what failed.'} /></div>
    </Sheet>
  );
}

export const QcFacts = ({ q }: { q: QcResult }) => <Facts items={[['Decision', <Status s={q.approved ? 'approved' : 'rejected'} />], ['Checked by', q.inspector], ['Checked on', date(q.date)], ['Pieces accepted', num(q.accepted)], ['Colour', q.colour], ['Aroma', q.aroma], ['Appearance', q.appearance], ['Texture', q.texture], ['pH', q.ph], ['Brix', q.brix], ['Weight or volume', q.weight], ['Packaging', q.packaging], ['Samples kept', q.sampleQty ? `${num(q.sampleQty)} at ${q.sampleAt}, until ${date(q.sampleUntil)}` : ''], ['Remarks', q.remarks]]} />;

function IntakeDetail({ g }: { g: Intake }) {
  const can = useCan();
  const [open, setOpen] = useState(false);
  return (
    <Page title={`Delivery from ${g.supplierName}`} about={`${g.id}, arrived ${date(g.date)}`} back="quality" actions={g.status === 'testing' && can('materials.test') && <button className="btn primary" onClick={() => setOpen(true)}>Record test results</button>}>
      {g.status === 'testing' && <Note tone="warn">These goods are held. They enter stock after the test.</Note>}<div style={{ height: 14 }} />
      <Section><div style={{ height: 14 }} /><Facts items={[['Status', <Status s={g.status} />], ['Purchase', <a href={`#/purchases/${g.purchaseId}`}>{g.purchaseId}</a>], ['Supplier invoice', g.invoiceNo], ['Brought by', g.deliveredBy], ['Received by', g.createdByName], ['Tested by', g.testedBy], ['Tested on', date(g.testedOn)], ['Notes', g.note]]} /></Section>
      {g.lines.map((l) => <Section key={l.m} title={l.name}><Facts items={[['Arrived', `${num(l.arrived)} ${l.unit}`], ...(g.status === 'testing' ? [] : [['Accepted', `${num(l.accepted)} ${l.unit}`], ['Rejected', l.rejected ? <span className="bad-t">{num(l.rejected)} {l.unit}</span> : 'None'], ['Sample', l.sample ? `${num(l.sample)} ${l.unit} at ${l.sampleAt}, until ${date(l.sampleUntil)}` : 'None kept']] as [string, any][]), ['Lot', l.lotNo], ['Expires', date(l.exp)], ['Stored at', l.loc], ['Price', `${ugx(l.price)} per ${l.unit}`], ...TESTS.map(([k, label]) => [label, l.tests[k]] as [string, string]), ['Remarks', l.remarks]]} /></Section>)}
      {open && <TestSheet g={g} onClose={() => setOpen(false)} />}
    </Page>
  );
}
function BatchDetail({ b }: { b: Production }) {
  const can = useCan();
  const [open, setOpen] = useState(false);
  return (
    <Page title={b.productName} about={`${b.batchNo ?? b.id}, made ${date(b.finishedOn)}`} back="quality" actions={<><a className="btn" href={`#/production/${b.id}`}>Production record</a>{b.status === 'qc' && can('qc.approve') && <button className="btn primary" onClick={() => setOpen(true)}>Record quality check</button>}</>}>
      <Section title="Batch"><Facts items={[['Status', <Status s={b.status} />], ['Good pieces', num(b.good)], ['Lost', num(b.lost)], ['Loss reason', b.lossReason], ['Made by', b.responsible], ['Expires', date(b.expiry)], ['Formula', `${b.formulaName}, version ${b.formulaVersion}`]]} /></Section>
      {b.qc && <Section title="Quality check"><QcFacts q={b.qc} /></Section>}
      {open && <InspectSheet b={b} onClose={() => setOpen(false)} />}
    </Page>
  );
}

export default function Quality() {
  const [, id] = useRoute();
  const can = useCan();
  const [tab, setTab] = useState('todo');
  const intakes = useCol<Intake>('intakes', { orderBy: ['createdAt', 'desc'], limit: 300 }), production = useCol<Production>(can('production.view') ? 'production' : null, { orderBy: ['createdAt', 'desc'], limit: 300 });
  const batches = production.data.filter((b) => ['qc', 'completed', 'rejected'].includes(b.status));
  const samples = useMemo(() => [
    ...intakes.data.flatMap((g) => g.lines.filter((l) => l.sample > 0).map((l) => ({ id: `${g.id}-${l.m}`, to: `quality/${g.id}`, name: l.name, ref: g.id, from: g.supplierName, qty: `${num(l.sample)} ${l.unit}`, at: l.sampleAt, until: l.sampleUntil ?? '' }))),
    ...batches.filter((b) => b.qc?.sampleQty).map((b) => ({ id: b.id, to: `quality/${b.id}`, name: b.productName, ref: b.batchNo ?? b.id, from: 'Production', qty: `${num(b.qc!.sampleQty)} pieces`, at: b.qc!.sampleAt, until: b.qc!.sampleUntil })),
  ].sort((a, b) => a.until.localeCompare(b.until)), [intakes.data, batches]);
  if (id) {
    const g = intakes.data.find((x) => x.id === id), b = batches.find((x) => x.id === id);
    return g ? <IntakeDetail g={g} /> : b ? <BatchDetail b={b} /> : <Page title={intakes.loading || production.loading ? 'Loading' : 'Record not found'} back="quality">{null}</Page>;
  }
  const tests = intakes.data.filter((g) => g.status === 'testing'), checks = batches.filter((b) => b.status === 'qc');
  return (
    <Page title="Quality" about="Raw materials are tested when they arrive. Finished batches are checked before they can be sold.">
      <Tabs value={tab} onChange={setTab} tabs={[['todo', 'To do', tests.length + checks.length], ['in', 'Incoming materials'], ['out', 'Finished batches'], ['samples', 'Samples kept']]} />
      {tab === 'todo' && <><Section title="Deliveries to test"><Table rows={tests} loading={intakes.loading} to={(g) => `quality/${g.id}`} empty="No deliveries waiting." cols={[{ h: 'Supplier', c: (g) => g.supplierName }, { h: 'Materials', c: (g) => g.lines.map((l) => `${l.name}, ${num(l.arrived)} ${l.unit}`).join('; ') }, { h: 'Arrived', c: (g) => date(g.date) }, { h: 'Delivery', c: (g) => g.id }]} /></Section>
        <Section title="Batches to check"><Table rows={checks} loading={production.loading} to={(b) => `quality/${b.id}`} empty="No batches waiting." cols={[{ h: 'Product', c: (b) => b.productName }, { h: 'Pieces', num: true, c: (b) => num(b.good) }, { h: 'Made', c: (b) => date(b.finishedOn) }, { h: 'Batch', c: (b) => b.batchNo ?? b.id }]} /></Section></>}
      {tab === 'in' && <Section><Table rows={intakes.data} loading={intakes.loading} to={(g) => `quality/${g.id}`} empty="No deliveries yet." cols={[{ h: 'Supplier', c: (g) => <>{g.supplierName}<span className="sub">{g.lines.map((l) => l.name).join(', ')}</span></> }, { h: 'Delivery', c: (g) => g.id }, { h: 'Arrived', c: (g) => date(g.date) }, { h: 'Tested by', c: (g) => g.testedBy ?? '' }, { h: 'Result', c: (g) => <Status s={g.status} /> }]} /></Section>}
      {tab === 'out' && <Section><Table rows={batches} loading={production.loading} to={(b) => `quality/${b.id}`} empty="No batches yet." cols={[{ h: 'Product', c: (b) => b.productName }, { h: 'Batch', c: (b) => b.batchNo ?? b.id }, { h: 'Made', c: (b) => date(b.finishedOn) }, { h: 'Pieces', num: true, c: (b) => num(b.good) }, { h: 'Accepted', num: true, c: (b) => (b.qc ? num(b.qc.accepted) : '') }, { h: 'Result', c: (b) => <Status s={b.status} /> }]} /></Section>}
      {tab === 'samples' && <Section><Table rows={samples} to={(s) => s.to} empty="No samples kept yet." cols={[{ h: 'Sample of', c: (s) => s.name }, { h: 'Quantity', c: (s) => s.qty }, { h: 'Kept at', c: (s) => s.at }, { h: 'From', c: (s) => s.from }, { h: 'Record', c: (s) => s.ref }, { h: 'Keep until', c: (s) => <span className={s.until && s.until < today() ? 'warn-t' : ''}>{date(s.until)}{s.until && s.until < today() ? ', can be discarded' : ''}</span> }]} /></Section>}
    </Page>
  );
}
