// Creates or refreshes the first administrator's invitation. Run in Google Cloud Shell as the project owner:
//   node tools/first-admin.mjs person@example.com "Full Name"
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [email, name] = process.argv.slice(2);
if (!email?.includes('@') || !name) throw new Error('Usage: node tools/first-admin.mjs email "Full Name"');
const project = JSON.parse(readFileSync('.firebaserc', 'utf8')).projects.default;
const perms = [...readFileSync('src/core/perms.ts', 'utf8').split('export const ALL_PERMS')[0].matchAll(/\['([a-z]+\.[a-z]+)'/g)].map((m) => m[1]);
const token = execSync('gcloud auth print-access-token', { encoding: 'utf8' }).trim();
const s = (stringValue) => ({ stringValue });
const id = email.toLowerCase();
const r = await fetch(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/invites/${encodeURIComponent(id)}`, {
  method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'x-goog-user-project': project, 'Content-Type': 'application/json' },
  body: JSON.stringify({ fields: { email: s(id), name: s(name), role: s('admin'), perms: { arrayValue: { values: perms.map(s) } } } }),
});
console.log(r.ok ? `Invitation ready for ${id} with ${perms.length} permissions` : `Failed ${r.status}: ${(await r.text()).slice(0, 300)}`);
