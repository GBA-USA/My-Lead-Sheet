/**
 * check:fanout (C19): the leader's fan-out over mixed routes. First the fan-out on its own in Node, with stand-in
 * links and a stand-in room. Then a leader tab and three follower tabs in headless Chrome run the real `src/links/`
 * and `src/leader-fanout.ts` against the Worker under Miniflare: two followers on data channels (Wi-Fi link, one of
 * them later over the internet through a STUN responder on this machine) and one on the room socket alone. There is
 * no TURN server and no paid relay anywhere (Terry t28u): the room's forward is our own Worker's socket.
 */
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { BandMs } from "../src/band-time.ts";
import type { GigState, Op } from "../src/gig-state.ts";
import { ok, Phone, startApi } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { todayPlus } from "./gig-dates.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const js = (value: unknown) => JSON.stringify(value);
const band = (ms: number) => ms as BandMs;

const WAITING_WORDS = "Waiting for the leader";
const KEEPING_WORDS = "No signal · keeping the beat";
const LEAD = 150;

let failures = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL ${name}\n     ${String((error as Error)?.stack ?? error).split("\n").slice(0, 6).join("\n     ")}`);
  }
}

// ---------------------------------------------------------------- the fan-out on its own, in Node

type Fanout = typeof import("../src/leader-fanout.ts");
type Gig = typeof import("../src/gig-state.ts");
type Message = { kind: string; [key: string]: unknown };

async function loadPure(): Promise<Fanout & Pick<Gig, "startGig" | "reduce" | "position">> {
  const bundled = await build({
    stdin: { contents: `export * from "./src/leader-fanout.ts"; export { startGig, reduce, position } from "./src/gig-state.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-fanout-")), "fanout.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

/** The room's half, worker/room-relay.ts, for the pure End races. */
async function loadRelay(): Promise<typeof import("../worker/room-relay.ts")> {
  const bundled = await build({
    stdin: { contents: `export { gigRelay } from "./worker/room-relay.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    external: ["cloudflare:*"],
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-fanout-relay-")), "relay.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

/** A link that is open until closed, keeps what was sent on it, and hands `deliver`ed messages to its listeners. */
function fakeLink(route: "wifi" | "internet" | "server") {
  const listeners = new Set<(message: unknown) => void>();
  const link = {
    route,
    state: "open" as "open" | "closed",
    reason: null,
    sent: [] as Message[],
    listeners,
    send(message: unknown) {
      if (link.state === "open") link.sent.push(message as Message);
    },
    onMessage(cb: (message: unknown) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    ping: () => Promise.reject(new Error("no-pong")),
    close() {
      link.state = "closed";
      listeners.clear();
    },
    deliver(message: unknown) {
      for (const cb of [...listeners]) cb(message);
    },
  };
  return link;
}

/** The room's socket as `src/links/server-link.ts` `roomLine` shows it: a state, a send that fails while down, and listeners. */
function fakeRoom() {
  const listeners = new Set<(message: Message) => void>();
  const room = {
    state: "open" as "connecting" | "open" | "down" | "refused",
    sent: [] as Message[],
    listeners,
    send(message: object) {
      if (room.state !== "open") return false;
      room.sent.push(message as Message);
      return true;
    },
    listen(cb: (message: Message) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    close() {
      listeners.clear();
    },
    deliver(message: Message) {
      for (const cb of [...listeners]) cb(message);
    },
  };
  return room;
}

type Body = Op extends infer O ? (O extends Op ? Omit<O, "opId" | "epoch"> : never) : never;

async function pureChecks() {
  const F = await loadPure();
  const clock = { now: 10_000 };
  const plan = { gigId: "gig-pure", order: ["a", "b", "c", "d"], leader: "lee", admin: "lee", backup: "sam", lineup: ["lee", "fran", "gus", "sam"], route: "auto" as const, scrollAlong: true };
  const base = () => F.startGig({ ...plan, now: band(clock.now) });
  let ops = 0;
  const op = (state: GigState, body: Body, epoch = state.epoch) => ({ ...body, opId: `pure-${(ops += 1)}`, epoch }) as Op;
  const copy = (state: GigState | null, at: number | null = state ? clock.now : null) => ({ kind: "gig-state", state, at });

  function phone(me: string, links: ReturnType<typeof fakeLink>[] = [], room = fakeRoom()) {
    let changes = 0;
    const sync = F.gigSync({ me, gigId: plan.gigId, room, links: () => links, bandNow: () => band(clock.now), lead: () => LEAD, onChange: () => (changes += 1) });
    sync.relink();
    return { sync, room, links, changes: () => changes };
  }
  const sentKinds = (messages: Message[], kind: string) => messages.filter((m) => m.kind === kind);

  const timers = { made: 0 };
  const [realTimeout, realInterval] = [globalThis.setTimeout, globalThis.setInterval];
  globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => ((timers.made += 1), realTimeout(...args))) as typeof setTimeout;
  globalThis.setInterval = ((...args: Parameters<typeof setInterval>) => ((timers.made += 1), realInterval(...args))) as typeof setInterval;

  try {
    await check("pure: the leader applies a tap, then sends it once on every direct link, none on a server link, and once to the room", () => {
      const [wifi, internet, server] = [fakeLink("wifi"), fakeLink("internet"), fakeLink("server")];
      const leader = phone("lee", [wifi, internet, server]);
      leader.sync.start(base());
      clock.now += 1000;
      const tapped = leader.sync.tap(op(leader.sync.state()!, { kind: "goTo", key: "b" }));
      assert.ok(tapped.ok, `the leader's own reduce takes the tap (${js(tapped)})`);
      const rev = leader.sync.state()!.rev;
      assert.equal(rev, 1);
      for (const link of [wifi, internet]) {
        const copies = link.sent.filter((m) => m.kind === "gig-state" && (m.state as GigState).rev === rev);
        assert.equal(copies.length, 1, `one copy of rev ${rev} on the ${link.route} link`);
        assert.equal((copies[0].state as GigState).last?.at, leader.sync.state()!.last?.at, "the copy is the leader's whole state");
      }
      assert.equal(server.sent.length, 0, "nothing on the server link: the room's forward carries that follower");
      const toRoom = sentKinds(leader.room.sent, "gig-op").filter((m) => (m.state as GigState).rev === rev);
      assert.equal(toRoom.length, 1, "one gig-op for rev 1 to the room");
      assert.equal((toRoom[0].op as Op).opId, `pure-${ops}`, "the room gets the op id it dedupes by");
    });

    await check("pure: the same rev on two links and the room copy applies once (make-before-break overlap)", () => {
      const state = F.reduce(base(), op(base(), { kind: "goTo", key: "c" }), { by: "lee", now: band(clock.now), lead: LEAD });
      assert.ok(state.ok);
      const [wifi, internet] = [fakeLink("wifi"), fakeLink("internet")];
      const follower = phone("fran", [wifi, internet]);
      wifi.deliver(copy(state.state));
      internet.deliver(copy(state.state));
      follower.room.deliver(copy(state.state));
      const results = follower.sync.heard().filter((h) => h.rev === state.state.rev).map((h) => h.result);
      assert.deepEqual(results, ["applied", "duplicate", "duplicate"], "applied on the first copy, dropped after");
      assert.equal(follower.sync.state()?.rev, state.state.rev);
      assert.equal(follower.changes(), 1, "the screen is told once");
    });

    await check("pure: a change from an old epoch is refused on a follower and on the leader who was taken over", () => {
      const start = base();
      const took = F.reduce(start, op(start, { kind: "takeOver" }), { by: "sam", now: band(clock.now), lead: LEAD });
      assert.ok(took.ok);
      let old = start;
      for (const key of ["b", "c", "d"]) {
        const next = F.reduce(old, op(old, { kind: "goTo", key }), { by: "lee", now: band((clock.now += 1000)), lead: LEAD });
        assert.ok(next.ok);
        old = next.state;
      }
      const wifi = fakeLink("wifi");
      const follower = phone("fran", [wifi]);
      follower.room.deliver(copy(took.state));
      wifi.deliver(copy(old));
      const last = follower.sync.heard().at(-1)!;
      assert.equal(last.result, "old-epoch", "the cut-off leader's higher rev at epoch 0 loses to epoch 1");
      assert.equal(follower.sync.state()?.leader, "sam");
      assert.equal(follower.sync.state()?.epoch, 1);

      const leader = phone("lee");
      leader.sync.start(start);
      leader.room.deliver(copy(took.state));
      assert.equal(leader.sync.state()?.leader, "sam", "the old leader hears the take-over and steps down");
      const sent = leader.room.sent.length;
      const stale = leader.sync.tap(op(start, { kind: "goTo", key: "b" }, 0));
      assert.deepEqual(stale, { ok: false, refused: "stale-epoch" }, "its own phone refuses an epoch-0 tap");
      assert.equal(leader.room.sent.length, sent, "and sends nothing");
    });

    await check("pure: a change heard 200 ms after its at is applied and logged 200 ms late", () => {
      const start = base();
      const moved = F.reduce(start, op(start, { kind: "goTo", key: "d" }), { by: "lee", now: band(clock.now), lead: LEAD });
      assert.ok(moved.ok);
      const follower = phone("gus", [fakeLink("wifi")]);
      follower.room.deliver(copy(start));
      clock.now = moved.state.last!.at + 200;
      follower.links[0].deliver(copy(moved.state));
      const heard = follower.sync.heard().at(-1)!;
      assert.equal(heard.result, "applied");
      assert.equal(heard.lateMs, 200, "logged 200 ms late");
      assert.equal(F.position(follower.sync.state()!, band(clock.now)).song.key, "d", "the next frame shows it");
      const onTime = F.reduce(moved.state, op(moved.state, { kind: "goTo", key: "a" }), { by: "lee", now: band(clock.now), lead: LEAD });
      assert.ok(onTime.ok);
      follower.links[0].deliver(copy(onTime.state));
      assert.ok(follower.sync.heard().at(-1)!.lateMs! <= 0, "a change heard before its at is not late");
    });

    await check("pure: a repeat opId changes nothing on the leader and sends nothing", () => {
      const wifi = fakeLink("wifi");
      const leader = phone("lee", [wifi]);
      leader.sync.start(base());
      const tap = op(leader.sync.state()!, { kind: "goTo", key: "b" });
      assert.ok(leader.sync.tap(tap).ok);
      const [rev, onLink, onRoom] = [leader.sync.state()!.rev, wifi.sent.length, leader.room.sent.length];
      assert.deepEqual(leader.sync.tap(tap), { ok: false, refused: "repeat" });
      assert.deepEqual([leader.sync.state()!.rev, wifi.sent.length, leader.room.sent.length], [rev, onLink, onRoom]);
    });

    await check("pure: a follower with no link and no room keeps the last state and says 'No signal · keeping the beat'", () => {
      const start = base();
      const wifi = fakeLink("wifi");
      const follower = phone("fran", [wifi]);
      follower.room.deliver(copy(start));
      assert.equal(follower.sync.words(), null, "nothing to say while linked");
      wifi.close();
      follower.room.state = "down";
      follower.room.deliver({ kind: "room-down" });
      assert.equal(follower.sync.words(), KEEPING_WORDS);
      assert.equal(follower.sync.state()?.rev, start.rev, "the last state is kept");
      follower.room.state = "open";
      assert.equal(follower.sync.words(), null, "back to nothing once the room is up");
    });

    await check("pure: the room's answer with no state reads 'Waiting for the leader'", () => {
      const follower = phone("fran");
      assert.deepEqual(sentKinds(follower.room.sent, "gig-state"), [{ kind: "gig-state", gigId: plan.gigId }], "the phone asks the room for its copy");
      follower.room.deliver(copy(null));
      assert.equal(follower.sync.state(), null);
      assert.equal(follower.sync.words(), WAITING_WORDS);
    });

    await check("pure: a leader cut off from the room sends its latest once when the room answers older, and nothing when the room is current", () => {
      const wifi = fakeLink("wifi");
      const leader = phone("lee", [wifi]);
      const start = base();
      leader.sync.start(start);
      leader.room.state = "down";
      for (const key of ["b", "c"]) assert.ok(leader.sync.tap(op(leader.sync.state()!, { kind: "goTo", key })).ok);
      const latest = leader.sync.state()!;
      assert.equal(wifi.sent.filter((m) => (m.state as GigState)?.rev === latest.rev).length, 1, "the links still carry it while the room is down");
      leader.room.state = "open";
      leader.room.sent.length = 0;
      leader.room.deliver({ kind: "hello", you: "s1", peers: [] });
      assert.equal(sentKinds(leader.room.sent, "gig-state").length, 1, "it asks the room for its copy on reconnect");
      leader.room.deliver(copy(start));
      const caughtUp = sentKinds(leader.room.sent, "gig-op");
      assert.equal(caughtUp.length, 1, "one catch-up send");
      assert.equal((caughtUp[0].state as GigState).rev, latest.rev, "carrying the latest state");
      leader.room.deliver(copy(latest));
      assert.equal(sentKinds(leader.room.sent, "gig-op").length, 1, "nothing more once the room is current");
    });

    await check("pure: closing stops listening on every link and the room", () => {
      const wifi = fakeLink("wifi");
      const follower = phone("gus", [wifi]);
      follower.sync.close();
      assert.equal(wifi.listeners.size, 0, "no listener left on the link");
      assert.equal(follower.room.listeners.size, 0, "no listener left on the room");
      wifi.deliver(copy(base()));
      assert.equal(follower.sync.state(), null);
      assert.equal(follower.changes(), 0);
    });

    await check("pure: the fan-out holds no timers, for 3 links and 200 changes", () => {
      const before = timers.made;
      const links = [fakeLink("wifi"), fakeLink("wifi"), fakeLink("internet")];
      const leader = phone("lee", links);
      const followers = links.map((link) => phone("fran", [link]));
      leader.sync.start(base());
      for (let i = 0; i < 200; i += 1) {
        clock.now += 50;
        assert.ok(leader.sync.tap(op(leader.sync.state()!, { kind: "section", index: i })).ok);
        for (const link of links) for (const message of link.sent.splice(0)) link.deliver(message);
      }
      assert.ok(followers.every((f) => f.sync.state()?.rev === 200), "every follower applied all 200");
      assert.equal(timers.made - before, 0, `timers started: ${timers.made - before}`);
    });

    // t951u P2-1: End racing the leader's tap. The room's ended copy is one rev on from what the room holds, so a phone
    // that already holds a tap the room never took is at or past that rev. An ended state must still end it.
    const { gigRelay } = await loadRelay();
    /** The real worker/room-relay.ts on a stand-in gigs row, serving each phone's fake room socket in order. */
    function bandRoom(phones: (ReturnType<typeof phone> & { me: string })[]) {
      const row = { leader: plan.leader, lineup: js(plan.lineup), status: "planned", state: js(base()) as string | null };
      const sql = {
        exec(query: string, ...args: unknown[]) {
          if (/^SELECT leader/.test(query)) return { toArray: () => [row] };
          if (/^UPDATE gigs SET state = \?/.test(query)) row.state = args[0] as string;
          return { toArray: () => [] };
        },
      };
      const open = () => phones.filter((p) => p.room.state === "open");
      /** What the room does with every send that reached it: answers asks, takes or refuses gig sends. */
      const serve = () => {
        for (const p of phones)
          for (const message of p.room.sent.splice(0)) {
            if (message.kind === "gig-state") p.room.deliver(gigRelay.copy(sql, plan.gigId) as Message);
            if (message.kind !== "gig-op" && message.kind !== "gig-start") continue;
            const taken = gigRelay.take(sql, plan.gigId, p.me, message, clock.now);
            if (taken.stored) for (const q of open()) q.room.deliver(taken.copy as Message);
            else p.room.deliver({ kind: "gig-refused", opId: (message.op as Op | undefined)?.opId ?? null, refused: taken.refused });
          }
      };
      /** Room.gigEnd: the row ends, then the relay's ended copy goes to every open gig socket. */
      const end = () => {
        row.status = "ended";
        const ended = gigRelay.end(sql, plan.gigId);
        if (ended) for (const q of open()) q.room.deliver(ended as Message);
      };
      serve();
      return { row, serve, end };
    }
    /** Every send on the shared Wi-Fi link reaches both ends, until nothing more is sent. */
    const flush = (link: ReturnType<typeof fakeLink>) => {
      for (let i = 0; link.sent.length && i < 20; i += 1) for (const message of link.sent.splice(0)) link.deliver(message);
    };
    const said = (p: ReturnType<typeof phone>) => `${p.sync.state()?.status} rev ${p.sync.state()?.rev}`;
    function endRace(race: "lee-room-down" | "op-in-flight" | "ended-before-relay") {
      const wifi = fakeLink("wifi");
      const lee = Object.assign(phone("lee", [wifi]), { me: "lee" });
      const fran = Object.assign(phone("fran", [wifi]), { me: "fran" });
      const room = bandRoom([lee, fran]);
      assert.equal(lee.sync.state()?.status, "live", "Lee holds the room's live copy");
      clock.now += 1000;
      if (race === "lee-room-down") lee.room.state = "down";
      if (race === "ended-before-relay") room.row.status = "ended";
      assert.ok(lee.sync.tap(op(lee.sync.state()!, { kind: "goTo", key: "b" })).ok, "Lee's own reduce takes Next");
      const live = lee.sync.state()!;
      flush(wifi);
      assert.equal(said(fran), `live rev ${live.rev}`, "Fran follows Lee's Next over Wi-Fi");
      if (race !== "ended-before-relay") room.end();
      if (race === "lee-room-down") {
        lee.room.state = "open";
        lee.room.deliver({ kind: "hello" });
      }
      room.serve();
      flush(wifi);
      return { lee, fran, wifi, live };
    }
    const bothEnded = ({ lee, fran }: ReturnType<typeof endRace>) => {
      assert.equal(lee.sync.state()?.status, "ended", `Lee's phone ends (${said(lee)})`);
      assert.equal(fran.sync.state()?.status, "ended", `Fran's phone ends (${said(fran)})`);
    };
    const staysEnded = ({ lee, fran, wifi, live }: ReturnType<typeof endRace>) => {
      wifi.deliver(copy({ ...live, rev: live.rev + 3 }));
      assert.equal(fran.sync.state()?.status, "ended", `a live copy at a higher rev leaves Fran ended (${said(fran)})`);
      wifi.sent.length = 0;
      lee.room.sent.length = 0;
      const next = lee.sync.tap(op(lee.sync.state()!, { kind: "goTo", key: "c" }));
      assert.deepEqual(next, { ok: false, refused: "ended" }, "Lee's next tap is refused ended");
      assert.equal(wifi.sent.length, 0, "Lee sends nothing more on Wi-Fi");
      assert.equal(sentKinds(lee.room.sent, "gig-op").length, 0, "Lee sends nothing more to the room");
    };

    await check("pure t951u: Lee taps Next while his room socket is down, the admin ends, his socket comes back: Lee and Fran (on Wi-Fi) both end", () => {
      bothEnded(endRace("lee-room-down"));
    });
    await check("pure t951u: after that End, a live copy at a higher rev does not revive Fran, and Lee's next tap goes nowhere", () => {
      staysEnded(endRace("lee-room-down"));
    });
    await check("pure t951u: Lee taps Next, Fran gets it on Wi-Fi, End reaches the room before Lee's op: both end and the room refuses the op 'ended'", () => {
      const race = endRace("op-in-flight");
      bothEnded(race);
      assert.equal(race.lee.sync.refused().at(-1)?.refused, "ended", `the room refused Lee's op (${js(race.lee.sync.refused())})`);
    });
    await check("pure t951u: after End beat Lee's op, a live copy at a higher rev does not revive Fran, and Lee's next tap goes nowhere", () => {
      staysEnded(endRace("op-in-flight"));
    });
    await check("pure t951u: a room that ended the gig but still holds a live copy refuses Lee's tap 'ended', and that refusal ends Lee and Fran", () => {
      const race = endRace("ended-before-relay");
      assert.equal(race.lee.sync.refused().at(-1)?.refused, "ended", `the room refused Lee's op (${js(race.lee.sync.refused())})`);
      bothEnded(race);
    });
    /** Lee, cut off at epoch 0, ends his own copy while Fran follows Sam's epoch-1 take-over, over one peer route. */
    const cutOffEnd = (route: "wifi" | "internet") => {
      const wifi = fakeLink(route);
      const lee = phone("lee", [wifi]);
      const fran = phone("fran", [wifi]);
      lee.sync.start(base());
      flush(wifi);
      clock.now += 1000;
      const took = F.reduce(fran.sync.state()!, op(fran.sync.state()!, { kind: "takeOver" }), { by: "sam", now: band(clock.now), lead: LEAD });
      assert.ok(took.ok, "Sam, the backup, may take over");
      fran.room.deliver(copy(took.state) as Message);
      assert.equal(fran.sync.state()?.epoch, 1, "Fran follows Sam at epoch 1");
      assert.ok(lee.sync.tap(op(lee.sync.state()!, { kind: "end" })).ok, "Lee, cut off at epoch 0, may end his own copy");
      flush(wifi);
      assert.equal(lee.sync.state()?.status, "ended");
      assert.equal(`${fran.sync.state()?.status} epoch ${fran.sync.state()?.epoch} leader ${fran.sync.state()?.leader}`, "live epoch 1 leader sam", "Fran stays with Sam's live gig");
      assert.equal(fran.sync.heard().at(-1)?.result, "old-epoch", "Fran drops Lee's ended copy as old-epoch");
    };
    await check("pure t951u: a cut-off epoch-0 leader's own End over Wi-Fi does not end a follower of the backup's take-over", () => {
      cutOffEnd("wifi");
    });
    await check("pure t951u: a cut-off epoch-0 leader's own End over the internet does not end a follower of the backup's take-over", () => {
      cutOffEnd("internet");
    });
    await check("pure t951u: Sam, the backup, takes over while his room socket is down, Lee and Fran follow on Wi-Fi, the admin ends: all three end", () => {
      const wifi = fakeLink("wifi");
      const [lee, fran, sam] = ["lee", "fran", "sam"].map((me) => Object.assign(phone(me, [wifi]), { me }));
      const room = bandRoom([lee, fran, sam]);
      clock.now += 1000;
      sam.room.state = "down";
      assert.ok(sam.sync.tap(op(sam.sync.state()!, { kind: "takeOver" })).ok, "Sam's own reduce takes the take-over");
      flush(wifi);
      const who = (p: ReturnType<typeof phone>) => `${p.sync.state()?.status} epoch ${p.sync.state()?.epoch} leader ${p.sync.state()?.leader}`;
      assert.equal(who(fran), "live epoch 1 leader sam", "Fran follows Sam's take-over over Wi-Fi");
      room.end();
      room.serve();
      flush(wifi);
      assert.equal(lee.sync.state()?.status, "ended", `the room's ended copy ends Lee while Sam is offline (${who(lee)})`);
      assert.equal(fran.sync.state()?.status, "ended", `the room's ended copy ends Fran while Sam is offline (${who(fran)})`);
      sam.room.state = "open";
      sam.room.deliver({ kind: "hello" });
      room.serve();
      flush(wifi);
      assert.equal(sam.sync.state()?.status, "ended", `Sam's phone ends, from Lee and Fran's ended copy on Wi-Fi (${who(sam)})`);
      wifi.deliver(copy({ ...sam.sync.state()!, status: "live", rev: sam.sync.state()!.rev + 3 }));
      assert.equal(fran.sync.state()?.status, "ended", `a live epoch-1 copy at a higher rev leaves Fran ended (${who(fran)})`);
    });
    await check("pure t951u: Sam takes over alone while his room socket is down, the admin ends, his socket comes back: Sam's phone ends and his next tap goes nowhere", () => {
      const wifi = fakeLink("wifi");
      const sam = Object.assign(phone("sam", [wifi]), { me: "sam" });
      const room = bandRoom([sam]);
      const who = () => `${sam.sync.state()?.status} epoch ${sam.sync.state()?.epoch} leader ${sam.sync.state()?.leader}`;
      clock.now += 1000;
      sam.room.state = "down";
      assert.ok(sam.sync.tap(op(sam.sync.state()!, { kind: "takeOver" })).ok, "Sam's own reduce takes the take-over");
      assert.equal(who(), "live epoch 1 leader sam", "Sam leads his own take-over");
      room.end();
      room.serve();
      assert.equal(sam.sync.state()?.status, "live", "Sam, offline, has not heard the End yet");
      sam.room.state = "open";
      sam.room.deliver({ kind: "hello" });
      room.serve();
      assert.equal(sam.sync.state()?.status, "ended", `Sam's phone ends when his socket comes back (${who()})`);
      wifi.sent.length = 0;
      sam.room.sent.length = 0;
      assert.deepEqual(sam.sync.tap(op(sam.sync.state()!, { kind: "goTo", key: "b" })), { ok: false, refused: "ended" }, "Sam's next tap is refused ended");
      assert.equal(wifi.sent.length + sentKinds(sam.room.sent, "gig-op").length, 0, "Sam sends nothing more");
    });

    // t951u P2-1, the reviewer's seeded "gig ends mid-change" property (PR #155 verify, end-fuzz.mjs) as a project case.
    // Four phones on the real gigSync, the real room-relay on a stand-in gigs row. Each pair of phones gets one peer
    // route, Wi-Fi or internet, picked per run; every link is a FIFO (a data channel is ordered). Room sockets drop and
    // come back with hello, the room serves sends in random order, the admin, the backup and whoever leads their own
    // copy tap take-overs and Ends. After a full drain every phone must hold what the room holds: ended if the room's
    // gig ended, live if it did not. And the room's word that the gig ended must end a live phone on the spot.
    const FUZZ_SEED = 155;
    const FUZZ_RUNS = 1000;
    const FUZZ_NAMES = ["lee", "sam", "fran", "gus"];
    const fuzzRng = (seed: number) => {
      let s = seed >>> 0 || 1;
      return () => {
        s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
        s ^= s + Math.imul(s ^ (s >>> 7), 61 | s);
        return ((s ^ (s >>> 14)) >>> 0) / 4294967296;
      };
    };
    type FuzzPhone = { me: string; room: ReturnType<typeof fuzzSocket>; sync: ReturnType<typeof F.gigSync> };
    function fuzzSocket() {
      const listeners = new Set<(message: Message) => void>();
      const socket = {
        state: "open" as "open" | "down",
        toRoom: [] as Message[],
        fromRoom: [] as Message[],
        listeners,
        send(message: Message) {
          if (socket.state !== "open") return false;
          socket.toRoom.push(message);
          return true;
        },
        listen(cb: (message: Message) => void) {
          listeners.add(cb);
          return () => listeners.delete(cb);
        },
      };
      return socket;
    }
    /** One seeded run. `roomEnd` puts the End route at a random step; otherwise only the phones' own Ends can end it. */
    function endFuzz(seed: number, roomEnd: boolean) {
      const r = fuzzRng(seed);
      const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
      const at = { now: 10_000 };
      const fuzzPlan = { ...plan, gigId: "gig-fuzz", lineup: FUZZ_NAMES };
      const row = { leader: "lee", lineup: js(FUZZ_NAMES), status: "planned", state: js(F.startGig({ ...fuzzPlan, now: band(at.now) })) };
      const opIds = new Set<unknown>();
      const sql = {
        exec(query: string, ...args: unknown[]) {
          if (/^SELECT leader/.test(query)) return { toArray: () => [row] };
          if (/^SELECT 1 FROM gig_ops/.test(query)) return { toArray: () => (opIds.has(args[1]) ? [1] : []) };
          if (/^INSERT INTO gig_ops/.test(query)) opIds.add(args[1]);
          if (/^UPDATE gigs SET state = \?/.test(query)) row.state = args[0] as string;
          return { toArray: () => [] };
        },
      };
      // queue[a][b] is the FIFO from a to b, hears[`${b}<${a}`] is what b hears from a, on the pair's one route.
      const queue: Record<string, Record<string, Message[]>> = {};
      const hears: Record<string, Set<(message: unknown) => void>> = {};
      const routes: Record<string, "wifi" | "internet"> = {};
      const ends: Record<string, unknown[]> = {};
      for (const a of FUZZ_NAMES) [queue[a], ends[a]] = [{}, []];
      FUZZ_NAMES.forEach((a, i) => FUZZ_NAMES.slice(i + 1).forEach((b) => (routes[`${a}|${b}`] = routes[`${b}|${a}`] = pick(["wifi", "internet"]))));
      for (const a of FUZZ_NAMES)
        for (const b of FUZZ_NAMES) {
          if (a === b) continue;
          queue[a][b] = [];
          const heard = (hears[`${a}<${b}`] = new Set());
          ends[a].push({ route: routes[`${a}|${b}`], state: "open", reason: null, send: (m: Message) => queue[a][b].push(m), onMessage: (cb: (message: unknown) => void) => (heard.add(cb), () => heard.delete(cb)), ping: () => Promise.reject(new Error("no ping in the property")), close() {} });
        }
      const phones: FuzzPhone[] = FUZZ_NAMES.map((me) => {
        const room = fuzzSocket();
        const sync = F.gigSync({ me, gigId: fuzzPlan.gigId, room: room as never, links: () => ends[me] as never, bandNow: () => band(at.now), lead: () => LEAD, onChange: () => {} });
        sync.relink();
        return { me, room, sync };
      });
      const late: string[] = [];
      const deliverRoom = (p: FuzzPhone) => {
        const message = p.room.fromRoom.shift();
        if (!message || p.room.state !== "open") return;
        const was = p.sync.state()?.status;
        for (const cb of [...p.room.listeners]) cb(message);
        const says = (message.kind === "gig-state" && (message.state as GigState | null)?.status === "ended") || (message.kind === "gig-refused" && message.refused === "ended");
        if (says && was === "live" && p.sync.state()?.status !== "ended") late.push(`${p.me} stayed live on the room's ${message.kind}`);
      };
      const toOpen = (message: Message) => phones.forEach((p) => p.room.state === "open" && p.room.fromRoom.push(message));
      const serveOne = (p: FuzzPhone) => {
        const message = p.room.toRoom.shift();
        if (!message) return;
        if (message.kind === "gig-state") return void p.room.fromRoom.push(gigRelay.copy(sql as never, fuzzPlan.gigId) as Message);
        if (message.kind !== "gig-op" && message.kind !== "gig-start") return;
        const taken = gigRelay.take(sql as never, fuzzPlan.gigId, p.me, message as never, at.now);
        if (taken.stored) toOpen(taken.copy as Message);
        else p.room.fromRoom.push({ kind: "gig-refused", opId: (message.op as Op | undefined)?.opId ?? null, refused: taken.refused });
      };
      const peerOne = (a: string, b: string) => {
        const message = queue[a][b].shift();
        if (message) for (const cb of [...hears[`${b}<${a}`]]) cb(message);
      };
      const up = (p: FuzzPhone) => {
        if (p.room.state === "open") return;
        p.room.state = "open";
        p.room.fromRoom.length = 0;
        p.room.fromRoom.push({ kind: "hello" });
      };
      const down = (p: FuzzPhone) => {
        p.room.state = "down";
        p.room.fromRoom.length = 0;
      };
      let made = 0;
      const tap = (p: FuzzPhone, body: Body) => {
        const s = p.sync.state();
        if (s) p.sync.tap({ ...body, opId: `fuzz-${seed}-${(made += 1)}`, epoch: s.epoch } as Op);
      };
      phones.forEach((p) => p.room.fromRoom.push({ kind: "hello" }));
      const steps = 20 + Math.floor(r() * 60);
      const endAt = roomEnd ? Math.floor(r() * steps) : -1;
      for (let i = 0; i < steps; i += 1) {
        at.now += 50 + Math.floor(r() * 400);
        if (i === endAt) {
          row.status = "ended";
          const ended = gigRelay.end(sql as never, fuzzPlan.gigId);
          if (ended) toOpen(ended as Message);
        }
        const x = r();
        const p = pick(phones);
        if (x < 0.22) tap(p, pick<Body>([{ kind: "goTo", key: pick(fuzzPlan.order) }, { kind: "section", index: Math.floor(r() * 5) }]));
        else if (x < 0.27) tap(pick(phones.filter((o) => o.me === fuzzPlan.admin || o.me === fuzzPlan.backup)), { kind: "takeOver" });
        else if (x < 0.3) {
          const leading = phones.filter((o) => o.sync.state()?.leader === o.me);
          if (leading.length) tap(pick(leading), { kind: "end" });
        } else if (x < 0.37) (p.room.state === "open" ? down : up)(p);
        else if (x < 0.55) serveOne(p);
        else if (x < 0.72) deliverRoom(p);
        else peerOne(p.me, pick(phones.filter((o) => o !== p)).me);
      }
      // The drain: every socket comes back, then everything in flight is delivered until nothing moves.
      phones.forEach(up);
      let quiet = false;
      for (let round = 0; round < 500 && !quiet; round += 1) {
        quiet = true;
        for (const p of phones) {
          if (p.room.toRoom.length) {
            serveOne(p);
            quiet = false;
          }
          if (p.room.fromRoom.length) {
            deliverRoom(p);
            quiet = false;
          }
          for (const b of FUZZ_NAMES) {
            if (b === p.me || !queue[p.me][b].length) continue;
            peerOne(p.me, b);
            quiet = false;
          }
        }
      }
      const held = JSON.parse(row.state) as GigState;
      const roomEnded = row.status === "ended" || held.status === "ended";
      const said = (s: GigState | null) => `${s?.status} epoch ${s?.epoch} rev ${s?.rev} leader ${s?.leader}`;
      const wrong = phones.filter((p) => (p.sync.state()?.status === "ended") !== roomEnded);
      const where = FUZZ_NAMES.flatMap((a, i) => FUZZ_NAMES.slice(i + 1).map((b) => `${a}-${b} ${routes[`${a}|${b}`]}`)).join(", ");
      const why = wrong.length || late.length || !quiet ? `seed ${seed}: room ${said(held)}; ${phones.map((p) => `${p.me} ${said(p.sync.state())}`).join("; ")}; ${late.join("; ") || "no late End"}; ${quiet ? "drained" : "never drained"}; routes ${where}` : null;
      return { roomEnded, why, routes: Object.values(routes) };
    }
    function fuzzCase(roomEnd: boolean) {
      const failed: string[] = [];
      const seen = { wifi: 0, internet: 0, roomEnded: 0 };
      for (let i = 0; i < FUZZ_RUNS; i += 1) {
        const run = endFuzz(FUZZ_SEED * 1_000_003 + i, roomEnd);
        if (run.why) failed.push(run.why);
        if (run.roomEnded) seen.roomEnded += 1;
        for (const route of run.routes) seen[route] += 1;
      }
      assert.ok(seen.wifi > 0 && seen.internet > 0, `both peer routes were played (${js(seen)})`);
      assert.equal(failed.length, 0, `${failed.length} of ${FUZZ_RUNS} seeded runs (seed ${FUZZ_SEED}) broke the property; first: ${failed.slice(0, 3).join(" | ")}`);
      return seen;
    }
    await check(`pure t951u property: the gig ends in the room mid-change, ${FUZZ_RUNS} seeded runs over random Wi-Fi and internet routes: after the drain every phone is ended`, () => {
      const seen = fuzzCase(true);
      assert.equal(seen.roomEnded, FUZZ_RUNS, "the room ended the gig in every run");
    });
    await check(`pure t951u property: no End from the room, only the phones' own, ${FUZZ_RUNS} seeded runs over random Wi-Fi and internet routes: no follower of a live leader ends`, () => {
      const seen = fuzzCase(false);
      assert.ok(seen.roomEnded < FUZZ_RUNS, `the room kept the gig live in some runs (${js(seen)})`);
    });
  } finally {
    globalThis.setTimeout = realTimeout;
    globalThis.setInterval = realInterval;
  }
}

// ---------------------------------------------------------------- the network pieces this machine plays

const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((net) => net?.family === "IPv4" && !net.internal)?.address;

/** A STUN binding responder (RFC 5389), the free public STUN server a direct internet link finds its address with. */
async function startStun() {
  const socket = createSocket("udp4");
  socket.on("message", (message, from) => {
    if (message.length < 20 || message.readUInt16BE(0) !== 0x0001 || from.family !== "IPv4") return;
    const attribute = Buffer.alloc(12);
    attribute.writeUInt16BE(0x0020, 0);
    attribute.writeUInt16BE(8, 2);
    attribute.writeUInt8(1, 5);
    attribute.writeUInt16BE(from.port ^ 0x2112, 6);
    from.address.split(".").forEach((part, i) => attribute.writeUInt8(Number(part) ^ [0x21, 0x12, 0xa4, 0x42][i], 8 + i));
    const head = Buffer.alloc(20);
    head.writeUInt16BE(0x0101, 0);
    head.writeUInt16BE(attribute.length, 2);
    message.copy(head, 4, 4, 20);
    socket.send(Buffer.concat([head, attribute]), from.port, from.address);
  });
  await new Promise<void>((done) => socket.bind(0, "0.0.0.0", done));
  return { url: `stun:${lanAddress}:${socket.address().port}`, close: () => socket.close() };
}

// ---------------------------------------------------------------- the harness page each phone opens

/**
 * Runs before any app code: counts live timers, keeps every peer connection and data channel, drops host candidates
 * while `__blockLocal` is on (a Wi-Fi that keeps phones apart), and holds every inbound socket and channel message
 * for `__delayMs` (a slow network). The hold uses the browser's own timer, so it is not counted as the app's.
 */
const PAGE_HOOKS = `
window.__timers = new Set();
const setT = window.setTimeout, clearT = window.clearTimeout, setI = window.setInterval, clearI = window.clearInterval;
window.setTimeout = (fn, ms, ...args) => { const id = setT(() => { window.__timers.delete("t" + id); typeof fn === "function" ? fn(...args) : 0; }, ms); window.__timers.add("t" + id); return id; };
window.clearTimeout = (id) => { window.__timers.delete("t" + id); clearT(id); };
window.setInterval = (fn, ms, ...args) => { const id = setI(fn, ms, ...args); window.__timers.add("i" + id); return id; };
window.clearInterval = (id) => { window.__timers.delete("i" + id); clearI(id); };
window.__pcs = []; window.__dcs = []; window.__blockLocal = false; window.__delayMs = 0;
const Peer = window.RTCPeerConnection;
window.RTCPeerConnection = class extends Peer {
  constructor(config) { super(config); window.__pcs.push(this); }
  createDataChannel(...args) { const dc = super.createDataChannel(...args); window.__dcs.push(dc); return dc; }
  addEventListener(type, listener, options) {
    if (type === "datachannel") return super.addEventListener(type, (event) => { window.__dcs.push(event.channel); listener(event); }, options);
    if (type !== "icecandidate") return super.addEventListener(type, listener, options);
    return super.addEventListener(type, (event) => { if (window.__blockLocal && event.candidate && event.candidate.type === "host") return; listener(event); }, options);
  }
  set onicecandidate(listener) { this.addEventListener("icecandidate", listener); }
};
const held = (proto) => { const add = proto.addEventListener; proto.addEventListener = function (type, listener, options) {
  if (type !== "message") return add.call(this, type, listener, options);
  return add.call(this, type, (event) => (window.__delayMs > 0 ? setT(() => listener.call(this, event), window.__delayMs) : listener.call(this, event)), options);
}; };
held(RTCDataChannel.prototype); held(WebSocket.prototype);
`;

function harnessEntry(dir: string) {
  const from = (file: string) => relative(dir, join(root, file)).replaceAll("\\", "/");
  return `
import { linkToLeader } from ${js(from("src/links/attempt.ts"))};
import { roomLine } from ${js(from("src/links/server-link.ts"))};
import { gigSync } from ${js(from("src/leader-fanout.ts"))};
import { roomClock } from ${js(from("src/links/room-clock.ts"))};
import { startGig, reduce, position } from ${js(from("src/gig-state.ts"))};
import { bandNow, beatTime } from ${js(from("src/band-time.ts"))};

const LEAD = ${LEAD};
let room = null, links = null, sync = null, me = null, gigId = null, taps = 0, frame = 0, raf = 0, roomTime = null;
let applied = [], shown = [], clicks = [], lastTap = null, saved = null, shownKey = null, lastBeat = null, appliedRev = -1;
const localNow = () => performance.timeOrigin + performance.now();
const now = () => (!links || links.leading() ? localNow() : bandNow(links.clock(), localNow()) ?? localNow());
const openLinks = () => (links ? [links.attempt().chosen, ...links.followers()].filter(Boolean) : []);
const gridAt = (state, t) => { let grid = null; for (const step of state.click) if (step.at <= t) grid = step.value; return grid; };
const keep = (list, entry) => { list.push(entry); if (list.length > 2000) list.shift(); };

/** Every frame shows position(state, band now), as the gig screen does, and logs each song shown and each click. */
function frameLoop() {
  raf = requestAnimationFrame(frameLoop);
  frame += 1;
  const state = sync?.state();
  if (!state) return;
  const t = now();
  const p = position(state, t);
  if (p.song.key !== shownKey) { shownKey = p.song.key; keep(shown, { frame, key: p.song.key, rev: state.rev }); }
  const beat = p.beat ? p.beat.bar + ":" + p.beat.beat : null;
  if (beat === lastBeat) return;
  lastBeat = beat;
  if (!p.beat) return;
  const grid = gridAt(state, t);
  const index = (p.beat.bar - grid.firstBar) * grid.beatsPerBar + p.beat.beat;
  keep(clicks, { index, bar: p.beat.bar, beat: p.beat.beat, at: beatTime(grid, index), shownAt: t, rev: state.rev });
}

const copyOn = (state) => { for (const link of openLinks()) if (link.state === "open" && link.route !== "server") link.send({ kind: "gig-state", state, at: now() }); };

window.harness = {
  start({ bandId, gigId: gig, me: who, stun, rows }) {
    me = who; gigId = gig; taps = 0; applied = []; shown = []; clicks = []; lastTap = null; shownKey = null; lastBeat = null; appliedRev = -1;
    room = roomLine(location.origin.replace(/^http/, "ws") + "/api/rooms/" + bandId);
    links = linkToLeader({ room, gigId, stun, rows, onChange: () => sync?.relink() });
    sync = gigSync({ me, gigId, room, links: openLinks, bandNow: now, lead: () => LEAD, onChange: () => {
      const state = sync.state();
      if (state && state.rev !== appliedRev) { appliedRev = state.rev; keep(applied, { frame, rev: state.rev, epoch: state.epoch }); }
    } });
    if (!raf) frameLoop();
  },
  begin(plan) { sync.start(startGig({ ...plan, gigId, leader: me, route: "auto", scrollAlong: true, now: now() })); },
  tap(body) {
    const state = sync.state();
    const op = { ...body, opId: me + "-" + (taps += 1), epoch: body.epoch ?? state.epoch };
    const out = sync.tap(op);
    if (!out.ok) return { ok: false, refused: out.refused, opId: op.opId };
    lastTap = { op, state: out.state };
    return { ok: true, opId: op.opId, rev: out.state.rev, at: out.state.last ? out.state.last.at : null };
  },
  tapAgain() { const out = sync.tap(lastTap.op); return out.ok ? { ok: true } : { ok: false, refused: out.refused }; },
  resendLast(changed) {
    const state = changed ? { ...lastTap.state, rev: lastTap.state.rev + 1 } : lastTap.state;
    room.send({ kind: "gig-op", op: lastTap.op, state, at: now() });
    if (!changed) copyOn(state);
  },
  raw(message) { return room.send(message); },
  save() { saved = sync.state(); },
  /** The old leader who never heard the take-over: its own reduce on the state it last had, sent the way the fan-out sends. */
  staleTap(body) {
    const op = { ...body, opId: me + "-" + (taps += 1), epoch: saved.epoch };
    const out = reduce(saved, op, { by: me, now: now(), lead: LEAD });
    if (!out.ok) return { ok: false, refused: out.refused };
    saved = out.state;
    room.send({ kind: "gig-op", op, state: out.state, at: now() });
    copyOn(out.state);
    return { ok: true, opId: op.opId, rev: out.state.rev, epoch: out.state.epoch };
  },
  switchToInternet() { window.__blockLocal = true; for (const dc of window.__dcs) dc.close(); },
  delay(ms) { window.__delayMs = ms; },
  /** The Room's clock, which every phone in a gig reads, kept the way src/gig-live-model.ts keeps it. */
  keepRoomTime() { roomTime = roomClock(room, gigId, () => {}); },
  stopRoomTime() { roomTime.close(); roomTime = null; },
  /** How far the Room's clock on this page is from Date.now(), read just as Date.now() ticks over. Null until it settles. */
  clockOffsets(count) {
    return Array.from({ length: count }, () => {
      const t = Date.now();
      while (Date.now() === t);
      const band = bandNow(roomTime.clock(), localNow());
      return band === null ? null : band - (t + 1);
    });
  },
  view() {
    const state = sync ? sync.state() : null;
    const chosen = links ? links.attempt().chosen : null;
    return {
      leading: links ? links.leading() : false,
      chosen: chosen && { route: chosen.route, state: chosen.state },
      followers: links ? links.followers().map((link) => ({ route: link.route, state: link.state })) : [],
      state: state && { gigId: state.gigId, rev: state.rev, epoch: state.epoch, leader: state.leader, lastAt: state.last ? state.last.at : null, key: state.current[state.current.length - 1].value, click: state.click[state.click.length - 1].value },
      words: sync ? sync.words() : null,
      heard: sync ? sync.heard().map((h) => ({ ...h })) : [],
      refused: sync ? sync.refused().map((r) => ({ ...r })) : [],
      applied, shown, clicks, frame,
      timers: window.__timers.size,
    };
  },
  close() { sync?.close(); links?.close(); room?.close(); sync = links = room = null; if (raf) cancelAnimationFrame(raf); raf = 0; window.__blockLocal = false; window.__delayMs = 0; },
};
`;
}

function writeHarness() {
  const dir = mkdtempSync(join(tmpdir(), "check-fanout-page-"));
  writeFileSync(join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><title>fanout</title><script>${PAGE_HOOKS}</script><script type="module" src="./harness.ts"></script>`);
  writeFileSync(join(dir, "harness.ts"), harnessEntry(dir));
  return dir;
}

// ---------------------------------------------------------------- the band, the gig, the phones

type Summary = { gigId: string; rev: number; epoch: number; leader: string; lastAt: number | null; key: string; click: { bpm: number; beatsPerBar: number; startAt: number; firstBar: number } | null };
type HeardEntry = { rev: number; epoch: number; result: string; via: string; heardAt: number | null; lateMs: number | null };
type View = {
  leading: boolean;
  chosen: { route: string; state: string } | null;
  followers: { route: string; state: string }[];
  state: Summary | null;
  words: string | null;
  heard: HeardEntry[];
  refused: { opId: string | null; refused: string }[];
  applied: { frame: number; rev: number; epoch: number }[];
  shown: { frame: number; key: string; rev: number }[];
  clicks: { index: number; bar: number; beat: number; at: number; shownAt: number; rev: number }[];
  frame: number;
  timers: number;
};
type Tap = { ok: boolean; refused?: string; opId: string; rev?: number; at?: number | null; epoch?: number };

const view = (site: Site) => site.evaluate<View>("window.harness.view()");
const call = <T>(site: Site, expression: string) => site.evaluate<T>(`window.harness.${expression}`);

async function until<T>(what: string, read: () => Promise<T>, ok: (value: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const seen = await read().catch(() => null);
    if (seen !== null && ok(seen)) return seen;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}: ${String(js(seen)).slice(0, 1500)}`);
    await sleep(50);
  }
}

const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const song = (({ id: _id, ...content }) => content)(seed.songs[0]);

await check("pure part loads", async () => {
  await pureChecks();
});

const pageDir = writeHarness();
const sockets: WebSocket[] = [];
const stun = await startStun();
let apiBase = "";
let origin = "";
const sites: Site[] = [];
let stopWorker = async () => {};

type Player = Awaited<ReturnType<typeof passwordPlayer>>;
type Opened = { ws: WebSocket; hello: Record<string, unknown> | null; received: Record<string, any>[]; closed: Promise<number> };

/** A phone's room socket from Node, sending the app's Origin and the player's cookie. */
function socket(player: Pick<Player, "cookie" | "socketUrl">, bandId: string): Promise<Opened> {
  const ws = new WebSocket(player.socketUrl(bandId), { headers: { origin, cookie: player.cookie } } as unknown as string[]);
  sockets.push(ws);
  const received: Record<string, any>[] = [];
  const closed = new Promise<number>((done) => ws.addEventListener("close", (event) => done(event.code)));
  ws.addEventListener("message", (event) => received.push(JSON.parse(String(event.data))));
  return new Promise((done) => {
    const timer = setTimeout(() => done({ ws, hello: null, received, closed }), 5000);
    ws.addEventListener("message", () => (clearTimeout(timer), done({ ws, hello: received[0] ?? null, received, closed })), { once: true });
    ws.addEventListener("close", () => (clearTimeout(timer), done({ ws, hello: null, received, closed })), { once: true });
  });
}

const message = (opened: Opened, what: string, ok: (m: Record<string, any>) => boolean, timeoutMs = 5000) =>
  until(what, async () => opened.received.find(ok) ?? null, (m) => m !== null, timeoutMs);

/** The close code the server sent. The local dev proxy holds TCP open after a server close, so the client finishes it. */
async function serverClose(opened: Opened, label: string): Promise<number> {
  for (const end = Date.now() + 5000; opened.ws.readyState === WebSocket.OPEN; await sleep(50)) {
    if (Date.now() > end) throw new Error(`timed out waiting for the room to close ${label}`);
  }
  opened.ws.close();
  return opened.closed;
}

async function signIn(site: Site, player: Player) {
  const cut = player.cookie.indexOf("=");
  const [name, value] = [player.cookie.slice(0, cut), player.cookie.slice(cut + 1)];
  await site.send("Network.setCookie", { name, value, url: origin, httpOnly: true, secure: true, sameSite: "Lax" });
  await site.send("Page.navigate", { url: `${origin}/` });
  for (const end = Date.now() + 15_000; !(await site.evaluate<boolean>("!!window.harness").catch(() => false)); await sleep(100)) {
    if (Date.now() > end) throw new Error("the harness page never loaded");
  }
}

try {
  assert.ok(lanAddress, "this machine has a network address for host candidates");
  const names = ["leader", "fran", "gus", "sam"];
  for (const name of names) sites.push(await openSite(pageDir, `check-fanout-${name}`, () => apiBase));
  const [leaderSite, franSite, gusSite, samSite] = sites;
  origin = leaderSite.origin;
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
  apiBase = base;
  stopWorker = () => worker.dispose();

  const lee = await passwordPlayer(base, origin, "Lee Leader", "leeleader");
  const fran = await passwordPlayer(base, origin, "Fran Wifi", "franwifi");
  const gus = await passwordPlayer(base, origin, "Gus Wifi", "guswifi");
  const sam = await passwordPlayer(base, origin, "Sam Server", "samserver");
  const ben = await passwordPlayer(base, origin, "Ben Bench", "benbench");
  const bandId = (await lee.call("/api/bands/create", { name: "The Fan-out Testers" })).body.bandId as string;
  const invite = (await lee.call("/api/codes", { kind: "band", bandId })).body.code as string;
  for (const member of [fran, gus, sam, ben]) assert.equal((await member.call("/api/bands/join", { code: invite })).status, 200, `${member.name} joins`);
  const shared = await lee.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null });
  const setlist = await lee.call("/api/bands/library/share-setlist", { bandId, name: "Fan-out set", songIds: [shared.body.songId], tags: [], choice: "public", localId: null });
  const lineup = [lee, fran, gus, sam].map((p) => p.userId);
  const planGig = async (name: string, leader: Player, backup: Player, people: string[]) => {
    const planned = await lee.call("/api/bands/gig/plan", { bandId, setlistId: setlist.body.setlistId, name, date: todayPlus(14), lineup: people, leader: leader.userId, backup: backup.userId });
    assert.equal(planned.status, 200, `Lee plans ${name} (${js(planned.body)})`);
    return planned.body.gig.gigId as string;
  };
  const gigId = await planGig("Friday fan-out", lee, sam, lineup);
  const order = ["s1", "s2", "s3", "s4", "s5", "s6"];

  for (const [site, player] of [[leaderSite, lee], [franSite, fran], [gusSite, gus], [samSite, sam]] as const) await signIn(site, player);

  type Start = { me: string; rows?: string[] };
  const start = (site: Site, options: Start) => call(site, `start(${js({ bandId, gigId, stun: [stun.url], ...options })})`);
  const tap = (body: object) => call<Tap>(leaderSite, `tap(${js(body)})`);
  const followers = [franSite, gusSite, samSite];
  const leaderState = async () => (await view(leaderSite)).state!;
  /** What the room holds now, read the way a late joiner reads it: a lineup socket asks and the room answers. */
  const roomCopy = async () => {
    const probe = await socket(gus, bandId);
    probe.ws.send(js({ kind: "gig-state", gigId }));
    const answer = await message(probe, "the room's copy", (m) => m.kind === "gig-state");
    probe.ws.close();
    return answer.state as GigState | null;
  };
  const allAt = (rev: number, sitesToRead = followers) =>
    until(`rev ${rev} on every follower`, () => Promise.all(sitesToRead.map(view)), (views) => views.every((v) => v.state?.rev === rev), 10_000);

  // Sockets that must never be forwarded a change: a member off the lineup, and a lineup player who never joined the gig.
  const bench = await socket(ben, bandId);
  const idle = await socket(gus, bandId);

  await check("empty state: before the leader starts, the room answers with no state and the phone says 'Waiting for the leader'", async () => {
    await start(franSite, { me: fran.userId });
    const waiting = await until("the waiting words", () => view(franSite), (v) => v.words === WAITING_WORDS);
    assert.equal(waiting.state, null);
    assert.equal(await roomCopy(), null, "the room answers gig-state with null");
  });

  await start(leaderSite, { me: lee.userId });
  await start(gusSite, { me: gus.userId });
  await until("the leader in the room", () => view(leaderSite), (v) => v.leading);
  await call(leaderSite, `begin(${js({ order, admin: lee.userId, backup: sam.userId, lineup })})`);
  await until("two direct links at the leader", () => view(leaderSite), (v) => v.followers.filter((f) => f.route !== "server" && f.state === "open").length === 2, 15_000);
  await allAt(0, [franSite, gusSite]);

  const firstTaps: Tap[] = [];
  for (const body of [{ kind: "goTo", key: "s2" }, { kind: "section", index: 1 }, { kind: "goTo", key: "s3" }]) {
    firstTaps.push(await tap(body));
    await sleep(300);
  }

  await check("5. a late joiner through the room is current within 2 s", async () => {
    assert.ok(firstTaps.every((t) => t.ok), `the leader's taps go through (${js(firstTaps)})`);
    const rev = (await leaderState()).rev;
    const t0 = Date.now();
    await start(samSite, { me: sam.userId, rows: ["server"] });
    const current = await until("the late joiner current", () => view(samSite), (v) => v.state?.rev === rev, 2000);
    assert.ok(Date.now() - t0 <= 2000, `current in ${Date.now() - t0} ms`);
    assert.equal(current.heard.at(-1)?.via, "room", "it came through the room");
    assert.equal(current.state!.lastAt, (await leaderState()).lastAt);
  });

  const revsOneToThree = (await leaderState()).rev;
  const later: Tap[] = [];
  await check("1. every change reaches all three followers with one at", async () => {
    await until("Sam's server link", () => view(samSite), (v) => v.chosen?.route === "server" && v.chosen.state === "open", 15_000);
    for (const body of [{ kind: "goTo", key: "s4" }, { kind: "section", index: 2 }, { kind: "reorder", order: ["s1", "s2", "s3", "s4", "s6", "s5"] }, { kind: "goTo", key: "s5" }]) {
      const done = await tap(body);
      assert.ok(done.ok, `tap ${js(body)} goes through (${js(done)})`);
      later.push(done);
      const views = await allAt(done.rev!);
      const leader = await leaderState();
      for (const [i, seen] of views.entries()) {
        assert.equal(seen.state!.rev, leader.rev, `${names[i + 1]} has rev ${leader.rev}`);
        assert.equal(seen.state!.lastAt, leader.lastAt, `${names[i + 1]} has the one at ${leader.lastAt}`);
        assert.equal(seen.state!.key, leader.key);
      }
      await sleep(250);
    }
  });

  await check("2. the same rev on two links applies once", async () => {
    for (const [i, site] of followers.entries()) {
      const seen = await view(site);
      for (const done of later) {
        const copies = seen.heard.filter((h) => h.rev === done.rev);
        assert.equal(copies.filter((h) => h.result === "applied").length, 1, `${names[i + 1]} applies rev ${done.rev} once (${js(copies)})`);
        if (site !== samSite) {
          assert.ok(copies.length >= 2, `${names[i + 1]} hears rev ${done.rev} on its link and from the room (${js(copies)})`);
          assert.ok(copies.some((h) => h.via === "wifi" || h.via === "internet") && copies.some((h) => h.via === "room"), `${names[i + 1]} rev ${done.rev}: both carriers (${js(copies)})`);
        } else {
          assert.ok(copies.every((h) => h.via === "room"), `Sam hears only the room (${js(copies)})`);
        }
      }
      assert.deepEqual(seen.applied.map((a) => a.rev), [...new Set(seen.applied.map((a) => a.rev))], `${names[i + 1]} never shows a rev twice`);
    }
    assert.ok(revsOneToThree < later[0].rev!);
  });

  await check("7. a repeat opId changes nothing on the room or any phone", async () => {
    const before = await Promise.all(followers.map(view));
    const room = (await roomCopy())!;
    assert.deepEqual(await call(leaderSite, "tapAgain()"), { ok: false, refused: "repeat" }, "the leader's own phone refuses its repeat");
    await call(leaderSite, "resendLast(false)");
    await call(leaderSite, "resendLast(true)");
    const told = await until("the room's refusals", () => view(leaderSite), (v) => v.refused.filter((r) => r.refused === "repeat").length >= 2);
    assert.ok(told.refused.slice(-2).every((r) => r.opId === later.at(-1)!.opId), `the room names the repeated op (${js(told.refused)})`);
    await sleep(500);
    const after = await Promise.all(followers.map(view));
    for (const [i, seen] of after.entries()) assert.equal(seen.state!.rev, before[i].state!.rev, `${names[i + 1]} still at rev ${before[i].state!.rev}`);
    assert.equal(after[2].heard.length, before[2].heard.length, "the room forwarded nothing to Sam");
    for (const i of [0, 1]) assert.ok(after[i].heard.slice(before[i].heard.length).every((h) => h.result === "duplicate"), `${names[i + 1]} dropped the link copy`);
    const roomAfter = (await roomCopy())!;
    assert.deepEqual([roomAfter.rev, roomAfter.recentOps], [room.rev, room.recentOps], "the room's copy is unchanged");
  });

  await check("walk-ins: 12 guests from the setlist code follow the gig, and every player stays in sync", async () => {
    const WALK_INS = 12;
    const CHANGES = 20;
    const setlistCode = ok(await lee.call("/api/codes", { kind: "band-setlist", bandId, setlistId: setlist.body.setlistId }), "the setlist's code").code as string;
    const walkIns = await Promise.all(
      Array.from({ length: WALK_INS }, async (_, i) => {
        const phone = new Phone(base);
        const claimKey = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
        const joined = ok(await phone.call("/api/guest/setlist/join", { code: setlistCode, name: `Guest ${i + 1}`, claimKey }, { origin }), `guest ${i + 1} joins`);
        assert.equal(joined.gigId, gigId, "the setlist's live gig");
        const opened = await socket(phone, bandId);
        opened.ws.send(js({ kind: "join-gig", gigId }));
        await message(opened, `guest ${i + 1} in the gig`, (m) => m.kind === "gig" && m.gigId === gigId);
        return opened;
      }),
    );

    for (const site of sites) await call(site, "keepRoomTime()");
    const readClock = (site: Site) => call<(number | null)[]>(site, "clockOffsets(5)");
    await until("the Room's clock on every phone", () => Promise.all(sites.map(readClock)), (reads) => reads.flat().every((offset) => offset !== null));

    const offsets: number[][] = sites.map(() => []);
    let outOfSync = 0;
    for (let change = 0; change < CHANGES; change += 1) {
      const done = await tap({ kind: "goTo", key: order[change % 4] });
      assert.ok(done.ok, `change ${change + 1} goes through (${js(done)})`);
      const views = await allAt(done.rev!);
      const leader = await leaderState();
      outOfSync += views.filter(({ state }) => state!.rev !== leader.rev || state!.lastAt !== leader.lastAt || state!.key !== leader.key).length;
      for (const [i, guest] of walkIns.entries()) await message(guest, `change ${change + 1} at guest ${i + 1}`, (m) => m.state?.rev === done.rev && m.state.last.at === done.at);
      for (const [i, site] of sites.entries()) {
        const read = await readClock(site);
        assert.ok(read.every((offset) => offset !== null), `${names[i]} keeps the Room's clock`);
        offsets[i].push(...(read as number[]));
      }
    }
    for (const site of sites) await call(site, "stopRoomTime()");
    for (const guest of walkIns) guest.ws.close();

    const at = (sorted: number[], share: number) => sorted[Math.ceil(sorted.length * share) - 1];
    const leaderOffset = at([...offsets[0]].sort((a, b) => a - b), 0.5);
    assert.equal(outOfSync, 0, "no player is out of sync");
    for (const [i, read] of offsets.entries()) {
      if (i === 0) continue;
      const off = read.map((offset) => Math.abs(offset - leaderOffset)).sort((a, b) => a - b);
      const [median, p95, max] = [at(off, 0.5), at(off, 0.95), at(off, 1)];
      const said = `${names[i]} with ${WALK_INS} walk-ins: ${off.length} readings, median ${median.toFixed(2)}, P95 ${p95.toFixed(2)}, max ${max.toFixed(2)} ms off the leader, ${outOfSync} out of sync`;
      console.log(`     ${said}`);
      assert.ok(median <= 2 && p95 <= 5 && max <= 10, said);
    }
  });

  await check("8. a non-leader's op is refused by the room and never forwarded", async () => {
    const before = await Promise.all(followers.map(view));
    const room = (await roomCopy())!;
    const franTap = await call<Tap>(franSite, `tap(${js({ kind: "goTo", key: "s1" })})`);
    assert.deepEqual([franTap.ok, franTap.refused], [false, "not-allowed"], "Fran's own phone refuses her tap");
    const forged = (opId: string, leader: string) => ({ ...room, rev: room.rev + 1, leader, recentOps: [...room.recentOps, opId] });
    for (const [opId, leader] of [["fran-forged-1", fran.userId], ["fran-forged-2", lee.userId]]) {
      await call(franSite, `raw(${js({ kind: "gig-op", op: { kind: "goTo", key: "s1", opId, epoch: room.epoch }, state: forged(opId, leader), at: Date.now() })})`);
    }
    const told = await until("Fran's refusals", () => view(franSite), (v) => v.refused.filter((r) => r.refused === "not-allowed").length >= 2);
    assert.deepEqual(told.refused.slice(-2).map((r) => r.opId), ["fran-forged-1", "fran-forged-2"]);
    await sleep(500);
    const after = await Promise.all(followers.map(view));
    for (const i of [1, 2]) assert.equal(after[i].heard.length, before[i].heard.length, `nothing reached ${names[i + 1]}`);
    assert.equal(after[0].state!.rev, room.rev, "Fran's own state is unchanged");
    assert.equal((await roomCopy())!.rev, room.rev, "the room's copy is unchanged");
  });

  await check("9. the room forwards nothing to a socket that is not on the lineup", async () => {
    const done = await tap({ kind: "goTo", key: "s6" });
    assert.ok(done.ok);
    await allAt(done.rev!);
    await sleep(500);
    assert.equal(bench.hello?.kind, "hello", "Ben's socket is open in the band room");
    assert.deepEqual(bench.received.filter((m) => m.kind === "gig-state"), [], "no change reached Ben");
    assert.deepEqual(idle.received.filter((m) => m.kind === "gig-state"), [], "no change reached a lineup socket that never joined the gig");
    bench.ws.send(js({ kind: "gig-op", op: { kind: "goTo", key: "s1", opId: "ben-1", epoch: 0 }, state: { ...(await roomCopy())!, leader: ben.userId }, at: Date.now() }));
    const refusedBen = await message(bench, "Ben's refusal", (m) => m.kind === "gig-refused");
    assert.equal(refusedBen.refused, "not-on-lineup");
    bench.ws.send(js({ kind: "gig-state", gigId }));
    assert.equal(await serverClose(bench, "Ben's socket"), 4404, "asking for the gig off the lineup closes with not-on-lineup");
    assert.deepEqual(bench.received.filter((m) => m.kind === "gig-state"), [], "and Ben never got a copy");
  });

  await check("6. a change arriving 200 ms late shows on the next frame and is logged late", async () => {
    await call(gusSite, "delay(350)");
    const done = await tap({ kind: "goTo", key: "s2" });
    assert.ok(done.ok);
    const seen = await until("Gus showing s2", () => view(gusSite), (v) => v.shown.at(-1)?.key === "s2" && v.state?.rev === done.rev, 5000);
    await call(gusSite, "delay(0)");
    const entry = seen.heard.find((h) => h.rev === done.rev && h.result === "applied")!;
    assert.ok(entry.lateMs !== null && entry.lateMs >= 150 && entry.lateMs <= 450, `logged late by ${entry.lateMs} ms`);
    const appliedAt = seen.applied.find((a) => a.rev === done.rev)!.frame;
    const shownAt = seen.shown.find((s) => s.key === "s2" && s.rev === done.rev)!.frame;
    assert.equal(shownAt - appliedAt, 1, `shown on the next frame (applied after frame ${appliedAt}, shown at frame ${shownAt})`);
    const onTime = (await view(franSite)).heard.find((h) => h.rev === done.rev && h.result === "applied")!;
    assert.ok(onTime.lateMs !== null && onTime.lateMs <= 0, `Fran, with no delay, heard it before its at (${onTime.lateMs} ms)`);
  });

  await check("4. a route switch mid-click leaves the logged click times unchanged", async () => {
    const counted = await tap({ kind: "countIn", bpm: 120, beatsPerBar: 4, bars: 1, version: null, rate: 1 });
    assert.ok(counted.ok);
    await allAt(counted.rev!);
    const grid = (await leaderState()).click!;
    const fromClick = (await view(franSite)).clicks.length;
    await until("four clicks on Fran's phone", () => view(franSite), (v) => v.clicks.length - fromClick >= 4, 5000);
    await leaderSite.evaluate("window.__blockLocal = true");
    await call(franSite, "switchToInternet()");
    await until("Fran's link over the internet", () => view(franSite), (v) => v.chosen?.route === "internet" && v.chosen.state === "open", 20_000);
    await leaderSite.evaluate("window.__blockLocal = false");
    await sleep(2000);
    const fran = await view(franSite);
    const log = fran.clicks.slice(fromClick).filter((c) => c.rev === counted.rev);
    assert.ok(log.length >= 8, `clicks logged across the switch (${log.length})`);
    log.forEach((c, i) => i > 0 && assert.equal(c.index, log[i - 1].index + 1, `click ${c.index} follows ${log[i - 1].index}, none skipped or repeated`));
    for (const c of log) {
      assert.equal(c.at, grid.startAt + (c.index * 60_000) / grid.bpm, `click ${c.index} is at the leader's grid time`);
      assert.ok(Math.abs(c.shownAt - c.at) < 60, `click ${c.index} shown ${Math.round(c.shownAt - c.at)} ms from its time`);
    }
    assert.ok(!fran.heard.some((h) => h.result === "applied" && h.rev > counted.rev), "no new state came with the switch");
    const stopped = await tap({ kind: "stop" });
    assert.ok(stopped.ok);
    await allAt(stopped.rev!);
  });

  await check("timers: the leader's timers stay flat across 10 changes to three followers, and so do each follower's", async () => {
    const before = await Promise.all(sites.map(view));
    let last: Tap | null = null;
    for (let i = 0; i < 10; i += 1) {
      last = await tap({ kind: "section", index: 10 + i });
      assert.ok(last.ok);
      await sleep(100);
    }
    await allAt(last!.rev!);
    const after = await Promise.all(sites.map(view));
    const links = after[0].followers.length;
    assert.ok(after[0].timers <= before[0].timers + 1, `leader: ${before[0].timers} timers before, ${after[0].timers} after, over ${links} links`);
    for (const i of [1, 2, 3]) assert.ok(after[i].timers <= before[i].timers + 2, `${names[i]}: ${before[i].timers} timers before, ${after[i].timers} after`);
  });

  await check("3. a change from an old epoch is refused on every phone", async () => {
    await call(leaderSite, "save()");
    const took = await call<Tap>(samSite, `tap(${js({ kind: "takeOver" })})`);
    assert.ok(took.ok, `Sam, the backup, takes over (${js(took)})`);
    await until("epoch 1 everywhere", () => Promise.all(sites.map(view)), (views) => views.every((v) => v.state?.epoch === 1 && v.state.leader === sam.userId), 10_000);
    const before = await Promise.all(sites.map(view));
    const stale = await call<Tap>(leaderSite, `staleTap(${js({ kind: "goTo", key: "s4" })})`);
    assert.ok(stale.ok && stale.epoch === 0, `Lee, cut off, taps at epoch 0 (${js(stale)})`);
    const told = await until("the room's refusal", () => view(leaderSite), (v) => v.refused.some((r) => r.opId === stale.opId));
    assert.equal(told.refused.find((r) => r.opId === stale.opId)!.refused, "stale-epoch", "the room refuses it");
    for (const site of [franSite, gusSite]) {
      const seen = await until("the stale copy on the link", () => view(site), (v) => v.heard.some((h) => h.rev === stale.rev && h.epoch === 0));
      assert.equal(seen.heard.find((h) => h.rev === stale.rev && h.epoch === 0)!.result, "old-epoch", "the follower refuses it");
      assert.deepEqual([seen.state!.epoch, seen.state!.leader], [1, sam.userId]);
    }
    await sleep(500);
    const samAfter = await view(samSite);
    assert.equal(samAfter.heard.length, before[3].heard.length, "the room forwarded nothing to Sam");
    const own = await call<Tap>(leaderSite, `tap(${js({ kind: "goTo", key: "s4", epoch: 0 })})`);
    assert.deepEqual([own.ok, own.refused], [false, "stale-epoch"], "Lee's own phone refuses an epoch-0 tap now");
    const room = (await roomCopy())!;
    assert.deepEqual([room.epoch, room.leader], [1, sam.userId], "the room keeps Sam's epoch");
  });

  await check("tie: two take-overs reach the room in either order and the admin leads", async () => {
    const pure = await loadPure();
    const tieLineup = [lee.userId, gus.userId, sam.userId];
    for (const adminFirst of [false, true]) {
      const tieGig = await planGig(`Tie ${adminFirst ? "admin first" : "backup first"}`, gus, sam, tieLineup);
      const [gusWs, samWs, leeWs] = await Promise.all([socket(gus, bandId), socket(sam, bandId), socket(lee, bandId)]);
      for (const opened of [gusWs, samWs, leeWs]) {
        opened.ws.send(js({ kind: "gig-state", gigId: tieGig }));
        await message(opened, "the empty copy", (m) => m.kind === "gig-state");
      }
      const t = Date.now();
      const opening = pure.startGig({ gigId: tieGig, order, leader: gus.userId, admin: lee.userId, backup: sam.userId, lineup: tieLineup, route: "auto", scrollAlong: true, now: band(t) });
      gusWs.ws.send(js({ kind: "gig-start", state: opening, at: t }));
      await message(samWs, "the opening state", (m) => m.kind === "gig-state" && m.state?.rev === 0);
      const takeOver = (by: Player) => {
        const op = { kind: "takeOver", opId: `${by.handle}-take-${tieGig}`, epoch: 0 } as Op;
        const out = pure.reduce(opening, op, { by: by.userId, now: band(t + 1000), lead: LEAD });
        assert.ok(out.ok, `${by.name} may take over`);
        return { op, state: out.state };
      };
      const [first, second] = adminFirst ? [[leeWs, takeOver(lee)], [samWs, takeOver(sam)]] as const : [[samWs, takeOver(sam)], [leeWs, takeOver(lee)]] as const;
      first[0].ws.send(js({ kind: "gig-op", ...first[1], at: t + 1000 }));
      await message(gusWs, "the first take-over", (m) => m.kind === "gig-state" && m.state?.epoch === 1);
      second[0].ws.send(js({ kind: "gig-op", ...second[1], at: t + 1001 }));
      await sleep(500);
      const latest = gusWs.received.filter((m) => m.kind === "gig-state").at(-1)!;
      assert.deepEqual([latest.state.epoch, latest.state.leader], [1, lee.userId], `${adminFirst ? "admin first" : "backup first"}: Gus ends on the admin`);
      if (adminFirst) {
        const refusal = await message(samWs, "Sam's refusal", (m) => m.kind === "gig-refused");
        assert.equal(refusal.refused, "stale-epoch", "the backup's later take-over loses the tie at the room");
      } else {
        assert.ok(samWs.received.some((m) => m.kind === "gig-state" && m.state?.leader === lee.userId), "the backup hears the admin won");
      }
      const probe = await socket(gus, bandId);
      probe.ws.send(js({ kind: "gig-state", gigId: tieGig }));
      const kept = await message(probe, "the room's copy", (m) => m.kind === "gig-state");
      assert.deepEqual([kept.state.epoch, kept.state.leader, kept.state.claim], [1, lee.userId, "admin"], "the room keeps the admin's take-over");
      for (const opened of [gusWs, samWs, leeWs, probe]) opened.ws.close();
    }
  });

  // The room's own write rules for a gig, sent straight from Node sockets: who may open it, an admin swap, and after the end.
  const pure = await loadPure();
  const gateLineup = [lee.userId, fran.userId, gus.userId];
  const gateGig = await planGig("Gate", lee, gus, gateLineup);
  const [leeGate, franGate, gusGate] = await Promise.all([socket(lee, bandId), socket(fran, bandId), socket(gus, bandId)]);
  for (const opened of [leeGate, franGate, gusGate]) {
    opened.ws.send(js({ kind: "gig-state", gigId: gateGig }));
    await message(opened, "the empty copy", (m) => m.kind === "gig-state");
  }
  const copiesAt = (opened: Opened) => opened.received.filter((m) => m.kind === "gig-state" && m.state).length;
  /** Sends one message and waits for the room's next refusal to it. */
  const refusedTo = async (opened: Opened, body: object) => {
    const seen = opened.received.filter((m) => m.kind === "gig-refused").length;
    opened.ws.send(js(body));
    const all = await until("the room's refusal", async () => opened.received.filter((m) => m.kind === "gig-refused"), (list) => list.length > seen);
    return all[seen];
  };
  const gateCopy = async () => {
    const probe = await socket(gus, bandId);
    probe.ws.send(js({ kind: "gig-state", gigId: gateGig }));
    const answer = await message(probe, "the room's copy", (m) => m.kind === "gig-state");
    probe.ws.close();
    return answer.state as GigState | null;
  };
  const gateStart = pure.startGig({ gigId: gateGig, order, leader: lee.userId, admin: lee.userId, backup: gus.userId, lineup: gateLineup, route: "auto", scrollAlong: true, now: band(Date.now()) });
  let gateState = gateStart;

  await check("open: only the planned leader opens the gig, at epoch 0, with the planned lineup and a real admin", async () => {
    const bad: [string, Opened, GigState][] = [
      ["Fran, a lineup follower, opening it as its leader", franGate, { ...gateStart, leader: fran.userId }],
      ["Lee naming Fran, not an admin, as admin", leeGate, { ...gateStart, admin: fran.userId }],
      ["Lee opening it with another lineup", leeGate, { ...gateStart, lineup: [lee.userId, fran.userId] }],
      ["Lee opening it at epoch 1", leeGate, { ...gateStart, epoch: 1 }],
    ];
    for (const [what, from, state] of bad) {
      const refusal = await refusedTo(from, { kind: "gig-start", state, at: Date.now() });
      assert.equal(refusal.refused, "not-allowed", `${what} is refused not-allowed (${js(refusal)})`);
    }
    await sleep(300);
    assert.deepEqual([leeGate, franGate, gusGate].map(copiesAt), [0, 0, 0], "no bad opening reached any socket");
    assert.equal(await gateCopy(), null, "the room still holds no state");
    leeGate.ws.send(js({ kind: "gig-start", state: gateStart, at: Date.now() }));
    const opened = await message(gusGate, "Lee's opening", (m) => m.kind === "gig-state" && m.state?.rev === 0);
    assert.deepEqual([opened.state.leader, opened.state.epoch], [lee.userId, 0], "the planned leader's opening is stored and forwarded");
  });

  await check("admin: the leader's op that names another admin is refused and reaches nobody", async () => {
    const op = { kind: "goTo", key: "s2", opId: "gate-swap", epoch: 0 } as Op;
    const out = pure.reduce(gateState, op, { by: lee.userId, now: band(Date.now()), lead: LEAD });
    assert.ok(out.ok, "the op itself is one Lee may make");
    const before = [franGate, gusGate].map(copiesAt);
    const refusal = await refusedTo(leeGate, { kind: "gig-op", op, state: { ...out.state, admin: fran.userId }, at: Date.now() });
    assert.deepEqual([refusal.opId, refusal.refused], ["gate-swap", "not-allowed"], `the room refuses the swap (${js(refusal)})`);
    await sleep(300);
    assert.deepEqual([franGate, gusGate].map(copiesAt), before, "nothing was forwarded");
    const held = (await gateCopy())!;
    assert.deepEqual([held.rev, held.admin], [gateStart.rev, lee.userId], "the room keeps Lee as admin");
    const real = { kind: "goTo", key: "s2", opId: "gate-real", epoch: 0 } as Op;
    const took = pure.reduce(gateState, real, { by: lee.userId, now: band(Date.now()), lead: LEAD });
    assert.ok(took.ok, "Lee may go to s2");
    leeGate.ws.send(js({ kind: "gig-op", op: real, state: took.state, at: Date.now() }));
    await message(gusGate, "Lee's real op", (m) => m.kind === "gig-state" && m.state?.rev === took.state.rev);
    gateState = took.state;
  });

  await check("old clock: in a gig on the Room's clock, a lineup phone on a build that reads another clock is asked to update, once, and no other phone is", async () => {
    const [BUILD, NEW_BUILD] = ["0123456789ab", "ba9876543210"];
    const asked = (opened: Opened) => opened.received.filter((m) => m.kind === "update-now" && m.gigId === gateGig).length;
    const joins = async (who: Parameters<typeof socket>[0], extra: object) => {
      const opened = await socket(who, bandId);
      opened.ws.send(js({ kind: "join-gig", gigId: gateGig, ...extra }));
      await message(opened, "the join", (m) => m.kind === "gig");
      return opened;
    };
    const old = await joins(gus, { build: BUILD });
    await until("the ask to update", async () => asked(old), (n) => n === 1);
    old.ws.send(js({ kind: "gig-state", gigId: gateGig, build: BUILD }));
    old.ws.send(js({ kind: "join-gig", gigId: gateGig, build: BUILD }));
    const quiet = [await joins(gus, { build: NEW_BUILD, clock: "room" }), await joins(gus, {})];
    const odd = await joins(gus, { build: BUILD, clock: { room: true } });
    await until("the ask on a clock that is no name", async () => asked(odd), (n) => n === 1);
    await sleep(500);
    assert.equal(asked(old), 1, "joining again asks once more");
    assert.deepEqual(quiet.map(asked), [0, 0], "a phone on the Room's clock, or one that cannot show the ask, was asked");
    for (const opened of [old, odd, ...quiet]) opened.ws.close();
  });

  await check("ended: after the gig is ended, the leader's op is refused 'ended' and reaches nobody", async () => {
    const ended = await lee.call("/api/bands/gig/end", { bandId, gigId: gateGig });
    assert.equal(ended.status, 200, `Lee ends the gig (${js(ended.body)})`);
    const op = { kind: "goTo", key: "s3", opId: "gate-after-end", epoch: 0 } as Op;
    const out = pure.reduce(gateState, op, { by: lee.userId, now: band(Date.now()), lead: LEAD });
    assert.ok(out.ok, "the op itself is one Lee may make");
    const before = [franGate, gusGate].map(copiesAt);
    const refusal = await refusedTo(leeGate, { kind: "gig-op", op, state: out.state, at: Date.now() });
    assert.deepEqual([refusal.opId, refusal.refused], ["gate-after-end", "ended"], `the room refuses it (${js(refusal)})`);
    await sleep(300);
    assert.deepEqual([franGate, gusGate].map(copiesAt), before, "nothing was forwarded");
  });

  await check("leader phone: a phone that moves to a gig by asking for its copy queues behind the phone that opened it first", async () => {
    const people = [lee.userId, fran.userId];
    const [x, y] = [await planGig("Phone X", lee, fran, people), await planGig("Phone Y", lee, fran, people)];
    const [l1, l2, f] = await Promise.all([socket(lee, bandId), socket(lee, bandId), socket(fran, bandId)]);
    const joined = async (opened: Opened, gig: string) => {
      opened.ws.send(js({ kind: "join-gig", gigId: gig }));
      return message(opened, `the join to ${gig}`, (m) => m.kind === "gig" && m.gigId === gig);
    };
    await joined(l1, x);
    await sleep(200);
    const second = await joined(l2, y);
    assert.equal(second.leader, second.you, `Lee's phone 2, first on Y, is told it leads Y (${js(second)})`);
    l1.ws.send(js({ kind: "gig-state", gigId: y }));
    await message(l1, "Y's copy on phone 1", (m) => m.kind === "gig-state");
    const follower = await joined(f, y);
    assert.equal(follower.leader, second.you, `Fran is sent to phone 2, not to phone 1 carrying X's opening time (${js({ follower, phone2: second.you })})`);
    for (const opened of [l1, l2, f]) opened.ws.close();
  });

  await check("closing: every tab ends with no timer", async () => {
    for (const site of [...followers, leaderSite]) await call(site, "close()");
    await sleep(1500);
    for (const [i, site] of sites.entries()) assert.equal((await view(site)).timers, 0, `${names[i]} has no timer left`);
  });
} catch (error) {
  failures += 1;
  console.log(`FAIL setup\n     ${String((error as Error)?.stack ?? error)}`);
} finally {
  for (const ws of sockets) ws.close();
  stun.close();
  await Promise.all(sites.map((site) => site.close()));
  await stopWorker();
  rmSync(pageDir, { recursive: true, force: true });
}

console.log(failures ? `check:fanout: ${failures} failed` : "check:fanout ok");
process.exit(failures ? 1 : 0);
