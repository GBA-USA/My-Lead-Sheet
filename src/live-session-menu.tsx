import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useOnline } from "./account";
import { CHECK_IN_WORDS, NOT_SYNCED_WHY } from "./band-status-model";
import { message, unreachable } from "./bands-sheet";
import { MetronomeButton } from "./controls";
import { staleNote, useRosterCopy } from "./gig-check-in";
import { checkInOf } from "./gig-check-in-model";
import { useStageLive, type StageLive } from "./gig-live";
import type { OpBody } from "./gig-live-model";
import { latest, type GigState, type SongKey, type UserId } from "./gig-state";
import { LineupAsks } from "./gig-view-screen";
import { isGuestId } from "./guest-phone";
import { trapTab, useEscape } from "./hooks";
import type { Exit } from "./live-exit";
import { GuestsRow } from "./live-guests";
import { StageMetronome, useSharedMetronome } from "./metronome-view";
import { bandHref, gigHref } from "./route";
import { ApiError } from "./sign-in-methods";
import { chevron, type Hold, type Panel, type StageMenu } from "./stage-bar";
import type { Song } from "./types";
import { read } from "./within";
import "./version-exit.css";

const WORDS = {
  who: "Who's here",
  reading: "Checking who's here…",
  noSignal: "No signal. Letting a player in needs one.",
  ending: "Ending…",
  again: "Try again",
  close: "Close",
  notEnded: "Ending needs a signal, so the gig is still on.",
  noAnswer: "No answer yet. Check your signal and try again.",
  notLeading: "You're not leading now, so the gig goes on.",
};
const ASK_BUTTON = { minHeight: 44, padding: "0 14px", borderRadius: 999, border: "var(--control-border)", background: "var(--surface-2)", color: "var(--text)", font: "inherit", fontWeight: 700 };

const endProblem = (caught: unknown) => {
  const reason = caught instanceof ApiError ? caught.reason : "";
  // The end may have landed with only the reply lost, so a timeout does not say that the gig is still on.
  return reason === "timed-out" ? WORDS.noAnswer : unreachable(caught) ? WORDS.notEnded : reason === "not-allowed" ? WORDS.notLeading : message(caught);
};

type Props = {
  live: StageLive;
  state: GigState;
  roles: StageMenu;
  panel: Panel;
  show: (panel: Panel) => void;
  hold: Hold;
  /** Sends one change to the gig. False when the gig refused it, and the stage's note says why. */
  send: (body: OpBody) => boolean;
  /** `send` for a change that moves the band, with Undo until it lands. */
  act: (body: OpBody) => boolean;
  say: (words: string) => void;
  close: () => void;
  /** The set's songs by name, and the one playing, for the Order list. */
  titles?: Record<SongKey, string>;
  playing?: SongKey;
};

/**
 * The ••• of a live gig: who is connected and synced, the players waiting to be let in, and what this player may do. The
 * leader hands off here. Leave and End are on the top bar (live-exit.tsx). The Room sends a guest no roster and no asks,
 * so a guest has no •••. The leader's drawer opens the Order list here too.
 */
export function SessionMenu({ live, state, roles, panel, show, hold, send, act, say, close, titles, playing }: Props) {
  const nameOf = (id: UserId) => live.names[id] ?? "A bandmate";
  const others = state.lineup.filter((id) => id !== state.leader);
  const closeButton = (
    <button type="button" className="stage-btn" data-stage="cancel" onClick={close}>
      Close
    </button>
  );
  if (panel === "hand-off") {
    return (
      <div className="stage-panel" data-stage-panel="hand-off">
        <p className="stage-panel-title">Hold a name to hand them the lead</p>
        {others.map((id) => (
          <button key={id} {...hold(`to-${id}`, () => send({ kind: "handOff", to: id }) && (say(`Asked ${nameOf(id)} to lead`), close()), { "data-stage-to": id })}>
            {nameOf(id)}
          </button>
        ))}
        {closeButton}
      </div>
    );
  }
  if (panel === "order") return <OrderList order={latest(state.order)} act={act} close={close} titles={titles} playing={playing} />;
  if (panel === "backup") {
    return (
      <div className="stage-panel" data-stage-panel="backup">
        <p className="stage-panel-title">Backup leader tonight</p>
        {[...others, null].map((id) => (
          <button key={id ?? "none"} type="button" className="stage-btn" data-stage-backup={id ?? ""} aria-pressed={state.backup === id} onClick={() => (state.backup === id || send({ kind: "setBackup", userId: id })) && close()}>
            {id ? nameOf(id) : "No backup"}
          </button>
        ))}
        {closeButton}
      </div>
    );
  }
  return (
    <div className="stage-panel" data-stage-menu="">
      <Asks live={live} leads={roles.handOff} />
      {state.lineup.includes(live.me) ? <Roster live={live} leader={state.leader} nameOf={nameOf} /> : null}
      <GuestsRow live={live} sure={roles.changeBackup} close={close} />
      {roles.handOff ? (
        <button type="button" className="stage-btn" data-stage="hand-off" onClick={() => show("hand-off")}>
          Hand off
        </button>
      ) : null}
      {roles.changeBackup ? (
        <button type="button" className="stage-btn" data-stage="change-backup" onClick={() => show("backup")}>
          Change backup{state.backup ? ` · ${nameOf(state.backup)}` : ""}
        </button>
      ) : null}
      {roles.takeLead ? <button {...hold("take-lead", () => send({ kind: "takeOver" }) && close(), { "data-stage": "take-lead" })}>Hold to take the lead</button> : null}
      {closeButton}
    </div>
  );
}

/** Tonight's order as a draft: ▲ ▼ move a song in it, Done sends it, and a refused one stays open as it was. */
function OrderList({ order, act, close, titles, playing }: { order: SongKey[] } & Pick<Props, "act" | "close" | "titles" | "playing">) {
  const [draft, setDraft] = useState(order);
  return (
    <div className="stage-panel" data-stage-order="">
      <div className="stage-panel-head">
        <p className="stage-panel-title">Tonight's order</p>
        <button type="button" className="stage-btn" data-stage="cancel" onClick={close}>
          Close
        </button>
        <button type="button" className="stage-btn is-primary" data-stage="done" onClick={() => (draft.join() === order.join() || act({ kind: "reorder", order: draft })) && close()}>
          Done
        </button>
      </div>
      <ol className="stage-order">
        {draft.map((key, i) => {
          const title = titles?.[key] ?? "Song";
          const move = (to: number) => setDraft((rows) => rows.map((each, j) => (j === i ? rows[to] : j === to ? key : each)));
          return (
            <li key={key} data-song={key}>
              <span className="stage-order-title">{title}</span>
              {key === playing ? <span className="stage-order-now">Now</span> : null}
              <button type="button" className="stage-btn drawer-icon" data-stage-move="up" aria-label={`Move ${title} up`} disabled={i === 0} onClick={() => move(i - 1)}>
                {chevron("up")}
              </button>
              <button type="button" className="stage-btn drawer-icon" data-stage-move="down" aria-label={`Move ${title} down`} disabled={i === draft.length - 1} onClick={() => move(i + 1)}>
                {chevron("down")}
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The players waiting to be let in, for the phones the Room names them to, and a word when there is no signal to do it on. */
function Asks({ live, leads }: { live: StageLive; leads: boolean }) {
  const online = useOnline();
  return (
    <>
      <LineupAsks bandId={live.gig.bandId} gigId={live.gig.gigId} asks={live.asks} button={ASK_BUTTON} />
      {!online && (leads || live.asks.length > 0) ? (
        <p className="stage-panel-title" role="status" data-session-offline="">
          {WORDS.noSignal}
        </p>
      ) : null}
    </>
  );
}

/** One row per lineup player from the Room's roster. With the room line down the last rows stay, marked old. */
function Roster({ live, leader, nameOf }: { live: StageLive; leader: UserId; nameOf: (id: UserId) => string }) {
  const copy = useRosterCopy(live.me, live.gig.gigId);
  if (!copy) return <p className="stage-panel-title">{WORDS.reading}</p>;
  const old = staleNote(copy);
  return (
    <div className="session-roster">
      <ul aria-label={WORDS.who} data-old={old ? "" : undefined}>
        {copy.rows.map((row) => {
          const checkIn = checkInOf(row, copy.packRev);
          return (
            <li key={row.userId} data-player={row.userId} data-check-in={checkIn.kind}>
              <span className="session-name">{nameOf(row.userId)}</span>
              {row.userId === leader ? <span className="session-tag">Leader</span> : null}
              {row.userId === live.me ? <span className="session-tag">You</span> : null}
              <span className="session-word">{CHECK_IN_WORDS[checkIn.kind]}</span>
              {checkIn.kind === "not-synced" ? <span className="session-why">{NOT_SYNCED_WHY[checkIn.why]}</span> : null}
            </li>
          );
        })}
      </ul>
      {old ? <p className="stage-panel-title">{old}</p> : null}
    </div>
  );
}

/**
 * The song's metronome icon on a live gig's top bar. On the phone that leads it is the band's click: it reads on while the
 * click runs, and a tap counts the band in or stops it for everyone. On any other phone a tap turns the band's click on or
 * off there and sends nothing (metronome-view.tsx), so with the click stopped the icon waits, on and silent, for the count-in.
 */
export function GigMetronome({ song }: { song: Song }) {
  const shared = useSharedMetronome();
  const session = useStageLive()?.session;
  const view = session?.view();
  const state = view?.state;
  if (!shared || !session || !view || !state) return null;
  const { metronome } = shared;
  const grid = latest(state.click);
  const leads = view.leading && state.status === "live";
  const bpm = grid?.bpm ?? metronome.bpm;
  const lead = {
    mode: grid ? (metronome.mode === "off" ? "dot" : metronome.mode) : "off",
    toggle() {
      const now = session.view().state;
      if (now && latest(now.click)) return void session.tap({ kind: "stop" });
      if (bpm === null || !session.tap({ kind: "countIn", bpm, beatsPerBar: parseInt(song.timeSignature ?? "", 10) || 4, bars: 1, version: null, rate: 1 }).ok) return;
      if (metronome.mode === "off") metronome.toggleBand();
    },
  } as const;
  // A song with no tempo asks the leader for one first. Nobody else needs one to turn the band's click off.
  const shown = { ...metronome, playing: grid !== null, ...(leads ? { bpm, ...lead } : { bpm: bpm ?? 0, toggle: metronome.toggleBand }) };
  return (
    <StageMetronome value={{ ...shared, metronome: shown }}>
      <MetronomeButton />
    </StageMetronome>
  );
}

/** The words of the question each exit asks. */
export const exitQuestion = (exit: Exit) =>
  exit === "End"
    ? { ask: "End Live for everyone?", yes: "End for everyone", no: "Keep playing" }
    : { ask: "Leave the live session? The band keeps playing.", yes: "Leave", no: "Stay" };

/** Off the stage is the band page. A guest has none, so a guest goes to the gig's own page. */
const offStage = ({ gig, me }: StageLive) => (isGuestId(me) ? gigHref(gig.bandId, gig.gigId) : bandHref(gig.bandId));

type AnswerProps = { live: StageLive | null; exit: Exit | null; asked: Exit | null; ask: (exit: Exit | null) => void; ended: boolean; lose: (epoch: number) => void };

/** What stands behind the exit (live-exit.tsx): its open question, and the way off the stage when the gig ends under this phone. */
export function ExitAnswer({ live, exit, asked, ask, ended, lose }: AnswerProps) {
  const home = useRef("");
  if (live) home.current = offStage(live);
  useEffect(() => {
    if (ended && home.current) window.location.replace(home.current);
  }, [ended]);
  // The question goes with the gig. So does Leave's once this phone is handed the lead, or the band would be left with no leader.
  const gone = !exit || (asked === "Leave" && exit === "End");
  useEffect(() => {
    if (gone) ask(null);
  }, [gone]);
  const close = useCallback(() => {
    ask(null);
    document.querySelector<HTMLElement>(".live-exit")?.focus({ preventScroll: true });
  }, []);
  return live && asked && !gone ? <ExitQuestion live={live} exit={asked} home={home.current} onLost={() => lose(live.session.view().state?.epoch ?? -1)} onClose={close} /> : null;
}

/**
 * The one question the exit on the top bar asks (live-exit.tsx): Leave for this phone alone, or End for everyone. Leave
 * needs no signal. End waits on the server for `READ_TIMEOUT_MS` at most, and a try that failed says why and offers
 * another: ending again changes nothing there, so a retry after a lost reply is safe.
 */
function ExitQuestion({ live, exit, home, onLost, onClose }: { live: StageLive; exit: Exit; home: string; onLost: () => void; onClose: () => void }) {
  const titleId = useId();
  const { ask, yes, no } = exitQuestion(exit);
  const sheet = useRef<HTMLDivElement>(null);
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState("");
  const lost = problem === WORDS.notLeading;
  const stay = useCallback(() => {
    if (!ending) onClose();
  }, [ending, onClose]);
  useEscape(stay);
  useEffect(() => sheet.current?.focus(), []);
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  const go = () => {
    if (exit === "Leave") {
      live.leave();
      return window.location.replace(home);
    }
    setEnding(true);
    setProblem("");
    read("/api/bands/gig/end", { bandId: live.gig.bandId, gigId: live.gig.gigId })
      .then(
        () => open.current && window.location.replace(home),
        (caught) => {
          const words = endProblem(caught);
          setProblem(words);
          if (words === WORDS.notLeading) onLost();
        },
      )
      .finally(() => setEnding(false));
  };
  // Outside the top bar, which opens on a tap that reaches it.
  return createPortal(
    <div
      className="version-exit-backdrop"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) stay();
      }}
    >
      <div ref={sheet} className="version-exit" role="alertdialog" aria-modal="true" aria-labelledby={titleId} data-live-exit="" tabIndex={-1} onKeyDown={trapTab}>
        <h2 id={titleId}>{ask}</h2>
        {problem ? (
          <p className="version-exit-error" role="alert">
            {problem}
          </p>
        ) : null}
        <div className="version-exit-actions">
          <button type="button" data-exit="stay" disabled={ending} onClick={stay}>
            {lost ? WORDS.close : no}
          </button>
          {lost ? null : (
            <button type="button" className="is-primary" data-exit="go" disabled={ending} onClick={go}>
              {ending ? WORDS.ending : problem ? WORDS.again : yes}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
