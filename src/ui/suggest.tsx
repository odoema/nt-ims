import { useMemo, type ReactNode } from 'react';
import type { AppUser, Dispatch, Lists, Material, Order, Partner, Product, Production } from '../core/types';
import { Choices } from './kit';
import { useAll, useCol, useRecent, useSession } from './store';

export const STORAGE = ['Raw Material Storage Area', 'Ingredients Storage Area', 'Packaging store', 'Finished Products Dispatch Area', 'Temporary storage of finished products', 'Finished product cabinet', 'Quality control section', 'Quality Control Mini Laboratory'];
export const CARRIERS = ['Nile Star', 'Link Bus', 'Kampala Coach', 'Company vehicle', 'Boda boda'];
const RESULT = ['Good', 'Acceptable', 'Not acceptable'];

/** Gathers names and places from the lists in Settings and from records this person may already see. */
export function SuggestProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const lists = useCol<Lists & { id: string }>('settings').data.find((x) => x.id === 'lists');
  const users = useAll<AppUser>('users', 'users.manage').data;
  const customers = useAll<Partner>('customers', 'customers.view').data, suppliers = useAll<Partner>('suppliers', 'suppliers.view').data;
  const products = useAll<Product>('products', 'products.view').data, materials = useAll<Material>('materials', 'materials.view').data;
  const dispatches = useRecent<Dispatch>('dispatches', 'dispatch.view').data, orders = useRecent<Order>('orders', 'orders.view').data, production = useRecent<Production>('production', 'production.view').data;
  const value = useMemo(() => {
    const set = (...a: (string | null | undefined)[][]) => [...new Set(a.flat().map((x) => x?.trim()).filter(Boolean) as string[])].sort((x, y) => x.localeCompare(y));
    const people = set([user.name], lists?.people ?? [], users.map((u) => u.name), production.map((b) => b.responsible), dispatches.map((d) => d.signedBy));
    const storage = set(lists?.storage ?? STORAGE, materials.map((m) => m.location), materials.flatMap((m) => Object.values(m.lots).map((l) => (l as { loc?: string | null }).loc)));
    const places = set(lists?.places ?? [], customers.map((c) => c.address), dispatches.map((d) => d.destination), orders.map((o) => o.destination));
    const carriers = set(lists?.carriers ?? CARRIERS, dispatches.map((d) => d.vehicle));
    const receivers = set(customers.map((c) => c.name), customers.map((c) => c.contact), dispatches.map((d) => d.recipient), people);
    const c: Record<string, string[]> = {
      'Person responsible': people, 'Signed by': people, 'Sold by': people, 'Brought by': set(people, suppliers.map((x) => x.name), carriers), 'Driver or person carrying it': set(people, dispatches.map((d) => d.driver)),
      'Received by': receivers, 'Who will receive it': receivers,
      'Storage location': storage, 'Stored at': storage, 'Location': storage, 'Sample kept at': storage, 'Samples kept at': storage,
      'Destination': places, 'Town or address': places, 'Bus, vehicle or number plate': carriers,
      'Unit size': set(products.map((p) => p.size)), 'Formula name': ['Standard', 'Trial'],
    };
    for (const x of ['Colour', 'Smell', 'Aroma', 'Appearance', 'Texture', 'Purity', 'Moisture', 'Packaging']) c[x] = RESULT;
    return c;
  }, [user, lists, users, customers, suppliers, products, materials, dispatches, orders, production]);
  return <Choices.Provider value={value}>{children}</Choices.Provider>;
}
