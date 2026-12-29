import type { Ctx } from '../engine';

/** A gap longer than this starts a new visit. */
export const GAP = 30 * 60_000;
export interface VisitPart { opened: string[]; files: { at: number; what: string }[] }

export async function startVisit(ctx: Ctx, v: { fresh: boolean; device: string } & VisitPart): Promise<string> {
  const { db, user } = ctx, id = db.newId();
  await db.run(async (t) => t.set(`visits/${id}`, {
    uid: user.uid, name: user.name, email: user.email, start: db.serverTime(), seen: db.serverTime(),
    fresh: v.fresh, out: false, device: v.device.slice(0, 79), opened: v.opened.slice(0, 40), files: v.files.slice(0, 100),
  }));
  return id;
}
/** Adds to the visit. Two tabs can share one, so the stored lists are read first and only ever grow.
 *  Answers false if the visit has ended, so a new one should start. */
export async function touchVisit(ctx: Ctx, id: string, v: VisitPart & { out?: boolean }): Promise<boolean> {
  const { db } = ctx;
  return db.run(async (t) => {
    const old = await t.get(`visits/${id}`);
    if (!old || old.out) return false;
    t.update(`visits/${id}`, {
      seen: db.serverTime(), out: !!v.out,
      opened: [...new Set([...old.opened, ...v.opened])].slice(0, 40), files: [...old.files, ...v.files].slice(0, 100),
    });
    return true;
  });
}

/** Turns a browser's long description of itself into something a person can recognise. */
export function deviceName(ua: string): string {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'Android phone' : 'Android tablet') : /Windows/.test(ua) ? 'Windows computer' : /Mac OS X/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux computer' : 'Unknown device';
  const br = /Claude\//.test(ua) ? 'Claude app' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera' : /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'browser';
  return `${os}, ${br}`;
}
