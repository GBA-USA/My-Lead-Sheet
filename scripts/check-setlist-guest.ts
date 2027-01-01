/**
 * check:setlist-guest. Someone who is not in the band scans a band setlist's code and follows that setlist's Live
 * session until it ends, through the real Worker. The case ids (S1 to S22) are the plan's. S10 was dropped with the cap.
 *
 * Ada is the band's admin, Mo and Kit are plain members, and a `walker` is a phone with no account and no cookie.
 * Nothing waits a fixed time: a phone that must hear nothing sends a clock ping and waits for its answer, which the
 * Room sends after everything that came first.
 *
 * SETLIST_GUEST_SEED=<n> replays one run of the seeded loop (S16). SETLIST_GUEST_ONLY=S4,S22 runs those cases alone and
 * says so, which is how two halves run side by side by hand. `npm run check:setlist-guest` runs them all.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { GigState, Op } from "../src/gig-state.ts";
import { bandOn, chartOf, newId, ok, Phone, playerOn, Sock, startApi, type Band, type Player, type Reply } from "./api-session.ts";

type Json = Record<string, any>;
type Sent = { gig: Json; sock: Sock };

const root = fileURLToPath(new URL("..", import.meta.url));
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ROUNDS = 500;

const bundled = await build({
  stdin: { contents: `export { startGig, reduce } from "./src/gig-state.ts"; export { chordProToSong } from "./src/chordpro.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const scratch = mkdtempSync(join(tmpdir(), "check-setlist-guest-"));
writeFileSync(join(scratch, "m.mjs"), bundled.outputFiles[0].text);
const m = (await import(pathToFileURL(join(scratch, "m.mjs")).href)) as Pick<typeof import("../src/gig-state.ts"), "startGig" | "reduce"> & Pick<typeof import("../src/chordpro.ts"), "chordProToSong">;

let failed = 0;
const only = process.env.SETLIST_GUEST_ONLY?.split(",");
let ran = 0;
const wants = (...ids: string[]) => !only || ids.some((id) => only.includes(id));
async function check(name: string, run: () => Promise<void>) {
  if (!wants(name.split(" ")[0])) return;
  ran += 1;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const said = (reply: Reply) => [reply.status, reply.body.error];
/** A refusal that carries nothing but its word. */
const refusedBare = (reply: Reply, what: string) => {
  assert.ok(reply.status >= 400, `${what} is refused (${reply.status})`);
  assert.deepEqual(Object.keys(reply.body), ["error"], `${what} says only why`);
};
const newClaimKey = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
const guestIdOf = (phone: Phone) => phone.cookie.split("=")[1].split(".")[0];

const look = (phone: Phone, code: unknown, headers?: Record<string, string>) => phone.call("/api/guest/setlist/open", { code }, headers);
/** Join as the phone sends it: a phone with no cookie sends a claim key. */
const scan = (phone: Phone, code: unknown, more: Json = {}, headers?: Record<string, string>) =>
  phone.call("/api/guest/setlist/join", { code, name: "Wren", ...(phone.cookie ? {} : { claimKey: newClaimKey() }), ...more }, headers);

let ops = 0;
/** This phone's own `reduce` on the state it holds, sent as the phone sends it. */
function tap(sock: Sock, by: string, body: Json, change: Partial<GigState> = {}): GigState {
  const state = sock.state as GigState;
  const op = { ...body, opId: `op-${(ops += 1)}`, epoch: state.epoch } as Op;
  const now = Date.now() as never;
  const out = m.reduce(state, op, { by, now, lead: 0 });
  assert.ok(out.ok, `${body.kind} is refused on the phone itself (${JSON.stringify(out)})`);
  const next = { ...out.state, ...change };
  sock.heard.push({ kind: "gig-state", state: next });
  sock.send({ kind: "gig-op", op, state: next, at: now });
  return next;
}
const hearRev = (sock: Sock, state: GigState, what: string) => sock.hear((message) => message.kind === "gig-state" && message.state?.gigId === state.gigId && message.state.rev >= state.rev, what);

const sockets: Sock[] = [];
const sockOn = async (phone: Phone, room: string, gigId: string) => {
  const sock = new Sock(phone, room);
  sockets.push(sock);
  return sock.join(gigId);
};
const workers: { dispose(): Promise<void> }[] = [];
const workerWith = async (extra: Record<string, string> = {}, persist: string | false = false) => {
  const started = await startApi(extra, persist);
  workers.push(started.worker);
  return started;
};

/** A setlist Live now, led by Mo with Kit beside him, and the code Ada shows for it. */
async function liveSet(band: Band, name: string) {
  const setlistId = await band.newSet(name);
  const code = await band.setCode(band.ada, setlistId);
  const gigId = await band.goLive(band.mo, setlistId, [band.mo, band.kit]);
  return { setlistId, code, gigId };
}
const walkerIn = async (band: Band, code: string, name = "Wren") => {
  const phone = new Phone(band.ada.base);
  const gig = ok(await scan(phone, code, { name }), `${name} joins`);
  return { phone, gig };
};
const guestsOf = async (band: Band, gigId: string, who: Player = band.mo) => ok(await band.gigCall(who, "guests", gigId), `${who.name} lists the guests`).guests as Json[];
const nextSong = (band: Band, leader: Sock) => ({ kind: "goTo", key: (leader.state.current as Json[]).at(-1)!.value === band.songIds[1] ? band.songIds[2] : band.songIds[1] });

/** S1 and S14: the whole way in, on whatever settings the Worker has. */
async function followsAlong(band: Band) {
  const { ada, mo, kit, bandId, songIds } = band;
  const setlistId = await band.newSet("Grange set");
  const code = await band.setCode(ada, setlistId);
  const details = { venue: "Grange Hall", address: "12 Mill Road", notes: "Load in at the back" };
  const gigId = newId("gig");
  const date = new Date().toISOString().slice(0, 10);
  ok(await ada.call("/api/bands/gig/plan", { bandId, gigId, setlistId, name: "Grange night", date, lineup: [mo.userId, kit.userId], leader: mo.userId, ...details }), "Ada plans the night");
  const leader = await sockOn(mo, bandId, gigId).catch(async () => {
    throw new Error("Mo's phone joins the planned gig");
  });
  const state = m.startGig({ gigId, order: songIds, leader: mo.userId, admin: ada.userId, backup: null, lineup: [mo.userId, kit.userId], route: "auto", scrollAlong: false, now: Date.now() as never });
  leader.heard.push({ kind: "gig-state", state });
  leader.send({ kind: "gig-start", state, at: state.changedAt });
  await leader.caughtUp();

  const walker = new Phone(ada.base);
  const shown = ok(await look(walker, code), "the code opens with no account");
  assert.deepEqual(shown, { bandName: "The Late Shift", setlistName: "Grange set", live: true, lookEveryMs: 15_000, member: false }, "and says only what is on and who plays");
  const before = Date.now();
  const joined = ok(await scan(walker, code, { name: "  Wren   Hale " }), "the walker joins");
  const { expiresAt, ...said } = joined;
  assert.deepEqual(said, { bandId, gigId, gigName: "Grange night", bandName: "The Late Shift", walkIn: true }, "the join's answer");
  assert.ok(expiresAt >= before + 6 * HOUR && expiresAt <= Date.now() + 6 * HOUR, `the pass runs 6 hours at most (${(expiresAt - before) / HOUR})`);
  assert.match(walker.lastSetCookie ?? "", /^mls_guest=[^;]+;.*HttpOnly/, "the guest cookie is set");

  const opened = ok(await band.gigCall(walker, "open", gigId), "the walker opens the gig");
  assert.deepEqual([opened.gig.venue, opened.gig.address, opened.gig.notes], [null, null, null], "with no venue, address or notes");
  assert.deepEqual(opened.names, { [mo.userId]: "Mo", [kit.userId]: "Kit" }, "and the lineup by first name");
  const pack = ok(await band.gigCall(walker, "pack", gigId), "the walker downloads the charts");
  assert.deepEqual(pack.songs.map((song: Json) => song.songId), songIds, "every chart of the set");
  assert.deepEqual([pack.secret, pack.gig.venue, pack.gig.address, pack.gig.notes], [null, null, null, null], "and no secret or details");
  const whole = JSON.stringify([shown, joined, opened, pack]);
  for (const hidden of [...Object.values(details), "Diaz", "Lark"]) assert.ok(!whole.includes(hidden), `"${hidden}" is sent nowhere`);
  const members = ok(await band.gigCall(mo, "pack", gigId), "Mo downloads the charts");
  assert.ok(typeof members.secret === "string" && members.gig.venue === details.venue, "a player still gets the secret and the venue");

  const following = await sockOn(walker, bandId, gigId);
  assert.equal(following.state.leader, mo.userId, "the walker follows Mo");
  const moved = tap(leader, mo.userId, nextSong(band, leader));
  assert.deepEqual((await hearRev(following, moved, "the next song")).state.current, moved.current, "and hears the next song");
  const keyed = tap(leader, mo.userId, { kind: "key", song: songIds[0], semitones: 2 });
  assert.deepEqual((await hearRev(following, keyed, "the new key")).state.keys, keyed.keys, "and the leader's key");
}

/** mulberry32: a small seeded random. */
function randomFrom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
const PIECES = ["Wren", "Bo", " ", "   ", "\t", "\n", "\u0000", "\u0007", "\u001b[31m", "\u0085", "<b>", "</script>", "<img src=x onerror=alert(1)>", "'; DROP TABLE guests;--", "\u202e", "\u200b", "🎸", "👩‍🎤", "é", "李", "a".repeat(30), "-"];

/** The names a phone may send, each with what must be true of the one kept. */
function randomName(random: () => number): string {
  return Array.from({ length: Math.floor(random() * 7) }, () => PIECES[Math.floor(random() * PIECES.length)]).join("");
}
function checkName(sent: string, kept: unknown) {
  const shown = JSON.stringify([sent, kept]);
  assert.ok(typeof kept === "string" && kept.length > 0, `a name is kept ${shown}`);
  assert.ok(kept.length <= 40, `at most 40 characters ${shown}`);
  assert.equal(kept, kept.trim(), `trimmed ${shown}`);
  assert.ok(!CONTROL.test(kept) && !/[\u202e\u200b]/.test(kept), `with no control or hidden characters ${shown}`);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(kept), `and no half of an emoji ${shown}`);
  if (/^[A-Za-z<>/-]+( [A-Za-z<>/-]+)*$/.test(sent) && sent.length <= 40) assert.equal(kept, sent, `a plain name as it was typed ${shown}`);
  if (!/[\p{L}\p{N}\p{P}\p{S}]/u.test(sent)) assert.equal(kept, "Guest", `a blank one reads Guest ${shown}`);
}

/** Every saved database under `folder` that has `table`, opened, used and closed. */
function inDatabases(folder: string, table: string, use: (db: DatabaseSync) => void) {
  for (const file of (readdirSync(folder, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(folder, file));
    try {
      if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table)) use(db);
    } finally {
      db.close();
    }
  }
}

try {
  if (wants("S2", "S3", "S5", "S6", "S6b", "S7", "S8", "S9", "S11", "S12", "S13", "S14", "S15", "S17", "S19", "S21")) {
    const { base } = await workerWith({ PREVIEW_OPEN_ACCESS: "" });
    const band = await bandOn(base);
    const { ada, mo, kit, bandId } = band;

    await check("S14 locked-down settings: with accounts required and no sign-in shortcut, a walk-in follows along", () => followsAlong(band));

    await check("S2 before the start: a scan waits, and the same phone is in once the leader goes Live", async () => {
      const setlistId = await band.newSet("Early set");
      const code = await band.setCode(ada, setlistId);
      const walker = new Phone(base);
      assert.equal(ok(await look(walker, code), "the code opens early").live, false, "nothing is live yet");
      assert.deepEqual(said(await scan(walker, code)), [409, "not-live"], "a join waits");
      assert.equal(walker.cookie, "", "and stores nothing on the phone");
      const gigId = await band.goLive(mo, setlistId);
      assert.deepEqual(await guestsOf(band, gigId), [], "or in the band");
      assert.equal(ok(await look(walker, code), "the code opens again").live, true, "now it is live");
      assert.equal(ok(await scan(walker, code), "the same phone joins").gigId, gigId, "and the join works");
      assert.deepEqual(said(await look(walker, "nonsense")), [404, "bad-code"], "a made-up code opens nothing");
    });

    const endings: [string, (sent: Sent, leader: Sock) => Promise<unknown>][] = [
      ["the End route", async ({ gig }) => ok(await band.gigCall(mo, "end", gig.gigId), "Mo ends it")],
      ["the leader's phone", async (_, leader) => tap(leader, mo.userId, { kind: "end" })],
    ];
    for (const [how, end] of endings)
      await check(`S3 the end by ${how}: the guest hears it, is let go, and the old pass opens nothing again`, async () => {
        const set = await liveSet(band, `Ends by ${how}`);
        const leader = await sockOn(mo, bandId, set.gigId);
        const { phone, gig } = await walkerIn(band, set.code);
        const sock = await sockOn(phone, bandId, set.gigId);
        await end({ gig, sock }, leader);
        assert.deepEqual(await sock.closing("the guest's socket"), { code: 4404, reason: "pass-ended" }, "the socket closes");
        assert.equal(sock.state.status, "ended", "after it heard the set end");
        for (const what of ["open", "pack"]) assert.deepEqual(said(await band.gigCall(phone, what, set.gigId)), [410, "pass-ended"], `gig/${what} is over`);
        assert.deepEqual(said(await scan(phone, set.code)), [409, "not-live"], "there is nothing to join");
        const again = await band.goLive(mo, set.setlistId);
        for (const what of ["open", "pack"]) assert.ok((await band.gigCall(phone, what, again)).status >= 400, `the old pass does not ${what} the next set`);
        assert.equal(ok(await scan(phone, set.code), "the same phone scans again").gigId, again, "a new join opens the new set");
        for (const what of ["open", "pack"]) assert.ok((await band.gigCall(phone, what, set.gigId)).status >= 400, `and never the old one (${what})`);
      });

    await check("S5 scope: a walk-in, with an account or without, opens nothing but its own set", async () => {
      const set = await liveSet(band, "Scoped set");
      const other = await liveSet(band, "Other set");
      const { phone } = await walkerIn(band, set.code);
      const zed = await playerOn(base, "Zed Pike");
      assert.equal(ok(await scan(zed, set.code), "Zed joins on his account").walkIn, true, "as a walk-in");
      const songId = band.songIds[0];
      for (const who of [phone, zed]) {
        const calls: [string, Json?][] = [
          ["/api/bands/open", { bandId }],
          ["/api/bands/library", { bandId }],
          ["/api/bands/library/copy-song", { bandId, songId }],
          ["/api/bands/setlist-code", { code: other.code }],
          ["/api/bands/notes/list", { bandId, songId }],
          ["/api/chat/open", { roomId: bandId }],
          ["/api/chat/send", { roomId: bandId, msgId: `msg_${newClaimKey()}`, text: "hello" }],
          ["/api/bands/gig/list", { bandId }],
          ["/api/bands/gig/open", { bandId, gigId: other.gigId }],
          ["/api/bands/gig/pack", { bandId, gigId: other.gigId }],
          ["/api/bands/gig/guests", { bandId, gigId: set.gigId }],
          ["/api/bands/gig/end", { bandId, gigId: set.gigId }],
          ["/api/bands/setlist-code/reset", { bandId, setlistId: set.setlistId }],
        ];
        for (const [path, body] of calls) refusedBare(await who.call(path, body), path);
        assert.equal(ok(await band.gigCall(who, "open", set.gigId), "its own set").gig.gigId, set.gigId, "its own set still opens");
      }
      refusedBare(await phone.call("/api/backup"), "the backup of a phone with no account");
      const backup = await zed.call("/api/backup");
      assert.ok(!JSON.stringify(backup.body).includes("Porch Light"), "Zed's own backup holds nothing of the band's");
    });

    await check("S6 sends: a walk-in's phone changes nothing, reaches no one and stays joined", async () => {
      const set = await liveSet(band, "Quiet set");
      const leader = await sockOn(mo, bandId, set.gigId);
      const { phone } = await walkerIn(band, set.code);
      const sock = await sockOn(phone, bandId, set.gigId);
      await Promise.all([leader.caughtUp(), sock.caughtUp()]);
      const held = leader.state as GigState;
      const [fromLeader, from] = [leader.heard.length, sock.heard.length];
      const leaderSocket = sock.heard.find((message) => message.kind === "gig")!.leader as string;
      assert.ok(leaderSocket, "the walk-in knows the leader's socket");
      const replies = (kinds: string[]) => sock.heard.slice(from).filter((message) => kinds.includes(message.kind));

      const op = { kind: "stop", opId: "walk-in-op", epoch: held.epoch };
      sock.send({ kind: "gig-op", op, state: { ...held, rev: held.rev + 1 }, at: Date.now() });
      sock.send({ kind: "gig-start", state: { ...held, rev: held.rev + 1 }, at: Date.now() });
      await sock.caughtUp();
      assert.deepEqual(replies(["gig-refused"]).map((message) => [message.opId, message.refused]), [["walk-in-op", "not-allowed"], [null, "not-allowed"]], "both are refused");

      const quiet = sock.heard.length;
      for (const kind of ["intro", "ping", "pong", "link"]) sock.send({ kind, to: leaderSocket, body: { hi: true } });
      for (const kind of ["roster-ask", "update-now"]) sock.send({ kind, gigId: set.gigId });
      sock.send({ kind: "no-such-kind" });
      sock.send("not json");
      sock.send({ kind: "gig-state", gigId: set.gigId, pad: "x".repeat(2000) });
      sock.send({ kind: "time", n: 99_999, t0: 0, pad: "x".repeat(2000) });
      await sock.caughtUp();
      await leader.caughtUp();
      assert.deepEqual(sock.heard.slice(quiet).filter((message) => !(message.kind === "time" && message.n < 99_999)).map((message) => message.kind), [], "the rest gets no reply at all");
      assert.deepEqual(leader.heard.slice(fromLeader).filter((message) => message.kind !== "time").map((message) => message.kind), [], "and nothing reaches the leader's phone");
      const fresh = await sockOn(kit, bandId, set.gigId);
      assert.deepEqual(fresh.state, held, "the set is as it was");
      const moved = tap(leader, mo.userId, nextSong(band, leader));
      await hearRev(sock, moved, "the next song, still joined");
      fresh.ws.close();
    });

    await check("S6b sockets: one guest holds three in a set, and a fourth closes the oldest", async () => {
      const set = await liveSet(band, "Tabs set");
      const { phone } = await walkerIn(band, set.code);
      const tabs: Sock[] = [];
      for (let n = 0; n < 4; n += 1) tabs.push(await sockOn(phone, bandId, set.gigId));
      assert.equal((await tabs[0].closing("the oldest tab")).code, 4404, "the oldest goes");
      await Promise.all(tabs.slice(1).map((tab) => tab.caughtUp()));
      assert.deepEqual(tabs.slice(1).map((tab) => tab.closed), [null, null, null], "the other three stay");
      const { phone: another } = await walkerIn(band, set.code, "Bo");
      await sockOn(another, bandId, set.gigId);
      await Promise.all(tabs.slice(1).map((tab) => tab.caughtUp()));
      assert.deepEqual(tabs.slice(1).map((tab) => tab.closed), [null, null, null], "and another guest's phone takes none of them");
    });

    await check("S7 remove: the guest is out of this set at once, and the lineup fetches nothing", async () => {
      const set = await liveSet(band, "Remove set");
      const leader = await sockOn(mo, bandId, set.gigId);
      const packBefore = ok(await band.gigCall(mo, "pack", set.gigId), "Mo's pack");
      const { phone } = await walkerIn(band, set.code, "Wren");
      const sock = await sockOn(phone, bandId, set.gigId);
      const { phone: bo } = await walkerIn(band, set.code, "Bo");
      const [wren, second] = await guestsOf(band, set.gigId);
      assert.deepEqual([wren.name, wren.here, second.name, second.here], ["Wren", true, "Bo", false], "the list has both, and who is here");
      assert.deepEqual(Object.keys(wren).sort(), ["here", "joinedAt", "name", "passId"], "and no id of anyone");
      const remove = (who: Phone, passId: unknown, gigId = set.gigId) => band.gigCall(who, "guests/remove", gigId, { passId });
      assert.deepEqual(said(await remove(kit, wren.passId)), [403, "not-allowed"], "a player who doesn't lead can't remove");
      assert.deepEqual(said(await band.gigCall(kit, "guests", set.gigId)), [403, "not-allowed"], "or list");
      assert.deepEqual(said(await remove(mo, "pass_short")), [400, "bad-request"], "a bad pass id");
      assert.deepEqual(said(await remove(mo, newId("pass"))), [404, "not-found"], "an unknown pass");
      const elsewhere = await liveSet(band, "Elsewhere set");
      assert.deepEqual(said(await remove(mo, wren.passId, elsewhere.gigId)), [404, "not-found"], "a pass of another set");
      assert.equal((await guestsOf(band, set.gigId)).length, 2, "none of that removed anyone");

      const from = leader.heard.length;
      assert.deepEqual(ok(await remove(mo, wren.passId), "Mo removes Wren").guests.map((guest: Json) => guest.name), ["Bo"], "Bo is left");
      assert.deepEqual(await sock.closing("Wren's socket"), { code: 4404, reason: "pass-revoked" }, "Wren's phone is let go");
      assert.deepEqual(ok(await remove(mo, wren.passId), "Mo removes Wren again").guests.map((guest: Json) => guest.name), ["Bo"], "the same answer");
      for (const reply of [await scan(phone, set.code), await band.gigCall(phone, "open", set.gigId), await band.gigCall(phone, "pack", set.gigId)]) assert.deepEqual(said(reply), [410, "pass-revoked"], "Wren stays out of this set");
      await leader.caughtUp();
      assert.ok(!leader.heard.slice(from).some((message) => message.kind === "on-lineup"), "no player is asked to fetch the pack");
      const packAfter = ok(await band.gigCall(mo, "pack", set.gigId), "Mo's pack again");
      assert.deepEqual([packAfter.packRev, packAfter.secret], [packBefore.packRev, packBefore.secret], "the pack and its secret are as they were");

      tap(leader, mo.userId, { kind: "setBackup", userId: kit.userId });
      await leader.caughtUp();
      const passIds = async (who: Player) => (await guestsOf(band, set.gigId, who)).map((guest) => guest.passId);
      ok(await remove(kit, (await passIds(kit))[0]), "the backup removes Bo");
      const { phone: cy } = await walkerIn(band, set.code, "Cy");
      ok(await remove(ada, (await passIds(ada))[0]), "the admin removes Cy");
      for (const gone of [bo, cy]) assert.deepEqual(said(await band.gigCall(gone, "open", set.gigId)), [410, "pass-revoked"], "both are out");
      ok(await band.gigCall(mo, "end", set.gigId), "Mo ends it");
      await band.goLive(mo, set.setlistId);
      ok(await scan(phone, set.code), "Wren may join the next set");
    });

    await check("S8 reset: every member's code for the setlist stops, guests inside stay, and a fresh code works", async () => {
      const set = await liveSet(band, "Reset set");
      const kits = await band.setCode(kit, set.setlistId);
      const otherSet = await liveSet(band, "Untouched set");
      const leader = await sockOn(mo, bandId, set.gigId);
      const { phone } = await walkerIn(band, kits);
      const sock = await sockOn(phone, bandId, set.gigId);
      const reset = (who: Phone, setlistId: unknown = set.setlistId) => who.call("/api/bands/setlist-code/reset", { bandId, setlistId });
      assert.deepEqual(said(await reset(kit)), [403, "not-allowed"], "a player who doesn't lead can't reset");
      assert.deepEqual(said(await reset(ada, 7)), [400, "bad-request"], "a setlist id that is not one");
      assert.deepEqual(said(await reset(ada, "no-such-setlist")), [404, "not-found"], "a setlist the band hasn't got");
      ok(await look(new Phone(base), kits), "the code still opens");
      assert.deepEqual(ok(await reset(mo), "Mo resets"), { ok: true }, "the leader may");
      for (const code of [set.code, kits]) {
        assert.deepEqual(said(await look(new Phone(base), code)), [410, "code-stopped"], "the code is stopped");
        assert.deepEqual(said(await scan(new Phone(base), code)), [410, "code-stopped"], "for a join too");
        assert.equal((await fetch(new URL(`/c/${code}`, base), { redirect: "manual" })).status, 410, "and on its web page");
      }
      await hearRev(sock, tap(leader, mo.userId, nextSong(band, leader)), "the next song after the reset");
      ok(await band.gigCall(phone, "pack", set.gigId), "the guest inside keeps the set");
      const fresh = await band.setCode(kit, set.setlistId);
      assert.ok(![set.code, kits].includes(fresh), "the next code is a new one");
      await walkerIn(band, fresh, "Bo");
      ok(await look(new Phone(base), otherSet.code), "another setlist's code is untouched");
      ok(await band.gigCall(mo, "end", set.gigId), "Mo ends it");
      assert.deepEqual(said(await reset(mo)), [403, "not-allowed"], "once it is over, its leader can't reset");
      ok(await reset(ada), "the admin can");
      assert.deepEqual(said(await look(new Phone(base), fresh)), [410, "code-stopped"], "with nothing live");
    });

    await check("S9 repeats: one phone is one guest however often it asks", async () => {
      const set = await liveSet(band, "Repeat set");
      const claimKey = newClaimKey();
      const first = new Phone(base);
      for (const [more, what] of [[{ claimKey: undefined }, "no claim key"], [{ claimKey: "short" }, "a broken claim key"], [{ name: 7 }, "a name that is not text"]] as const)
        assert.deepEqual(said(await scan(first, set.code, more)), [400, "bad-request"], what);
      assert.deepEqual(await guestsOf(band, set.gigId), [], "and none of them is stored");
      const gig = ok(await scan(first, set.code, { claimKey }), "a phone joins");
      const retry = new Phone(base);
      assert.deepEqual(ok(await scan(retry, set.code, { claimKey }), "its answer was lost, so it asks again"), gig, "the same pass comes back");
      assert.equal(guestIdOf(retry), guestIdOf(first), "for the same guest");
      assert.deepEqual(ok(await scan(first, set.code, { name: "Someone Else" }), "it scans again with its cookie"), gig, "the same pass");
      assert.deepEqual((await guestsOf(band, set.gigId)).map((guest) => guest.name), ["Wren"], "one guest");
      await walkerIn(band, set.code, "Wren");
      assert.deepEqual((await guestsOf(band, set.gigId)).map((guest) => guest.name), ["Wren", "Wren"], "a second phone is a second guest, whatever its name");

      const passId = newId("pass");
      const invited = ok(await ada.call("/api/bands/guests/create", { bandId, gigId: set.gigId, passId, name: "Gus", canSeeChat: false, canSeeSetlists: false }), "Ada invites Gus").code;
      const gus = new Phone(base);
      const week = ok(await gus.call("/api/guest/claim", { code: invited, claimKey: newClaimKey() }), "Gus accepts his 7 days").expiresAt;
      const again = ok(await scan(gus, set.code), "Gus scans the setlist code too");
      assert.deepEqual([again.walkIn, again.expiresAt], [false, week], "and keeps the pass he has");
      assert.equal((await guestsOf(band, set.gigId)).length, 2, "with no second one");
    });

    await check("S11 limits: a full room gets in on one Wi-Fi, and the next one past the limit waits", async () => {
      const from = (ip: string) => ({ "cf-connecting-ip": ip });
      const set = await liveSet(band, "Busy set");
      const many = async (count: number, ip: string) => {
        for (let done = 0; done < count; done += 20) {
          const replies = await Promise.all(Array.from({ length: Math.min(20, count - done) }, () => scan(new Phone(base), set.code, {}, from(ip))));
          for (const reply of replies) assert.equal(reply.status, 200, `join ${done} of ${count} at ${ip} (${JSON.stringify(reply.body)})`);
        }
      };
      const waits = (reply: Reply, what: string) => {
        assert.deepEqual(said(reply), [429, "too-many"], what);
        assert.ok(reply.body.waitMs > 0 && reply.body.waitMs <= 10 * 60_000, `for at most 10 minutes (${reply.body.waitMs})`);
      };
      await many(30, "203.0.113.5");
      await many(90, "203.0.113.5");
      const late = new Phone(base);
      waits(await scan(late, set.code, {}, from("203.0.113.5")), "the 121st on one network waits");
      assert.equal(late.cookie, "", "with nothing stored on it");
      ok(await look(late, set.code, from("203.0.113.5")), "it may still look");
      await many(120, "203.0.113.6");
      waits(await scan(late, set.code, {}, from("203.0.113.7")), "the 241st on one code waits, on any network");
      assert.equal((await guestsOf(band, set.gigId)).length, 240, "240 guests are in, and there is no cap below that");
      const other = await liveSet(band, "Less busy set");
      ok(await scan(late, other.code, {}, from("203.0.113.7")), "another code has its own count");
      for (let done = 0; done < 2400; done += 50) {
        const replies = await Promise.all(Array.from({ length: 50 }, () => look(late, other.code, from("203.0.113.8"))));
        assert.ok(replies.every((reply) => reply.status === 200), `looks up to ${done + 50} pass`);
      }
      waits(await look(late, other.code, from("203.0.113.8")), "the 2,401st look on one network waits");
    });

    await check("S12 the code's maker is removed: the code admits no one", async () => {
      const set = await liveSet(band, "Maker set");
      const ren = await playerOn(base, "Ren Moss");
      await band.enter(ren);
      const code = await band.setCode(ren, set.setlistId);
      ok(await look(new Phone(base), code), "Ren's code opens");
      ok(await ada.call("/api/bands/remove", { bandId, userId: ren.userId }), "Ada removes Ren");
      assert.deepEqual(said(await look(new Phone(base), code)), [410, "code-stopped"], "Ren's code is stopped");
      assert.deepEqual(said(await scan(new Phone(base), code)), [410, "code-stopped"], "for a join too");
      assert.deepEqual(await guestsOf(band, set.gigId), [], "and no one came in");
      assert.equal(ok(await scan(ren, set.code), "Ren scans Ada's code").walkIn, true, "and is a guest like anyone");
    });

    await check("S13 a member: the scan opens the setlist as it did before", async () => {
      const set = await liveSet(band, "Member set");
      assert.equal(ok(await look(kit, set.code), "Kit looks").member, true, "the code knows a member");
      assert.deepEqual(said(await scan(kit, set.code)), [403, "in-band"], "a member is never a guest");
      assert.deepEqual(await guestsOf(band, set.gigId), [], "and gets no pass");
      assert.deepEqual(ok(await kit.call("/api/bands/setlist-code", { code: set.code }), "Kit opens the setlist"), { bandId, setlistId: set.setlistId }, "the old way still answers");
      const invite = ok(await ada.call("/api/codes", { kind: "band", bandId }), "Ada's band link").code;
      assert.deepEqual(said(await scan(new Phone(base), invite)), [400, "not-a-setlist-code"], "a band link is not a setlist code");
    });

    await check("S15 a lineup edit mid-set: guests stay, and a player taken off is let go", async () => {
      const set = await liveSet(band, "Lineup set");
      const leader = await sockOn(mo, bandId, set.gigId);
      const kits = await sockOn(kit, bandId, set.gigId);
      const { phone } = await walkerIn(band, set.code);
      const passId = newId("pass");
      const invited = ok(await ada.call("/api/bands/guests/create", { bandId, gigId: set.gigId, passId, name: "Gus", canSeeChat: false, canSeeSetlists: false }), "Ada invites Gus").code;
      const gus = new Phone(base);
      ok(await gus.call("/api/guest/claim", { code: invited, claimKey: newClaimKey() }), "Gus accepts");
      const guests = [await sockOn(phone, bandId, set.gigId), await sockOn(gus, bandId, set.gigId)];
      ok(await band.gigCall(ada, "lineup", set.gigId, { lineup: [mo.userId, ada.userId] }), "Ada swaps Kit out");
      assert.deepEqual(await kits.closing("Kit's socket"), { code: 4404, reason: "not-on-lineup" }, "Kit's phone is let go");
      const moved = tap(leader, mo.userId, nextSong(band, leader));
      for (const guest of guests) await hearRev(guest, moved, "the next song after the lineup changed");
      assert.deepEqual(guests.map((guest) => guest.closed), [null, null], "both guests are still there");
    });

    await check("S19 the admin's Guests screen: a walk-in is not on it and can't be revoked from it", async () => {
      const set = await liveSet(band, "Screen set");
      const before = ok(await band.gigCall(mo, "pack", set.gigId), "Mo's pack");
      const { phone } = await walkerIn(band, set.code);
      const [{ passId }] = await guestsOf(band, set.gigId);
      assert.deepEqual(ok(await ada.call("/api/bands/guests/list", { bandId, gigId: set.gigId }), "Ada lists the invites").passes, [], "no walk-in among them");
      assert.deepEqual(said(await ada.call("/api/bands/guests/revoke", { bandId, passId })), [404, "not-found"], "and none to revoke");
      ok(await look(new Phone(base), set.code), "the printed code still works");
      ok(await band.gigCall(phone, "open", set.gigId), "the guest is still in");
      const after = ok(await band.gigCall(mo, "pack", set.gigId), "Mo's pack again");
      assert.deepEqual([after.secret, after.packRev], [before.secret, before.packRev], "and the secret is the same");
    });

    await check("S21 the share guard: someone who followed a set shares a matching chart exactly as before", async () => {
      const set = await liveSet(band, "Share set");
      const shareOn = async (who: Player) => {
        const own = ok(await who.call("/api/bands/create", { name: `${who.name}'s trio` }), `${who.name} makes a band`).bandId;
        return said(await who.call("/api/bands/library/share-song", { bandId: own, song: chartOf("Porch Light"), choice: "public", localId: null }, { "X-Song-Shape": "chordpro" }));
      };
      const yan = await playerOn(base, "Yan Reed");
      const zoe = await playerOn(base, "Zoe Hart");
      assert.deepEqual(await shareOn(yan), [200, undefined], "someone who never followed may share it");
      const ned = await playerOn(base, "Ned Fox");
      const invited = ok(await ada.call("/api/bands/guests/create", { bandId, gigId: set.gigId, passId: newId("pass"), name: "Ned", canSeeChat: false, canSeeSetlists: false }), "Ada invites Ned").code;
      ok(await ned.call("/api/guest/claim", { code: invited }), "Ned accepts on his account");
      assert.deepEqual(await shareOn(ned), [403, "guest"], "a guest Ada invited may not, so the chart does match the band's");
      ok(await scan(zoe, set.code), "Zoe follows the set");
      assert.deepEqual(await shareOn(zoe), [200, undefined], "Zoe may while she follows");
      ok(await band.gigCall(mo, "end", set.gigId), "the set ends");
      assert.deepEqual(await shareOn(zoe), [200, undefined], "and after it");
    });

    await check("S17 and S18 the switch off, and a code signed with another key", async () => {
      const set = await liveSet(band, "Key set");
      const off = await workerWith({ SETLIST_GUESTS: "", SESSION_SECRET: "another-check-only-secret-9876543210fedcba" });
      const theirs = await bandOn(off.base);
      const dark = await liveSet(theirs, "Dark set");
      assert.deepEqual(said(await look(new Phone(off.base), dark.code)), [403, "not-in-band"], "S17 open answers as it did before");
      assert.deepEqual(said(await scan(new Phone(off.base), dark.code)), [403, "not-in-band"], "S17 and so does join");
      assert.deepEqual(await guestsOf(theirs, dark.gigId), [], "S17 with no one in");
      const walker = new Phone(base);
      assert.deepEqual(said(await look(walker, dark.code)), [404, "bad-code"], "S18 open refuses the other key's code");
      assert.deepEqual(said(await scan(walker, dark.code)), [404, "bad-code"], "S18 and so does join");
      assert.equal(walker.cookie, "", "S18 with nothing on the phone");
      assert.deepEqual(await guestsOf(band, set.gigId), [], "S18 or in the band");
    });
  }

  if (wants("S1", "S16")) {
    const open = await workerWith({ ACCOUNT_REQUIRED: "", PASSWORD_MINUTE_MS: "20" });
    const openBand = await bandOn(open.base);
    await check("S1 a phone with no account joins a Live set and follows the leader", () => followsAlong(openBand));

    const replay = process.env.SETLIST_GUEST_SEED;
    const seed = replay ? Number(replay) : Math.floor(Math.random() * 2 ** 31);
    await check(`S16 ${ROUNDS} seeded rounds: every name is kept clean, and no pass opens a set it was not made for (seed ${seed})`, async () => {
      const random = randomFrom(seed);
      const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
      type Guest = { phone: Phone; passes: Map<string, { passId: string; removed: boolean }> };
      type Set = { setlistId: string; code: string; live: string | null; gigs: string[] };
      const sets: Set[] = [];
      for (const name of ["Loop one", "Loop two"]) {
        const setlistId = await openBand.newSet(name);
        sets.push({ setlistId, code: await openBand.setCode(openBand.ada, setlistId), live: null, gigs: [] });
      }
      const guests: Guest[] = [];
      let joins = 0;
      for (let round = 0; round < ROUNDS; round += 1) {
        const set = pick(sets);
        const roll = random();
        const at = `seed ${seed}, round ${round}`;
        try {
          if (!set.live && roll < 0.5) {
            set.live = await openBand.goLive(openBand.mo, set.setlistId);
            set.gigs.push(set.live);
          } else if (roll < 0.62) {
            const guest = guests.length > 0 && random() < 0.5 ? pick(guests) : { phone: new Phone(open.base), passes: new Map() };
            const name = randomName(random);
            const reply = await scan(guest.phone, set.code, { name });
            const had = set.live ? guest.passes.get(set.live) : undefined;
            if (!set.live) assert.deepEqual(said(reply), [409, "not-live"], "nothing to join");
            else if (had?.removed) assert.deepEqual(said(reply), [410, "pass-revoked"], "a removed guest stays out");
            else {
              assert.equal(ok(reply, "a join").gigId, set.live, "the set that is on");
              joins += 1;
              if (!guests.includes(guest)) guests.push(guest);
              if (!had) {
                const made = (await guestsOf(openBand, set.live)).at(-1)!;
                checkName(name, made.name);
                guest.passes.set(set.live, { passId: made.passId, removed: false });
              }
            }
          } else if (roll < 0.74 && set.live) {
            const inside = guests.filter((guest) => guest.passes.get(set.live!)?.removed === false);
            if (inside.length) {
              const pass = pick(inside).passes.get(set.live)!;
              ok(await openBand.gigCall(openBand.mo, "guests/remove", set.live, { passId: pass.passId }), "a removal");
              pass.removed = true;
            }
          } else if (roll < 0.84 && set.live) {
            ok(await openBand.gigCall(openBand.mo, "end", set.live), "an end");
            set.live = null;
          } else if (roll < 0.9) {
            const old = set.code;
            ok(await openBand.ada.call("/api/bands/setlist-code/reset", { bandId: openBand.bandId, setlistId: set.setlistId }), "a reset");
            assert.deepEqual(said(await scan(new Phone(open.base), old)), [410, "code-stopped"], "the old code is stopped");
            set.code = await openBand.setCode(openBand.ada, set.setlistId);
          }
          const gigs = sets.flatMap((one) => one.gigs);
          if (!guests.length || !gigs.length) continue;
          const guest = pick(guests);
          const gigId = random() < 0.5 ? pick(gigs) : pick([...guest.passes.keys()]);
          const pass = guest.passes.get(gigId);
          const may = !!pass && !pass.removed && sets.some((one) => one.live === gigId);
          const reply = await openBand.gigCall(guest.phone, pick(["open", "pack"]), gigId);
          assert.equal(reply.status === 200, may, `a guest ${may ? "opens the set they joined" : "opens nothing else"} (${reply.status} ${JSON.stringify(reply.body).slice(0, 80)})`);
        } catch (error) {
          throw new Error(`${error instanceof Error ? error.message : String(error)} (${at}; replay with SETLIST_GUEST_SEED=${seed})`);
        }
      }
      assert.ok(joins > 20, `the loop joined ${joins} times`);
      // Every kind of name once more, each on a phone of its own, so a short loop never skips one.
      const last = await liveSet(openBand, "Names set");
      for (const name of [...PIECES, "", "x".repeat(39) + "🎸", "a".repeat(5000), ...Array.from({ length: 60 }, () => randomName(random))]) {
        ok(await scan(new Phone(open.base), last.code, { name }), `a join as ${JSON.stringify(name.slice(0, 50))}`);
        checkName(name, (await guestsOf(openBand, last.gigId)).at(-1)!.name);
      }
    });
  }

  if (wants("S4")) {
    // A quarter of this Worker's 8-second day is the walk-in's 6 hours.
    const SHORT_DAY = 8000;
    const short = await workerWith({ GUEST_DAY_MS: String(SHORT_DAY) });
    const shortBand = await bandOn(short.base);
    await check("S4 six hours on: the socket closes at the next send, reads refuse, and a new scan is a new pass", async () => {
      const set = await liveSet(shortBand, "Long set");
      const leader = await sockOn(shortBand.mo, shortBand.bandId, set.gigId);
      const asked = Date.now();
      const { phone, gig } = await walkerIn(shortBand, set.code);
      const madeAt = gig.expiresAt - SHORT_DAY / 4;
      assert.ok(madeAt >= asked && madeAt <= Date.now(), `the pass is a quarter of a day from the join (${madeAt - asked} ms after the ask)`);
      const sock = await sockOn(phone, shortBand.bandId, set.gigId);
      await hearRev(sock, tap(leader, shortBand.mo.userId, nextSong(shortBand, leader)), "a song inside the 6 hours");
      await until(async () => Date.now(), (now) => now > gig.expiresAt);
      const late = tap(leader, shortBand.mo.userId, nextSong(shortBand, leader));
      assert.deepEqual(await sock.closing("the guest's socket"), { code: 4404, reason: "pass-ended" }, "the socket closes");
      assert.ok(sock.state.rev < late.rev, "before it hears another song");
      for (const what of ["open", "pack"]) assert.deepEqual(said(await shortBand.gigCall(phone, what, set.gigId)), [410, "pass-ended"], `gig/${what} refuses`);
      const again = ok(await scan(phone, set.code), "the set is still on, so a new scan works");
      assert.ok(again.gigId === set.gigId && again.expiresAt > gig.expiresAt, "with a new end");
    });
  }

  await check("S20 an idle set: after 8 hours untouched the first read already refuses", async () => {
    const folder = join(scratch, "idle");
    const first = await startApi({}, folder);
    const before = await bandOn(first.base);
    const idle = [];
    for (const [what, hours, answer] of [["open", 9, "pass-ended"], ["pack", 9, "pass-ended"], ["open", 8 - 1 / 60, undefined], ["pack", 8 - 1 / 60, undefined]] as const) {
      const set = await liveSet(before, `${what} after ${hours}`);
      const leader = await sockOn(before.mo, before.bandId, set.gigId);
      const { phone } = await walkerIn(before, set.code);
      tap(leader, before.mo.userId, nextSong(before, leader));
      await leader.caughtUp();
      idle.push({ what, hours, answer, set, phone });
    }
    await first.worker.dispose();
    inDatabases(folder, "guest_passes", (db) => {
      for (const { hours, set } of idle) db.prepare(`UPDATE gigs SET state = json_set(state, '$.changedAt', ?) WHERE gig_id = ?`).run(Date.now() - hours * HOUR, set.gigId);
    });

    const second = await startApi({}, folder);
    try {
      for (const { what, hours, answer, set, phone } of idle) {
        const again = Object.assign(new Phone(second.base), { cookie: phone.cookie });
        assert.deepEqual(said(await before.gigCall(again, what, set.gigId)), [answer ? 410 : 200, answer], `gig/${what} ${hours.toFixed(2)} hours on`);
        const fresh = new Phone(second.base);
        assert.equal(ok(await look(fresh, set.code), "the code opens").live, !answer, "the code says whether it is live");
        assert.deepEqual(said(await scan(fresh, set.code)), answer ? [409, "not-live"] : [200, undefined], "and lets someone in only then");
      }
    } finally {
      await second.worker.dispose();
    }
  });

  await check("S22 the sweep: a guest gone 8 days leaves no row, and everyone newer stays", async () => {
    const folder = join(scratch, "state");
    const first = await startApi({}, folder);
    const swept = await bandOn(first.base);
    const gone = await liveSet(swept, "Gone set");
    const old = await walkerIn(swept, gone.code, "Old");
    const recent = await walkerIn(swept, gone.code, "Recent");
    const zed = await playerOn(first.base, "Zed Pike");
    ok(await scan(zed, gone.code), "Zed follows on his account");
    const invited = ok(await swept.ada.call("/api/bands/guests/create", { bandId: swept.bandId, gigId: gone.gigId, passId: newId("pass"), name: "Gus", canSeeChat: false, canSeeSetlists: false }), "Ada invites Gus").code;
    const gus = new Phone(first.base);
    ok(await gus.call("/api/guest/claim", { code: invited, claimKey: newClaimKey() }), "Gus accepts his 7 days");
    ok(await swept.gigCall(swept.mo, "end", gone.gigId), "the set ends");
    const next = await liveSet(swept, "Next set");
    await first.worker.dispose();

    const ids = { old: guestIdOf(old.phone), recent: guestIdOf(recent.phone), gus: guestIdOf(gus), zed: zed.userId };
    assert.equal(new Set(Object.values(ids)).size, 4, "four people");
    const ended = { [ids.old]: Date.now() - 8 * DAY - 60_000, [ids.recent]: Date.now() - 8 * DAY + HOUR, [ids.zed]: Date.now() - 9 * DAY };
    inDatabases(folder, "guests", (db) => Object.entries(ended).forEach(([id, at]) => db.prepare(`UPDATE guests SET last_pass_end = ? WHERE guest_id = ?`).run(at, id)));
    inDatabases(folder, "guest_passes", (db) => Object.entries(ended).forEach(([id, at]) => db.prepare(`UPDATE guest_passes SET expires_at = ? WHERE claimed_by = ?`).run(at, id)));
    const held = () => {
      const count = (table: string, column: string, id: string) => {
        let rows = 0;
        inDatabases(folder, table, (db) => (rows += Number(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${column} = ?`).get(id)!.n)));
        return rows;
      };
      return Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, [count("guests", "guest_id", id), count("guest_gigs", "user_id", id), count("guest_passes", "claimed_by", id)]]));
    };
    assert.deepEqual(held(), { old: [1, 1, 1], recent: [1, 1, 1], gus: [1, 1, 1], zed: [0, 1, 1] }, "what is kept before");

    const second = await startApi({}, folder);
    try {
      ok(await scan(new Phone(second.base), next.code), "someone new joins");
      const gusOn = Object.assign(new Phone(second.base), { cookie: gus.cookie });
      ok(await swept.gigCall(gusOn, "pack", gone.gigId), "Gus still has his week");
    } finally {
      await second.worker.dispose();
    }
    assert.deepEqual(held(), { old: [0, 0, 0], recent: [1, 1, 1], gus: [1, 1, 1], zed: [0, 1, 1] }, "only the one gone 8 days is cleared");
  });
} finally {
  for (const sock of sockets) sock.ws.close();
  for (const worker of workers) await worker.dispose();
}

/** Asks again until the answer satisfies `done`, for at most 10 seconds, and returns the last answer. */
async function until<T>(ask: () => Promise<T>, done: (answer: T) => boolean): Promise<T> {
  for (const end = Date.now() + 10_000; ; await new Promise((next) => setTimeout(next, 10))) {
    const answer = await ask();
    if (done(answer) || Date.now() > end) return answer;
  }
}

console.log(`check:setlist-guest: ${failed ? `${failed} of ${ran} failed` : `all ${ran} passed`}${only ? ` (only ${only.join(", ")})` : ""}`);
if (ran === 0) failed = 1;
process.exit(failed ? 1 : 0);
