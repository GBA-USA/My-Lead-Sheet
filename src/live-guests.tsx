import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CHECK_IN_WORDS } from "./band-status-model";
import { message, unreachable } from "./bands-sheet";
import type { StageLive } from "./gig-live";
import { trapTab, useEscape } from "./hooks";
import { ResetCode } from "./setlist-code";
import { ApiError } from "./sign-in-methods";
import { read } from "./within";
import "./account.css";

/** One guest as the Room lists them: `worker/setlist-guest.ts` `WalkInView`. */
type Guest = { passId: string; name: string; joinedAt: number | null; here: boolean };
type Listed = { guests: Guest[] | null; problem: unknown };

const GUESTS_EVERY_MS = 10_000;
const WORDS = {
  title: "Guests",
  reading: "Checking who's here…",
  none: "No guests yet.",
  remove: "Remove",
  removed: "Removed. To keep them out, reset the code.",
  retry: "Retry",
  noList: "No signal. This list may be old.",
  noRemove: "No answer yet. Check your signal and tap Remove again.",
  refused: "Only the leader, the backup or a band admin can do that.",
};

const refused = (error: unknown) => error instanceof ApiError && error.reason === "not-allowed";
const words = (error: unknown, noAnswer: string) => (unreachable(error) ? noAnswer : refused(error) ? WORDS.refused : message(error));

/** The gig's guests, read once and then every `GUESTS_EVERY_MS` while `watching`. */
function useGuests({ bandId, gigId }: StageLive["gig"], watching: boolean) {
  const [listed, setListed] = useState<Listed>({ guests: null, problem: null });
  const [removing, setRemoving] = useState(false);
  /** Goes up when a Remove starts and when it lands, so a list asked for before either is dropped and can't bring the guest back. */
  const turn = useRef(0);
  const asking = useRef(false);

  const load = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    const mine = turn.current;
    try {
      const { guests } = await read<{ guests: Guest[] }>("/api/bands/gig/guests", { bandId, gigId });
      if (mine === turn.current) setListed({ guests, problem: null });
    } catch (problem) {
      // Refused, as a player who handed the lead on is: the names are not theirs to see any more.
      if (mine === turn.current) setListed((now) => ({ guests: refused(problem) ? null : now.guests, problem }));
    } finally {
      asking.current = false;
    }
  }, [bandId, gigId]);

  useEffect(() => {
    void load();
    if (!watching) return;
    const timer = setInterval(() => document.visibilityState === "visible" && void load(), GUESTS_EVERY_MS);
    return () => clearInterval(timer);
  }, [load, watching]);

  /** One at a time, so each answer is the whole list as it is after that Remove. */
  const remove = async (passId: string) => {
    turn.current += 1;
    setRemoving(true);
    try {
      const { guests } = await read<{ guests: Guest[] }>("/api/bands/gig/guests/remove", { bandId, gigId, passId });
      setListed({ guests, problem: null });
    } finally {
      turn.current += 1;
      setRemoving(false);
    }
  };

  return { ...listed, load, remove, removing };
}

/**
 * The ••• row with the count, and the sheet it opens. `sure` is a player this phone knows may end the set. Anyone else,
 * such as the backup or a second admin, gets the row once the server has answered them, and a plain follower never does.
 */
export function GuestsRow({ live, sure, close }: { live: StageLive; sure: boolean; close: () => void }) {
  const [open, setOpen] = useState(false);
  const list = useGuests(live.gig, open);
  const shown = open || list.guests !== null || (sure && !refused(list.problem));
  if (!shown) return null;
  return (
    <>
      <button type="button" className="stage-btn" data-stage="guests" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {WORDS.title}
        {list.guests ? ` · ${list.guests.length}` : ""}
      </button>
      {open ? <GuestsSheet live={live} list={list} onClose={close} /> : null}
    </>
  );
}

function GuestsSheet({ live, list, onClose }: { live: StageLive; list: ReturnType<typeof useGuests>; onClose: () => void }) {
  const titleId = useId();
  const sheet = useRef<HTMLElement>(null);
  const [note, setNote] = useState<{ removed: true } | { problem: unknown; passId: string } | null>(null);
  useEscape(onClose);
  useEffect(() => sheet.current?.focus(), []);
  const { guests, problem } = list;
  const out = refused(problem);
  const remove = (passId: string) => {
    setNote(null);
    list.remove(passId).then(
      () => setNote({ removed: true }),
      (caught: unknown) => setNote({ problem: caught, passId }),
    );
  };
  // A Remove whose answer was lost may have landed, so its words go once the list no longer has that guest.
  const failed = note && "problem" in note && guests?.some((guest) => guest.passId === note.passId) ? note.problem : null;
  const wrong = problem ? words(problem, WORDS.noList) : failed ? words(failed, WORDS.noRemove) : "";
  // Outside the bar, which hears a tap that reaches it.
  return createPortal(
    <div
      className="account-backdrop"
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section ref={sheet} className="account-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} data-live-guests="" tabIndex={-1} onKeyDown={trapTab}>
        <header className="account-top">
          <h2 id={titleId}>{WORDS.title}</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        {wrong ? (
          <p className="account-error" role="alert">
            {wrong}
          </p>
        ) : null}
        {problem && !out ? (
          <button type="button" className="account-secondary" onClick={() => void list.load()}>
            {WORDS.retry}
          </button>
        ) : null}
        {note && "removed" in note ? (
          <p className="account-note" role="status">
            {WORDS.removed}
          </p>
        ) : null}
        {guests === null ? (
          problem ? null : <p className="account-note">{WORDS.reading}</p>
        ) : guests.length === 0 ? (
          <p className="account-note">{WORDS.none}</p>
        ) : (
          // The list scrolls by itself, so Close and Reset code stay on screen however many guests there are.
          <div className="session-roster" style={{ maxHeight: "45vh", overflowY: "auto" }}>
            <ul aria-label={WORDS.title}>
              {guests.map(({ passId, name, here }) => (
                <li key={passId} data-guest={passId} data-check-in={here ? "connected" : "not-connected"} style={{ flexWrap: "nowrap", alignItems: "center" }}>
                  <span className="session-name" data-guest-name="">
                    {name}
                  </span>
                  <span className="session-word" style={{ flex: "none" }}>
                    {CHECK_IN_WORDS[here ? "connected" : "not-connected"]}
                  </span>
                  <button type="button" className="account-secondary" style={{ flex: "none" }} aria-label={`${WORDS.remove} ${name}`} disabled={list.removing} onClick={() => remove(passId)}>
                    {WORDS.remove}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {out ? null : <ResetCode bandId={live.gig.bandId} setlistId={live.gig.setlistId} />}
      </section>
    </div>,
    document.body,
  );
}
