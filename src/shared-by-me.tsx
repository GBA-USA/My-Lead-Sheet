import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { CloseMark } from "./close-mark";
import { trapTab, useEscape, useKeyboardInset } from "./hooks";
import { ApiError, api } from "./sign-in-methods";
import "./shared-by-me.css";

type BandShare = { bandId: string; bandName: string; kind: "song" | "setlist"; id: string; title: string; sharedAt: number };
type FriendShare = { userId: string; name: string; shareId: string; title: string; sentAt: number };
type CodeShare = { shareId: string; name: string; createdAt: number };
type MineReply = { band: BandShare[]; friends: FriendShare[]; codes: CodeShare[]; skipped: number };
type ShareRow = { key: string; title: string; kindLabel: "Song" | "Setlist"; withName: string; at: number; stopPath: string; stopBody: object; isBand: boolean; isBandSetlist: boolean };

function toRows(reply: MineReply): ShareRow[] {
  const rows: ShareRow[] = [
    ...(reply.band ?? []).map((i): ShareRow => ({
      key: `band:${i.bandId}:${i.kind}:${i.id}`, title: i.title, kindLabel: i.kind === "setlist" ? "Setlist" : "Song", withName: i.bandName || "a band", at: i.sharedAt ?? 0,
      stopPath: i.kind === "song" ? "/api/bands/library/unshare-song" : "/api/bands/library/unshare-setlist",
      stopBody: i.kind === "song" ? { bandId: i.bandId, songId: i.id } : { bandId: i.bandId, setlistId: i.id }, isBand: true, isBandSetlist: i.kind === "setlist",
    })),
    ...(reply.friends ?? []).map((i): ShareRow => ({
      key: `friend:${i.userId}:${i.shareId}`, title: i.title, kindLabel: "Song", withName: i.name || "a friend", at: i.sentAt ?? 0,
      stopPath: "/api/chat/unsend-song", stopBody: { userId: i.userId, shareId: i.shareId }, isBand: false, isBandSetlist: false,
    })),
    ...(reply.codes ?? []).map((i): ShareRow => ({
      key: `code:${i.shareId}`, title: i.name, kindLabel: "Setlist", withName: "anyone who has the code", at: i.createdAt ?? 0,
      stopPath: "/api/chat/unsend-setlist", stopBody: { shareId: i.shareId }, isBand: false, isBandSetlist: false,
    })),
  ];
  return rows.sort((a, b) => b.at - a.at || a.title.localeCompare(b.title) || a.withName.localeCompare(b.withName) || a.key.localeCompare(b.key));
}

type Refusal = "signed-out" | "offline" | "not-yours" | "other";

function refusalOf(caught: unknown): Refusal {
  if (!(caught instanceof ApiError)) return "other";
  if (caught.status === 401) return "signed-out";
  if (caught.status === 0 || caught.status >= 500 || caught.reason === "offline") return "offline";
  if (caught.reason === "not-yours") return "not-yours";
  return "other";
}

const MESSAGES: Record<"load" | "stop", Record<Refusal, string>> = {
  load: {
    "signed-out": "You're signed out. Sign in and try again.",
    offline: "Can't reach the server. Check your connection and try again.",
    "not-yours": "Only the person who shared this can stop sharing it.",
    other: "Something went wrong. Try again.",
  },
  stop: {
    "signed-out": "You're signed out. Sign in and try again.",
    offline: "Couldn't stop sharing right now. Check your connection and try again.",
    "not-yours": "Only the person who shared this can stop sharing it.",
    other: "Couldn't stop sharing right now. Try again.",
  },
};

const errorWords = (caught: unknown, action: "load" | "stop") => MESSAGES[action][refusalOf(caught)];

/** Lists every band song, band setlist, friend song and copy code this account still shares, with Stop sharing behind a confirmation. */
export function SharedByMeSheet({ userId, onBandChanged, onClose }: { userId: string; onBandChanged?: () => void; onClose: () => void }) {
  const titleId = useId();
  const keyboard = useKeyboardInset();
  const sheetRef = useRef<HTMLElement>(null);
  const aliveRef = useRef(true);
  const seqRef = useRef(0);
  const [rows, setRows] = useState<ShareRow[]>([]);
  const [skipped, setSkipped] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [failedItem, setFailedItem] = useState<ShareRow | null>(null);
  const [loadTick, setLoadTick] = useState(0);

  const cancelConfirm = () => { setConfirmKey(null); setError(""); setFailedItem(null); };
  // Escape steps back one level: an open confirm cancels like its Cancel button, otherwise the sheet closes.
  useEscape(confirmKey && !busy ? cancelConfirm : onClose);
  useEffect(() => { sheetRef.current?.focus(); aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);

  useEffect(() => {
    let live = true;
    // A stop that starts while this load is out makes its reply older than the list: drop it and ask again.
    const seq = seqRef.current;
    const stale = () => {
      if (seqRef.current === seq) return false;
      setLoadTick((n) => n + 1);
      return true;
    };
    api<MineReply>("/api/shares/mine", {}).then(
      (reply) => {
        if (!live || stale()) return;
        setRows(toRows(reply));
        setSkipped(reply.skipped ?? 0);
        setReady(true);
        setError("");
      },
      (caught) => {
        if (!live || stale()) return;
        setError(errorWords(caught, "load"));
      },
    );
    return () => { live = false; };
  }, [userId, loadTick]);

  const retryLoad = () => { seqRef.current += 1; setError(""); setFailedItem(null); setReady(false); setLoadTick((n) => n + 1); };

  // A second tap that lands before `busy` paints the buttons disabled must not send a second stop.
  const stoppingRef = useRef(false);
  const stopItem = async (item: ShareRow) => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    const seq = (seqRef.current += 1);
    setBusy(true); setError(""); setFailedItem(null);
    try {
      await api(item.stopPath, item.stopBody);
      if (item.isBand) onBandChanged?.();
      if (!aliveRef.current) return;
      setRows((current) => current.filter((row) => row.key !== item.key));
      setConfirmKey(null);
      if (item.isBand && item.isBandSetlist) {
        api<MineReply>("/api/shares/mine", {}).then(
          (reply) => { if (aliveRef.current && seqRef.current === seq) { setRows(toRows(reply)); setSkipped(reply.skipped ?? 0); } },
          () => {},
        );
      }
    } catch (caught) {
      if (!aliveRef.current) return;
      setConfirmKey(null);
      setError(errorWords(caught, "stop"));
      setFailedItem(item);
    } finally {
      stoppingRef.current = false;
      if (aliveRef.current) setBusy(false);
    }
  };

  return createPortal(
    <div className="account-backdrop shared-by-me-backdrop" style={{ "--keyboard": `${keyboard}px` } as CSSProperties} onClick={onClose}>
      <section ref={sheetRef} tabIndex={-1} className="account-sheet shared-by-me-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} data-ready={ready} onClick={(e) => e.stopPropagation()} onKeyDown={trapTab}>
        <header className="account-top">
          <h2 id={titleId}>Shared by me</h2>
          <button type="button" className="account-close shared-by-me-close" aria-label="Close" onClick={onClose}><CloseMark /></button>
        </header>
        {error ? (
          <div className="shared-by-me-error">
            <p className="account-error" role="alert">{error}</p>
            <button type="button" className="account-secondary shared-by-me-retry" disabled={busy} onClick={() => (failedItem ? void stopItem(failedItem) : retryLoad())}>Try again</button>
          </div>
        ) : null}
        {!ready && !error ? <p className="account-note" role="status">Loading…</p> : null}
        {ready && skipped > 0 ? (
          <div className="shared-by-me-error">
            <p className="account-note" role="status">Some rooms couldn&apos;t be checked right now. Try again in a moment.</p>
            <button type="button" className="account-secondary shared-by-me-retry" disabled={busy} onClick={retryLoad}>Try again</button>
          </div>
        ) : null}
        {ready && rows.length === 0 && skipped === 0 ? <p className="account-note shared-by-me-empty" role="status">You share nothing yet.</p> : null}
        {rows.length > 0 ? (
          <ul className="shared-by-me-list">
            {rows.map((item) => {
              const asking = confirmKey === item.key;
              return (
                <li key={item.key} className="shared-by-me-row" data-title={item.title} data-with={item.withName}>
                  <div className="shared-by-me-row-main">
                    <div className="shared-by-me-info">
                      <span className="shared-by-me-title">{item.title}</span>
                      <span className="shared-by-me-meta"><span className="shared-by-me-kind">{item.kindLabel}</span>{" · "}<span className="shared-by-me-with">with {item.withName}</span></span>
                    </div>
                    {asking ? null : (
                      <button type="button" className="shared-by-me-stop" aria-label={`Stop sharing ${item.title} with ${item.withName}`} disabled={busy} onClick={() => { setError(""); setFailedItem(null); setConfirmKey(item.key); }}>
                        Stop sharing
                      </button>
                    )}
                  </div>
                  {asking ? (
                    <div className="shared-by-me-confirm">
                      <p className="shared-by-me-ask">Stop sharing {item.title} with {item.withName}?</p>
                      <div className="shared-by-me-confirm-actions">
                        <button type="button" className="shared-by-me-yes" disabled={busy} onClick={() => void stopItem(item)}>{busy ? "Stopping…" : "Yes, stop"}</button>
                        <button type="button" className="account-secondary shared-by-me-cancel" disabled={busy} onClick={cancelConfirm}>Cancel</button>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </div>,
    document.body,
  );
}
