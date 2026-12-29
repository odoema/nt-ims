import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { FirestoreDb } from '../../src/core/db-firestore';
import type { Ctx } from '../../src/core/engine';
import { ALL_PERMS, ROLES } from '../../src/core/perms';
import { today } from '../../src/core/format';
import { decideAdjustment, saveMaterial, saveProduct, setPrices, submitAdjustment, addProductPhoto, changeProductPhoto } from '../../src/core/flows/stock';
import { approvePurchase, createPurchase, paySupplier, receiveGoods, savePartner, testGoods } from '../../src/core/flows/purchasing';
import { finishProduction, inspectBatch, planProduction, saveFormula, startProduction } from '../../src/core/flows/production';
import { attachPhoto, createOrder, deliverDispatch, prepareDispatch, quickSale, recordPastDispatch, recordPayment, returnDispatch, reversePayment, sendDispatch } from '../../src/core/flows/sales';
import { countOutlet, outletSale, returnFromOutlet, sendToOutlet, undoOutletSale } from '../../src/core/flows/outlets';
import { addRecords, finishSetup, invitePerson, loadCatalogue, saveCompany } from '../../src/core/flows/admin';
import { saveCosting } from '../../src/core/flows/costing';
import { startVisit, touchVisit } from '../../src/core/flows/visits';
import { integrityCheck } from '../../src/core/integrity';

let env: RulesTestEnvironment;
const fs = (uid: string) => env.authenticatedContext(uid, { email: `${uid}@x.ug`, email_verified: true }).firestore() as any;
const as = (role: string): Ctx => ({
  db: new FirestoreDb(fs(role)),
  user: { uid: role, email: `${role}@x.ug`, name: role, role, perms: role === 'admin' ? ALL_PERMS : ROLES[role].perms, active: true },
});

beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-nt-ims', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
});
afterAll(() => env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    for (const r of Object.keys(ROLES)) await setDoc(doc(c.firestore() as any, `users/${r}`), as(r).user);
  });
});

const tests = { colour: '', smell: '', appearance: '', purity: '', moisture: '', packaging: '' };
const qc = { colour: '', aroma: '', appearance: '', texture: '', ph: '', brix: '', weight: '', packaging: '', sampleQty: 1, sampleAt: 'Shelf', sampleUntil: '', date: today(), remarks: '' };

/** The whole business day, each step done by the role that owns it, against the real rules. */
async function businessDay() {
  const admin = as('admin'), store = as('storekeeper'), prod = as('production'), q = as('qc'), sales = as('sales'), disp = as('dispatch');
  await saveCompany(admin, { name: 'NT', address: '', phone: '', email: '', tin: '', payTo: '', expiryDays: 60 });
  await saveMaterial(store, 'SHEA', true, { name: 'Shea', kind: 'raw', unit: 'kg', category: '', min: 0, price: 0, active: true });
  await saveProduct(admin, 'CREAM', true, { name: 'Cream', category: '', size: '', price: 20000, min: 0, shelfMonths: 24, batchCode: 'SC', active: true });
  const sup = await savePartner(store, 'suppliers', null, { name: 'S', active: true });
  const cus = await savePartner(sales, 'customers', null, { name: 'C', address: 'Kampala', active: true });
  const po = await createPurchase(store, { supplierId: sup, date: today(), lines: [{ m: 'SHEA', qty: 20, price: 10000 }] });
  await approvePurchase(admin, po);
  const grn = await receiveGoods(store, po, { date: today(), lines: [{ m: 'SHEA', arrived: 20 }] });
  await testGoods(q, grn, { date: today(), results: [{ m: 'SHEA', accepted: 19, sample: 0.1, sampleAt: 'Shelf', sampleUntil: null, tests, remarks: 'Wet' }] });
  await paySupplier(admin, po, { amount: 50000, method: 'Cash', ref: '' });
  const f = await saveFormula(admin, null, { productId: 'CREAM', name: '', batchQty: 10, overhead: 0, change: '', active: true, lines: [{ m: 'SHEA', name: 'Shea', kind: 'raw', qty: 2.5, unit: 'kg' }] });
  await saveFormula(admin, f, { productId: 'CREAM', name: '', batchQty: 10, overhead: 0, change: 'less', active: true, lines: [{ m: 'SHEA', name: 'Shea', kind: 'raw', qty: 2.4, unit: 'kg' }] });
  const bn = await planProduction(prod, { formulaId: f, qty: 40, date: today(), responsible: 'Op' });
  await startProduction(store, bn);
  await finishProduction(prod, bn, { used: { SHEA: 9.7 }, wasted: { SHEA: 0.1 }, good: 40, lost: 0, lossReason: 'x', date: today(), overhead: 0 });
  await inspectBatch(q, bn, { ...qc, approved: true, accepted: 39 });
  const { no: so } = await createOrder(sales, { customerId: cus, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 12, price: 20000 }] });
  const pay = await recordPayment(sales, so, { amount: 100000, method: 'Cash', ref: '' });
  await reversePayment(sales, pay, 'wrong');
  await recordPayment(sales, so, { amount: 90000, method: 'Cash', ref: '' });
  const dn = await prepareDispatch(disp, so, { destination: 'Kampala', method: 'Bus', lines: [{ p: 'CREAM', qty: 12 }] });
  await sendDispatch(store, dn);
  await attachPhoto(disp, dn, 'Receipt', 'data:image/jpeg;base64,AAAA');
  await deliverDispatch(disp, dn, { recipient: 'S', date: today(), delivered: {}, remarks: '' });
  await returnDispatch(disp, dn, { good: { CREAM: 1 }, damaged: { CREAM: 1 }, reason: 'dent', date: today() });
  await recordPastDispatch(disp, { date: '2026-12-22', customerId: cus, destination: 'Town', method: '', signedBy: '', remarks: '', lines: [{ p: 'CREAM', qty: 6 }] });
  await quickSale(sales, { customerId: cus, date: today(), lines: [{ p: 'CREAM', qty: 2, price: 20000 }], paid: 30000, method: 'Cash', ref: '', soldBy: '', notes: '' });
  const mat = await admin.db.get('materials/SHEA');
  const [lotId, lot] = Object.entries<any>(mat.lots)[0];
  const { no: adj } = await submitAdjustment(store, { type: 'DAMAGE', reason: 'spilt', lines: [{ k: 'm', id: 'SHEA', name: 'Shea', unit: 'kg', lotId, lotNo: lot.no, d: -0.3 }] });
  await decideAdjustment(admin, adj, true, '');
  await invitePerson(admin, { email: 'new@x.ug', name: 'New', role: 'sales', perms: ROLES.sales.perms });
  return { po, grn, bn, so, dn, adj };
}

describe('the rules allow the real work', () => {
  it('runs a full day from supplier to customer, each role doing its own part', async () => {
    const r = await businessDay();
    const { db } = as('admin');
    expect((await db.get('materials/SHEA')).qty).toBe(8.9);
    expect(await db.get('products/CREAM')).toMatchObject({ qty: 26, reserved: 0, damaged: 1 });
    expect((await db.get(`orders/${r.so}`)).paid).toBe(90000);
    expect(integrityCheck(await db.list('materials'), await db.list('products'), await db.list('journals'), await db.list('orders'))).toEqual([]);
  });
  it('loads the product list', async () => { expect(await loadCatalogue(as('admin'))).toBeGreaterThan(30); });
  it('gives an invited, verified person exactly the invited access', async () => {
    await invitePerson(as('admin'), { email: 'new@x.ug', name: 'New', role: 'sales', perms: ROLES.sales.perms });
    const mine = { uid: 'new', email: 'new@x.ug', name: 'New', role: 'sales', perms: ROLES.sales.perms, active: true, createdAt: serverTimestamp() };
    await assertFails(setDoc(doc(fs('new'), 'users/new'), { ...mine, role: 'admin', perms: ALL_PERMS }));
    const unverified = env.authenticatedContext('new', { email: 'new@x.ug', email_verified: false }).firestore() as any;
    await assertFails(setDoc(doc(unverified, 'users/new'), mine));
    await assertSucceeds(setDoc(doc(fs('new'), 'users/new'), mine));
    await assertFails(setDoc(doc(fs('stranger'), 'users/stranger'), { ...mine, uid: 'stranger', email: 'stranger@x.ug' }));
  });
});

describe('the rules stop cheating', () => {
  const stamp = (uid: string, a: string) => ({ updatedAt: serverTimestamp(), updatedBy: uid, updatedByName: uid, _a: a });
  const audit = (uid: string) => ({ at: serverTimestamp(), uid, name: uid, action: 'x', entity: 'x', ref: 'x', summary: 'x' });

  it('refuses a stock change without a matching ledger entry, even from an administrator', async () => {
    await businessDay();
    const d = fs('admin');
    await assertFails(updateDoc(doc(d, 'materials/SHEA'), { qty: 999 }));
    const b = writeBatch(d);
    b.set(doc(d, 'audit/a1'), audit('admin'));
    b.update(doc(d, 'materials/SHEA'), { qty: 999, ...stamp('admin', 'a1') });
    await assertFails(b.commit());
    const b2 = writeBatch(d);
    b2.set(doc(d, 'audit/a2'), audit('admin'));
    b2.set(doc(d, 'journals/FAKE'), { type: 'CORRECTION', reason: 'x', ref: 'x', at: serverTimestamp(), by: 'admin', byName: 'admin', date: today(), createdAt: serverTimestamp(), createdBy: 'admin',
      lines: { 'm:SHEA': { prev: 1, bal: 999, d: 998 } }, ...stamp('admin', 'a2') });
    b2.update(doc(d, 'materials/SHEA'), { qty: 999, _j: 'FAKE', ...stamp('admin', 'a2') });
    await assertFails(b2.commit());
  });
  it('runs an outlet with each step done by its own role, and refuses shortcuts', async () => {
    await businessDay();
    const id = 'CUS-' + today().slice(0, 4) + '-0001', all = (r: string) => ({ ...as(r), user: { ...as(r).user, perms: ALL_PERMS } });
    const send = (c: Ctx) => sendToOutlet(c, { outletId: id, date: today(), lines: [{ p: 'CREAM', qty: 10 }], method: 'Bus', vehicle: '', driver: '', parcelRef: '', transportCost: 0, remarks: '' });
    const sell = (c: Ctx, paid = 40000) => outletSale(c, { outletId: id, date: today(), lines: [{ p: 'CREAM', qty: 3, price: 20000 }], paid, method: 'Cash', ref: '', notes: '' });
    await expect(send(all('sales'))).rejects.toThrow(/refused/);
    await send(as('storekeeper')); await send(as('storekeeper'));
    await expect(sell(all('dispatch'))).rejects.toThrow(/refused/);
    await sell(as('sales'));
    const { no } = await sell(as('sales'), 0);
    await undoOutletSale(as('dispatch'), no, 'typo');
    await expect(returnFromOutlet(all('sales'), { outletId: id, date: today(), good: { CREAM: 2 }, damaged: {}, reason: 'x' })).rejects.toThrow(/refused/);
    await returnFromOutlet(as('dispatch'), { outletId: id, date: today(), good: { CREAM: 2 }, damaged: { CREAM: 1 }, reason: 'Slow' });
    await expect(countOutlet(all('sales'), { outletId: id, date: today(), counted: { CREAM: 1 }, reason: 'x' })).rejects.toThrow(/refused/);
    await countOutlet(as('admin'), { outletId: id, date: today(), counted: { CREAM: 13 }, reason: 'Counted' });
    expect((await as('admin').db.get(`outlets/${id}`))!.qty).toBe(13);
    const d = fs('admin'), b = writeBatch(d);
    b.set(doc(d, 'audit/o1'), audit('admin'));
    b.update(doc(d, `outlets/${id}`), { qty: 500, _o: 'none', ...stamp('admin', 'o1') });
    await assertFails(b.commit());
    await assertFails(deleteDoc(doc(d, `outlets/${id}`)));
  });
  it('keeps old records private and only ever added to', async () => {
    const row = (ref: string) => ({ ref, date: '2026-11-09', from: 'D', kind: 'Sales', text: 'x', amount: 1 });
    await addRecords(as('admin'), '2026-11', [row('G1')]); await addRecords(as('admin'), '2026-11', [row('G1'), row('G2')]);
    expect((await as('admin').db.get('records/2026-11'))!.rows).toHaveLength(2);
    await assertFails(getDoc(doc(fs('sales'), 'records/2026-11')));
    const d = fs('admin'), b = writeBatch(d);
    b.set(doc(d, 'audit/r1'), audit('admin')); b.update(doc(d, 'records/2026-11'), { rows: [], ...stamp('admin', 'r1') });
    await assertFails(b.commit());
  });
  it('saves a full page of opening stock and prices in one step', async () => {
    const admin = as('admin'), ids = Array.from({ length: 10 }, (_, i) => `P-${i}`);
    for (const id of ids) await saveProduct(admin, id, true, { name: id, category: '', size: '', price: 0, min: 0, shelfMonths: 24, batchCode: 'P', active: true });
    await submitAdjustment(admin, { type: 'OPENING', reason: 'Opening count', lines: ids.map((id) => ({ k: 'p' as const, id, name: id, unit: 'pcs', lotId: null, lotNo: '', d: 5, cost: 100 })) });
    await setPrices(admin, ids.map((id) => ({ id, price: 1000, min: 2 })));
    expect(await admin.db.get('products/P-9')).toMatchObject({ qty: 5, value: 500, price: 1000, min: 2 });
    await expect(setPrices({ ...as('storekeeper'), user: { ...as('storekeeper').user, perms: ALL_PERMS } }, [{ id: 'P-1', price: 1, min: 0 }])).rejects.toThrow(/refused/);
    await finishSetup(admin);
  });
  it('refuses any write without an audit entry', async () => {
    await businessDay();
    await assertFails(updateDoc(doc(fs('admin'), 'products/CREAM'), { price: 1, ...stamp('admin', 'missing') }));
  });
  it('never lets history be edited or deleted', async () => {
    const r = await businessDay();
    const d = fs('admin');
    const j = (await as('admin').db.list('journals'))[0].id, a = (await as('admin').db.list('audit'))[0].id;
    for (const p of [`journals/${j}`, `audit/${a}`, `production/${r.bn}`, `orders/${r.so}`, 'materials/SHEA', 'users/sales']) await assertFails(deleteDoc(doc(d, p)));
    await assertFails(updateDoc(doc(d, `journals/${j}`), { reason: 'x' }));
    await assertFails(updateDoc(doc(d, `audit/${a}`), { summary: 'x' }));
  });
  it('keeps each role inside its own work', async () => {
    const r = await businessDay();
    const roleless = { ...as('sales'), user: { ...as('sales').user, perms: ALL_PERMS } }; // a tampered browser
    await expect(decideAdjustment(roleless, r.adj, true, '')).rejects.toThrow();
    await expect(submitAdjustment(roleless, { type: 'CORRECTION', reason: 'x', lines: [{ k: 'p', id: 'CREAM', name: 'C', unit: 'pcs', lotId: r.bn, lotNo: r.bn, d: -5 }] })).rejects.toThrow(/refused/);
    await expect(createOrder(roleless, { customerId: 'CUS-' + today().slice(0, 4) + '-0001', date: today(), discount: 5000, lines: [{ p: 'CREAM', qty: 1, price: 20000 }] })).rejects.toThrow(/refused/);
    await expect(quickSale({ ...as('dispatch'), user: { ...as('dispatch').user, perms: ALL_PERMS } }, { customerId: 'CUS-' + today().slice(0, 4) + '-0001', date: today(), lines: [{ p: 'CREAM', qty: 1, price: 20000 }], paid: 20000, method: 'Cash', ref: '', soldBy: '', notes: '' })).rejects.toThrow(/refused/);
    await assertFails(getDoc(doc(fs('sales'), 'formulas/x')));
    await assertFails(getDoc(doc(fs('dispatch'), 'materials/SHEA')));
    await assertFails(updateDoc(doc(fs('sales'), 'users/sales'), { perms: ALL_PERMS }));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore() as any, 'products/CREAM')));
  });
  it('locks out a person the moment access is removed', async () => {
    await businessDay();
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore() as any, 'users/sales'), { active: false }));
    await assertFails(getDoc(doc(fs('sales'), 'products/CREAM')));
  });
  it('stores product photos and costings for the right people only', async () => {
    await businessDay();
    const admin = as('admin'), pic = 'data:image/jpeg;base64,AAAA';
    const a = await addProductPhoto(admin, 'CREAM', { label: 'Front', data: pic, thumb: pic }), b = await addProductPhoto(admin, 'CREAM', { label: 'Back', data: pic, thumb: pic });
    await changeProductPhoto(admin, 'CREAM', b, { main: true, thumb: pic });
    await changeProductPhoto(admin, 'CREAM', a, { off: true, thumb: null });
    await assertSucceeds(getDoc(doc(fs('sales'), `attachments/${a}`)));
    // Someone who looks after products only: photos yes, dispatch proof and dispatches no.
    const keeper = { ...as('qc'), user: { ...as('qc').user, perms: ['products.view', 'products.edit'] } };
    await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore() as any, 'users/qc'), { perms: keeper.user.perms }));
    await addProductPhoto(keeper, 'CREAM', { label: 'Side', data: pic, thumb: pic });
    const proof = (await admin.db.list('attachments')).find((x) => x.of !== 'product')!;
    await assertFails(getDoc(doc(fs('qc'), `attachments/${proof.id}`)));
    await assertFails(getDoc(doc(fs('qc'), `dispatches/${proof.ref}`)));
    await assertSucceeds(getDoc(doc(fs('qc'), `attachments/${b}`)));
    const tamper = (r: string): Ctx => ({ ...as(r), user: { ...as(r).user, perms: ALL_PERMS } });
    await expect(addProductPhoto(tamper('sales'), 'CREAM', { label: 'x', data: pic, thumb: pic })).rejects.toThrow(/refused/);
    const v = { title: 'T', productId: 'CREAM', date: today(), paper: 0, notes: '', planned: 5, good: 5, labour: 1, power: 0, transport: 0, other: 0, wholesale: 0, retail: 0, lines: [{ m: null, name: 'Shea', kind: 'raw' as const, qty: 1, unit: 'kg', per: 'kg', price: 10 }] };
    const no = await saveCosting(admin, v);
    await expect(saveCosting(tamper('sales'), v)).rejects.toThrow(/refused/);
    await assertFails(getDoc(doc(fs('sales'), `costings/${no}`)));
    await assertFails(updateDoc(doc(fs('admin'), `costings/${no}`), { total: 1 }));
  });
  it('records visits that nobody can fake, shorten or remove', async () => {
    const sales = as('sales'), d = fs('sales');
    const id = await startVisit(sales, { fresh: true, device: 'Android phone, Chrome', opened: ['Overview'], files: [] });
    expect(await touchVisit(sales, id, { opened: ['Orders'], files: [{ at: 1, what: 'Invoice.pdf' }] })).toBe(true);
    expect(await touchVisit(sales, id, { opened: ['Dispatch'], files: [{ at: 2, what: 'B.pdf' }] })).toBe(true);
    await assertSucceeds(getDoc(doc(fs('admin'), `visits/${id}`)));
    expect(await as('admin').db.list('visits', { orderBy: ['start', 'desc'], limit: 10 })).toHaveLength(1);
    expect((await as('admin').db.list('audit', { where: [['at', '>=', new Date(0)], ['at', '<=', new Date()]], orderBy: ['at', 'asc'] })).length).toBeGreaterThanOrEqual(0);
    await assertFails(getDoc(doc(fs('dispatch'), `visits/${id}`)));
    await assertFails(updateDoc(doc(d, `visits/${id}`), { seen: serverTimestamp(), files: [] }));
    await assertFails(updateDoc(doc(d, `visits/${id}`), { seen: serverTimestamp(), opened: ['Overview'] }));
    await assertFails(updateDoc(doc(d, `visits/${id}`), { seen: new Date(0) }));
    await assertFails(updateDoc(doc(d, `visits/${id}`), { seen: serverTimestamp(), start: serverTimestamp() }));
    await assertFails(updateDoc(doc(fs('admin'), `visits/${id}`), { seen: serverTimestamp() }));
    await assertFails(deleteDoc(doc(fs('admin'), `visits/${id}`)));
    await expect(startVisit({ ...sales, user: { ...sales.user, name: 'Someone else' } }, { fresh: true, device: '', opened: [], files: [] })).rejects.toThrow(/refused/);
    expect(await touchVisit(sales, id, { opened: [], files: [], out: true })).toBe(true);
    await assertFails(updateDoc(doc(d, `visits/${id}`), { seen: serverTimestamp(), out: false }));
  });
});
