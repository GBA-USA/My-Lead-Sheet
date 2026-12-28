import { useEffect, useId, useReducer, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { message, unreachable } from "./bands-sheet";
import type { BandView } from "./bands-model";
import { CloseMark } from "./close-mark";
import { requestLive } from "./gig-live";
import { newGigId } from "./gig-plan";
import { todayOf, type GigList, type GigPlan, type GigView } from "./gig-plan-model";
import { trapTab, useEscape } from "./hooks";
import { choiceReducer, runningOn, type Note } from "./live-choice-model";
import { ApiError } from "./sign-in-methods";
import { read } from "./within";
import "./live-choice.css";

const WORDS = {
  solo: "Play Solo",
  soloNote: "On this phone only. Works with no signal.",
  band: "Go Live with Band",
  bandNote: "You lead. The players you pick follow your songs.",
  who: "Who's playing tonight",
  you: "You lead, so you're always in.",
  start: "Go Live",
  tryAgain: "Try again",
  back: "Back",
  reading: "Checking who's in the band…",
  running: "This setlist is live",
  startedBy: (name: string) => `Started by ${name}.`,
  join: "Join Live",
  notPlaying: "You're not on tonight's lineup.",
  ask: "Ask to join",
  asked: "Asked. Once the leader or an admin lets you in, Join gig shows at the top of the screen.",
  startNew: "Start a new session",
  noSignal: "Go Live needs a signal. Try again, or go back to Play Solo.",
  signedOut: "You're signed out. Sign in and try again.",
};
const STILL_LIVE: Note = { running: "That session is still going, so a new one can't start." };
const BAND_CHANGED: Note = { picking: "Someone you picked isn't in the band any more. Pick again." };
const SESSION_OVER: Note = { picking: "That session is over. You can start a new one." };
const ASK_OVER: Note = { picking: "That session just ended. You can start a new one." };

const reasonOf = (caught: unknown) => (caught instanceof ApiError ? caught.reason : "");
const problemOf = (caught: unknown) =>
  unreachable(caught) ? WORDS.noSignal : caught instanceof ApiError && caught.status === 401 ? WORDS.signedOut : message(caught);

export type LiveChoiceProps = { me: string; bandId: string; setlistId: string; name: string; onSolo: () => void; onClose: () => void };

/**
 * What Live on a band setlist opens: Play Solo, which sends nothing, or Go Live with Band, which picks tonight's lineup
 * and starts one session with this player leading. Nothing is asked of the server until Go Live with Band is tapped, and
 * every request gives up at READ_TIMEOUT_MS, so Play Solo and Close always work.
 */
export function LiveChoice({ me, bandId, setlistId, name, onSolo, onClose }: LiveChoiceProps) {
  const id = useId();
  const sheet = useRef<HTMLElement>(null);
  const [state, dispatch] = useReducer(choiceReducer, { step: "choice" });
  /**
   * The request under way, one at a time, so a second tap before `busy` paints sends nothing. Back, Close and an account
   * switch let go of it: a reply after that changes nothing here and takes nobody into the session.
   */
  const turn = useRef<symbol | null>(null);

  useEscape(onClose);
  useEffect(
    () => () => {
      turn.current = null;
    },
    [],
  );
  // Each step swaps the buttons, so focus goes back to the sheet and Tab stays inside it.
  useEffect(() => sheet.current?.focus({ preventScroll: true }), [state.step]);

  /** `held` says whether `work` is still the request under way. */
  const run = async (work: (held: () => boolean) => Promise<void>) => {
    if (turn.current) return;
    const mine = Symbol();
    turn.current = mine;
    const held = () => turn.current === mine;
    try {
      await work(held);
    } catch (caught) {
      if (held()) dispatch({ type: "failed", problem: problemOf(caught) });
    } finally {
      if (held()) turn.current = null;
    }
  };

  const readBand = async (held: () => boolean, note: Note = {}) => {
    if (!held()) return;
    dispatch({ type: "read", note });
    const [{ members }, { gigs }] = await Promise.all([read<BandView>("/api/bands/open", { bandId }), read<GigList>("/api/bands/gig/list", { bandId })]);
    if (held()) dispatch({ type: "band", band: { members, running: runningOn(gigs, setlistId) }, me, gigId: newGigId() });
  };

  const enter = (gig: GigPlan) => {
    onClose();
    requestLive(gig);
  };

  /** The same lineup sent again carries the same `gigId`, so a start whose reply was lost answers with the session it made. */
  const start = (lineup: string[], gigId: string) =>
    run(async (held) => {
      dispatch({ type: "send" });
      try {
        const { gig } = await read<GigView>("/api/bands/gig/go-live", { bandId, gigId, setlistId, date: todayOf(new Date()), lineup });
        if (gig.status !== "live") return await readBand(held, SESSION_OVER);
        if (held()) enter(gig);
      } catch (caught) {
        const note = { "already-live": STILL_LIVE, "not-on-lineup": BAND_CHANGED }[reasonOf(caught)];
        if (!note) throw caught;
        await readBand(held, note);
      }
    });

  const ask = (gig: GigPlan) =>
    run(async (held) => {
      dispatch({ type: "send" });
      try {
        await read("/api/bands/gig/ask", { bandId, gigId: gig.gigId });
        if (held()) dispatch({ type: "asked" });
      } catch (caught) {
        if (reasonOf(caught) !== "gig-ended") throw caught;
        await readBand(held, ASK_OVER);
      }
    });

  const goLive = () => void run((held) => readBand(held));
  const goBack = () => {
    turn.current = null;
    dispatch({ type: "back" });
  };
  const back = (
    <button type="button" className="account-link" onClick={goBack}>
      {WORDS.back}
    </button>
  );
  const problem = "problem" in state && state.problem ? (
    <p className="account-error" role="alert">
      {state.problem}
    </p>
  ) : null;

  let title: string;
  let body: ReactNode;
  switch (state.step) {
    case "choice":
      title = name;
      body = (
        <div className="live-choice-ways">
          <button type="button" className="account-secondary" aria-describedby={`${id}-solo`} onClick={onSolo}>
            {WORDS.solo}
          </button>
          <p id={`${id}-solo`} className="account-note">
            {WORDS.soloNote}
          </p>
          <button type="button" className="account-primary" aria-describedby={`${id}-band`} onClick={goLive}>
            {WORDS.band}
          </button>
          <p id={`${id}-band`} className="account-note">
            {WORDS.bandNote}
          </p>
        </div>
      );
      break;
    case "reading":
      title = WORDS.band;
      body = (
        <>
          <p className="account-note" role="status">
            {WORDS.reading}
          </p>
          <div className="account-row">{back}</div>
        </>
      );
      break;
    case "unread":
      title = WORDS.band;
      body = (
        <>
          {problem}
          <div className="account-row">
            <button type="button" className="account-primary" onClick={goLive}>
              {WORDS.tryAgain}
            </button>
            {back}
          </div>
        </>
      );
      break;
    case "picking": {
      const { band, lineup, gigId, busy } = state;
      const starter = band.members.filter((member) => member.userId === me);
      const others = band.members.filter((member) => member.userId !== me);
      title = WORDS.who;
      body = (
        <>
          <ul className="live-choice-players">
            {[...starter, ...others].map(({ userId, name: player, handle }) => (
              <li key={userId}>
                <label>
                  <input type="checkbox" checked={lineup.includes(userId)} disabled={userId === me || busy} onChange={() => dispatch({ type: "toggle", userId, gigId: newGigId() })} />
                  <span>
                    {player}
                    {userId === me ? <small>{WORDS.you}</small> : handle ? <small>@{handle}</small> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {problem}
          <div className="account-row">
            <button type="button" className="account-primary" disabled={busy} onClick={() => void start(lineup, gigId)}>
              {state.problem ? WORDS.tryAgain : WORDS.start}
            </button>
            {back}
          </div>
        </>
      );
      break;
    }
    case "running": {
      const { band, gig, asked, busy } = state;
      const leader = band.members.find((member) => member.userId === gig.leader);
      const playing = gig.lineup.includes(me);
      title = WORDS.running;
      body = (
        <>
          {leader ? <p className="account-note">{WORDS.startedBy(leader.name)}</p> : null}
          {playing ? null : (
            <p className="account-note" role="status">
              {asked ? WORDS.asked : WORDS.notPlaying}
            </p>
          )}
          {problem}
          <div className="account-row">
            {playing ? (
              <button type="button" className="account-primary" onClick={() => enter(gig)}>
                {WORDS.join}
              </button>
            ) : asked ? null : (
              <button type="button" className="account-primary" disabled={busy} onClick={() => void ask(gig)}>
                {WORDS.ask}
              </button>
            )}
            {/* A session left running lists as live until a new start ends it, so the way to one stays open. The server refuses it while the session is really going. */}
            <button type="button" className="account-secondary" disabled={busy} onClick={() => dispatch({ type: "fresh", me, gigId: newGigId() })}>
              {WORDS.startNew}
            </button>
            {back}
          </div>
        </>
      );
      break;
    }
  }

  return createPortal(
    <div className="account-backdrop" onClick={onClose}>
      <section ref={sheet} tabIndex={-1} className="account-sheet live-choice-sheet" role="dialog" aria-modal="true" aria-labelledby={id} data-step={state.step} onClick={(event) => event.stopPropagation()} onKeyDown={trapTab}>
        <header className="account-top">
          <h2 id={id}>{title}</h2>
          <button type="button" className="account-close live-choice-close" aria-label="Close" onClick={onClose}>
            <CloseMark />
          </button>
        </header>
        {body}
      </section>
    </div>,
    document.body,
  );
}
