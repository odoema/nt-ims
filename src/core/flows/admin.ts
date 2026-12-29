import { act, fail, need, type Ctx } from '../engine';
import type { RecordBook, RecordRow } from '../types';
import type { AppUser, Company, Lists } from '../types';
import { ROLES } from '../perms';
import { CATALOGUE } from '../catalogue';

export async function invitePerson(ctx: Ctx, v: { email: string; name: string; role: string; perms: string[] }) {
  need(ctx, 'users.manage', 'manage people');
  const email = v.email.trim().toLowerCase();
  if (!/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(email)) fail('Enter a valid email address.');
  if (!v.name.trim()) fail('Enter the person\u2019s name.');
  return act(ctx, async (t) => {
    const data = { email, name: v.name.trim(), role: v.role, perms: v.perms };
    if (await t.get(`invites/${email}`)) t.update(`invites/${email}`, data); else await t.create(`invites/${email}`, data);
    return { action: 'invite', entity: 'user', ref: email, summary: `Invited ${data.name} as ${ROLES[v.role]?.label ?? v.role}` };
  });
}
export async function updatePerson(ctx: Ctx, uid: string, v: Pick<AppUser, 'name' | 'role' | 'perms' | 'active'>) {
  need(ctx, 'users.manage', 'manage people');
  if (uid === ctx.user.uid && (!v.active || !v.perms.includes('users.manage'))) fail('You cannot remove your own administrator access. Ask another administrator.');
  return act(ctx, async (t) => {
    const u = await t.must<AppUser>(`users/${uid}`, 'Person');
    t.update(`users/${uid}`, { name: v.name, role: v.role, perms: v.perms, active: v.active });
    return { action: 'update', entity: 'user', ref: u.email, summary: `${v.name}: ${ROLES[v.role]?.label ?? v.role}, ${v.perms.length} permissions, ${v.active ? 'active' : 'access removed'}` };
  });
}
/** Marks the first set-up as finished, which puts the launch checklist away for everyone. */
export async function finishSetup(ctx: Ctx) {
  need(ctx, 'settings.edit', 'finish the set-up');
  return act(ctx, async (t) => {
    if (!(await t.get('settings/launch'))) await t.create('settings/launch', { done: true });
    return { action: 'update', entity: 'settings', ref: 'launch', summary: 'Set-up finished' };
  });
}

/** The company's own choices for dropdowns, on top of names already used in the records. */
export async function saveLists(ctx: Ctx, v: Lists) {
  need(ctx, 'settings.edit', 'edit the dropdown lists');
  const tidy = (a: string[]) => [...new Set(a.map((x) => x.trim()).filter(Boolean))].slice(0, 200);
  const data = { people: tidy(v.people), places: tidy(v.places), storage: tidy(v.storage), carriers: tidy(v.carriers) };
  return act(ctx, async (t) => {
    if (await t.get('settings/lists')) t.update('settings/lists', data); else await t.create('settings/lists', data);
    return { action: 'update', entity: 'settings', ref: 'lists', summary: 'Updated the dropdown lists' };
  });
}

export async function saveCompany(ctx: Ctx, v: Company) {
  need(ctx, 'settings.edit', 'edit company details');
  return act(ctx, async (t) => {
    if (await t.get('settings/company')) t.update('settings/company', v); else await t.create('settings/company', v);
    return { action: 'update', entity: 'settings', ref: 'company', summary: 'Company details updated' };
  });
}
/** Adds old records to their month. Ones already there, by reference, are left alone. */
export async function addRecords(ctx: Ctx, month: string, rows: RecordRow[]) {
  need(ctx, 'settings.edit', 'add old records');
  return act(ctx, async (t) => {
    const old = await t.get<RecordBook>(`records/${month}`);
    const have = new Set(old?.rows.map((r) => r.ref));
    const fresh = rows.filter((r) => !have.has(r.ref));
    const all = [...(old?.rows ?? []), ...fresh];
    if (JSON.stringify(all).length > 900_000) fail(`There are too many records for ${month}.`);
    if (old && fresh.length) t.update(`records/${month}`, { rows: all });
    if (!old) await t.create(`records/${month}`, { month, rows: all });
    return { action: 'import', entity: 'records', ref: month, summary: `Added ${fresh.length} old records for ${month}`, result: fresh.length };
  });
}

/** Adds the Nile Tropical product list with zero stock. Products that already exist are left alone. */
export async function loadCatalogue(ctx: Ctx) {
  need(ctx, 'products.edit', 'add products');
  need(ctx, 'products.price', 'set selling prices');
  let added = 0;
  for (let i = 0; i < CATALOGUE.length; i += 8) {
    added += await act<number>(ctx, async (t) => {
      let n = 0;
      for (const c of CATALOGUE.slice(i, i + 8)) {
        if (await t.get(`products/${c.code}`)) continue;
        await t.create(`products/${c.code}`, {
          name: c.name, category: c.category, size: c.size, price: c.price, min: 0, shelfMonths: 24, batchCode: c.batch, notes: c.notes ?? null, active: true,
          qty: 0, reserved: 0, value: 0, lots: {}, produced: 0, dispatched: 0, damaged: 0, _j: null,
        }, 'product');
        n++;
      }
      return { action: 'import', entity: 'product', ref: `list-${i / 8 + 1}`, summary: `Added ${n} products from the Nile Tropical list`, result: n };
    });
  }
  return added;
}
