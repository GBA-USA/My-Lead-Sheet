import { addPing, adoptLead, bandAt, newAnchor, newClock, nextPingMs, rebase, softResync, type BandMs, type Clock, type LocalMs, type Ping } from "../band-time";
import type { RoomIn, RoomLine } from "./server-link";
import { PING_TIMEOUT_MS, localNow } from "./wire";

/** Pings with no reply yet. More would only pile up behind a slow network. */
const PINGS_OUT = 12;
/** A line that moved further than this at one instant was set again, not eased. The time on screen may then go back. */
const RESET_MS = 30;

/** Where the Room says the leader stands. While they answer, only a change is told, so `answering` holds until then. */
export type LeaderHeardByRoom = { id: string; answering: boolean; at: LocalMs | null };

export interface RoomClock {
  /** This phone's estimate of the Room's clock, one for the whole gig. */
  clock(): Clock;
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

  function hear(ping: Ping, from: typeof anchor) {
    if (from !== anchor) {
      anchor = from;
      clock = newAnchor(clock);
    }
    const now = localNow();
    const before = adoptLead(clock, now);
    clock = addPing(clock, ping, null);
    const after = adoptLead(clock, now);
    if (before && after && Math.abs(bandAt(after, now) - bandAt(before, now)) > RESET_MS) resets += 1;
  }

  function tick() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (closed || room.state !== "open" || keepsTime === false) return;
    const now = localNow();
    for (const [n, t0] of out) if (now - t0 > PING_TIMEOUT_MS) out.delete(n);
    if (out.size < PINGS_OUT) {
      sent += 1;
      out.set(sent, now);
      room.send({ kind: "time", n: sent, t0: now });
    }
    timer = setTimeout(tick, nextPingMs(clock, now, sent));
  }

  /** A reply counts only if it is to a ping still waiting, word for word. */
  function onTime({ n, t0, at }: RoomIn) {
    if (typeof n !== "number" || typeof at !== "number" || !Number.isFinite(at) || out.get(n) !== t0) return;
    out.delete(n);
    keepsTime = true;
    hear({ t0: t0 as LocalMs, t1: localNow(), band: at as BandMs }, "room");
    if (!timer) tick();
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
