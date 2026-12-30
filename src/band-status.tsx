import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { livePlayers, opensBandStatus, panelLine, statusRows, waitingPlayers, type Player, type PlayerStatus, type StatusRow } from "./band-status-model";
import type { GigStatus } from "./gig-plan-model";
import { useBottomBackdrop, useEscape } from "./hooks";
import "./band-status.css";

/**
 * A live gig's feed: who leads now, and the leader's statuses on the clock `now` reads. The gig's screen passes one
 * once this phone holds the Room's roster for the gig; without one a live gig draws `waitingPlayers`.
 */
export type LiveFeed = { leader: string; statuses: () => readonly PlayerStatus[]; now: () => number };

/** "Heard 2 s ago" counts up between pings, so a live strip reads its feed again every second. */
const TICK_MS = 1000;

const ROW_TONE: Record<StatusRow["tone"], string> = { steady: "band-status-row", amber: "band-status-row band-status-amber", grey: "band-status-row band-status-grey" };

/**
 * `note` is the line for a roster this phone can no longer refresh: its rows are kept and marked old, so no one is shown
 * Not connected because this phone lost the band.
 */
export function BandStatusPanel({ players, note = null, onClose }: { players: Player[]; note?: string | null; onClose: () => void }) {
  const titleId = useId();
  useEscape(onClose);
  const backdrop = useBottomBackdrop();
  const line = panelLine(players);

  return (
    <div {...backdrop} onClick={onClose}>
      <section className="bottom-sheet band-status-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <header className="bottom-sheet-top">
          <h2 id={titleId}>Band status</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        <ul className="band-status-rows">
          {statusRows(players).map((row) => (
            <li key={row.id} className={note ? `${ROW_TONE[row.tone]} band-status-old` : ROW_TONE[row.tone]}>
              <span className="band-status-name">{row.name}</span>
              {row.leader ? <span className="band-status-tag">Leader</span> : null}
              {row.you ? <span className="band-status-tag">You</span> : null}
              {row.routeText ? <span className="band-status-route">{row.routeText}</span> : null}
              {row.checkInWhy ? <span className="band-status-why">{row.checkInWhy}</span> : null}
              {row.bars === null ? null : (
                <span className="band-status-bars">
                  {row.barsText || (
                    <span className="band-status-bars-boxes" role="img" aria-label={`Sync: ${row.bars} of 4 bars`}>
                      {[0, 1, 2, 3].map((i) =>
                        i < (row.bars ?? 0) ? (
                          <span key={i} className="band-status-bar-filled">
                            ■
                          </span>
                        ) : (
                          <span key={i} className="band-status-bar-empty">
                            □
                          </span>
                        ),
                      )}
                    </span>
                  )}
                </span>
              )}
              <span className="band-status-downloaded">{row.downloaded}</span>
              {row.inTime ? <span className="band-status-in-time">{row.inTime}</span> : null}
              {row.heard ? <span className="band-status-heard">{row.heard}</span> : null}
            </li>
          ))}
        </ul>
        {note ? (
          <p className="account-note band-status-line" role="status">
            {note}
          </p>
        ) : null}
        {line ? <p className="account-note band-status-line">{line}</p> : null}
      </section>
    </div>
  );
}

function useTick(on: boolean) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setTick((tick) => tick + 1), TICK_MS);
    return () => clearInterval(timer);
  }, [on]);
}

/**
 * The Band status button for a gig in `status`. Before a gig goes live anyone in the band may open the panel. During
 * one, only the band's `admin` and the leader may (PLAN.md 6), so anyone else sees nothing. The leader is the feed's
 * when `live` feeds it, else the gig's. With no feed the panel still opens for them and shows the waiting line. A
 * feed on a gig that is not live is not read. Losing the lead shuts an open panel, and getting it back does not
 * reopen it. When any player's row is amber, the button carries the amber mark (`--band-status-amber-mark`). The
 * panel mounts on `.app`, because `.scroll` is its own stacking context under the shell header.
 */
export function BandStatusDoor({ players, status, admin, live, note = null }: { players: Player[]; status: GigStatus; admin: boolean; live?: LiveFeed; note?: string | null }) {
  const [sheetHost, setSheetHost] = useState<Element | null>(null);
  const feed = status === "live" ? live : undefined;
  const me = players.find((p) => p.you)?.id;
  const opens = opensBandStatus(status, me, { admin, leader: feed?.leader ?? players.find((p) => p.leader)?.id });
  useTick(!!feed && opens && players.length > 0);
  if ((!opens || players.length === 0) && sheetHost) setSheetHost(null);
  if (players.length === 0 || !opens) return null;

  const shown = feed ? livePlayers(players, feed.leader, feed.statuses(), feed.now()) : status === "live" ? waitingPlayers(players) : players;
  const amber = statusRows(shown).some((row) => row.tone === "amber");

  return (
    <>
      <button
        type="button"
        className={amber ? "account-secondary band-status-door band-status-door-amber" : "account-secondary band-status-door"}
        onClick={(event) => setSheetHost(event.currentTarget.closest(".app") ?? document.body)}
      >
        Band status
      </button>
      {sheetHost ? createPortal(<BandStatusPanel players={shown} note={feed ? note : null} onClose={() => setSheetHost(null)} />, sheetHost) : null}
    </>
  );
}
