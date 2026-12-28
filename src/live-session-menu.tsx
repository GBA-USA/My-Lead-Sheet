import { useId, useState } from "react";
import { useOnline } from "./account";
import { CHECK_IN_WORDS, NOT_SYNCED_WHY } from "./band-status-model";
import { message, unreachable } from "./bands-sheet";
import { staleNote, useRosterCopy } from "./gig-check-in";
import { checkInOf } from "./gig-check-in-model";
import type { StageLive } from "./gig-live";
import type { OpBody } from "./gig-live-model";
import { latest, type GigState, type SongKey, type UserId } from "./gig-state";
import { LineupAsks } from "./gig-view-screen";
import { ApiError } from "./sign-in-methods";
import { chevron, type Hold, type Panel, type StageMenu } from "./stage-bar";
import { read } from "./within";

const WORDS = {
  who: "Who's here",
  reading: "Checking who's here…",
  end: "Hold to end for everyone",
  endAgain: "Hold to try again",
  endHint: "Hold to end the gig",
  ending: "Ending…",
  leaveFirst: "To leave, hand off or end the gig first.",
  noSignal: "No signal. Letting a player in and ending the gig both need one.",
  notEnded: "No signal, so the gig is still on.",
  notLeading: "You're not leading now",
};
const ASK_BUTTON = { minHeight: 44, padding: "0 14px", borderRadius: 999, border: "var(--control-border)", background: "var(--surface-2)", color: "var(--text)", font: "inherit", fontWeight: 700 };

const endProblem = (caught: unknown) =>
  unreachable(caught) ? WORDS.notEnded : caught instanceof ApiError && caught.reason === "not-allowed" ? WORDS.notLeading : message(caught);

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
 * leader hands off or ends, and may not leave until one of them is done, so the gig always has a leader. Anyone else
 * leaves with one tap. The Room sends a guest no roster and no asks, so a guest's menu has Leave only. The leader's
 * drawer opens the Order list here too.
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
      <LiveMenuExit live={live} leads={roles.handOff} hold={hold} />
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

/** The ways out: End for everyone, on a hold and only for whoever leads, and Leave for this phone alone. */
function LiveMenuExit({ live, leads, hold }: { live: StageLive; leads: boolean; hold: Hold }) {
  const why = useId();
  const [ending, setEnding] = useState(false);
  const [problem, setProblem] = useState("");
  // Ending again changes nothing on the server, so a retry after a lost reply is safe. The Room tells every phone, this one too.
  const end = () => {
    if (ending) return;
    setEnding(true);
    setProblem("");
    read("/api/bands/gig/end", { bandId: live.gig.bandId, gigId: live.gig.gigId })
      .catch((caught) => setProblem(endProblem(caught)))
      .finally(() => setEnding(false));
  };
  return (
    <>
      {leads ? (
        <button {...hold("end", end, { "data-stage": "end" }, { hint: WORDS.endHint })} disabled={ending}>
          {ending ? WORDS.ending : problem ? WORDS.endAgain : WORDS.end}
        </button>
      ) : null}
      <button type="button" className="stage-btn" data-stage="leave" disabled={leads} aria-describedby={leads ? why : undefined} onClick={live.leave}>
        Leave
      </button>
      {problem ? (
        <p className="session-problem" role="alert">
          {problem}
        </p>
      ) : null}
      {leads ? (
        <p className="stage-panel-title" id={why}>
          {WORDS.leaveFirst}
        </p>
      ) : null}
    </>
  );
}
