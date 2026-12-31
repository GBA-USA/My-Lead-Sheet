import { addPing, adoptLead, bandAt, newAnchor, newClock, nextPingMs, rebase, settled, softResync, type BandMs, type Clock, type Line, type LocalMs, type Ping } from "../band-time";
import type { RoomIn, RoomLine } from "./server-link";
import { PING_TIMEOUT_MS, localNow } from "./wire";

/** Pings with no reply yet. More would only pile up behind a slow network. */
const PINGS_OUT = 12;
/** Until the clock settles the click is muted, so its pings go twice as fast as `nextPingMs` asks. A slow, jittery path then settles in under 1 s too. */
const SETTLE_EVERY_MS = 40;
/** A Room that seemed to keep no time is still asked now and then, since one garbled answer looks the same. */
const ASK_AGAIN_MS = 2000;
/** A line that moved further than this at one instant was set again, not eased. The time on screen may then go back. */
const RESET_MS = 30;

/** Where the Room says the leader stands. While they answer, only a change is told, so `answering` holds until then. */
export type LeaderHeardByRoom = { id: string; answering: boolean; at: LocalMs | null };

export interface RoomClock {
  /** This phone's estimate of the Room's clock, one for the whole gig. */
  clock(): Clock;
  /** The Room's time as well as this phone can tell it at `local`: from the first answer on, good to half that trip, and from the clock once it settles. */
  line(local: LocalMs): Line | null;
  /** Whether the Room keeps time: null until it has answered a ping, or answered the messages sent after one. */
  keepsTime(): boolean | null;
  leader(): LeaderHeardByRoom | null;
  /** Goes up each time the line was set again. */
  resets(): number;
  /** The page is back from a sleep that may have stopped this phone's clock. */
  wake(): void;
  /** The leader's answer over a direct link. The leader runs on the Room's clock, so it stands in while the Room is out of reach. */
  heardFromLeader(ping: Ping): void;
  close(): void;
}

/**
 * The band clock of a gig: the Room's own, read by every phone, the leader's too, so a change of leader changes no
 * clock. It outlives every link and every reconnect of the room line. Make it before anything else that talks on the
 * line: the Room answers in order, so a Room that answers a join before the first ping keeps no time.
 */
export function roomClock(room: RoomLine, gigId: string, onChange: () => void): RoomClock {
  let clock = newClock();
  let anchor: "room" | "leader" = "room";
  let keepsTime: boolean | null = null;
  let leader: LeaderHeardByRoom | null = null;
  let resets = 0;
  let sent = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  const out = new Map<number, LocalMs>();

  function line(local: LocalMs): Line | null {
    const served = adoptLead(clock, local);
    if (served || clock.points.length === 0) return served;
    const { lo, hi } = clock.points.reduce((best, next) => (next.hi - next.lo < best.hi - best.lo ? next : best));
    return { at: local, offset: (lo + hi) / 2, skew: 0 };
  }

  function hear(ping: Ping, from: typeof anchor) {
    if (from !== anchor) {
      anchor = from;
      clock = newAnchor(clock);
    }
    const now = localNow();
    const before = line(now);
    clock = addPing(clock, ping, null);
    const after = line(now);
    if (before && after && Math.abs(bandAt(after, now) - bandAt(before, now)) > RESET_MS) resets += 1;
  }

  function tick() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (closed || room.state !== "open") return;
    const now = localNow();
    for (const [n, t0] of out) if (now - t0 > PING_TIMEOUT_MS) out.delete(n);
    if (out.size < PINGS_OUT) {
      sent += 1;
      out.set(sent, now);
      room.send({ kind: "time", n: sent, t0: now });
    }
    timer = setTimeout(tick, keepsTime === false ? ASK_AGAIN_MS : settled(clock) ? nextPingMs(clock, now, sent) : SETTLE_EVERY_MS);
  }

  /** A reply counts only if it is to a ping still waiting, word for word. */
  function onTime({ n, t0, at }: RoomIn) {
    if (typeof n !== "number" || typeof at !== "number" || !Number.isFinite(at) || out.get(n) !== t0) return;
    // The Room answers in order, so no answer to an earlier ping is still coming.
    for (const earlier of out.keys()) if (earlier <= n) out.delete(earlier);
    const wasSilent = keepsTime === false;
    keepsTime = true;
    hear({ t0: t0 as LocalMs, t1: localNow(), band: at as BandMs }, "room");
    if (wasSilent) tick();
    onChange();
  }

  function onPresence({ gigId: gig, leader: id, state, quietMs }: RoomIn) {
    if (gig !== gigId || typeof id !== "string" || typeof state !== "string") return;
    const now = localNow();
    const quiet = typeof quietMs === "number" && Number.isFinite(quietMs) ? quietMs : null;
    leader = { id, answering: state === "answering", at: state === "answering" ? now : quiet === null ? null : ((now - quiet) as LocalMs) };
    onChange();
  }

  const unlisten = room.listen((message) => {
    if (closed) return;
    if (message.kind === "time") return onTime(message);
    if (message.kind === "leader-presence") return onPresence(message);
    if (message.kind === "hello") {
      out.clear();
      keepsTime ||= null;
      clock = softResync(clock);
      return tick();
    }
    if ((message.kind === "gig" || message.kind === "gig-state") && keepsTime === null && out.size > 0) {
      keepsTime = false;
      return onChange();
    }
    if ((message.kind === "room-down" || message.kind === "room-refused") && leader?.answering) leader = { ...leader, answering: false, at: localNow() };
  });
  tick();

  return {
    clock: () => clock,
    line,
    keepsTime: () => keepsTime,
    leader: () => leader,
    resets: () => resets,
    wake() {
      out.clear();
      clock = rebase(clock);
      tick();
    },
    heardFromLeader(ping) {
      if (room.state !== "open" && keepsTime) hear(ping, "leader");
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      timer = null;
      unlisten();
    },
  };
}
