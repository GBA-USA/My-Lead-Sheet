import { useEffect, useReducer, useState, useSyncExternalStore } from "react";
import { reloadOntoPublished } from "./app-build";
import { atPassEnd, downloadPack, packToShow, type GigPack } from "./gig-pack";
import type { GigPosition } from "./gig-position";
import { dismissReminder, isGuestId, REMINDER_MESSAGES, usePassReminder, type ReminderStage } from "./guest-phone";
import { useChunkWait } from "./lazy-sheet";
import { heldFor, onPhoneChange, phoneGeneration } from "./phone-db";
import { gigHref } from "./route";

const NOT_ON_PHONE = "This song isn't on this phone.";
const LOADING = "Loading…";
const NOT_LOADED = "This page couldn't load. Check your connection. Trying again…";

let packRound = 0;
const packListeners = new Set<() => void>();
const packRoundNow = () => packRound;
const onPackRound = (listener: () => void) => {
  packListeners.add(listener);
  return () => void packListeners.delete(listener);
};

/** Downloads the pack and tells every screen holding one to read it again, since a plain put on the phone says nothing. */
export async function fetchPack(me: string, bandId: string, gigId: string) {
  await downloadPack(me, bandId, gigId);
  packRound += 1;
  for (const listener of packListeners) listener();
}

/** A member asking to join tonight's lineup, as the Room names them to whoever may let them in, and to themselves. */
export type LineupAsk = { userId: string; name: string };
export const asLineupAsks = (value: unknown): LineupAsk[] =>
  Array.isArray(value) ? value.filter((ask): ask is LineupAsk => typeof ask?.userId === "string" && typeof ask?.name === "string") : [];

let admittedCount = 0;
const admittedListeners = new Set<() => void>();
const admittedNow = () => admittedCount;
const onAdmitted = (listener: () => void) => {
  admittedListeners.add(listener);
  return () => void admittedListeners.delete(listener);
};
/** This phone's player was just let into a live gig. */
export function letIn() {
  admittedCount += 1;
  for (const listener of admittedListeners) listener();
}
/** Goes up each time this phone's player is let into a live gig, so the live gig looks for it now and not at its next poll. */
export const useAdmitted = () => useSyncExternalStore(onAdmitted, admittedNow, admittedNow);

type Screens = typeof import("./gig-view-screen");
let loaded: Screens | null = null;
const LOAD_AGAIN_MS = 5_000;
/**
 * The gig view and the late-join lines (gig-view-screen.tsx) load as their own script, so the main script keeps its size.
 * A gig on stage asks for it too, so the way back to the gig opens with no signal. A load that fails is tried again; only
 * the gig view, never a chart being played, reloads the page first when a deploy replaced this page's files.
 */
export function useGigScreens(wanted: boolean, mayReload = false): { screens: Screens | null; failed: boolean } {
  const [screens, setScreens] = useState(loaded);
  const [failed, setFailed] = useState(false);
  useChunkWait(wanted && !screens && !failed);
  useEffect(() => {
    if (!wanted || screens) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = new AbortController();
    const load = () =>
      void import("./gig-view-screen").then(
        (module) => {
          loaded = module;
          if (!stop.signal.aborted) setScreens(module);
        },
        async () => {
          if (mayReload && (await reloadOntoPublished(stop.signal)) === "reloading") return;
          if (stop.signal.aborted) return;
          setFailed(true);
          timer = setTimeout(load, LOAD_AGAIN_MS);
        },
      );
    load();
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [wanted, screens]);
  return { screens, failed };
}

/**
 * A Create account tap on the reminder bar, waiting for that gig's view to hand it to App's `onSignIn`. App gives the
 * stage no `onSignIn` (QUESTIONS.md, signin-guest-reminders), so a tap on stage shows the gig view for one render with
 * `location.replace`, which opens the sign-in screen and puts `back`, the stage, back with no history entry.
 */
let signInAsk: { gig: string; back: string } | null = null;
const signInTakers = new Set<() => void>();

function askSignIn(bandId: string, gigId: string) {
  signInAsk = { gig: `${bandId}/${gigId}`, back: window.location.hash };
  for (const take of signInTakers) take();
  if (signInAsk) window.location.replace(gigHref(bandId, gigId));
}

/** GigViewScreen's side of `askSignIn`: a tap for this gig, now or from the stage just before it mounted, opens sign-in. */
export function useSignInAsk(bandId: string, gigId: string, onSignIn: () => void) {
  useEffect(() => {
    const take = () => {
      if (signInAsk?.gig !== `${bandId}/${gigId}`) return;
      const { back } = signInAsk;
      signInAsk = null;
      onSignIn();
      if (window.location.hash !== back) window.location.replace(back);
    };
    take();
    signInTakers.add(take);
    return () => void signInTakers.delete(take);
  }, [bandId, gigId, onSignIn]);
}

/** The bar's words as pieces: only the gig name gives way on a narrow phone, so "ends in 1 hour." always shows. */
function reminderWords(gigName: string, stage: ReminderStage) {
  const piece = (className: string, words: string) => Object.assign(document.createElement("span"), { className, textContent: words });
  return [REMINDER_MESSAGES.lead, piece("guest-reminder-gig", gigName), " ", piece("guest-reminder-when", REMINDER_MESSAGES.ends[stage]), REMINDER_MESSAGES.rest];
}

/**
 * Mounts the one-strip guest reminder bar directly under the header, before any other strip and `#sheet-scroll`, on
 * both the gig view and stage when this phone is a guest inside the last 24 hours. Never a sheet and never over the
 * chart; absent for members and for passes with more than 24 hours left.
 */
function useGigReminderBar(me: string | null, bandId: string, gigId: string) {
  const guest = isGuestId(me);
  const reminder = usePassReminder(guest ? bandId : "", guest ? gigId : "");
  useEffect(() => {
    if (!reminder) return;
    const parent = document.getElementById("sheet-scroll")?.parentElement;
    const header = parent && [...parent.children].find((el) => el.matches(".shell-header") || el.querySelector(".shell-header"));
    if (!header) return;

    const bar = document.createElement("aside");
    bar.className = "guest-reminder guest-reminder-bar";
    bar.setAttribute("role", "status");
    bar.dataset.reminder = reminder.stage;
    bar.dataset.gig = reminder.gigId;

    const text = document.createElement("p");
    text.className = "guest-reminder-text";
    text.title = reminder.text;
    text.append(...reminderWords(reminder.gigName, reminder.stage));

    const create = document.createElement("button");
    create.type = "button";
    create.className = "guest-reminder-action";
    create.textContent = REMINDER_MESSAGES.create;
    create.addEventListener("click", () => askSignIn(reminder.bandId, reminder.gigId));

    const close = document.createElement("button");
    close.type = "button";
    close.className = "guest-reminder-close";
    close.setAttribute("aria-label", REMINDER_MESSAGES.dismissLabel);
    close.textContent = "✕";
    close.addEventListener("click", () => dismissReminder(reminder.bandId, reminder.gigId, reminder.stage));

    bar.append(text, create, close);
    header.after(bar);
    return () => bar.remove();
  }, [reminder?.bandId, reminder?.gigId, reminder?.stage, reminder?.text]);
}

/**
 * The pack this phone holds for the gig: `undefined` while it looks, `null` when there is none for this account. A
 * guest's pack is read again the moment its pass ends, so its charts leave the screen then, not on the next open.
 */
export function useGigPack(me: string | null, bandId: string, gigId: string): GigPack | null | undefined {
  useGigReminderBar(me, bandId, gigId);
  useGigScreens(gigId !== "");
  const generation = useSyncExternalStore(onPhoneChange, phoneGeneration, phoneGeneration);
  const round = useSyncExternalStore(onPackRound, packRoundNow, packRoundNow);
  const [ends, readAgain] = useReducer((n: number) => n + 1, 0);
  const key = `${me}/${bandId}/${gigId}`;
  const [found, setFound] = useState<{ key: string; pack: GigPack | null } | null>(null);

  useEffect(() => {
    if (!me || !gigId || !heldFor(me)) return setFound({ key, pack: null });
    let live = true;
    let cancel = () => {};
    const show = (pack: GigPack | null) => {
      if (!live) return;
      setFound({ key, pack });
      cancel = atPassEnd(pack, readAgain);
    };
    packToShow(bandId, gigId).then(show, () => show(null));
    return () => {
      live = false;
      cancel();
    };
  }, [key, generation, round, ends]);

  return found?.key === key ? found.pack : undefined;
}

export type GigViewProps = {
  me: string | null;
  bandId: string;
  gigId: string;
  pack: GigPack | null | undefined;
  position: GigPosition;
  onSignIn: () => void;
  onSignedOut: () => void;
};

/** What the gig-mode sheet shows in place of the sheet when this phone has no song for the route. */
export function GigSongMissing({ bandId, gigId, pack }: { bandId: string; gigId: string; pack: GigPack | null | undefined }) {
  if (pack === undefined) return null;
  return (
    <div className="missing">
      <p>{NOT_ON_PHONE}</p>
      <a href={gigHref(bandId, gigId)}>Back to the gig</a>
    </div>
  );
}

/** The gig view, once its script is on the phone. */
export function GigViewScreen(props: GigViewProps) {
  const { screens, failed } = useGigScreens(true, true);
  if (screens) return <screens.GigView {...props} />;
  return (
    <section className="gig-view" data-gig={props.gigId}>
      <p className="account-note" role={failed ? "alert" : undefined}>
        {failed ? NOT_LOADED : LOADING}
      </p>
    </section>
  );
}
