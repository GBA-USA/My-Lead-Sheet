import { useEffect, useId } from "react";
import { endLine, words } from "./guest-pass";
import { dropPass, passOver, type HeldPass } from "./guest-phone";
import { gigHref } from "./route";
import { ApiError, api } from "./sign-in-methods";
import "./account.css";

/** The server's words that mean a pass no longer opens its gig. A 401 is a guest cookie that ended with it. */
const OVER: readonly string[] = ["pass-revoked", "pass-ended", "code-stopped", "code-ended", "guest"];

const MESSAGES = {
  title: "Guest pass",
  none: "You have no guest pass on this phone right now.",
  open: "Open gig",
  create: "Create account",
  keep: "An account keeps your own songs and lets you join a band.",
};

/**
 * What a phone with no account shows while it holds a live guest pass, on every address but the gig's own: each gig it
 * holds a pass for with its end and Open gig, and Create account. No tabs, no My Songs, no built-in songs, no Bands, no
 * Messages. With a signal it asks the server about each pass once, so one the band ended while the app was closed says so.
 */
export function GuestHome({ passes, over, onCreate }: { passes: HeldPass[]; over: string | null; onCreate: () => void }) {
  const titleId = useId();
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

  return (
    <section className="guest-home" aria-labelledby={titleId}>
      <h2 id={titleId} data-row>
        {MESSAGES.title}
      </h2>
      {over ? (
        <p className="account-error" role="alert">
          {over}
        </p>
      ) : null}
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
      <p className="account-note">{MESSAGES.keep}</p>
      <button type="button" className="account-secondary" onClick={onCreate}>
        {MESSAGES.create}
      </button>
    </section>
  );
}
