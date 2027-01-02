import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { passwordKey } from "../src/password.ts";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, readQr, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { bandPageReady, openBandSection } from "./nav-band.ts";

/**
 * C21c: a guest pass lets a fill-in player who isn't in the band open tonight's setlist and follow the gig for as long
 * as the admin chose (PLAN.md 7.14). One case per pass condition, named by it. The Worker cases use phones made straight
 * against the API; the sign-up, dismiss, admin screen and offline expiry cases drive the built app in headless Chrome
 * (`CHROME` names the browser). Paths come from fileURLToPath and path.join so the script runs on Windows and Linux.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const DAY_MS = 24 * 60 * 60 * 1000;
const NOT_ON_LINEUP_CLOSE = 4404;
const ENDED_BY_BAND = "This pass was ended by the band";
const PASS_ENDED = "This pass has ended";

const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const chart = (index: number, title: string): SongContent => {
  const { id: _id, ...song } = seed.songs[index];
  return { ...song, title, body: [{ heading: "Tag", lines: [{ chords: "G", lyrics: `${title} tag line` }] }, ...song.body] };
};

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

type Reply = { status: number; body: any };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: Reply) => [reply.status, reply.body?.error];
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const newMsgId = () => randomBytes(9).toString("base64url");
const today = () => new Date().toLocaleDateString("en-CA");

/** The Worker's end for a pass nobody has accepted yet: the end of the gig's date in UTC-12 (worker/room-guest.ts `inviteEnd`). */
const inviteEnd = (gigDate: string) => Date.parse(`${gigDate}T00:00:00Z`) + 36 * 60 * 60 * 1000;
/** Rule flip (signin-guest-week): an accepted pass runs 7 days of GUEST_DAY_MS from the claim, so a case that waits for the end runs on a Worker with this short day. */
const shortDay = (lasts: number) => String(Math.ceil(lasts / 7));

/** One export of the phone's code, bundled the way the phone gets it. */
async function loadPhone<T>(contents: string): Promise<T> {
  const bundled = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-")), "phone.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const phone = {
  ...(await loadPhone<{ startGig: typeof import("../src/gig-state.ts").startGig }>(`export { startGig } from "./src/gig-state.ts";`)),
};

await check("a band room made from the member tables alone still refuses a removed member and a stranger not-a-member", async () => {
  const bundled = await build({
    stdin: { contents: `export { createMemberTables, bandRoom } from "./worker/room-members.ts";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    external: ["cloudflare:workers"],
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-members-")), "members.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  const w = await import(pathToFileURL(file).href);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const statement = db.prepare(query);
      const reads = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(query) || /\bRETURNING\b/i.test(query);
      const rows = reads ? (statement.all(...(bindings as never[])) as Record<string, unknown>[]) : [];
      if (!reads) statement.run(...(bindings as never[]));
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
    },
  };
  const band = { sql, bandId: "band_GuestMemberTables000000" };
  w.createMemberTables(sql);
  const t0 = Date.now();
  w.bandRoom.create(band, { userId: "u-ann", name: "Ann" }, "The Member Band", t0);
  w.bandRoom.join(band, { userId: "u-cat", name: "Cat" }, { inviterId: "u-ann", madeAt: t0 }, t0);
  w.bandRoom.remove(band, "u-ann", "u-cat", t0);
  const said = (userId: string) => {
    try {
      w.bandRoom.pack(band, userId);
      return "let in";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  assert.equal(said("u-cat"), "not-a-member", "the removed member");
  assert.equal(said("u-stranger"), "not-a-member", "a stranger");
  assert.equal(said("u-ann"), "let in", "the admin");
});

type Message ={ kind: string; [key: string]: any };
type Socket = { ws: WebSocket; messages: Message[]; opened: boolean; closed: Promise<number> };

/** A phone's socket to the band room, keeping every message it hears. */
function openSocket(phone: Phone, room: string, origin: string): Promise<Socket> {
  const ws = new WebSocket(phone.socketUrl(room), { headers: { origin, cookie: phone.cookie } } as unknown as string[]);
  const messages: Message[] = [];
  const closed = new Promise<number>((resolve) => ws.addEventListener("close", (event) => resolve(event.code)));
  ws.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ws, messages, opened: false, closed }), 5000);
    ws.addEventListener("message", () => (clearTimeout(timer), resolve({ ws, messages, opened: true, closed })), { once: true });
    ws.addEventListener("close", () => (clearTimeout(timer), resolve({ ws, messages, opened: false, closed })), { once: true });
  });
}

async function heard(socket: Socket, match: (message: Message) => boolean, what: string, ms = 5000): Promise<Message> {
  for (const end = Date.now() + ms; Date.now() < end; await settle(50)) {
    const found = socket.messages.find(match);
    if (found) return found;
  }
  throw new Error(`timed out waiting for ${what} (heard ${js(socket.messages.map((m) => m.kind))})`);
}

/** The close code the server sent. The local dev proxy holds TCP open after a server close, so the client finishes it. */
async function serverClose(socket: Socket, label: string) {
  for (const end = Date.now() + 5000; socket.ws.readyState === WebSocket.OPEN; await settle(50)) {
    if (Date.now() > end) throw new Error(`timed out waiting for the server to close ${label}`);
  }
  socket.ws.close();
  return socket.closed;
}

const joinGig = async (socket: Socket, gigId: string) => {
  socket.ws.send(js({ kind: "join-gig", gigId }));
  return heard(socket, (m) => m.kind === "gig" && m.gigId === gigId, "the room's gig reply");
};

let apiBase = "";
const site: Site | null = await openSite(root, "check-guest", () => apiBase).catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  failed += 1;
  return null;
});
const origin = site ? site.origin.replace("127.0.0.1", "localhost") : TEST_ORIGIN;
const apiVars = { APP_ORIGIN: origin, RP_ID: site ? "localhost" : "app.test", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" };
let { worker, base } = await startApi(apiVars);
apiBase = base;
const sockets: Socket[] = [];
const socket = async (who: Phone, room: string) => {
  const made = await openSocket(who, room, origin);
  sockets.push(made);
  return made;
};

try {
  let terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  let mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  let dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");
  const sam = await passwordPlayer(base, origin, "Sam Rivera", "samrivera");
  const alex = await passwordPlayer(base, origin, "Alex Stone", "alexstone");
  const gus = await passwordPlayer(base, origin, "Gus Horn", "gushorn");

  let bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
  let invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "a band invite").code as string;
  for (const member of [mike, dana]) ok(await member.call("/api/bands/join", { code: invite }), `${member.name} joins`);
  const share = async (title: string, index: number) =>
    ok(await terry.call("/api/bands/library/share-song", { bandId, song: chart(index, title), choice: "public", localId: null }), `Terry shares ${title}`).songId as string;
  let opener = await share("Elks Opener", 0);
  let closer = await share("Elks Closer", 1);
  let brunch = await share("Brunch Tune", 2);
  const setlist = async (name: string, songIds: string[]) =>
    ok(await terry.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public", localId: null }), `Terry shares ${name}`).setlistId as string;
  let fridaySet = await setlist("Friday set", [opener, closer]);
  let otherSet = await setlist("Other set", [brunch]);
  let lineup = [terry.userId, mike.userId, dana.userId];
  const plan = async (name: string, setlistId: string) =>
    ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name, date: today(), lineup, leader: terry.userId }), `Terry plans ${name}`).gig.gigId as string;
  let gigId = await plan("Friday at the Elks", fridaySet);
  let brunchGig = await plan("Sunday brunch", otherSet);

  type PassFields = { name?: string; expiresAt?: number; canSeeChat?: boolean; canSeeSetlists?: boolean; passId?: string; gig?: string };
  const makePass = (who: Phone, fields: PassFields = {}) =>
    who.call("/api/bands/guests/create", {
      bandId,
      gigId: fields.gig ?? gigId,
      passId: fields.passId ?? newPassId(),
      name: fields.name ?? "",
      ...(fields.expiresAt === undefined ? {} : { expiresAt: fields.expiresAt }),
      canSeeChat: fields.canSeeChat ?? false,
      canSeeSetlists: fields.canSeeSetlists ?? false,
    });
  const passesOf = async (gig = gigId) => ok(await terry.call("/api/bands/guests/list", { bandId, gigId: gig }), "Terry lists the guest passes").passes as any[];
  const land = async (code: string) => {
    const response = await fetch(new URL(`/c/${code}`, base), { redirect: "manual" });
    return { status: response.status, location: response.headers.get("location"), text: await response.text() };
  };

  // Sam's pass, made in the first case, is the one most cases below use; it is revoked last among the Worker cases.
  let samCode = "";
  let samPassId = "";

  await check("only the admin makes a guest pass, and the Worker sets its end", async () => {
    assert.deepEqual(refusal(await makePass(mike)), [403, "not-admin"], "a member can't make a guest pass");
    assert.deepEqual(refusal(await mike.call("/api/bands/guests/list", { bandId, gigId })), [403, "not-admin"], "or list them");
    assert.equal((await makePass(terry, { expiresAt: Date.now() - 1000 })).body.pass.expiresAt, inviteEnd(today()), "an end already past, sent by an older app, is ignored: the Worker sets the end");
    assert.equal((await makePass(terry, { expiresAt: Date.now() + 400 * DAY_MS })).body.pass.expiresAt, inviteEnd(today()), "and so is one more than a year out");
    assert.equal((await new Phone(base).call("/api/bands/guests/create", { bandId, gigId }, { origin })).status, 401, "a signed-out phone makes no pass");

    const expiresAt = inviteEnd(today());
    samPassId = newPassId();
    const made = ok(await makePass(terry, { name: "Sam on sax", passId: samPassId }), "Terry makes a pass");
    assert.equal(made.pass.expiresAt, expiresAt, "until it is accepted the pass ends when its invite closes, the end of the gig's date in UTC-12 (guest_passes.expires_at)");
    assert.equal(made.expiresAt, expiresAt + 7 * DAY_MS, "and its link lasts until the invite closes + 7 days, the longest an accepted pass can run (Terry, Dec 17 2026, Q1 option 2)");
    assert.equal(made.code.split(".")[0], "guest", "the code is a guest code");
    assert.equal(made.link, `${origin}/c/${made.code}`, "with a normal /c/ link");
    assert.ok(!made.link.includes("Sam") && !made.link.includes(bandId) && !made.link.includes(gigId), "the link names no band, gig or person");
    assert.deepEqual([made.pass.canSeeChat, made.pass.canSeeSetlists, made.pass.claimedBy, made.pass.revoked], [false, false, null, false], "both switches start off and nobody holds it yet");
    samCode = made.code;
    const again = ok(await makePass(terry, { name: "Sam on sax", passId: samPassId }), "the same pass sent again");
    assert.equal(again.code, made.code, "a retry with the same pass id hands back the same code, not a second pass");
    const listed = await passesOf();
    assert.equal(listed.filter((pass) => pass.passId === samPassId).length, 1, "the pass is listed once");
    assert.equal(listed.find((pass) => pass.passId === samPassId).name, "Sam on sax", "with its name");
    assert.equal((await land(made.code)).location, `${origin}/?open=gig&code=${made.code}`, "a pass link lands on the gig screen");
  });

  await check("the pass binds to the first account that opens it and a second account with the same code is refused", async () => {
    assert.deepEqual(refusal(await new Phone(base).call("/api/guest/claim", { code: samCode }, { origin })), [400, "bad-request"], "a phone with no account and no claim key is refused: there is no name-only path");
    const keyed = ok(await makePass(terry, { name: "No account" }), "a pass for a phone with no account").code as string;
    const joined = new Phone(base);
    ok(await joined.call("/api/guest/claim", { code: keyed, claimKey: randomBytes(16).toString("base64url") }, { origin }), "with a claim key it joins as a guest");
    assert.match(joined.cookie, /^mls_guest=guest_/, "and holds a guest cookie, not a session");
    const opened = ok(await sam.call("/api/guest/open", { code: samCode }), "Sam opens the pass");
    assert.equal(opened.gigName, "Friday at the Elks", "the pass names its gig");
    const claimed = ok(await sam.call("/api/guest/claim", { code: samCode }), "Sam joins as a guest");
    assert.deepEqual([claimed.bandId, claimed.gigId], [bandId, gigId], "the claim leads to the gig");
    assert.deepEqual(refusal(await alex.call("/api/guest/claim", { code: samCode })), [403, "pass-claimed"], "a second account with the same code is refused");
    assert.deepEqual(refusal(await alex.call("/api/guest/open", { code: samCode })), [403, "pass-claimed"], "and can't even read it");
    assert.ok(!JSON.stringify((await alex.call("/api/guest/open", { code: samCode })).body).includes("Elks"), "the refusal names no gig");
    ok(await sam.call("/api/guest/claim", { code: samCode }), "Sam opening it again still works");
    const held = (await passesOf()).find((pass) => pass.passId === samPassId);
    assert.deepEqual([held.claimedBy, held.claimedName], [sam.userId, "Sam Rivera"], "the admin sees who holds the pass (claimed_by)");

    const raced = ok(await makePass(terry, { name: "Raced" }), "a fresh pass").code as string;
    const [first, second] = await Promise.all([alex.call("/api/guest/claim", { code: raced }), gus.call("/api/guest/claim", { code: raced })]);
    assert.deepEqual([first.status, second.status].sort(), [200, 403], `two accounts opening one code at once: exactly one holds it (${js([first.body, second.body])})`);
    const winner = first.status === 200 ? alex : gus;
    assert.equal((await passesOf()).find((pass) => pass.name === "Raced").claimedBy, winner.userId, "and the server agrees which");
  });

  await check("a forwarded pass link opened on a second phone of the same account works", async () => {
    const pat = await passwordPlayer(base, origin, "Pat Fill", "patfill");
    const patCode = ok(await makePass(terry, { name: "Pat" }), "a pass for Pat").code as string;
    ok(await pat.call("/api/guest/claim", { code: patCode }), "Pat's phone joins as a guest");
    const second = new Phone(base);
    const secondCall = second.call.bind(second);
    second.call = (path, body, headers = {}) => secondCall(path, body, { origin, ...headers });
    const { salt } = ok(await second.call("/api/auth/password/salt", { handle: "patfill" }, { origin }), "Pat's second phone asks for the salt");
    ok(await second.call("/api/auth/password/sign-in", { handle: "patfill", key: await passwordKey("violet tram 42 lantern", salt) }, { origin }), "Pat signs in on a second phone");
    assert.notEqual(second.cookie, pat.cookie, "with a session of its own");
    ok(await second.call("/api/guest/claim", { code: patCode }), "the forwarded link opens on the second phone");
    for (const [label, who] of [["first", pat], ["second", second]] as const) {
      const pack = ok(await who.call("/api/bands/gig/pack", { bandId, gigId }), `Pat's ${label} phone downloads the pack`);
      assert.equal(pack.songs.length, 2, `the ${label} phone has tonight's charts`);
      const room = await socket(who, bandId);
      assert.ok(room.opened, `Pat's ${label} phone gets into the band room`);
      await joinGig(room, gigId);
    }
    const drops = await socket(second, bandId);
    drops.ws.close();
    await drops.closed;
    const back = await socket(second, bandId);
    assert.ok(back.opened && (await heard(back, (m) => m.kind === "hello", "hello")).lineups.includes(gigId), "a phone that drops out and comes back is still let into the gig");
    ok(await second.call("/api/guest/claim", { code: patCode }), "and rescanning the pass still works");
  });

  const samRoom = await socket(sam, bandId);
    let terryRoom = await socket(terry, bandId);
    let mikeRoom = await socket(mike, bandId);

  /** Hooks a later block adds, to recompute what it built from the band's ids when the world swaps. */
  const onSwap: (() => void)[] = [];
  /**
   * Rule flip (signin-guest-week): runs `run` in the same band, set up the same way and with tonight's gig live, on a
   * second Worker whose GUEST_DAY_MS makes a pass accepted there last about `lasts` ms. Everything the case reads (the
   * players, the band, the gig, the sockets and the app's server) points there for the case, and back after it.
   */
  const withShortDay = async (lasts: number, run: () => Promise<void>) => {
    const was = { worker, base, terry, mike, dana, bandId, invite, opener, closer, brunch, fridaySet, otherSet, lineup, gigId, brunchGig, terryRoom, mikeRoom };
    const short = await startApi({ ...apiVars, GUEST_DAY_MS: shortDay(lasts) });
    try {
      ({ worker, base } = short);
      apiBase = base;
      terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
      mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
      dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");
      bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
      invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "a band invite").code as string;
      for (const member of [mike, dana]) ok(await member.call("/api/bands/join", { code: invite }), `${member.name} joins`);
      opener = await share("Elks Opener", 0);
      closer = await share("Elks Closer", 1);
      brunch = await share("Brunch Tune", 2);
      fridaySet = await setlist("Friday set", [opener, closer]);
      otherSet = await setlist("Other set", [brunch]);
      lineup = [terry.userId, mike.userId, dana.userId];
      gigId = await plan("Friday at the Elks", fridaySet);
      brunchGig = await plan("Sunday brunch", otherSet);
      terryRoom = await socket(terry, bandId);
      mikeRoom = await socket(mike, bandId);
      await joinGig(terryRoom, gigId);
      await joinGig(mikeRoom, gigId);
      const state = phone.startGig({ gigId, order: [opener, closer], leader: terry.userId, admin: terry.userId, backup: null, lineup, route: "auto", scrollAlong: false, now: Date.now() });
      terryRoom.ws.send(js({ kind: "gig-start", state, at: Date.now() }));
      await heard(mikeRoom, (m) => m.kind === "gig-state" && m.state?.gigId === gigId, "tonight's gig live on the short-day Worker");
      for (const hook of onSwap) hook();
      await run();
    } finally {
      ({ worker, base, terry, mike, dana, bandId, invite, opener, closer, brunch, fridaySet, otherSet, lineup, gigId, brunchGig, terryRoom, mikeRoom } = was);
      apiBase = base;
      for (const hook of onSwap) hook();
      await short.worker.dispose().catch(() => {});
    }
  };

  await check("the guest sees tonight's setlist and charts and follows the mirror", async () => {
    const view = ok(await sam.call("/api/bands/gig/open", { bandId, gigId }), "Sam opens tonight's gig");
    assert.equal(view.gig.name, "Friday at the Elks", "the guest sees the gig");
    assert.deepEqual(view.songIds, [opener, closer], "and tonight's set");
    const pack = ok(await sam.call("/api/bands/gig/pack", { bandId, gigId }), "Sam downloads the pack");
    assert.deepEqual(pack.songs.map((song: { song: SongContent }) => song.song.title), ["Elks Opener", "Elks Closer"], "the pack has tonight's charts");
    const pass = (await passesOf()).find((p) => p.passId === samPassId);
    assert.equal(pack.expiresAt, pass.expiresAt, "the guest's pack carries the pass's end time");
    assert.equal(typeof pack.secret, "string", "and the gig secret, so the guest can join by QR");
    ok(await mike.call("/api/bands/gig/pack", { bandId, gigId }), "Mike downloads too");
    assert.equal((await mike.call("/api/bands/gig/pack", { bandId, gigId })).body.expiresAt, null, "a member's pack has no end time");

    assert.ok(samRoom.opened, "the guest gets into the band room");
    assert.ok((await heard(samRoom, (m) => m.kind === "hello", "hello")).lineups.includes(gigId), "and is told about tonight's gig");
    assert.ok(!(await heard(samRoom, (m) => m.kind === "hello", "hello")).lineups.includes(brunchGig), "but not about the band's other gigs");
    await joinGig(samRoom, gigId);
    await joinGig(terryRoom, gigId);
    await joinGig(mikeRoom, gigId);
    const state = phone.startGig({ gigId, order: [opener, closer], leader: terry.userId, admin: terry.userId, backup: null, lineup, route: "auto", scrollAlong: false, now: Date.now() });
    terryRoom.ws.send(js({ kind: "gig-start", state, at: Date.now() }));
    const copy = await heard(samRoom, (m) => m.kind === "gig-state" && m.state?.gigId === gigId, "the leader's state on the guest's phone");
    assert.equal(copy.state.leader, terry.userId, "the guest follows Terry");
    const live = ok(await sam.call("/api/bands/gig/live", {}), "the guest's live gigs").gigs as { gigId: string; status: string }[];
    assert.ok(live.some((gig) => gig.gigId === gigId && gig.status === "live"), `the guest's phone offers Join gig once it is live (${js(live)})`);
  });

  const gusCode = (await makePass(terry, { name: "Gus", canSeeChat: true, canSeeSetlists: true })).body.code;
  await gus.call("/api/guest/claim", { code: gusCode });
  const gusRoom = await socket(gus, bandId);

  await check("the guest sees no chat, other setlists or members unless the admin switched them on", async () => {
    assert.deepEqual(refusal(await sam.call("/api/bands/open", { bandId })), [403, "guest"], "the guest gets no members list");
    assert.deepEqual(refusal(await sam.call("/api/chat/open", { roomId: bandId })), [403, "guest"], "no band chat with the switch off");
    assert.deepEqual(refusal(await sam.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "hi all" })), [403, "guest"], "and can't post in it");
    assert.deepEqual(refusal(await sam.call("/api/bands/library", { bandId })), [403, "guest"], "no other setlists with the switch off");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/open", { bandId, gigId: brunchGig })), [403, "guest"], "no other gig");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/pack", { bandId, gigId: brunchGig })), [403, "guest"], "and no other gig's charts");

    const view = ok(await sam.call("/api/bands/gig/open", { bandId, gigId }), "Sam's gig view");
    assert.deepEqual(view.names, { [terry.userId]: "Terry", [mike.userId]: "Mike", [dana.userId]: "Dana" }, "the lineup shows first names only");
    for (const word of ["Bass", "Keys", "Drums", "admin"]) assert.ok(!JSON.stringify(view).includes(word), `the guest's gig view holds no full name or role (${word})`);

    const text = `Soundcheck at 7 ${newMsgId()}`;
    ok(await mike.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text }), "Mike posts in the band chat");
    await heard(gusRoom, (m) => m.kind === "message" && m.message?.text === text, "the post on the chat-on guest's socket");
    await heard(mikeRoom, (m) => m.kind === "message" && m.message?.text === text, "the post on Mike's socket");
    assert.ok(!samRoom.messages.some((m) => m.kind === "message"), "a chat post never reaches a chat-off guest's socket");

    const chat = ok(await gus.call("/api/chat/open", { roomId: bandId }), "Gus reads the chat with the switch on").messages as { text: string }[];
    assert.ok(chat.some((m) => m.text === text), "and sees Mike's post");
    const library = ok(await gus.call("/api/bands/library", { bandId }), "Gus reads the band's setlists with the switch on");
    assert.ok(library.setlists.some((s: { name: string }) => s.name === "Other set"), "and sees the other setlists");
    const sharers = [...new Set([...library.songs, ...library.setlists].map((item: { sharedByName: string }) => item.sharedByName))];
    assert.deepEqual(sharers, ["Terry"], "and who shared each one by first name only");
    assert.deepEqual(refusal(await gus.call("/api/bands/open", { bandId })), [403, "guest"], "the members list stays closed even with both switches on");
  });

  await check("a guest can't lead, be backup, add band songs to My Songs or send them on", async () => {
    assert.deepEqual(refusal(await terry.call("/api/bands/gig/backup", { bandId, gigId, backup: sam.userId })), [400, "not-on-lineup"], "the admin can't name a guest as backup");
    assert.equal(ok(await terry.call("/api/bands/gig/open", { bandId, gigId }), "the gig").gig.backup, null, "so the gig keeps no backup");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/backup", { bandId, gigId, backup: sam.userId })), [403, "guest"], "the guest can't name themselves backup");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/lineup", { bandId, gigId, lineup: [...lineup, sam.userId] })), [403, "guest"], "or change the lineup");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/end", { bandId, gigId })), [403, "guest"], "or end the gig");

    const takeover = { ...phone.startGig({ gigId, order: [opener, closer], leader: sam.userId, admin: terry.userId, backup: null, lineup, route: "auto", scrollAlong: false, now: Date.now() }), epoch: 5, claim: "other" };
    samRoom.ws.send(js({ kind: "gig-start", state: takeover, at: Date.now() }));
    const refused = await heard(samRoom, (m) => m.kind === "gig-refused", "the room's answer to the guest leading");
    assert.equal(refused.refused, "not-allowed", "the room refuses a guest who tries to lead");
    terryRoom.ws.send(js({ kind: "gig-state", gigId }));
    const held = await heard(terryRoom, (m) => m.kind === "gig-state", "the room's copy");
    assert.equal(held.state.leader, terry.userId, "Terry still leads");

    assert.equal((await sam.call("/api/bands/library/copy-song", { bandId, songId: opener })).status, 403, "the guest can't add a band song to My Songs");
    const trio = ok(await sam.call("/api/bands/create", { name: "Sam's Trio" }), "Sam has a band of their own").bandId as string;
    const pack = ok(await sam.call("/api/bands/gig/pack", { bandId, gigId }), "Sam's pack");
    const tonight = pack.songs[0].song as SongContent;
    assert.deepEqual(refusal(await sam.call("/api/bands/library/share-song", { bandId: trio, song: tonight, choice: "public", localId: null })), [403, "guest"], "the guest can't send tonight's chart into another band");
    assert.deepEqual(
      refusal(await sam.call("/api/codes", { kind: "my-setlist", choice: "public", name: "Took it", songs: [{ song: tonight, copyId: null }], setlistCopyId: null })),
      [403, "guest"],
      "or pass it on to a friend in a setlist copy",
    );
    ok(await sam.call("/api/bands/library/share-song", { bandId: trio, song: chart(5, "Sam's Own Tune"), choice: "public", localId: null }), "a chart of Sam's own still shares");
  });

  await check("a guest's socket leaves the gig when the pass ends, and the leader's next move never reaches it", () => withShortDay(3000, async () => {
    const kit = await passwordPlayer(base, origin, "Kit Moss", "kitmoss");
    const kitEnds = ok(await kit.call("/api/guest/claim", { code: ok(await makePass(terry, { name: "Kit" }), "a short pass for Kit").code }), "Kit joins as a guest").expiresAt as number;
    const kitRoom = await socket(kit, bandId);
    await joinGig(kitRoom, gigId);
    const asked = terryRoom.messages.length;
    terryRoom.ws.send(js({ kind: "gig-state", gigId }));
    let held = (await heard(terryRoom, (m) => m.kind === "gig-state" && terryRoom.messages.indexOf(m) >= asked, "the room's copy for Terry")).state;
    const move = (opId: string) => {
      held = { ...held, rev: held.rev + 1 };
      terryRoom.ws.send(js({ kind: "gig-op", op: { kind: "goTo", key: closer, opId, epoch: held.epoch }, state: held, at: Date.now() }));
      return held.rev;
    };
    const before = move(newMsgId());
    await heard(kitRoom, (m) => m.kind === "gig-state" && m.state?.rev === before, "the leader's move while Kit's pass lasts");
    for (; Date.now() < kitEnds + 300; ) await settle(100);
    const after = move(newMsgId());
    await heard(mikeRoom, (m) => m.kind === "gig-state" && m.state?.rev === after, "the leader's move on Mike's socket");
    assert.equal(await serverClose(kitRoom, "Kit's socket"), NOT_ON_LINEUP_CLOSE, "the ended guest's socket is closed with 4404 at the next move");
    assert.ok(!kitRoom.messages.some((m) => m.kind === "gig-state" && m.state?.rev === after), "and the move after the end never reached it");
  }));

  await check("Revoke closes the guest's link mid-gig and replaces the gig secret", async () => {
    const before = ok(await mike.call("/api/bands/gig/pack", { bandId, gigId }), "Mike's pack before");
    assert.deepEqual(refusal(await mike.call("/api/bands/guests/revoke", { bandId, passId: samPassId })), [403, "not-admin"], "a member can't revoke a pass");
    assert.equal(samRoom.ws.readyState, WebSocket.OPEN, "so the guest is still in");
    const mikeHeard = mikeRoom.messages.length;
    const revoked = ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: samPassId }), "Terry revokes Sam's pass");
    assert.equal(revoked.pass.revoked, true, "the pass reads revoked");
    assert.equal(await serverClose(samRoom, "the guest's socket"), NOT_ON_LINEUP_CLOSE, "the guest's open socket closes with 4404 at once");
    assert.equal(mikeRoom.ws.readyState, WebSocket.OPEN, "Mike's socket stays open");
    await heard(mikeRoom, (m) => m.kind === "on-lineup" && m.gigId === gigId && mikeRoom.messages.indexOf(m) >= mikeHeard, "the lineup phones told to fetch again");
    const after = ok(await mike.call("/api/bands/gig/pack", { bandId, gigId }), "Mike's pack after");
    assert.notEqual(after.secret, before.secret, "the gig secret is replaced (secret_rev went up)");
    assert.ok(after.packRev > before.packRev, "and the old pack reads stale, so lineup phones fetch it again");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/open", { bandId, gigId })), [410, "pass-revoked"], "the guest's calls are refused");
    assert.deepEqual(refusal(await sam.call("/api/bands/gig/pack", { bandId, gigId })), [410, "pass-revoked"], "and so is the pack");
    const back = await socket(sam, bandId);
    assert.ok(!back.opened || !(await heard(back, (m) => m.kind === "hello", "hello")).lineups.includes(gigId), "a new socket isn't let into the gig");
    const page = await land(samCode);
    assert.equal(page.status, 410, "the pass link is refused");
    assert.ok(page.text.includes(ENDED_BY_BAND), `and says the band ended it (${page.text})`);
    assert.ok(!page.text.includes("Elks") && !page.text.includes("Blue Notes"), "with no gig or band in the refusal");
  });

  await check("a band member or the admin can't use up a guest pass meant for someone else", async () => {
    const tess = await passwordPlayer(base, origin, "Tess Vale", "tessvale");
    const made = ok(await makePass(terry, { name: "Tess" }), "a pass meant for Tess");
    assert.deepEqual(refusal(await mike.call("/api/guest/open", { code: made.code })), [403, "in-band"], "a lineup member opening the pass hears they're in the band");
    assert.deepEqual(refusal(await mike.call("/api/guest/claim", { code: made.code })), [403, "in-band"], "and can't claim it");
    assert.deepEqual(refusal(await terry.call("/api/guest/claim", { code: made.code })), [403, "in-band"], "nor can the admin who made it");
    assert.equal((await passesOf()).find((pass) => pass.passId === made.pass.passId).claimedBy, null, "so nobody holds it yet");
    ok(await tess.call("/api/guest/claim", { code: made.code }), "the guest it was made for still gets it");
  });

  await check("revoking a pass held by someone who has since joined the band leaves their gig socket open", async () => {
    const vic = await passwordPlayer(base, origin, "Vic Lane", "viclane");
    const vicPass = ok(await makePass(terry, { name: "Vic", gig: brunchGig }), "a brunch pass for Vic");
    ok(await vic.call("/api/guest/claim", { code: vicPass.code }), "Vic follows brunch as a guest");
    ok(await vic.call("/api/bands/join", { code: invite }), "then joins the band");
    ok(await terry.call("/api/bands/gig/lineup", { bandId, gigId: brunchGig, lineup: [...lineup, vic.userId] }), "and the brunch lineup");
    const vicRoom = await socket(vic, bandId);
    await joinGig(vicRoom, brunchGig);
    ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: vicPass.pass.passId }), "Terry revokes the pass Vic no longer needs");
    await settle(1000);
    assert.equal(vicRoom.ws.readyState, WebSocket.OPEN, "the member's gig socket stays open");
    assert.equal(terryRoom.ws.readyState, WebSocket.OPEN, "and so does the leader's");
  });

  await check("once no pass of a guest's is live, the band chat says how the one that opened it went, and otherwise only that no pass opens it", async () => {
    const readsChat = async (who: Phone) => refusal(await who.call("/api/chat/open", { roomId: bandId }));
    const joins = async (who: Phone, pass: PassFields) => {
      const made = ok(await makePass(terry, pass), "a pass");
      ok(await who.call("/api/guest/claim", { code: made.code }), "the guest joins");
      return made.pass.passId as string;
    };
    const revoke = async (passId: string) => ok(await terry.call("/api/bands/guests/revoke", { bandId, passId }), "Terry revokes a pass");

    const opal = await passwordPlayer(base, origin, "Opal Birch", "opalbirch");
    const chatPass = await joins(opal, { name: "Opal", gig: brunchGig, canSeeChat: true });
    const tonightPass = await joins(opal, { name: "Opal" });
    ok(await opal.call("/api/chat/open", { roomId: bandId }), "Opal reads the band chat");
    await revoke(chatPass);
    assert.deepEqual(await readsChat(opal), [403, "guest"], "tonight's pass still stands, so they hear only that it doesn't open the chat");
    await revoke(tonightPass);
    assert.deepEqual(await readsChat(opal), [410, "pass-revoked"], "with no pass left they hear the band ended it");
    assert.deepEqual(refusal(await opal.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "still here?" })), [410, "pass-revoked"], "and a post hears the same");

    const lior = await passwordPlayer(base, origin, "Lior Holt", "liorholt");
    await revoke(await joins(lior, { name: "Lior" }));
    assert.deepEqual(await readsChat(lior), [403, "guest"], "a revoked pass that never opened the chat says nothing about it");
  });

  await check("a guest whose first chat pass was revoked and whose second ran out hears that the pass has ended", () => withShortDay(3000, async () => {
    const ike = await passwordPlayer(base, origin, "Ike Lowe", "ikelowe");
    const first = ok(await makePass(terry, { name: "Ike", canSeeChat: true }), "Ike's first pass");
    ok(await ike.call("/api/guest/claim", { code: first.code }), "Ike joins");
    ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: first.pass.passId }), "Terry revokes it");
    const second = ok(await makePass(terry, { name: "Ike", canSeeChat: true }), "a second pass for Ike");
    const ends = ok(await ike.call("/api/guest/claim", { code: second.code }), "Ike joins again").expiresAt as number;
    ok(await ike.call("/api/chat/open", { roomId: bandId }), "Ike reads the band chat on the second pass");
    for (; Date.now() < ends + 300; ) await settle(100);
    assert.deepEqual(refusal(await ike.call("/api/chat/open", { roomId: bandId })), [410, "pass-ended"], "the pass that ran out last is the one they hear about");
  }));

  if (site) {
    const app = await appPage(site);
    // Network.setBlockedURLs does nothing until the Network domain is on.
    await site.send("Network.enable");
    await site.send("Page.addScriptToEvaluateOnNewDocument", {
      // __shown records whether a chart title of tonight's set was ever on screen, from the very first frame.
      source: `window.__shown = []; new MutationObserver(() => { const text = document.body?.textContent ?? ""; for (const title of ["Elks Opener", "Elks Closer"]) if (text.includes(title) && !__shown.includes(title)) __shown.push(title); }).observe(document, { childList: true, subtree: true, characterData: true });`,
    });
    const waitFor = async (expression: string, what: string, ms = 15000) => {
      for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
      throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
    };
    const signInSheet = `document.querySelector(".account-sheet[data-step]")`;
    const atStep = (step: string) => waitFor(`${signInSheet}?.dataset.step === ${js(step)}`, `the ${step} screen`);
    const bodyText = () => site.evaluate<string>(`document.body.textContent`);
    /** Opens `url` with the server unreachable, and proves it: a call to the API gets no answer at all. */
    const openWithNoSignal = async (url: string) => {
      await site.send("Network.setBlockedURLs", { urls: ["*/api/*", "*/c/*"] });
      await site.send("Page.navigate", { url });
      const probe = await site.evaluate<string>(`fetch("/api/auth/config").then((r) => "answered " + r.status, () => "no network")`);
      assert.equal(probe, "no network", "the server really is unreachable");
    };
    const fresh = async () => {
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("WebAuthn.disable");
      await site.send("WebAuthn.enable");
      await site.send("WebAuthn.addVirtualAuthenticator", {
        options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
      });
      await site.send("Page.navigate", { url: "about:blank" });
      await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await site.send("Network.clearBrowserCookies");
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      await atStep("start");
    };
    let loads = 0;
    /** This browser becomes `who`'s phone: their session cookie, and the mark the app keeps of who signed in here. */
    const signedInAs = async (who: Phone & { userId: string }) => {
      await fresh();
      const [name, value] = who.cookie.split("=");
      await site.send("Network.setCookie", { name, value, url: origin, path: "/", secure: true, httpOnly: true });
      await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)})`);
      await site.send("Page.navigate", { url: `${origin}/?as=${(loads += 1)}#/songs` });
      await app.library();
    };
    const packsOnPhone = () =>
      site.evaluate<{ gig: { gigId: string }; expiresAt: number | null }[]>(`(async () => {
        if (!(await indexedDB.databases()).some((db) => db.name === "mls-phone")) return [];
        const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        try {
          if (!db.objectStoreNames.contains("gigPacks")) return [];
          return await new Promise((done, fail) => { const r = db.transaction("gigPacks").objectStore("gigPacks").getAll(); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        } finally { db.close(); }
      })()`);
    const tap = async (start: string, scope = "document") => {
      const tapped = await site.evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim().startsWith(${js(start)}) && !b.disabled); el?.click(); return !!el; })()`);
      assert.ok(tapped, `a button starting ${js(start)} to tap`);
      await settle();
    };
    const hasButton = (start: string, scope = "document") =>
      site.evaluate<boolean>(`[...(${scope}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim().startsWith(${js(start)}))`);

    // Rule flip (signin-guest-phone): a guest pass no longer opens the sign-in sheet. The pass sheet shows with no account and Join makes this phone the guest.
    await check("opening a pass with no account shows the pass sheet and Join, with no sign-in screen and no name field", async () => {
      const code = ok(await makePass(terry, { name: "Robin" }), "a pass for a new player").code as string;
      await fresh();
      await site.send("Page.navigate", { url: `${origin}/c/${code}` });
      await waitFor(`document.querySelector(".guest-pass-sheet")?.textContent.includes("Join Friday at the Elks as a guest") || !!${signInSheet}`, "the landing");
      assert.ok(!(await site.evaluate<boolean>(`!!${signInSheet}`)), "no sign-in sheet opens for a guest pass");
      const fields = await site.evaluate<string[]>(`[...document.querySelectorAll(".guest-pass input, .guest-pass-sheet input")].map((el) => el.outerHTML)`);
      assert.deepEqual(fields, [], "nothing offers to join with a name and no account");
      await tap("Join as a guest");
      await waitFor(`location.hash === ${js(`#/gig/${bandId}/${gigId}`)} && !!document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`, "the gig card");
      await waitFor(`document.querySelector(".gig-view h2")?.textContent === "Friday at the Elks"`, "the gig's name on the card");
      assert.ok(!(await site.evaluate<boolean>(`!!${signInSheet}`)), "and still no sign-in sheet");
      assert.match((await passesOf()).find((pass) => pass.name === "Robin").claimedBy ?? "", /^guest_/, "the pass is bound to this phone's guest, not an account");
    });

    await check("a signed-out visitor who opens a pass link sees the pass sheet with no sign-in screen, and closing it leaves them on the sign-in wall", async () => {
      const code = ok(await makePass(terry, { name: "Visitor" }), "a pass").code as string;
      await fresh();
      await site.send("Page.navigate", { url: `${origin}/c/${code}` });
      // Rule flip (signin-guest-phone): the sheet the link opens is the pass sheet, not the sign-in sheet.
      await waitFor(`!!document.querySelector(".guest-pass-sheet .account-close")`, "the pass sheet");
      assert.equal(await site.evaluate<boolean>(`!!${signInSheet}`), false, "a guest invite on a new phone opens the pass sheet with no sign-in screen");
      await app.click("✕", `document.querySelector(".guest-pass-sheet")`);
      await waitFor(`!document.querySelector(".guest-pass-sheet") && ${signInSheet}?.dataset.step === "start"`, "the pass sheet closed and the sign-in wall open");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, "the sign-in wall after closing has no close button");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".shell-header")`), false, "nothing of the app shows behind the wall");
      assert.equal(await site.evaluate<string | null>(`localStorage.getItem("leadSheetsPendingInvite")`), null, "the pass is not kept to reopen the sheet");
      await site.send("Page.reload");
      await atStep("start");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".guest-pass-sheet")`), false, "a reload does not reopen the pass sheet");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, "after a reload the sign-in wall still has no close button");
      assert.equal((await passesOf()).find((pass) => pass.name === "Visitor").claimedBy, null, "and nobody holds the pass");
    });

    // Rule flip (signin-guest-phone): there is no sign-up step any more, so the pass ends between the sheet and Join.
    await check("a pass that ended before Join says so kindly", async () => {
      const made = ok(await makePass(terry, { name: "Late" }), "a pass");
      await fresh();
      await site.send("Page.navigate", { url: made.link });
      await waitFor(`document.querySelector(".guest-pass-sheet")?.textContent.includes("Join Friday at the Elks as a guest")`, "the pass sheet");
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: made.pass.passId }), "Terry revokes it meanwhile");
      await tap("Join as a guest");
      await waitFor(`document.body.textContent.includes(${js(ENDED_BY_BAND)})`, ENDED_BY_BAND);
      assert.ok(!(await bodyText()).includes("Friday at the Elks"), "the refusal shows no gig");
    });

    await check("the pass screen says plainly that a screenshot can't be stopped", async () => {
      const empty = ok(await terry.call("/api/bands/create", { name: "No Gigs Yet" }), "a band with no gig planned").bandId as string;
      await signedInAs(terry);
      await site.send("Page.navigate", { url: `${origin}/?b=1#/band/${empty}` });
      await waitFor(bandPageReady(empty), "the empty band page");
      await openBandSection(site, empty, "Gigs");
      await settle(800);
      assert.ok(!(await hasButton("Guests")), "with no gig planned there is no Guests button");

      await site.send("Page.navigate", { url: `${origin}/?b=2#/band/${bandId}` });
      await waitFor(bandPageReady(bandId), "the band page");
      await openBandSection(site, bandId, "Gigs");
      const card = `document.querySelector(${js(`.band-page [data-gig="${gigId}"]`)})`;
      await waitFor(`!!${card}`, "tonight's gig card");
      await tap("Guests", card);
      await tap("+ Guest pass", card);
      await app.type("Name (optional)", "Jo on keys");
      for (const label of ["Can see band chat", "Can see other setlists"]) {
        assert.ok(await site.evaluate<boolean>(`[...${card}.querySelectorAll("label")].some((l) => l.textContent.trim().startsWith(${js(label)}))`), `the pass form offers ${label}`);
      }
      await tap("Show my code", card);
      await waitFor(`!!${card}.querySelector(".codes-qr svg")`, "the pass's QR code");
      const link = readQr(await site.evaluate<string>(`${card}.querySelector(".codes-qr").innerHTML`));
      assert.match(link, /\/c\/guest\./, "the QR code is the guest pass link");
      assert.ok(await hasButton("Share link", card) || (await hasButton("Copy link", card)), "the pass can be sent as a link");
      const words = await site.evaluate<string>(`${card}.textContent`);
      assert.match(words, /screenshot/i, "the pass screen talks about screenshots");
      assert.match(words, /(can't|cannot|nothing can) (be )?stop/i, "and says plainly one can't be stopped");
      const jo = (await passesOf()).find((pass) => pass.name === "Jo on keys");
      assert.ok(jo, "the pass is made on the server");
      assert.equal(jo.expiresAt, inviteEnd(today()), "until it is accepted the pass ends when its invite closes, at the end of the gig's date in UTC-12");
      assert.ok(await hasButton("Revoke", card), "each pass offers Revoke");
    });

    await check("after expires_at the charts are hidden and deleted on the next open with the network off", () => withShortDay(25_000, async () => {
      const quinn = await passwordPlayer(base, origin, "Quinn Lake", "quinnlake");
      const quinnPass = ok(await makePass(terry, { name: "Quinn" }), "a short pass for Quinn");
      const quinnEnds = ok(await quinn.call("/api/guest/claim", { code: quinnPass.code }), "Quinn joins as a guest").expiresAt as number;
      await signedInAs(quinn);
      await site.send("Page.navigate", { url: `${origin}/?q=1#/gig/${bandId}/${gigId}` });
      await waitFor(`!!document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`, "the guest's gig view");
      await waitFor(`[...document.querySelectorAll(".gig-view button")].some((b) => b.textContent.trim() === "Get ready" && !b.disabled)`, "Get ready");
      await tap("Get ready");
      await waitFor(`document.body.textContent.includes("Elks Opener")`, "tonight's songs on the phone");
      const held = (await packsOnPhone()).find((pack) => pack.gig.gigId === gigId);
      assert.equal(held?.expiresAt, quinnEnds, "the pack on the phone carries the pass's end time");
      for (; Date.now() < quinnEnds + 500; ) await settle(250);
      assert.deepEqual(refusal(await quinn.call("/api/bands/gig/open", { bandId, gigId })), [410, "pass-ended"], "the room refuses the pass once it ended");
      // Re-pin (Terry, Dec 17 2026, Q1 option 2): the link lasts invite close + 7 days, so it hands over to the app, and the app says the pass has ended.
      const quinnLink = await land(quinnPass.code);
      assert.equal(quinnLink.status, 302, "after the pass ends its link still hands over to the app");
      await site.send("Page.navigate", { url: `${origin}/c/${quinnPass.code}` });
      await waitFor(`document.body.textContent.includes(${js(PASS_ENDED)})`, "the app says the pass has ended");

      await openWithNoSignal(`${origin}/?q=2#/gig/${bandId}/${gigId}`);
      await waitFor(`!!document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`, "the gig view, opened with the server unreachable");
      await settle(1000);
      assert.deepEqual(await site.evaluate<string[]>("window.__shown"), [], "no chart of the ended pass shows, not even for one frame");
      assert.equal((await packsOnPhone()).filter((pack) => pack.gig.gigId === gigId).length, 0, "the gigPacks row is gone");
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("Page.navigate", { url: `${origin}/?q=3#/gig/${bandId}/${gigId}` });
      await waitFor(`document.body.textContent.includes(${js(PASS_ENDED)})`, PASS_ENDED);
      assert.deepEqual(await site.evaluate<string[]>("window.__shown"), [], "online again, the charts stay gone");
    }));

    await check("a guest pass scanned in the app's Bands scanner opens the guest sheet, not a wrong-code refusal", async () => {
      const uma = await passwordPlayer(base, origin, "Uma Vance", "umavance");
      const link = ok(await makePass(terry, { name: "Uma" }), "a pass for Uma").link as string;
      await signedInAs(uma);
      await app.openBands();
      await waitFor(`document.querySelector(".bands-sheet")?.dataset.view === "list"`, "the Bands sheet");
      await app.click("Scan a code", `document.querySelector(".bands-sheet")`);
      await waitFor(`document.querySelector(".bands-sheet")?.dataset.view === "scan"`, "Scan a code");
      await site.evaluate(`[...document.querySelectorAll(".bands-sheet label")].find((l) => l.textContent.trim() === "Paste a link").control.focus()`);
      await site.send("Input.insertText", { text: link });
      await app.click("Open link", `document.querySelector(".bands-sheet")`);
      await waitFor(
        `document.body.textContent.includes("Join Friday at the Elks as a guest") || document.body.textContent.includes("isn't a band, gig or setlist code")`,
        "the scanner's answer to a guest pass",
      );
      assert.ok(!(await bodyText()).includes("isn't a band, gig or setlist code"), "the scanner does not call a guest pass a wrong code");
      await tap("Join as a guest");
      await waitFor(`location.hash === ${js(`#/gig/${bandId}/${gigId}`)}`, "the gig view after joining from the scanner");
      assert.equal((await passesOf()).find((pass) => pass.name === "Uma").claimedName, "Uma Vance", "the scanned pass is bound to Uma");
    });

    await check("a band member who opens a guest pass link is told they're in the band, with no Join button", async () => {
      const made = ok(await makePass(terry, { name: "For a guest" }), "a pass");
      await signedInAs(mike);
      await site.send("Page.navigate", { url: made.link });
      await waitFor(`document.querySelector(".guest-pass-sheet")?.textContent.includes("You're in this band already")`, "the in-band words on the pass sheet");
      assert.ok(!(await hasButton("Join as a guest")), "the sheet offers no Join button");
      assert.equal((await passesOf()).find((pass) => pass.passId === made.pass.passId).claimedBy, null, "and the pass is still free for its guest");
    });

    await check("a guest whose pass opens chat and setlists finds both on the gig view, and a guest whose pass doesn't finds neither", async () => {
      const view = `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
      const opened = `${view}?.querySelector("h2")?.textContent === "Friday at the Elks"`;
      const text = `Load in at 6 ${newMsgId()}`;
      ok(await mike.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text }), "Mike posts in the band chat");
      await signedInAs(gus);
      await site.send("Page.navigate", { url: `${origin}/?g=1#/gig/${bandId}/${gigId}` });
      await waitFor(opened, "Gus's gig view");
      await waitFor(`[...${view}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Band chat")`, "Band chat on the gig view of a guest with chat on");
      await tap("Band chat", view);
      await waitFor(`(${view}.querySelector(".room")?.textContent ?? "").includes(${js(text)})`, "Mike's post in the band chat, on the gig view");
      await tap("Band setlists", view);
      await waitFor(`/Other set/.test(${view}.textContent) && /Brunch Tune/.test(${view}.textContent)`, "the band's other setlists and their songs, on the gig view");
      assert.ok(!/Terry Bass|Mike Keys|Dana Drums/.test(await site.evaluate<string>(`${view}.textContent`)), "with no member's full name");

      const lou = await passwordPlayer(base, origin, "Lou Park", "loupark");
      ok(await lou.call("/api/guest/claim", { code: ok(await makePass(terry, { name: "Lou" }), "a pass for Lou with both switches off").code }), "Lou joins as a guest");
      await signedInAs(lou);
      await site.send("Page.navigate", { url: `${origin}/?l=1#/gig/${bandId}/${gigId}` });
      await waitFor(opened, "Lou's gig view");
      await settle(1500);
      assert.ok(!(await hasButton("Band chat", view)), "a guest with chat off is offered no band chat");
      assert.ok(!(await hasButton("Band setlists", view)), "or band setlists");
    });

    {
      const view = `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
      const room = `${view}?.querySelector(".room")`;
      const openChatAs = async (mark: string) => {
        await signedInAs(gus);
        await site.send("Page.navigate", { url: `${origin}/?${mark}#/gig/${bandId}/${gigId}` });
        await waitFor(`${view}?.querySelector("h2")?.textContent === "Friday at the Elks"`, "Gus's gig view");
        await waitFor(`[...${view}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Band chat")`, "Band chat on Gus's gig view");
        await tap("Band chat", view);
      };
      const cards = [
        { title: "Brunch Tune", songId: brunch },
        { title: "Elks Opener", songId: opener },
      ];
      for (const card of cards) ok(await mike.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: `🎵 ${card.title}`, card: { kind: "band-song", songId: card.songId } }), `Mike posts ${card.title} as a band-song card`);
      const dead = `/Something went wrong/.test(document.body.textContent) || !document.querySelector(".gig-view, .missing")`;

      for (const width of [360, 390]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: 760, deviceScaleFactor: 2, mobile: true });

        await check(`at ${width} px a guest's band-song card in Band chat names the song and opens no band page`, async () => {
          await openChatAs(`gc=${width}`);
          const card = (title: string) => `[...(${room}?.querySelectorAll(".chat-band-song") ?? [])].find((el) => el.textContent.includes(${js(title)}))`;
          for (const { title } of cards) await waitFor(`!!(${card(title)})`, `the ${title} card in Gus's Band chat`);
          const bandLinks = await site.evaluate<string[]>(`[...${view}.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((href) => href.startsWith("#/band"))`);
          assert.deepEqual(bandLinks, [], "nothing on the guest's gig view links to a band page");
          for (const { title } of cards) {
            await site.evaluate(`(${card(title)}).click()`);
            await settle(1000);
            assert.ok(!(await site.evaluate<string>("location.hash")).startsWith("#/band"), `tapping ${title} sends the guest to no band route`);
            assert.ok(!(await site.evaluate<boolean>(dead)), `tapping ${title} leaves no blank page and no "Something went wrong"`);
            assert.ok(await site.evaluate<boolean>(`!!${room}`), `Band chat is still open after tapping ${title}`);
          }

          await site.send("Page.navigate", { url: `${origin}/?gb=${width}#/band/${bandId}/song/${brunch}` });
          await waitFor(`!!document.querySelector(".missing a[href]")`, "a message with a way back on a band song this phone doesn't hold").catch(async () => {
            throw new Error(`the band song route reads ${js(await site.evaluate<string>(`(document.querySelector("main") ?? document.body).innerText.slice(0, 200)`))}`);
          });
          assert.match(await site.evaluate<string>(`document.querySelector(".missing").textContent`), /isn't on this phone/, "it says the song isn't on this phone");
        });

        await check(`at ${width} px a guest whose pass opens chat posts in Band chat from the gig view, and the band reads it with the guest's name`, async () => {
          await openChatAs(`gp=${width}`);
          const composer = `${room}?.querySelector(".chat-composer")`;
          await waitFor(`!!(${composer})?.querySelector("textarea")`, "the composer in Gus's Band chat");
          const send = await site.evaluate<{ seen: boolean; right: number; bottom: number }>(`(() => { const f = ${composer}; f.scrollIntoView({ block: "end" }); const b = [...f.querySelectorAll("button")].find((x) => x.textContent.trim() === "Send"); const r = b?.getBoundingClientRect(); return { seen: !!r && r.width > 0 && r.left >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, right: Math.round(r?.right ?? -1), bottom: Math.round(r?.bottom ?? -1) }; })()`);
          assert.ok(send.seen, `Send is on screen at ${width} px (${js(send)})`);
          const words = `Gus here, see you at 7 ${width} ${newMsgId()}`;
          await site.evaluate(`(() => { const t = (${composer}).querySelector("textarea"); t.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, ${js(words)}); t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
          await settle(200);
          await tap("Send", composer);
          let post: { fromName: string } | undefined;
          for (const end = Date.now() + 10_000; !post && Date.now() < end; await settle(250)) {
            post = (ok(await mike.call("/api/chat/open", { roomId: bandId }), "Mike reads the band chat").messages as { text: string; fromName: string }[]).find((m) => m.text === words);
          }
          assert.ok(post, "Mike's /api/chat/open lists the guest's post");
          assert.equal(post.fromName, "Gus Horn", "under the guest's name");
        });
      }
      await site.send("Emulation.clearDeviceMetricsOverride");
    }

    const packsFor = async () => (await packsOnPhone()).filter((pack) => pack.gig.gigId === gigId).length;
    const readyAs = async (who: Phone & { userId: string }, mark: string) => {
      await signedInAs(who);
      await site.send("Page.navigate", { url: `${origin}/?${mark}=1#/gig/${bandId}/${gigId}` });
      await waitFor(`!!document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`, "the guest's gig view");
      await waitFor(`[...document.querySelectorAll(".gig-view button")].some((b) => b.textContent.trim() === "Get ready" && !b.disabled)`, "Get ready");
      await tap("Get ready");
      await waitFor(`document.body.textContent.includes("Elks Opener")`, "tonight's songs on the phone");
      assert.equal(await packsFor(), 1, "the pack is on the guest's phone");
    };
    const gigView = `!!document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
    const charts = `/Elks (Opener|Closer)/.test(document.body.textContent)`;

    let wesPassId = "";
    await check("a live pass's charts show with no signal at all, since the pack's own end decides", async () => {
      const wes = await passwordPlayer(base, origin, "Wes Hale", "weshale");
      const wesPass = ok(await makePass(terry, { name: "Wes", expiresAt: Date.now() + 7 * DAY_MS }), "a one-week pass for Wes");
      wesPassId = wesPass.pass.passId;
      ok(await wes.call("/api/guest/claim", { code: wesPass.code }), "Wes joins as a guest");
      await readyAs(wes, "w");
      await openWithNoSignal(`${origin}/?w=2#/gig/${bandId}/${gigId}`);
      await waitFor(gigView, "the gig view, opened with the server unreachable");
      await waitFor(charts, "tonight's charts with no signal", 8000);
      await site.send("Network.setBlockedURLs", { urls: [] });
    });

    await check("a live pass's charts show while the server is slow to answer, and a revoke heard late still takes them off", async () => {
      await site.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/bands/gig/open*" }] });
      try {
        await site.send("Page.navigate", { url: `${origin}/?w=3#/gig/${bandId}/${gigId}` });
        await waitFor(gigView, "the gig view, with the server not answering");
        await waitFor(charts, "tonight's charts while the server hangs", 8000);
        // The sheet has no gig/open of its own, so only the pack's late verdict can take the chart off it.
        await site.send("Page.navigate", { url: `${origin}/?w=4#/gig/${bandId}/${gigId}/0` });
        await waitFor(`location.search === "?w=4" && ${charts}`, "tonight's chart on the sheet while the server hangs", 8000);
        ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: wesPassId }), "Terry revokes Wes's pass meanwhile");
      } finally {
        await site.send("Fetch.disable");
      }
      for (const end = Date.now() + 10_000; (await packsFor()) > 0 && Date.now() < end; ) await settle(250);
      assert.equal(await packsFor(), 0, "the late pass-revoked reply takes the pack off the phone");
      await waitFor(`!${charts}`, "the chart gone from the sheet once the late reply lands", 5000);
    });

    await check("a revoked pass takes its charts off the phone at the next open, and none show while the phone asks", async () => {
      const rae = await passwordPlayer(base, origin, "Rae Lynn", "raelynn");
      const raePass = ok(await makePass(terry, { name: "Rae", expiresAt: Date.now() + 7 * DAY_MS }), "a one-week pass for Rae");
      ok(await rae.call("/api/guest/claim", { code: raePass.code }), "Rae joins as a guest");
      await readyAs(rae, "r");
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: raePass.pass.passId }), "Terry revokes Rae's pass");

      await site.send("Page.navigate", { url: `${origin}/?r=2#/gig/${bandId}/${gigId}` });
      await waitFor(`document.body.textContent.includes(${js(ENDED_BY_BAND)})`, ENDED_BY_BAND);
      assert.deepEqual(await site.evaluate<string[]>("window.__shown"), [], "no chart of the revoked pass shows, not even while the phone asks the server");
      assert.equal(await packsFor(), 0, "the gigPacks row is gone");

      await openWithNoSignal(`${origin}/?r=3#/gig/${bandId}/${gigId}`);
      await waitFor(`!!document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`, "the gig view, opened with the server unreachable");
      await settle(1000);
      assert.deepEqual(await site.evaluate<string[]>("window.__shown"), [], "and with no signal afterwards the charts stay gone");
      await site.send("Network.setBlockedURLs", { urls: [] });
    });

    await check("a pass that ends while the gig view is open takes its charts off the screen at that moment", () => withShortDay(20_000, async () => {
      const noa = await passwordPlayer(base, origin, "Noa Wells", "noawells");
      const noaEnds = ok(await noa.call("/api/guest/claim", { code: ok(await makePass(terry, { name: "Noa" }), "a short pass for Noa").code }), "Noa joins as a guest").expiresAt as number;
      await readyAs(noa, "n");
      for (; Date.now() < noaEnds + 1500; ) await settle(250);
      const text = await bodyText();
      assert.ok(!text.includes("Elks Opener") && !text.includes("Elks Closer"), "no chart of the ended pass is still on screen");
      await waitFor(`document.body.textContent.includes(${js(PASS_ENDED)})`, `${PASS_ENDED}, with no reload`);
      assert.equal(await packsFor(), 0, "and the gigPacks row is gone");
    }));

    await check("a guest following the live gig sees the leader by first name, leaves the gig when the pass ends, and the sheet stops showing tonight's chart", () => withShortDay(50_000, async () => {
      const ivy = await passwordPlayer(base, origin, "Ivy Bell", "ivybell");
      const ivyEnds = ok(await ivy.call("/api/guest/claim", { code: ok(await makePass(terry, { name: "Ivy" }), "a short pass for Ivy").code }), "Ivy joins as a guest").expiresAt as number;
      await readyAs(ivy, "i");
      await waitFor(`[...document.querySelectorAll(".gig-strip button")].some((b) => b.textContent.trim() === "Live")`, "Join gig on the live strip");
      await tap("Live", `document.querySelector(".gig-strip")`);
      await waitFor(`!!document.querySelector(".gig-question") || location.hash.endsWith("/0")`, "the click question or the sheet");
      if (await site.evaluate<boolean>(`!!document.querySelector(".gig-question")`)) await tap("Dot only", `document.querySelector(".gig-question")`);
      await waitFor(`document.querySelector(".gig-strip")?.dataset.strip !== undefined && /Elks (Opener|Closer)/.test(document.body.textContent) && location.hash.endsWith("/0")`, "tonight's chart on the sheet while following");
      const stripWords = `document.querySelector(".gig-strip-words")?.textContent ?? ""`;
      await waitFor(`(${stripWords}).includes("Terry")`, "the leader's first name on the guest's strip", 20_000).catch(async () => {
        throw new Error(`the guest's strip reads ${js(await site.evaluate<string>(stripWords))}`);
      });
      assert.ok(!(await site.evaluate<string>(stripWords)).includes("Bass"), "first name only");
      for (; Date.now() < ivyEnds + 1500; ) await settle(250);
      assert.ok(!/Elks (Opener|Closer)/.test(await bodyText()), "no chart of the ended pass is still on the sheet");
      assert.equal(await packsFor(), 0, "and the gigPacks row is gone");
    }));

    // __rooms holds every band-room socket the page opened. __dropRooms loses them the way a dead signal does: the app hears close 1006 and nothing more from the room.
    await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__rooms = []; { const W = window.WebSocket; window.WebSocket = class extends W { constructor(...a) { super(...a); if (String(a[0]).includes("/api/rooms/")) window.__rooms.push(this); } }; } window.__dropRooms = () => { for (const ws of window.__rooms) { const closed = ws.onclose; if (ws.readyState > 1 || !closed) continue; ws.onclose = null; ws.onmessage = null; ws.close(); closed.call(ws, new CloseEvent("close", { code: 1006 })); } };`,
    });
    const roomSockets = () => site.evaluate<number>("window.__rooms.length");
    let guestView = `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
    let bandChat = `document.querySelector(${js(`.room[data-room="${bandId}"]`)})`;
    onSwap.push(() => {
      guestView = `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
      bandChat = `document.querySelector(${js(`.room[data-room="${bandId}"]`)})`;
    });
    /**
     * A new guest signed in on this phone, and a post of Mike's in the band chat. Their pass for tonight has Band chat on
     * unless `chatFrom` names another gig, whose pass then carries the switch. Tonight's pass is made once the phone is
     * signed in, so a short one starts its clock late.
     */
    const chatGuest = async (name: string, handle: string, lasts: number, chatFrom = gigId) => {
      const guest = await passwordPlayer(base, origin, name, handle);
      const post = `Load in at 5 ${newMsgId()}`;
      ok(await mike.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: post }), "Mike posts in the band chat");
      await signedInAs(guest);
      let expiresAt = Date.now() + lasts;
      let chatPassId = "";
      for (const gig of new Set([gigId, chatFrom])) {
        const made = ok(await makePass(terry, { name, gig, canSeeChat: gig === chatFrom }), `a pass for ${name}`);
        if (made.pass.canSeeChat) chatPassId = made.pass.passId;
        const claimed = ok(await guest.call("/api/guest/claim", { code: made.code }), `${name} joins as a guest`);
        if (gig === gigId) expiresAt = claimed.expiresAt;
      }
      return { guest, chatPassId, expiresAt, post };
    };
    /** That guest with their gig view on this phone and Band chat open on Mike's post. */
    const guestInBandChat = async (name: string, handle: string, lasts: number, chatFrom = gigId) => {
      const made = await chatGuest(name, handle, lasts, chatFrom);
      await site.send("Page.navigate", { url: `${origin}/?chat=${handle}#/gig/${bandId}/${gigId}` });
      await waitFor(`[...(${guestView}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Band chat")`, `Band chat on ${name}'s gig view`);
      await tap("Band chat", guestView);
      await waitFor(`(${bandChat}?.textContent ?? "").includes(${js(made.post)})`, `Mike's post in ${name}'s Band chat`);
      return made;
    };
    /** The band chat is off the guest's screen with `words` in its place, and the phone has stopped asking the room for a socket. */
    const bandChatClosed = async (words: string, post: string) => {
      await waitFor(`!${bandChat} && document.body.textContent.includes(${js(words)})`, `the band chat closed and ${js(words)}`, 12_000).catch(async (error: Error) => {
        const seen = await site.evaluate<string>(`JSON.stringify({ chatOpen: !!${bandChat}, alerts: [...document.querySelectorAll("[role=alert], [role=status]")].map((el) => el.textContent), roomSockets: window.__rooms.length })`);
        throw new Error(`${error.message}: ${seen}`);
      });
      const text = await bodyText();
      assert.ok(!text.includes(post), "the band's posts are off the guest's screen");
      assert.ok(!text.includes("Something went wrong"), `nothing says "Something went wrong"`);
      const sockets = await roomSockets();
      await settle(7000);
      assert.equal(await roomSockets(), sockets, "the phone asks the room for no more sockets, where it used to ask every 3 s");
      assert.ok(!(await site.evaluate<boolean>(`!!${bandChat}`)), "and the band chat stays closed");
      assert.ok((await bodyText()).includes(words), "with the reason still on screen");
    };

    await check("a guest's pass revoked while their Band chat is open closes the chat, says the band ended the pass, stops reconnecting and takes tonight's charts off the phone", async () => {
      const { chatPassId, post } = await guestInBandChat("Pia Moss", "piamoss", DAY_MS);
      await tap("Get ready", guestView);
      for (const end = Date.now() + 10_000; (await packsFor()) === 0 && Date.now() < end; ) await settle(250);
      assert.equal(await packsFor(), 1, "tonight's pack is on the guest's phone");
      const sockets = await roomSockets();
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: chatPassId }), "Terry revokes the pass");
      await bandChatClosed(ENDED_BY_BAND, post);
      assert.equal(await roomSockets(), sockets, "the room's close was the end of it: the phone never asked for another socket");
      assert.equal(await packsFor(), 0, "the pack left the phone when the gig view heard the pass was ended, with no reload");
      await site.evaluate(`location.hash = ${js(`#/gig/${bandId}/${gigId}/0`)}`);
      await settle(1500);
      assert.ok(!(await site.evaluate<boolean>(charts)), "and the sheet for tonight's first song shows no chart");
    });

    await check("a guest's pass that ends while their Band chat is open, with no pack downloaded, closes the chat then, says the pass has ended and stops reconnecting", () => withShortDay(20_000, async () => {
      const { guest, expiresAt, post } = await guestInBandChat("Rue Fox", "ruefox", 20_000);
      assert.ok(Date.now() < expiresAt, "Band chat is open before the pass ends");
      assert.ok(await hasButton("Get ready", guestView), "the guest downloaded no pack: Get ready is still offered");
      assert.equal(await packsFor(), 0, "and the phone holds none");
      const opened = ok(await guest.call("/api/bands/gig/open", { bandId, gigId }), "the guest's gig view from the server");
      for (; Date.now() < expiresAt + 1500; ) await settle(250);
      await bandChatClosed(PASS_ENDED, post);
      assert.equal(opened.guest.expiresAt, expiresAt, "gig/open told the guest's phone when the pass ends, with no pack to carry it");
    }));

    await check("a guest whose signal was down when the band revoked the pass has Band chat closed on the next try, not retried forever", async () => {
      const { chatPassId, post } = await guestInBandChat("Pip Dale", "pipdale", DAY_MS);
      await site.evaluate("window.__dropRooms()");
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: chatPassId }), "Terry revokes the pass while the phone has no socket");
      await bandChatClosed(ENDED_BY_BAND, post);
    });

    await check("a guest who posts in Band chat after the pass that opened it was revoked, while another pass still opens tonight's gig, sees the chat close with the reason", async () => {
      const { chatPassId, post } = await guestInBandChat("Val Reed", "valreed", DAY_MS, brunchGig);
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: chatPassId }), "Terry revokes the brunch pass, the one with Band chat on");
      await settle(1500);
      assert.ok(await site.evaluate<boolean>(`!!${bandChat}`), "the room keeps the socket of a guest who still holds a live pass, so Band chat is still open");
      const composer = `${bandChat}?.querySelector(".chat-composer")`;
      await site.evaluate(`(() => { const t = (${composer}).querySelector("textarea"); t.focus(); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(t, "Val here, running late"); t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
      await settle(200);
      await tap("Send", composer);
      await bandChatClosed("Your guest pass doesn't open that any more.", post);
      assert.equal(await site.evaluate<string>(`${guestView}?.querySelector("h2")?.textContent ?? ""`), "Friday at the Elks", "tonight's gig stays open on the pass that still stands");
      assert.ok(!(await hasButton("Band chat", guestView)), "and Band chat is no longer offered");
      const band = ok(await mike.call("/api/chat/open", { roomId: bandId }), "Mike reads the band chat").messages as { text: string }[];
      assert.ok(!band.some((m) => m.text === "Val here, running late"), "the post never reached the band");
    });

    await check("a guest who opened the band chat by its own link is taken to Messages with the band's words when the pass is revoked, and the phone stops reconnecting", async () => {
      const { chatPassId, post } = await chatGuest("Zoe Finch", "zoefinch", DAY_MS);
      await site.send("Page.navigate", { url: `${origin}/?chat=zoefinch#/messages/${bandId}` });
      await waitFor(`(${bandChat}?.textContent ?? "").includes(${js(post)})`, "Mike's post in the band chat, opened by its link");
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: chatPassId }), "Terry revokes the pass");
      await bandChatClosed(ENDED_BY_BAND, post);
      assert.equal(await site.evaluate<string>("location.hash"), "#/messages", "the guest is on Messages");
    });

    await check("a guest whose phone asks the band chat after the revoke and hears that answer before the room's close is still told the band ended the pass, on Messages, with no socket left", async () => {
      // On a page opened with ?late, what a band room's socket says waits for __greet and __shut, so the chat's own answer comes before the room's close.
      await site.send("Page.addScriptToEvaluateOnNewDocument", {
        source: `if (new URLSearchParams(location.search).has("late")) { const W = window.WebSocket; const held = { message: [], close: [] }; window.__held = held; const give = (type) => () => held[type].splice(0).forEach(([ws, event]) => ws["on" + type]?.(event)); window.__greet = give("message"); window.__shut = give("close"); window.WebSocket = class extends W { constructor(...a) { super(...a); if (!String(a[0]).includes("/api/rooms/")) return; for (const type of ["message", "close"]) this.addEventListener(type, (event) => { event.stopImmediatePropagation(); held[type].push([this, event]); }); } }; }`,
      });
      const { chatPassId, post } = await chatGuest("Noor Vance", "noorvance", DAY_MS);
      await site.send("Page.navigate", { url: `${origin}/?late=1#/messages/${bandId}` });
      await waitFor(`(${bandChat}?.textContent ?? "").includes(${js(post)})`, "Mike's post in the band chat, opened by its link");
      await waitFor("window.__held.message.length > 0", "the room's hello, held");
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: chatPassId }), "Terry revokes the pass");
      await waitFor("window.__held.close.length > 0", "the room's close, held");
      assert.ok(await site.evaluate<boolean>(`!!${bandChat}`), "the phone has heard neither yet, so the chat is still open");
      await site.evaluate("window.__greet()");
      await bandChatClosed(ENDED_BY_BAND, post);
      await site.evaluate("window.__shut()");
      await settle(500);
      assert.ok((await bodyText()).includes(ENDED_BY_BAND), "the room's late close changes nothing");
      assert.equal(await site.evaluate<string>("location.hash"), "#/messages", "the guest is on Messages");
      assert.equal(await site.evaluate<number>("window.__rooms.filter((ws) => ws.readyState < 2).length"), 0, "no socket to the room is open");
    });
  }
} catch (error) {
  failed += 1;
  console.log(`FAIL check:guest could not finish: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  for (const each of sockets) each.ws.close();
  await site?.close().catch(() => {});
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:guest: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest passed");
