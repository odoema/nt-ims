import { act, fail, need, type Ctx } from '../engine';
import type { AppUser, Company } from '../types';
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
export async function saveCompany(ctx: Ctx, v: Company) {
  need(ctx, 'settings.edit', 'edit company details');
  return act(ctx, async (t) => {
    if (await t.get('settings/company')) t.update('settings/company', v); else await t.create('settings/company', v);
    return { action: 'update', entity: 'settings', ref: 'company', summary: 'Company details updated' };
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
