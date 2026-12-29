import { fail, UserError, type Ctx } from './engine';
import { saveMaterial, saveProduct } from './flows/stock';
import { savePartner } from './flows/purchasing';
import { saveFormula } from './flows/production';
import { recordPastDispatch } from './flows/sales';
import { addRecords } from './flows/admin';
import type { FormulaLine, RecordRow } from './types';
import { compatibleUnits, UNITS } from './units';

/** Splits CSV or text pasted from a spreadsheet. Quoted cells may hold commas. */
export function parseTable(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const sep = clean.split('\n')[0].includes('\t') ? '\t' : ',';
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) { if (c === '"') { if (clean[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
    else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { rows.at(-1)!.push(cell.trim()); cell = ''; }
    else if (c === '\n') { rows.at(-1)!.push(cell.trim()); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1)!.push(cell.trim());
  return rows.filter((r) => r.some(Boolean));
}

export const IMPORT_COLUMNS = ['type', 'code', 'name', 'category', 'unit_or_size', 'price', 'minimum', 'location', 'phone', 'address', 'notes',
  'product', 'quantity', 'batch_pieces', 'overhead', 'in_use', 'date'];
const TYPES = ['raw', 'packaging', 'product', 'customer', 'supplier', 'formula', 'dispatch', 'record'];

export async function importList(ctx: Ctx, text: string, progress: (done: number, of: number) => void) {
  const [head, ...rows] = parseTable(text);
  if (!head) fail('The list is empty.');
  const at = Object.fromEntries(head.map((h, i) => [h.toLowerCase().replace(/ /g, '_'), i]));
  for (const c of ['type', 'name']) if (at[c] === undefined) fail(`The first row must be headings and include "${c}".`);
  const get = (r: string[], c: string) => (at[c] === undefined ? '' : r[at[c]] ?? '');
  const number = (s: string) => { const n = Number(s.replace(/[, ]/g, '') || 0); if (!Number.isFinite(n) || n < 0) fail(`"${s}" is not a number.`); return n; };
  const added: string[] = [], skipped: string[] = [], problems: string[] = [];
  const [customers, suppliers] = await Promise.all((['customers', 'suppliers'] as const).map((c) => (rows.some((r) => `${get(r, 'type').toLowerCase()}s` === c) ? ctx.db.list(c) : [])));
  // Formulas and past dispatches take one row per line, so they are gathered here and saved after everything they refer to.
  const groups = new Map<string, { row: number; type: string; name: string; rows: string[][] }>();
  const records = new Map<string, RecordRow[]>();
  for (const [i, r] of rows.entries()) {
    const type = get(r, 'type').toLowerCase(), name = get(r, 'name'), code = get(r, 'code'), unit = get(r, 'unit_or_size');
    try {
      if (!TYPES.includes(type)) fail(`type must be one of ${TYPES.join(', ')}`);
      if (type === 'record') {
        const day = get(r, 'date');
        if (!/^\d{4}-\d\d-\d\d$/.test(day) || !code) fail('a record needs a code and a date like 2026-12-22');
        const m = day.slice(0, 7);
        records.set(m, [...(records.get(m) ?? []), { ref: code, date: day, from: name, kind: get(r, 'category'), text: get(r, 'notes'), amount: number(get(r, 'price')) }]);
        continue;
      }
      if (type === 'formula' || type === 'dispatch') {
        const key = JSON.stringify([type, name.toLowerCase(), get(r, type === 'formula' ? 'product' : 'date').toUpperCase()]);
        if (!groups.has(key)) groups.set(key, { row: i + 2, type, name, rows: [] });
        groups.get(key)!.rows.push(r);
        continue;
      }
      if (type === 'raw' || type === 'packaging') {
        if (!(UNITS as readonly string[]).includes(unit)) fail(`unit must be one of ${UNITS.join(', ')}`);
        await saveMaterial(ctx, code, true, { name, kind: type === 'raw' ? 'raw' : 'pack', category: get(r, 'category'), unit, min: number(get(r, 'minimum')), price: number(get(r, 'price')), location: get(r, 'location'), notes: get(r, 'notes'), supplierId: null, active: true });
      } else if (type === 'product') {
        await saveProduct(ctx, code, true, { name, category: get(r, 'category'), size: unit, price: number(get(r, 'price')), min: number(get(r, 'minimum')), shelfMonths: 24, batchCode: '', notes: get(r, 'notes'), active: true });
      } else {
        if ((type === 'customer' ? customers : suppliers).some((x) => x.name.toLowerCase() === name.toLowerCase())) { skipped.push(name); continue; }
        await savePartner(ctx, type === 'customer' ? 'customers' : 'suppliers', null, { name, phone: get(r, 'phone'), address: get(r, 'address'), notes: get(r, 'notes'), active: true });
      }
      added.push(name);
    } catch (e: any) {
      if (e instanceof UserError && /already used/.test(e.message)) skipped.push(name);
      else problems.push(`Row ${i + 2}, ${name || 'no name'}: ${e.message}`);
    }
    progress(i + 1, rows.length);
  }
  if (groups.size) {
    const [materials, formulas, people, sent] = await Promise.all([ctx.db.list('materials'), ctx.db.list('formulas'), ctx.db.list('customers'), ctx.db.list('dispatches')]);
    for (const g of groups.values()) {
      const first = (c: string) => g.rows.map((r) => get(r, c)).find(Boolean) ?? '';
      const label = g.type === 'formula' ? `Formula, ${first('product')} ${g.name}` : `Dispatch, ${g.name} ${first('date')}`;
      try {
        if (g.type === 'formula') {
          const productId = first('product').toUpperCase(), name = g.name || 'Standard';
          if (formulas.some((f) => f.productId === productId && f.name.toLowerCase() === name.toLowerCase())) { skipped.push(label); continue; }
          const lines = g.rows.map((r): FormulaLine => {
            const m = materials.find((x) => x.id === get(r, 'code').toUpperCase()) ?? fail(`material ${get(r, 'code')} is not in the materials list`);
            const unit = get(r, 'unit_or_size');
            if (!compatibleUnits(m.unit).includes(unit)) fail(`${m.name} is stocked in ${m.unit}, so its quantity cannot be in "${unit}"`);
            return { m: m.id, name: m.name, kind: m.kind, qty: number(get(r, 'quantity')), unit };
          });
          await saveFormula(ctx, null, { productId, name, batchQty: number(first('batch_pieces')), lines, overhead: number(first('overhead')), change: first('notes'), active: first('in_use').toLowerCase() !== 'no' });
        } else {
          const date = first('date');
          if (!/^\d{4}-\d\d-\d\d$/.test(date)) fail('date must look like 2026-12-22');
          const c = people.find((x) => x.name.toLowerCase() === g.name.toLowerCase()) ?? fail(`${g.name} is not in the contacts`);
          if (sent.some((d) => d.legacy && d.customerId === c.id && d.date === date)) { skipped.push(label); continue; }
          await recordPastDispatch(ctx, { date, customerId: c.id, destination: first('address'), method: '', signedBy: '', remarks: first('notes'), lines: g.rows.map((r) => ({ p: get(r, 'code').toUpperCase(), qty: number(get(r, 'quantity')) })) });
        }
        added.push(label);
      } catch (e: any) { problems.push(`Row ${g.row}, ${label}: ${e.message}`); }
    }
  }
  for (const [month, list] of records) {
    try {
      const n = await addRecords(ctx, month, list);
      for (let i = 0; i < list.length; i++) (i < n ? added : skipped).push(`Old record, ${month}`);
    } catch (e: any) { problems.push(`Old records for ${month}: ${e.message}`); }
  }
  return { added, skipped, problems };
}
