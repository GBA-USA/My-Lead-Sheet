import { useEffect, useId, useState } from "react";
import { CODE_REFUSED } from "./code-link";
import { shareLink } from "./codes";
import type { GigPlan } from "./gig-plan-model";
import { useEscape } from "./hooks";
import { toBase64Url } from "./password";
import { qrSvg } from "./qr-svg";
import { guestPhone, keepPass } from "./guest-phone";
import { gigHref } from "./route";
import { ApiError, api } from "./sign-in-methods";
import { within } from "./within";

/**
 * Guest passes (PLAN.md 7.14): the admin's Guests panel on a gig card, and the sheet a fill-in player lands on from a
 * pass link. Every limit on a guest is the Worker's (worker/room-guest.ts); these screens only say what it answered.
 */

/** How long Yes, revoke waits with no answer before it lets go and shows the offline line. `api()` itself never gives up. */
const SEND_TIMEOUT_MS = 15_000;
/** How long Join waits with no answer before it shows the offline line and lets the guest try again with the same claim key. */
const JOIN_TIMEOUT_MS = 8_000;

/** The pass screen says plainly what a pass can't do. */
export const SCREENSHOT_LINE = "A pass ends on the band's terms, but a phone that never opens the app again keeps its copy, and nothing can stop a screenshot.";

/** A pass as the Worker lists it, the shape `GuestPassView` in worker/room-guest.ts. */
type GuestPass = {
  passId: string;
  gigId: string;
  name: string;
  expiresAt: number;
  revoked: boolean;
  claimedBy: string | null;
  claimedName: string | null;
  claimedAt?: number | null;
  canSeeChat: boolean;
  canSeeSetlists: boolean;
};
type MadePass = { pass: GuestPass; code: string; link: string; expiresAt: number };
type PassOpening = { bandId: string; gigId: string; gigName: string; bandName: string; expiresAt: number };
/** What a guest's passes open beyond their gig and when the pass for the gig ends, the shape `GuestOpens` in worker/room-guest.ts. `gig/open` sends it to a guest only. */
export type GuestOpens = { canSeeChat: boolean; canSeeSetlists: boolean; expiresAt: number };

/** How long a pass lasts and how long an invite waits. The Worker sets both ends (worker/room-guest.ts); the admin picks neither. */
export const WEEK_LINE = "A guest gets 7 days from when they accept.";
export const INVITE_LINE = "An invite stays open until the gig.";
/** Where each pass on the Guests panel stands. */
export const ACCEPTED = "Accepted";
export const NOT_ACCEPTED = "Not accepted yet";

export const endLine = (ms: number) =>
  `Ends ${new Date(ms).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
/** A switch with its words, tall enough to tap (44 px). */
const SWITCH_ROW = { display: "flex", alignItems: "center", gap: 8, minHeight: 44 } as const;
const newPassId = () => `pass_${toBase64Url(crypto.getRandomValues(new Uint8Array(16)))}`;

const OFFLINE = "Can't reach the server. Check your connection and try again.";
const MESSAGES: Record<string, string> = {
  "pass-claimed": "This pass belongs to another account. Ask the band for a new one.",
  "in-band": "You're in this band already, so this pass is for someone else. Open the gig from your band.",
  "pass-revoked": "This pass was ended by the band. Ask the band for a new one.",
  "code-stopped": "This pass was ended by the band. Ask the band for a new one.",
  "pass-ended": "This pass has ended. Ask the band for a new one.",
  "code-ended": "This pass has ended. Ask the band for a new one.",
  "bad-code": CODE_REFUSED["bad-code"],
  "code-replaced": CODE_REFUSED["code-replaced"],
  "not-a-guest-code": "That isn't a guest pass.",
  "not-found": "This pass isn't there any more. Ask the band for a new one.",
  "not-admin": "Only the band's admin makes guest passes.",
  "gig-ended": "That gig is over.",
  guest: "Your guest pass doesn't open that any more.",
};
export const unreachable = (error: unknown) => error instanceof ApiError && (error.reason === "offline" || error.status === 0 || error.status >= 500);
/** The words a guest or the admin sees for what the server answered about a pass. */
export const words = (error: unknown) => (unreachable(error) ? OFFLINE : (error instanceof ApiError && MESSAGES[error.reason]) || "Something went wrong. Try again.");

/**
 * The sheet a pass link opens on, with or without an account: "Join Friday at the Elks as a guest", then the gig card.
 * Joining binds the pass to this account, or with no account to this phone, for good, so it asks once. A phone with no
 * account sends its claim key, kept on the phone before the request, so a retry after a lost answer is the same guest.
 * A pass that ended or was ended says so, with nothing of the gig.
 */
export function GuestPassSheet({ code, guest = false, onSignedOut, onClose }: { code: string; guest?: boolean; onSignedOut: () => void; onClose: () => void }) {
  useEscape(onClose);
  const titleId = useId();
  const [opening, setOpening] = useState<PassOpening | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  const failed = (error: unknown) => (error instanceof ApiError && error.status === 401 && !guest ? onSignedOut() : setProblem(error));

  useEffect(() => {
    let live = true;
    setProblem(null);
    api<PassOpening>("/api/guest/open", { code }).then(
      (found) => live && setOpening(found),
      (error) => live && failed(error),
    );
    return () => {
      live = false;
    };
  }, [code, round]);

  const join = () => {
    setBusy(true);
    within(api<PassOpening>("/api/guest/claim", guest ? { code, claimKey: guestPhone().claimKey } : { code }), JOIN_TIMEOUT_MS)
      .then((joined) => {
        if (guest) keepPass(joined);
        onClose();
        window.location.hash = gigHref(joined.bandId, joined.gigId);
      }, failed)
      .finally(() => setBusy(false));
  };

  return (
    <div className="account-backdrop" onClick={onClose}>
      <section className="account-sheet guest-pass-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <header className="account-top">
          <h2 id={titleId}>Guest pass</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        {problem ? (
          <>
            <p className="account-error" role="alert">
              {words(problem)}
            </p>
            {unreachable(problem) ? (
              <button type="button" className="account-secondary" onClick={() => setRound((n) => n + 1)}>
                Try again
              </button>
            ) : null}
          </>
        ) : opening ? (
          <div className="account-form">
            <p className="account-field">
              Join {opening.gigName} as a guest
            </p>
            <p className="account-note">
              {opening.bandName} · {endLine(opening.expiresAt)}
            </p>
            <p className="account-note">You get tonight's songs on this phone and can follow the gig. When the pass ends they are deleted from this phone.</p>
            <button type="button" className="account-primary" disabled={busy} onClick={join}>
              Join as a guest
            </button>
          </div>
        ) : (
          <p className="account-note">Opening the pass…</p>
        )}
        <button type="button" className="account-link" onClick={onClose}>
          Not now
        </button>
      </section>
    </div>
  );
}

/** The pass just made: its QR code for the guest to scan, and the link to send. */
function PassCode({ made, gig, onDone }: { made: MadePass; gig: GigPlan; onDone: () => void }) {
  const title = `Guest pass for ${gig.name}`;
  return (
    <div className="account-form guest-pass-code">
      <div className="codes-qr" role="img" aria-label={title} dangerouslySetInnerHTML={{ __html: qrSvg(made.link) }} />
      <p className="codes-words">{title}</p>
      <p className="account-note">{endLine(made.expiresAt)}</p>
      <p className="codes-link">{made.link}</p>
      <button type="button" className="account-primary" onClick={() => shareLink(made.link, title)}>
        Share link
      </button>
      <p className="account-note">{SCREENSHOT_LINE}</p>
      <button type="button" className="account-link" onClick={onDone}>
        Done
      </button>
    </div>
  );
}

/**
 * + Guest pass: an optional name, the two switches, both off, then Show my code. There is no length to pick: a guest
 * gets 7 days from accepting. The pass id is made here once, so a retry after a lost reply hands back the same pass and code.
 */
function PassForm({ bandId, gig, onMade, onCancel }: { bandId: string; gig: GigPlan; onMade: (made: MadePass) => void; onCancel: () => void }) {
  const formId = useId();
  const [passId] = useState(newPassId);
  const [name, setName] = useState("");
  const [canSeeChat, setCanSeeChat] = useState(false);
  const [canSeeSetlists, setCanSeeSetlists] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const make = () => {
    setBusy(true);
    setError("");
    api<MadePass>("/api/bands/guests/create", { bandId, gigId: gig.gigId, passId, name: name.trim(), canSeeChat, canSeeSetlists })
      .then(onMade, (caught) => setError(words(caught)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="account-form guest-pass-form">
      <label className="account-field" htmlFor={`${formId}-name`}>
        Name (optional)
      </label>
      <input id={`${formId}-name`} className="account-input" maxLength={40} placeholder="Jo on keys" value={name} onChange={(event) => setName(event.target.value)} />
      <p className="account-note">{WEEK_LINE}</p>
      <p className="account-note">{INVITE_LINE}</p>
      <label style={SWITCH_ROW}>
        <input type="checkbox" role="switch" checked={canSeeChat} onChange={() => setCanSeeChat((on) => !on)} />
        Can see band chat
      </label>
      <label style={SWITCH_ROW}>
        <input type="checkbox" role="switch" checked={canSeeSetlists} onChange={() => setCanSeeSetlists((on) => !on)} />
        Can see other setlists
      </label>
      <p className="account-note">A guest needs an account, made in one or two taps. The pass works for the first account that opens it.</p>
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="button" className="account-primary" disabled={busy} onClick={make}>
        Show my code
      </button>
      <button type="button" className="account-link" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}

/** Guests, on a gig card for the admin: each pass with its end, who holds it and Revoke, and + Guest pass. A pass just made shows its code above the list. */
export function GuestPasses({ bandId, gig }: { bandId: string; gig: GigPlan }) {
  const [passes, setPasses] = useState<GuestPass[] | null>(null);
  const [view, setView] = useState<"list" | "form" | MadePass>("list");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    api<{ passes: GuestPass[] }>("/api/bands/guests/list", { bandId, gigId: gig.gigId }).then(
      (reply) => live && (setPasses(reply.passes), setError("")),
      (caught) => live && setError(words(caught)),
    );
    return () => {
      live = false;
    };
  }, [bandId, gig.gigId, round]);

  const revoke = (passId: string) => {
    setRevoking(passId);
    setError("");
    return within(api("/api/bands/guests/revoke", { bandId, passId }), SEND_TIMEOUT_MS)
      .then(
        () => {
          setView((current) => (typeof current === "object" && current.pass.passId === passId ? "list" : current));
          setPasses((list) => list && list.map((pass) => (pass.passId === passId ? { ...pass, revoked: true } : pass)));
          setRound((n) => n + 1);
        },
        (caught) => setError(words(caught)),
      )
      .finally(() => {
        setRevoking((current) => (current === passId ? null : current));
        setConfirming((current) => (current === passId ? null : current));
      });
  };

  if (view === "form") return <PassForm bandId={bandId} gig={gig} onMade={(made) => (setView(made), setRound((n) => n + 1))} onCancel={() => setView("list")} />;
  return (
    <div className="guest-passes">
      {typeof view === "object" ? <PassCode made={view} gig={gig} onDone={() => setView("list")} /> : null}
      <h4 className="account-field">Guests</h4>
      <p className="account-note">{WEEK_LINE}</p>
      <p className="account-note">{INVITE_LINE}</p>
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
      {passes && passes.length === 0 ? <p className="account-note">No guest passes yet. A guest pass lets a fill-in player follow this gig.</p> : null}
      {passes && passes.length > 0 ? (
        <ul className="friends-list">
          {passes.map((pass) => (
            <li key={pass.passId}>
              <span>
                {pass.name || "Guest pass"} <small>{pass.revoked ? "Ended by the band" : endLine(pass.expiresAt)}</small>
              </span>
              <small>{pass.claimedBy ? (pass.claimedName ? `${ACCEPTED} · Held by ${pass.claimedName}` : ACCEPTED) : NOT_ACCEPTED}</small>
              {pass.revoked ? null : confirming === pass.passId ? (
                <div className="gig-ask" role="alertdialog" aria-label="Revoke this pass?">
                  <p>Revoke this pass?</p>
                  <div className="friends-actions">
                    <button type="button" className="account-primary" disabled={revoking === pass.passId} onClick={() => revoke(pass.passId)}>
                      Yes, revoke
                    </button>
                    <button type="button" className="account-link" disabled={revoking === pass.passId} onClick={() => setConfirming(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" className="account-secondary" onClick={() => (setError(""), setConfirming(pass.passId))}>
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <button type="button" className="account-secondary" onClick={() => (setConfirming(null), setView("form"))}>
        + Guest pass
      </button>
      <p className="account-note">{SCREENSHOT_LINE}</p>
    </div>
  );
}
