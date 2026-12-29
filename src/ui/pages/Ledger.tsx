import { useState } from 'react';
import type { Adjustment, Journal, StockKind } from '../../core/types';
import { date, dateTime, JOURNAL_LABEL, num } from '../../core/format';
import { decideAdjustment } from '../../core/flows/stock';
import { AskReason, Facts, match, Page, Pick, Search, Section, Sheet, Status, Table, Tabs } from '../kit';
import { go, useCan, useCol, useRecent, useRoute, useSession } from '../store';

const Change = ({ d, unit }: { d: number; unit: string }) => <span className={d > 0 ? 'good-t' : d < 0 ? 'bad-t' : ''}>{d > 0 ? '+' : ''}{num(d)} {unit}</span>;
const flat = (js: Journal[]) => js.flatMap((j) => Object.entries(j.lines).map(([key, l]) => ({ id: `${j.id}-${key}`, j, l, key })));

export function ItemLedger({ k, id }: { k: StockKind; id: string }) {
  const { data, loading } = useRecent<Journal>('journals', 'ledger.view', 500);
  const rows = flat(data).filter((r) => r.key === `${k}:${id}`);
  return <Section title="Movement history"><Table rows={rows} loading={loading} empty="No movements yet." limit={15} cols={[
    { h: 'When', c: (r) => dateTime(r.j.at) }, { h: 'What', c: (r) => JOURNAL_LABEL[r.j.type] }, { h: 'Change', num: true, c: (r) => <Change d={r.l.d} unit={r.l.unit} /> }, { h: 'Balance', num: true, c: (r) => num(r.l.bal) },
    { h: 'Lots', c: (r) => r.l.lots.map((x) => x.no).join(', ') }, { h: 'Reason', c: (r) => <>{r.j.reason}<span className="sub">{r.j.ref}, {r.j.byName}</span></> },
  ]} /></Section>;
}

export default function Ledger() {
  const [, id] = useRoute();
  const can = useCan();
  const { ctx } = useSession();
  const [tab, setTab] = useState(id.startsWith('ADJ') || !can('ledger.view') ? 'adjust' : 'moves');
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [no, setNo] = useState(false);
  const journals = useRecent<Journal>('journals', 'ledger.view', 500);
  const adj = useCol<Adjustment>('adjustments', { orderBy: ['createdAt', 'desc'], limit: 300 });
  const open = adj.data.find((a) => a.id === id);
  const waiting = adj.data.filter((a) => a.status === 'pending').length;
  const rows = flat(journals.data).filter((r) => (!type || r.j.type === type) && match(q, r.l.name, r.l.id, r.j.ref, r.j.reason, r.j.byName, ...r.l.lots.map((x) => x.no)));
  return (
    <Page title="Stock movements" about="Every change to stock, who made it and why. Entries can be added but never edited or deleted.">
      <Tabs value={tab} onChange={setTab} tabs={[...(can('ledger.view') ? [['moves', 'History'] as [string, string]] : []), ['adjust', 'Counts and adjustments', waiting]]} />
      {tab === 'moves' ? <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search item, batch, person or reason" /><Pick label="Movement type" value={type} onChange={setType} placeholder="All movements" options={Object.entries(JOURNAL_LABEL)} /></div>
        <Table rows={rows} loading={journals.loading} empty="No movements match." cols={[
          { h: 'Item', c: (r) => <>{r.l.name}<span className="sub">{r.l.id}</span></> }, { h: 'When', c: (r) => dateTime(r.j.at) }, { h: 'What', c: (r) => JOURNAL_LABEL[r.j.type] }, { h: 'Change', num: true, c: (r) => <Change d={r.l.d} unit={r.l.unit} /> },
          { h: 'Balance after', num: true, c: (r) => num(r.l.bal) }, { h: 'Lots', c: (r) => r.l.lots.map((x) => x.no).join(', '), hide: true }, { h: 'Reason', c: (r) => <>{r.j.reason}<span className="sub">{r.j.ref}, {r.j.byName}</span></> },
        ]} /></Section>
        : <Section><Table rows={adj.data} loading={adj.loading} to={(a) => `ledger/${a.id}`} empty="No counts or adjustments yet. Open a material or product and choose Count or adjust." cols={[
          { h: 'Reference', c: (a) => a.id }, { h: 'Date', c: (a) => date(a.date) }, { h: 'Kind', c: (a) => JOURNAL_LABEL[a.type] }, { h: 'Items', c: (a) => a.lines.map((l) => `${l.name} ${l.d > 0 ? '+' : ''}${num(l.d)} ${l.unit}`).join(', ') },
          { h: 'Reason', c: (a) => a.reason }, { h: 'By', c: (a) => a.createdByName }, { h: 'Status', c: (a) => <Status s={a.status} label={a.status === 'pending' ? 'Needs approval' : undefined} /> },
        ]} /></Section>}
      {open && !no && <Sheet title={`${JOURNAL_LABEL[open.type]}, ${open.id}`} onClose={() => go('ledger')} onSave={open.status === 'pending' && can('stock.approve') ? () => decideAdjustment(ctx, open.id, true, '').then(() => true) : undefined} saveLabel="Approve and update stock" done="Approved. Stock updated"
        extra={open.status === 'pending' && can('stock.approve') && <button type="button" className="btn" onClick={() => setNo(true)}>Reject</button>}>
        <Facts items={[['Status', <Status s={open.status} label={open.status === 'pending' ? 'Needs approval' : undefined} />], ['Requested by', open.createdByName], ['When', dateTime(open.createdAt)], ['Reason', open.reason], ['Decided by', open.decidedBy], ['Note', open.decisionNote]]} />
        <h3>Changes</h3>{open.lines.map((l, i) => <p key={i}><b>{l.name}</b>, {l.lotNo || 'new lot'}: <Change d={l.d} unit={l.unit} />{l.counted != null && `, counted ${num(l.counted)}`}</p>)}
      </Sheet>}
      {open && no && <AskReason title="Reject this adjustment" about="Stock will not change. The person who asked will see your reason." saveLabel="Reject" done="Rejected" onClose={() => setNo(false)} onSave={(r) => decideAdjustment(ctx, open.id, false, r).then(() => { go('ledger'); return true; })} />}
    </Page>
  );
}
