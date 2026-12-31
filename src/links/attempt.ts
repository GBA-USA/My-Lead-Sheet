import { BURST, PING_EVERY_MS, addPing, newClock, rebase, settled, wantsPings, type BandMs, type Clock, type LinkRoute, type Ping } from "../band-time";
import { internetRow } from "./internet-link";
import { NOT_ON_LINEUP_CLOSE, type Attempt, type GigPeers, type JoinGig, type Link } from "./link";
import { answerPeer, dialPeer, type Intro, type Peer, type PeerRow } from "./peer-link";
import { NO_SIGNAL, WAITING_FOR_LEADER, refusedWords, serverLink, type RoomIn, type RoomLine } from "./server-link";
import { SIGN_IN_FIRST, WIFI_ROW, signInPage } from "./wifi-link";
import { LINK_LOST, asWire, localNow, type WiredLink } from "./wire";

/**
 * The Attempt table, best first (PLAN.md 7.2). Each direct row says which addresses it offers. A route that fails its
 * real-phone test (C1 for the Wi-Fi link, C2 for the internet) comes out of this table and nothing else changes.
 */
export const ROUTES: readonly LinkRoute[] = ["wifi", "internet", "server"];
const PEER_ROWS: Record<Exclude<LinkRoute, "server">, (stun: readonly string[]) => PeerRow> = { wifi: () => WIFI_ROW, internet: internetRow };

/** No answer to any ping for this long and the link counts as lost (PLAN.md 7.13's 10 s). */
export const LOST_AFTER_MS = 10_000;
/** A beat between losing a link and asking the room again, so a room that refuses fast is not asked in a tight loop. */
const ASK_AGAIN_MS = 1000;
/** The direct try starts by now even if the stand-in has no clock yet. */
const DIAL_BY_MS = 1500;
/** Once it has one, this long for the screen to leave Syncing before the try may hold the page still. */
const DIAL_AFTER_MS = 100;
/** Pings sent to a page that stands still all come back late together, so no more than this go out in a second with no answer. */
const PINGS_OUT = 3;
const PING_OUT_MS = 1000;

export interface LinkOptions {
  room: RoomLine;
  gigId: string;
  /** Free public STUN URLs for the internet row. Anything that is not `stun:` or `stuns:` is dropped. */
  stun: readonly string[];
  /** Which rows of the table to try, for a forced route or a no-go. Every row by default. */
  rows?: readonly LinkRoute[];
  /** Where the sign-in page check asks. */
  healthUrl?: string;
  /** The leader's band time, read only if the room makes this phone the leader. */
  bandNow?: () => BandMs;
  /** Whether the leader's own answers are wanted now: no while the Room keeps the time and hears the leader. Always, by default. */
  asksLeader?: () => boolean;
  /** Each answer of the leader's over a direct link. */
  onPing?: (ping: Ping) => void;
  onChange?: () => void;
}

export interface GigLinks {
  attempt(): Attempt;
  /** The link that carries the gig now: the chosen one, or the server link standing in while the direct try is not settled. */
  carrying(): Link | null;
  /** The follower's estimate of the leader's clock. It carries across links: a new link rebases it and never restarts it. */
  clock(): Clock;
  leading(): boolean;
  /** On the leader's phone, one link per follower and route. */
  followers(): Link[];
  /** Asks the leader again if `asksLeader` now says so. */
  askLeader(): void;
  close(): void;
}

const rank = (route: LinkRoute) => ROUTES.indexOf(route);

/**
 * One direct try at the leader's socket. `heard` turns true at the leader's first reply, so the leader holds this offer.
 * Until then the try may be lost: a phone the room names before it knows it leads drops the offer.
 */
type Try = { to: string; peer: Peer | null; heard: boolean };

/**
 * Join gig: ask the room for tonight's leader, then make one attempt with every address type at once, and fall to the
 * server link after the last deadline. Until a direct link opens or that deadline passes, a server link stands in and
 * feeds the clock, so the phone does not sit at Syncing for as long as the try takes. A lost link is introduced again
 * through the room with no tap from the person.
 * If the room says this phone leads, it answers instead.
 */
export function linkToLeader(options: LinkOptions): GigLinks {
  const { room, gigId } = options;
  const routes = options.rows ?? ROUTES;
  const rows = routes.filter((route) => route !== "server").map((route) => PEER_ROWS[route as keyof typeof PEER_ROWS](options.stun));
  /** A phone that dials no one still answers a phone that does, such as one on an older build. */
  const answers = rows.length ? rows : [PEER_ROWS.wifi(options.stun), PEER_ROWS.internet(options.stun)];
  const asksLeader = options.asksLeader ?? (() => true);
  const bandNow = options.bandNow ?? (() => localNow() as number as BandMs);
  const healthUrl = options.healthUrl ?? "/api/health";

  let closed = false;
  let leading = false;
  let leader: string | null = null;
  /** When the room says this phone opened the gig, sent back on each reconnect so a leader's phone keeps its place. */
  let openedAt: number | null = null;
  let tried: LinkRoute[] = [];
  let reasons: Attempt["reasons"] = {};
  let chosen: WiredLink | null = null;
  let trying: Try | null = null;
  let clock = newClock();
  let hadLink = false;
  /** The server link that carries the gig while the direct try is on. It is never the chosen one until that try fails. */
  let standIn: WiredLink | null = null;
  /** The clock of a link that took over from a live one, until it has settled. The old clock serves until then. */
  let next: Clock | null = null;
  let pingTimer: ReturnType<typeof setTimeout> | null = null;
  let deadlineTimer: ReturnType<typeof setTimeout> | null = null;
  /** The direct try, held back until the stand-in has a clock. */
  let dialSoon: (() => void) | null = null;
  let dialTimer: ReturnType<typeof setTimeout> | null = null;
  let askTimer: ReturnType<typeof setTimeout> | null = null;
  const followers = new Map<string, { peer: Peer | null; server: WiredLink | null }>();

  const changed = () => {
    if (!closed) options.onChange?.();
  };
  const stopTimer = (timer: ReturnType<typeof setTimeout> | null) => {
    if (timer) clearTimeout(timer);
    return null;
  };

  const ask = () => {
    askTimer = stopTimer(askTimer);
    if (!closed) room.send({ kind: "join-gig", gigId, ...(openedAt === null ? {} : { openedAt }) } satisfies JoinGig);
  };
  const askSoon = () => {
    askTimer = stopTimer(askTimer);
    if (!closed) askTimer = setTimeout(ask, ASK_AGAIN_MS);
  };

  const carrying = () => chosen ?? standIn;

  /** The link carrying the gig has a clock of its own that this phone can trust. */
  const inTime = () => !next && settled(clock);

  /** The clock changes route in one go once the new link's own has settled, so no route is trusted on fewer pings and the click never drops out. */
  function take(ping: Ping) {
    if (!next) return void (clock = addPing(clock, ping, null));
    next = addPing(next, ping, null);
    if (!settled(next)) return;
    clock = next;
    next = null;
  }

  function startPings(link: WiredLink) {
    let burst = BURST.pings;
    let heard = localNow();
    let out: number[] = [];
    const tick = () => {
      pingTimer = stopTimer(pingTimer);
      if (link !== carrying() || link.state !== "open" || !asksLeader()) return;
      if (localNow() - heard > LOST_AFTER_MS) return link.end(LINK_LOST);
      const sent = localNow();
      out = out.filter((at) => sent - at < PING_OUT_MS);
      if (out.length >= PINGS_OUT) return void (pingTimer = setTimeout(tick, BURST.everyMs));
      out.push(sent);
      link.ping().then(
        (ping) => {
          out = out.filter((at) => at !== sent);
          if (link !== carrying()) return;
          heard = localNow();
          take(ping);
          if (link.route !== "server") options.onPing?.(ping);
          // The quick pings ran out while the leader was away or a page stood still: the rest go out quickly too, not one every 5 s.
          if (burst <= 0 && pingTimer && wantsPings(next ?? clock)) {
            burst = BURST.pings;
            stopTimer(pingTimer);
            pingTimer = setTimeout(tick, BURST.everyMs);
          }
          if (inTime() && dialSoon) {
            stopTimer(dialTimer);
            dialTimer = setTimeout(dialSoon, DIAL_AFTER_MS);
            dialSoon = null;
          }
          changed();
        },
        () => {},
      );
      pingTimer = setTimeout(tick, burst-- > 0 ? BURST.everyMs : PING_EVERY_MS[link.route]);
    };
    tick();
  }

  /** `link` carries the gig from here on, after `old`. */
  function carryOn(link: WiredLink, old: WiredLink | null) {
    pingTimer = stopTimer(pingTimer);
    const fresh = hadLink ? rebase(clock) : clock;
    next = old?.state === "open" && inTime() ? fresh : null;
    if (!next) clock = fresh;
    hadLink = true;
    startPings(link);
  }

  function dropStandIn() {
    const was = standIn;
    standIn = null;
    if (!was) return;
    if (!chosen) pingTimer = stopTimer(pingTimer);
    was.close();
  }

  function openStandIn(to: string) {
    if (!routes.includes("server") || carrying()?.state === "open") return;
    const link = serverLink(room, to, null);
    link.onState((state) => {
      if (state !== "closed") return;
      if (standIn === link) dropStandIn();
      lostChosen(link);
      changed();
    });
    if (link.state !== "open") return link.close();
    standIn = link;
    carryOn(link, null);
  }

  /** Make before break: the new link is open before the old one closes, and the clock carries across with `rebase`. */
  function choose(link: WiredLink | null) {
    if (link === chosen) return;
    const old = carrying();
    chosen = link;
    standIn = null;
    if (link) {
      for (const row of rows) if (rank(row.route) >= rank(link.route) && reasons[row.route] === row.failed) delete reasons[row.route];
      if (link !== old) carryOn(link, old);
    } else pingTimer = stopTimer(pingTimer);
    if (link !== old) old?.close();
    changed();
  }

  function lostChosen(link: WiredLink) {
    if (chosen !== link) return;
    chosen = null;
    pingTimer = stopTimer(pingTimer);
    changed();
    askSoon();
  }

  function stopTrying() {
    deadlineTimer = stopTimer(deadlineTimer);
    dialTimer = stopTimer(dialTimer);
    dialSoon = null;
    dropStandIn();
    trying?.peer?.link.close();
    trying = null;
  }

  function fallToServer(to: string) {
    if (!routes.includes("server") || closed) return changed();
    if (!tried.includes("server")) tried = [...tried, "server"];
    if (chosen?.state === "open") return changed();
    openStandIn(to);
    if (standIn) choose(standIn);
  }

  /** At each row's deadline: say why the row is not in use, and after the last one fall to the server. The direct try keeps going. */
  function judge(steps: PeerRow[], at: number, now: Try) {
    deadlineTimer = null;
    const row = steps[at];
    const last = at === steps.length - 1;
    const linked = () => now.peer?.link.state === "open";
    void (now.peer && linked() ? now.peer.relabel() : Promise.resolve()).then(() => {
      if (closed || trying !== now) return;
      if (!now.peer || !linked() || rank(now.peer.link.route) > rank(row.route)) reasons = { ...reasons, [row.route]: row.failed };
      if (last && !linked()) fallToServer(now.to);
      else if (!last) deadlineTimer = setTimeout(() => judge(steps, at + 1, now), steps[at + 1].deadlineMs - row.deadlineMs);
      changed();
    });
  }

  function attempt(to: string) {
    stopTrying();
    tried = [...rows.map((row) => row.route), ...(chosen?.route === "server" ? (["server"] as const) : [])];
    reasons = {};
    const now: Try = { to, peer: null, heard: false };
    trying = now;
    if (rows.length === 0) {
      fallToServer(to);
      return changed();
    }
    openStandIn(to);
    if (rows.some((row) => row.route === "wifi")) {
      void signInPage(healthUrl).then((portal) => {
        if (!portal || closed || trying !== now || reasons.wifi) return;
        reasons = { ...reasons, wifi: SIGN_IN_FIRST };
        changed();
      });
    }
    const steps = [...rows].sort((x, y) => x.deadlineMs - y.deadlineMs);
    deadlineTimer = setTimeout(() => judge(steps, 0, now), steps[0].deadlineMs);
    const dialNow = () => {
      dialTimer = stopTimer(dialTimer);
      dialSoon = null;
      dial(now);
    };
    if (carrying() && !inTime()) {
      dialSoon = dialNow;
      dialTimer = setTimeout(dialNow, DIAL_BY_MS);
    } else dialNow();
    changed();
  }

  /**
   * The first RTCPeerConnection a page makes can hold it still for 2 to 3 s (measured in desktop Chrome), and the leader's page
   * too as it answers. So a phone with a stand-in gathers its pings there first and dials once it is in time.
   */
  function dial(now: Try) {
    const { to } = now;
    const peer = dialPeer(crypto.randomUUID(), rows, (intro) => room.send({ kind: "intro", to, body: intro }));
    now.peer = peer;
    peer.link.onState((state) => {
      if (state === "open" && trying === now) choose(peer.link);
      if (state === "closed") lostChosen(peer.link);
      changed();
    });
  }

  function onGig(message: GigPeers) {
    if (message.gigId !== gigId) return;
    openedAt = message.openedAt;
    if (message.leader === message.you) return lead();
    if (leading) dropFollowers();
    leading = false;
    leader = message.leader;
    if (!leader) {
      if (!chosen || chosen.route === "server") {
        stopTrying();
        choose(null);
        tried = [];
        reasons = { server: WAITING_FOR_LEADER };
      }
      return changed();
    }
    if (chosen?.state === "open" && chosen.route !== "server") return;
    if (trying?.to === leader && trying.heard && trying.peer?.link.state !== "closed") return openStandIn(leader);
    attempt(leader);
  }

  /** Also on a room that came back: the leader's "No signal" from the drop clears. */
  function lead() {
    reasons = {};
    if (!leading) {
      leading = true;
      leader = null;
      stopTrying();
      choose(null);
      tried = [];
    }
    changed();
  }

  function follower(from: string) {
    let entry = followers.get(from);
    if (!entry) followers.set(from, (entry = { peer: null, server: null }));
    return entry;
  }

  /** A follower whose links have all closed is forgotten, so a long gig of reconnects keeps nothing behind. */
  function forget(from: string, entry: { peer: Peer | null; server: WiredLink | null }) {
    if (!entry.peer && !entry.server && followers.get(from) === entry) followers.delete(from);
    changed();
  }

  function answer(from: string, intro: Intro) {
    const entry = follower(from);
    if (intro.sdp && entry.peer?.a !== intro.a) {
      entry.peer?.link.close();
      const peer = answerPeer(intro.a, answers, (reply) => room.send({ kind: "intro", to: from, body: reply }), bandNow);
      entry.peer = peer;
      peer.link.onState((state) => {
        if (state === "closed" && entry.peer === peer) entry.peer = null;
        forget(from, entry);
      });
    }
    if (entry.peer?.a === intro.a) entry.peer.hear(intro);
  }

  function carry(from: string, message: RoomIn) {
    const entry = follower(from);
    if (entry.server?.state === "open") return;
    const link = serverLink(room, from, bandNow);
    entry.server = link;
    link.onState((state) => {
      if (state === "closed" && entry.server === link) entry.server = null;
      forget(from, entry);
    });
    const wire = asWire(message.body);
    if (wire) link.receive(wire);
    changed();
  }

  const isIntro = (body: unknown): body is Intro => typeof body === "object" && body !== null && typeof (body as Intro).a === "string";

  const unlisten = room.listen((message) => {
    if (closed) return;
    if (message.kind === "hello") return Array.isArray(message.lineups) && message.lineups.includes(gigId) ? ask() : refused(NOT_ON_LINEUP_CLOSE);
    if (message.kind === "on-lineup") return message.gigId === gigId ? ask() : undefined;
    if (message.kind === "gig") return onGig(message as unknown as GigPeers);
    if (message.kind === "intro" && typeof message.from === "string" && isIntro(message.body)) {
      if (leading) return answer(message.from, message.body);
      if (trying?.to === message.from && trying.peer?.a === message.body.a) {
        trying.heard = true;
        trying.peer.hear(message.body);
      }
      return;
    }
    if (message.kind === "link" && leading && typeof message.from === "string") return carry(message.from, message);
    if (message.kind === "error" && !leading && trying && message.to === trying.to && trying.peer?.link.state !== "open") {
      stopTrying();
      return askSoon();
    }
    if (message.kind === "room-down") {
      if (chosen?.state === "open") return;
      reasons = { ...reasons, server: NO_SIGNAL };
      return changed();
    }
    if (message.kind === "room-refused") refused(Number(message.code));
  });
  if (room.state === "open") ask();

  /** The room refused this phone, or greeted it without tonight's gig: no link, and the reason why. */
  function refused(code: number) {
    stop();
    reasons = { server: refusedWords(code) };
    changed();
  }

  /** `chosen` clears first, so the links closing here are not taken for a lost link that asks the room again. */
  function stop() {
    const was = chosen;
    chosen = null;
    askTimer = stopTimer(askTimer);
    pingTimer = stopTimer(pingTimer);
    stopTrying();
    was?.close();
    dropFollowers();
    tried = [];
  }

  function dropFollowers() {
    for (const entry of followers.values()) {
      entry.peer?.link.close();
      entry.server?.close();
    }
    followers.clear();
  }

  return {
    carrying,
    attempt: () => ({ tried: [...tried], chosen, reasons: { ...reasons } }),
    clock: () => clock,
    leading: () => leading,
    askLeader() {
      const link = carrying();
      if (!closed && !pingTimer && link?.state === "open" && asksLeader()) startPings(link);
    },
    followers: () => [...followers.values()].flatMap((entry) => [entry.peer?.link, entry.server].filter((link): link is WiredLink => !!link)),
    close() {
      if (closed) return;
      closed = true;
      stop();
      unlisten();
    },
  };
}
