import { useEffect, useState, useSyncExternalStore } from "react";
import { atPassEnd, dropEndedPacks } from "./gig-pack";
import { words } from "./guest-pass";
import { toBase64Url } from "./password";
import { dropGigPacks } from "./phone-db";
import { ApiError } from "./sign-in-methods";

/**
 * A phone with no account that holds a guest pass (docs/PLAN-signin-guest.md 4.4). The `mls_guest` cookie is the proof
 * of who the guest is; what this file keeps only labels the phone's data and lists the passes it holds, so the phone can
 * show them with no signal and drop them when they end.
 */

/** The one localStorage key a guest phone writes. `src/data-kinds.ts` describes it. */
export const GUEST_KEY = "leadSheetsGuest";

/** One pass this phone accepted. `dismissed` is the reminders the guest closed (cook signin-guest-reminders writes it). */
export type HeldPass = {
  bandId: string;
  gigId: string;
  bandName: string;
  gigName: string;
  acceptedAt: number;
  expiresAt: number;
  dismissed: string[];
};
/** `guestId` labels this phone's band data (`leadSheetsPhoneOwner`); it is never sent as proof. `claimKey` is sent with a Join, the same one again on a retry. */
export type GuestPhone = { guestId: string; claimKey: string; passes: HeldPass[] };
/** What `POST /api/guest/claim` answers, the shape `PassOpening` in src/guest-pass.tsx. */
export type Opening = { bandId: string; gigId: string; gigName: string; bandName: string; expiresAt: number };

const randomId = () => toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
const isPass = (value: any): value is HeldPass =>
  typeof value?.bandId === "string" && typeof value.gigId === "string" && typeof value.expiresAt === "number" && typeof value.gigName === "string";

/** Whether `me` is a guest phone's label rather than an account's id. */
export const isGuestId = (me: string | null | undefined) => typeof me === "string" && me.startsWith("guest_");

function readStored(): GuestPhone | null {
  try {
    const value = JSON.parse(localStorage.getItem(GUEST_KEY) ?? "null");
    if (typeof value?.guestId !== "string" || typeof value.claimKey !== "string") return null;
    const passes = Array.isArray(value.passes) ? value.passes.filter(isPass).map((pass: HeldPass) => ({ ...pass, dismissed: Array.isArray(pass.dismissed) ? pass.dismissed : [] })) : [];
    return { guestId: value.guestId, claimKey: value.claimKey, passes };
  } catch {
    return null;
  }
}

let round = 0;
const listeners = new Set<() => void>();
const changed = () => {
  round += 1;
  for (const listener of listeners) listener();
};
function write(next: GuestPhone) {
  try {
    localStorage.setItem(GUEST_KEY, JSON.stringify(next));
  } catch {}
  changed();
}

/** This phone's guest record, made the first time it is needed. The claim key is written before any request carries it. */
export function guestPhone(): GuestPhone {
  const held = readStored();
  if (held) return held;
  const made = { guestId: `guest_${randomId().slice(0, 22)}`, claimKey: randomId().slice(0, 22), passes: [] };
  write(made);
  return made;
}

/** Keeps the pass the Worker just gave this phone, replacing any older record of the same gig. */
export function keepPass(opening: Opening, now = Date.now()) {
  const phone = guestPhone();
  const old = phone.passes.find((pass) => pass.bandId === opening.bandId && pass.gigId === opening.gigId);
  const pass: HeldPass = { bandId: opening.bandId, gigId: opening.gigId, bandName: opening.bandName, gigName: opening.gigName, acceptedAt: old?.acceptedAt ?? now, expiresAt: opening.expiresAt, dismissed: old?.dismissed ?? [] };
  write({ ...phone, passes: [...phone.passes.filter((held) => held !== old), pass] });
}

/** Takes passes off the phone, record and pack together. With no `gone`, every pass that has ended by `now`. */
export async function dropPasses(gone: (pass: HeldPass) => boolean = (pass) => pass.expiresAt <= Date.now()) {
  const phone = readStored();
  const leaving = phone?.passes.filter(gone) ?? [];
  if (phone && leaving.length > 0) write({ ...phone, passes: phone.passes.filter((pass) => !leaving.includes(pass)) });
  await dropEndedPacks();
  if (leaving.length > 0) await dropGigPacks((pack) => leaving.some((pass) => pass.bandId === pack.gig.bandId && pass.gigId === pack.gig.gigId));
}

/** Takes one gig's pass off the phone, when the server says it is over. */
export const dropPass = (bandId: string, gigId: string) => dropPasses((pass) => pass.bandId === bandId && pass.gigId === gigId);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  const fromOtherTab = (event: StorageEvent) => event.key === GUEST_KEY && changed();
  window.addEventListener("storage", fromOtherTab);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", fromOtherTab);
  };
};
const roundNow = () => round;

/** Words for a pass the server called over, kept for this launch so the guest home can say why a gig left it. */
let overWords: string | null = null;
export const passOver = (words: string) => {
  overWords = words;
  changed();
};

/**
 * The live passes on this phone, read again whenever they change. `active` is false for a phone with an account, which
 * never shows the guest home. Each pass leaves, record and pack, the moment it ends, with or without a signal.
 */
export function useGuestPhone(active: boolean): { me: string | null; passes: HeldPass[]; over: string | null } {
  useSyncExternalStore(subscribe, roundNow, roundNow);
  const [now, setNow] = useState(Date.now);
  const held = readStored();
  const passes = held?.passes.filter((pass) => pass.expiresAt > now) ?? [];
  const next = passes.reduce<number | null>((soonest, pass) => (soonest === null || pass.expiresAt < soonest ? pass.expiresAt : soonest), null);
  useEffect(() => {
    if (held && held.passes.length > passes.length) dropPasses().catch(() => {});
    return atPassEnd({ expiresAt: next }, () => {
      // A pass that ends while the app is open says so; one that ended while it was closed just leaves.
      passOver(words(new ApiError("pass-ended", 410)));
      setNow(Date.now());
      dropPasses().catch(() => {});
    });
  }, [next, held?.passes.length]);
  if (!active) return { me: null, passes: [], over: null };
  return { me: passes.length > 0 || overWords ? (held?.guestId ?? null) : null, passes, over: overWords };
}
