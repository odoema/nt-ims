import { useEffect, useState, useSyncExternalStore } from 'react';
import { Icon, Sheet } from './kit';
import { toast } from './store';

/* The browser offers installation once, often before the app has drawn, so it is caught here at start-up and kept. */
interface Offer extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let offer: Offer | null = null, installed = false;
const subs = new Set<() => void>(), tell = () => subs.forEach((s) => s());
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export function watchInstall() {
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as Offer; tell(); });
  addEventListener('appinstalled', () => { offer = null; installed = true; tell(); toast('NT-IMS is installed. Open it from your home screen or apps.'); });
}
const useOffer = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => (installed || standalone() ? 'done' : offer ? 'ready' : 'manual'));

function steps(): { where: string; list: string[]; note?: string } {
  const ua = navigator.userAgent, ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (/WhatsApp|FBAN|FBAV|Instagram|; wv\)/.test(ua)) return { where: 'from your browser', list: ['Open the menu of this window.', 'Choose Open in Chrome, or Open in Safari.', 'Press Install app again there.'], note: 'Apps cannot be installed from inside WhatsApp or Facebook.' };
  if (ios) return { where: 'on iPhone and iPad', list: ['Press the Share button. It is a square with an arrow pointing up.', 'Scroll down and choose Add to Home Screen.', 'Press Add.'], note: 'If you do not see it, open this page in Safari first.' };
  if (/Android/.test(ua)) return { where: 'on Android', list: ['Open the browser menu, the three dots.', 'Choose Install app, or Add to Home screen.', 'Press Install.'], note: 'This works best in Chrome.' };
  if (/Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome/.test(ua)) return { where: 'on a Mac', list: ['Open the File menu.', 'Choose Add to Dock.', 'Press Add.'] };
  return { where: 'on a computer', list: ['Open this page in Chrome or Edge.', 'Press the install icon at the right end of the address bar. It may also be in the menu, under Install NT-IMS.', 'Press Install.'] };
}

/** Installs at once where the browser allows it, and shows the exact steps where it does not. Hidden once installed. */
export function InstallButton({ className = 'btn', label = 'Install app' }: { className?: string; label?: string }) {
  const state = useOffer();
  const [help, setHelp] = useState(false);
  if (state === 'done') return null;
  const s = steps();
  const press = async () => {
    if (!offer) return setHelp(true);
    const o = offer; offer = null;
    await o.prompt();
    if ((await o.userChoice).outcome === 'accepted') installed = true;
    tell();
  };
  return <><button type="button" className={className} onClick={press}><Icon n="install" size={18} />{label}</button>
    {help && <Sheet title={`Install NT-IMS ${s.where}`} onClose={() => setHelp(false)}><ol className="howto">{s.list.map((x) => <li key={x}>{x}</li>)}</ol>{s.note && <p>{s.note}</p>}</Sheet>}</>;
}

const LATER = 'nt-ims-install-later';
/** A quiet invitation on the overview. Not now puts it away on this device; the menu keeps the button. */
export function InstallCard() {
  const state = useOffer();
  const [hide, setHide] = useState(() => { try { return !!localStorage.getItem(LATER); } catch { return false; } });
  if (state === 'done' || hide) return null;
  return <div className="install-card"><img src="icon-192.png" alt="" width="44" height="44" /><div><b>Install NT-IMS on this device</b><small>It opens from its own icon, full screen, and shows saved records without internet.</small></div>
    <div className="actions"><button type="button" className="btn quiet small" onClick={() => { setHide(true); try { localStorage.setItem(LATER, '1'); } catch { /* storage blocked */ } }}>Not now</button><InstallButton className="btn primary small" label="Install" /></div></div>;
}

let ready = false;
const news = new Set<() => void>();
const announce = () => { ready = true; news.forEach((n) => n()); };
/** Looks for a new version when the app is opened, every half hour, and whenever someone comes back to it. */
export async function watchUpdates() {
  const here = new URL(location.href);
  if (here.searchParams.has('fresh')) { here.searchParams.delete('fresh'); history.replaceState(history.state, '', here.href.replace(/=(?=$|&|#)/g, '')); }
  // A page of the old version asked for a file that no longer exists. Fetch the new version.
  addEventListener('vite:preloadError', (e) => { if (!navigator.onLine) return; e.preventDefault(); location.reload(); });
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (e) => {
    if (e.data?.type !== 'NT_NEW_VERSION') return;
    e.ports[0]?.postMessage('shown'); // tells the worker not to reload this page
    if (!first) announce();
  });
  const first = !navigator.serviceWorker.controller; // the very first visit is already the newest version
  const reg = await navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' });
  let last = Date.now();
  const look = () => { if (navigator.onLine && Date.now() - last > 60_000) { last = Date.now(); reg.update().catch(() => {}); } };
  setInterval(look, 30 * 60_000); document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') look(); });
}
/** Asks before reloading, so nobody loses a half-filled form. */
export function UpdateBar() {
  const [on, setOn] = useState(ready);
  useEffect(() => { const f = () => setOn(true); news.add(f); if (ready) f(); return () => void news.delete(f); }, []);
  if (!on) return null;
  return <div className="update" role="status"><span>A new version of NT-IMS is ready.</span><button type="button" className="btn primary small" onClick={() => location.reload()}>Update now</button></div>;
}
