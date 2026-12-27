import { useEffect, useId, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { plural } from "./band-library";
import { bandSong } from "./band-setlist-view";
import { BandStatusDoor } from "./band-status";
import { playersFrom } from "./band-status-model";
import type { BandView } from "./bands-model";
import { feedOf, opensTonight, staleNote, TonightsPlayers, useRosterCopy, withCheckIn } from "./gig-check-in";
import { atPassEnd, downloadPack, packToShow, passGone, type GigPack } from "./gig-pack";
import { gigLine, type GigView } from "./gig-plan-model";
import { words, type GuestOpens } from "./guest-pass";
import { dismissReminder, dropPass, isGuestId, passOver, REMINDER_MESSAGES, usePassReminder, type ReminderStage } from "./guest-phone";
import { GuestRooms } from "./guest-rooms";
import type { GigPosition } from "./gig-position";
import { useGigRefresh } from "./hooks";
import { displayKeyLabel } from "./music";
import { heldFor, onPhoneChange, phoneGeneration } from "./phone-db";
import { bandHref, gigHref } from "./route";
import { ApiError, api } from "./sign-in-methods";
import { tempoText } from "./storage";

const MESSAGES: Record<string, string> = {
  "gig-ended": "That gig is over.",
  "not-found": "This gig isn't there any more.",
  // A gig id that is no gig id at all, from a link cut short or made up, is a gig that isn't there.
  "bad-request": "This gig isn't there any more.",
  "not-a-member": "You're not in this band any more.",
  "no-band": "This band isn't there any more.",
  "not-on-lineup": "This gig is for tonight's lineup.",
  // Only End meets this refusal on the gig view.
  "not-allowed": "Until the gig starts, only an admin can end it.",
  "pass-revoked": "This pass was ended by the band.",
  "pass-ended": "This pass has ended.",
  guest: "A guest pass doesn't open that.",
};
const NEEDS_CONNECTION = "Needs a connection";
const PACK_OFFLINE = "Can't download now · try on Wi-Fi";
const FOLLOWING = "Following the leader starts when the gig goes live.";
const FOLLOWING_LIVE = "The gig is live. The leader moves the songs.";
const ASK_TO_JOIN = "Ask to join tonight's lineup";
const ASKED_TO_JOIN = "Asked. You're in as soon as the leader or an admin lets you in.";
const NOT_PLAYING = "The gig is live and you're not on tonight's lineup.";
const NOT_LET_IN = "That didn't go through. Try again.";
/** How often a phone that asked to join looks for the answer. */
const ASKED_EVERY_MS = 3_000;
const NOT_ON_PHONE = "This song isn't on this phone.";
const GETTING_READY = "Getting this gig ready";
// A guest's way in is the pass, not the band, so a guest whose pass is over is told so and offered no way to the band.
const PASS_OVER = new Set([MESSAGES["pass-revoked"], MESSAGES["pass-ended"], MESSAGES.guest]);
// Non-members have no band page to go back to either: show the denial only.
const NO_BAND_LINK = new Set([...PASS_OVER, MESSAGES["not-a-member"], MESSAGES["no-band"]]);

const unreachable = (error: unknown) => error instanceof ApiError && (error.reason === "offline" || error.status >= 500);
const message = (error: unknown) => (error instanceof ApiError && MESSAGES[error.reason]) || "Something went wrong. Try again.";

let packRound = 0;
const packListeners = new Set<() => void>();
const packRoundNow = () => packRound;
const onPackRound = (listener: () => void) => {
  packListeners.add(listener);
  return () => void packListeners.delete(listener);
};

/** Downloads the pack and tells every screen holding one to read it again, since a plain put on the phone says nothing. */
async function fetchPack(me: string, bandId: string, gigId: string) {
  await downloadPack(me, bandId, gigId);
  packRound += 1;
  for (const listener of packListeners) listener();
}

/** A member asking to join tonight's lineup, as the Room names them to whoever may let them in, and to themselves. */
export type LineupAsk = { userId: string; name: string };
type Opened = GigView & { guest?: GuestOpens; asks?: LineupAsk[] };

export const asLineupAsks = (value: unknown): LineupAsk[] =>
  Array.isArray(value) ? value.filter((ask): ask is LineupAsk => typeof ask?.userId === "string" && typeof ask?.name === "string") : [];

let admittedCount = 0;
const admittedListeners = new Set<() => void>();
const admittedNow = () => admittedCount;
const onAdmitted = (listener: () => void) => {
  admittedListeners.add(listener);
  return () => void admittedListeners.delete(listener);
};
/** Goes up each time this phone's player is let into a live gig, so the live gig looks for it now and not at its next poll. */
export const useAdmitted = () => useSyncExternalStore(onAdmitted, admittedNow, admittedNow);

/** One line per member asking to join tonight's lineup, with the one tap that lets that member in. Not now hides the line on this phone. */
export function LineupAsks({ bandId, gigId, asks, onAdmitted, style, button }: { bandId: string; gigId: string; asks: readonly LineupAsk[]; onAdmitted?: () => void; style?: CSSProperties; button?: CSSProperties }) {
  const [done, setDone] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [failed, setFailed] = useState("");
  const admit = (userId: string) => {
    setBusy(userId);
    setFailed("");
    api("/api/bands/gig/admit", { bandId, gigId, userId })
      .then(
        () => {
          setDone((list) => [...list, userId]);
          onAdmitted?.();
        },
        () => setFailed(userId),
      )
      .finally(() => setBusy(""));
  };
  return asks
    .filter((ask) => !done.includes(ask.userId))
    .map((ask) => (
      <div key={ask.userId} className="lineup-ask" role="group" aria-label={`${ask.name} asks to join tonight's lineup`} data-ask={ask.userId} style={style}>
        <span>{ask.name} asks to join tonight's lineup</span>
        <button type="button" className={button ? undefined : "account-primary"} style={button} disabled={busy !== ""} onClick={() => admit(ask.userId)}>
          Let in
        </button>
        <button type="button" className={button ? undefined : "account-secondary"} style={button} onClick={() => setDone((list) => [...list, ask.userId])}>
          Not now
        </button>
        {failed === ask.userId ? <span role="alert">{NOT_LET_IN}</span> : null}
      </div>
    ));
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
function useSignInAsk(bandId: string, gigId: string, onSignIn: () => void) {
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

const onlineNow = () => navigator.onLine;
const watchOnline = (listener: () => void) => {
  addEventListener("online", listener);
  addEventListener("offline", listener);
  return () => {
    removeEventListener("online", listener);
    removeEventListener("offline", listener);
  };
};
const useOnline = () => useSyncExternalStore(watchOnline, onlineNow, () => true);

type Props = {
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

/**
 * The gig view at `#/gig/:bandId/:gigId`: the set runner. It renders from the pack on this phone with no server call,
 * so it opens with no signal. The band's view is read for who is admin, again when the signal returns. `gig/open` is read through `useGigRefresh`,
 * so a gig going live shuts Band status for a member, and a gig ending says so, without a reload.
 * Whoever may move the set gets the set rows as buttons and the bottom Prev and Next; a member reads the following
 * line. End is for an admin, and for the leader or the backup once the gig is live; it asks once and needs a connection.
 */
export function GigViewScreen({ me, bandId, gigId, pack, position, onSignIn, onSignedOut }: Props) {
  const titleId = useId();
  const online = useOnline();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [checked, setChecked] = useState(false);
  const [band, setBand] = useState<BandView | null>(null);
  const [problem, setProblem] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The Room's roster for this gig, once this phone has joined it as its leader or an admin.
  const roster = useRosterCopy(me, gigId);

  // A phone with no account is a guest: a 401 is its pass cookie ending with the pass, and a pass that is over leaves the phone, record and pack.
  const guest = isGuestId(me);
  const refused = (caught: unknown) => {
    const ended = guest && caught instanceof ApiError && caught.status === 401 ? new ApiError("pass-ended", 410) : caught;
    if (ended instanceof ApiError && ended.status === 401) return onSignedOut();
    passGone(gigId, ended)
      .then((gone) => {
        if (!gone || !guest) return;
        passOver(words(ended));
        return dropPass(bandId, gigId);
      })
      .catch(() => {});
    if (!unreachable(ended) && ended instanceof ApiError) setProblem(message(ended));
  };

  // Asked again when the pack changes or the room shuts a guest's Band chat, so a guest whose pass just ended hears why, and a
  // phone that starts following the gig as it goes live, which hands this screen the session's pack, reads that it is live.
  const [shut, askAgain] = useReducer((n: number) => n + 1, 0);
  // Every read of the gig lands here, the refresh and Tonight's players alike, so an ended gig says so whichever saw it.
  // A player who asked to join and is on the lineup now gets the set, and the live gig is told to look for them.
  const waiting = useRef(false);
  const take = (view: Opened) => {
    setOpened(view);
    const playing = me !== null && view.gig.lineup.includes(me);
    if (playing && waiting.current) {
      void getReady().then(() => {
        admittedCount += 1;
        for (const listener of admittedListeners) listener();
      });
    }
    waiting.current = !playing && !!view.asks?.some((ask) => ask.userId === me);
    if (view.gig.status === "ended") setProblem(MESSAGES["gig-ended"]);
  };
  useGigRefresh(
    me
      ? (alive) =>
          api<Opened>("/api/bands/gig/open", { bandId, gigId }).then(
            (view) => {
              if (!alive()) return;
              setChecked(true);
              take(view);
            },
            (caught) => {
              if (!alive()) return;
              setChecked(true);
              refused(caught);
            },
          )
      : null,
    [me, bandId, gigId, pack, shut, online],
  );
  const asked = !!opened?.asks?.some((ask) => ask.userId === me);
  useEffect(() => {
    if (!asked) return;
    const timer = setInterval(() => document.visibilityState === "visible" && askAgain(), ASKED_EVERY_MS);
    return () => clearInterval(timer);
  }, [asked]);
  const askToJoin = () => run(async () => take(await api<Opened>("/api/bands/gig/ask", { bandId, gigId })));
  // The reminder bar's Create account opens the sign-in screen through this, on stage too.
  useSignInAsk(bandId, gigId, onSignIn);
  // A guest's view, and the Band chat on it, closes the moment the pass ends. The end came with `gig/open`, so this needs no pack and no signal.
  useEffect(() => atPassEnd(opened?.guest, () => setProblem(MESSAGES["pass-ended"])), [opened]);
  // Read again each time the signal returns, so a view opened with none learns who is admin, and one who is no longer loses End.
  useEffect(() => {
    if (me && online) api<BandView>("/api/bands/open", { bandId }).then(setBand, () => {});
  }, [me, bandId, online]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) return onSignedOut();
      setError(unreachable(caught) ? NEEDS_CONNECTION : message(caught));
    } finally {
      setBusy(false);
    }
  };

  const getReady = () =>
    run(async () => {
      if (!me) return;
      try {
        await fetchPack(me, bandId, gigId);
      } catch (caught) {
        if (!unreachable(caught)) throw caught;
        setError(PACK_OFFLINE);
      }
    });

  const endGig = () =>
    run(async () => {
      await api<GigView>("/api/bands/gig/end", { bandId, gigId });
      window.location.replace(bandHref(bandId));
    });

  if (!me) {
    return (
      <section className="gig-view" data-gig={gigId}>
        <p className="account-note">Sign in to see this gig.</p>
        <button type="button" className="live-launch bands-tab-button" onClick={onSignIn}>
          Sign in
        </button>
      </section>
    );
  }
  if (problem) {
    return (
      <section className="gig-view" data-gig={gigId}>
        <p className="account-note" role="alert">
          {problem}
        </p>
        {opened?.guest || NO_BAND_LINK.has(problem) ? null : (
          <a className="account-link" href={bandHref(bandId)}>
            Back to the band
          </a>
        )}
        {guest && PASS_OVER.has(problem) ? (
          <button type="button" className="account-secondary" onClick={onSignIn}>
            Create account
          </button>
        ) : null}
      </section>
    );
  }

  const gig = pack?.gig ?? opened?.gig;
  const songs = (pack?.songs ?? []).map((item) => bandSong(bandId, item.songId, item.song));
  const now = songs[position.index];
  const next = songs[position.index + 1];
  // Until this phone reads the gig, the pack says where the gig stood. A roster comes only for a live gig, so holding one
  // says the gig went live before either does.
  const known = opened?.gig.status ?? pack?.gig.status ?? "planned";
  const status = known === "planned" && (roster || pack?.gig.status === "live") ? "live" : known;
  // A member who joined the band after the lineup was set. An admin sets the lineup for themselves, and a guest's pass is their way in.
  const late = !!me && !guest && status === "live" && !!opened && !opened.guest && !!band && band.role !== "admin" && !opened.gig.lineup.includes(me);
  // A planned gig is the admin's to end; the leader and the backup may end it once it is live, as the Room decides.
  const mayEnd = gig !== undefined && (band?.role === "admin" || ((gig.leader === me || gig.backup === me) && status === "live"));
  // The ask goes with End, so a read that takes End away takes back an ask made before it.
  if (asking && !mayEnd) setAsking(false);
  const line = !online && !error ? NEEDS_CONNECTION : error;
  const meta = (song: (typeof songs)[number]) => `${displayKeyLabel(song, 0)} · ${tempoText(song.tempo)}`;

  return (
    <section className="gig-view" data-gig={gigId} aria-labelledby={titleId}>
      <header className="gig-top">
        <div className="gig-head">
          <h2 id={titleId}>{gig?.name ?? "Gig"}</h2>
          {gig ? <p className="gig-line">{gigLine(gig, new Date())}</p> : null}
        </div>
        {mayEnd && !asking ? (
          <button type="button" className="account-secondary" disabled={busy || !online} onClick={() => setAsking(true)}>
            End
          </button>
        ) : null}
      </header>
      {asking ? (
        <div className="gig-ask" role="alertdialog" aria-label="End the gig for everyone?">
          <p>End the gig for everyone?</p>
          <button type="button" className="account-primary" disabled={busy} onClick={endGig}>
            Yes, end
          </button>
          <button type="button" className="account-link" onClick={() => setAsking(false)}>
            Keep going
          </button>
        </div>
      ) : null}
      {line ? <p className="account-note gig-line">{line}</p> : null}
      {pack === undefined || (pack === null && !checked) ? <p className="account-note">Loading…</p> : null}
      {late ? (
        <section className="gig-late">
          <p>{asked ? ASKED_TO_JOIN : NOT_PLAYING}</p>
          {asked ? null : (
            <button type="button" className="account-primary" disabled={busy || !online} onClick={askToJoin}>
              {ASK_TO_JOIN}
            </button>
          )}
        </section>
      ) : null}
      {/* Once this phone is in the gig its strip shows the asks, on every screen. */}
      {opened?.asks && !late && !roster ? <LineupAsks bandId={bandId} gigId={gigId} asks={opened.asks.filter((ask) => ask.userId !== me)} onAdmitted={askAgain} /> : null}
      {pack === null && checked && !late ? (
        <>
          <p className="account-note">{GETTING_READY}</p>
          <button type="button" className="account-primary" disabled={busy} onClick={getReady}>
            Get ready
          </button>
        </>
      ) : null}
      {pack ? <p className="gig-count">{plural(songs.length, "song")} on this phone</p> : null}
      {songs.length > 0 ? (
        <div className="gig-progress" aria-label="Set progress">
          {songs.map((song, index) => (
            <span key={`${song.ref}-${index}`} aria-current={index === position.index ? "step" : undefined} />
          ))}
        </div>
      ) : null}
      {now ? (
        <section className="gig-now">
          <p className="gig-kicker">
            NOW · {position.index + 1} OF {songs.length}
          </p>
          <p className="gig-title">{now.title}</p>
          <p className="gig-meta">{meta(now)}</p>
          <div className="account-row">
            <button type="button" className="account-primary" onClick={() => (window.location.hash = gigHref(bandId, gigId, position.index))}>
              Open sheet
            </button>
            <button type="button" className="account-secondary" onClick={() => (window.location.hash = gigHref(bandId, gigId, position.index))}>
              Metronome
            </button>
          </div>
        </section>
      ) : null}
      {pack && !position.canMove && !late ? <p className="account-note">{status === "live" ? FOLLOWING_LIVE : FOLLOWING}</p> : null}
      {next ? (
        <section className="gig-next">
          <p className="gig-kicker">NEXT</p>
          <p className="gig-title">{next.title}</p>
          <p className="gig-meta">{meta(next)}</p>
        </section>
      ) : null}
      <div className="band-status-slot">
        {opened && band ? (
          <BandStatusDoor
            players={withCheckIn(playersFrom(opened, band, me), roster)}
            status={status}
            admin={band.role === "admin"}
            live={roster && status === "live" ? feedOf(roster, opened.gig.leader) : undefined}
            note={staleNote(roster)}
          />
        ) : null}
      </div>
      {opened && band && opensTonight(me, band, opened, status) ? <TonightsPlayers me={me} band={band} view={opened} status={status} onSaved={take} /> : null}
      {songs.length > 0 ? (
        <section className="gig-set">
          <h3>Set</h3>
          <ol>
            {songs.map((song, index) => (
              <li key={`${song.ref}-${index}`} aria-current={index === position.index ? "true" : undefined}>
                <span className="gig-set-number">{index + 1}</span>
                {position.canMove && index !== position.index ? (
                  <button type="button" onClick={() => position.goTo(index)}>
                    {song.title}
                  </button>
                ) : (
                  <span>{song.title}</span>
                )}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {opened?.guest ? <GuestRooms me={me} bandId={bandId} opens={opened.guest} onShut={askAgain} onSignedOut={onSignedOut} /> : null}
    </section>
  );
}
