/**
 * check:live-session-server. A band member goes live from a band setlist with the lineup they chose, through the real
 * Worker: `POST /api/bands/gig/go-live`, then let in, hand off, end and the roster, which follow whoever leads now.
 *
 * Ada is the band's admin. Mo, Kit and Lee are plain members, Rex was removed, Gus holds a guest pass and Zed is a
 * stranger. Every case goes live on a setlist of its own, so one case's session never blocks another's.
 */
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { GigState, Op } from "../src/gig-state.ts";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";

type Reply = Awaited<ReturnType<Phone["call"]>>;
type Json = Reply["body"];
type Mod = Pick<typeof import("../src/gig-state.ts"), "startGig" | "reduce" | "receive"> & Partial<Pick<typeof import("../worker/room-gig.ts"), "mayAdmit" | "mayEnd">>;

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newId = (kind: "gig" | "pass") => `${kind}_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const HOUR = 3_600_000;
const refusal = (reply: Reply) => [reply.status, reply.body.error];
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const bundled = await build({
  stdin: { contents: `export { startGig, reduce, receive } from "./src/gig-state.ts"; export * from "./worker/room-gig.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  external: ["cloudflare:*"],
  logLevel: "silent",
});
const modFile = join(mkdtempSync(join(tmpdir(), "check-live-session-server-")), "m.mjs");
writeFileSync(modFile, bundled.outputFiles[0].text);
const m = (await import(pathToFileURL(modFile).href)) as Mod;

type Player = Phone & { name: string; userId: string };
type Message = { kind: string } & Json;

/** One phone's socket in the band's room, keeping every message it hears. */
class Sock {
  readonly heard: Message[] = [];
  /** The state this phone holds: its own taps, and each copy it hears put through its own `receive`. */
  held: GigState | null = null;
  closeCode: number | null = null;
  readonly who: Player;
  readonly ws: WebSocket;
  constructor(who: Player, room: string) {
    this.who = who;
    this.ws = new WebSocket(who.socketUrl(room), { headers: { origin: TEST_ORIGIN, cookie: who.cookie } } as unknown as string[]);
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as Message;
      if (message.kind === "gig-state" && message.state) this.held = m.receive(this.held, message.state).state;
      this.heard.push(message);
    });
    this.ws.addEventListener("close", (event) => (this.closeCode = event.code));
  }
  send(message: object) {
    this.ws.send(js(message));
  }
  async hear(match: (message: Message) => boolean, what: string, from = 0): Promise<Message> {
    for (const end = Date.now() + 5000; Date.now() < end; await pause(25)) {
      const found = this.heard.slice(from).find(match);
      if (found) return found;
    }
    throw new Error(`${this.who.name} never heard ${what} (heard ${js(this.heard.slice(from).map((message) => message.kind))}, close ${this.closeCode})`);
  }
  /** Joins the gig the way the phone does, then asks for the room's copy of its state. */
  async join(gigId: string): Promise<this> {
    await this.hear((message) => message.kind === "hello", "the hello");
    this.send({ kind: "join-gig", gigId });
    await this.hear((message) => message.kind === "gig" && message.gigId === gigId, "the join answered");
    this.send({ kind: "gig-state", gigId });
    await this.hear((message) => message.kind === "gig-state", "the room's copy");
    return this;
  }
  get state(): GigState {
    assert.ok(this.held, `${this.who.name} holds a state`);
    return this.held;
  }
  stateWhere(match: (state: GigState) => boolean, what: string, from = 0) {
    return this.hear((message) => message.kind === "gig-state" && !!message.state && match(message.state), what, from);
  }
}

let ops = 0;
/** This phone's own `reduce` on `state`, sent as the phone sends it. Returns the state it made. */
function tap(sock: Sock, body: Json, state = sock.state, change: Partial<GigState> = {}): GigState {
  const op = { ...body, opId: `op-${(ops += 1)}`, epoch: state.epoch } as Op;
  const now = Date.now() as never;
  const out = m.reduce(state, op, { by: sock.who.userId, now, lead: 0 });
  assert.ok(out.ok, `${sock.who.name}'s ${body.kind} is refused on their own phone (${js(out)})`);
  const next = { ...out.state, ...change };
  sock.held = next;
  sock.send({ kind: "gig-op", op, state: next, at: now });
  return next;
}

const { worker, base } = await startApi();
const socks: Sock[] = [];

try {
  const player = async (name: string): Promise<Player> => {
    const phone = new Phone(base);
    const made = ok(await phone.createAccount(name), `${name} signs up`);
    return Object.assign(phone, { name, userId: made.account.userId as string });
  };
  const ada = await player("Ada Lowe");
  const mo = await player("Mo Diaz");
  const kit = await player("Kit Lark");
  const lee = await player("Lee Orr");
  const rex = await player("Rex Moon");
  const gus = await player("Gus Horn");
  const zed = await player("Zed Pike");
  const nobody = Object.assign(new Phone(base), { name: "A signed-out phone", userId: "" });

  const bandId = ok(await ada.call("/api/bands/create", { name: "The Late Shift" }), "Ada makes the band").bandId as string;
  const code = ok(await ada.call("/api/codes", { kind: "band", bandId }), "Ada's invite").code as string;
  for (const who of [mo, kit, lee, rex]) ok(await who.call("/api/bands/join", { code }), `${who.name} joins`);
  ok(await ada.call("/api/bands/remove", { bandId, userId: rex.userId }), "Ada removes Rex");
  const songIds: string[] = [];
  for (const title of ["Porch Light", "Cold Brew", "Harbor Bell"]) {
    const song = { chordpro: `{title: ${title}}\n{artist: The Late Shift}\n{key: G}\n{tempo: 100}\n[G]Play ${title}` };
    songIds.push(ok(await ada.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null }, { "X-Song-Shape": "chordpro" }), `Ada shares ${title}`).songId);
  }
  const newSet = async (name: string) =>
    ok(await ada.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null }), `Ada shares ${name}`).setlistId as string;

  const ids = (...who: Player[]) => who.map((one) => one.userId);
  const goLive = (who: Player, setlistId: string, lineup: unknown, over: Json = {}) => who.call("/api/bands/gig/go-live", { bandId, gigId: newId("gig"), setlistId, date: day(0), lineup, ...over });
  const started = async (who: Player, setlistId: string, lineup: string[]) => ok(await goLive(who, setlistId, lineup), `${who.name} goes live`).gig.gigId as string;
  const gigCall = (who: Player, what: string, gigId: string, more: Json = {}) => who.call(`/api/bands/gig/${what}`, { bandId, gigId, ...more });
  const opened = async (gigId: string) => ok(await gigCall(ada, "open", gigId), "Ada reads the session");
  const rowsOf = async (setlistId: string) => {
    const list = ok(await ada.call("/api/bands/gig/list", { bandId }), "Ada reads the band's gigs");
    return [...list.gigs, ...list.past].map((view: Json) => view.gig).filter((gig: Json) => gig.setlistId === setlistId);
  };
  const sock = async (who: Player, gigId: string) => {
    const made = new Sock(who, bandId);
    socks.push(made);
    return made.join(gigId);
  };
  const plan = (who: Player, setlistId: string, over: Json = {}) => who.call("/api/bands/gig/plan", { bandId, gigId: newId("gig"), setlistId, name: "Grange Hall", date: day(0), ...over });
  /** Kit asks and `by` lets them in. */
  const letIn = async (by: Player, asker: Player, gigId: string) => {
    ok(await gigCall(asker, "ask", gigId), `${asker.name} asks`);
    return ok(await gigCall(by, "admit", gigId, { userId: asker.userId }), `${by.name} lets ${asker.name} in`);
  };
  /** `from` offers the lead to `to`, who accepts. */
  const handOff = async (from: Sock, to: Sock) => {
    tap(from, { kind: "handOff", to: to.who.userId });
    await to.stateWhere((state) => state.handoff?.to === to.who.userId, "the offer");
    tap(to, { kind: "accept" });
    await from.stateWhere((state) => state.leader === to.who.userId, `${to.who.name} leading`);
  };

  await check("member-starts: a member who is no admin goes live and leads, whatever role or leader the body names", async () => {
    const setlistId = await newSet("Tuesday run");
    const reply = ok(await goLive(mo, setlistId, ids(mo, kit), { leader: ada.userId, role: "admin", backup: ada.userId, name: "Not this" }), "Mo goes live");
    const { gig } = reply;
    assert.deepEqual([gig.status, gig.leader, gig.backup, gig.name], ["live", mo.userId, null, "Tuesday run"], "live at once, led by Mo, named for the setlist");
    assert.deepEqual(reply.songIds, songIds, "the setlist's songs in its order");
    const leader = await sock(mo, gig.gigId);
    const follower = await sock(kit, gig.gigId);
    assert.equal(leader.heard.find((message) => message.kind === "gig")!.leader, leader.heard[0].you, "the Room names Mo's own socket the leader");
    assert.deepEqual([leader.state.leader, leader.state.admin, leader.state.status], [mo.userId, ada.userId, "live"], "the live state says so too, with the band's admin");
    tap(leader, { kind: "goTo", key: songIds[1] });
    await follower.stateWhere((state) => state.current.at(-1)!.value === songIds[1], "Mo's song change");
    const chat = ok(await kit.call("/api/chat/open", { roomId: bandId }), "Kit reads the band chat");
    assert.ok(!chat.messages.some((message: Json) => message.ref === gig.gigId), "no chat card");
  });

  await check("lineup-required: no lineup, one without the caller, or one with a non-member is refused, and nobody is added unasked", async () => {
    const setlistId = await newSet("Lineup set");
    for (const [what, lineup] of [["no lineup", undefined], ["a null lineup", null], ["a word", "everyone"]] as const)
      assert.deepEqual(refusal(await goLive(mo, setlistId, lineup)), [400, "bad-request"], what);
    for (const [what, lineup] of [["an empty lineup", []], ["one without Mo", ids(kit)], ["a stranger on it", ids(mo, zed)], ["a removed member on it", ids(mo, rex)]] as const)
      assert.deepEqual(refusal(await goLive(mo, setlistId, lineup)), [400, "not-on-lineup"], what);
    assert.deepEqual(refusal(await goLive(mo, setlistId, ids(mo), { date: day(-3) })), [400, "gig-date-past"], "a past day");
    assert.deepEqual(refusal(await goLive(mo, "setlist_gone", ids(mo))), [404, "not-found"], "a setlist the band does not have");
    assert.deepEqual(await rowsOf(setlistId), [], "no refused start left a row");
    const alone = ok(await goLive(mo, setlistId, ids(mo, mo)), "Mo goes live alone").gig;
    assert.deepEqual(alone.lineup, ids(mo), "only Mo is on it, once");
    assert.deepEqual((await opened(alone.gigId)).gig.lineup, ids(mo), "and the next read says the same");
  });

  await check("start-once: the same gigId twice, or twice at once, gives one row and one answer", async () => {
    const setlistId = await newSet("Once set");
    const gigId = newId("gig");
    const replies = await Promise.all([goLive(mo, setlistId, ids(mo, kit), { gigId }), goLive(mo, setlistId, ids(mo, kit), { gigId })]);
    const again = await goLive(mo, setlistId, ids(mo, kit), { gigId });
    const bodies = [...replies, again].map((reply) => ok(reply, "each try"));
    for (const body of bodies) assert.deepEqual(body, bodies[0], "each try answers the same");
    assert.deepEqual((await rowsOf(setlistId)).map((gig) => gig.gigId), [gigId], "one row");
  });

  await check("already-live: a second start on that setlist is 409 already-live with the first gigId", async () => {
    const setlistId = await newSet("Busy set");
    const waiting = ok(await plan(ada, setlistId), "Ada plans a gig on the same setlist").gig.gigId as string;
    const both = await Promise.all([goLive(mo, setlistId, ids(mo, kit)), goLive(kit, setlistId, ids(kit))]);
    const first = both.find((reply) => reply.status === 200);
    const second = both.find((reply) => reply.status === 409);
    assert.ok(first && second, `one start wins, past a gig only planned there (${js(both.map(refusal))})`);
    const { gigId } = first.body.gig;
    assert.deepEqual(second.body, { error: "already-live", gigId }, "the other hears which session is on");
    assert.deepEqual((await goLive(lee, setlistId, ids(lee))).body, { error: "already-live", gigId }, "and so does a later one");
    await started(lee, await newSet("Quiet set"), ids(lee));
    ok(await gigCall(ada, "end", gigId), "Ada ends it");
    await started(lee, setlistId, ids(lee));
    assert.equal((await opened(waiting)).gig.status, "planned", "Ada's planned gig is untouched");
  });

  await check("stale-session: a session idle for 8 hours is ended and the new start succeeds", async () => {
    const setlistId = await newSet("Stale set");
    const old = await started(mo, setlistId, ids(mo));
    const leader = await sock(mo, old);
    const idleFor = async (ms: number) => {
      const watcher = await sock(mo, old);
      tap(leader, { kind: "goTo", key: watcher.state.current.at(-1)!.value === songIds[1] ? songIds[2] : songIds[1] }, watcher.state, { changedAt: (Date.now() - ms) as never });
      await watcher.stateWhere((state) => Date.now() - state.changedAt >= ms, "the idle state");
    };
    await idleFor(8 * HOUR - 60_000);
    assert.deepEqual((await goLive(kit, setlistId, ids(kit))).body, { error: "already-live", gigId: old }, "a minute short of 8 hours is still live");
    assert.deepEqual(refusal(await goLive(kit, setlistId, ids(mo))), [400, "not-on-lineup"], "a refused start");
    assert.equal((await opened(old)).gig.status, "live", "ends nothing");
    await idleFor(8 * HOUR);
    const fresh = await started(kit, setlistId, ids(kit));
    assert.equal((await opened(old)).gig.status, "ended", "the idle session is over");
    assert.equal((await opened(fresh)).gig.status, "live", "and the new one is on");
    leader.send({ kind: "gig-state", gigId: old });
    await leader.stateWhere((state) => state.gigId === old && state.status === "ended", "the end of the idle session");
  });

  await check("idle-ends-on-read: a session idle for 8 hours is ended for the band's list, the live poll, an ask, a joining phone and a late change", async () => {
    const setlistId = await newSet("Forgotten set");
    const gigId = await started(mo, setlistId, ids(mo, kit));
    const planned = ok(await plan(ada, setlistId), "Ada plans a gig on the same setlist").gig.gigId as string;
    const leader = await sock(mo, gigId);
    const idleFor = (ms: number) => tap(leader, { kind: "goTo", key: leader.state.current.at(-1)!.value === songIds[1] ? songIds[2] : songIds[1] }, leader.state, { changedAt: (Date.now() - ms) as never });
    const listed = async (part: "gigs" | "past") => ok(await kit.call("/api/bands/gig/list", { bandId }), "Kit reads the band's gigs")[part].map((view: Json) => view.gig.gigId);
    const polled = async () => ok(await kit.call("/api/bands/gig/live", {}), "Kit's phone asks what is live").gigs.find((gig: Json) => gig.gigId === gigId)?.status;

    idleFor(8 * HOUR - 60_000);
    const early = await sock(kit, gigId);
    assert.ok(Date.now() - early.state.changedAt > 7 * HOUR, "the room holds the idle state");
    assert.deepEqual([early.state.status, await polled(), (await listed("gigs")).includes(gigId)], ["live", "live", true], "a minute short of 8 hours it is still on");
    ok(await gigCall(lee, "ask", gigId), "and Lee may ask to join it");

    // A fresh copy of the leader's phone: the state it sends next is the last one before nobody touched it for 9 hours.
    const last = idleFor(9 * HOUR);
    await early.stateWhere((state) => state.changedAt === last.changedAt, "the last change");
    assert.deepEqual([(await listed("gigs")).includes(gigId), (await listed("past")).includes(gigId)], [false, true], "the band's list has it with the ended gigs");
    assert.equal(await polled(), "ended", "and so has the live poll");
    const late = await sock(kit, gigId);
    assert.deepEqual([late.state.status, late.state.rev], ["ended", last.rev + 1], "a phone that joins it hears it ended, one rev past the last change");
    assert.deepEqual(m.receive(last, late.state).result, "applied", "which a phone still holding the last change takes");
    assert.deepEqual(refusal(await gigCall(lee, "ask", gigId)), [409, "gig-ended"], "an ask is refused");
    assert.deepEqual(refusal(await gigCall(mo, "admit", gigId, { userId: lee.userId })), [409, "gig-ended"], "and so is letting in one that waited");
    const from = leader.heard.length;
    tap(leader, { kind: "goTo", key: songIds[0] }, { ...last, changedAt: Date.now() as never });
    const answer = await leader.hear((message) => message.kind === "gig-refused", "the late change refused", from);
    assert.equal(answer.refused, "ended", "a change made after it ended does not bring it back");
    const ended = ok(await gigCall(mo, "end", gigId), "Mo ends it by hand after all");
    assert.equal(ended.gig.status, "ended", "which changes nothing");
    assert.equal((await opened(planned)).gig.status, "planned", "the gig only planned there is untouched");
  });

  await check("admitted-can-lead: a member asks, is let in, and accepts a hand off", async () => {
    const gigId = await started(mo, await newSet("Late set"), ids(mo));
    const leader = await sock(mo, gigId);
    const view = await letIn(mo, kit, gigId);
    assert.deepEqual(view.gig.lineup, ids(mo, kit), "Kit is on the lineup");
    await leader.stateWhere((state) => state.lineup.includes(kit.userId), "Kit on the live lineup");
    const late = await sock(kit, gigId);
    await handOff(leader, late);
    tap(late, { kind: "goTo", key: songIds[2] });
    await leader.stateWhere((state) => state.leader === kit.userId && state.current.at(-1)!.value === songIds[2], "Kit's song change");
  });

  await check("let-in-keeps-taps: a song change made before the leader hears of a let in is kept, and so is the player", async () => {
    const gigId = await started(mo, await newSet("Race set"), ids(mo, lee));
    const leader = await sock(mo, gigId);
    const follower = await sock(lee, gigId);
    const before = leader.state;
    await letIn(ada, kit, gigId);
    const one = tap(leader, { kind: "goTo", key: songIds[1] }, before);
    tap(leader, { kind: "goTo", key: songIds[2] }, one);
    for (const phone of [leader, follower])
      await phone.stateWhere((state) => state.current.at(-1)!.value === songIds[2] && state.lineup.includes(kit.userId), "both taps with Kit still on");
    assert.ok(!leader.heard.some((message) => message.kind === "gig-refused"), "neither tap is refused");
    tap(leader, { kind: "handOff", to: kit.userId });
    await follower.stateWhere((state) => state.handoff?.to === kit.userId, "the offer to Kit");
  });

  await check("new-leader-ends: after a hand off the new leader lets in and ends, and the old leader hears 403 not-allowed", async () => {
    const gigId = await started(mo, await newSet("Hand off set"), ids(mo, kit));
    const old = await sock(mo, gigId);
    const now = await sock(kit, gigId);
    await handOff(old, now);
    ok(await gigCall(lee, "ask", gigId), "Lee asks");
    assert.deepEqual(refusal(await gigCall(mo, "admit", gigId, { userId: lee.userId })), [403, "not-allowed"], "Mo no longer lets anyone in");
    assert.deepEqual(refusal(await gigCall(mo, "end", gigId)), [403, "not-allowed"], "nor ends it");
    assert.equal((await opened(gigId)).gig.status, "live", "so it is still live");
    ok(await gigCall(kit, "admit", gigId, { userId: lee.userId }), "Kit lets Lee in");
    const ended = ok(await gigCall(kit, "end", gigId), "Kit ends it");
    assert.equal(ended.gig.status, "ended", "ended");
    await old.stateWhere((state) => state.status === "ended", "the end");
    assert.deepEqual(ok(await gigCall(kit, "end", gigId), "Kit ends it again"), ended, "ending again answers the same");
    assert.deepEqual(refusal(await gigCall(mo, "end", gigId)), [403, "not-allowed"], "and Mo is still refused");

    const second = await started(mo, await newSet("Backup set"), ids(mo, kit));
    const leader = await sock(mo, second);
    const backup = await sock(kit, second);
    assert.deepEqual(refusal(await gigCall(kit, "end", second)), [403, "not-allowed"], "Kit is only on the lineup");
    tap(leader, { kind: "setBackup", userId: kit.userId });
    await backup.stateWhere((state) => state.backup === kit.userId, "Kit as backup");
    ok(await gigCall(kit, "end", second), "the live backup ends it");
  });

  const guestOn = async (gigId: string) => {
    const pass = ok(await ada.call("/api/bands/guests/create", { bandId, gigId, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false }), "Ada makes Gus a pass");
    ok(await gus.call("/api/guest/claim", { code: pass.code }), "Gus claims it");
  };

  await check("roster-to-lineup: a joined lineup player receives the roster, a guest does not, and asks still reach only the leader and the admins", async () => {
    const gigId = await started(mo, await newSet("Roster set"), ids(mo, kit));
    await guestOn(gigId);
    const leader = await sock(mo, gigId);
    const member = await sock(kit, gigId);
    const guest = await sock(gus, gigId);
    const lineupRows = (message: Message) => message.kind === "roster" && js(message.rows.map((row: Json) => [row.userId, row.connected])) === js([[mo.userId, true], [kit.userId, true]]);
    for (const phone of [leader, member]) await phone.hear(lineupRows, "the roster with both players on");
    guest.send({ kind: "roster-ask", gigId });
    ok(await gigCall(lee, "ask", gigId), "Lee asks");
    await leader.hear((message) => message.kind === "lineup-asks" && message.asks.some((ask: Json) => ask.userId === lee.userId), "Lee's ask");
    const asked = member.heard.length;
    member.send({ kind: "roster-ask", gigId });
    await member.hear(lineupRows, "the roster Kit asked for", asked);
    await pause(500);
    assert.equal(guest.closeCode, null, "Gus's socket is in the session");
    assert.deepEqual(guest.heard.filter((message) => message.kind === "roster" || message.kind === "lineup-asks"), [], "Gus hears no roster and no ask");
    assert.deepEqual(member.heard.filter((message) => message.kind === "lineup-asks"), [], "Kit hears no ask");
  });

  await check("outsiders-refused: a guest, a removed member, a stranger and a signed-out caller are refused on go-live, ask and admit, with no data", async () => {
    const setlistId = await newSet("Door set");
    const gigId = await started(mo, setlistId, ids(mo));
    await guestOn(gigId);
    ok(await gigCall(kit, "ask", gigId), "Kit asks");
    const free = await newSet("Free set");
    for (const [who, status, error] of [[gus, 403, "guest"], [rex, 403, "not-a-member"], [zed, 403, "not-a-member"], [nobody, 401, "signed-out"]] as const) {
      const tries = {
        "go-live": await goLive(who, free, [who.userId, mo.userId]),
        "go-live on a live setlist": await goLive(who, setlistId, [who.userId]),
        "go-live with the live gigId": await goLive(who, setlistId, [who.userId], { gigId }),
        ask: await gigCall(who, "ask", gigId),
        admit: await gigCall(who, "admit", gigId, { userId: kit.userId }),
      };
      for (const [what, reply] of Object.entries(tries)) assert.deepEqual([reply.status, reply.body], [status, { error }], `${who.name}: ${what}`);
    }
    assert.deepEqual(await rowsOf(free), [], "no session was started");
    const after = await opened(gigId);
    assert.deepEqual([after.gig.lineup, after.asks.map((ask: Json) => ask.userId)], [ids(mo), ids(kit)], "the lineup and the asks are as they were");
  });

  await check("planned-gig-unchanged: only an admin plans, a plan takes every member and posts its card, and only an admin ends it before it starts", async () => {
    const setlistId = await newSet("Planned set");
    assert.deepEqual(refusal(await plan(mo, setlistId)), [403, "not-allowed"], "Mo may not plan");
    const { gig } = ok(await plan(ada, setlistId, { leader: mo.userId, backup: kit.userId }), "Ada plans");
    assert.deepEqual([gig.status, gig.leader, gig.backup, [...gig.lineup].sort()], ["planned", mo.userId, kit.userId, ids(ada, mo, kit, lee).sort()], "planned, with every member on it");
    const chat = ok(await kit.call("/api/chat/open", { roomId: bandId }), "Kit reads the band chat");
    assert.equal(chat.messages.filter((message: Json) => message.kind === "gig" && message.ref === gig.gigId).length, 1, "its card is in the chat");
    for (const who of [mo, kit]) assert.deepEqual(refusal(await gigCall(who, "end", gig.gigId)), [403, "not-allowed"], `${who.name} may not end it yet`);
    assert.deepEqual(refusal(await gigCall(lee, "ask", gig.gigId)), [403, "not-allowed"], "nobody asks to join it yet");
    const leader = new Sock(mo, bandId);
    socks.push(leader);
    await leader.join(gig.gigId);
    const now = Date.now() as never;
    const state = m.startGig({ gigId: gig.gigId, order: songIds, leader: mo.userId, admin: ada.userId, backup: kit.userId, lineup: gig.lineup, route: "auto", scrollAlong: false, now });
    leader.send({ kind: "gig-start", state, at: now });
    for (const end = Date.now() + 5000; (await opened(gig.gigId)).gig.status !== "live"; await pause(50)) if (Date.now() > end) throw new Error("Mo's start never made it live");
    assert.equal(ok(await gigCall(kit, "end", gig.gigId), "the backup ends it once live").gig.status, "ended", "ended");
  });

  await check("who-may: letting in and ending, for the admin, the leader now, the leader before, the backup and a player", () => {
    const { mayAdmit, mayEnd } = m;
    assert.ok(mayAdmit && mayEnd, "worker/room-gig.ts exports the two rules");
    const state = js({ status: "live", leader: "now", backup: "live-backup" });
    const rows = {
      planned: { leader: "before", backup: "planned-backup", status: "planned", state: null },
      live: { leader: "before", backup: "planned-backup", status: "live", state },
      ended: { leader: "before", backup: "planned-backup", status: "ended", state },
      "ended unplayed": { leader: "before", backup: "planned-backup", status: "ended", state: null },
    } as const;
    const people = ["admin", "now", "before", "live-backup", "planned-backup", "player"];
    const allowed = (rule: typeof mayEnd, row: (typeof rows)[keyof typeof rows]) => people.filter((who) => rule(row, who === "admin", who));
    assert.deepEqual(allowed(mayAdmit, rows.live), ["admin", "now"], "let in on a live session");
    assert.deepEqual(allowed(mayEnd, rows.planned), ["admin"], "end while planned");
    assert.deepEqual(allowed(mayEnd, rows.live), ["admin", "now", "live-backup"], "end while live");
    assert.deepEqual(allowed(mayEnd, rows.ended), ["admin", "now", "live-backup"], "end again");
    assert.deepEqual(allowed(mayEnd, rows["ended unplayed"]), ["admin", "before", "planned-backup"], "end again on a gig that never started");
  });
} finally {
  for (const one of socks) one.ws.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:live-session-server passed");
process.exit(0);
