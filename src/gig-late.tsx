import { useState, type CSSProperties } from "react";
import type { LineupAsk } from "./gig-view";
import { api } from "./sign-in-methods";

const ASK_TO_JOIN = "Ask to join tonight's lineup";
const ASKED_TO_JOIN = "Asked. You're in as soon as the leader or an admin lets you in.";
const NOT_PLAYING = "The gig is live and you're not on tonight's lineup.";
const NOT_LET_IN = "That didn't go through. Try again.";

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
