import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import type { Db } from '../core/db';
import type { AppUser } from '../core/types';
import type { Access } from '../core/firebase';
import { ROLES } from '../core/perms';
import { SessionProvider, Toasts, useAction, useCan, useCol, useCompany, useRoute, useSession, useAll, useRecent } from './store';
import { buildAlerts, type Alert } from '../core/alerts';
import type { Adjustment, Dispatch, Intake, Material, Order, Product, Production, Purchase } from '../core/types';
import { Icon, Note, Sheet } from './kit';
import { endVisit, useVisit } from './visit';
import { Tips } from './charts';
import { InstallButton, UpdateBar } from './install';
import { SuggestProvider } from './suggest';
import { Home } from './pages/Home';

const pages = {
  costing: lazy(() => import('./pages/Costing')), visits: lazy(() => import('./pages/Visits')),
  materials: lazy(() => import('./pages/Materials')), packaging: lazy(() => import('./pages/Materials')), purchases: lazy(() => import('./pages/Purchases')),
  quality: lazy(() => import('./pages/Quality')), formulas: lazy(() => import('./pages/Formulas')), production: lazy(() => import('./pages/Production')),
  products: lazy(() => import('./pages/Products')), orders: lazy(() => import('./pages/Orders')), dispatch: lazy(() => import('./pages/Dispatch')),
  setup: lazy(() => import('./pages/Setup')), records: lazy(() => import('./pages/Records')), outlets: lazy(() => import('./pages/Outlets')), partners: lazy(() => import('./pages/Partners')), ledger: lazy(() => import('./pages/Ledger')), reports: lazy(() => import('./pages/Reports')),
  trace: lazy(() => import('./pages/Trace')), people: lazy(() => import('./pages/People')), activity: lazy(() => import('./pages/Activity')), settings: lazy(() => import('./pages/Settings')),
};
type PageKey = keyof typeof pages;
const NAV: { group: string; items: [key: PageKey | '', label: string, icon: string, perm: string[]][] }[] = [
  { group: '', items: [['', 'Overview', 'home', []]] },
  { group: 'Make', items: [
    ['purchases', 'Purchases', 'purchases', ['purchases.view']], ['materials', 'Raw materials', 'materials', ['materials.view']], ['packaging', 'Packaging', 'pack', ['materials.view']],
    ['formulas', 'Formulas', 'formulas', ['formulas.view']], ['costing', 'Costing calculator', 'calc', ['costs.view']], ['production', 'Production', 'production', ['production.view']], ['quality', 'Quality', 'quality', ['qc.approve', 'materials.test']]] },
  { group: 'Sell', items: [
    ['products', 'Finished stock', 'products', ['products.view']], ['orders', 'Orders', 'orders', ['orders.view']], ['dispatch', 'Dispatch', 'dispatch', ['dispatch.view']], ['outlets', 'Outlets', 'outlets', ['dispatch.view']], ['partners', 'Contacts', 'partners', ['customers.view', 'suppliers.view']]] },
  { group: 'Check', items: [
    ['setup', 'Quick entry', 'plus', ['stock.adjust']], ['ledger', 'Stock movements', 'ledger', ['ledger.view', 'stock.adjust']], ['trace', 'Trace a batch', 'trace', ['production.view']], ['reports', 'Reports', 'reports', ['reports.view']]] },
  { group: 'Manage', items: [['people', 'People', 'people', ['users.manage']], ['records', 'Old records', 'records', ['audit.view']], ['visits', 'Sign-ins', 'door', ['audit.view']], ['activity', 'Activity log', 'activity', ['audit.view']], ['settings', 'Settings', 'settings', ['settings.edit', 'backup.export']]] },
];

/** Everything the bell and the overview need, limited to what this person may see. */
export function useAlerts(): Alert[] {
  const materials = useAll<Material>('materials', 'materials.view').data, products = useAll<Product>('products', 'products.view').data;
  const production = useRecent<Production>('production', 'production.view').data, orders = useRecent<Order>('orders', 'orders.view').data;
  const dispatches = useRecent<Dispatch>('dispatches', 'dispatch.view').data, purchases = useRecent<Purchase>('purchases', 'purchases.view').data;
  const intakes = useRecent<Intake>('intakes', 'purchases.view', 100).data, adjustments = useRecent<Adjustment>('adjustments', 'stock.approve', 100).data;
  const company = useCompany();
  return useMemo(() => buildAlerts({ materials, products, production, orders, dispatches, purchases, intakes, adjustments, company }), [materials, products, production, orders, dispatches, purchases, intakes, adjustments, company]);
}

function Shell() {
  const { user, db, signOut: leave } = useSession();
  const can = useCan();
  const [page] = useRoute();
  const [menu, setMenu] = useState(false);
  const [bell, setBell] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const alerts = useAlerts();
  const urgent = alerts.filter((a) => a.level !== 'info').length;
  useEffect(() => { const f = () => setOnline(navigator.onLine); addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f); }; }, []);
  useEffect(() => setMenu(false), [page]);
  const signOut = async () => { await endVisit(); leave(); };
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i[3].length || i[3].some(can)) })).filter((g) => g.items.length);
  const flat = groups.flatMap((g) => g.items);
  const quality = alerts.filter((a) => a.group === 'Quality').length;
  useVisit(flat.find((i) => i[0] === page)?.[1] ?? '');
  const Body = page ? pages[page as PageKey] : null;
  const allowed = !page || flat.some((i) => i[0] === page);
  const quick = [flat[0], ...['production', 'quality', 'products', 'orders', 'dispatch', 'materials'].map((k) => flat.find((i) => i[0] === k)).filter(Boolean).slice(0, 3)] as typeof flat;
  const link = (i: (typeof flat)[number]) => <a key={i[0]} href={`#/${i[0]}`} aria-current={page === i[0] ? 'page' : undefined}><Icon n={i[2]} />{i[1]}{i[0] === 'quality' && !!quality && <span className="count">{quality}</span>}</a>;
  return (
    <div className="shell">
      <aside className={`rail ${menu ? 'open' : ''}`}>
        <a className="brand" href="#/"><img src="logo.png" alt="" /><div><b>NT-IMS</b><span>Nile Tropical Industries</span></div>{menu && <button className="iconbtn" style={{ marginLeft: 'auto', color: '#fff' }} onClick={(e) => { e.preventDefault(); setMenu(false); }} aria-label="Close menu"><Icon n="close" /></button>}</a>
        <InstallButton className="rail-install" />
        <nav aria-label="Main">{groups.map((g) => <div key={g.group}>{g.group && <h3>{g.group}</h3>}{g.items.map(link)}</div>)}</nav>
        <div className="me"><div><b>{user.name}</b>{ROLES[user.role]?.label ?? user.role}</div><button className="iconbtn" onClick={signOut} aria-label={db.mode === 'demo' ? 'Leave demo' : 'Sign out'}><Icon n="out" /></button></div>
        <div className="credit">Authored by <a href="https://brianodoch.com" target="_blank" rel="noreferrer">brianodoch.com</a></div>
      </aside>
      <main>
        <div className="topbar">
          <span className="crumb">Nile Tropical<i>/</i><b>{flat.find((i) => i[0] === page)?.[1] ?? 'NT-IMS'}</b></span>
          <a className="mini" href="#/"><img src="logo.png" alt="" />NT-IMS</a>
          <button className="iconbtn" onClick={() => setBell(true)} aria-label={`Alerts, ${urgent} need attention`}><Icon n="bell" size={23} />{!!urgent && <span className="count">{urgent}</span>}</button>
        </div>
        {db.mode === 'demo' && <div className="banner"><span>Demo with invented figures. Nothing here is saved, and nothing touches the real system.</span><button onClick={signOut}>Leave demo</button></div>}
        {!online && <div className="banner"><span>You are offline. You can look things up. Saving will work again when the connection returns.</span></div>}
        <Suspense fallback={<div className="loading">Loading</div>}>
          {!page ? <Home alerts={alerts} /> : Body && allowed ? <Body /> : <div className="page"><h1>{Body ? 'Your account cannot open this page' : 'Page not found'}</h1><p className="about">{Body ? 'Ask an administrator if you need it for your work.' : 'The link may be old.'} <a href="#/">Go to the overview</a></p></div>}
        </Suspense>
      </main>
      <nav className="bottom" aria-label="Quick">{quick.map((i) => <a key={i[0]} href={`#/${i[0]}`} aria-current={page === i[0] ? 'page' : undefined}><Icon n={i[2]} size={23} />{i[1].split(' ')[0]}</a>)}<button onClick={() => setMenu(true)}><Icon n="more" size={23} />Menu</button></nav>
      {bell && <Sheet title="Alerts" onClose={() => setBell(false)}><AlertList alerts={alerts} onPick={() => setBell(false)} /></Sheet>}
      <UpdateBar /><Toasts /><Tips />
    </div>
  );
}
export function AlertList({ alerts, onPick, max }: { alerts: Alert[]; onPick?: () => void; max?: number }) {
  if (!alerts.length) return <p className="pad">Nothing needs attention right now.</p>;
  return <ul className="alerts">{alerts.slice(0, max).map((a, i) => <li key={i} className={a.level}><a href={`#/${a.to}`} onClick={onPick}><i /><div><b>{a.title}</b><small>{a.detail}</small></div></a></li>)}</ul>;
}

const River = () => <svg viewBox="0 0 700 300" preserveAspectRatio="none" aria-hidden="true"><path d="M0 60C160 20 210 170 380 130S560 40 700 90V300H0Z" fill="#3b3a39" /><path d="M0 150C140 90 240 230 400 190S580 120 700 170V300H0Z" fill="#605e5c" /><path d="M0 230C160 180 260 280 420 250S600 210 700 240V300H0Z" fill="#c9a500" /></svg>;

function Gate({ live, user, access, onDemo }: { live: boolean; user: User | null; access: Access | null; onDemo: () => void }) {
  const [mode, setMode] = useState<'in' | 'new' | 'reset'>('in');
  const [f, set] = useState({ name: '', email: '', pw: '' });
  const [sent, setSent] = useState('');
  const { busy, error, run, setError } = useAction();
  const fb = () => import('../core/firebase');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const m = await fb();
      if (mode === 'in') await m.withPassword(f.email, f.pw);
      if (mode === 'new') await m.register(f.name, f.email, f.pw);
      if (mode === 'reset') { await m.resetPassword(f.email); setSent('If that email has an account, a reset link is on its way.'); setMode('in'); }
    });
  };
  const swap = (m: typeof mode) => { setMode(m); setError(''); setSent(''); };
  return (
    <div className="gate">
      <UpdateBar /><div className="side"><img src="logo.png" alt="Nile Tropical Industries Ltd" /><div><h1>From raw shea to the customer’s hands</h1><p>One shared record of materials, production, quality, stock and dispatch.</p></div><footer>Authored by <a style={{ color: '#fff' }} href="https://brianodoch.com">brianodoch.com</a></footer><River /></div>
      <div className="box">
        {!live ? <><h2>Set-up needed</h2><p>This copy is not connected to a Firebase project yet. You can still open the demo.</p></>
          : user && access ? <>
            <h2>{access.state === 'unverified' ? 'Confirm your email' : access.state === 'error' ? 'Could not open your account' : access.state === 'removed' ? 'Your access was removed' : 'You are signed in, but have no access yet'}</h2>
            {access.state === 'unverified' && <><p>We sent a link to {user.email}. Open it, then come back here. Check spam if you cannot see it.</p><button className="btn primary" disabled={busy} onClick={() => run(async () => { const m = await fb(); const u = await m.refreshUser(); if (u?.emailVerified) location.reload(); else setError('Not confirmed yet. Open the link in the email first.'); })}>I have confirmed it</button><button className="btn" onClick={() => run(async () => { await (await fb()).verifyEmail(); setSent('Sent again.'); })}>Send the link again</button></>}
            {access.state === 'none' && <p>Ask your administrator to add <b>{user.email}</b> on the People page. Then refresh this page.</p>}
            {access.state === 'removed' && <p>Speak to your administrator if this is a mistake.</p>}
            {access.state === 'error' && <Note tone="bad">{access.message}</Note>}
            {sent && <Note>{sent}</Note>}{error && <Note tone="bad">{error}</Note>}
            <button className="btn quiet" onClick={async () => (await fb()).leave()}>Use a different account</button>
          </> : <>
            <h2>{mode === 'in' ? 'Sign in' : mode === 'new' ? 'Create your account' : 'Reset your password'}</h2>
            {mode !== 'reset' && <><button className="btn primary" disabled={busy} onClick={() => run(async () => { await (await fb()).withGoogle(); })}>Continue with Google</button><div className="or">or use email</div></>}
            <form onSubmit={submit}>
              {mode === 'new' && <label className="field"><span>Your name</span><input required autoComplete="name" value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></label>}
              <label className="field"><span>Email</span><input type="email" required autoComplete="email" value={f.email} onChange={(e) => set({ ...f, email: e.target.value })} /></label>
              {mode !== 'reset' && <label className="field"><span>Password</span><input type="password" required minLength={mode === 'new' ? 8 : undefined} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} value={f.pw} onChange={(e) => set({ ...f, pw: e.target.value })} />{mode === 'new' && <small>At least 8 characters</small>}</label>}
              {error && <Note tone="bad">{error}</Note>}{sent && <Note>{sent}</Note>}
              <button className="btn" disabled={busy}>{busy ? 'One moment' : mode === 'in' ? 'Sign in' : mode === 'new' ? 'Create account' : 'Send reset link'}</button>
            </form>
            <div className="actions">{mode === 'in' ? <><button className="btn quiet small" onClick={() => swap('new')}>Create an account</button><button className="btn quiet small" onClick={() => swap('reset')}>Forgot password</button></> : <button className="btn quiet small" onClick={() => swap('in')}>Back to sign in</button>}</div>
          </>}
        {live && <p className="about">NT-IMS keeps a record of sign-ins, the pages people open and the changes they make.</p>}
        <div className="or">or</div>
        <button className="btn" onClick={onDemo}>Look around the demo</button>
        <InstallButton className="btn quiet" />
      </div>
    </div>
  );
}

export function Root() {
  const [live, setLive] = useState<boolean | null>(null);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [access, setAccess] = useState<Access | null>(null);
  const [demo, setDemo] = useState<{ db: Db; user: AppUser } | null>(null);
  const startDemo = async () => { const m = await import('../demo/seed'); setDemo({ db: await m.buildDemo(), user: m.DEMO_USER }); };

  useEffect(() => {
    if (new URLSearchParams(location.search).has('demo')) { startDemo(); return; }
    let stop = () => {};
    import('../core/firebase').then(async (m) => { const ok = await m.connect(); setLive(ok); if (ok) stop = m.onUser(setUser); else setUser(null); }).catch(() => { setLive(false); setUser(null); });
    return () => stop();
  }, []);
  useEffect(() => {
    setAccess(null);
    if (!user) return;
    let stop = () => {};
    import('../core/firebase').then((m) => { stop = m.followAccess(user, setAccess); });
    return () => stop();
  }, [user]);

  const [db, setDb] = useState<Db | null>(null);
  useEffect(() => { if (live) import('../core/firebase').then((m) => setDb(m.liveDb)); }, [live]);

  const session = useMemo(() => {
    if (demo) return { ctx: demo, ...demo, signOut: () => { setDemo(null); if (location.search) location.href = location.pathname; location.hash = ''; } };
    if (db && access?.state === 'ok') return { ctx: { db, user: access.user }, db, user: access.user, signOut: async () => (await import('../core/firebase')).leave() };
    return null;
  }, [demo, db, access]);

  if (session) return <SessionProvider value={session}><SuggestProvider><Shell /></SuggestProvider></SessionProvider>;
  if (new URLSearchParams(location.search).has('demo') || live === null || user === undefined || (user && !access)) return <div className="loading" style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh' }}><img src="logo.png" alt="Loading NT-IMS" width="90" /></div>;
  return <Gate live={live} user={user} access={access} onDemo={startDemo} />;
}
export { useCol };
