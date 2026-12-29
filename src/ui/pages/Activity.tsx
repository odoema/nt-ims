import { useState } from 'react';
import type { AuditEntry } from '../../core/types';
import { dateTime } from '../../core/format';
import { match, Page, Search, Section, Table } from '../kit';
import { useCol } from '../store';

export default function Activity() {
  const [n, setN] = useState(200), [q, setQ] = useState('');
  const { data, loading, error } = useCol<AuditEntry>('audit', { orderBy: ['at', 'desc'], limit: n });
  return (
    <Page title="Activity log" about="Everything anyone has done, newest first. The database refuses any change that does not leave an entry here, and entries cannot be edited or deleted.">
      <Section><div className="toolbar"><Search value={q} onChange={setQ} placeholder="Search person, record or action" /></div><Table rows={data.filter((a) => match(q, a.name, a.summary, a.ref, a.entity, a.action))} loading={loading} empty={error ?? 'No activity yet.'} limit={1000} cols={[{ h: 'What happened', c: (a) => a.summary }, { h: 'Who', c: (a) => a.name }, { h: 'When', c: (a) => dateTime(a.at) }, { h: 'Record', c: (a) => a.ref }]} />{data.length >= n && <button className="btn quiet wide" onClick={() => setN(n + 300)}>Load older entries</button>}</Section>
    </Page>
  );
}
