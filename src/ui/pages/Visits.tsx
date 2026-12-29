import { useEffect, useMemo, useState } from 'react';
import type { AppUser, AuditEntry, Invite, Visit } from '../../core/types';
import { ROLES } from '../../core/perms';
import { dateTime } from '../../core/format';
import { GAP } from '../../core/flows/visits';
import { Facts, Note, Page, Pick, Section, Table } from '../kit';
import { useAll, useCan, useCol, useRoute } from '../store';

const NOW = 6 * 60_000;
const time = (ms: number) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kampala' });
const stay = (v: Visit) => { const m = Math.round((v.seen - v.start) / 60000); return m < 1 ? 'Under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
/** Work counts towards a visit until the next one by the same person starts, or half an hour after they were last seen. */
const upTo = (v: Visit, all: Visit[]) => Math.min(v.seen + GAP, ...all.filter((x) => x.uid === v.uid && x.start > v.start).map((x) => x.start));

function Detail({ v, all }: { v: Visit; all: Visit[] }) {
  const end = upTo(v, all);
  const q = useMemo(() => ({ where: [['at', '>=', new Date(v.start - 2000)], ['at', '<=', new Date(end)]] as any, orderBy: ['at', 'asc'] as ['at', 'asc'] }), [v.start, end]);
  const { data, loading, error } = useCol<AuditEntry>('audit', q);
  const did = data.filter((a) => a.uid === v.uid && a.at < end);
  const trail = [
    { at: v.start, what: v.fresh ? 'Signed in' : 'Opened the app, already signed in', kind: '' },
    ...did.map((a) => ({ at: a.at, what: a.summary, kind: 'Changed' })), ...v.files.map((f) => ({ at: f.at, what: f.what, kind: 'Downloaded' })),
  ].sort((a, b) => a.at - b.at);
  // A change can be newer than the last heartbeat, so the end of the visit is whichever came later.
  const seen = Math.max(v.seen, trail[trail.length - 1].at), here = !v.out && Date.now() - seen < NOW;
  trail.push({ at: seen, what: v.out ? 'Signed out' : here ? 'Still in the app' : 'Last seen', kind: '' });
  return (
    <Page title={v.name} about={`${dateTime(v.start)}, ${v.device}`} back="visits">
      <Section title="This visit"><Facts items={[['Email', v.email], ['Came in', dateTime(v.start)], ['Last seen', here ? 'In the app now' : time(seen)], [here ? 'Here for' : 'Stayed', stay({ ...v, seen })], ['Left by', here ? '' : v.out ? 'Signing out' : 'Closing or leaving the app'], ['Changes made', String(did.length)], ['Files downloaded', String(v.files.length)], ['Pages opened', v.opened.join(', ') || 'None recorded']]} /></Section>
      <Section title="What they did">{error && <Note tone="bad">{error}</Note>}<Table rows={trail.map((t, i) => ({ ...t, id: String(i) }))} loading={loading} limit={500} cols={[{ h: 'What happened', c: (t) => t.what }, { h: 'Type', c: (t) => t.kind }, { h: 'Time', c: (t) => time(t.at) }]} />{!loading && !did.length && <p className="pad">They looked around but changed nothing.</p>}</Section>
    </Page>
  );
}

export default function Visits() {
  const [, id] = useRoute();
  const can = useCan();
  const [n, setN] = useState(100), [who, setWho] = useState('');
  const { data, loading, error } = useCol<Visit>('visits', { orderBy: ['start', 'desc'], limit: n });
  const audit = useCol<AuditEntry>('audit', { orderBy: ['at', 'desc'], limit: 500 });
  const users = useAll<AppUser & { id: string }>('users', 'users.manage').data, invites = useAll<Invite>('invites', 'users.manage').data;
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(t); }, []);
  if (id) { const v = data.find((x) => x.id === id); return v ? <Detail v={v} all={data} /> : <Page title={loading ? 'Loading' : 'Visit not found'} back="visits">{null}</Page>; }

  const oldest = audit.data.length < 500 ? 0 : audit.data[audit.data.length - 1].at;
  const changes = (v: Visit) => { if (audit.loading || v.start < oldest) return null; const end = upTo(v, data); return audit.data.filter((a) => a.uid === v.uid && a.at >= v.start - 2000 && a.at < end).length; };
  const inside = (v?: Visit) => !!v && !v.out && now - v.seen < NOW;
  const known = new Map<string, { id: string; name: string; email: string; role: string; active: boolean }>();
  for (const u of users) known.set(u.id, { id: u.id, name: u.name, email: u.email, role: ROLES[u.role]?.label ?? u.role, active: u.active });
  for (const v of data) if (!known.has(v.uid)) known.set(v.uid, { id: v.uid, name: v.name, email: v.email, role: '', active: true });
  const people = [...known.values()].map((p) => ({ ...p, last: data.find((v) => v.uid === p.id), visits: data.filter((v) => v.uid === p.id).length, change: audit.data.find((a) => a.uid === p.id) }));
  const waiting = invites.filter((i) => !users.some((u) => u.email === i.email));
  const rows = data.filter((v) => !who || v.uid === who);
  return (
    <Page title="Sign-ins" about="Who came into the app, on what device, for how long, and what they did. Open a visit to see every step.">
      {error && <Note tone="bad">{error}</Note>}
      <Section title="People"><Table loading={loading} rows={[...people.map((p) => ({ ...p, wait: false })).sort((a, b) => (b.last?.seen ?? 0) - (a.last?.seen ?? 0)), ...waiting.map((i) => ({ id: i.email, name: i.name || i.email, email: i.email, role: ROLES[i.role]?.label ?? i.role, active: true, last: undefined, visits: 0, change: undefined, wait: true }))]} cols={[
        { h: 'Person', c: (p) => <>{p.name}<span className="sub">{[p.role, p.email].filter(Boolean).join(', ')}</span></> },
        { h: 'Now', c: (p) => (p.wait ? <span className="status warn">Has not signed in yet</span> : !p.active ? <span className="status off">Access removed</span> : inside(p.last) ? <span className="status good">In the app</span> : <span className="status off">Away</span>) },
        { h: 'Last seen', c: (p) => (p.last ? dateTime(p.last.seen) : p.wait ? '' : 'Not since recording began') },
        { h: 'Visits', num: true, c: (p) => p.visits || '' },
        { h: 'Last change', c: (p) => p.change ? <>{p.change.summary}<span className="sub">{dateTime(p.change.at)}</span></> : '' }]} /></Section>
      <Section title="Visits" side={<Pick label="Person" value={who} onChange={setWho} placeholder="Everyone" options={people.map((p) => [p.id, p.name])} />}>
        <Table rows={rows} loading={loading} to={(v) => `visits/${v.id}`} empty="No visits recorded yet." limit={1000} cols={[
          { h: 'Person', c: (v) => <>{v.name}{inside(v) && <span className="sub good-t">In the app now</span>}</> }, { h: 'Came in', c: (v) => <>{dateTime(v.start)}<span className="sub">{v.fresh ? 'Signed in' : 'Already signed in'}</span></> },
          { h: 'Stayed', c: (v) => stay(v) }, { h: 'Device', c: (v) => v.device }, { h: 'Changes', num: true, c: (v) => changes(v) ?? 'Open to see' }, { h: 'Downloads', num: true, c: (v) => v.files.length || '' }]} />
        {data.length >= n && <button className="btn quiet wide" onClick={() => setN(n + 200)}>Load older visits</button>}</Section>
      {can('users.manage') && <p className="about">Visits are recorded from 29 December 2026 onward. For earlier work, see the <a href="#/activity">activity log</a>. To change what someone may do, go to <a href="#/people">People</a>.</p>}
    </Page>
  );
}
