/**
 * NT-IMS daily helper for Google Apps Script. Optional.
 * Every night it copies the whole database into a private "NT-IMS backups" folder in Google Drive.
 * It reads as the project owner, so keep this script in the owner's own Google account.
 */
const PROJECT = 'nile-tropical-ims';
const KEEP_DAYS = 60;
const COLLECTIONS = ['settings', 'users', 'invites', 'materials', 'products', 'formulas', 'production', 'suppliers', 'purchases', 'intakes', 'customers', 'orders', 'payments', 'dispatches', 'attachments', 'adjustments', 'journals', 'audit', 'counters'];
const ROOT = `projects/${PROJECT}/databases/(default)/documents`;

/** Run once by hand. It asks for permission, takes a first backup and starts the nightly schedule. */
function install() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('nightlyBackup').timeBased().everyDays(1).atHour(1).inTimezone('Africa/Kampala').create();
  nightlyBackup();
}

function nightlyBackup() {
  const out = {};
  COLLECTIONS.forEach((c) => (out[c] = readAll_(c)));
  out.formulas.forEach((f) => { const p = `formulas/${f.name.split('/').pop()}/versions`; out[p] = readAll_(p); });
  const day = Utilities.formatDate(new Date(), 'Africa/Kampala', 'yyyy-MM-dd');
  const folder = folder_();
  folder.createFile(`NT-IMS full backup ${day}.json`, JSON.stringify({ project: PROJECT, takenOn: new Date().toISOString(), raw: out }), 'application/json');
  const cutoff = Date.now() - KEEP_DAYS * 86400000;
  const files = folder.getFiles();
  while (files.hasNext()) { const f = files.next(); if (f.getName().indexOf('NT-IMS full backup') === 0 && f.getDateCreated().getTime() < cutoff) f.setTrashed(true); }
}

/**
 * Puts records back from a backup made by nightlyBackup. It overwrites records with the same number.
 * Set the file id below, run it, then open Settings > Check the books in the app.
 */
const RESTORE_FILE_ID = '';
function restoreFromBackup() {
  if (!RESTORE_FILE_ID) throw new Error('Set RESTORE_FILE_ID first.');
  const b = JSON.parse(DriveApp.getFileById(RESTORE_FILE_ID).getBlob().getDataAsString());
  if (b.project !== PROJECT) throw new Error('That backup belongs to another project.');
  const docs = Object.values(b.raw).reduce((a, x) => a.concat(x), []);
  for (let i = 0; i < docs.length; i += 100) call_(`${ROOT}:commit`, { writes: docs.slice(i, i + 100).map((d) => ({ update: { name: d.name, fields: d.fields } })) });
  console.log(`${docs.length} records restored`);
}

function readAll_(path) {
  const docs = [];
  let token = '';
  do {
    const r = call_(`${ROOT}/${path}?pageSize=300${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`);
    (r.documents || []).forEach((d) => docs.push({ name: d.name, fields: d.fields }));
    token = r.nextPageToken || '';
  } while (token);
  return docs;
}
function call_(path, body) {
  const r = UrlFetchApp.fetch(`https://firestore.googleapis.com/v1/${encodeURI(path).replace(/%25/g, '%')}`, {
    method: body ? 'post' : 'get', contentType: 'application/json', payload: body ? JSON.stringify(body) : undefined, muteHttpExceptions: true,
    headers: { Authorization: `Bearer ${ScriptApp.getOAuthToken()}`, 'x-goog-user-project': PROJECT },
  });
  if (r.getResponseCode() !== 200) throw new Error(`Firestore answered ${r.getResponseCode()}: ${r.getContentText().slice(0, 300)}`);
  return JSON.parse(r.getContentText());
}
function folder_() { const f = DriveApp.getFoldersByName('NT-IMS backups'); return f.hasNext() ? f.next() : DriveApp.createFolder('NT-IMS backups'); }
