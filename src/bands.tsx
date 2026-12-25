import { useEffect, useState } from "react";
import { OFFLINE, type BandSummary } from "./bands-model";
import { bandCounts, CreatorLegend, CreatorStar, hasCreatedBand, listed, message, SignInToBands, Status } from "./bands-sheet";
import { bandHref } from "./route";
import { ApiError, api } from "./sign-in-methods";
import "./friends.css";

// The band screens live one file each; App imports them from here.
export { BandPage } from "./band-page";
export { BandsSheet, type BandLanding } from "./bands-sheet";
export { PlanGigScreen } from "./plan-gig";

const BANDS_REFRESH_MS = 10_000;

/**
 * The Bands tab: the player's bands, each opening its band page, and + New band for the sheet. The list keeps up with
 * bands joined or left on another phone while it is on screen. A refresh that fails keeps the list it has. `kept`
 * (the session ended, no signal) asks the server nothing and says it can't reach it.
 */
export function BandsTab({ me, kept, notice, onNew, onSignIn, onSignedOut }: { me: string | null; kept: boolean; notice: string; onNew: () => void; onSignIn: () => void; onSignedOut: () => void }) {
  const [bands, setBands] = useState<BandSummary[] | null>(null);
  const [error, setError] = useState("");
  const load = (quiet = false) => {
    if (!quiet) setError("");
    api<{ bands: BandSummary[] }>("/api/bands").then(
      (reply) => {
        setError("");
        setBands(listed(reply.bands));
      },
      (caught) => (caught instanceof ApiError && caught.status === 401 ? onSignedOut() : quiet || setError(message(caught))),
    );
  };
  useEffect(() => {
    setBands(null);
    if (!me) return;
    load();
    const refresh = () => document.visibilityState === "visible" && load(true);
    const timer = setInterval(refresh, BANDS_REFRESH_MS);
    addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [me]);

  if (kept)
    return (
      <div className="bands-tab">
        <p className="bands-tab-note" role="alert">
          {OFFLINE}
        </p>
      </div>
    );
  if (!me) return <SignInToBands onSignIn={onSignIn} />;
  return (
    <div className="bands-tab">
      <Status notice={notice} error="" />
      {error ? (
        <>
          <p className="bands-tab-note" role="alert">
            {error}
          </p>
          <button type="button" className="live-launch bands-tab-button" onClick={() => load()}>
            Try again
          </button>
        </>
      ) : !bands ? (
        <p className="bands-tab-note">Loading…</p>
      ) : bands.length === 0 ? (
        <p className="bands-tab-note">No bands yet. Make one, or scan a bandmate's code.</p>
      ) : (
        <>
          {hasCreatedBand(bands) ? <CreatorLegend /> : null}
          <ul className="song-list">
            {bands.map((band) => (
              <li key={band.bandId}>
                <button type="button" className="song-row" onClick={() => (window.location.hash = bandHref(band.bandId))}>
                  <span className="bands-title-row">
                    <span className="song-title">{band.name}</span>
                    {band.created === true ? <CreatorStar /> : null}
                  </span>
                  <span className="song-artist">{bandCounts(band)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="live-launch bands-tab-button" onClick={onNew}>
        + New band
      </button>
    </div>
  );
}
