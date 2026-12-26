import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BandView } from "./bands-model";
import { message, Status } from "./bands-sheet";
import { useCode } from "./codes";
import { APP_NAME } from "./data-kinds";
import { trapTab, useEscape } from "./hooks";
import { qrSvg } from "./qr-svg";
import { ApiError, api } from "./sign-in-methods";
import "./band-invite.css";

/** What anyone other than the band's creator sees in Invite, with no request to the server. */
function askCreator(band: BandView): string {
  const creator = band.members.find((member) => member.creator || member.userId === band.createdBy);
  return creator
    ? `Only ${creator.name} can invite to this band. Ask them for the link.`
    : "The person who created this band is no longer in it, so it can't take new invites.";
}

const copyLink = (link: string): Promise<boolean> =>
  navigator.clipboard ? navigator.clipboard.writeText(link).then(() => true, () => false) : Promise.resolve(false);

type Props = {
  bandId: string;
  band: BandView | null;
  bandName: string;
  bandError: string;
  onRetryBand: () => void;
  onReread: () => Promise<BandView>;
  onSignedOut: () => void;
  onClose: () => void;
};

/**
 * The band's Invite sheet: QR code, copy link, SMS app, mail app, and Reset link.
 * Creator only: non-creators see the wave 2 words and Close with no /api/codes request.
 * Closes on ×, outside tap, Escape (useEscape), and phone Back, returning focus on unmount.
 */
export function BandInviteSheet({ bandId, band, bandName, bandError, onRetryBand, onReread, onSignedOut, onClose }: Props) {
  const titleId = useId();
  const resetAskId = useId();
  const sheetRef = useRef<HTMLElement>(null);
  const linkText = useRef<HTMLParagraphElement>(null);
  const resetRef = useRef<HTMLButtonElement>(null);
  const cancelResetRef = useRef<HTMLButtonElement>(null);
  const backToReset = useRef(false);

  const isCreator = band?.created === true;
  const { shown, problem, retry } = useCode(isCreator ? { kind: "band", bandId } : null, (caught) => {
    if (caught instanceof ApiError && caught.status === 401) onSignedOut();
    else if (caught instanceof ApiError && caught.reason === "not-creator") onReread().catch(() => {});
  });

  const [retryingProblem, setRetryingProblem] = useState<unknown>(null);
  const retrying = retryingProblem !== null && retryingProblem === problem && shown === null;
  const [qrLarge, setQrLarge] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [copyRefused, setCopyRefused] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEscape(onClose);

  useEffect(() => {
    const prior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.focus({ preventScroll: true });
    return () => {
      const target =
        prior && prior.isConnected && prior !== document.body && prior.getClientRects().length > 0
          ? prior
          : document.querySelector<HTMLElement>(".shell-header .nav-menu-btn");
      target?.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (copyRefused && linkText.current) getSelection()?.selectAllChildren(linkText.current);
  }, [copyRefused, shown?.code]);

  useEffect(() => {
    if (confirming) cancelResetRef.current?.focus({ preventScroll: true });
    else if (backToReset.current) resetRef.current?.focus({ preventScroll: true });
    backToReset.current = false;
  }, [confirming]);

  const name = band?.name ?? bandName;
  const ready = shown !== null;
  const inviteBody = shown ? `Join ${name} on ${APP_NAME}: ${shown.link}` : "";
  const inviteSubject = `Join ${name} on ${APP_NAME}`;
  const smsHref = shown ? `sms:?&body=${encodeURIComponent(inviteBody)}` : undefined;
  const mailHref = shown ? `mailto:?subject=${encodeURIComponent(inviteSubject)}&body=${encodeURIComponent(inviteBody)}` : undefined;

  const copy = () => {
    if (!shown) return;
    void copyLink(shown.link).then((done) => {
      setCopyRefused(!done);
      if (done) setCopied(shown.code);
      else setCopied(null);
    });
  };

  const retryCode = () => {
    setRetryingProblem(problem);
    retry();
  };

  const doReset = () => {
    backToReset.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    void api("/api/bands/reset-link", { bandId })
      .then(() => {
        setCopied(null);
        setCopyRefused(false);
        retry();
        setNotice("Link reset. Old codes and links don't work any more.");
      })
      .catch((caught: unknown) => {
        if (caught instanceof ApiError && caught.status === 401) return onSignedOut();
        if (caught instanceof ApiError && caught.reason === "not-creator") onReread().catch(() => {});
        setError(message(caught));
      })
      .finally(() => {
        setBusy(false);
        setConfirming(false);
      });
  };

  return createPortal(
    <div className="account-backdrop band-invite-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <section
        ref={sheetRef}
        className="account-sheet band-invite-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={trapTab}
      >
        <div className="account-top">
          <h2 id={titleId}>Invite to {name}</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>

        {!band ? (
          bandError ? (
            <>
              <p className="account-error" role="alert">
                {bandError}
              </p>
              <button type="button" className="account-secondary" onClick={onRetryBand}>
                Try again
              </button>
              <button type="button" className="account-link" onClick={onClose}>
                Close
              </button>
            </>
          ) : (
            <p className="account-note">Loading…</p>
          )
        ) : !isCreator ? (
          <>
            <p className="account-note">{askCreator(band)}</p>
            <button type="button" className="account-secondary" onClick={onClose}>
              Close
            </button>
          </>
        ) : (
          <>
            <Status notice={notice} error={error} />

            {shown ? (
              <div
                className={qrLarge ? "codes-qr band-invite-qr is-large" : "codes-qr band-invite-qr"}
                data-large={qrLarge ? "true" : "false"}
                role="img"
                aria-label={`QR code to join ${name}`}
                dangerouslySetInnerHTML={{ __html: qrSvg(shown.link) }}
              />
            ) : problem && !retrying ? (
              <>
                <p className="account-error" role="alert">
                  {message(problem)}
                </p>
                <button type="button" className="account-secondary" onClick={retryCode}>
                  Try again
                </button>
              </>
            ) : (
              <p className="account-note" role="status">
                Making the link…
              </p>
            )}

            <div className="band-invite-rows">
              <button
                type="button"
                className="band-invite-row"
                disabled={!ready}
                aria-pressed={qrLarge}
                onClick={() => setQrLarge((on) => !on)}
              >
                Show QR code
              </button>
              <button type="button" className="band-invite-row" disabled={!ready} onClick={copy}>
                {shown && copied === shown.code ? "Copied" : "Copy invite link"}
              </button>
              {shown && copyRefused ? (
                <div className="band-invite-fallback">
                  <p ref={linkText} className="codes-link">
                    {shown.link}
                  </p>
                  <p className="account-note" role="alert">
                    Select the link above and copy it.
                  </p>
                </div>
              ) : null}
              <a
                className={ready ? "band-invite-row" : "band-invite-row is-disabled"}
                href={smsHref}
                aria-disabled={ready ? undefined : "true"}
                tabIndex={ready ? undefined : -1}
                onClick={ready ? undefined : (event) => event.preventDefault()}
              >
                Invite by phone number
              </a>
              <a
                className={ready ? "band-invite-row" : "band-invite-row is-disabled"}
                href={mailHref}
                aria-disabled={ready ? undefined : "true"}
                tabIndex={ready ? undefined : -1}
                onClick={ready ? undefined : (event) => event.preventDefault()}
              >
                Invite by email
              </a>
            </div>

            <p className="account-note band-invite-hint">Nothing opened? Copy the link instead.</p>
            <p className="account-note band-invite-expiry">
              Doesn&apos;t expire. Anyone with this link can join {name} as a member after they sign in.
            </p>

            {confirming ? (
              <>
                <p className="account-note friends-notice" id={resetAskId}>
                  Reset the link? The old link and QR stop working.
                </p>
                <div className="band-invite-reset-actions">
                  <button
                    type="button"
                    className="account-secondary"
                    disabled={busy}
                    aria-describedby={resetAskId}
                    onClick={doReset}
                  >
                    Yes, reset
                  </button>
                  <button
                    ref={cancelResetRef}
                    type="button"
                    className="account-link"
                    aria-describedby={resetAskId}
                    onClick={() => {
                      backToReset.current = true;
                      setConfirming(false);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <button
                ref={resetRef}
                type="button"
                className="account-secondary"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Reset link
              </button>
            )}
          </>
        )}
      </section>
    </div>,
    document.body,
  );
}
