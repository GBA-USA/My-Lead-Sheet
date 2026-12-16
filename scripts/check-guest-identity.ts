import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { startApi, TEST_ORIGIN, TEST_SECRET } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";

/**
 * signin-guest-identity (docs/PLAN-signin-guest.md 3.1 to 3.4, 3.7 to 3.9): a guest with no account. Accepting a live,
 * unclaimed guest pass with no session gives the phone a signed `mls_guest` cookie; that cookie opens the pass's gig,
 * pack, live list, setlists, chat and room socket as far as the pass allows, and every other route answers it exactly
 * as it answers a phone with no cookie at all. One case per objective, named by it. Worker only: no screen is touched.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const DAY_MS = 24 * 60 * 60 * 1000;
const GUEST_ID = /^guest_[A-Za-z0-9_-]{22}$/;
/** The routes a guest cookie opens. A new route opened to guests fails the sweep until it is added here on purpose. */
const ALLOWED = [
  "POST /api/guest/open",
  "POST /api/guest/claim",
  "POST /api/bands/gig/open",
  "POST /api/bands/gig/pack",
  "POST /api/bands/gig/live",
  "POST /api/bands/library",
  "POST /api/chat/open",
  "POST /api/chat/send",
];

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

/** One Worker module bundled for node, with `cloudflare:workers` stubbed so the Directory class can load without its runtime. */
async function loadWorker<T>(contents: string): Promise<T> {
  const bundled = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "silent",
    plugins: [
      {
        name: "stub-cloudflare",
        setup(b) {
          b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare-workers", namespace: "stub" }));
          b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class DurableObject {}", loader: "js" }));
        },
      },
    ],
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-identity-")), "worker.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

type Reply = { status: number; body: any; setCookie: string | null; retryAfter: string | null };

/** A raw call with exactly the cookie given, so a guest phone, a signed-out phone and a two-cookie phone are each what they say. */
async function hit(base: string, route: string, cookie: string, body: Record<string, unknown> = {}): Promise<Reply> {
  const [method, path] = route.includes(" ") ? route.split(" ") : ["POST", route];
  const response = await fetch(new URL(path, base), {
    method,
    redirect: "manual",
    headers: { ...(method === "POST" ? { "content-type": "application/json", origin: TEST_ORIGIN } : {}), ...(cookie ? { cookie } : {}) },
    body: method === "POST" ? js(body) : undefined,
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // a redirect or a page: kept as text
  }
  return { status: response.status, body: parsed, setCookie: response.headers.get("set-cookie"), retryAfter: response.headers.get("retry-after") };
}

const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: Reply) => [reply.status, reply.body?.error];
const answer = (reply: Reply) => `${reply.status} ${typeof reply.body === "object" && reply.body !== null ? (reply.body.error ?? "ok") : "page"}`;
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const newKey = () => randomBytes(16).toString("base64url").slice(0, 22);
const newMsgId = () => randomBytes(9).toString("base64url");
const today = () => new Date().toLocaleDateString("en-CA");
/** The `mls_guest=...` pair a reply set, or "" when it set none. */
const guestPair = (reply: Reply) => /(?:^|,\s*)(mls_guest=[^;]+)/.exec(reply.setCookie ?? "")?.[1] ?? "";
const guestIdOf = (pair: string) => pair.slice("mls_guest=".length).split(".")[0];

type Socket = { ws: WebSocket; opened: boolean; messages: any[] };
function openSocket(base: string, room: string, cookie: string): Promise<Socket> {
  const url = new URL(`/api/rooms/${room}`, base).href.replace(/^http/, "ws");
  const ws = new WebSocket(url, { headers: { origin: TEST_ORIGIN, cookie } } as unknown as string[]);
  const messages: any[] = [];
  ws.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ws, opened: false, messages }), 5000);
    ws.addEventListener("message", () => (clearTimeout(timer), resolve({ ws, opened: true, messages })), { once: true });
    ws.addEventListener("close", () => (clearTimeout(timer), resolve({ ws, opened: false, messages })), { once: true });
    ws.addEventListener("error", () => (clearTimeout(timer), resolve({ ws, opened: false, messages })), { once: true });
  });
}
async function heard(socket: Socket, match: (message: any) => boolean, what: string) {
  for (const end = Date.now() + 5000; Date.now() < end; await settle(50)) {
    const found = socket.messages.find(match);
    if (found) return found;
  }
  throw new Error(`timed out waiting for ${what} (heard ${js(socket.messages.map((m) => m.kind))})`);
}
async function socketLetsIn(base: string, room: string, cookie: string) {
  const socket = await openSocket(base, room, cookie);
  socket.ws.close();
  return socket.opened;
}

/** The Directory's `users` rows, read from the Worker's saved state on disk. */
function usersCount(persist: string): number {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith(".sqlite")) files.push(path);
    }
  };
  walk(persist);
  for (const file of files) {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const has = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'`).all().length > 0;
      if (has) return Number((db.prepare(`SELECT count(*) AS n FROM users`).get() as { n: number }).n);
    } finally {
      db.close();
    }
  }
  throw new Error(`no users table under ${persist}`);
}

const worker = await loadWorker<{ ROUTES?: Record<string, unknown> }>(`export { ROUTES } from "./worker/directory.ts";`).catch((error: Error) => {
  console.log(`(the Worker's ROUTES could not load: ${error.message.split("\n")[0]})`);
  return {} as { ROUTES?: Record<string, unknown> };
});
type GuestSessionModule = {
  readGuest(secret: string, header: string | null, now: number): Promise<unknown>;
  signGuest(secret: string, guest: { guestId: string; version: number; issuedAt: number }): Promise<string>;
};
/** The phone's own gig-start state, bundled the way the phone gets it. */
async function loadPhone<T>(contents: string): Promise<T> {
  const bundled = await build({ stdin: { contents, resolveDir: root, loader: "ts" }, bundle: true, write: false, format: "esm", platform: "browser", jsx: "automatic", loader: { ".css": "empty" }, logLevel: "silent" });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-identity-phone-")), "phone.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}
const { startGig } = await loadPhone<{ startGig: typeof import("../src/gig-state.ts").startGig }>(`export { startGig } from "./src/gig-state.ts";`);

const guestSession = await loadWorker<GuestSessionModule>(`export { readGuest, signGuest } from "./worker/guest-session.ts";`).catch(() => null);

await check('readGuest: a seeded loop of 500 random cookie strings reads as no guest, and a signed cookie reads back ("random cookies")', async () => {
  assert.ok(guestSession, "worker/guest-session.ts exports readGuest and signGuest");
  const now = Date.now();
  const guestId = `guest_${"A".repeat(22)}`;
  const signed = await guestSession.signGuest(TEST_SECRET, { guestId, version: 1, issuedAt: now });
  assert.deepEqual(await guestSession.readGuest(TEST_SECRET, `mls_guest=${signed}`, now), { guestId, version: 1, issuedAt: now }, "a signed cookie reads back");
  assert.equal(await guestSession.readGuest(TEST_SECRET, `mls_guest=${signed}`, now + 8 * DAY_MS), null, "and not past its 8 days");
  const alphabet = "ABCabc019_-.=;:+/ \u00e9guest_";
  for (let seed = 1; seed <= 500; seed += 1) {
    let state = seed;
    const next = () => ((state = (state * 1103515245 + 12345) % 2147483648), state);
    const length = next() % 120;
    let text = "";
    for (let i = 0; i < length; i += 1) text += alphabet[next() % alphabet.length];
    if (seed % 5 === 0) text = `${guestId}.${next() % 3}.${now}.${text}`;
    const read = await guestSession.readGuest(TEST_SECRET, `mls_guest=${text}`, now).catch((error: Error) => `threw ${error.message}`);
    assert.equal(read, null, `seed ${seed} (${js(text)}) reads as no guest`);
  }
});

const persist = mkdtempSync(join(tmpdir(), "check-guest-identity-state-"));
const { worker: api, base } = await startApi({ PASSWORD_PEPPER }, persist);
const call = (route: string, cookie: string, body?: Record<string, unknown>) => hit(base, route, cookie, body);

try {
  const terry = await passwordPlayer(base, TEST_ORIGIN, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, TEST_ORIGIN, "Mike Keys", "mikekeys");
  const alex = await passwordPlayer(base, TEST_ORIGIN, "Alex Stone", "alexstone");
  const olive = await passwordPlayer(base, TEST_ORIGIN, "Olive Lane", "olivelane");

  const bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes a band").bandId as string;
  const invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "a band invite").code as string;
  ok(await mike.call("/api/bands/join", { code: invite }), "Mike joins");
  const songId = ok(
    await terry.call("/api/bands/library/share-song", {
      bandId,
      song: { title: "Elks Opener", artist: "", key: "G", body: [{ heading: "Verse", lines: [{ chords: "G", lyrics: "Elks opener line" }] }] },
      choice: "public",
      localId: null,
    }),
    "Terry shares a song",
  ).songId as string;
  const setlistId = ok(await terry.call("/api/bands/library/share-setlist", { bandId, name: "Friday set", songIds: [songId], tags: [], choice: "public", localId: null }), "a setlist")
    .setlistId as string;
  const plan = async (name: string) =>
    ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name, date: today(), lineup: [terry.userId, mike.userId], leader: terry.userId }), `Terry plans ${name}`).gig
      .gigId as string;
  const gigId = await plan("Friday at the Elks");
  const otherGig = await plan("Sunday brunch");

  const otherBand = ok(await olive.call("/api/bands/create", { name: "Olive's Band" }), "Olive makes another band").bandId as string;
  const oliveSet = ok(await olive.call("/api/bands/library/share-setlist", { bandId: otherBand, name: "Olive set", songIds: [], tags: [], choice: "public", localId: null }), "Olive's setlist")
    .setlistId as string;
  const oliveGig = ok(
    await olive.call("/api/bands/gig/plan", { bandId: otherBand, setlistId: oliveSet, name: "Olive gig", date: today(), lineup: [olive.userId], leader: olive.userId }),
    "Olive plans a gig",
  ).gig.gigId as string;

  type PassFields = { name?: string; expiresAt?: number; canSeeChat?: boolean; canSeeSetlists?: boolean; gig?: string };
  const makePass = async (fields: PassFields = {}) => {
    const passId = newPassId();
    const made = ok(
      await terry.call("/api/bands/guests/create", {
        bandId,
        gigId: fields.gig ?? gigId,
        passId,
        name: fields.name ?? "",
        expiresAt: fields.expiresAt ?? Date.now() + DAY_MS,
        canSeeChat: fields.canSeeChat ?? true,
        canSeeSetlists: fields.canSeeSetlists ?? true,
      }),
      "Terry makes a guest pass",
    );
    return { passId, code: made.code as string };
  };
  const heldBy = async (passId: string, gig = gigId) =>
    (ok(await terry.call("/api/bands/guests/list", { bandId, gigId: gig }), "Terry lists passes").passes as any[]).find((pass) => pass.passId === passId);
  /** Accepts a pass with no account and a fresh claim key: the guest cookie pair, or "" when the claim was refused. */
  const accept = async (code: string, claimKey = newKey()) => guestPair(await call("/api/guest/claim", "", { code, claimKey }));

  const sam = await makePass({ name: "Sam on sax" });
  let samCookie = "";

  await check('a phone with no account accepts a live pass and becomes a guest, never an account ("claim with no account")', async () => {
    assert.deepEqual(refusal(await call("/api/guest/claim", "", { code: sam.code })), [400, "bad-request"], "with no session and no claimKey the claim is a bad request");
    const before = usersCount(persist);
    const opened = ok(await call("/api/guest/open", "", { code: sam.code }), "a phone with no account opens the pass");
    assert.equal(opened.gigName, "Friday at the Elks", "the pass names its gig");
    const claimed = await call("/api/guest/claim", "", { code: sam.code, claimKey: newKey() });
    const body = ok(claimed, "the phone accepts the pass");
    assert.deepEqual([body.bandId, body.gigId], [bandId, gigId], "the claim answers the gig");
    samCookie = guestPair(claimed);
    assert.ok(samCookie, `the reply sets mls_guest (${claimed.setCookie})`);
    for (const attribute of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", `Max-Age=${8 * 24 * 60 * 60}`]) assert.ok(claimed.setCookie!.includes(attribute), `the cookie carries ${attribute}`);
    assert.equal(samCookie.slice("mls_guest=".length).split(".").length, 4, "the cookie is <guestId>.<version>.<issuedAt>.<signature>");
    const held = await heldBy(sam.passId);
    assert.match(held.claimedBy, GUEST_ID, "the pass's claimed_by is a guest_ id");
    assert.equal(held.claimedBy, guestIdOf(samCookie), "the same id the cookie carries");
    assert.equal(held.claimedName, null, "no account name stands behind it");
    assert.equal(usersCount(persist), before, "no users row was made");
    assert.deepEqual(refusal(await call("GET /api/me", samCookie)), [401, "signed-out"], "the guest is not signed in");
  });

  await check('a lost answer does not lock the guest out ("same key again")', async () => {
    const pass = await makePass({ name: "Lost answer" });
    const key = newKey();
    const first = await accept(pass.code, key);
    assert.ok(first, "the first claim sets a cookie");
    const again = await call("/api/guest/claim", "", { code: pass.code, claimKey: key });
    ok(again, "the same claimKey claims again from a phone that lost the answer");
    assert.equal(guestIdOf(guestPair(again)), guestIdOf(first), "and gets the same guest id, with a fresh cookie");
    ok(await call("/api/bands/gig/open", guestPair(again), { bandId, gigId }), "the fresh cookie opens the gig");
    assert.deepEqual(refusal(await call("/api/guest/claim", "", { code: pass.code, claimKey: newKey() })), [403, "pass-claimed"], "a different key hears pass-claimed");
    assert.equal((await heldBy(pass.passId)).claimedBy, guestIdOf(first), "the pass still names the first guest");
  });

  await check('each guest route and the socket check the pass on the server ("each route")', async () => {
    assert.ok(samCookie, "Sam's guest cookie from the first case");
    const view = ok(await call("/api/bands/gig/open", samCookie, { bandId, gigId }), "the guest opens the pass's gig");
    assert.equal(view.gig.name, "Friday at the Elks", "the gig");
    assert.deepEqual(view.names, { [terry.userId]: "Terry", [mike.userId]: "Mike" }, "members by first name only");
    const pack = ok(await call("/api/bands/gig/pack", samCookie, { bandId, gigId }), "the guest downloads the pack");
    assert.deepEqual(pack.songs.map((item: any) => item.song.title), ["Elks Opener"], "with tonight's charts");
    const samRoom = await openSocket(base, bandId, samCookie);
    const terryRoom = await openSocket(base, bandId, terry.cookie);
    try {
      assert.ok(samRoom.opened, "the band room's socket lets the guest in");
      assert.deepEqual((await heard(samRoom, (m) => m.kind === "hello", "hello")).lineups, [gigId], "and names only the pass's gig");
      for (const room of [samRoom, terryRoom]) {
        room.ws.send(js({ kind: "join-gig", gigId }));
        await heard(room, (m) => m.kind === "gig" && m.gigId === gigId, "the room's gig reply");
      }
      const state = startGig({ gigId, order: [songId], leader: terry.userId, admin: terry.userId, backup: null, lineup: [terry.userId, mike.userId], route: "auto", scrollAlong: false, now: Date.now() });
      terryRoom.ws.send(js({ kind: "gig-start", state, at: Date.now() }));
      await heard(samRoom, (m) => m.kind === "gig-state" && m.state?.gigId === gigId, "the leader's state on the guest's socket");
    } finally {
      samRoom.ws.close();
      terryRoom.ws.close();
    }
    const live = ok(await call("/api/bands/gig/live", samCookie, {}), "the guest's live gigs");
    assert.deepEqual(live.gigs.map((gig: any) => [gig.gigId, gig.status]), [[gigId, "live"]], "list the pass's gig only, once it is live");
    const library = ok(await call("/api/bands/library", samCookie, { bandId }), "the setlists switch opens the band's setlists");
    assert.ok(library.setlists.some((item: any) => item.name === "Friday set"), "the band's setlists");
    ok(await call("/api/chat/open", samCookie, { roomId: bandId }), "the chat switch opens the band chat");
    ok(await call("/api/chat/send", samCookie, { roomId: bandId, msgId: newMsgId(), text: "Hi band" }), "and lets the guest post");
    ok(await call("/api/guest/open", samCookie, { code: sam.code }), "the guest opens their own pass again");
    ok(await call("/api/guest/claim", samCookie, { code: sam.code }), "and claims it again with the cookie alone");

    assert.deepEqual(refusal(await call("/api/bands/gig/open", samCookie, { bandId, gigId: otherGig })), [403, "guest"], "another gig of the band is refused");
    assert.deepEqual(refusal(await call("/api/bands/gig/pack", samCookie, { bandId, gigId: otherGig })), [403, "guest"], "and its pack");
    for (const [route, body] of [
      ["/api/bands/gig/open", { bandId: otherBand, gigId: oliveGig }],
      ["/api/bands/gig/pack", { bandId: otherBand, gigId: oliveGig }],
      ["/api/bands/library", { bandId: otherBand }],
      ["/api/chat/open", { roomId: otherBand }],
      ["/api/chat/send", { roomId: otherBand, msgId: newMsgId(), text: "wrong band" }],
    ] as const) {
      assert.deepEqual(refusal(await call(route, samCookie, body)), [403, "not-a-member"], `another band is refused: ${route}`);
    }
    assert.ok(!(await socketLetsIn(base, otherBand, samCookie)), "another band's socket is refused");
    const dm = ok(await terry.call("/api/chat/dm", { userId: mike.userId }), "Terry and Mike have a DM").roomId as string;
    assert.deepEqual(refusal(await call("/api/chat/open", samCookie, { roomId: dm })), [403, "not-a-member"], "a dm_ room is refused");
    assert.deepEqual(refusal(await call("/api/chat/send", samCookie, { roomId: dm, msgId: newMsgId(), text: "psst" })), [403, "not-a-member"], "and posting to it");
    assert.ok(!(await socketLetsIn(base, dm, samCookie)), "and its socket");

    const closed = await makePass({ name: "No switches", canSeeChat: false, canSeeSetlists: false });
    const closedCookie = await accept(closed.code);
    assert.ok(closedCookie, "a guest whose pass has both switches off");
    ok(await call("/api/bands/gig/open", closedCookie, { bandId, gigId }), "still opens the gig");
    assert.deepEqual(refusal(await call("/api/bands/library", closedCookie, { bandId })), [403, "guest"], "but not the setlists");
    assert.deepEqual(refusal(await call("/api/chat/open", closedCookie, { roomId: bandId })), [403, "guest"], "or the chat");
    assert.deepEqual(refusal(await call("/api/chat/send", closedCookie, { roomId: bandId, msgId: newMsgId(), text: "hi" })), [403, "guest"], "or posting in it");
  });

  const routes = Object.keys(worker.ROUTES ?? {});
  /** A body every route can read past its shape checks, naming the guest's own band, gig and code. */
  const sweepBody = (code: string) => ({ bandId, gigId, roomId: bandId, code, msgId: newMsgId(), text: "sweep", passId: sam.passId });
  /** Every route with only the guest cookie, beside the same call with no cookie at all. */
  async function sweep(cookie: string, code: string) {
    assert.ok(routes.length >= 80, `the Worker's ROUTES load (found ${routes.length})`);
    const answers: { route: string; guest: Reply; nobody: Reply }[] = [];
    for (const route of routes) {
      const body = sweepBody(code);
      answers.push({ route, guest: await call(route, cookie, body), nobody: await call(route, "", { ...body, msgId: newMsgId() }) });
    }
    return answers;
  }

  await check('every other route answers a guest cookie as it answers no cookie ("sweep")', async () => {
    const pass = await makePass({ name: "Sweep" });
    const cookie = await accept(pass.code);
    assert.ok(cookie, "a guest for the sweep");
    const answers = await sweep(cookie, pass.code);
    const allowed = answers.filter((row) => row.guest.status === 200 && ALLOWED.includes(row.route));
    const opened = answers.filter((row) => !ALLOWED.includes(row.route) && answer(row.guest) !== answer(row.nobody));
    console.log(`     sweep: ${routes.length} routes, allowed ${allowed.length}: ${allowed.map((row) => row.route).join(", ")}`);
    assert.deepEqual(opened.map((row) => `${row.route}: guest ${answer(row.guest)}, nobody ${answer(row.nobody)}`), [], "no other route answers the guest differently");
    assert.equal(allowed.length, ALLOWED.length, `all ${ALLOWED.length} allowed routes answer the guest (${answers.filter((row) => ALLOWED.includes(row.route)).map((row) => `${row.route} ${answer(row.guest)}`).join("; ")})`);
    const strays = answers.filter((row) => !ALLOWED.includes(row.route) && row.guest.status < 300 && !(row.route.startsWith("POST /api/auth/") || row.route === "GET /api/auth/config"));
    assert.deepEqual(strays.map((row) => `${row.route} ${answer(row.guest)}`), [], "outside sign-in itself, no other route answers the guest 2xx");
    const closed = answers.filter((row) => !ALLOWED.includes(row.route) && ![401, 404].includes(row.guest.status));
    console.log(`     sweep: routes outside the allow list answering other than 401/404 (same as no cookie): ${closed.map((row) => `${row.route} ${answer(row.guest)}`).join("; ") || "none"}`);
  });

  /** The 8 after the pass is over: each refuses or, for the live list, lists nothing; every other route still answers as for no cookie. */
  async function sweepClosed(cookie: string, code: string, word: "pass-revoked" | "pass-ended") {
    const answers = await sweep(cookie, code);
    const opened = answers.filter((row) => !ALLOWED.includes(row.route) && answer(row.guest) !== answer(row.nobody));
    assert.deepEqual(opened.map((row) => `${row.route}: guest ${answer(row.guest)}, nobody ${answer(row.nobody)}`), [], "no other route answers the guest differently");
    const of = (route: string) => answers.find((row) => row.route === route)!.guest;
    for (const route of ["POST /api/bands/gig/open", "POST /api/bands/gig/pack"]) assert.deepEqual(refusal(of(route)), [410, word], `${route} says ${word}`);
    for (const route of ["POST /api/guest/open", "POST /api/guest/claim"]) assert.equal(of(route).status, 410, `${route} refuses the ended code (${answer(of(route))})`);
    for (const route of ["POST /api/bands/library", "POST /api/chat/open", "POST /api/chat/send"]) assert.deepEqual(refusal(of(route)), [403, "guest"], `${route} is closed`);
    assert.deepEqual(ok(of("POST /api/bands/gig/live"), "the live list").gigs, [], "the live list names no gig");
    assert.ok(!(await socketLetsIn(base, bandId, cookie)), "the socket is refused");
    const allowed = answers.filter((row) => ALLOWED.includes(row.route) && row.guest.status === 200 && row.route !== "POST /api/bands/gig/live");
    console.log(`     sweep (${word}): allowed ${allowed.length}`);
  }

  await check('revoking the pass closes all 8 ("sweep after revoke")', async () => {
    const pass = await makePass({ name: "Revoked" });
    const cookie = await accept(pass.code);
    assert.ok(cookie, "a guest to revoke");
    ok(await call("/api/bands/gig/pack", cookie, { bandId, gigId }), "the pack opens before the revoke");
    ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: pass.passId }), "Terry revokes the pass");
    await sweepClosed(cookie, pass.code, "pass-revoked");
  });

  await check('a pass past its end closes all 8 ("sweep after end")', async () => {
    const pass = await makePass({ name: "Short", expiresAt: Date.now() + 4000 });
    const cookie = await accept(pass.code);
    assert.ok(cookie, "a guest on a short pass");
    ok(await call("/api/bands/gig/open", cookie, { bandId, gigId }), "the gig opens before the end");
    await settle(4500);
    await sweepClosed(cookie, pass.code, "pass-ended");
  });

  await check('cookies cannot stand in for each other ("cookie kinds")', async () => {
    assert.ok(samCookie, "Sam's guest cookie");
    const value = samCookie.slice("mls_guest=".length);
    const parts = value.split(".");
    const flip = (text: string) => (text[text.length - 1] === "A" ? `${text.slice(0, -1)}B` : `${text.slice(0, -1)}A`);
    // The signature's first character, not its last: the last base64url character of 32 bytes also carries 2 unused bits,
    // so an edit there can decode to the same signature.
    const flipFirst = (text: string) => `${text[0] === "A" ? "B" : "A"}${text.slice(1)}`;
    const edits = [
      [flip(parts[0]), parts[1], parts[2], parts[3]],
      [parts[0], String(Number(parts[1]) + 1), parts[2], parts[3]],
      [parts[0], parts[1], String(Number(parts[2]) - 1), parts[3]],
      [parts[0], parts[1], parts[2], flipFirst(parts[3])],
    ];
    for (const [index, edited] of edits.entries()) {
      assert.deepEqual(refusal(await call("/api/bands/gig/open", `mls_guest=${edited.join(".")}`, { bandId, gigId })), [401, "signed-out"], `a guest cookie edited in part ${index + 1}`);
    }
    const session = terry.cookie.slice("mls_session=".length);
    assert.ok(session, "Terry's session cookie");
    assert.deepEqual(refusal(await call("/api/bands/gig/open", `mls_guest=${session}`, { bandId, gigId })), [401, "signed-out"], "a session cookie's value pasted into mls_guest");
    assert.deepEqual(refusal(await call("GET /api/me", `mls_session=${value}`)), [401, "signed-out"], "a guest cookie pasted into mls_session");
    assert.deepEqual(refusal(await call("/api/bands/gig/open", `mls_session=${value}`, { bandId, gigId })), [401, "signed-out"], "is no session on a guest route either");
    assert.ok(!(await socketLetsIn(base, bandId, `mls_session=${value}`)), "nor on the socket");
    ok(await call("/api/bands/gig/open", samCookie, { bandId, gigId }), "the untouched cookie still works");
  });

  await check('a session and a guest cookie on one phone: the session wins ("session wins")', async () => {
    assert.ok(samCookie, "Sam's guest cookie");
    const both = `${alex.cookie}; ${samCookie}`;
    assert.equal(ok(await call("GET /api/me", both), "the two-cookie phone asks who it is").account.userId, alex.userId, "/api/me answers the account");
    for (const [route, body] of [
      ["/api/bands/gig/open", { bandId, gigId }],
      ["/api/bands/gig/pack", { bandId, gigId }],
      ["/api/bands/library", { bandId }],
      ["/api/chat/open", { roomId: bandId }],
      ["/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "as whom?" }],
    ] as const) {
      assert.deepEqual(refusal(await call(route, both, body)), [403, "not-a-member"], `${route} answers Alex, who holds no pass`);
    }
    assert.deepEqual(ok(await call("/api/bands/gig/live", both, {}), "the live list").gigs, [], "the live list is Alex's, with no gig");
    assert.deepEqual(refusal(await call("/api/guest/claim", both, { code: sam.code, claimKey: newKey() })), [403, "pass-claimed"], "claiming Sam's pass is Alex claiming it");
    assert.deepEqual(refusal(await call("/api/guest/open", both, { code: sam.code })), [403, "pass-claimed"], "and opening it");
    assert.ok(!(await socketLetsIn(base, bandId, both)), "the socket answers Alex too");
  });

  await check('a band member opening the code is told they are in the band, and a phone with no account can still open it ("in-band")', async () => {
    const pass = await makePass({ name: "Member test" });
    assert.deepEqual(refusal(await mike.call("/api/guest/open", { code: pass.code })), [403, "in-band"], "Mike opening it hears in-band");
    assert.deepEqual(refusal(await mike.call("/api/guest/claim", { code: pass.code, claimKey: newKey() })), [403, "in-band"], "and claiming it, even with a claimKey");
    ok(await call("/api/guest/open", "", { code: pass.code }), "a phone with no account can open it");
    assert.equal((await heldBy(pass.passId)).claimedBy, null, "and nobody holds it yet");
  });

  await check('guest/open and guest/claim are rate limited per code ("busy")', async () => {
    if (new Date().getSeconds() > 40) await settle((61 - new Date().getSeconds()) * 1000);
    const pass = await makePass({ name: "Busy" });
    const other = await makePass({ name: "Not busy" });
    for (let n = 1; n <= 30; n += 1) ok(await call("/api/guest/open", "", { code: pass.code }), `call ${n} of guest/open`);
    const thirtyFirst = await call("/api/guest/open", "", { code: pass.code });
    assert.deepEqual(refusal(thirtyFirst), [429, "busy"], "call 31 inside a minute is busy");
    assert.ok(Number(thirtyFirst.retryAfter) >= 1, `with Retry-After (${thirtyFirst.retryAfter})`);
    assert.deepEqual(refusal(await call("/api/guest/claim", "", { code: pass.code, claimKey: newKey() })), [429, "busy"], "a claim with the same code is busy too");
    ok(await call("/api/guest/open", "", { code: other.code }), "another code still answers");
  });

  await check('a guest\'s chat message carries the pass name, or "Guest" when it has none ("chat name")', async () => {
    assert.ok(samCookie, "Sam's guest cookie");
    const named = ok(await call("/api/chat/send", samCookie, { roomId: bandId, msgId: newMsgId(), text: "Sam here" }), "Sam posts").message;
    assert.equal(named.fromName, "Sam on sax", "stored under the pass name");
    assert.equal(named.fromId, guestIdOf(samCookie), "by the guest id");
    const blank = await makePass({ name: "" });
    const blankCookie = await accept(blank.code);
    assert.ok(blankCookie, "a guest on a pass with no name");
    const unnamed = ok(await call("/api/chat/send", blankCookie, { roomId: bandId, msgId: newMsgId(), text: "No name here", fromName: "Terry Bass" }), "the guest posts, sending a name").message;
    assert.equal(unnamed.fromName, "Guest", "stored as Guest, not the name it sent");
    const read = ok(await terry.call("/api/chat/open", { roomId: bandId }), "Terry reads the band chat").messages as any[];
    assert.ok(read.some((m) => m.text === "Sam here" && m.fromName === "Sam on sax"), "the band reads the guest's post by the pass name");
    const view = ok(await call("/api/bands/gig/open", blankCookie, { bandId, gigId }), "the guest opens the gig");
    assert.deepEqual(Object.values(view.names).sort(), ["Mike", "Terry"], "and still reads members by first name");
  });

  await check('/api/me and the backup refuse a guest cookie alone ("me and backup")', async () => {
    const pass = await makePass({ name: "Me test" });
    const cookie = await accept(pass.code);
    assert.ok(cookie, "a guest");
    assert.deepEqual(refusal(await call("GET /api/me", cookie)), [401, "signed-out"], "GET /api/me");
    assert.equal((await call("/api/backup", cookie, { items: [] })).status, 401, "POST /api/backup");
    assert.equal((await call("GET /api/backup", cookie)).status, 401, "GET /api/backup");
  });

  await check('claimKey and code variants are refused with nothing made ("input variants")', async () => {
    const pass = await makePass({ name: "Variants" });
    for (const [label, claimKey] of [
      ["empty", ""],
      ["too long", `${newKey()}A`],
      ["too short", newKey().slice(1)],
      ["outside base64url", `${newKey().slice(1)}+`],
      ["not a string", 12345],
    ] as const) {
      const reply = await call("/api/guest/claim", "", { code: pass.code, claimKey });
      assert.deepEqual(refusal(reply), [400, "bad-request"], `a claimKey that is ${label}`);
      assert.equal(guestPair(reply), "", `sets no cookie (${label})`);
    }
    for (const [label, code] of [
      ["a trailing slash", `${pass.code}/`],
      ["a ?query", `${pass.code}?q=1`],
    ]) {
      const opened = await call("/api/guest/open", "", { code });
      assert.notEqual(opened.status, 200, `a code with ${label} does not open (${answer(opened)})`);
      const claimed = await call("/api/guest/claim", "", { code, claimKey: newKey() });
      assert.notEqual(claimed.status, 200, `nor claim (${answer(claimed)})`);
      assert.equal(guestPair(claimed), "", "and sets no cookie");
    }
    assert.equal((await heldBy(pass.passId)).claimedBy, null, "the pass is still unclaimed");
  });
} finally {
  await api.dispose();
}

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nall guest identity checks pass");
