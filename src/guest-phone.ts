import { useEffect, useSyncExternalStore } from "react";
import { APP_NAME } from "./data-kinds";
import { atPassEnd, dropEndedPacks } from "./gig-pack";
import { words } from "./guest-pass";
import { toBase64Url } from "./password";
import { dropGigPacks } from "./phone-db";
import { api, ApiError } from "./sign-in-methods";

/**
 * A phone with no account that holds a guest pass (docs/PLAN-signin-guest.md 4.4, 4.5). The `mls_guest` cookie is the
 * proof of who the guest is; what this file keeps only labels the phone's data, lists the passes it holds and tracks
 * which in-app reminders were dismissed, so the phone can show them with no signal and drop them when they end.
 */

/** The one localStorage key a guest phone writes. `src/data-kinds.ts` describes it. */
export const GUEST_KEY = "leadSheetsGuest";

export const ONE_HOUR_MS = 60 * 60 * 1000;
export const ONE_DAY_MS = 24 * ONE_HOUR_MS;
export type ReminderStage = "1d" | "1h";
export type PassReminder = {
  bandId: string;
  gigId: string;
  gigName: string;
  bandName: string;
  stage: ReminderStage;
  text: string;
};

const TIME_UP = "Your 7 days with ";

/**
 * Screen words for in-app guest reminders and the 7-day ended state (docs/PLAN-signin-guest.md 4.5). A reminder reads
 * `lead + gig name + " " + ends[stage] + rest`; the gig view's bar lays the pieces out so the time left always shows.
 */
export const REMINDER_MESSAGES = {
  lead: "Your guest pass for ",
  ends: { "1d": "ends in 1 day.", "1h": "ends in 1 hour." } satisfies Record<ReminderStage, string>,
  rest: ` Create an account to keep using ${APP_NAME} after that.`,
  ended: (bandName: string) => `${TIME_UP}${bandName || "the band"} are up. Create an account to keep using ${APP_NAME}. To see that gig again, ask the band for a new invite.`,
  create: "Create account",
  dismissLabel: "Dismiss reminder",
} as const;

/** Whether the guest home's `over` words are the 7-days-up line rather than a pass the server called over. */
export const isTimeUp = (over: string | null) => over?.startsWith(TIME_UP) ?? false;

/** One pass this phone accepted. `dismissed` is the reminders the guest closed ("1d", "1h"). */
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
  typeof value?.bandId === "string" &&
  typeof value.gigId === "string" &&
  typeof value.expiresAt === "number" &&
  Number.isFinite(value.expiresAt) &&
  typeof value.gigName === "string";

/** Whether `me` is a guest phone's label rather than an account's id. */
export const isGuestId = (me: string | null | undefined) => typeof me === "string" && me.startsWith("guest_");

function readStored(): GuestPhone | null {
  try {
    const value = JSON.parse(localStorage.getItem(GUEST_KEY) ?? "null");
    if (typeof value?.guestId !== "string" || typeof value.claimKey !== "string") return null;
    const passes = Array.isArray(value.passes)
      ? value.passes.filter(isPass).map((pass: HeldPass) => ({
          ...pass,
          bandName: typeof pass.bandName === "string" ? pass.bandName : "",
          dismissed: Array.isArray(pass.dismissed) ? pass.dismissed.filter((item: unknown): item is string => typeof item === "string") : [],
        }))
      : [];
    return { guestId: value.guestId, claimKey: value.claimKey, passes };
  } catch {
    return null;
  }
}

/** The reminder due for `pass` at `now`, or null if none is due, it was dismissed, or the end is invalid. */
export function reminderFor(pass: HeldPass | null | undefined, now = Date.now()): PassReminder | null {
  if (!pass || typeof pass.expiresAt !== "number" || !Number.isFinite(pass.expiresAt)) return null;
  const left = pass.expiresAt - now;
  if (left <= 0 || left > ONE_DAY_MS) return null;
  const stage: ReminderStage = left <= ONE_HOUR_MS ? "1h" : "1d";
  if (Array.isArray(pass.dismissed) && pass.dismissed.includes(stage)) return null;
  const text = `${REMINDER_MESSAGES.lead}${pass.gigName} ${REMINDER_MESSAGES.ends[stage]}${REMINDER_MESSAGES.rest}`;
  return { bandId: pass.bandId, gigId: pass.gigId, gigName: pass.gigName, bandName: pass.bandName, stage, text };
}

/** All due, non-dismissed reminders for `passes`, soonest ending first. */
export function remindersFor(passes: readonly HeldPass[], now = Date.now()): PassReminder[] {
  return [...passes]
    .sort((a, b) => a.expiresAt - b.expiresAt)
    .flatMap((pass) => {
      const item = reminderFor(pass, now);
      return item ? [item] : [];
    });
}

/** Next clock moment when any pass crosses 1 day left, 1 hour left, or its end. */
export function nextReminderAt(passes: readonly HeldPass[], now = Date.now()): number | null {
  let soonest: number | null = null;
  for (const pass of passes) {
    if (typeof pass.expiresAt !== "number" || !Number.isFinite(pass.expiresAt) || pass.expiresAt <= now) continue;
    const left = pass.expiresAt - now;
    const mark = left > ONE_DAY_MS ? pass.expiresAt - ONE_DAY_MS : left > ONE_HOUR_MS ? pass.expiresAt - ONE_HOUR_MS : pass.expiresAt;
    if (soonest === null || mark < soonest) soonest = mark;
  }
  return soonest;
}

function atThreshold(at: number | null, then: () => void): () => void {
  if (at === null) return () => {};
  let cancel = () => {};
  const arm = () => {
    cancel = atPassEnd({ expiresAt: at }, () => {
      if (Date.now() < at) arm();
      else then();
    });
  };
  arm();
  return () => cancel();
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
  overWords = null;
  const phone = guestPhone();
  const old = phone.passes.find((pass) => pass.bandId === opening.bandId && pass.gigId === opening.gigId);
  const pass: HeldPass = { bandId: opening.bandId, gigId: opening.gigId, bandName: opening.bandName, gigName: opening.gigName, acceptedAt: old?.acceptedAt ?? now, expiresAt: opening.expiresAt, dismissed: old?.dismissed ?? [] };
  write({ ...phone, passes: [...phone.passes.filter((held) => held !== old), pass] });
}

/** Marks a reminder stage dismissed for one pass in `leadSheetsGuest` and notifies open screens. */
export function dismissReminder(bandId: string, gigId: string, stage: ReminderStage) {
  const phone = readStored();
  if (!phone) return;
  let updated = false;
  const passes = phone.passes.map((pass) => {
    if (pass.bandId !== bandId || pass.gigId !== gigId || pass.dismissed.includes(stage)) return pass;
    updated = true;
    return { ...pass, dismissed: [...pass.dismissed, stage] };
  });
  if (updated) write({ ...phone, passes });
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

/** How many times one launch asks the Worker to keep this phone's passes: the cap `useAccount`'s retries use. */
const KEEP_TRIES = 3;
const KEEP_WAIT_MS = 1000;
let keepTries = 0;
let keeping = false;

/**
 * Once an account is on a phone whose guest record holds a pass, asks the Worker to hand the live passes to that account
 * (`POST /api/guest/keep`, which reads the session and the guest cookie together). An answer of 200 takes the record off
 * the phone. With no answer it tries again, at most `KEEP_TRIES` times this launch, then again at the next launch.
 * Any other answer waits for the next launch. Resolves true once the record is gone.
 */
export async function keepGuestPasses(send: (input: string, init: RequestInit) => Promise<Response> = fetch): Promise<boolean> {
  if (keeping || !readStored()?.passes.length) return false;
  keeping = true;
  try {
    while (keepTries < KEEP_TRIES) {
      keepTries += 1;
      try {
        await api<{ moved: number }>("/api/guest/keep", {}, send);
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 0) return false;
        if (keepTries < KEEP_TRIES) await new Promise((done) => setTimeout(done, KEEP_WAIT_MS * keepTries));
        continue;
      }
      try {
        localStorage.removeItem(GUEST_KEY);
      } catch {}
      changed();
      return true;
    }
    return false;
  } finally {
    keeping = false;
  }
}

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

/** Words for a pass the server called over, or whose 7 days ran out, kept for this launch so the guest home can say why. */
let overWords: string | null = null;
export const passOver = (words: string) => {
  overWords = words;
  changed();
};

/** The due reminder for `(bandId, gigId)` on a guest phone, refreshed whenever `leadSheetsGuest` or the threshold timer ticks. */
export function usePassReminder(bandId: string, gigId: string): PassReminder | null {
  useSyncExternalStore(subscribe, roundNow, roundNow);
  if (!bandId || !gigId) return null;
  const pass = readStored()?.passes.find((item) => item.bandId === bandId && item.gigId === gigId);
  return reminderFor(pass, Date.now());
}

/** The guest home's words once every pass on the phone has ended by `now`: the 7 days with the band whose pass ended last are up. */
function timeUpWords(held: GuestPhone | null, now: number): string | null {
  if (!held || held.passes.length === 0 || held.passes.some((pass) => pass.expiresAt > now)) return null;
  const last = held.passes.reduce((latest, pass) => (pass.expiresAt > latest.expiresAt ? pass : latest));
  return REMINDER_MESSAGES.ended(last.bandName);
}

/**
 * The live passes on this phone, read again whenever they change or cross a reminder or end mark. `active` is false
 * for a phone with an account, which never shows the guest home. This hook owns the app's one reminder timer and its
 * `visibilitychange` re-check; each pass leaves, record and pack, the moment it ends, with or without a signal.
 */
export function useGuestPhone(active: boolean): { me: string | null; passes: HeldPass[]; over: string | null } {
  useSyncExternalStore(subscribe, roundNow, roundNow);
  const now = Date.now();
  const held = readStored();
  const passes = held?.passes.filter((pass) => pass.expiresAt > now) ?? [];
  const timeUp = timeUpWords(held, now);
  const ending = (held?.passes.length ?? 0) > passes.length;
  const next = nextReminderAt(passes, now);

  useEffect(() => {
    if (!active) return;
    // Read again at each mark and each time the app comes back to the screen; a pass that ended leaves then. With none
    // left the home says the 7 days are up. One of several that ends while the app is open says so, as a pass the band
    // ended does; one that ended while it was closed just leaves.
    const look = (open: boolean) => {
      const current = readStored();
      const at = Date.now();
      if (current?.passes.some((pass) => pass.expiresAt <= at)) {
        overWords = timeUpWords(current, at) ?? (open ? words(new ApiError("pass-ended", 410)) : overWords);
        dropPasses().catch(() => {});
      }
      changed();
    };
    if (ending) look(false);
    const stopTimer = atThreshold(next, () => look(true));
    const onVisible = () => document.visibilityState === "visible" && look(true);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopTimer();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, next, ending]);

  // `active` is false once an account is on the phone: a guest who made one keeps their live passes under it.
  useEffect(() => {
    if (!active && (held?.passes.length ?? 0) > 0) keepGuestPasses().catch(() => {});
  }, [active, held?.passes.length]);
  if (!active) return { me: null, passes: [], over: null };
  const over = overWords ?? timeUp;
  return { me: passes.length > 0 || over ? (held?.guestId ?? null) : null, passes, over };
}
