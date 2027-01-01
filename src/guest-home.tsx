import { useEffect, useId } from "react";
import { endLine, words } from "./guest-pass";
import { dismissReminder, dropPass, isTimeUp, isWalkInEnd, passOver, REMINDER_MESSAGES, remindersFor, type HeldPass } from "./guest-phone";
import { gigHref } from "./route";
import { ApiError, api } from "./sign-in-methods";
import "./account.css";

/** The server's words that mean a pass no longer opens its gig. A 401 is a guest cookie that ended with it. */
const OVER: readonly string[] = ["pass-revoked", "pass-ended", "code-stopped", "code-ended", "guest"];

const MESSAGES = {
  title: "Guest pass",
  walkIn: "Guest",
  done: "Done",
  none: "You have no guest pass on this phone right now.",
  open: "Open gig",
  create: "Create account",
  keep: "An account keeps your own songs and lets you join a band.",
};

/**
 * What a phone with no account shows while it holds a live guest pass, on every address but the gig's own: each gig it
 * holds a pass for with its end and Open gig, in-app reminders above the gig rows in the last 24 hours, the 7-day ended
 * state when no pass is live, and Create account. No tabs, no My Songs, no built-in songs, no Bands, no Messages.
 * With a signal it asks the server about each pass once, so one the band ended while the app was closed says so.
 */
export function GuestHome({ passes: held, over, account, onCreate }: { passes: HeldPass[]; over: string | null; account: boolean; onCreate: () => void }) {
  const titleId = useId();
  const passes = held.filter((pass) => !pass.walkIn);
  const reminders = remindersFor(passes);
  const asked = passes.map((pass) => `${pass.bandId}/${pass.gigId}`).join(" ");
  useEffect(() => {
    let live = true;
    for (const pass of passes) {
      api("/api/bands/gig/open", { bandId: pass.bandId, gigId: pass.gigId }).catch((error: unknown) => {
        if (!live || !(error instanceof ApiError)) return;
        const ended = error.status === 401 ? new ApiError("pass-ended", 410) : OVER.includes(error.reason) ? error : null;
        if (!ended) return;
        passOver(words(ended));
        dropPass(pass.bandId, pass.gigId).catch(() => {});
      });
    }
    return () => {
      live = false;
    };
  }, [asked]);

  if (isWalkInEnd(over)) return <WalkInOver words={over} elsewhere={account || passes.length > 0} />;
  // A walk-in still in the set is on their way to the Live screen (`useGigStage`).
  if (held.length > passes.length) return null;
  const timeUp = passes.length === 0 && isTimeUp(over);

  return (
    <section className="guest-home" aria-labelledby={titleId}>
      <h2 id={titleId} data-row>
        {MESSAGES.title}
      </h2>
      {over ? (
        <p className={timeUp ? "guest-home-ended" : "account-error"} role={timeUp ? "status" : "alert"}>
          {over}
        </p>
      ) : null}
      {reminders.map((item) => (
        <aside key={`${item.bandId}/${item.gigId}/${item.stage}`} className="guest-reminder guest-reminder-home" role="status" data-reminder={item.stage} data-gig={item.gigId}>
          <p className="guest-reminder-text">{item.text}</p>
          <div className="guest-reminder-actions">
            <button type="button" className="guest-reminder-action" onClick={onCreate}>
              {REMINDER_MESSAGES.create}
            </button>
            <button
              type="button"
              className="guest-reminder-close"
              aria-label={REMINDER_MESSAGES.dismissLabel}
              onClick={() => dismissReminder(item.bandId, item.gigId, item.stage)}
            >
              ✕
            </button>
          </div>
        </aside>
      ))}
      {passes.length === 0 && !over ? <p className="account-note">{MESSAGES.none}</p> : null}
      {passes.length > 0 ? (
        <ul className="guest-home-list">
          {passes.map((pass) => (
            <li key={`${pass.bandId}/${pass.gigId}`} className="guest-home-pass">
              <p className="guest-home-name" data-row>
                {pass.gigName}
              </p>
              <p className="guest-home-line" data-row>
                {pass.bandName}
              </p>
              <p className="guest-home-line" data-row>
                {endLine(pass.expiresAt)}
              </p>
              <a className="account-primary guest-home-open" href={gigHref(pass.bandId, pass.gigId)}>
                {MESSAGES.open}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {timeUp ? null : <p className="account-note">{MESSAGES.keep}</p>}
      <button type="button" className="account-secondary" onClick={onCreate}>
        {MESSAGES.create}
      </button>
    </section>
  );
}

/** The end of a set for someone who scanned its code, at every open until Done. `elsewhere` is when the phone has something of theirs to go back to. */
function WalkInOver({ words, elsewhere }: { words: string | null; elsewhere: boolean }) {
  const titleId = useId();
  // Going to another page is Done too, for a phone that has one.
  useEffect(() => {
    if (!elsewhere) return;
    const here = window.location.hash;
    const moved = () => window.location.hash !== here && passOver(null);
    window.addEventListener("hashchange", moved);
    return () => window.removeEventListener("hashchange", moved);
  }, [elsewhere]);
  return (
    <section className="guest-home" aria-labelledby={titleId}>
      <h2 id={titleId} data-row>
        {MESSAGES.walkIn}
      </h2>
      <p className="guest-home-ended" role="status">
        {words}
      </p>
      <button type="button" className="account-primary" onClick={() => passOver(null)}>
        {MESSAGES.done}
      </button>
    </section>
  );
}
