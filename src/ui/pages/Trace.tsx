import { useEffect, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { Dispatch, Intake, Production } from '../../core/types';
import { date, num } from '../../core/format';
import { save } from '../../core/files';
import { Facts, NumField, Page, Section, Sheet, Status, Table } from '../kit';
import { go, useAction, useCan, useRecent, useRoute, useSession } from '../store';
import { QcFacts } from './Quality';

async function labels(b: Production, count: number) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const qr = qrcode(0, 'M'); qr.addData(`${location.origin}${location.pathname}#/trace/${b.id}`); qr.make();
  const n = qr.getModuleCount(), size = 22 / n;
  for (let i = 0; i < count; i++) {
    const k = i % 24; if (i && !k) pdf.addPage();
    const x = 8 + (k % 3) * 66, y = 10 + Math.floor(k / 3) * 35;
    pdf.setFillColor(0, 0, 0); for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) pdf.rect(x + 2 + c * size, y + 3 + r * size, size + 0.02, size + 0.02, 'F');
    pdf.setFont('helvetica', 'bold').setFontSize(8.5); pdf.text(pdf.splitTextToSize(b.productName, 34).slice(0, 3), x + 27, y + 7);
    pdf.setFont('helvetica', 'normal').setFontSize(8); pdf.text([`Batch ${b.batchNo ?? b.id}`, `Made ${date(b.finishedOn)}`, b.expiry ? `Expires ${date(b.expiry)}` : ''], x + 27, y + 18);
  }
  save(pdf.output('blob'), `Labels ${b.id}.pdf`);
}

export default function Trace() {
  const [, id] = useRoute();
  const can = useCan();
  const { db } = useSession();
  const { data, loading } = useRecent<Production>('production', 'production.view', 500);
  const dispatches = useRecent<Dispatch>('dispatches', 'dispatch.view', 1000).data;
  const [intakes, setIntakes] = useState<Record<string, Intake>>({});
  const [text, setText] = useState(''), [print, setPrint] = useState(false), [count, setCount] = useState(24);
  const { run } = useAction();
  const b = data.find((x) => x.id === id || (!!id && x.batchNo === id));
  const canIntake = can('purchases.view') || can('materials.test');
  useEffect(() => {
    if (!b || !canIntake) return;
    const ids = [...new Set(b.lines.flatMap((l) => l.lots.map((x) => x.id)).filter((x) => x.startsWith('GRN-')))];
    Promise.all(ids.map((x) => db.get(`intakes/${x}`))).then((r) => setIntakes(Object.fromEntries(r.filter(Boolean).map((g: any) => [g.id, g])))).catch(() => {});
  }, [b?.id, b?.status, db]); // eslint-disable-line
  if (!b) {
    const hits = data.filter((x) => ['qc', 'completed', 'rejected'].includes(x.status) && (!text || `${x.id} ${x.batchNo} ${x.productName}`.toLowerCase().includes(text.toLowerCase())));
    return <Page title="Trace a batch" about="Start from the batch number on the product. See what went into it, who checked it, and who received it.">
      <Section><div className="toolbar"><label className="search" style={{ maxWidth: 460 }}><input autoFocus placeholder="Batch number or product" aria-label="Batch number or product" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) go(`trace/${hits[0].id}`); }} /></label></div><Table rows={hits} loading={loading} to={(x) => `trace/${x.id}`} empty={id ? `No batch called ${id}.` : 'No finished batches match.'} limit={20} cols={[{ h: 'Batch', c: (x) => x.batchNo ?? x.id }, { h: 'Product', c: (x) => x.productName }, { h: 'Made', c: (x) => date(x.finishedOn) }, { h: 'Status', c: (x) => <Status s={x.status} /> }]} /></Section></Page>;
  }
  const sent = dispatches.filter((d) => d.status !== 'cancelled').flatMap((d) => d.lines.flatMap((l) => l.lots.filter((x) => x.id === b.id).map((x) => ({ id: d.id, d, qty: x.qty }))));
  const total = sent.reduce((a, s) => a + s.qty, 0);
  return (
    <Page title={`Trace ${b.batchNo ?? b.id}`} about={`${b.productName}, record ${b.id}`} back="trace" actions={<><a className="btn" href={`#/production/${b.id}`}>Production record</a><button className="btn" onClick={() => setPrint(true)}>Print QR labels</button></>}>
      <Section title="The story of this batch"><ol className="trail">
        <li><h3>Materials</h3><div className="table-wrap keep"><table><thead><tr><th>Material</th><th className="num">Used</th><th>Lot</th><th>Supplier and test</th></tr></thead><tbody>{b.lines.flatMap((l) => l.lots.map((x) => { const g = intakes[x.id]; const t = g?.lines.find((y) => y.m === l.m); return <tr key={l.m + x.id}><td>{l.name}</td><td className="num">{num(x.qty)} {l.unit}</td><td>{x.no}{x.exp && <span className="sub">expires {date(x.exp)}</span>}</td><td>{g ? <><a href={`#/quality/${g.id}`}>{g.supplierName}</a><span className="sub">arrived {date(g.date)}, tested by {g.testedBy}{t?.sample ? `, sample at ${t.sampleAt}` : ''}</span></> : x.id.startsWith('GRN-') ? 'Delivery record' : 'Opening stock'}</td></tr>; }))}</tbody></table></div></li>
        <li><h3>Production</h3><Facts items={[['Made', date(b.finishedOn)], ['Responsible', b.responsible], ['Formula', `${b.formulaName}, version ${b.formulaVersion}`], ['Good pieces', num(b.good)], ['Lost', b.lost ? `${num(b.lost)}: ${b.lossReason}` : 'None'], ['Expires', date(b.expiry)]]} /></li>
        <li><h3>Quality check</h3>{b.qc ? <QcFacts q={b.qc} /> : <p>Not checked yet.</p>}</li>
        <li><h3>Customers</h3>{!can('dispatch.view') ? <p>Your account cannot see dispatches.</p> : sent.length ? <><p>{num(total)} pieces went to {new Set(sent.map((s) => s.d.customerId)).size} customers.</p><div className="table-wrap keep"><table><tbody>{sent.map((s, i) => <tr key={i}><td><a href={`#/dispatch/${s.id}`}>{s.d.customerName}</a><span className="sub">{s.d.destination}{s.d.phone ? `, ${s.d.phone}` : ''}</span></td><td>{date(s.d.date)}</td><td className="num">{num(s.qty)}</td><td><Status s={s.d.status} /></td></tr>)}</tbody></table></div></> : <p>None of this batch has been sent out.</p>}</li>
      </ol></Section>
      {print && <Sheet title="Print QR labels" onClose={() => setPrint(false)} saveLabel="Make PDF" done="Labels ready" onSave={async () => { await run(() => labels(b, Math.min(480, Math.max(1, Math.round(count))))); return true; }}><p>Scanning a label opens this page. A signed-in account is needed to read it.</p><div className="form"><NumField label="How many labels" value={count} onChange={setCount} hint="24 fit on an A4 sheet" wide /></div></Sheet>}
    </Page>
  );
}
