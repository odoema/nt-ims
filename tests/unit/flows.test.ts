import { beforeEach, describe, expect, it } from 'vitest';
import { MemoryDb } from '../../src/core/db-memory';
import type { Ctx } from '../../src/core/engine';
import type { AppUser } from '../../src/core/types';
import { ALL_PERMS, ROLES } from '../../src/core/perms';
import { addDays, addMonths, batchNumber, today } from '../../src/core/format';
import { convert } from '../../src/core/units';
import { decideAdjustment, saveMaterial, saveProduct, setPrices, submitAdjustment, addProductPhoto, changeProductPhoto } from '../../src/core/flows/stock';
import { approvePurchase, createPurchase, receiveGoods, savePartner, testGoods } from '../../src/core/flows/purchasing';
import { cancelProduction, finishProduction, inspectBatch, planProduction, saveFormula, scaleFormula, startProduction } from '../../src/core/flows/production';
import { cancelOrder, createOrder, prepareDispatch, quickSale, recordPastDispatch, recordPayment, returnDispatch, reversePayment, sendDispatch, deliverDispatch } from '../../src/core/flows/sales';
import { countOutlet, outletSale, returnFromOutlet, sendToOutlet, undoOutletSale } from '../../src/core/flows/outlets';
import { REPORTS, runReport } from '../../src/core/reports';
import { importList, parseTable } from '../../src/core/importer';
import { integrityCheck } from '../../src/core/integrity';
import { costOf, priceFor } from '../../src/core/costing';
import { saveCosting } from '../../src/core/flows/costing';
import { deviceName, startVisit, touchVisit } from '../../src/core/flows/visits';
import { buildDemo } from '../../src/demo/seed';

const person = (role: string, uid = role): AppUser => ({ uid, email: `${uid}@x.ug`, name: uid, role, perms: role === 'admin' ? ALL_PERMS : ROLES[role].perms, active: true });
let db: MemoryDb, admin: Ctx;
const as = (role: string): Ctx => ({ db, user: person(role) });
const tests = { colour: '', smell: '', appearance: '', purity: '', moisture: '', packaging: '' };
const qc = { colour: '', aroma: '', appearance: '', texture: '', ph: '', brix: '', weight: '', packaging: '', sampleQty: 0, sampleAt: '', sampleUntil: '', date: today() };
let customer: string, supplier: string, formula: string;

beforeEach(async () => {
  db = new MemoryDb(); admin = as('admin');
  supplier = await savePartner(admin, 'suppliers', null, { name: 'Sup', active: true });
  customer = await savePartner(admin, 'customers', null, { name: 'Cus', address: 'Kampala', active: true });
  const mat = { category: '', min: 0, price: 0, active: true };
  await saveMaterial(admin, 'shea', true, { ...mat, name: 'Shea', kind: 'raw', unit: 'kg' });
  await saveMaterial(admin, 'JAR', true, { ...mat, name: 'Jar', kind: 'pack', unit: 'pcs' });
  await saveProduct(admin, 'CREAM', true, { name: 'Cream', category: '', size: '250 g', price: 20000, min: 0, shelfMonths: 24, batchCode: 'SC', active: true });
  await submitAdjustment(admin, { type: 'OPENING', reason: 'count', lines: [
    { k: 'm', id: 'SHEA', name: 'Shea', unit: 'kg', lotId: null, lotNo: 'A', d: 10, cost: 10000, exp: addDays(today(), 100) },
    { k: 'm', id: 'JAR', name: 'Jar', unit: 'pcs', lotId: null, lotNo: 'J', d: 100, cost: 1000 }] });
  await submitAdjustment(admin, { type: 'OPENING', reason: 'count', lines: [
    { k: 'm', id: 'SHEA', name: 'Shea', unit: 'kg', lotId: null, lotNo: 'B', d: 10, cost: 12000, exp: addDays(today(), 50) }] });
  formula = await saveFormula(admin, null, { productId: 'CREAM', name: '', batchQty: 5, overhead: 5000, change: '', active: true, lines: [
    { m: 'SHEA', name: 'Shea', kind: 'raw', qty: 1250, unit: 'g' }, { m: 'JAR', name: 'Jar', kind: 'pack', qty: 5, unit: 'pcs' }] });
});
const mat = (id: string) => db.get(`materials/${id}`);
const cream = () => db.get('products/CREAM');
async function make(qty: number) {
  const no = await planProduction(admin, { formulaId: formula, qty, date: today(), responsible: 'Op' });
  await startProduction(admin, no);
  await finishProduction(admin, no, { used: {}, wasted: {}, good: qty, lost: 0, lossReason: '', date: today(), overhead: 0 });
  await inspectBatch(admin, no, { ...qc, approved: true, accepted: qty, remarks: '' });
  return no;
}

describe('units and formula scaling', () => {
  it('converts within a family and refuses across families', () => {
    expect(convert(1250, 'g', 'kg')).toBe(1.25);
    expect(() => convert(1, 'kg', 'L')).toThrow(/Cannot convert/);
  });
  it('scales a 5-piece formula to 100 pieces and rounds counted items up', () => {
    const f = { batchQty: 5, lines: [{ m: 'S', name: 'S', kind: 'raw' as const, qty: 1250, unit: 'g' }, { m: 'C', name: 'Carton', kind: 'pack' as const, qty: 1, unit: 'pcs' }] };
    const [s, c] = scaleFormula(f, 102, (m) => (m === 'S' ? 'kg' : 'pcs'));
    expect(s.need).toBe(25.5);
    expect(c.need).toBe(21);
  });
});

describe('receiving raw materials', () => {
  it('holds goods until tested, keeps the sample apart, and records rejects', async () => {
    const po = await createPurchase(as('storekeeper'), { supplierId: supplier, date: today(), lines: [{ m: 'SHEA', qty: 50, price: 14000 }] });
    await expect(receiveGoods(admin, po, { date: today(), lines: [{ m: 'SHEA', arrived: 50 }] })).rejects.toThrow(/approved/);
    await approvePurchase(admin, po);
    const grn = await receiveGoods(as('storekeeper'), po, { date: today(), lines: [{ m: 'SHEA', arrived: 50 }] });
    expect((await mat('SHEA')).qty).toBe(20);
    await expect(receiveGoods(admin, po, { date: today(), lines: [{ m: 'SHEA', arrived: 1 }] })).rejects.toThrow(/still on order/);
    await expect(testGoods(as('storekeeper'), grn, { date: today(), results: [] })).rejects.toThrow(/not allowed/);
    const r = { m: 'SHEA', accepted: 46, sample: 0.5, sampleAt: 'Shelf', sampleUntil: null, tests, remarks: '' };
    await expect(testGoods(as('qc'), grn, { date: today(), results: [r] })).rejects.toThrow(/why 4 kg/);
    await testGoods(as('qc'), grn, { date: today(), results: [{ ...r, remarks: 'Water' }] });
    expect((await mat('SHEA')).qty).toBe(65.5);
    expect((await mat('SHEA')).price).toBe(14000);
    expect(await db.get(`purchases/${po}`)).toMatchObject({ status: 'part_received', receivedValue: 644000 });
    expect(await db.get(`intakes/${grn}`)).toMatchObject({ status: 'part_passed' });
  });
});

describe('production', () => {
  it('issues soonest expiry first, settles actual usage, and costs the batch from real lots', async () => {
    const no = await planProduction(admin, { formulaId: formula, qty: 60, date: today(), responsible: 'Op' });
    await startProduction(admin, no); // 15 kg: all 10 of lot B (12,000) then 5 of lot A (10,000)
    let b = await db.get(`production/${no}`);
    expect(b.lines[0].lots.map((l: any) => [l.no, l.qty])).toEqual([['B', 10], ['A', 5]]);
    await finishProduction(admin, no, { used: { SHEA: 14 }, wasted: {}, good: 58, lost: 2, lossReason: 'Spill', date: today(), overhead: 60000 });
    b = await db.get(`production/${no}`);
    expect((await mat('SHEA')).qty).toBe(6);
    expect(b).toMatchObject({ status: 'qc', costRaw: 160000, costPack: 60000, costTotal: 280000 });
    expect((await cream()).qty).toBe(0);
    await inspectBatch(as('qc'), no, { ...qc, approved: true, accepted: 56, sampleQty: 2, sampleAt: 'Shelf', remarks: '' });
    expect(await cream()).toMatchObject({ qty: 56, value: 280000, produced: 56 });
  });
  it('blocks a run with materials short unless an override is recorded', async () => {
    const no = await planProduction(admin, { formulaId: formula, qty: 100, date: today(), responsible: 'Op' });
    await expect(startProduction(admin, no)).rejects.toThrow(/short by 5 kg/);
    await expect(startProduction(as('production'), no, 'Customer waiting')).rejects.toThrow(/not allowed/);
    await startProduction(admin, no, 'Customer waiting');
    expect(await db.get(`production/${no}`)).toMatchObject({ status: 'in_progress', overrideBy: 'admin' });
    expect((await mat('SHEA')).qty).toBe(0);
  });
  it('never puts a rejected batch into stock', async () => {
    const no = await planProduction(admin, { formulaId: formula, qty: 10, date: today(), responsible: 'Op' });
    await startProduction(admin, no);
    await finishProduction(admin, no, { used: {}, wasted: {}, good: 10, lost: 0, lossReason: '', date: today(), overhead: 0 });
    await inspectBatch(admin, no, { ...qc, approved: false, accepted: 10, remarks: 'Rancid smell' });
    expect((await cream()).qty).toBe(0);
    expect((await db.get(`production/${no}`)).status).toBe('rejected');
  });
  it('returns materials to their original lots when cancelled', async () => {
    const before = await mat('SHEA');
    const no = await planProduction(admin, { formulaId: formula, qty: 60, date: today(), responsible: 'Op' });
    await startProduction(admin, no);
    await cancelProduction(admin, no, 'Power cut');
    const after = await mat('SHEA');
    expect(after.qty).toBe(before.qty); expect(after.value).toBe(before.value);
  });
  it('leaves past batches untouched when the formula changes', async () => {
    const no = await make(5);
    await saveFormula(admin, formula, { productId: 'CREAM', name: 'S', batchQty: 5, overhead: 0, change: 'Less shea', active: true, lines: [{ m: 'SHEA', name: 'Shea', kind: 'raw', qty: 1, unit: 'kg' }] });
    expect(await db.get(`production/${no}`)).toMatchObject({ formulaVersion: 1 });
    expect((await db.get(`production/${no}`)).lines[0].need).toBe(1.25);
    expect((await db.list(`formulas/${formula}/versions`)).length).toBe(2);
  });
  it('does not issue expired materials', async () => {
    await saveMaterial(admin, 'OLD', true, { name: 'Old', kind: 'raw', unit: 'kg', category: '', min: 0, price: 0, active: true });
    await submitAdjustment(admin, { type: 'OPENING', reason: 'x', lines: [{ k: 'm', id: 'OLD', name: 'Old', unit: 'kg', lotId: null, lotNo: 'X', d: 5, cost: 1, exp: addDays(today(), -1) }] });
    const f = await saveFormula(admin, null, { productId: 'CREAM', name: 'Old', batchQty: 1, overhead: 0, change: '', active: true, lines: [{ m: 'OLD', name: 'Old', kind: 'raw', qty: 1, unit: 'kg' }] });
    const no = await planProduction(admin, { formulaId: f, qty: 1, date: today(), responsible: 'Op' });
    await expect(startProduction(admin, no)).rejects.toThrow(/short/);
  });
});

describe('orders and dispatch', () => {
  it('reserves stock so two customers are never promised the same pieces', async () => {
    await make(20);
    const a = await createOrder(admin, { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 15, price: 20000 }] });
    const b = await createOrder(admin, { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 10, price: 20000 }] });
    expect(a.short).toEqual([]); expect(b.short).toEqual([{ name: 'Cream', missing: 5 }]);
    const dn = await prepareDispatch(admin, b.no, { destination: 'K', method: 'Bus', lines: [{ p: 'CREAM', qty: 10 }] });
    await expect(sendDispatch(admin, dn)).rejects.toThrow(/only 5 can be sent/);
    await cancelOrder(admin, a.no, 'Changed mind');
    await sendDispatch(admin, dn);
    expect(await cream()).toMatchObject({ qty: 10, reserved: 0, dispatched: 10 });
    expect((await db.get(`orders/${b.no}`)).status).toBe('completed');
  });
  it('separates preparing goods from authorizing them to leave', async () => {
    await make(5);
    const { no } = await createOrder(as('sales'), { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 5, price: 20000 }] });
    const dn = await prepareDispatch(as('dispatch'), no, { destination: 'K', method: 'Bus', lines: [{ p: 'CREAM', qty: 5 }] });
    await expect(sendDispatch(as('dispatch'), dn)).rejects.toThrow(/not allowed/);
    await sendDispatch(as('storekeeper'), dn);
    await expect(prepareDispatch(admin, no, { destination: 'K', method: 'Bus', lines: [{ p: 'CREAM', qty: 1 }] })).rejects.toThrow(/closed/);
  });
  it('handles returns: good pieces go back, damaged pieces do not, the customer is credited', async () => {
    const batch = await make(10);
    const { no } = await createOrder(admin, { customerId: customer, date: today(), discount: 20000, lines: [{ p: 'CREAM', qty: 10, price: 20000 }] });
    const dn = await prepareDispatch(admin, no, { destination: 'K', method: 'Bus', lines: [{ p: 'CREAM', qty: 10 }] });
    await sendDispatch(admin, dn);
    await deliverDispatch(admin, dn, { recipient: 'S', date: today(), delivered: { CREAM: 9 }, remarks: 'One broken' });
    await returnDispatch(admin, dn, { good: { CREAM: 2 }, damaged: { CREAM: 1 }, reason: 'Unsold', date: today() });
    const p = await cream();
    expect(p).toMatchObject({ qty: 2, damaged: 1, dispatched: 7 }); expect(p.lots[batch].qty).toBe(2);
    expect((await db.get(`orders/${no}`)).returnsValue).toBe(54000);
    await expect(returnDispatch(admin, dn, { good: { CREAM: 8 }, damaged: {}, reason: 'x', date: today() })).rejects.toThrow(/more is being returned/);
  });
  it('controls discounts and payments', async () => {
    await expect(createOrder(as('sales'), { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 1, price: 100 }] })).rejects.toThrow(/cannot give discounts/);
    const { no } = await createOrder(admin, { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 1, price: 20000 }] });
    const pay = await recordPayment(as('sales'), no, { amount: 15000, method: 'Cash', ref: '' });
    await expect(recordPayment(admin, no, { amount: 6000, method: 'Cash', ref: '' })).rejects.toThrow(/only owes/);
    await reversePayment(admin, pay, 'Wrong customer');
    await expect(reversePayment(admin, pay, 'Again')).rejects.toThrow(/already reversed/);
    expect((await db.get(`orders/${no}`)).paid).toBe(0);
  });
  it('copies old dispatch-book entries without touching stock', async () => {
    await make(5);
    await recordPastDispatch(admin, { date: '2026-12-22', customerId: customer, destination: 'Town', method: '', signedBy: '', remarks: '', lines: [{ p: 'CREAM', qty: 6 }] });
    expect((await cream()).qty).toBe(5);
  });
});

describe('quick sales and labels', () => {
  it('records a counter sale, its payment and its stock in one step', async () => {
    await make(10);
    const sale = (qty: number, paid: number, c = as('sales')) => quickSale(c, { customerId: customer, date: today(), lines: [{ p: 'CREAM', qty, price: 20000 }], paid, method: 'Cash', ref: '', soldBy: 'S', notes: '' });
    const { no, total } = await sale(3, 50000);
    expect(total).toBe(60000);
    expect(await cream()).toMatchObject({ qty: 7, dispatched: 3, reserved: 0 });
    expect(await db.get(`orders/${no}`)).toMatchObject({ status: 'completed', paid: 50000 });
    await recordPayment(admin, no, { amount: 10000, method: 'Cash', ref: '' });
    await createOrder(admin, { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 5, price: 20000 }] });
    await expect(sale(3, 60000)).rejects.toThrow(/only 2 free/);
    await expect(sale(1, 20000, as('dispatch'))).rejects.toThrow(/not allowed/);
    expect(integrityCheck(await db.list('materials'), await db.list('products'), await db.list('journals'), await db.list('orders'))).toEqual([]);
  });
  it('numbers batches the way the labels do and expires them on the same calendar day', async () => {
    expect(batchNumber('WFW', '2026-12-14')).toBe('WFW141226');
    expect(addMonths('2026-12-18', 24)).toBe('2028-12-18');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    const no = await make(5);
    expect((await cream()).lots[no]).toMatchObject({ no: batchNumber('SC', today()), exp: addMonths(today(), 24) });
  });
});

describe('controls', () => {
  it('requires a reason, and holds adjustments until someone with authority approves', async () => {
    const line = { k: 'm' as const, id: 'JAR', name: 'Jar', unit: 'pcs', lotId: 'ADJ-' + today().slice(0, 4) + '-0001-2', lotNo: 'J', d: -3 };
    await expect(submitAdjustment(admin, { type: 'DAMAGE', reason: ' ', lines: [line] })).rejects.toThrow(/reason/i);
    const { no, posted } = await submitAdjustment(as('storekeeper'), { type: 'DAMAGE', reason: 'Broken', lines: [line] });
    expect(posted).toBe(false); expect((await mat('JAR')).qty).toBe(100);
    await expect(decideAdjustment(as('storekeeper'), no, true, '')).rejects.toThrow(/not allowed/);
    await decideAdjustment(admin, no, true, '');
    expect((await mat('JAR')).qty).toBe(97);
    await expect(submitAdjustment(admin, { type: 'DAMAGE', reason: 'x', lines: [{ ...line, d: -500 }] })).rejects.toThrow(/Only 97/);
  });
  it('writes one audit entry per action and saves nothing when an action fails', async () => {
    const before = (await db.list('audit')).length;
    await expect(createOrder(admin, { customerId: customer, date: today(), discount: 999999, lines: [{ p: 'CREAM', qty: 1, price: 20000 }] })).rejects.toThrow();
    expect((await db.list('audit')).length).toBe(before);
    await createOrder(admin, { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 1, price: 20000 }] });
    expect((await db.list('audit')).length).toBe(before + 1);
  });
  it('imports a list, skips what exists and explains bad rows', async () => {
    expect(parseTable('a,b\n"x, y","say ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
    const csv = 'type,code,name,category,unit_or_size,price\nraw,RM-HONEY,Honey,Food,kg,"12,000"\nraw,SHEA,Shea,Oils,kg,1\npackaging,PK-X,Tin,Tins,box,1\ncustomer,,Cus,,,\nsupplier,,New Supplier,,,';
    const r = await importList(admin, csv, () => {});
    expect(r.added).toEqual(['Honey', 'New Supplier']); expect(r.skipped).toEqual(['Shea', 'Cus']); expect(r.problems[0]).toMatch(/Row 4, Tin: unit must be/);
    expect((await mat('RM-HONEY')).price).toBe(12000);
  });
  it('imports formulas and past dispatches, once, without touching stock', async () => {
    const csv = ['type,code,name,unit_or_size,address,notes,product,quantity,batch_pieces,overhead,in_use,date',
      'formula,SHEA,Draft,g,,From paper,CREAM,900,10,5000,no,', 'formula,JAR,Draft,pcs,,,CREAM,10,,,,', 'formula,SHEA,Wrong,L,,,CREAM,1,10,,,',
      'dispatch,CREAM,Cus,,Kampala,Slip,,3,,,,2026-12-12', 'dispatch,NOPE,Cus,,,,,3,,,,2026-12-13'].join('\n');
    const before = (await cream()).qty;
    const r = await importList(admin, csv, () => {});
    expect(r.added).toEqual(['Formula, CREAM Draft', 'Dispatch, Cus 2026-12-12']);
    expect(r.problems).toHaveLength(2); expect(r.problems[0]).toMatch(/Row 4.*stocked in kg/);
    const f = (await db.list('formulas')).find((x) => x.name === 'Draft')!;
    expect(f).toMatchObject({ batchQty: 10, overhead: 5000, active: false }); expect(f.lines).toHaveLength(2);
    await expect(planProduction(admin, { formulaId: f.id, qty: 10, date: today(), responsible: 'A' })).rejects.toThrow(/not in use/);
    expect((await cream()).qty).toBe(before);
    expect((await importList(admin, csv, () => {})).skipped).toEqual(['Formula, CREAM Draft', 'Dispatch, Cus 2026-12-12']);
  });
  it('goods at an outlet are not sales until the outlet reports them', async () => {
    await make(40);
    const how = { method: 'Bus', vehicle: '', driver: '', parcelRef: '', transportCost: 0, remarks: '' };
    const start = (await cream()).qty, out = async () => (await db.get(`outlets/${customer}`))!;
    await sendToOutlet(admin, { ...how, outletId: customer, date: today(), lines: [{ p: 'CREAM', qty: 20 }] });
    expect((await cream()).qty).toBe(start - 20); expect((await out()).qty).toBe(20); expect(await db.list('orders')).toEqual([]);
    const sell = (qty: number, paid: number) => outletSale(admin, { outletId: customer, date: today(), lines: [{ p: 'CREAM', qty, price: 20000 }], paid, method: 'Cash', ref: '', notes: '' });
    await expect(sell(21, 0)).rejects.toThrow(/holds only 20/);
    const { no } = await sell(5, 60000);
    const o = (await db.get(`orders/${no}`))!;
    expect(o).toMatchObject({ total: 100000, paid: 60000, status: 'completed' }); expect(o.cogs).toBeGreaterThan(0);
    expect((await out()).qty).toBe(15); expect((await cream()).qty).toBe(start - 20);
    const data: any = Object.fromEntries(await Promise.all(['orders', 'dispatches'].map(async (c) => [c, await db.list(c)])));
    const f = { from: '2000-01-01', to: '2099-01-01', product: '', batch: '', customer: '', supplier: '', search: '', group: 'day' as const };
    const profit = runReport(REPORTS.find((r) => r.id === 'profit')!, data, f);
    expect(profit).toHaveLength(1); expect(profit[0].slice(2, 4)).toEqual([5, 100000]);
    await expect(undoOutletSale(admin, no, 'typo')).rejects.toThrow(/Reverse the payment/);
    await reversePayment(admin, (await db.list('payments'))[0].id, 'typo');
    await undoOutletSale(admin, no, 'typo'); await expect(undoOutletSale(admin, no, 'typo')).rejects.toThrow(/already undone/);
    expect((await out()).qty).toBe(20);
    await returnFromOutlet(admin, { outletId: customer, date: today(), good: { CREAM: 4 }, damaged: { CREAM: 1 }, reason: 'Slow' });
    expect((await out()).qty).toBe(15); expect((await cream()).qty).toBe(start - 16); expect((await cream()).damaged).toBe(1);
    await countOutlet(admin, { outletId: customer, date: today(), counted: { CREAM: 13 }, reason: 'Counted by A' });
    expect((await out()).qty).toBe(13);
    await expect(countOutlet(admin, { outletId: customer, date: today(), counted: { CREAM: 13 }, reason: 'x' })).rejects.toThrow(/nothing to change/);
    await returnFromOutlet(admin, { outletId: customer, date: today(), good: { CREAM: 13 }, damaged: {}, reason: 'Closing' });
    expect(await out()).toMatchObject({ qty: 0, stock: {} });
    expect(integrityCheck(await db.list('materials'), await db.list('products'), await db.list('journals'), await db.list('orders'))).toEqual([]);
  });
  it('counts an outlet that got goods before the system, and sells them', async () => {
    await countOutlet(admin, { outletId: customer, date: today(), counted: { CREAM: 9 }, reason: 'First count' });
    await outletSale(admin, { outletId: customer, date: today(), lines: [{ p: 'CREAM', qty: 9, price: 20000 }], paid: 0, method: 'Cash', ref: '', notes: '' });
    expect((await db.get(`outlets/${customer}`))!.qty).toBe(0);
  });
  it('imports old records once, by month', async () => {
    const csv = 'type,code,name,category,price,notes,date\nrecord,G1,Denis,Sales,56000,"Total, 56k\nSharon",2026-11-09\nrecord,G2,Betty,Note,,Hi,2026-12-01\nrecord,,X,,,,2026-12-01';
    expect((await importList(admin, csv, () => {})).added).toHaveLength(2);
    const again = await importList(admin, csv, () => {});
    expect([again.added.length, again.skipped.length, again.problems.length]).toEqual([0, 2, 1]);
    expect((await db.get('records/2026-11'))!.rows).toEqual([{ ref: 'G1', date: '2026-11-09', from: 'Denis', kind: 'Sales', text: 'Total, 56k\nSharon', amount: 56000 }]);
  });
  it('sets many prices at once, only for people allowed to', async () => {
    await setPrices(admin, [{ id: 'CREAM', price: 25000, min: 5 }]);
    expect(await cream()).toMatchObject({ price: 25000, min: 5 });
    await expect(setPrices(as('sales'), [{ id: 'CREAM', price: 1, min: 0 }])).rejects.toThrow(/not allowed/);
    await expect(setPrices(admin, [{ id: 'CREAM', price: -1, min: 0 }])).rejects.toThrow(/below zero/);
  });
  it('refuses duplicate codes', async () => {
    await expect(saveMaterial(admin, 'Shea', true, { name: 'x', kind: 'raw', unit: 'kg', category: '', min: 0, price: 0, active: true })).rejects.toThrow(/already used/);
  });
  it('survives simultaneous orders for the last pieces', async () => {
    await make(10);
    const r = await Promise.all([1, 2, 3].map(() => createOrder(admin, { customerId: customer, date: today(), discount: 0, lines: [{ p: 'CREAM', qty: 6, price: 20000 }] })));
    expect(r.map((x) => x.short[0]?.missing ?? 0)).toEqual([0, 2, 6]);
    expect((await cream()).reserved).toBe(10);
  });
  it('sample data runs through the real workflows and the ledger reconciles', async () => {
    const demo = await buildDemo();
    const issues = integrityCheck(await demo.list('materials'), await demo.list('products'), await demo.list('journals'), await demo.list('orders'));
    expect(issues).toEqual([]);
  });
});

describe('costing, photos and visits', () => {
  const l = (name: string, qty: number, unit: string, per: string, price: number, kind: 'raw' | 'pack' = 'raw') => ({ m: null, name, kind, qty, unit, per, price });
  const base = { labour: 0, power: 0, transport: 0, other: 0, wholesale: 0, retail: 0 };
  it('converts units, shares cost over good pieces only, and works out margin and markup', () => {
    const c = costOf({ ...base, lines: [l('Sugar', 500, 'g', 'kg', 4000), l('Bottle', 10, 'pcs', 'pcs', 800, 'pack')], planned: 10, good: 8, labour: 5000, other: 1000, wholesale: 2000, retail: 3500 });
    expect(c).toMatchObject({ raw: 2000, pack: 8000, extra: 6000, total: 16000, each: 2000, lost: 2, lostCost: 3200 });
    expect(c.wholesale).toMatchObject({ profit: 0, margin: 0 });
    expect(c.retail).toMatchObject({ profit: 1500, batch: 12000, markup: 0.75 });
    expect(c.retail.margin).toBeCloseTo(0.42857, 4);
    expect(priceFor(2000, 0.3)).toBe(2900);
    expect(priceFor(2000, 1)).toBe(0);
    expect(costOf({ ...base, lines: [], planned: 0, good: 0 })).toMatchObject({ total: 0, each: 0, lostCost: 0 });
  });
  it('saves a costing without touching stock or prices', async () => {
    const before = await db.get('products/CREAM');
    const v = { ...base, title: 'Trial', productId: 'CREAM', date: today(), paper: 0, notes: '', planned: 5, good: 5, lines: [l('Shea', 1, 'kg', 'kg', 10000)], retail: 5000 };
    const no = await saveCosting(admin, v);
    expect(await db.get(`costings/${no}`)).toMatchObject({ total: 10000, each: 2000 });
    expect(await db.get('products/CREAM')).toEqual(before);
    await expect(saveCosting(admin, { ...v, good: 0 })).rejects.toThrow(/good pieces/);
    await expect(saveCosting(admin, { ...v, labour: -1 })).rejects.toThrow(/below zero/);
    await expect(saveCosting(as('sales'), v)).rejects.toThrow(/not allowed/);
    expect((await db.list('audit')).some((a) => a.ref === no && !a.summary.includes('10,000'))).toBe(true);
  });
  it('keeps the list picture in step with the first photo', async () => {
    const add = (n: string) => addProductPhoto(admin, 'CREAM', { label: n, data: `data:image/jpeg;base64,${n}`, thumb: `data:image/jpeg;base64,t${n}` });
    const a = await add('A'), b = await add('B');
    expect(await db.get('products/CREAM')).toMatchObject({ thumb: 'data:image/jpeg;base64,tA', photos: [{ id: a, label: 'A' }, { id: b, label: 'B' }] });
    await changeProductPhoto(admin, 'CREAM', b, { main: true, thumb: 'data:image/jpeg;base64,tB' });
    expect(await db.get('products/CREAM')).toMatchObject({ thumb: 'data:image/jpeg;base64,tB', photos: [{ id: b }, { id: a }] });
    await changeProductPhoto(admin, 'CREAM', a, { label: 'Back label', thumb: null });
    await changeProductPhoto(admin, 'CREAM', a, { off: true, thumb: null });
    expect(await db.get('products/CREAM')).toMatchObject({ thumb: 'data:image/jpeg;base64,tB', photos: [{ id: b }] });
    await changeProductPhoto(admin, 'CREAM', b, { off: true, thumb: null });
    expect(await db.get('products/CREAM')).toMatchObject({ thumb: null, photos: [] });
    expect(await db.get(`attachments/${a}`)).toBeTruthy();
    const c = await add('X'), e = await add('Y');
    const n = await addProductPhoto(admin, 'CREAM', { label: 'Front', data: 'data:image/jpeg;base64,N', thumb: 'data:image/jpeg;base64,tN', instead: c });
    expect(await db.get('products/CREAM')).toMatchObject({ thumb: 'data:image/jpeg;base64,tN', photos: [{ id: n, label: 'Front' }, { id: e }] });
    const m = await addProductPhoto(admin, 'CREAM', { label: 'Back', data: 'data:image/jpeg;base64,M', thumb: 'data:image/jpeg;base64,tM', instead: e });
    expect(await db.get('products/CREAM')).toMatchObject({ thumb: 'data:image/jpeg;base64,tN', photos: [{ id: n }, { id: m }] });
    await expect(addProductPhoto(admin, 'CREAM', { label: '', data: 'data:image/jpeg;base64,Z', thumb: '', instead: c })).rejects.toThrow(/no longer/);
    for (const x of [n, m]) await changeProductPhoto(admin, 'CREAM', x, { off: true, thumb: null });
    for (const n of 'CDEFGH') await add(n);
    await expect(add('I')).rejects.toThrow(/up to 6/);
    await expect(addProductPhoto(as('dispatch'), 'CREAM', { label: '', data: 'data:image/png;base64,A', thumb: '' })).rejects.toThrow(/not allowed/);
  });
  it('records a visit that only grows, and ends at sign-out', async () => {
    const id = await startVisit(admin, { fresh: true, device: 'Mac, Safari', opened: ['Overview'], files: [] });
    expect(await touchVisit(admin, id, { opened: ['Orders', 'Overview'], files: [{ at: 1, what: 'Report.xlsx' }] })).toBe(true);
    expect(await touchVisit(admin, id, { opened: ['Dispatch'], files: [], out: true })).toBe(true);
    expect(await touchVisit(admin, id, { opened: ['People'], files: [] })).toBe(false);
    expect(await db.get(`visits/${id}`)).toMatchObject({ uid: 'admin', opened: ['Overview', 'Orders', 'Dispatch'], files: [{ what: 'Report.xlsx' }], out: true });
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; Infinix X6833B) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36')).toBe('Android phone, Chrome');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0 Safari/537.36 Edg/141.0')).toBe('Windows computer, Edge');
  });
});
