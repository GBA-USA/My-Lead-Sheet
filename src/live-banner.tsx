import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { message, unreachable } from "./bands-sheet";
import { requestLive } from "./gig-live";
import type { StripKey } from "./gig-live-model";
import type { GigList, GigPlan, GigView } from "./gig-plan-model";
import { letIn, useGigScreens, type LineupAsk } from "./gig-view";
import { isGuestId } from "./guest-phone";
import { shared, useGigRefresh } from "./hooks";
import { parseHash } from "./route";
import { ApiError } from "./sign-in-methods";
import { read } from "./within";
import "./live-banner.css";

const WORDS = {
  region: "Live now",
  live: (name: string) => `${name} is live`,
  playing: "You're on tonight's lineup.",
  join: "Live",
  noSignal: "No signal. Joining needs a connection.",
  tryAgain: "Try again",
};

export type LiveSession = { gig: GigPlan; playing: boolean };

/** The band's sessions `me` may join or ask into, the ones they play first. With a setlist, only that setlist's. A guest gets none. */
export function liveSessions(gigs: readonly GigView[] | null, me: string, setlistId?: string): LiveSession[] {
  if (isGuestId(me)) return [];
  return (gigs ?? [])
    .filter(({ gig }) => gig.status === "live" && (setlistId === undefined || gig.setlistId === setlistId))
    .map(({ gig }) => ({ gig, playing: gig.lineup.includes(me) }))
    .sort((a, b) => Number(b.playing) - Number(a.playing));
}

const watchOnline = (listener: () => void) => {
  addEventListener("online", listener);
  addEventListener("offline", listener);
  return () => {
    removeEventListener("online", listener);
    removeEventListener("offline", listener);
  };
};
const onlineNow = () => navigator.onLine !== false;

/** What the strip says while this phone is in no session. Under every other key it is in one, or on its way in. */
const NOT_IN = new Set<string>(["join", "start", "ended", "off-lineup"] satisfies StripKey[]);
/** The strip is the one place outside `useLiveGig` that shows whether this phone is in a session. */
const stripNow = () => document.querySelector<HTMLElement>(".gig-strip")?.dataset.strip ?? null;
const watchStrip = (listener: () => void) => {
  const watcher = new MutationObserver(listener);
  watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-strip"] });
  return () => watcher.disconnect();
};

type Who = { me: string; bandId: string };
/** The gig list a screen already holds, null until it is read, and how to read it again. `reload` rejects when it can't. */
type Held = { gigs: GigView[] | null; reload: () => Promise<void> };
/** A band setlist to show the sessions of. `live` is kept at the one this player is on the lineup of, for a tap on one of its songs. */
type OnSetlist = { setlistId: string; live: RefObject<GigPlan | null> };
/** On the band page, the page's own list. On a band setlist, the setlist. */
export type LiveBannerProps = Who & (Held | OnSetlist);

/** The list the band page holds while it is on screen, so a setlist open inside it reads that one and asks for none. */
const pageList = shared<(Who & Pick<Held, "gigs">) | null>(null);

/** The strip and the header's Live find a session as soon as a list here shows this player in it, not at their next look. */
function useLetIn(sessions: LiveSession[]) {
  const mine = sessions.flatMap(({ gig, playing }) => (playing ? [gig.gigId] : [])).join();
  useEffect(() => {
    if (mine) letIn();
  }, [mine]);
}

/** Live, the way in for a player on a live session's lineup, and the ask for a member who isn't. Nothing once this phone is in a session. */
export default function LiveBanner(props: LiveBannerProps) {
  if ("setlistId" in props) return <SetlistBanner key={`${props.me}/${props.bandId}/${props.setlistId}`} {...props} />;
  return <PageBanner {...props} />;
}

function PageBanner({ me, bandId, gigs, reload }: Who & Held) {
  const sessions = liveSessions(gigs, me);
  useLetIn(sessions);
  useLayoutEffect(() => {
    pageList.set({ me, bandId, gigs });
    return () => pageList.set(null);
  }, [me, bandId, gigs]);
  return sessions.length > 0 ? <Sessions me={me} bandId={bandId} gigs={gigs} sessions={sessions} reload={reload} /> : null;
}

/**
 * A band setlist's own sessions. Inside the band page it draws nothing, since the page's banner is right above it.
 * Under Shared with me no screen holds the band's gigs, so it reads them itself.
 */
function SetlistBanner({ me, bandId, setlistId, live }: Who & OnSetlist) {
  const [own, setGigs] = useState<GigView[] | null>(null);
  const page = pageList.use();
  const covered = parseHash(window.location.hash).name === "band";
  const load = async () => setGigs((await read<GigList>("/api/bands/gig/list", { bandId })).gigs);
  useGigRefresh(
    covered
      ? null
      : (alive) =>
          void load().catch((error: unknown) => {
            // Refused, as a removed member is: what it held is not theirs to see any more.
            if (alive() && !unreachable(error)) setGigs(null);
          }),
    [covered],
  );
  const gigs = covered ? (page?.me === me && page.bandId === bandId ? page.gigs : null) : own;
  const sessions = liveSessions(gigs, me, setlistId);
  const mine = sessions.find(({ playing }) => playing)?.gig ?? null;
  useLetIn(covered ? [] : sessions);
  useLayoutEffect(() => {
    live.current = mine;
    return () => void (live.current = null);
  }, [live, mine]);
  return !covered && sessions.length > 0 ? <Sessions me={me} bandId={bandId} gigs={gigs} sessions={sessions} reload={load} /> : null;
}

function Sessions({ me, bandId, gigs, sessions, reload }: Who & Held & { sessions: LiveSession[] }) {
  const online = useSyncExternalStore(watchOnline, onlineNow);
  const strip = useSyncExternalStore(watchStrip, stripNow);
  // The list read before a session ended still calls it live, so it offers nothing once the strip says it ended.
  const [seen, setSeen] = useState({ strip, stale: null as GigView[] | null });
  if (seen.strip !== strip) setSeen({ strip, stale: strip === "ended" ? gigs : seen.stale });
  const [retry, setRetry] = useState<{ gigs: GigView[] | null; error: unknown } | null>(null);
  const [trying, setTrying] = useState(false);

  if ((strip !== null && !NOT_IN.has(strip)) || seen.stale === gigs) return null;

  const failed = retry?.gigs === gigs ? retry.error : null;
  const noSignal = !online || unreachable(failed);
  const again = () => {
    setTrying(true);
    reload()
      .catch((error: unknown) => setRetry({ gigs, error }))
      .finally(() => setTrying(false));
  };
  return (
    <section className="live-banner" aria-label={WORDS.region}>
      {sessions.map(({ gig, playing }) => (
        <div key={`${me}/${gig.gigId}`} className="live-banner-session" data-live-gig={gig.gigId} data-live={playing ? "join" : "ask"}>
          <strong>{WORDS.live(gig.name)}</strong>
          {playing ? (
            <div className="live-banner-row">
              <p>{WORDS.playing}</p>
              <button type="button" className="account-primary" disabled={noSignal} onClick={() => requestLive(gig)}>
                {WORDS.join}
              </button>
            </div>
          ) : (
            <Ask me={me} bandId={bandId} gigId={gig.gigId} off={noSignal} reload={reload} />
          )}
        </div>
      ))}
      {noSignal || failed ? (
        <div className="live-banner-row">
          <p role="status">{noSignal ? WORDS.noSignal : message(failed)}</p>
          <button type="button" className="account-secondary" disabled={trying} onClick={again}>
            {WORDS.tryAgain}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function Ask({ me, bandId, gigId, off, reload }: { me: string; bandId: string; gigId: string; off: boolean; reload: () => Promise<void> }) {
  const { screens } = useGigScreens(true);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = (path: string) => read<GigView & { asks?: LineupAsk[] }>(path, { bandId, gigId });
  const waiting = (view: { asks?: LineupAsk[] }) => !!view.asks?.some((ask) => ask.userId === me);

  // An ask sent before a reload, or from another phone, is still waiting.
  useEffect(() => {
    let live = true;
    send("/api/bands/gig/open").then(
      (view) => live && waiting(view) && setAsked(true),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);

  const ask = async () => {
    setBusy(true);
    setError("");
    try {
      if (waiting(await send("/api/bands/gig/ask"))) setAsked(true);
      // Let in, or the session is over: the list says which.
      else await reload();
    } catch (caught) {
      if (caught instanceof ApiError && caught.reason === "gig-ended") await reload().catch(() => {});
      else setError(message(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div aria-live="polite">
      {screens ? <screens.LateAsk asked={asked} off={off || busy} onAsk={() => void ask()} /> : null}
      {error ? <p className="live-banner-error">{error}</p> : null}
    </div>
  );
}
