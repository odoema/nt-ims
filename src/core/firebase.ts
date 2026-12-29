import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  createUserWithEmailAndPassword, getAuth, GoogleAuthProvider, onAuthStateChanged, reauthenticateWithPopup, sendEmailVerification,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, updateProfile, type Auth, type User,
} from 'firebase/auth';
import { doc, getDoc, initializeFirestore, onSnapshot, persistentLocalCache, persistentMultipleTabManager, serverTimestamp, setDoc, type Firestore } from 'firebase/firestore';
import { FirestoreDb } from './db-firestore';
import { UserError } from './engine';
import { noteFile } from './note';
import type { AppUser } from './types';

let auth: Auth, fs: Firestore;
export let liveDb: FirestoreDb | null = null;

/** Firebase Hosting serves its own project settings, so no project details live in this code. */
export async function connect(): Promise<boolean> {
  if (liveDb) return true;
  let cfg: FirebaseOptions | null = null;
  for (const url of ['/__/firebase/init.json', 'firebase-config.json']) {
    try {
      const r = await fetch(url);
      if (r.ok && r.headers.get('content-type')?.includes('json')) { cfg = await r.json(); break; }
    } catch { /* try the next source */ }
  }
  const saved = 'nt-ims-config';
  try { if (cfg?.apiKey) localStorage.setItem(saved, JSON.stringify(cfg)); else cfg = JSON.parse(localStorage.getItem(saved) ?? 'null'); } catch { /* storage blocked */ }
  if (!cfg?.apiKey) return false;
  const app = initializeApp(cfg);
  auth = getAuth(app);
  fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  liveDb = new FirestoreDb(fs);
  return true;
}

export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(auth, cb);
export const leave = () => signOut(auth);
/** When this person last typed a password or used the Google button on this device. */
export const signedInAt = () => Date.parse(auth?.currentUser?.metadata.lastSignInTime ?? '') || 0;

const say: Record<string, string> = {
  'auth/invalid-credential': 'The email or password is wrong.', 'auth/user-not-found': 'No account uses that email.', 'auth/wrong-password': 'The email or password is wrong.',
  'auth/email-already-in-use': 'That email already has an account. Sign in instead.', 'auth/weak-password': 'Use a longer password: at least 8 characters.',
  'auth/too-many-requests': 'Too many attempts. Wait a few minutes and try again.', 'auth/network-request-failed': 'No internet connection.',
  'auth/popup-blocked': 'The browser blocked the Google window. Allow pop-ups for this site and try again.', 'auth/password-does-not-meet-requirements': 'Use a stronger password: at least 8 characters.',
};
const wrap = async <T,>(p: Promise<T>): Promise<T | undefined> => {
  try { return await p; } catch (e: any) {
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes(e.code)) return undefined;
    throw new UserError(say[e.code] ?? `Sign-in failed (${e.code ?? e.message}).`);
  }
};
export const withGoogle = () => wrap(signInWithPopup(auth, new GoogleAuthProvider()));
export const withPassword = (email: string, pw: string) => wrap(signInWithEmailAndPassword(auth, email.trim(), pw));
export const resetPassword = (email: string) => wrap(sendPasswordResetEmail(auth, email.trim()));
export const verifyEmail = () => wrap(sendEmailVerification(auth.currentUser!));
export async function refreshUser() { await auth.currentUser?.reload(); await auth.currentUser?.getIdToken(true); return auth.currentUser; }
export async function register(name: string, email: string, pw: string) {
  if (pw.length < 8) throw new UserError('Use at least 8 characters for the password.');
  await wrap(createUserWithEmailAndPassword(auth, email.trim(), pw));
  await updateProfile(auth.currentUser!, { displayName: name.trim() });
  await verifyEmail();
}

export type Access = { state: 'ok'; user: AppUser } | { state: 'none' | 'unverified' | 'removed' } | { state: 'error'; message: string };
/** Follows the person's access record, so a change made by an administrator applies at once. */
export function followAccess(u: User, cb: (a: Access) => void): () => void {
  let stop = () => {}, dead = false;
  (async () => {
    const ref = doc(fs, 'users', u.uid);
    let snap = await getDoc(ref);
    if (!snap.exists()) {
      if (!u.emailVerified) return cb({ state: 'unverified' });
      const email = u.email!.toLowerCase();
      const inv = await getDoc(doc(fs, 'invites', email)).catch(() => null);
      if (!inv?.exists()) return cb({ state: 'none' });
      await setDoc(ref, { uid: u.uid, email, name: inv.data().name || u.displayName || email, role: inv.data().role, perms: inv.data().perms, active: true, createdAt: serverTimestamp() });
    }
    if (dead) return;
    stop = onSnapshot(ref, (s) => { const d = s.data() as AppUser | undefined; cb(d?.active ? { state: 'ok', user: d } : { state: 'removed' }); }, () => cb({ state: 'removed' }));
  })().catch((e) => cb({ state: 'error', message: e.code === 'unavailable' ? 'No connection. Check your internet and refresh.' : e.message }));
  return () => { dead = true; stop(); };
}

/* Google Drive: asks only for access to files this app creates. */
let token: { value: string; until: number } | null = null;
async function driveToken() {
  if (token && token.until > Date.now()) return token.value;
  const p = new GoogleAuthProvider();
  p.addScope('https://www.googleapis.com/auth/drive.file');
  const u = auth.currentUser!;
  if (!u.providerData.some((x) => x.providerId === 'google.com')) throw new UserError('Saving to Drive needs a Google sign-in. Sign out, then use the Google button.');
  p.setCustomParameters({ login_hint: u.email ?? '' });
  const r = await wrap(reauthenticateWithPopup(u, p));
  const value = r && GoogleAuthProvider.credentialFromResult(r)?.accessToken;
  if (!value) throw new UserError('Google Drive access was not given, so nothing was saved.');
  token = { value, until: Date.now() + 50 * 60000 };
  return value;
}
export async function saveToDrive(blob: Blob, name: string): Promise<string> {
  const t = await driveToken();
  const call = async (url: string, init: RequestInit = {}) => {
    const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${t}`, ...(init.headers ?? {}) } });
    if (!r.ok) throw new UserError(r.status === 403 ? 'Google Drive refused the file. Check that the Drive API is switched on for this project.' : `Google Drive did not accept the file (${r.status}).`);
    return r.json();
  };
  const q = encodeURIComponent("name='NT-IMS' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const found = await call(`https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`);
  const folder = found.files[0]?.id ?? (await call('https://www.googleapis.com/drive/v3/files', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'NT-IMS', mimeType: 'application/vnd.google-apps.folder' }) })).id;
  const body = new FormData();
  body.append('metadata', new Blob([JSON.stringify({ name, parents: [folder] })], { type: 'application/json' }));
  body.append('file', blob);
  const link = (await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=webViewLink', { method: 'POST', body })).webViewLink;
  noteFile(`${name} to Google Drive`);
  return link;
}
