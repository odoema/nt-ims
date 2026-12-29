import { useEffect, useState } from 'react';
import type { Company, Lists } from '../../core/types';
import { loadCatalogue, saveCompany, saveLists } from '../../core/flows/admin';
import { CARRIERS, STORAGE } from '../suggest';
import { CATALOGUE } from '../../core/catalogue';
import { integrityCheck } from '../../core/integrity';
import { today } from '../../core/format';
import { IMPORT_COLUMNS, importList } from '../../core/importer';
import { save } from '../../core/files';
import { Area, Note, NumField, Page, Section, Text } from '../kit';
import { toast, useAction, useCan, useCol, useCompany, useSession } from '../store';

const COLLECTIONS = ['settings', 'users', 'invites', 'materials', 'products', 'formulas', 'production', 'suppliers', 'purchases', 'intakes', 'customers', 'orders', 'payments', 'dispatches', 'outlets', 'outletEvents', 'records', 'attachments', 'adjustments', 'journals', 'audit', 'costings', 'visits', 'counters'];

function ImportList() {
  const { ctx } = useSession();
  const { busy, error, run } = useAction();
  const [at, setAt] = useState('');
  const [r, setR] = useState<Awaited<ReturnType<typeof importList>> | null>(null);
  const load = (text: string) => run(async () => { setR(null); setR(await importList(ctx, text, (n, of) => setAt(`${n} of ${of}`))); });
  return (
    <Section title="Import a list"><p>Add many materials, products, contacts, formulas, past dispatches or old records from a CSV file. Save it from Excel or Google Sheets as CSV. Codes and names already in the system are left alone.</p>
      <div className="pad actions"><label className="btn">{busy ? `Adding ${at}` : 'Choose CSV file'}<input className="sr" type="file" accept=".csv,text/csv,text/plain" disabled={busy} onChange={async (e) => { const f = e.target.files?.[0]; if (f) { const text = await f.text(); load(text); } }} /></label><button className="btn quiet" onClick={() => save(new Blob([`${IMPORT_COLUMNS.join(',')}\nraw,RM-EXAMPLE,Example material,Butters and oils,kg,0,0,,,,\n`], { type: 'text/csv' }), 'NT-IMS import template.csv')}>Download template</button></div>
      {error && <Note tone="bad">{error}</Note>}{r && <Note tone={r.problems.length ? 'warn' : 'info'}>{[`${r.added.length} added.`, r.skipped.length ? `${r.skipped.length} already there.` : '', ...r.problems].filter(Boolean).join('\n')}</Note>}
    </Section>
  );
}

const LISTS: [keyof Lists, string, string][] = [['people', 'People', 'Who makes, signs, sells or carries'], ['places', 'Places', 'Towns goods are sent to'], ['storage', 'Storage areas', ''], ['carriers', 'Buses and vehicles', '']];
function DropdownLists() {
  const { ctx } = useSession();
  const { busy, error, run } = useAction();
  const saved = useCol<Lists & { id: string }>('settings').data.find((x) => x.id === 'lists');
  const [v, set] = useState<Partial<Record<keyof Lists, string>>>({});
  const at = (k: keyof Lists) => v[k] ?? (saved?.[k] ?? { people: [], places: [], storage: STORAGE, carriers: CARRIERS }[k]).join('\n');
  const split = (k: keyof Lists) => at(k).split('\n');
  return (
    <Section title="Dropdown lists"><p>One choice on each line. Names already used in the records are added by themselves.</p>
      <div className="pad"><div className="form">{LISTS.map(([k, label, hint]) => <label className="field" key={k}><span>{label}</span><textarea rows={6} value={at(k)} onChange={(e) => set({ ...v, [k]: e.target.value })} />{hint && <small>{hint}</small>}</label>)}</div>
        <div className="actions" style={{ marginTop: 12 }}><button className="btn" disabled={busy} onClick={() => run(async () => { await saveLists(ctx, { people: split('people'), places: split('places'), storage: split('storage'), carriers: split('carriers') }); set({}); }, 'Lists saved')}>Save lists</button></div>{error && <Note tone="bad">{error}</Note>}</div>
    </Section>
  );
}

export default function Settings() {
  const { ctx, db } = useSession();
  const can = useCan();
  const co = useCompany();
  const [v, set] = useState<Company>({ name: 'Nile Tropical Industries Ltd', address: '', phone: '', email: '', tin: '', payTo: '', expiryDays: 60 });
  const form = useAction(), list = useAction(), back = useAction(), check = useAction();
  const [issues, setIssues] = useState<string[] | null>(null);
  useEffect(() => { if (co) set({ name: co.name, address: co.address, phone: co.phone, email: co.email, tin: co.tin, payTo: co.payTo, expiryDays: co.expiryDays }); }, [co?.name, co?.address, co?.phone, co?.email, co?.tin, co?.payTo, co?.expiryDays]); // eslint-disable-line
  const up = (p: Partial<Company>) => set({ ...v, ...p });
  const gather = async () => {
    const out: Record<string, any[]> = {};
    for (const c of COLLECTIONS) out[c] = await db.list(c);
    for (const f of out.formulas) out[`formulas/${f.id}/versions`] = await db.list(`formulas/${f.id}/versions`);
    return { blob: new Blob([JSON.stringify({ app: 'NT-IMS', format: 1, takenOn: new Date().toISOString(), collections: out })], { type: 'application/json' }), name: `NT-IMS backup ${today()}.json` };
  };
  return (
    <Page title="Settings">
      {can('settings.edit') && <Section title="Company details"><form className="pad" onSubmit={(e) => { e.preventDefault(); form.run(() => saveCompany(ctx, v), 'Company details saved'); }}><p style={{ marginBottom: 14 }}>These print on invoices, receipts and delivery notes.</p><div className="form"><Text label="Company name" value={v.name} onChange={(name) => up({ name })} /><Text label="Address" value={v.address} onChange={(address) => up({ address })} /><Text label="Phone" value={v.phone} onChange={(phone) => up({ phone })} /><Text label="Email" value={v.email} onChange={(email) => up({ email })} /><Text label="TIN" value={v.tin} onChange={(tin) => up({ tin })} /><NumField label="Warn before expiry (days)" value={v.expiryDays} onChange={(expiryDays) => up({ expiryDays })} /><Area label="How customers pay" value={v.payTo} onChange={(payTo) => up({ payTo })} hint="For example the mobile money number and name. It prints on every invoice." /></div>{form.error && <Note tone="bad">{form.error}</Note>}<div className="actions" style={{ marginTop: 14 }}><button className="btn primary" disabled={form.busy}>Save details</button></div></form></Section>}
      {can('products.edit') && can('products.price') && <Section title="Product list"><p>Adds {CATALOGUE.length} Nile Tropical products with the codes your team uses in the dispatch book. Stock starts at zero. Products you already have are left alone.</p><div className="pad actions"><button className="btn" disabled={list.busy} onClick={() => list.run(() => loadCatalogue(ctx), (n) => (n === true as any || !n ? 'All products were already there' : `${n} products added`))}>{list.busy ? 'Adding' : 'Load product list'}</button>{list.error && <Note tone="bad">{list.error}</Note>}</div></Section>}
      {can('materials.edit') && can('products.edit') && can('customers.edit') && can('suppliers.edit') && <ImportList />}
      {can('settings.edit') && <DropdownLists />}
      {can('backup.export') && <Section title="Backup"><p>A full copy of the company’s records in one file. Keep it private: it holds formulas, prices and customer details.</p><div className="pad actions"><button className="btn" disabled={back.busy} onClick={() => back.run(async () => { const b = await gather(); save(b.blob, b.name); }, 'Backup downloaded')}>Download backup</button>{db.mode === 'live' && <button className="btn" disabled={back.busy} onClick={() => back.run(async () => { const b = await gather(); await (await import('../../core/firebase')).saveToDrive(b.blob, b.name); toast('Backup saved in your Google Drive'); })}>Save backup to Google Drive</button>}{back.busy && <span>Collecting records</span>}{back.error && <Note tone="bad">{back.error}</Note>}</div></Section>}
      {can('ledger.view') && can('orders.view') && <Section title="Check the books"><p>Adds up every stock movement ever made and compares it with what the system shows on the shelf.</p><div className="pad actions"><button className="btn" disabled={check.busy} onClick={() => check.run(async () => { const [m, p, j, o] = await Promise.all(['materials', 'products', 'journals', 'orders'].map((c) => db.list(c))); setIssues(integrityCheck(m, p, j, o)); })}>{check.busy ? 'Checking' : 'Run check'}</button>{check.error && <Note tone="bad">{check.error}</Note>}</div>{issues && (issues.length ? <Note tone="bad">{issues.join('\n')}</Note> : <Note>The books agree. Every balance matches its history.</Note>)}</Section>}
      <Section title="About"><p>NT-IMS, the Nile Tropical Inventory Management System. Authored by <a href="https://brianodoch.com" target="_blank" rel="noreferrer">brianodoch.com</a>.</p></Section>
    </Page>
  );
}
