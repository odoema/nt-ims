import { useState } from 'react';
import type { RecordBook } from '../../core/types';
import { date, num, ugx } from '../../core/format';
import { match, Page, PickField, Search, Section, Table } from '../kit';
import { useAll } from '../store';

export default function Records() {
  const { data, loading, error } = useAll<RecordBook>('records', 'audit.view');
  const [q, setQ] = useState(''), [kind, setKind] = useState(''), [limit, setLimit] = useState(100);
  const all = data.flatMap((b) => b.rows.map((r) => ({ ...r, id: r.ref })));
  const kinds = [...new Set(all.map((r) => r.kind).filter(Boolean))].sort();
  const rows = all.filter((r) => (!kind || r.kind === kind) && match(q, r.text, r.from, r.ref, r.date)).sort((a, b) => b.date.localeCompare(a.date) || a.ref.localeCompare(b.ref, undefined, { numeric: true }));
  return (
    <Page title="Old records" about="Messages, receipts and reports from before this system. For looking up only. They do not change stock or money.">
      <Section><div className="toolbar"><Search value={q} onChange={(x) => { setQ(x); setLimit(100); }} placeholder="Search a product, person, amount or word" /><PickField label="Kind" value={kind} onChange={setKind} options={kinds.map((k) => [k, k])} placeholder="All kinds" /></div>
        <Table rows={rows.slice(0, limit)} loading={loading} empty={error ?? (all.length ? 'Nothing matches.' : 'No old records yet. Add them in Settings, Import a list.')} cols={[{ h: 'Record', c: (r) => <span style={{ whiteSpace: 'pre-line', fontWeight: 400, overflowWrap: 'anywhere' }}>{r.text}</span> }, { h: 'Date', c: (r) => date(r.date) }, { h: 'From', c: (r) => r.from }, { h: 'Kind', c: (r) => r.kind }, { h: 'Amount', num: true, c: (r) => (r.amount ? ugx(r.amount) : '') }, { h: 'Ref', c: (r) => r.ref }]} />
        {rows.length > limit && <div className="pad"><button className="btn" onClick={() => setLimit(limit + 200)}>Show more, {num(rows.length - limit)} left</button></div>}</Section>
    </Page>
  );
}
