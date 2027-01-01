import { useEffect, useId, useRef, useState } from "react";
import { CODE_REFUSED } from "./code-link";
import { unreachable } from "./guest-pass";
import { dropPasses, enterWalkIn, guestPhone, keepPass, passOver, WALK_IN_WORDS } from "./guest-phone";
import { useEscape } from "./hooks";
import { gigHref } from "./route";
import { ApiError, api, type Account } from "./sign-in-methods";
import { within } from "./within";
import "./account.css";

/** What the Worker says of a setlist's code, the shape `Look` in worker/setlist-guest.ts. */
type Look = { bandName: string; setlistName: string; live: boolean; member: boolean; lookEveryMs: number };
type Joined = { bandId: string; gigId: string; gigName: string; bandName: string; expiresAt: number; walkIn: boolean };

/** How long an ask waits with no answer before the sheet says so. The claim key makes a second Join the same guest. */
const ASK_TIMEOUT_MS = 8_000;
/** How long a phone left waiting keeps asking by itself. */
const WAIT_MS = 2 * 60 * 60 * 1000;

const OFFLINE = "Can't reach the server. Check your connection and try again.";
const MESSAGES: Record<string, string> = {
  ...CODE_REFUSED,
  "code-stopped": "This code was reset. Ask the band for a new one.",
  "not-found": "This setlist isn't there any more. Ask the band for a new code.",
  "not-a-setlist-code": "That isn't a setlist code.",
  "too-many": "Lots of people are joining on this Wi-Fi. Try again in a minute.",
  "pass-revoked": WALK_IN_WORDS.removed,
  "not-in-band": "Only members of the band can open this code.",
};
const reasonOf = (error: unknown) => (error instanceof ApiError ? error.reason : "");
const words = (error: unknown) => (unreachable(error) ? OFFLINE : (MESSAGES[reasonOf(error)] ?? "Something went wrong. Try again."));
/** A refusal that asking again can change. Any other is the server's last word on this code. */
const passing = (error: unknown) => unreachable(error) || reasonOf(error) === "too-many" || !(reasonOf(error) in MESSAGES);

type Props = {
  code: string;
  account: Account | null;
  /** The person is in the band, so the code opens its setlist for them. */
  onMember: () => void;
  onSignIn: () => void;
  onSignedOut: () => void;
  onClose: () => void;
};

/**
 * The sheet a setlist's code opens for someone who is not in the band: their name, Join, and the wait for the band to go
 * Live. Joining gives this phone a pass for that one set (src/guest-phone.ts) and puts it on the Live screen. The code
 * is kept until then or until the sheet is closed, so a tap beside the sheet does not close it.
 */
export function SetlistGuestSheet({ code, account, onMember, onSignIn, onSignedOut, onClose }: Props) {
  useEscape(onClose);
  const titleId = useId();
  const nameId = useId();
  const [look, setLook] = useState<Look | null>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  /** When this phone stops asking by itself, once Join was tapped before the band went Live. */
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const [late, setLate] = useState(false);
  const shown = useRef(true);
  const asking = useRef(false);

  /** One ask, and the join too when `join` is set and the band is Live. */
  const ask = async (join: boolean) => {
    if (asking.current) return;
    asking.current = true;
    setBusy(true);
    try {
      const found = await within(api<Look>("/api/guest/setlist/open", { code }), ASK_TIMEOUT_MS);
      if (!shown.current) return;
      setLook(found);
      setProblem(null);
      if (found.member) return onMember();
      if (!join) return;
      if (!found.live) return setWaitUntil((until) => until ?? Date.now() + WAIT_MS);
      const joined = await within(api<Joined>("/api/guest/setlist/join", { code, name: account?.displayName ?? name.trim(), claimKey: guestPhone().claimKey }), ASK_TIMEOUT_MS);
      if (shown.current) enter(joined);
    } catch (error) {
      if (!shown.current) return;
      if (reasonOf(error) === "in-band") return onMember();
      if (reasonOf(error) === "not-live") return setWaitUntil((until) => until ?? Date.now() + WAIT_MS);
      if (account && error instanceof ApiError && error.status === 401) return onSignedOut();
      setProblem(error);
      if (!passing(error)) setWaitUntil(null);
    } finally {
      asking.current = false;
      if (shown.current) setBusy(false);
    }
  };

  const enter = (joined: Joined) => {
    passOver(null);
    if (joined.walkIn) dropPasses((pass) => pass.walkIn === true && pass.gigId !== joined.gigId).catch(() => {});
    if (!account) keepPass(joined);
    onClose();
    if (joined.walkIn) enterWalkIn(joined);
    else window.location.hash = gigHref(joined.bandId, joined.gigId);
  };

  useEffect(() => {
    shown.current = true;
    void ask(false);
    return () => {
      shown.current = false;
    };
  }, [code, account?.userId]);

  const waiting = waitUntil !== null;
  const latest = useRef(ask);
  latest.current = ask;
  useEffect(() => {
    if (waitUntil === null || late) return;
    const again = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() >= waitUntil) return setLate(true);
      void latest.current(true);
    };
    const timer = setInterval(again, look?.lookEveryMs ?? 15_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [waitUntil, late, look?.lookEveryMs]);

  const checkNow = () => {
    setLate(false);
    setWaitUntil(Date.now() + WAIT_MS);
    void ask(true);
  };

  const refused = problem !== null && !passing(problem);
  const error = problem === null ? null : (
    <p className="account-error" role="alert">
      {words(problem)}
    </p>
  );
  const signIn = account ? null : (
    <button type="button" className="account-link" onClick={onSignIn}>
      In this band? Sign in
    </button>
  );

  return (
    <div className="account-backdrop">
      <section className="account-sheet setlist-guest-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="account-top">
          <h2 id={titleId}>{look ? `${look.setlistName} · ${look.bandName}` : "Setlist"}</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        {refused ? (
          error
        ) : waiting ? (
          <div className="account-form">
            <p className="account-field" role="status">
              {late ? "Still waiting? Tap Check now." : `Waiting for ${look?.bandName ?? "the band"} to start`}
            </p>
            {error}
            <button type="button" className="account-primary" disabled={busy} onClick={checkNow}>
              Check now
            </button>
          </div>
        ) : look ? (
          <form
            className="account-form"
            onSubmit={(event) => {
              event.preventDefault();
              void ask(true);
            }}
          >
            {account ? null : (
              <>
                <label className="account-field" htmlFor={nameId}>
                  Your name
                </label>
                <input id={nameId} className="account-input" maxLength={40} autoComplete="given-name" value={name} onChange={(event) => setName(event.target.value)} />
              </>
            )}
            <p className="account-note">The band will see this name.</p>
            {error}
            <button type="submit" className="account-primary" disabled={busy || (!account && !name.trim())}>
              {problem ? "Try again" : account ? `Join as ${account.displayName}` : "Join"}
            </button>
          </form>
        ) : problem ? (
          <>
            {error}
            <button type="button" className="account-secondary" disabled={busy} onClick={() => void ask(false)}>
              Try again
            </button>
          </>
        ) : (
          <p className="account-note">Opening the setlist…</p>
        )}
        {signIn}
      </section>
    </div>
  );
}
