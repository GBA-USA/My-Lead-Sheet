import { useEffect, useId, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { plural } from "./band-library";
import { bandSong } from "./band-setlist-view";
import { BandStatusDoor } from "./band-status";
import { playersFrom } from "./band-status-model";
import type { BandView } from "./bands-model";
import { feedOf, opensTonight, staleNote, TonightsPlayers, useRosterCopy, withCheckIn } from "./gig-check-in";
import { atPassEnd, passGone } from "./gig-pack";
import { gigLine, type GigView as GigPlanView } from "./gig-plan-model";
import { fetchPack, letIn, useSignInAsk, type GigViewProps, type LineupAsk } from "./gig-view";
import { words, type GuestOpens } from "./guest-pass";
import { dropPass, isGuestId, passOver } from "./guest-phone";
import { GuestRooms } from "./guest-rooms";
import { useGigRefresh } from "./hooks";
import { displayKeyLabel } from "./music";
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
/** How often a phone that asked to join looks for the answer. */
const ASKED_EVERY_MS = 3_000;
const GETTING_READY = "Getting this gig ready";
// A guest's way in is the pass, not the band, so a guest whose pass is over is told so and offered no way to the band.
const PASS_OVER = new Set([MESSAGES["pass-revoked"], MESSAGES["pass-ended"], MESSAGES.guest]);
// Non-members have no band page to go back to either: show the denial only.
const NO_BAND_LINK = new Set([...PASS_OVER, MESSAGES["not-a-member"], MESSAGES["no-band"]]);

const unreachable = (error: unknown) => error instanceof ApiError && (error.reason === "offline" || error.status >= 500);
const message = (error: unknown) => (error instanceof ApiError && MESSAGES[error.reason]) || "Something went wrong. Try again.";

const ASK_TO_JOIN = "Ask to join tonight's lineup";
const ASKED_TO_JOIN = "Asked. You're in as soon as the leader or an admin lets you in.";
const NOT_PLAYING = "The gig is live and you're not on tonight's lineup.";
const NOT_LET_IN = "That didn't go through. Try again.";

type Opened = GigPlanView & { guest?: GuestOpens; asks?: LineupAsk[] };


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

/** A member who joined the band after a live gig's lineup was set asks to be let in, and is told the ask is waiting. */
export function LateAsk({ asked, off, onAsk }: { asked: boolean; off: boolean; onAsk: () => void }) {
  return (
    <section className="gig-late">
      <p>{asked ? ASKED_TO_JOIN : NOT_PLAYING}</p>
      {asked ? null : (
        <button type="button" className="account-primary" disabled={off} onClick={onAsk}>
          {ASK_TO_JOIN}
        </button>
      )}
    </section>
  );
}

type AsksProps = { bandId: string; gigId: string; onAnswered?: () => void; style?: CSSProperties; button?: CSSProperties };

/**
 * One line per member asking to join tonight's lineup, with the one tap that lets that member in. Not now hides the line
 * on this phone. The server's list alone says who still waits: a line's own state goes when its ask leaves that list, so
 * the same member asking again gets a new line.
 */
export function LineupAsks({ asks, ...props }: AsksProps & { asks: readonly LineupAsk[] }) {
  return asks.map((ask) => <LineupAskLine key={ask.userId} ask={ask} {...props} />);
}

function LineupAskLine({ ask, bandId, gigId, onAnswered, style, button }: AsksProps & { ask: LineupAsk }) {
  const [line, setLine] = useState<"open" | "busy" | "failed" | "hidden">("open");
  if (line === "hidden") return null;
  const admit = () => {
    setLine("busy");
    api("/api/bands/gig/admit", { bandId, gigId, userId: ask.userId })
      .then(
        // The answered ask leaves the server's list, and this line with it. A Not now tapped meanwhile stays hidden.
        () => setLine((now) => (now === "busy" ? "open" : now)),
        () => setLine("failed"),
      )
      .finally(onAnswered);
  };
  return (
    <div className="lineup-ask" role="group" aria-label={`${ask.name} asks to join tonight's lineup`} data-ask={ask.userId} style={style}>
      <span>{ask.name} asks to join tonight's lineup</span>
      <button type="button" className={button ? undefined : "account-primary"} style={button} disabled={line === "busy"} onClick={admit}>
        Let in
      </button>
      <button type="button" className={button ? undefined : "account-secondary"} style={button} onClick={() => setLine("hidden")}>
        Not now
      </button>
      {line === "failed" ? <span role="alert">{NOT_LET_IN}</span> : null}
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
export function GigView({ me, bandId, gigId, pack, position, onSignIn, onSignedOut }: GigViewProps) {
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
      void getReady().then(letIn);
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
      await api<GigPlanView>("/api/bands/gig/end", { bandId, gigId });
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
  const isLate = !!me && !guest && status === "live" && !!opened && !opened.guest && !!band && band.role !== "admin" && !opened.gig.lineup.includes(me);
  const waitingAsks = !isLate && !roster ? (opened?.asks ?? []).filter((ask) => ask.userId !== me) : [];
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
      {isLate ? (
        <LateAsk asked={asked} off={busy || !online} onAsk={() => run(async () => take(await api<Opened>("/api/bands/gig/ask", { bandId, gigId })))} />
      ) : null}
      {/* Once this phone is in the gig its strip shows the asks, on every screen. */}
      {waitingAsks.length ? <LineupAsks bandId={bandId} gigId={gigId} asks={waitingAsks} onAnswered={askAgain} /> : null}
      {pack === null && checked && !isLate ? (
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
      {pack && !position.canMove && !isLate ? <p className="account-note">{status === "live" ? FOLLOWING_LIVE : FOLLOWING}</p> : null}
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
