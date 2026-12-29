import { outletSale, sendToOutlet } from '../core/flows/outlets';
import { MemoryDb } from '../core/db-memory';
import type { Ctx } from '../core/engine';
import type { AppUser } from '../core/types';
import { ALL_PERMS } from '../core/perms';
import { addDays, today } from '../core/format';
import { loadCatalogue, saveCompany } from '../core/flows/admin';
import { saveMaterial, saveProduct, submitAdjustment } from '../core/flows/stock';
import { createPurchase, receiveGoods, savePartner, testGoods, paySupplier } from '../core/flows/purchasing';
import { finishProduction, inspectBatch, planProduction, saveFormula, startProduction } from '../core/flows/production';
import { createOrder, deliverDispatch, prepareDispatch, recordPayment, sendDispatch, updateDispatch } from '../core/flows/sales';

export const DEMO_USER: AppUser = { uid: 'demo', email: 'demo@example.com', name: 'Demo User', role: 'admin', perms: ALL_PERMS, active: true };

const tests = { colour: 'Normal', smell: 'Clean', appearance: 'Good', purity: 'Good', moisture: 'Low', packaging: 'Sealed' };
const qc = { colour: 'Even', aroma: 'Pleasant', appearance: 'Good', texture: 'Smooth', ph: '', brix: '', weight: 'Within limit', packaging: 'Good' };

/** Invented sample figures. They run through the real workflows, so the demo obeys every rule of the live system. */
export async function buildDemo(): Promise<MemoryDb> {
  const db = new MemoryDb();
  const ctx: Ctx = { db, user: DEMO_USER };
  const real = Date.now();
  let shift = 40;
  db.clock = () => real - shift * 86400000;
  const day = (ago: number) => { shift = ago; return addDays(today(), -ago); };

  day(40);
  await saveCompany(ctx, { name: 'Nile Tropical Industries Ltd', address: 'Nebbi, Uganda', phone: '', email: '', tin: '', payTo: '', expiryDays: 60 });
  await loadCatalogue(ctx);
  const suppliers: string[] = [];
  for (const name of ['Sample Shea Cooperative', 'Sample Packaging Supplies', 'Sample Ingredients Traders']) suppliers.push(await savePartner(ctx, 'suppliers', null, { name, active: true }));
  const customers: string[] = [];
  for (const [name, address] of [['Sample Outlet, Nebbi', 'Nebbi'], ['Sample Shop, Kampala', 'Kampala'], ['Sample Pharmacy, Arua', 'Arua']]) customers.push(await savePartner(ctx, 'customers', null, { name, address, active: true }));

  const M: [string, string, 'raw' | 'pack', string, string, number, number, number, number][] = [
    // code, name, kind, category, unit, min, price, opening, supplier
    ['RM-SHEA', 'Raw shea butter', 'raw', 'Butters and oils', 'kg', 40, 14000, 120, 0],
    ['RM-MARASI', 'Marasi oil', 'raw', 'Butters and oils', 'L', 5, 45000, 12, 0],
    ['RM-COCO', 'Coconut oil', 'raw', 'Butters and oils', 'L', 10, 18000, 30, 2],
    ['RM-TURM', 'Turmeric powder', 'raw', 'Botanicals', 'kg', 3, 16000, 8, 2],
    ['RM-HIB', 'Dried hibiscus calyx', 'raw', 'Botanicals', 'kg', 15, 9000, 14, 2],
    ['RM-LYE', 'Soap base alkali', 'raw', 'Processing', 'kg', 5, 8500, 16, 2],
    ['RM-FRAG', 'Fragrance', 'raw', 'Processing', 'ml', 500, 90, 2400, 2],
    ['PK-WRAP', 'Soap carton', 'pack', 'Cartons', 'pcs', 200, 250, 900, 1],
    ['PK-JAR250', 'Jar with cap, 250 g', 'pack', 'Jars', 'pcs', 100, 1100, 260, 1],
    ['PK-LABEL', 'Product label', 'pack', 'Labels', 'pcs', 300, 120, 1400, 1],
    ['PK-POUCH', 'Tea pouch, 150 g', 'pack', 'Packaging bags', 'pcs', 150, 400, 90, 1],
  ];
  for (const [c, name, kind, category, unit, min, price, , s] of M) await saveMaterial(ctx, c, true, { name, kind, category, unit, min, price, supplierId: suppliers[s], location: kind === 'raw' ? 'Store A' : 'Store B', active: true });
  await submitAdjustment(ctx, { type: 'OPENING', date: day(38), reason: 'First stock count', lines: M.map(([id, name, kind, , unit, , cost, qty]) => ({ k: 'm', id, name, unit, lotId: null, lotNo: 'OPENING', d: qty, cost, exp: kind === 'raw' ? addDays(today(), id === 'RM-HIB' ? 25 : 300) : null })) });

  for (const [id, price, min] of [['SOAP-TM', 5000, 60], ['SOAP-BLK', 5000, 60], ['HIB-TEA', 8000, 40], ['CREAM-ANT', 20000, 30]] as const) {
    const p = (await db.get(`products/${id}`))!;
    await saveProduct(ctx, id, false, { ...p, price, min, shelfMonths: 24 });
  }
  const f1 = await saveFormula(ctx, null, { productId: 'SOAP-TM', name: 'Sample recipe', batchQty: 100, overhead: 40000, change: '', active: true, lines: [
    { m: 'RM-SHEA', name: 'Raw shea butter', kind: 'raw', qty: 9, unit: 'kg' }, { m: 'RM-COCO', name: 'Coconut oil', kind: 'raw', qty: 2500, unit: 'ml' },
    { m: 'RM-TURM', name: 'Turmeric powder', kind: 'raw', qty: 400, unit: 'g' }, { m: 'RM-LYE', name: 'Soap base alkali', kind: 'raw', qty: 1.4, unit: 'kg' },
    { m: 'PK-WRAP', name: 'Soap carton', kind: 'pack', qty: 100, unit: 'pcs' }, { m: 'PK-LABEL', name: 'Product label', kind: 'pack', qty: 100, unit: 'pcs' }] });
  const f2 = await saveFormula(ctx, null, { productId: 'CREAM-ANT', name: 'Sample recipe', batchQty: 50, overhead: 30000, change: '', active: true, lines: [
    { m: 'RM-SHEA', name: 'Raw shea butter', kind: 'raw', qty: 11, unit: 'kg' }, { m: 'RM-MARASI', name: 'Marasi oil', kind: 'raw', qty: 900, unit: 'ml' },
    { m: 'RM-FRAG', name: 'Fragrance', kind: 'raw', qty: 150, unit: 'ml' }, { m: 'PK-JAR250', name: 'Jar with cap, 250 g', kind: 'pack', qty: 50, unit: 'pcs' },
    { m: 'PK-LABEL', name: 'Product label', kind: 'pack', qty: 50, unit: 'pcs' }] });
  const f3 = await saveFormula(ctx, null, { productId: 'HIB-TEA', name: 'Sample recipe', batchQty: 20, overhead: 8000, change: '', active: true, lines: [
    { m: 'RM-HIB', name: 'Dried hibiscus calyx', kind: 'raw', qty: 3.1, unit: 'kg' }, { m: 'PK-POUCH', name: 'Tea pouch, 150 g', kind: 'pack', qty: 20, unit: 'pcs' }] });

  const make = async (f: string, qty: number, ago: number, good: number, waste: [string, number] | null) => {
    const no = await planProduction(ctx, { formulaId: f, qty, date: day(ago), responsible: 'Sample Operator' });
    await startProduction(ctx, no);
    const b = await db.get(`production/${no}`);
    const used = Object.fromEntries(b.lines.map((l: any) => [l.m, l.issued]));
    if (waste) used[waste[0]] += waste[1];
    day(ago - 1);
    await finishProduction(ctx, no, { used, wasted: waste ? { [waste[0]]: waste[1] } : {}, good, lost: qty - good, lossReason: qty - good || waste ? 'Trimming and spillage' : '', date: addDays(today(), 1 - ago), overhead: b.overhead });
    return no;
  };
  const b1 = await make(f1, 200, 30, 196, ['RM-SHEA', 0.6]);
  await inspectBatch(ctx, b1, { ...qc, approved: true, accepted: 194, sampleQty: 2, sampleAt: 'QC shelf 1', sampleUntil: addDays(today(), 330), remarks: '', date: day(28) });
  const b2 = await make(f2, 100, 21, 98, null);
  await inspectBatch(ctx, b2, { ...qc, approved: true, accepted: 97, sampleQty: 1, sampleAt: 'QC shelf 1', sampleUntil: addDays(today(), 330), remarks: '', date: day(19) });
  const b3 = await make(f3, 40, 12, 40, null);
  await inspectBatch(ctx, b3, { ...qc, brix: '', approved: true, accepted: 39, sampleQty: 1, sampleAt: 'QC shelf 2', sampleUntil: addDays(today(), 200), remarks: '', date: day(10) });

  const po = await createPurchase(ctx, { supplierId: suppliers[0], date: day(18), expected: addDays(today(), -14), lines: [{ m: 'RM-SHEA', qty: 80, price: 14500 }, { m: 'RM-MARASI', qty: 6, price: 46000 }] });
  const grn = await receiveGoods(ctx, po, { date: day(14), invoiceNo: 'S-118', deliveredBy: 'Boda delivery', lines: [{ m: 'RM-SHEA', arrived: 80, exp: addDays(today(), 350) }, { m: 'RM-MARASI', arrived: 6, exp: addDays(today(), 400) }] });
  await testGoods(ctx, grn, { date: day(14), results: [
    { m: 'RM-SHEA', accepted: 76, sample: 0.5, sampleAt: 'QC shelf 3', sampleUntil: addDays(today(), 180), tests, remarks: '4 kg had water in it' },
    { m: 'RM-MARASI', accepted: 6, sample: 0.1, sampleAt: 'QC shelf 3', sampleUntil: addDays(today(), 180), tests, remarks: '' }] });
  await paySupplier(ctx, po, { amount: 800000, method: 'Bank transfer', ref: '', date: day(13) });
  const po2 = await createPurchase(ctx, { supplierId: suppliers[2], date: day(4), expected: addDays(today(), -1), lines: [{ m: 'RM-HIB', qty: 40, price: 9200 }] });
  await receiveGoods(ctx, po2, { date: day(0), lines: [{ m: 'RM-HIB', arrived: 40, exp: addDays(today(), 360) }] });

  const sell = async (c: number, ago: number, lines: [string, number, number][], pay: number, stage: 0 | 1 | 2 | 3) => {
    const { no } = await createOrder(ctx, { customerId: customers[c], date: day(ago), due: addDays(today(), 14 - ago), discount: 0, lines: lines.map(([p, qty, price]) => ({ p, qty, price })) });
    if (pay) await recordPayment(ctx, no, { amount: pay, method: 'MTN Mobile Money', ref: '', date: addDays(today(), -ago) });
    if (stage < 1) return;
    const dn = await prepareDispatch(ctx, no, { destination: ['Nebbi', 'Kampala', 'Arua'][c], method: 'Bus parcel', driver: 'Sample Coaches', date: addDays(today(), -ago), lines: lines.map(([p, qty]) => ({ p, qty })) });
    if (stage < 2) return;
    await sendDispatch(ctx, dn);
    await updateDispatch(ctx, dn, { inTransit: true, parcelRef: 'P-4471' });
    if (stage === 3) await deliverDispatch(ctx, dn, { recipient: 'Shop attendant', date: addDays(today(), 1 - ago), delivered: {}, remarks: '' });
  };
  await sell(0, 16, [['SOAP-TM', 48, 5000], ['CREAM-ANT', 12, 20000]], 480000, 3);
  await sell(2, 9, [['CREAM-ANT', 20, 20000], ['HIB-TEA', 12, 8000]], 200000, 3);
  await sell(1, 2, [['SOAP-TM', 60, 5000], ['HIB-TEA', 12, 8000]], 0, 2);
  await sell(0, 1, [['SOAP-TM', 40, 5000], ['CREAM-ANT', 10, 20000]], 0, 1);
  await sell(2, 0, [['HIB-TEA', 30, 8000]], 0, 0);

  await make(f2, 60, 2, 59, null);
  const running = await planProduction(ctx, { formulaId: f1, qty: 150, date: day(0), responsible: 'Sample Operator' });
  await startProduction(ctx, running);
  await planProduction(ctx, { formulaId: f3, qty: 60, date: addDays(today(), 2), responsible: 'Sample Operator' });
  await sendToOutlet(ctx, { outletId: customers[1], date: day(8), lines: [{ p: 'SOAP-TM', qty: 20 }, { p: 'CREAM-ANT', qty: 6 }], method: 'Bus parcel', vehicle: '', driver: '', parcelRef: 'P-4502', transportCost: 5000, remarks: '' });
  await outletSale(ctx, { outletId: customers[1], date: day(3), lines: [{ p: 'SOAP-TM', qty: 7, price: 5000 }], paid: 20000, method: 'MTN Mobile Money', ref: '', notes: '' });
  shift = 0;
  return db;
}
