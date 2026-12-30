import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { Phone, startApi, TEST_ORIGIN, TEST_SECRET } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";

/**
 * signin-guest-identity (docs/PLAN-signin-guest.md 3.1 to 3.4, 3.7 to 3.9): a phone with no account becomes a guest
 * only by accepting a live, unclaimed guest pass. Its signed `mls_guest` cookie opens the 8 guest routes and the band
 * room's socket as far as the pass allows, and every other route answers it exactly as it answers a signed-out phone.
 * Worker cases use phones made straight against the API (no browser). The SQLite counts read the Worker's saved state.
 * Paths come from fileURLToPath and path.join so the script runs on Windows and Linux.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const DAY_MS = 24 * 60 * 60 * 1000;
const origin = TEST_ORIGIN;
const GUEST_ID = /^guest_[A-Za-z0-9_-]{22}$/;

/** The only routes a guest cookie opens. A new route opened to guests fails "sweep" until it is added here on purpose. */
const GUEST_ALLOWED = [
  "POST /api/guest/open",
  "POST /api/guest/claim",
  "POST /api/bands/gig/open",
  "POST /api/bands/gig/pack",
  "POST /api/bands/gig/live",
  "POST /api/bands/library",
  "POST /api/chat/open",
  "POST /api/chat/send",
] as const;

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

/** A reply body as JSON: each case reads the fields it asserts on. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
type Reply = { status: number; body: Json; headers: Headers };
const ok = (reply: { status: number; body: Json }, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: { status: number; body: Json }) => [reply.status, reply.body?.error];
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const newKey = () => randomBytes(16).toString("base64url");
const newMsgId = () => randomBytes(9).toString("base64url");
const today = () => new Date().toLocaleDateString("en-CA");
const keyHash = (key: string) => createHash("sha256").update(key).digest("base64url");

/** Bundles worker or phone code for node. `cloudflare:workers` becomes a stub, so the Directory module loads outside the Worker. */
async function load<T>(contents: string, platform: "node" | "browser" = "node"): Promise<T> {
  const stub: Plugin = {
    name: "cloudflare-stub",
    setup(b) {
      b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare-workers", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
        contents: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
        loader: "js",
      }));
    },
  };
  const bundled = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform,
    jsx: "automatic",
    loader: { ".css": "empty" },
    plugins: [stub],
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-identity-")), "bundle.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

type ReadGuest = (secret: string, cookie: string | null, now: number) => Promise<{ guestId: string; version: number; issuedAt: number } | null>;
const guestSession = await load<{
  readGuest: ReadGuest;
  signGuest: (secret: string, guest: { guestId: string; version: number; issuedAt: number }) => Promise<string>;
}>(`export { readGuest, signGuest } from "./worker/guest-session.ts";`).catch((error: Error) => ({ error: error.message.split("\n")[0] }) as never);
const directoryRoutes = await load<{ ROUTES?: Record<string, unknown> }>(`export * from "./worker/directory.ts";`).catch(
  () => ({}) as { ROUTES?: Record<string, unknown> },
);
const phoneCode = await load<{ startGig: typeof import("../src/gig-state.ts").startGig }>(
  `export { startGig } from "./src/gig-state.ts";`,
  "browser",
);

/** A guest cookie value signed the way the Worker signs one, for the cookie-kind cases. */
const forgeGuest = (guestId: string, version: number, issuedAt: number) =>
  `${guestId}.${version}.${issuedAt}.${createHmac("sha256", TEST_SECRET).update(`guest:${guestId}.${version}.${issuedAt}`).digest("base64url")}`;

/** A small seeded generator, so a failing random cookie prints a seed that replays it. */
function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

await check("readGuest: 500 seeded random and edited cookies read as no guest, and only the signed one reads back", async () => {
  if (!("readGuest" in guestSession))
    throw new Error(`worker/guest-session.ts exports readGuest and signGuest (${(guestSession as { error?: string }).error})`);
  const now = Date.now();
  const guestId = `guest_${randomBytes(16).toString("base64url")}`;
  const value = await guestSession.signGuest(TEST_SECRET, { guestId, version: 1, issuedAt: now });
  assert.deepEqual(
    await guestSession.readGuest(TEST_SECRET, `mls_guest=${value}`, now),
    { guestId, version: 1, issuedAt: now },
    "the signed cookie reads back",
  );
  assert.equal(value, forgeGuest(guestId, 1, now), "the cookie is HMAC-SHA-256 over guest:<id>.<version>.<issuedAt>");
  assert.equal(await guestSession.readGuest(TEST_SECRET, `mls_session=${value}`, now), null, "only the mls_guest cookie is read");
  assert.equal(await guestSession.readGuest(TEST_SECRET, `mls_guest=${value}`, now + 8 * DAY_MS), null, "a cookie past its 8 days is no guest");
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.=;+/ %";
  const base = Number(process.env.GUEST_FUZZ_SEED ?? Date.now() % 100000);
  for (let index = 0; index < 500; index += 1) {
    const seed = base + index;
    const next = seeded(seed);
    const pick = () => alphabet[Math.floor(next() * alphabet.length)];
    let text: string;
    if (next() < 0.5) {
      const chars = [...value];
      const edits = 1 + Math.floor(next() * 3);
      for (let edit = 0; edit < edits; edit += 1) chars[Math.floor(next() * chars.length)] = pick();
      text = chars.join("");
    } else {
      text = Array.from({ length: Math.floor(next() * 120) }, pick).join("");
    }
    if (text === value) continue;
    const read = await guestSession.readGuest(TEST_SECRET, `mls_guest=${text}`, now).catch((error: Error) => `threw ${error.message}`);
    if (read !== null) throw new Error(`seed ${seed}: mls_guest=${js(text)} read as ${js(read)}`);
  }
});

await check("readGuest: a signature respelled in its last character's 2 unused bits reads as no guest", async () => {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const now = Date.now();
  const value = await guestSession.signGuest(TEST_SECRET, { guestId: `guest_${randomBytes(16).toString("base64url")}`, version: 1, issuedAt: now });
  const last = letters.indexOf(value[value.length - 1]);
  assert.equal(last % 4, 0, "a signed cookie writes the unused bits as 0");
  const accepted: string[] = [];
  for (const bits of [1, 2, 3]) {
    const respelled = value.slice(0, -1) + letters[last + bits];
    if ((await guestSession.readGuest(TEST_SECRET, `mls_guest=${respelled}`, now)) !== null) accepted.push(`...${value.slice(-4)} as ...${respelled.slice(-4)}`);
  }
  assert.deepEqual(accepted, [], "an edited cookie read as a guest");
});

const state = mkdtempSync(join(tmpdir(), "check-guest-identity-state-"));
let { worker, base } = await startApi({ PASSWORD_PEPPER }, state);

/** Counts rows across the Worker's saved Durable Object databases. */
function countRows(table: string, where = "1", ...args: string[]): number {
  let count = 0;
  for (const file of (readdirSync(state, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(state, file), { readOnly: true });
    try {
      if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table)) continue;
      if (where !== "1" && !db.prepare(`SELECT 1 FROM pragma_table_info(?) WHERE name = ?`).get(table, where.split(" ")[0])) continue;
      count += (db.prepare(`SELECT count(*) AS n FROM "${table}" WHERE ${where}`).get(...args) as { n: number }).n;
    } finally {
      db.close();
    }
  }
  return count;
}
function claimKeyOf(passId: string): string | null {
  for (const file of (readdirSync(state, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(state, file), { readOnly: true });
    try {
      if (!db.prepare(`SELECT 1 FROM pragma_table_info('guest_passes') WHERE name = 'claim_key'`).get()) continue;
      const row = db.prepare(`SELECT claim_key FROM guest_passes WHERE pass_id = ?`).get(passId) as { claim_key: string | null } | undefined;
      if (row) return row.claim_key;
    } finally {
      db.close();
    }
  }
  return null;
}

/** One request with exactly this Cookie header, so a phone can carry a session and a guest cookie together. */
async function raw(
  path: string,
  body: Record<string, unknown> | undefined,
  cookie: string,
  method = body === undefined ? "GET" : "POST",
): Promise<Reply> {
  const response = await fetch(new URL(path, base), {
    method,
    headers: { ...(method === "GET" ? {} : { "content-type": "application/json", origin }), ...(cookie ? { cookie } : {}) },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    redirect: "manual",
  });
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    /* not JSON: kept as text */
  }
  return { status: response.status, body: parsed, headers: response.headers };
}

type Socket = { ws: WebSocket; messages: { kind: string; [key: string]: Json }[]; opened: boolean };
function openSocket(cookie: string, room: string): Promise<Socket> {
  const ws = new WebSocket(new URL(`/api/rooms/${room}`, base).href.replace(/^http/, "ws"), { headers: { origin, cookie } } as unknown as string[]);
  const messages: Socket["messages"] = [];
  ws.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data))));
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ws, messages, opened: false }), 5000);
    ws.addEventListener("message", () => (clearTimeout(timer), resolve({ ws, messages, opened: true })), { once: true });
    ws.addEventListener("error", () => (clearTimeout(timer), resolve({ ws, messages, opened: false })), { once: true });
    ws.addEventListener("close", () => (clearTimeout(timer), resolve({ ws, messages, opened: false })), { once: true });
  });
}
const sockets: Socket[] = [];
const socket = async (cookie: string, room: string) => {
  const made = await openSocket(cookie, room);
  sockets.push(made);
  return made;
};
const cookieOf = (phone: Phone, name: string) => (phone.cookie.startsWith(`${name}=`) ? phone.cookie.slice(name.length + 1) : "");

try {
  const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
  const chart = (index: number, title: string): SongContent => {
    const song: SongContent & { id?: number } = { ...seed.songs[index] };
    delete song.id;
    return { ...song, title };
  };
  let terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  let mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const oz = await passwordPlayer(base, origin, "Oz Field", "ozfield");

  const bandMade = async (admin: typeof terry, name: string, members: (typeof terry)[]) => {
    const bandId = ok(await admin.call("/api/bands/create", { name }), `${admin.name} makes ${name}`).bandId as string;
    if (members.length) {
      const invite = ok(await admin.call("/api/codes", { kind: "band", bandId }), "a band invite").code as string;
      for (const member of members) ok(await member.call("/api/bands/join", { code: invite }), `${member.name} joins ${name}`);
    }
    const songId = ok(
      await admin.call("/api/bands/library/share-song", { bandId, song: chart(0, `${name} opener`), choice: "public", localId: null }),
      "a band song",
    ).songId as string;
    const setlistId = ok(
      await admin.call("/api/bands/library/share-setlist", {
        bandId,
        name: `${name} set`,
        songIds: [songId],
        tags: [],
        choice: "public",
        localId: null,
      }),
      "a band setlist",
    ).setlistId as string;
    const plan = async (gig: string, lineup: string[]) =>
      ok(
        await admin.call("/api/bands/gig/plan", { bandId, setlistId, name: gig, date: today(), lineup, leader: admin.userId }),
        `${admin.name} plans ${gig}`,
      ).gig.gigId as string;
    return { bandId, songId, setlistId, plan };
  };
  let bandA = await bandMade(terry, "The Blue Notes", [mike]);
  let gigId = await bandA.plan("Friday at the Elks", [terry.userId, mike.userId]);
  const otherGig = await bandA.plan("Sunday brunch", [terry.userId, mike.userId]);
  const bandB = await bandMade(oz, "Oz Trio", []);
  const gigB = await bandB.plan("Oz night", [oz.userId]);
  let bandId = bandA.bandId;

  type PassFields = { name?: string; expiresAt?: number; canSeeChat?: boolean; canSeeSetlists?: boolean; gig?: string };
  const makePass = async (fields: PassFields = {}) => {
    const made = ok(
      await terry.call("/api/bands/guests/create", {
        bandId,
        gigId: fields.gig ?? gigId,
        passId: newPassId(),
        name: fields.name ?? "",
        expiresAt: fields.expiresAt ?? Date.now() + DAY_MS,
        canSeeChat: fields.canSeeChat ?? false,
        canSeeSetlists: fields.canSeeSetlists ?? false,
      }),
      "Terry makes a guest pass",
    );
    return { code: made.code as string, passId: made.pass.passId as string };
  };
  const passOf = async (passId: string) =>
    (ok(await terry.call("/api/bands/guests/list", { bandId, gigId }), "Terry lists the passes").passes as Json[]).find(
      (pass) => pass.passId === passId,
    );

  /** A phone that never signs up, accepting a pass with a fresh claim key. */
  const guestClaims = async (code: string, key = newKey()) => {
    const phone = new Phone(base);
    const reply = await phone.call("/api/guest/claim", { code, claimKey: key });
    return { phone, reply, key, value: cookieOf(phone, "mls_guest") };
  };
  const guestIdIn = (value: string) => value.split(".")[0];

  // Sam's pass opens the chat and the setlists, and is the one revoked last. Gus's has both switches off.
  const sam = await makePass({ name: "Sam on sax", canSeeChat: true, canSeeSetlists: true });
  const gus = await makePass({ name: "Gus", canSeeChat: false, canSeeSetlists: false });
  let samPhone = new Phone(base);
  let samKey = "";
  let samGuest = "";
  let gusPhone = new Phone(base);

  await check("claim with no account: accepting a live unclaimed pass makes a guest, sets mls_guest and makes no users row", async () => {
    const users = countRows("users");
    const guests = countRows("guests");
    const claimed = await guestClaims(sam.code);
    const opening = ok(claimed.reply, "a phone with no account accepts Sam's pass");
    assert.deepEqual([opening.bandId, opening.gigId, opening.gigName], [bandId, gigId, "Friday at the Elks"], "the claim answers the gig");
    const set = claimed.phone.lastSetCookie ?? "";
    assert.match(set, /^mls_guest=[^;]+;/, `the reply sets mls_guest (${set})`);
    for (const part of ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", `Max-Age=${(8 * DAY_MS) / 1000}`])
      assert.ok(set.includes(part), `mls_guest has ${part} (${set})`);
    assert.ok(!/mls_session=/.test(set), "and no session cookie");
    const holder = (await passOf(sam.passId)).claimedBy as string;
    assert.match(holder, GUEST_ID, `the pass's claimed_by is a guest_ id (${holder})`);
    assert.equal(guestIdIn(claimed.value), holder, "the cookie names the same guest");
    assert.equal(countRows("users"), users, "no users row was made");
    assert.equal(countRows("guests"), guests + 1, "one guests row was made");
    assert.equal(countRows("guests", "guest_id = ?", holder), 1, "for that guest id");
    assert.equal(countRows("guest_gigs", "user_id = ? AND band_id = ? AND gig_id = ?", holder, bandId, gigId), 1, "and the guest's gig is noted");
    assert.equal(claimKeyOf(sam.passId), keyHash(claimed.key), "the Room keeps only the SHA-256 of the claim key");
    samPhone = claimed.phone;
    samKey = claimed.key;
    samGuest = holder;
    gusPhone = (await guestClaims(gus.code)).phone;
    assert.ok(cookieOf(gusPhone, "mls_guest"), "a second phone accepts Gus's pass");
  });

  await check("same key again: a lost answer claims again with the same key and gets the same guest; another key hears pass-claimed", async () => {
    const guests = countRows("guests");
    const again = await guestClaims(sam.code, samKey);
    ok(again.reply, "the same claim key again");
    assert.equal(guestIdIn(again.value), samGuest, "the same guest id comes back");
    assert.notEqual(again.value, "", "with a fresh cookie");
    ok(await raw("/api/bands/gig/open", { bandId, gigId }, `mls_guest=${again.value}`), "the fresh cookie opens the gig");
    const other = await guestClaims(sam.code);
    assert.deepEqual(refusal(other.reply), [403, "pass-claimed"], "a different key hears pass-claimed");
    assert.equal(other.value, "", "and gets no cookie");
    assert.equal(countRows("guests"), guests, "neither stored a new guest");
    ok(await samPhone.call("/api/guest/claim", { code: sam.code }), "the guest's own phone opening the pass again still works, with no key");
  });

  await check(
    "claim key and code variants: empty, too long, short or off-alphabet keys and a code with a slash or query are refused with nothing stored",
    async () => {
      const fresh = await makePass({ name: "Variants" });
      const guests = countRows("guests");
      const tries: [string, Record<string, unknown>, [number, string]][] = [
        ["no key and no session", { code: fresh.code }, [400, "bad-request"]],
        ["an empty key", { code: fresh.code, claimKey: "" }, [400, "bad-request"]],
        ["a key one too long", { code: fresh.code, claimKey: `${newKey()}A` }, [400, "bad-request"]],
        ["a key one too short", { code: fresh.code, claimKey: newKey().slice(1) }, [400, "bad-request"]],
        ["a key with + in it", { code: fresh.code, claimKey: `+${newKey().slice(1)}` }, [400, "bad-request"]],
        ["a key that is a number", { code: fresh.code, claimKey: 12345 }, [400, "bad-request"]],
        ["a code with a trailing slash", { code: `${fresh.code}/`, claimKey: newKey() }, [404, "bad-code"]],
        ["a code with a ?query", { code: `${fresh.code}?x=1`, claimKey: newKey() }, [404, "bad-code"]],
      ];
      for (const [what, body, want] of tries) {
        const phone = new Phone(base);
        const reply = await phone.call("/api/guest/claim", body);
        assert.deepEqual(refusal(reply), want, `${what} (${js(reply.body)})`);
        assert.equal(phone.cookie, "", `${what} sets no cookie`);
      }
      assert.deepEqual(
        refusal(await new Phone(base).call("/api/guest/open", { code: `${fresh.code}/` })),
        [404, "bad-code"],
        "open with a trailing slash is bad-code",
      );
      assert.equal(countRows("guests"), guests, "no guest was stored");
      assert.equal((await passOf(fresh.passId)).claimedBy, null, "the pass is still free");
      const opened = ok(
        await new Phone(base).call("/api/guest/open", { code: fresh.code }),
        "a phone with no account reads the pass before accepting",
      );
      assert.deepEqual([opened.gigName, opened.bandName], ["Friday at the Elks", "The Blue Notes"], "open names the gig and band only");
      ok((await guestClaims(fresh.code)).reply, "a well-formed key then claims it");
    },
  );

  const samCookie = () => `mls_guest=${cookieOf(samPhone, "mls_guest")}`;
  const gusCookie = () => `mls_guest=${cookieOf(gusPhone, "mls_guest")}`;

  await check("each route: the 8 guest routes let the guest cookie in for the pass's gig only, and the switches hold", async () => {
    const open = ok(await raw("/api/bands/gig/open", { bandId, gigId }, samCookie()), "gig/open");
    assert.equal(open.gig.name, "Friday at the Elks", "gig/open answers the pass's gig");
    assert.deepEqual(Object.values(open.names ?? {}).sort(), ["Mike", "Terry"], `the guest reads members by first name (${js(open.names)})`);
    assert.deepEqual(refusal(await raw("/api/bands/gig/open", { bandId, gigId: otherGig }, samCookie())), [403, "guest"], "gig/open: another gig");
    assert.deepEqual(
      refusal(await raw("/api/bands/gig/open", { bandId: bandB.bandId, gigId: gigB }, samCookie())),
      [403, "not-a-member"],
      "gig/open: another band",
    );
    const pack = ok(await raw("/api/bands/gig/pack", { bandId, gigId }, samCookie()), "gig/pack");
    assert.equal(pack.songs.length, 1, "gig/pack carries tonight's chart");
    assert.equal(pack.expiresAt, (await passOf(sam.passId)).expiresAt, "and the pass's end");
    assert.deepEqual(refusal(await raw("/api/bands/gig/pack", { bandId, gigId: otherGig }, samCookie())), [403, "guest"], "gig/pack: another gig");
    assert.deepEqual(
      refusal(await raw("/api/bands/gig/pack", { bandId: bandB.bandId, gigId: gigB }, samCookie())),
      [403, "not-a-member"],
      "gig/pack: another band",
    );

    const lib = ok(await raw("/api/bands/library", { bandId }, samCookie()), "library with the setlists switch on");
    assert.ok(Array.isArray(lib.setlists) && lib.setlists.length > 0, "library answers the band's setlists");
    assert.deepEqual(refusal(await raw("/api/bands/library", { bandId: bandB.bandId }, samCookie())), [403, "not-a-member"], "library: another band");
    assert.deepEqual(refusal(await raw("/api/bands/library", { bandId }, gusCookie())), [403, "guest"], "library: the setlists switch off");

    ok(await raw("/api/chat/open", { roomId: bandId }, samCookie()), "chat/open with the chat switch on");
    assert.deepEqual(refusal(await raw("/api/chat/open", { roomId: bandB.bandId }, samCookie())), [403, "not-a-member"], "chat/open: another band");
    assert.deepEqual(
      refusal(await raw("/api/chat/open", { roomId: `dm_${randomBytes(16).toString("base64url")}` }, samCookie())),
      [403, "not-a-member"],
      "chat/open: a dm_ room",
    );
    assert.deepEqual(refusal(await raw("/api/chat/open", { roomId: bandId }, gusCookie())), [403, "guest"], "chat/open: the chat switch off");
    const sent = ok(
      await raw("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "Hi from the sax" }, samCookie()),
      "chat/send with the chat switch on",
    );
    assert.equal(sent.message.fromId, samGuest, "the message is the guest's");
    assert.deepEqual(
      refusal(await raw("/api/chat/send", { roomId: bandB.bandId, msgId: newMsgId(), text: "hi" }, samCookie())),
      [403, "not-a-member"],
      "chat/send: another band",
    );
    assert.deepEqual(
      refusal(await raw("/api/chat/send", { roomId: `dm_${randomBytes(16).toString("base64url")}`, msgId: newMsgId(), text: "hi" }, samCookie())),
      [403, "not-a-member"],
      "chat/send: a dm_ room",
    );
    assert.deepEqual(
      refusal(await raw("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "hi" }, gusCookie())),
      [403, "guest"],
      "chat/send: the chat switch off",
    );

    const opened = ok(await raw("/api/guest/open", { code: sam.code }, samCookie()), "guest/open by the holder");
    assert.equal(opened.gigId, gigId, "guest/open answers the gig to its holder");
    assert.deepEqual(
      refusal(await raw("/api/guest/open", { code: sam.code }, gusCookie())),
      [403, "pass-claimed"],
      "guest/open: another guest's pass",
    );
    assert.deepEqual(
      refusal(await new Phone(base).call("/api/guest/open", { code: sam.code })),
      [403, "pass-claimed"],
      "guest/open: nobody, for a claimed pass",
    );
    ok(await raw("/api/guest/claim", { code: sam.code }, samCookie()), "guest/claim by the holder");
    assert.deepEqual(
      refusal(await raw("/api/guest/claim", { code: sam.code }, gusCookie())),
      [403, "pass-claimed"],
      "guest/claim: another guest's pass",
    );
  });

  const samRoom = await socket(samCookie(), bandId);
  const terryRoom = await socket(terry.cookie, bandId);

  await check("socket: the guest cookie opens the pass's band room for its gig only, and no other room or the backup path", async () => {
    assert.ok(samRoom.opened, "the guest's socket opens in the band room");
    const hello = samRoom.messages.find((m) => m.kind === "hello");
    assert.ok(hello?.lineups.includes(gigId), `hello names the pass's gig (${js(hello)})`);
    assert.ok(!hello?.lineups.includes(otherGig), "and not the band's other gig");
    assert.ok(!(await socket(samCookie(), bandB.bandId)).opened, "no socket in another band's room");
    assert.ok(!(await socket(samCookie(), `dm_${randomBytes(16).toString("base64url")}`)).opened, "no socket in a dm_ room");
    assert.deepEqual(
      refusal(await raw(`/api/rooms/${bandB.bandId}`, undefined, samCookie())),
      [401, "signed-out"],
      "another band's room probe is signed-out",
    );
    assert.ok((await socket(gusCookie(), bandId)).opened, "a guest with both switches off still follows the gig on the socket");
    // The gig goes live from the leader's socket, so the live list below has it.
    terryRoom.ws.send(js({ kind: "join-gig", gigId }));
    await settle(200);
    const started = phoneCode.startGig({
      gigId,
      order: [bandA.songId],
      leader: terry.userId,
      admin: terry.userId,
      backup: null,
      lineup: [terry.userId, mike.userId],
      route: "auto",
      scrollAlong: false,
      now: Date.now(),
    });
    terryRoom.ws.send(js({ kind: "gig-start", state: started, at: Date.now() }));
    let live: { gigId: string }[] = [];
    for (const end = Date.now() + 5000; Date.now() < end && !live.some((gig) => gig.gigId === gigId); await settle(100)) {
      live = ok(await raw("/api/bands/gig/live", {}, samCookie()), "gig/live").gigs;
    }
    assert.deepEqual(
      live.map((gig) => gig.gigId),
      [gigId],
      `gig/live lists only the pass's gig once it is live (${js(live)})`,
    );
  });

  /** Every route key the Worker serves, read from `ROUTES` in worker/directory.ts. */
  const routeKeys = () => {
    const routes = directoryRoutes.ROUTES;
    if (!routes) throw new Error("worker/directory.ts exports ROUTES, so the sweep can list every route");
    return Object.keys(routes).sort();
  };
  const richBody = (code: string) => ({
    bandId,
    gigId,
    setlistId: bandA.setlistId,
    songId: bandA.songId,
    roomId: bandId,
    code,
    after: 0,
    msgId: newMsgId(),
    text: "sweep",
  });
  const call = (key: string, cookie: string, code: string) => {
    const [method, path] = key.split(" ");
    return raw(path, method === "GET" ? undefined : richBody(code), cookie, method);
  };

  /** Each allowed route with the body it needs, and what it answers a guest whose pass is live. */
  const allowedCalls = (code: string): Record<(typeof GUEST_ALLOWED)[number], () => Record<string, unknown>> => ({
    "POST /api/guest/open": () => ({ code }),
    "POST /api/guest/claim": () => ({ code }),
    "POST /api/bands/gig/open": () => ({ bandId, gigId }),
    "POST /api/bands/gig/pack": () => ({ bandId, gigId }),
    "POST /api/bands/gig/live": () => ({}),
    "POST /api/bands/library": () => ({ bandId }),
    "POST /api/chat/open": () => ({ roomId: bandId }),
    "POST /api/chat/send": () => ({ roomId: bandId, msgId: newMsgId(), text: "sweep" }),
  });

  /** Every route but the allowed 8 answers the guest cookie exactly as it answers no cookie at all, and never with a 2xx a signed-out phone doesn't get. */
  const sweepClosed = async (cookie: string, code: string) => {
    const keys = routeKeys();
    const wrong: string[] = [];
    let signedOut = 0;
    const tally = new Map<string, number>();
    for (const key of keys.filter((key) => !(GUEST_ALLOWED as readonly string[]).includes(key))) {
      const nobody = await call(key, "", code);
      const guest = await call(key, cookie, code);
      if (guest.status !== nobody.status || guest.body?.error !== nobody.body?.error)
        wrong.push(`${key}: guest ${guest.status} ${guest.body?.error} vs signed-out ${nobody.status} ${nobody.body?.error}`);
      else if (guest.status === 401) signedOut += 1;
      const answer = `${guest.status} ${guest.body?.error ?? ""}`.trim();
      tally.set(answer, (tally.get(answer) ?? 0) + 1);
    }
    console.log(`     answers to the guest cookie, as to no cookie: ${[...tally].map(([answer, n]) => `${answer} x${n}`).join(", ")}`);
    for (const path of ["/api/me", "/api/backup"]) {
      const reply = await raw(path, path === "/api/backup" ? {} : undefined, cookie);
      if (reply.status !== 401) wrong.push(`${path}: ${reply.status}`);
    }
    assert.deepEqual(wrong, [], `routes that answer the guest cookie differently from no cookie:\n  ${wrong.join("\n  ")}`);
    return { routes: keys.length, signedOut };
  };

  await check(
    "sweep: every route in ROUTES with only a guest cookie answers as signed out, except the 8 allowed, which answer the guest",
    async () => {
      const keys = routeKeys();
      for (const allowed of GUEST_ALLOWED) assert.ok(keys.includes(allowed), `ROUTES still has ${allowed}`);
      const calls = allowedCalls(sam.code);
      let allowed = 0;
      for (const key of GUEST_ALLOWED) {
        ok(await raw(key.split(" ")[1], calls[key](), samCookie()), `${key} answers the guest`);
        allowed += 1;
      }
      const { routes, signedOut } = await sweepClosed(samCookie(), sam.code);
      console.log(
        `     sweep: ${routes} routes, allowed ${allowed}, ${signedOut} answered 401 signed-out, the rest answered exactly as they answer no cookie`,
      );
      assert.equal(allowed, 8, "8 routes are allowed");
    },
  );

  await check("session wins: a phone with a session and a guest cookie is the account on every guest route and the socket", async () => {
    const both = `${oz.cookie}; ${samCookie()}`;
    const me = ok(await raw("/api/me", undefined, both), "/api/me");
    assert.equal(me.account?.userId ?? me.userId, oz.userId, `/api/me is Oz (${js(me).slice(0, 120)})`);
    const asOz: [string, Record<string, unknown>, [number, string] | "ok"][] = [
      ["/api/bands/gig/open", { bandId, gigId }, [403, "not-a-member"]],
      ["/api/bands/gig/pack", { bandId, gigId }, [403, "not-a-member"]],
      ["/api/bands/library", { bandId }, [403, "not-a-member"]],
      ["/api/chat/open", { roomId: bandId }, [403, "not-a-member"]],
      ["/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "not Oz's band" }, [403, "not-a-member"]],
      ["/api/guest/open", { code: sam.code }, [403, "pass-claimed"]],
      ["/api/guest/claim", { code: sam.code }, [403, "pass-claimed"]],
    ];
    for (const [path, body, want] of asOz) assert.deepEqual(refusal(await raw(path, body, both)), want, `${path} answers as Oz`);
    const live = ok(await raw("/api/bands/gig/live", {}, both), "gig/live as Oz").gigs as { gigId: string }[];
    assert.ok(!live.some((gig) => gig.gigId === gigId), "Oz's live list has no guest gig");
    assert.ok(!(await socket(both, bandId)).opened, "the socket is Oz's, who is not in the band");
    assert.ok((await socket(both, bandB.bandId)).opened, "and opens Oz's own band room");
  });

  await check(
    "cookie kinds: an edited guest cookie, a session in mls_guest, a guest in mls_session, a wrong version, an unknown guest and an old cookie are all 401",
    async () => {
      const value = cookieOf(samPhone, "mls_guest");
      const [id, version, issued, signature] = value.split(".");
      const kinds: [string, string][] = [
        ["the guest id edited", `mls_guest=${[`guest_${randomBytes(16).toString("base64url")}`, version, issued, signature].join(".")}`],
        ["the version edited", `mls_guest=${[id, Number(version) + 1, issued, signature].join(".")}`],
        ["the issued time edited", `mls_guest=${[id, version, Number(issued) - 1, signature].join(".")}`],
        ["the signature edited", `mls_guest=${[id, version, issued, `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`].join(".")}`], // first char: the last base64url char of 32 bytes carries 2 unused bits
        ["a session's value in mls_guest", `mls_guest=${oz.cookie.slice("mls_session=".length)}`],
        ["a guest's value in mls_session", `mls_session=${value}`],
        ["a signed cookie for a version the guest row doesn't have", `mls_guest=${forgeGuest(id, Number(version) + 1, Date.now())}`],
        [
          "a signed cookie for a guest that was never made",
          `mls_guest=${forgeGuest(`guest_${randomBytes(16).toString("base64url")}`, 1, Date.now())}`,
        ],
        ["a signed cookie past its 8 days", `mls_guest=${forgeGuest(id, Number(version), Date.now() - 8 * DAY_MS - 1000)}`],
      ];
      assert.ok(oz.cookie.startsWith("mls_session="), "Oz holds a session cookie");
      for (const [what, cookie] of kinds) {
        for (const [path, body] of [
          ["/api/bands/gig/open", { bandId, gigId }],
          ["/api/chat/open", { roomId: bandId }],
        ] as const) {
          assert.deepEqual(refusal(await raw(path, body, cookie)), [401, "signed-out"], `${what} on ${path}`);
        }
        assert.ok(!(await socket(cookie, bandId)).opened, `${what} opens no socket`);
      }
      ok(await raw("/api/bands/gig/open", { bandId, gigId }, samCookie()), "the real cookie still opens the gig");
    },
  );

  await check("in-band: a band member opening a pass hears in-band, with or without a guest cookie too, and the pass stays free", async () => {
    ok(await raw("/api/bands/gig/open", { bandId, gigId }, samCookie()), "the guest cookie used below is a live guest's");
    const fresh = await makePass({ name: "Not for Mike" });
    assert.deepEqual(refusal(await mike.call("/api/guest/open", { code: fresh.code })), [403, "in-band"], "Mike opening the code");
    assert.deepEqual(refusal(await mike.call("/api/guest/claim", { code: fresh.code, claimKey: newKey() })), [403, "in-band"], "Mike claiming it");
    assert.deepEqual(
      refusal(await raw("/api/guest/claim", { code: fresh.code, claimKey: newKey() }, `${mike.cookie}; ${samCookie()}`)),
      [403, "in-band"],
      "Mike with a guest cookie too",
    );
    assert.equal((await passOf(fresh.passId)).claimedBy, null, "nobody holds it");
  });

  await check("chat name: a guest's message is stored under the pass name, or Guest when the pass has none", async () => {
    const posted = ok(
      await raw("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "Count me in", fromName: "Terry Bass" }, samCookie()),
      "Sam posts",
    ).message;
    assert.equal(posted.fromName, "Sam on sax", "the pass name, not a name the phone sends");
    const blank = await makePass({ name: "", canSeeChat: true });
    const nameless = await guestClaims(blank.code);
    ok(nameless.reply, "a pass with no name is accepted");
    const plain = ok(
      await raw("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "Hello band" }, `mls_guest=${nameless.value}`),
      "the nameless guest posts",
    ).message;
    assert.equal(plain.fromName, "Guest", "a pass with no name posts as Guest");
    const thread = ok(await terry.call("/api/chat/open", { roomId: bandId }), "Terry reads the band thread").messages as {
      fromId: string;
      fromName: string;
      text: string;
    }[];
    assert.ok(
      thread.some((m) => m.fromId === samGuest && m.fromName === "Sam on sax" && m.text === "Count me in"),
      "the band sees the pass name",
    );
    assert.ok(
      thread.some((m) => m.fromName === "Guest" && m.text === "Hello band"),
      "and Guest",
    );
    ok(await terry.call("/api/chat/send", { roomId: bandId, msgId: newMsgId(), text: "Welcome" }), "Terry answers");
    const seen = ok(await raw("/api/chat/open", { roomId: bandId }, samCookie()), "the guest reads the thread").messages as {
      fromId: string;
      text: string;
    }[];
    assert.ok(
      seen.some((m) => m.fromId === terry.userId && m.text === "Welcome"),
      "the guest reads the band's messages",
    );
  });

  await check("me and backup: a guest cookie alone is 401 on GET /api/me and POST /api/backup", async () => {
    ok(await raw("/api/bands/gig/open", { bandId, gigId }, samCookie()), "the guest cookie used here is a live guest's");
    assert.deepEqual(refusal(await raw("/api/me", undefined, samCookie())), [401, "signed-out"], "GET /api/me");
    assert.deepEqual(refusal(await raw("/api/backup", {}, samCookie())), [401, "signed-out"], "POST /api/backup");
    assert.deepEqual(refusal(await raw("/api/backup", undefined, samCookie())), [401, "signed-out"], "GET /api/backup");
  });

  await check("busy: call 31 of guest/open for one code inside a minute is 429 busy with Retry-After, and another code still answers", async () => {
    const hot = await makePass({ name: "Hot code" });
    const cold = await makePass({ name: "Cold code" });
    const left = 60_000 - (Date.now() % 60_000);
    if (left < 20_000) await settle(left + 200);
    for (let index = 1; index <= 30; index += 1) ok(await new Phone(base).call("/api/guest/open", { code: hot.code }), `call ${index} of guest/open`);
    const over = await raw("/api/guest/open", { code: hot.code }, "");
    assert.deepEqual(refusal(over), [429, "busy"], `call 31 (${js(over.body)})`);
    const retry = Number(over.headers.get("Retry-After"));
    assert.ok(retry >= 1 && retry <= 60, `with Retry-After (${over.headers.get("Retry-After")})`);
    assert.deepEqual(
      refusal(await raw("/api/guest/claim", { code: hot.code, claimKey: newKey() }, "")),
      [429, "busy"],
      "a claim on the same code is busy too",
    );
    ok(await new Phone(base).call("/api/guest/open", { code: cold.code }), "another code still answers");
  });

  /** The 8 allowed routes once the guest's pass no longer runs: each refuses, the gig routes with the pass's own word. */
  const allowedRefuse = async (cookie: string, code: string, word: "pass-revoked" | "pass-ended") => {
    const calls = allowedCalls(code);
    const seen: string[] = [];
    for (const key of GUEST_ALLOWED) {
      const reply = await raw(key.split(" ")[1], calls[key](), cookie);
      if (key === "POST /api/bands/gig/live") {
        if (reply.status !== 200 || reply.body.gigs.some((gig: { gigId: string }) => gig.gigId === gigId))
          seen.push(`${key}: ${reply.status} ${js(reply.body).slice(0, 120)}`);
      } else if (key === "POST /api/bands/gig/open" || key === "POST /api/bands/gig/pack") {
        if (reply.status !== 410 || reply.body.error !== word) seen.push(`${key}: ${reply.status} ${reply.body?.error}`);
      } else if (reply.status < 400) seen.push(`${key}: ${reply.status}`);
    }
    assert.deepEqual(seen, [], `allowed routes that still let the guest in:\n  ${seen.join("\n  ")}`);
    assert.ok(!(await socket(cookie, bandId)).opened, "the band room's socket refuses too");
  };

  /**
   * Setup flip (signin-guest-week): the Worker now ignores an expiresAt an older app sends, and an accepted pass runs
   * 7 days of GUEST_DAY_MS, so "sweep after end" runs on a second Worker with a short GUEST_DAY_MS (a pass accepted
   * there lasts about 4 s), set up with the same band and tonight's gig live. Every assert is unchanged.
   */
  const withShortDay = async (lasts: number, run: () => Promise<void>) => {
    const was = { worker, base, terry, mike, bandA, gigId, bandId };
    const shortState = mkdtempSync(join(tmpdir(), "check-guest-identity-short-"));
    const short = await startApi({ PASSWORD_PEPPER, GUEST_DAY_MS: String(Math.ceil(lasts / 7)) }, shortState);
    try {
      ({ worker, base } = short);
      terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
      mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
      bandA = await bandMade(terry, "The Blue Notes", [mike]);
      gigId = await bandA.plan("Friday at the Elks", [terry.userId, mike.userId]);
      bandId = bandA.bandId;
      const room = await socket(terry.cookie, bandId);
      room.ws.send(js({ kind: "join-gig", gigId }));
      await settle(200);
      const started = phoneCode.startGig({
        gigId,
        order: [bandA.songId],
        leader: terry.userId,
        admin: terry.userId,
        backup: null,
        lineup: [terry.userId, mike.userId],
        route: "auto",
        scrollAlong: false,
        now: Date.now(),
      });
      room.ws.send(js({ kind: "gig-start", state: started, at: Date.now() }));
      await settle(500);
      await run();
    } finally {
      ({ worker, base, terry, mike, bandA, gigId, bandId } = was);
      await short.worker.dispose().catch(() => {});
      rmSync(shortState, { recursive: true, force: true });
    }
  };

  await check("sweep after end: once the pass is past its end the 8 allowed routes refuse (pass-ended) and the rest stay closed", () => withShortDay(4000, async () => {
    const short = await makePass({ name: "Short", canSeeChat: true, canSeeSetlists: true });
    const held = await guestClaims(short.code);
    ok(held.reply, "a guest accepts a pass that ends in seconds");
    const cookie = `mls_guest=${held.value}`;
    ok(await raw("/api/bands/gig/open", { bandId, gigId }, cookie), "the gig opens while the pass runs");
    await settle(Math.max(0, (await passOf(short.passId)).expiresAt - Date.now()) + 300);
    await allowedRefuse(cookie, short.code, "pass-ended");
    await sweepClosed(cookie, short.code);
  }));

  await check("sweep after revoke: once the admin revokes the pass the 8 allowed routes refuse (pass-revoked) and the rest stay closed", async () => {
    ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: sam.passId }), "Terry revokes Sam's pass");
    await allowedRefuse(samCookie(), sam.code, "pass-revoked");
    await sweepClosed(samCookie(), sam.code);
  });
} finally {
  for (const made of sockets) made.ws.close();
  await worker.dispose();
  rmSync(state, { recursive: true, force: true });
}

if (failed > 0) {
  console.log(`check:guest-identity: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-identity: all passed");
