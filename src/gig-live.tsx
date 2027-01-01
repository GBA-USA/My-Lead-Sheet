/** The live gig on screen: the strip, its Live button and the click question, and the hooks App runs for the gig sheet. */
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties } from "react";
import type { LocalMs } from "./band-time";
import type { BandView } from "./bands-model";
import type { ChatEntry } from "./chat-model";
import { BUILD_ID, reloadOntoPublished } from "./app-build";
import { CheckInWarning, rosterStore, UpdatePrompt, VersionCheck, type UpdatePromptState } from "./gig-check-in";
import { asRoster, type UpdateNow } from "./gig-check-in-model";
import { atPassEnd, downloadPack, packToShow, type GigPack } from "./gig-pack";
import { todayOf, type GigList, type GigPlan } from "./gig-plan-model";
import { useGigPosition, type GigPosition } from "./gig-position";
import { clickWaits, latest, position as positionAt, semitonesOf, type SongKeys } from "./gig-state";
import { asLineupAsks, useAdmitted, useGigPack, useGigScreens, type LineupAsk } from "./gig-view";
import {
  CLICK_ANSWERS,
  CLICK_QUESTION,
  answerClick,
  asksClick,
  bandStep,
  gridAt,
  holdScreen,
  liveGig,
  moveScroll,
  stripOf,
  unreadOnStage,
  walkInStrip,
  type ClickAnswer,
  type LiveGig,
  type OpBody,
  type Strip,
  type StripPhase,
} from "./gig-live-model";
import { bandSongRef } from "./band-library-model";
import { askPass, enterWalkIn, isGuestId, isWalkInPack, markWalkIn, walkInMark, walkOut, type WalkIn } from "./guest-phone";
import { roomLine, type RoomLine } from "./links/server-link";
import { initialMetronomeBpm, type MetronomePrefs } from "./metronome";
import { followBand, stopMetronome } from "./metronome-audio";
import { shareBandClick, type MetronomeState } from "./metronome-view";
import type { PersonalDefaults } from "./personal-settings-model";
import { heldFor } from "./phone-db";
import { ownPace, shared, showSpeed, shownRate, useBandScroll } from "./hooks";
import { gigHref, parseHash, type Route } from "./route";
import { CHOICE_ROUTES } from "./routes";
import { scrollMotion, type Motion } from "./scroll-timing";
import { shareKey } from "./shared-key";
import { ApiError, api } from "./sign-in-methods";
import type { GigSheet } from "./song-version";
import { savePersonal } from "./storage";
import { FREE_STUN } from "./sync-history";
import type { Song } from "./types";
import { read } from "./within";

/** How often a signed-in phone asks whether one of its gigs is live. */
const LIVE_POLL_MS = 30_000;
/** A change that moves the band needs a half-second hold (PLAN.md 8.3 rule 1). */
const HOLD_MS = 500;
/** How often a walk-in's phone that is not in the set asks again. */
const WALK_IN_ASK_MS = 5_000;
const PACK_FAILED = "Can't get the setlist now · try again on Wi-Fi";
const SCREEN_MAY_SLEEP = "Your screen may sleep";

/** What the live gig reaches outside this phone. Each has the app's own by default; a check swaps in stand-ins. */
export type LiveDeps = {
  gigs(): Promise<GigPlan[]>;
  pack(me: string, gig: GigPlan): Promise<GigPack>;
  room(bandId: string): RoomLine;
  names(gig: GigPlan): Promise<Record<string, string>>;
  admins(bandId: string): Promise<string[]>;
  screenOn(): Promise<(() => void) | null>;
};

const roomUrl = (bandId: string) => `${location.origin.replace(/^http/, "ws")}/api/rooms/${bandId}`;
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const bandOf = (bandId: string) => api<BandView>("/api/bands/open", { bandId });
/** A guest is shown no members list, only the lineup by first name, which the gig itself gives them. */
const guestNames = (gig: GigPlan) => api<{ names?: Record<string, string> }>("/api/bands/gig/open", { bandId: gig.bandId, gigId: gig.gigId }).then((view) => view.names ?? {});

const APP_DEPS: LiveDeps = {
  gigs: () => api<{ gigs: GigPlan[] }>("/api/bands/gig/live", {}).then((reply) => reply.gigs),
  async pack(me, gig) {
    const held = heldFor(me) ? await packToShow(gig.bandId, gig.gigId).catch(() => null) : null;
    return held ?? downloadPack(me, gig.bandId, gig.gigId);
  },
  room: (bandId) => roomLine(roomUrl(bandId), { build: BUILD_ID }),
  names: (gig) =>
    bandOf(gig.bandId).then(
      (band) => Object.fromEntries(band.members.map((member) => [member.userId, firstName(member.name)])),
      (error) => (error instanceof ApiError && error.reason === "guest" ? guestNames(gig) : Promise.reject(error)),
    ),
  admins: (bandId) => bandOf(bandId).then((band) => band.members.filter((member) => member.role === "admin").map((member) => member.userId)),
  screenOn: holdScreen,
};

/** The band, and the gig on a gig's screen, when this phone shows a band's page or a gig's screen. */
function bandOnScreen(hash: string): { bandId: string; gigId: string | null } | null {
  const route = parseHash(hash);
  if (route.name === "band") return { bandId: route.bandId, gigId: null };
  if (route.name === "gig") return { bandId: route.bandId, gigId: route.gigId };
  return null;
}

/** The gig to watch: the one on screen, or on the band's page the live one, else tonight's, and only one this player is on the lineup of. */
function watchedGig(list: GigList, me: string, gigId: string | null): GigPlan | null {
  const mine = list.gigs.map((view) => view.gig).filter((gig) => gig.status !== "ended" && gig.lineup.includes(me));
  if (gigId) return mine.find((gig) => gig.gigId === gigId) ?? null;
  return mine.find((gig) => gig.status === "live") ?? mine.find((gig) => gig.date === todayOf(new Date())) ?? null;
}

type Joining = { gig: GigPlan; step: "getting" | "asking" | "failed"; pack: GigPack | null; starting: boolean };
/** `began` is true on the phone that starts the gig, which has no leader's song to wait for. */
type Joined = { gig: GigPlan; pack: GigPack; room: RoomLine; session: LiveGig; starting: boolean; began: boolean };
/** A live session this account may enter. `joined` is true for the one this phone is in. */
export type OpenSession = { gig: GigPlan; joined: boolean };

export type Live = {
  /** The account this phone's gig belongs to. */
  me: string | null;
  /** The gig the strip is about: the one this phone follows, or one it may join or start. */
  gig: GigPlan | null;
  strip: Strip | null;
  sleepy: boolean;
  error: string | null;
  asking: boolean;
  /** The live sessions this account may enter, the one this phone is in first. Closing the strip leaves them here. */
  sessions: OpenSession[];
  /** The gig this phone follows or leads, with its pack and its live session. */
  joined: { gig: GigPlan; pack: GigPack; session: LiveGig } | null;
  names: Record<string, string>;
  join(): void;
  start(): void;
  answer(choice: ClickAnswer): void;
  dismiss(): void;
  /** Closes this phone's session and no one else's. The gig is offered again, and this phone joins it only by a tap. */
  leave(): void;
  tap(body: OpBody): void;
  askToLead(): void;
  /** The leader's ask to update, on this phone's strip, until the player taps Not now or the page reloads. */
  update: UpdatePromptState | null;
  /** The player's tap: the prompt waits for the new version, then the page reloads onto it or the prompt says why not. */
  updateNow(): void;
  /** Closes the prompt and calls off a reload still waiting. */
  notNow(): void;
  /** The leader's Update now. False when the room line is down, so nothing was sent. */
  askUpdate(): boolean;
  /** The Room turned the last Update now down: this phone is not leading now. */
  updateRefused: boolean;
  /** Members asking to join tonight's lineup. The Room tells only the player leading and the band's admins. */
  lineupAsks?: LineupAsk[];
  /**
   * What the gig's screen waits for before it may show a song: "answer" while the phone does not know yet whether the
   * gig is live, "song" while it is going back into a live gig and the leader's song has not arrived. Null when it knows.
   */
  waitingFor(gigId: string): Waiting | null;
  /** Whether the server has said that this gig is not live, or not live for this player. False until it answers. */
  isOver(gigId: string): boolean;
};
type Waiting = "answer" | "song";

type Args = {
  me: string | null;
  /** False on a screen that must not ask which gigs are live. Only the session this phone is in is known there. */
  poll?: boolean;
  /** The planned gig on screen with this phone's pack, so its leader can start it. */
  stage?: { gig: GigPlan; pack: GigPack } | null;
  metronome: { setPrefs(patch: Partial<MetronomePrefs>): void };
  personal: PersonalDefaults;
  onPersonal(next: PersonalDefaults): void;
  /** Opens the gig's sheet once this phone has joined. */
  onOpen?(gig: GigPlan): void;
  /** The set this phone walked into by a setlist's code. It goes in by itself, and only this set. */
  walkIn?: WalkIn | null;
  deps?: Partial<LiveDeps>;
};

let takeIn: ((gig: GigPlan) => void) | null = null;
/**
 * Takes this phone into a session that is live, from a sheet anywhere in the page: its leader right after `gig/go-live`,
 * or a player on its lineup who joins. The server holds the live state from the start, so both follow the same way in.
 */
export const requestLive = (gig: GigPlan) => takeIn?.(gig);

let mayOpen: ((gig: GigPlan) => boolean) | null = null;
/**
 * A song, or Live, tapped in a band setlist. `gig` is the live session on that setlist that this player is on the lineup of, or null.
 * It opens there on the band's song, and never moves the band. With none, no signal, or one this phone left, closed or
 * could not get into, and while it is in another session, `solo` runs instead.
 */
export const openLive = (gig: GigPlan | null, solo: () => void) => (gig && mayOpen?.(gig) ? requestLive(gig) : solo());

/** The live gig on this phone's stage, as the stage menu reads it. App hands the bar only an account's session, so a guest's comes from here. */
export type StageLive = { gig: GigPlan; session: LiveGig; me: string; names: Record<string, string>; asks: LineupAsk[]; leave(): void };
const stageLive = shared<StageLive | null>(null);
export const useStageLive = stageLive.use;

const NO_ASKS: LineupAsk[] = [];

/**
 * The live gig for this phone (PLAN.md 8.2): which of its gigs is live, joining one, the click question once per account,
 * and the session that follows the leader. Screen on is held while joined. App reads the session for the sheet, the
 * click and the scroll; the strip reads it every frame for its words and its hand-off flash.
 */
export function useLiveGig({ me, poll = true, stage = null, metronome, personal, onPersonal, onOpen, walkIn = null, deps }: Args): Live {
  const use = useMemo(() => ({ ...APP_DEPS, ...deps }), [deps]);
  const [gigs, setGigs] = useState<GigPlan[] | null>(null);
  const [joining, setJoining] = useState<Joining | null>(null);
  const [joined, setJoined] = useState<Joined | null>(null);
  const [ended, setEnded] = useState<GigPlan | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [sleepy, setSleepy] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>([]);
  /** The gigs this player left while they went on: still offered, never joined without a tap. */
  const [left, setLeft] = useState<string[]>([]);
  /** The gigs this phone saw end. An answer asked for before that may still list one as live. */
  const [overs, setOvers] = useState<string[]>([]);
  // The gigs one account was offered, closed or saw end are its own: the next account on a shared phone starts with none.
  const [owner, setOwner] = useState(me);
  if (owner !== me) {
    setOwner(me);
    setGigs(null);
    setDismissed([]);
    setLeft([]);
    setOvers([]);
    setEnded(null);
  }
  const [version, changed] = useReducer((n: number) => n + 1, 0);
  const [, setFrame] = useState("");
  const release = useRef<(() => void) | null>(null);
  /** The server has yet to say which gigs are live, or that it can't. `gigs` keeps its last answer meanwhile, so Live stays on the strip. */
  const [pending, setPending] = useState(true);
  const admitted = useAdmitted();
  const joinedGig = useRef<string | null>(null);
  joinedGig.current = joined?.gig.gigId ?? null;

  useEffect(() => {
    setPending(true);
    if (!me || !poll) return;
    let live = true;
    const answered = (list: GigPlan[] | null) => {
      if (!live) return;
      if (list) setGigs(list);
      setPending(false);
    };
    const load = () => void use.gigs().then(answered, () => answered(null));
    load();
    const timer = setInterval(load, LIVE_POLL_MS);
    const onShow = () => document.visibilityState === "visible" && load();
    // Leaving the joined gig's screens, as End does on its way to the band page, asks again now, not at the next poll.
    const onMove = () => joinedGig.current !== null && bandOnScreen(window.location.hash)?.gigId !== joinedGig.current && load();
    document.addEventListener("visibilitychange", onShow);
    window.addEventListener("hashchange", onMove);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onShow);
      window.removeEventListener("hashchange", onMove);
    };
  }, [me, poll, use, admitted]);

  /** Counts the ways into a session asked for, so one still ending the last session or getting its setlist is dropped by a newer one or by another account. */
  const taking = useRef(0);

  // A session belongs to the account that joined it: signing out or switching accounts leaves the gig.
  useEffect(
    () => () => {
      taking.current++;
      leave();
    },
    [me],
  );

  useEffect(() => {
    if (!joined) return;
    let live = true;
    const acquire = () =>
      void use.screenOn().then((done) => {
        if (!live) return done?.();
        release.current?.();
        release.current = done;
        setSleepy(done === null);
      });
    acquire();
    const onShow = () => document.visibilityState === "visible" && acquire();
    document.addEventListener("visibilitychange", onShow);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", onShow);
      release.current?.();
      release.current = null;
      setSleepy(false);
    };
  }, [joined, use]);

  const session = joined?.session ?? null;
  const state = session?.view().state ?? null;
  const listed = joined ? gigs?.find((gig) => gig.gigId === joined.gig.gigId) : undefined;
  const over = !!joined && (state?.status === "ended" || listed?.status === "ended");

  useEffect(() => {
    if (!over || !joined) return;
    if (isWalkInPack(joined.pack)) return void closeWalk(joined.gig, true);
    setEnded(joined.gig);
    setOvers((ids) => [...ids, joined.gig.gigId]);
    leave();
  }, [over]);

  // A guest pass's gig is left the moment the pass ends, so its charts, its screen-on and its room go with it.
  useEffect(() => atPassEnd(joined?.pack, () => (joined && isWalkInPack(joined.pack) ? void closeWalk(joined.gig, true) : leave())), [joined]);

  // A walk-in has one way in, after the join and after a reload: ask the server for the gig, then follow it.
  const inside = !!joined || (!!joining && joining.step !== "failed");
  const walkKey = walkIn ? `${walkIn.bandId}/${walkIn.gigId}` : "";
  /** The set is being closed on this phone, so nothing may go back into it meanwhile. */
  const closing = useRef(false);
  /** The next ask goes at once. One after a failed or closed session waits its turn, so a phone let go at each try does not loop. */
  const atOnce = useRef(true);
  const [answered, setAnswered] = useState(true);
  useEffect(() => {
    closing.current = false;
    atOnce.current = true;
    setAnswered(true);
  }, [walkKey, me]);
  useEffect(() => {
    if (!walkIn || !me || inside) return;
    let live = true;
    let asking = false;
    const ask = async () => {
      if (asking || closing.current || document.visibilityState !== "visible") return;
      asking = true;
      const found = await askPass(me, walkIn);
      asking = false;
      if (!live || closing.current) return;
      if (typeof found === "string") return leaveSet(walkIn, found);
      setAnswered(found !== null);
      if (found) void begin(found, null, false);
    };
    if (atOnce.current) void ask();
    atOnce.current = false;
    const timer = setInterval(ask, WALK_IN_ASK_MS);
    window.addEventListener("online", ask);
    document.addEventListener("visibilitychange", ask);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("online", ask);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [walkKey, me, inside]);

  function leaveSet(set: WalkIn, why: Parameters<typeof walkOut>[1]) {
    closing.current = true;
    leave();
    walkOut(set, why);
  }

  /** The set let this phone go. `over` is when that alone says the set is over for it; otherwise the phone goes back in if the server still takes it. */
  async function closeWalk(set: WalkIn, over: boolean) {
    if (!me || closing.current) return;
    closing.current = true;
    const turn = ++taking.current;
    leave();
    const found = await askPass(me, set);
    if (taking.current !== turn) return;
    if (found === "removed" || found === "over" || over) return leaveSet(set, found === "removed" ? "removed" : "over");
    closing.current = false;
  }

  const letGo = !!joined && isWalkInPack(joined.pack) && !!session?.view().offLineup;
  useEffect(() => {
    if (letGo && joined) void closeWalk(joined.gig, false);
  }, [letGo]);
  // A set that ended while this phone was on its way in has the room refuse the socket, and the line stops there.
  useEffect(() => {
    if (!joined || !isWalkInPack(joined.pack)) return;
    const { gig, room } = joined;
    return room.listen(() => {
      if (room.state === "refused") void closeWalk(gig, false);
    });
  }, [joined]);

  // The planned leader starts the gig once the room has named this phone the leader.
  useEffect(() => {
    if (!joined?.starting || !session) return;
    const view = session.view();
    if (!view.leading || view.state) return;
    joined.starting = false;
    use.admins(joined.gig.bandId).then(
      (admins) =>
        session.start({
          order: joined.pack.songs.map((song) => song.songId),
          admin: admins.includes(joined.gig.leader) ? joined.gig.leader : (admins[0] ?? joined.gig.leader),
          backup: joined.gig.backup,
          lineup: joined.gig.lineup,
          route: joined.gig.route,
          scrollAlong: joined.pack.scrollWithLeader,
          keys: joined.pack.keys,
        }),
      () => (joined.starting = true),
    );
  });

  function leave() {
    setJoined((current) => {
      current?.session.close();
      current?.room.close();
      return null;
    });
    setJoining(null);
  }

  /** Follows the gig. `watched` is the room line a join without a tap already holds: it is kept, and the screen stays where it is. */
  function follow(gig: GigPlan, pack: GigPack, starting: boolean, watched: RoomLine | null = null) {
    if (!me) return watched?.close();
    const room = watched ?? use.room(gig.bandId);
    const session = withSongTempos(liveGig({ me, gigId: gig.gigId, room, stun: FREE_STUN, rows: CHOICE_ROUTES[gig.route], onChange: changed }), pack);
    setJoining(null);
    setEnded(null);
    setJoined({ gig, pack, room, session, starting, began: starting });
    use.names(gig).then(setNames, () => {});
    if (!watched) onOpen?.(gig);
  }

  async function begin(gig: GigPlan, held: GigPack | null, starting: boolean, watched: RoomLine | null = null) {
    if (!me) return watched?.close();
    const turn = ++taking.current;
    setLeft((ids) => ids.filter((id) => id !== gig.gigId));
    setJoining({ gig, step: "getting", pack: null, starting });
    try {
      const pack = held ?? (await use.pack(me, gig));
      if (taking.current !== turn) return watched?.close();
      if (asksClick(personal) && !isWalkInPack(pack)) {
        watched?.close();
        setJoining({ gig, step: "asking", pack, starting });
      } else follow(gig, pack, starting, watched);
    } catch {
      watched?.close();
      if (taking.current === turn) setJoining({ gig, step: "failed", pack: null, starting });
    }
  }

  useEffect(() => {
    takeIn = async (gig) => {
      if (joined?.gig.gigId === gig.gigId) return onOpen?.(gig);
      const turn = ++taking.current;
      // A live session this phone leads ends for everyone before the phone goes, or its players would follow nobody.
      if (joined?.session.view().state?.leader === me) {
        const { bandId, gigId } = joined.gig;
        // The band page must not take the phone into the new one by itself while the old one ends.
        setLeft((ids) => [...ids, gig.gigId]);
        const failed = await read("/api/bands/gig/end", { bandId, gigId }).then(() => null, (error: ApiError) => error);
        if (taking.current !== turn) return;
        // 403 and 404: someone else leads it now, or this phone is out of the band. After any other failure it leads on.
        if (failed && ![403, 404].includes(failed.status) && joinedGig.current === gigId) return setJoining({ gig, step: "failed", pack: null, starting: false });
      }
      leave();
      void begin(gig, null, false);
    };
    mayOpen = ({ gigId }) => {
      if (!navigator.onLine) return false;
      if (joined) return joined.gig.gigId === gigId && !over && !session?.view().offLineup;
      return !(joining?.step === "failed" && joining.gig.gigId === gigId) && ![...dismissed, ...left, ...overs].includes(gigId);
    };
    return () => {
      takeIn = mayOpen = null;
    };
  });

  // Joining without a tap: a player who answered the click question on an earlier gig, with this band's page or the
  // gig's screen open, watches the gig in the room, and follows it the moment it is live, staying on that screen.
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const moved = () => setHash(window.location.hash);
    window.addEventListener("hashchange", moved);
    return () => window.removeEventListener("hashchange", moved);
  }, []);
  const onScreen = me && !walkIn && !joined && !joining && !asksClick(personal) ? bandOnScreen(hash) : null;
  const watchKey = onScreen ? `${onScreen.bandId}/${onScreen.gigId ?? ""}` : "";
  const dismissedNow = useRef(dismissed);
  dismissedNow.current = [...dismissed, ...left];
  useEffect(() => {
    if (!onScreen || !me) return;
    let alive = true;
    let line: RoomLine | null = null;
    let stop = () => {};
    api<GigList>("/api/bands/gig/list", { bandId: onScreen.bandId }).then(
      (list) => {
        const gig = alive ? watchedGig(list, me, onScreen.gigId) : null;
        if (!gig || dismissedNow.current.includes(gig.gigId)) return;
        const room = use.room(gig.bandId);
        line = room;
        const ask = () => room.send({ kind: "gig-state", gigId: gig.gigId });
        stop = room.listen((message) => {
          if (message.kind === "hello") return void ask();
          const state = message.kind === "gig-state" ? (message.state as { gigId?: unknown; status?: unknown } | null) : null;
          if (state?.gigId !== gig.gigId || state.status !== "live" || dismissedNow.current.includes(gig.gigId)) return;
          stop();
          line = null;
          void begin(gig, null, false, room);
        });
        if (room.state === "open") ask();
      },
      () => {},
    );
    return () => {
      alive = false;
      stop();
      line?.close();
    };
  }, [watchKey, me, use, admitted]);

  // The Room's roster reaches only the phones of the player leading now and the band's admins. Asked once on joining and
  // again whenever the line comes back; kept while the line is down, and marked old.
  useEffect(() => {
    if (!joined || !me) return;
    const { room, gig, session } = joined;
    const leaderNow = () => session.view().state?.leader ?? gig.leader;
    const ask = () => room.send({ kind: "roster-ask", gigId: gig.gigId });
    const stop = room.listen((message) => {
      if (message.kind === "hello") return void ask();
      if (message.kind === "room-down" || message.kind === "room-refused") return rosterStore.line(me, gig.gigId, "down");
      const roster = message.kind === "roster" ? asRoster(message) : null;
      if (roster?.gigId === gig.gigId) rosterStore.put(me, gig.gigId, { rows: roster.rows, packRev: roster.packRev, leader: leaderNow() });
    });
    ask();
    return () => {
      stop();
      rosterStore.drop(me, gig.gigId);
    };
  }, [joined, me]);

  // The leader's ask to update reaches this phone only from the Room. A second ask while one shows changes nothing, and
  // nothing reloads until the player taps; Not now waits for the leader to ask again. A tap's reload belongs to the
  // prompt: Not now, leaving the gig or switching accounts calls it off, however long it has waited.
  const [update, setUpdate] = useState<UpdatePromptState | null>(null);
  const [updateRefused, setUpdateRefused] = useState(false);
  const pendingUpdate = useRef<AbortController | null>(null);
  const stopUpdate = () => {
    pendingUpdate.current?.abort();
    pendingUpdate.current = null;
  };
  useEffect(() => {
    setUpdate(null);
    setUpdateRefused(false);
    if (!joined) return;
    const { room, gig } = joined;
    const stop = room.listen((message) => {
      if (message.gigId !== gig.gigId) return;
      if (message.kind === "update-now") setUpdate((now) => now ?? "asked");
      if (message.kind === "update-refused") setUpdateRefused(true);
    });
    return () => {
      stop();
      stopUpdate();
    };
  }, [joined]);

  // The Room names the asks to the player leading now and the band's admins. `led` marks a list sent to this phone as the
  // leader, which goes with the lead; an admin's stays.
  const [asked, setAsked] = useState({ list: NO_ASKS, led: false });
  useEffect(() => {
    setAsked({ list: NO_ASKS, led: false });
    if (!joined) return;
    const { room, gig, session } = joined;
    return room.listen((message) => {
      if (message.kind !== "lineup-asks" || message.gigId !== gig.gigId) return;
      setAsked({ list: asLineupAsks(message.asks), led: session.view().leading });
      // Whoever asks may be newer to the band than the names this phone read on joining.
      use.names(gig).then(setNames, () => {});
    });
  }, [joined, use]);

  // Who leads is the session's, so the copy follows each change it makes, this phone's own take-over too: the Room
  // forwards a change to every gig socket but the one that sent it. The Room's "not leading" answered the lead the ask
  // was sent under, so it goes when the lead moves.
  const ledBy = joined ? (joined.session.view().state?.leader ?? joined.gig.leader) : null;
  useEffect(() => {
    if (joined && me && ledBy) rosterStore.leader(me, joined.gig.gigId, ledBy);
  }, [version, joined, me]);
  useEffect(() => {
    setUpdateRefused(false);
    // The Room sends the waiting asks when they change, not when the lead does, so a player handed the lead asks for them.
    if (joined && ledBy === me && joined.session.view().handoffAt !== null) joined.room.send({ kind: "roster-ask", gigId: joined.gig.gigId });
  }, [ledBy]);
  const lineupAsks = asked.led && ledBy !== me ? NO_ASKS : asked.list;

  const inIt = joined && !over && !session?.view().offLineup ? [{ gig: joined.gig, joined: true }] : [];
  const others = (poll ? (gigs ?? []) : []).filter((gig) => gig.status === "live" && gig.gigId !== joined?.gig.gigId && !overs.includes(gig.gigId));
  const sessions: OpenSession[] = [...inIt, ...others.map((gig) => ({ gig, joined: false }))];

  const liveGigNow = gigs?.find((gig) => gig.status === "live" && !dismissed.includes(gig.gigId));
  // The held pack says planned until it is fetched again, so wait for `gigs` to answer and let a live or ended listing win over it.
  const startable = stage && stage.gig.status === "planned" && stage.gig.leader === me && gigs !== null && !gigs.some((gig) => gig.gigId === stage.gig.gigId && gig.status !== "planned") ? stage : null;
  const gig = joined?.gig ?? joining?.gig ?? (ended && !dismissed.includes(ended.gigId) ? ended : null) ?? liveGigNow ?? startable?.gig ?? null;
  const phase: StripPhase | null = joined
    ? "joined"
    : joining
      ? joining.step === "getting"
        ? "getting"
        : joining.starting
          ? "planned"
          : "invited"
      : gig && gig === ended
        ? "ended"
        : gig && gig === startable?.gig
          ? "planned"
          : gig
            ? "invited"
            : null;

  const walking = walkIn !== null || isWalkInPack(joined?.pack);
  const strip = walkIn && !inside ? walkInStrip(answered) :
    gig && phase && me
      ? stripOf({ me, gigName: gig.name, plannedLeader: gig.leader, names, phase, view: session?.view() ?? null, bandNow: session?.bandNow() ?? null, walkIn: walking })
      : null;
  const shown = strip && joining?.step === "asking" ? { ...strip, join: false, start: false } : strip;

  // Every frame while joined: redraw when the strip's words or flash, or the band's song or section, change.
  useEffect(() => {
    if (!session || !me || !joined) return;
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const t = session.bandNow();
      const view = session.view();
      const now = stripOf({ me, gigName: joined.gig.name, plannedLeader: joined.gig.leader, names, phase: "joined", view, bandNow: t, walkIn: walking });
      const where = view.state && t !== null ? positionAt(view.state, t) : null;
      const next = `${now.key}|${now.words}|${now.flash}|${now.takeOver}|${where?.song.key}|${where?.section}|${where?.scroll ? 1 : 0}|${view.asks.length}`;
      setFrame((last) => (last === next ? last : next));
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [session, me, names]);

  return {
    me,
    gig,
    strip: shown,
    sleepy: !!joined && sleepy,
    error: joining?.step === "failed" ? PACK_FAILED : null,
    asking: joining?.step === "asking",
    sessions,
    joined: joined && { gig: joined.gig, pack: joined.pack, session: joined.session },
    names,
    join: () => gig && begin(gig, null, false),
    start: () => startable && begin(startable.gig, startable.pack, true),
    answer(choice) {
      if (!joining?.pack) return;
      const { personal: next, prefs } = answerClick(personal, choice);
      metronome.setPrefs(prefs);
      onPersonal(next);
      follow(joining.gig, joining.pack, joining.starting);
    },
    dismiss() {
      if (gig) setDismissed((list) => [...list, gig.gigId]);
      if (joined) {
        // Closed while in it, so this phone is off the lineup. The server lists the gig again if the player is let back in.
        setGigs((list) => list?.filter((each) => each.gigId !== joined.gig.gigId) ?? null);
        leave();
      }
      setEnded(null);
    },
    leave() {
      if (!joined) return;
      const { gig, pack } = joined;
      if (isWalkInPack(pack)) return leaveSet(gig, "left");
      setLeft((ids) => [...ids, gig.gigId]);
      // The last list may be older than the gig, and Join is offered from it.
      setGigs((list) => [{ ...gig, status: "live" }, ...(list ?? []).filter((each) => each.gigId !== gig.gigId)]);
      leave();
      window.location.hash = gigHref(gig.bandId, gig.gigId);
    },
    tap: (body) => void session?.tap(body),
    askToLead: () => session?.askToLead(),
    update,
    updateNow() {
      if (pendingUpdate.current) return;
      const attempt = new AbortController();
      pendingUpdate.current = attempt;
      setUpdate("waiting");
      void reloadOntoPublished(attempt.signal).then((outcome) => {
        if (pendingUpdate.current !== attempt) return;
        pendingUpdate.current = null;
        if (outcome === "offline" || outcome === "current") setUpdate(outcome);
      });
    },
    notNow() {
      stopUpdate();
      setUpdate(null);
    },
    askUpdate() {
      if (!joined) return false;
      setUpdateRefused(false);
      return joined.room.send({ kind: "update-now", gigId: joined.gig.gigId } satisfies UpdateNow);
    },
    updateRefused,
    lineupAsks,
    waitingFor(gigId) {
      if (joined) return joined.gig.gigId === gigId && !joined.began && !state && !session?.view().offLineup ? "song" : null;
      if (walkIn) return "song";
      if (!me || asksClick(personal) || !navigator.onLine || dismissedNow.current.includes(gigId) || ended?.gigId === gigId) return null;
      if (joining) return joining.gig.gigId === gigId && joining.step === "getting" && !joining.starting ? "song" : null;
      if (gigs?.some((gig) => gig.gigId === gigId && gig.status === "live")) return "song";
      return pending ? "answer" : null;
    },
    isOver: (gigId) => overs.includes(gigId) || (gigs !== null && !gigs.some((gig) => gig.gigId === gigId && gig.status === "live")),
  };
}

const beatsPerBarOf = (song: Pick<Song, "timeSignature"> | null) => parseInt(song?.timeSignature ?? "", 10) || 4;

/** The session, sending the new song's tempo with every song change from any control, so the band's click carries on into it. */
function withSongTempos(session: LiveGig, pack: GigPack): LiveGig {
  return {
    ...session,
    tap(body) {
      const next = body.kind === "goTo" ? pack.songs.find((item) => item.songId === body.key)?.song : undefined;
      return session.tap(next ? ({ ...body, tempo: { bpm: initialMetronomeBpm(next.tempo), beatsPerBar: beatsPerBarOf(next) } } as OpBody) : body);
    },
  };
}

type GigRoute = Extract<Route, { name: "gig" }>;
type Following = { pack: GigPack; session: LiveGig };
type PrefsSink = { current: (patch: Partial<MetronomePrefs>) => void };

/** Where the band is in the set: the song `position` gives at this frame's band time, never a stored index, and the leader's latest until this phone has band time. Only the leader moves it. */
function livePosition({ pack, session }: Following): GigPosition {
  const view = session.view();
  const t = session.bandNow();
  const key = view.state && (t === null ? latest(view.state.current) : positionAt(view.state, t).song.key);
  return {
    index: Math.max(0, pack.songs.findIndex((song) => song.songId === key)),
    canMove: view.leading && view.state !== null,
    goTo: (next) => pack.songs[next] && session.tap({ kind: "goTo", key: pack.songs[next].songId }),
  };
}

/** The longest a gig's screen waits with no song on it. Past it the phone's own place in the set shows, so a phone with a poor signal is never left without a chart. */
const HOLD_SONG_MS: Record<Waiting, number> = { answer: 2_000, song: 10_000 };

function useHold(key: string | null, ms: number): boolean {
  const [gaveUp, setGaveUp] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    const timer = setTimeout(() => setGaveUp(key), ms);
    return () => {
      clearTimeout(timer);
      setGaveUp(null);
    };
  }, [key, ms]);
  return key !== null && gaveUp !== key;
}

/** The band's song this phone last showed in a live gig and its key, kept in this page's history entry so a reload finds them. */
type KeptSong = { me: string | null; gigId: string; songId: string; keys: SongKeys };
const keptSong = (me: string | null, gigId: string): KeptSong | null => {
  const kept = (window.history?.state as { gigSong?: KeptSong } | null)?.gigSong;
  return kept?.me === me && kept.gigId === gigId ? kept : null;
};

/**
 * App's gig for this render: the live gig, and on a gig screen its pack and the band's place in the set, from the live
 * session while this phone follows that gig and from the phone's own index otherwise. The metronome comes later in
 * App's render, so the click question reaches it through `sink`, which `useBandFollow` fills.
 */
export function useGigStage({ me, route, guest = null, personal, setPersonal, deps }: { me: string | null; route: GigRoute | null; guest?: WalkIn | null; personal: PersonalDefaults; setPersonal(next: PersonalDefaults): void; deps?: Partial<LiveDeps> }) {
  const heldPack = useGigPack(me, route?.bandId ?? "", route?.gigId ?? "");
  const sink = useRef<PrefsSink["current"]>(() => {});
  // A guest phone holding a walk-in's pass is in that set on every address. Anyone else is while this gig's page is a walk-in's.
  const walkIn: WalkIn | null = guest ?? (route && (walkInMark(route.gigId) || isWalkInPack(heldPack)) ? route : null);
  const astray = walkIn !== null && (route?.bandId !== walkIn.bandId || route.gigId !== walkIn.gigId || route.index === null);
  useLayoutEffect(() => {
    if (walkIn && astray) enterWalkIn(walkIn, true);
  }, [walkIn?.gigId, astray]);
  const live = useLiveGig({
    me,
    // A guest stays in the session on every screen, but only the gig's own ask the server.
    poll: route !== null || !isGuestId(me),
    deps,
    stage: route && heldPack ? { gig: heldPack.gig, pack: heldPack } : null,
    metronome: { setPrefs: (patch) => sink.current(patch) },
    personal,
    onPersonal: (next) => {
      setPersonal(next);
      savePersonal(me, next);
    },
    onOpen: (gig) => (walkIn ? enterWalkIn(gig) : void (window.location.hash = gigHref(gig.bandId, gig.gigId, 0))),
    walkIn,
  });
  const following = live.joined && route?.gigId === live.joined.gig.gigId ? live.joined : null;
  const followed = following?.pack;
  const started = !!following && following.session.view().state !== null;
  // A pack fetched before the start says planned, so a gig this phone follows says for itself that it is live.
  const livePack = useMemo(() => (followed && started ? { ...followed, gig: { ...followed.gig, status: "live" as const } } : followed), [followed, started]);
  const pack = livePack ?? heldPack;
  const own = useGigPosition(pack?.gig, me, pack?.songs.length ?? 0, route?.index ?? null);

  const playing = following && started ? livePosition(following) : null;
  const playingId = playing ? following?.pack.songs[playing.index]?.songId : undefined;
  const gigId = route?.gigId ?? null;

  // Going back into a live gig, the phone's own place in the set is not the band's: a reload shows the song the band was
  // last on, and with none known no song at all, until the leader's arrives. The gig view shows no chart, so it only waits for a gig it knows is live.
  const asked = gigId ? live.waitingFor(gigId) : null;
  const waiting = asked === "answer" && route?.index === null ? null : asked;
  const keptAt = waiting && gigId ? keptSong(me, gigId) : null;
  const kept = keptAt ? (pack?.songs.findIndex((song) => song.songId === keptAt.songId) ?? -1) : -1;
  const hold = useHold(waiting && kept < 0 ? `${gigId}/${waiting}` : null, HOLD_SONG_MS[waiting ?? "song"]);
  const place = playing ?? (kept >= 0 ? { index: kept, canMove: false, goTo: () => {} } : own);
  // A page reloaded in the session is still in it, a guest's too, who has to tap Join, so the player's own chord view holds from the first frame.
  const gigSheet: GigSheet | null = route && (following || walkIn || (keptSong(me, route.gigId) && !live.isOver(route.gigId)) ? "live" : "planned");
  // The sheet is in the band's key from its first frame. Until the session's state is here that is the key a reload kept, or the pack's.
  // A gig that hasn't started has no session, so its songs are as written.
  const songId = pack?.songs[place.index]?.songId;
  const keyed = following?.session.view().state ?? (kept >= 0 ? keptAt : waiting === "song" || pack?.gig.status === "live" ? pack : null);
  const semitones = keyed && songId ? semitonesOf(keyed, songId) : 0;
  const ref = keyed && songId ? bandSongRef(route!.bandId, songId) : null;
  useLayoutEffect(() => {
    if (!ref) return;
    shareKey({ ref, semitones, from: "live" });
    return () => shareKey(null);
  }, [ref, semitones]);
  useEffect(() => {
    if (gigId && playingId) window.history?.replaceState({ ...window.history.state, gigSong: { me, gigId, songId: playingId, keys: { [playingId]: semitones } } satisfies KeptSong }, "");
  }, [me, gigId, route?.index, playingId, semitones]);
  const { names, lineupAsks: asks = NO_ASKS } = live;
  useLayoutEffect(() => {
    stageLive.set(following && me ? { gig: following.gig, session: following.session, me, names, asks, leave: live.leave } : null);
  }, [following?.session, me, names, asks]);
  const unread = (chats: readonly ChatEntry[] | null | undefined, offStage: number) => (live.joined ? unreadOnStage(chats ?? [], Date.now(), live.joined.gig.bandId) : offStage);
  return { live, pack: hold || (walkIn && !following) ? undefined : pack, position: place, following, gigSheet, sink, unread };
}

/** The leader's count-in: one bar at `bpm`, and the speed the scroll goes at when the band's setting starts it too. */
export const countInAt = (song: Song | null, bpm: number): OpBody => ({ kind: "countIn", bpm, beatsPerBar: beatsPerBarOf(song), bars: 1, version: null, rate: shownRate() });

/**
 * While this phone follows the gig on screen, the metronome clicks the band's grid on this phone's speaker delay, and
 * the chart scrolls while the band's scroll runs, at the leader's speed. A new tempo or speaker delay changes the running
 * click in place, and a change of leader or song sends no stop. A song with no tempo is silent until the leader's phone has
 * one for it, which it sends to the band. Call it after App's metronome, whose sheet clock hands the audio back to the band. It hands the scroll the band's steps, and on the leader's phone a way to
 * move the band to where the leader drags the chart. Returns the band clock for the scroll, or undefined outside a gig.
 */
export function useBandFollow(following: Following | null, sink: PrefsSink, metronome: MetronomeState, song: Song | null, scroll: { setScrolling(on: boolean): void }) {
  sink.current = metronome.setPrefs;
  const session = following?.session ?? null;
  // A walk-in's phone starts with the click off. It is turned off once, so a reload keeps what they chose since.
  const quiets = isWalkInPack(following?.pack) ? following!.pack.gig.gigId : null;
  useLayoutEffect(() => {
    if (quiets === null || walkInMark(quiets)?.quieted !== undefined) return;
    const on = metronome.mode !== "off";
    if (on) metronome.toggleBand();
    markWalkIn({ gigId: quiets, quieted: on });
  }, [quiets]);
  const view = session?.view();
  const state = view?.state ?? null;
  const t = session?.bandNow() ?? null;
  const where = state && t !== null ? positionAt(state, t) : null;
  const click = session?.click() ?? null;
  const clickKey = click && JSON.stringify(click);
  useEffect(() => {
    if (!session || !click) return;
    followBand(click, (perfMs) => session.bandAt((window.performance.timeOrigin + perfMs) as LocalMs) ?? Number.NaN, metronome.prefs.speakerDelayMs, () => {});
  }, [session, clickKey, song?.id, metronome.playing, metronome.prefs.speakerDelayMs]);
  const clicking = click !== null;
  useEffect(() => (clicking ? () => stopMetronome() : undefined), [session, clicking]);

  useEffect(() => {
    if (!session) return;
    shareBandClick({
      now: () => session.bandNow(),
      grid(t) {
        const steps = session.click();
        return steps && gridAt(steps, t);
      },
    });
    return () => shareBandClick(null);
  }, [session]);

  const leading = !!view?.leading && state !== null;
  const { bpm } = metronome;

  // The band's click ran into a song with no tempo and waits for one. The leader's phone sends it once that song is on screen here.
  const awaited = leading && following && clickWaits(state) !== null && song?.ref === bandSongRef(following.pack.gig.bandId, latest(state.current)) ? bpm : null;
  useEffect(() => {
    if (awaited !== null) session?.tap({ kind: "tempo", bpm: awaited });
  }, [session, awaited]);

  // Every phone starts and stops with the band. In between, a follower's own pill pauses and rejoins on that phone alone.
  const bandScrolls = where?.scroll != null;
  useEffect(() => {
    if (state) scroll.setScrolling(bandScrolls);
  }, [session, bandScrolls, song?.ref, leading]);

  // The band's rate counts from the song's own pace, at the click's tempo while the click runs. The leader's percent is
  // read back from it, so a phone that takes the lead shows the speed the band is at. One that stops leading goes back to 100%.
  const bandRate = (state && latest(state.scroll)?.rate) ?? null;
  const clickBpm = state && latest(state.click)?.bpm;
  const base = () => ownPace() * (clickBpm && bpm ? clickBpm / bpm : 1);
  useEffect(() => {
    if (!leading) showSpeed(1);
    else if (bandRate !== null) showSpeed(Math.round((bandRate / base()) * 1000) / 1000);
  }, [leading, bandRate, song?.ref]);
  const motion = useMemo(() => {
    let made: Motion | undefined;
    return () => song && (made ??= scrollMotion(song, null, null, bpm, 100));
  }, [song, bpm]);
  const now = useRef({ base, motion });
  now.current = { base, motion };
  useBandScroll(
    useMemo(
      () =>
        session && {
          leading,
          step: () => bandStep(session.view().state, session.bandNow()),
          moved: (fromSec: number) => moveScroll(session, { fromSec }),
          pace: (speed: number) => moveScroll(session, { rate: speed * now.current.base() }),
          end: () => void session.tap({ kind: "scrollStop" }),
          base: () => now.current.base(),
          motion: () => now.current.motion(),
        },
      [session, leading],
    ),
  );
  return useMemo(() => (session ? () => session.bandNow() ?? 0 : undefined), [session]);
}

const TONE_STYLE: Record<Strip["tone"], CSSProperties> = {
  gold: { background: "var(--gold, #e1a01e)", color: "#13120d" },
  blue: { background: "#2f6fd6", color: "#fff" },
  amber: { background: "#c77700", color: "#13120d" },
  grey: { background: "#3a3a36", color: "#f2efe6" },
};
const STRIP_STYLE: CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: "2px 10px", padding: "8px 12px", fontWeight: 600 };
const FLASH_STYLE: CSSProperties = { filter: "brightness(1.6)" };
const BUTTON_STYLE: CSSProperties = { minHeight: 44, padding: "0 14px", borderRadius: 8, border: "2px solid currentColor", background: "transparent", color: "inherit", font: "inherit" };

/** A button that acts only after a half-second hold, as every change that moves the band does. */
function HoldButton({ label, onHeld }: { label: string; onHeld?: () => void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [holding, setHolding] = useState(false);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      style={{ ...BUTTON_STYLE, ...(holding ? { background: "rgba(0,0,0,0.2)" } : {}) }}
      onPointerDown={() => {
        stop();
        setHolding(true);
        timer.current = setTimeout(() => {
          stop();
          onHeld?.();
        }, HOLD_MS);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
    >
      {label}
    </button>
  );
}

export type StripActions = { join?: () => void; start?: () => void; takeOver?: () => void; accept?: () => void; askToLead?: () => void; close?: () => void };

/** The strip at the top of every screen: who leads, the route and the sync bars, and the one button this phone may need. */
export function GigStrip({ strip, sleepy, error = null, on }: { strip: Strip; sleepy: boolean; error?: string | null; on: StripActions }) {
  return (
    <div className={`gig-strip is-${strip.tone}`} role="status" data-strip={strip.key} data-flash={strip.flash ? "on" : "off"} style={{ ...STRIP_STYLE, ...TONE_STYLE[strip.tone], ...(strip.flash ? FLASH_STYLE : {}) }}>
      <span className="gig-strip-words">{strip.words}</span>
      {strip.bars !== null ? (
        <span className="gig-strip-bars" aria-label={`Sync: ${strip.bars} of 4 bars`}>
          {"▮".repeat(strip.bars)}
          {"▯".repeat(4 - strip.bars)}
        </span>
      ) : null}
      {strip.join ? (
        <button type="button" style={BUTTON_STYLE} onClick={on.join}>
          Live
        </button>
      ) : null}
      {strip.start ? <HoldButton label="Hold to start the gig" onHeld={on.start} /> : null}
      {strip.accept ? (
        <button type="button" style={BUTTON_STYLE} onClick={on.accept}>
          Take it
        </button>
      ) : null}
      {strip.takeOver ? <HoldButton label="Hold to take the lead" onHeld={on.takeOver} /> : null}
      {strip.askToLead ? (
        <button type="button" style={BUTTON_STYLE} onClick={on.askToLead}>
          Ask to lead
        </button>
      ) : null}
      {strip.waiting ? <span className="gig-strip-note">{strip.waiting}</span> : null}
      {sleepy ? <span className="gig-strip-note">{SCREEN_MAY_SLEEP}</span> : null}
      {error ? (
        <span className="gig-strip-note" role="alert">
          {error}
        </span>
      ) : null}
      {on.close ? (
        <button type="button" style={{ ...BUTTON_STYLE, marginLeft: "auto" }} aria-label="Close" onClick={on.close}>
          ✕
        </button>
      ) : null}
    </div>
  );
}

/** Puts the focus on a question as it appears, and on neither answer, so a screen reader says it and no key press answers it. */
const takeFocus = (question: HTMLElement | null) => question?.focus();

/** The strip as App mounts it, with the click question under it the first time and the leader's hand-off for anyone who asked. */
export function LiveGigStrip({ live }: { live: Live }) {
  const { strip, joined } = live;
  const asks = live.lineupAsks ?? [];
  const { screens } = useGigScreens(asks.length > 0);
  if (!strip) return null;
  const view = joined?.session.view();
  const state = view?.state;
  const asker = view?.leading && state ? view.asks.find((id) => id !== state.handoff?.to) : undefined;
  const closable = strip.key === "ended" || strip.key === "off-lineup" || strip.join;
  return (
    <>
      <GigStrip
        strip={strip}
        sleepy={live.sleepy}
        error={live.error}
        on={{
          join: live.join,
          start: live.start,
          takeOver: () => live.tap({ kind: "takeOver" }),
          accept: () => live.tap({ kind: "accept" }),
          askToLead: live.askToLead,
          close: closable ? live.dismiss : undefined,
        }}
      />
      {joined && live.me ? <CheckInWarning me={live.me} bandId={joined.gig.bandId} gigId={joined.gig.gigId} /> : null}
      {joined && live.me ? <VersionCheck me={live.me} gigId={joined.gig.gigId} names={live.names} ask={live.askUpdate} refused={live.updateRefused} /> : null}
      {joined && live.update ? <UpdatePrompt state={live.update} onUpdate={live.updateNow} onLater={live.notNow} /> : null}
      {joined && screens ? <screens.LineupAsks bandId={joined.gig.bandId} gigId={joined.gig.gigId} asks={asks} style={{ ...STRIP_STYLE, ...TONE_STYLE.grey, borderRadius: 0 }} button={BUTTON_STYLE} /> : null}
      {live.asking ? (
        <div ref={takeFocus} tabIndex={-1} className="gig-question" role="group" aria-label={CLICK_QUESTION} style={{ ...STRIP_STYLE, ...TONE_STYLE.grey }}>
          <span>{CLICK_QUESTION}</span>
          <button type="button" style={BUTTON_STYLE} onClick={() => live.answer("loud")}>
            {CLICK_ANSWERS.loud.label}
          </button>
          <button type="button" style={BUTTON_STYLE} onClick={() => live.answer("dot")}>
            {CLICK_ANSWERS.dot.label}
          </button>
        </div>
      ) : null}
      {asker ? (
        <div className="gig-ask-lead" style={{ ...STRIP_STYLE, ...TONE_STYLE.grey }}>
          <span>{live.names[asker] ?? "A bandmate"} asks to lead</span>
          <HoldButton label="Hold to hand off" onHeld={() => live.tap({ kind: "handOff", to: asker })} />
        </div>
      ) : null}
    </>
  );
}
