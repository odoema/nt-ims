import { useEffect, useRef, useState } from 'react';
import type { Product } from '../core/types';
import { addProductPhoto, changeProductPhoto } from '../core/flows/stock';
import { shrinkPhoto, thumbnail } from '../core/files';
import { Icon, Note, Section, Sheet, Text } from './kit';
import { useAction, useCan, useSession } from './store';

export const Thumb = ({ p, size = 44 }: { p: { thumb?: string | null; name: string }; size?: number }) =>
  p.thumb ? <img className="thumb" src={p.thumb} alt="" width={size} height={size} loading="lazy" /> : <span className="thumb none" style={{ width: size, height: size }}><Icon n="camera" size={18} /></span>;

const LABELS = ['Front', 'Back label', 'Pack sizes', 'Packed for dispatch'];

/** The product's own pictures: front, back label, sizes. The first one is shown in every list. */
export function ProductPhotos({ p }: { p: Product }) {
  const { ctx, db } = useSession();
  const can = useCan();
  const edit = can('products.edit');
  const [src, setSrc] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [fresh, setFresh] = useState<{ data: string; label: string; instead?: string } | null>(null);
  const [label, setLabel] = useState('');
  const { run, busy, error } = useAction();
  const file = useRef<HTMLInputElement>(null), swap = useRef<HTMLInputElement>(null);
  const photos = p.photos ?? [], ids = photos.map((x) => x.id).join();
  useEffect(() => {
    let on = true;
    for (const x of photos) if (!src[x.id]) db.get(`attachments/${x.id}`).then((a) => { if (on && a) setSrc((s) => ({ ...s, [x.id]: a.data })); }).catch(() => {});
    return () => { on = false; };
  }, [db, ids]); // eslint-disable-line
  if (!photos.length && !edit) return null;
  const at = photos.findIndex((x) => x.id === open), big = photos[at];
  const change = (v: { main?: boolean; off?: boolean; label?: string }, done: string) => run(async () => {
    // The list picture changes only when another photo becomes the first one.
    const first = v.main ? big.id : v.off ? photos.filter((x) => x.id !== big.id)[0]?.id : null;
    const data = first ? src[first] ?? (await db.get(`attachments/${first}`))?.data : null;
    await changeProductPhoto(ctx, p.id, big.id, { ...v, thumb: data ? await thumbnail(data) : null });
    if (v.off) setOpen(null);
  }, done);
  return (
    <Section title="Photos" side={edit && photos.length < 6 && <button className="btn small" disabled={busy} onClick={() => file.current!.click()}><Icon n="camera" size={16} />Add photo</button>}>
      <input ref={file} className="sr" tabIndex={-1} aria-label="Choose a product photo" type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) run(async () => setFresh({ data: await shrinkPhoto(f), label: photos.length ? 'Back label' : 'Front' })); }} />
      <input ref={swap} className="sr" tabIndex={-1} aria-label="Choose a picture to replace this one" type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0], old = big; e.target.value = ''; if (f && old) run(async () => { const data = await shrinkPhoto(f); setOpen(null); setFresh({ data, label: old.label, instead: old.id }); }); }} />
      {error && <Note tone="bad">{error}</Note>}
      {photos.length ? <div className="photos product">{photos.map((x) => <figure key={x.id}>{src[x.id] ? <button type="button" onClick={() => { setOpen(x.id); setLabel(x.label); }} aria-label={`Open photo: ${x.label}`}><img src={src[x.id]} alt={`${p.name}, ${x.label}`} /></button> : <div className="loading">Loading</div>}<figcaption>{x.label}</figcaption></figure>)}</div> : <p>No photo yet. Take one of the front, then one of the back label.</p>}
      {fresh && <Sheet title={fresh.instead ? `Replace a photo of ${p.name}` : `New photo of ${p.name}`} onClose={() => setFresh(null)} saveLabel="Save photo" done="Photo saved" onSave={async () => { await addProductPhoto(ctx, p.id, { ...fresh, thumb: await thumbnail(fresh.data) }); return true; }}>
        <img className="shot" src={fresh.data} alt="The photo you chose" /><div className="form"><Text label="What it shows" value={fresh.label} onChange={(x) => setFresh({ ...fresh, label: x })} list={LABELS} wide /></div></Sheet>}
      {big && <Sheet wide title={`${p.name} ${p.size}`} onClose={() => setOpen(null)} extra={edit && <><button type="button" className="btn quiet" disabled={busy} onClick={() => swap.current!.click()}>Replace photo</button>{at > 0 && <button type="button" className="btn quiet" disabled={busy} onClick={() => change({ main: true }, 'Main photo changed')}>Make main photo</button>}<button type="button" className="btn quiet" disabled={busy} onClick={() => change({ off: true }, 'Photo taken off')}>Take off</button></>}>
        <img className="shot" src={src[big.id]} alt={`${p.name}, ${big.label}`} />
        {photos.length > 1 && <div className="actions between"><button type="button" className="btn quiet small" onClick={() => { const n = photos[(at + photos.length - 1) % photos.length]; setOpen(n.id); setLabel(n.label); }}>Previous</button><span>{big.label}, {at + 1} of {photos.length}</span><button type="button" className="btn quiet small" onClick={() => { const n = photos[(at + 1) % photos.length]; setOpen(n.id); setLabel(n.label); }}>Next</button></div>}
        {edit && <div className="form"><Text label="What it shows" value={label} onChange={setLabel} list={LABELS} wide /></div>}
        {edit && label.trim() && label !== big.label && <button type="button" className="btn small" disabled={busy} onClick={() => change({ label }, 'Label changed')}>Save label</button>}
        {error && <Note tone="bad">{error}</Note>}</Sheet>}
    </Section>
  );
}
