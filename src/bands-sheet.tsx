import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { LIBRARY_MESSAGES, plural } from "./band-library";
import { BAND_MESSAGES, type BandPreview, type BandSummary, type BandView } from "./bands-model";
import { CODE_REFUSED, readPayload, type CodeKind } from "./code-link";
import { ScanCode } from "./codes";
import type { GigView } from "./gig-plan-model";
import { useCloseOnSong, useEscape, useKeyboardInset } from "./hooks";
import { keepBandsOnPhone } from "./phone-db";
import type { BandSection } from "./route";
import { SETLIST_CODE_MESSAGES } from "./setlist-code";
import { ApiError, api } from "./sign-in-methods";
import "./friends.css";

/** Where a sheet sends the player once a code or a new band leads to a band: the section, a notice, a setlist to mark. */
/** `section: "setlists"` lands on Setlists, with `setlistId` marked in Shared with me, since a band has no Setlists tab. */
export type BandLanding = { bandId: string; section?: BandSection | "setlists"; notice?: string; setlistId?: string };

/** A `tapped` band code came in on a link and joins at once. A scanned one shows the band and asks first. */
type SheetView = { name: "list" } | { name: "scan" } | { name: "code"; code: string; tapped: boolean } | { name: "gig-code"; code: string } | { name: "setlist-code"; code: string };

export const MESSAGES: Record<string, string> = {
  ...CODE_REFUSED,
  ...LIBRARY_MESSAGES,
  ...BAND_MESSAGES,
  "not-in-band": SETLIST_CODE_MESSAGES["not-in-band"],
  "not-a-setlist-code": SETLIST_CODE_MESSAGES["not-a-setlist-code"],
  "share-stopped": SETLIST_CODE_MESSAGES["share-stopped"],
};

/** No answer: offline, a 5xx, or a read that ran past its `within()` limit. */
export const unreachable = (error: unknown) =>
  error instanceof ApiError && (error.reason === "offline" || error.reason === "timed-out" || error.status >= 500);

const CODE_VIEWS: Partial<Record<CodeKind, (code: string, tapped: boolean) => SheetView>> = {
  band: (code, tapped) => ({ name: "code", code, tapped }),
  gig: (code) => ({ name: "gig-code", code }),
  "band-setlist": (code) => ({ name: "setlist-code", code }),
};

const codeView = (code: string, tapped: boolean): SheetView | null => {
  const kind = readPayload(code)?.kind;
  return kind ? (CODE_VIEWS[kind]?.(code, tapped) ?? null) : null;
};

export const message = (error: unknown) => {
  const reason = error instanceof ApiError ? (unreachable(error) ? "offline" : error.reason) : "";
  return MESSAGES[reason] ?? "Something went wrong. Try again.";
};

/** The server's list of this account's bands. Songs of any other band leave the phone, so search stops finding them. */
export const listed = (bands: BandSummary[]) => {
  keepBandsOnPhone(bands.map((band) => band.bandId)).catch(() => {});
  return bands;
};

const CREATED = "a band you created";

/** Gold star marking a band this account created. The space is inside the no-wrap span, so the star wraps with the last word. */
export function CreatorStar() {
  return (
    <span className="creator-star" role="img" aria-label={CREATED}>
      {" ★"}
    </span>
  );
}

/** Second line of a band list row: members, then setlists when the server sent a count. */
export const bandCounts = (band: Pick<BandSummary, "members" | "setlists">) =>
  typeof band.setlists === "number" && Number.isFinite(band.setlists)
    ? `${plural(band.members, "member")} · ${plural(band.setlists, "setlist")}`
    : plural(band.members, "member");

/** A list of bands, then the star's legend when at least one of them carries a star. */
export function BandList({ bands, className, row }: { bands: BandSummary[]; className: string; row: (band: BandSummary) => ReactNode }) {
  return (
    <>
      <ul className={className}>
        {bands.map((band) => (
          <li key={band.bandId}>{row(band)}</li>
        ))}
      </ul>
      {bands.some((band) => band.created === true) ? (
        <p className="bands-legend">
          <span className="creator-star" aria-hidden="true">
            ★
          </span>{" "}
          = {CREATED}
        </p>
      ) : null}
    </>
  );
}

export function Status({ notice, error }: { notice: string; error: string }) {
  return (
    <>
      {notice ? (
        <p className="account-note bands-notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="account-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

/**
 * The Bands sheet, for what comes before a band page: New band, Scan a code, and a band, gig or setlist code opened
 * from a link. `code` is the tapped code to open first. `onBand` goes to the band page the code or new band leads to.
 */
export function BandsSheet({
  code,
  onBand,
  onSetlistCopy,
  onGuestPass,
  onSignedOut,
  onClose,
}: {
  code?: string;
  onBand: (landing: BandLanding) => void;
  onSetlistCopy: (code: string) => void;
  /** A guest pass for a gig, scanned here, opens the same sheet a tapped pass link does. */
  onGuestPass: (code: string) => void;
  onSignedOut: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const nameId = useId();
  const [view, setView] = useState<SheetView>(() => (code ? (codeView(code, true) ?? { name: "list" }) : { name: "list" }));
  const [bands, setBands] = useState<BandSummary[] | null>(null);
  const [preview, setPreview] = useState<BandPreview | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const go = (next: SheetView) => {
    setError("");
    setView(next);
  };

  const failed = (caught: unknown) => {
    if (caught instanceof ApiError && caught.status === 401) {
      onClose();
      return onSignedOut();
    }
    if (caught instanceof ApiError && (caught.reason === "not-a-member" || caught.reason === "no-band")) setView({ name: "list" });
    setError(message(caught));
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (caught) {
      failed(caught);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (view.name === "list") api<{ bands: BandSummary[] }>("/api/bands").then((reply) => setBands(listed(reply.bands)), failed);
    if (view.name === "code") {
      setPreview(null);
      let live = true;
      api<BandPreview>("/api/bands/code", { code: view.code }).then((found) => {
        if (!live) return;
        if (view.tapped) join(view.code, found);
        else setPreview(found);
      }, failed);
      return () => {
        live = false;
      };
    }
    if (view.name === "gig-code") api<GigView>("/api/bands/gig/code", { code: view.code }).then((opened) => onBand({ bandId: opened.gig.bandId, section: "gigs" }), failed);
    if (view.name === "setlist-code")
      api<{ bandId: string; setlistId: string }>("/api/bands/setlist-code", { code: view.code }).then((opened) => onBand({ bandId: opened.bandId, section: "setlists", setlistId: opened.setlistId }), failed);
  }, [view]);

  useEscape(onClose);
  useCloseOnSong(onClose);
  const keyboard = useKeyboardInset();
  const sheet = useRef<HTMLElement>(null);
  /** The keyboard opens after the field takes focus and the backdrop then ends at its top, so bring the focused field's form back into view. */
  useEffect(() => {
    const focused = document.activeElement;
    if (keyboard && focused instanceof HTMLElement && sheet.current?.contains(focused)) (focused.closest("form") ?? focused).scrollIntoView({ block: "nearest" });
  }, [keyboard]);

  const join = (code: string, found: BandPreview) =>
    run(async () => {
      const joined = await api<BandView>("/api/bands/join", { code });
      onBand({ bandId: joined.bandId, notice: found.member ? `You're already in ${joined.name}.` : `You joined ${joined.name}.` });
    });

  const opened = (payload: string) => {
    const next = codeView(payload, false);
    if (next) go(next);
    else if (readPayload(payload)?.kind === "my-setlist") onSetlistCopy(payload);
    else if (readPayload(payload)?.kind === "guest") onGuestPass(payload);
    else setError("That isn't a band, gig or setlist code.");
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const made = await api<BandView>("/api/bands/create", { name: newName });
      setNewName("");
      onBand({ bandId: made.bandId });
    });
  };

  const backToList = (
    <button type="button" className="account-link" onClick={() => go({ name: "list" })}>
      Back
    </button>
  );
  const waiting = (words: string) => (
    <>
      {error ? null : <p className="account-note">{words}</p>}
      {backToList}
    </>
  );

  const screens: Record<SheetView["name"], () => { title: string; body: ReactNode }> = {
    list: () => ({
      title: "Bands",
      body: (
        <>
          {!bands ? (
            <p className="account-note">Loading…</p>
          ) : bands.length === 0 ? (
            <p className="account-note">No bands yet. Make one, or scan a bandmate's code.</p>
          ) : (
            <BandList
              bands={bands}
              className="friends-list bands-list"
              row={(item) => (
                <>
                  <span>
                    <span className="bands-list-name">
                      {item.name}
                      {item.created === true ? <CreatorStar /> : null}
                    </span>
                    <small>{bandCounts(item)}</small>
                  </span>
                  <button type="button" className="account-secondary" onClick={() => onBand({ bandId: item.bandId })}>
                    Open
                  </button>
                </>
              )}
            />
          )}
          <form className="account-form" onSubmit={create}>
            <label className="account-field" htmlFor={nameId}>
              New band
            </label>
            <input id={nameId} className="account-input" maxLength={40} placeholder="Band name" value={newName} onChange={(event) => setNewName(event.target.value)} />
            <button type="submit" className="account-secondary" disabled={busy || !newName.trim()}>
              Create band
            </button>
          </form>
          <button type="button" className="account-primary" onClick={() => go({ name: "scan" })}>
            Scan a code
          </button>
        </>
      ),
    }),
    "setlist-code": () => ({ title: "Setlist", body: waiting("Opening the setlist…") }),
    "gig-code": () => ({ title: "Gig", body: waiting("Opening the gig…") }),
    scan: () => ({
      title: "Scan a code",
      body: (
        <>
          <ScanCode onCode={opened} />
          {backToList}
        </>
      ),
    }),
    code: () => ({
      title: "Join a band",
      body: preview ? (
        <>
          <p className="codes-words">
            {preview.name} <small>Invited by {preview.invitedBy}</small>
          </p>
          <button type="button" className="account-primary" disabled={busy} onClick={() => view.name === "code" && join(view.code, preview)}>
            {preview.member ? "Open band" : "Join"}
          </button>
          {backToList}
        </>
      ) : (
        waiting("Checking the code…")
      ),
    }),
  };

  const screen = screens[view.name]();
  return (
    <div className="account-backdrop" style={{ "--keyboard": `${keyboard}px` } as CSSProperties} onClick={onClose}>
      <section ref={sheet} className="account-sheet bands-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} data-view={view.name} onClick={(event) => event.stopPropagation()}>
        <header className="account-top">
          <h2 id={titleId}>{screen.title}</h2>
          <button type="button" className="account-close" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        <Status notice="" error={error} />
        {screen.body}
      </section>
    </div>
  );
}

export function SignInToBands({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="bands-tab">
      <p className="bands-tab-note">Sign in to see your bands.</p>
      <button type="button" className="live-launch bands-tab-button" onClick={onSignIn}>
        Sign in
      </button>
    </div>
  );
}
