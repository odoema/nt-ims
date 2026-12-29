import { useState } from 'react';
import type { AppUser, Invite } from '../../core/types';
import { PERMISSIONS, ROLES } from '../../core/perms';
import { invitePerson, updatePerson } from '../../core/flows/admin';
import { Check, Note, Page, PickField, Section, Sheet, Status, Table, Text } from '../kit';
import { useCol, useSession } from '../store';

const roles = Object.entries(ROLES).map(([k, r]) => [k, r.label] as [string, string]);
function PersonForm({ person, invite, onClose }: { person?: AppUser; invite?: Invite; onClose: () => void }) {
  const { ctx } = useSession();
  const src = person ?? invite;
  const [v, set] = useState({ email: src?.email ?? '', name: src?.name ?? '', role: src?.role ?? 'storekeeper', perms: src?.perms ?? ROLES.storekeeper.perms, active: person?.active ?? true });
  const custom = [...v.perms].sort().join() !== [...ROLES[v.role].perms].sort().join();
  return (
    <Sheet wide title={person ? person.name : invite ? `Invitation for ${invite.name}` : 'Add a person'} onClose={onClose} saveLabel={person || invite ? 'Save changes' : 'Give access'} done={person ? 'Access updated' : 'Access is ready. Tell them to sign in with that email'} onSave={() => (person ? updatePerson(ctx, person.uid, v) : invitePerson(ctx, v)).then(() => true)}>
      {!person && <p>They sign in with this exact email, using Google or a password they choose. No message is sent, so tell them yourself.</p>}
      <div className="form"><Text label="Name" value={v.name} onChange={(name) => set({ ...v, name })} required /><Text label="Email" type="email" value={v.email} onChange={(email) => set({ ...v, email })} disabled={!!src} required /><PickField label="Role" value={v.role} onChange={(role) => set({ ...v, role, perms: ROLES[role].perms })} options={roles} placeholder={null} hint={custom ? 'Adjusted below. Choosing a role resets the boxes.' : 'The boxes below show what this role can do.'} wide />{person && <Check label="Can sign in" hint="Switch off to remove access at once. Their past work stays on record." value={v.active} onChange={(active) => set({ ...v, active })} />}</div>
      {PERMISSIONS.map((g) => <div key={g.group}><h3>{g.group}</h3><div className="perm">{g.items.map(([k, label]) => <Check key={k} label={label} value={v.perms.includes(k)} onChange={(on) => set({ ...v, perms: on ? [...v.perms, k] : v.perms.filter((x) => x !== k) })} />)}</div></div>)}
    </Sheet>
  );
}
export default function People() {
  const { user } = useSession();
  const users = useCol<AppUser & { id: string }>('users'), invites = useCol<Invite>('invites');
  const [open, setOpen] = useState<{ person?: AppUser; invite?: Invite } | null>(null);
  const waiting = invites.data.filter((i) => !users.data.some((u) => u.email === i.email));
  return (
    <Page title="People" about="Each person signs in as themselves, so every record shows who did it." actions={<button className="btn primary" onClick={() => setOpen({})}>Add a person</button>}>
      {users.error && <Note tone="bad">{users.error}</Note>}
      <Section title="Has access"><Table rows={users.data} loading={users.loading} empty="No one yet." cols={[{ h: 'Name', c: (u) => <>{u.name}{u.uid === user.uid ? ' (you)' : ''}<span className="sub">{u.email}</span></> }, { h: 'Role', c: (u) => ROLES[u.role]?.label ?? u.role }, { h: 'Permissions', num: true, c: (u) => u.perms.length }, { h: 'Access', c: (u) => <Status s={u.active ? 'approved' : 'cancelled'} label={u.active ? 'Active' : 'Removed'} /> }, { h: 'Change', c: (u) => <button className="btn quiet small" onClick={() => setOpen({ person: u })}>Change</button> }]} /></Section>
      {!!waiting.length && <Section title="Invited, not signed in yet"><Table rows={waiting} cols={[{ h: 'Name', c: (u) => <>{u.name}<span className="sub">{u.email}</span></> }, { h: 'Role', c: (u) => ROLES[u.role]?.label ?? u.role }, { h: 'Change', c: (u) => <button className="btn quiet small" onClick={() => setOpen({ invite: u })}>Change</button> }]} /></Section>}
      {open && <PersonForm {...open} onClose={() => setOpen(null)} />}
    </Page>
  );
}
