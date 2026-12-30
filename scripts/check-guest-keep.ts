import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import { startApi, TEST_ORIGIN } from "./api-session.ts";
import { PASSWORD_PEPPER, settle } from "./app-page.ts";
import { newSalt, passwordKey } from "../src/password.ts";

/**
 * signin-guest-keep (docs/PLAN-signin-guest.md 3.6, Q2 of Dec 16 2026): a guest who makes an account while their pass
 * is live keeps that gig under the account until the pass's own end, and one who makes it after the 7 days gets nothing
 * back. `POST /api/guest/keep` takes a current session and the guest cookie in one request. The Worker cases run one
 * real Worker with a short `GUEST_DAY_MS`, so "day 3" and "day 8" are seconds away (worker/wrangler.jsonc never sets it),
 * with phones made straight against the API. The seeded loop runs `guestRoom.keep` on an in-memory node:sqlite. The
 * lost-answer case drives src/guest-phone.ts in node with a stand-in localStorage. Paths come from fileURLToPath and
 * path.join (Windows and Linux).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const origin = TEST_ORIGIN;
/** One test day. Seven of them is the whole pass. */
const TEST_DAY_MS = 1500;
const DAY_MS = 24 * 60 * 60 * 1000;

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

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
type Reply = { status: number; body: Json; setCookies: string[] };
const ok = (reply: { status: number; body: Json }, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: { status: number; body: Json }) => [reply.status, reply.body?.error];
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const newKey = () => randomBytes(16).toString("base64url");

/** Bundles worker or phone code for node. `cloudflare:workers` becomes a stub, so worker modules load outside the Worker. */
async function load<T>(contents: string, platform: "node" | "browser" = "node"): Promise<T> {
  const stub: Plugin = {
    name: "cloudflare-stub",
    setup(b) {
      b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: "cloudflare-workers", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class DurableObject {}", loader: "js" }));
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
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-keep-")), "bundle.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

/** A small seeded generator, so a failing random case prints a seed that replays it. */
function seeded(seed: number) {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

/** SqlStorage over an in-memory node:sqlite, enough for the Room's guest and member tables. */
function memorySql() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query: string, ...bindings: unknown[]) {
      const reads = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(query);
      let rows: Record<string, unknown>[] = [];
      if (reads) rows = db.prepare(query).all(...(bindings as never[])) as Record<string, unknown>[];
      else if (bindings.length === 0) db.exec(query);
      else db.prepare(query).run(...(bindings as never[]));
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
    },
  };
  return { db, sql };
}

type PassRow = { pass_id: string; gig_id: string; expires_at: number; revoked: 0 | 1; claimed_by: string | null; claimed_at: number | null };
type WorkerGuest = {
  guestRoom?: { keep?: (band: { sql: unknown; bandId: string }, guestId: string, accountId: string, now: number) => { moved: number; gigIds: string[] } };
};
type WorkerMembers = { createMemberTables: (sql: unknown) => void };
const workerGuest = await load<WorkerGuest>(`export * from "./worker/room-guest.ts";`);
const workerMembers = await load<WorkerMembers>(`export { createMemberTables } from "./worker/room-members.ts";`);

// ---- pure part: the move itself, over many mixes of passes ---------------------------------------------------------

await check("seeded loop: 500 mixes of live, ended and revoked passes over two bands move only the guest's live passes, with the same end", () => {
  const keep = workerGuest.guestRoom?.keep;
  assert.equal(typeof keep, "function", "worker/room-guest.ts guestRoom has keep(band, guestId, accountId, now)");
  const base = Number(process.env.GUEST_KEEP_SEED ?? Date.now() % 100000);
  const guestId = `guest_${"g".repeat(22)}`;
  const otherGuest = `guest_${"o".repeat(22)}`;
  const accountId = "u".repeat(26);
  for (let index = 0; index < 500; index += 1) {
    const seed = base + index;
    const next = seeded(seed);
    const now = Date.UTC(2026, 11, 10) + Math.floor(next() * 10 * DAY_MS);
    const bands = ["band_A", "band_B"].map((bandId) => {
      const { db, sql } = memorySql();
      workerMembers.createMemberTables(sql);
      sql.exec(`CREATE TABLE gigs (gig_id TEXT PRIMARY KEY, name TEXT, status TEXT, date TEXT)`);
      sql.exec(`INSERT INTO meta (id, kind, name, created_by, created_at) VALUES (1, 'band', ?, 'admin', 0)`, bandId);
      const member = next() < 0.15;
      if (member) sql.exec(`INSERT INTO members (user_id, role, state, joined_at, changed_at, display_name) VALUES (?, 'member', 'active', 0, 0, 'New')`, accountId);
      const gigs = ["gig_1", "gig_2", "gig_3"].map((gigId) => {
        const status = next() < 0.3 ? "ended" : next() < 0.5 ? "live" : "planned";
        sql.exec(`INSERT INTO gigs (gig_id, name, status, date) VALUES (?, 'Gig', ?, '2026-12-10')`, gigId, status);
        return { gigId, status };
      });
      const passes = Array.from({ length: 1 + Math.floor(next() * 6) }, (_, at) => {
        const gig = gigs[Math.floor(next() * gigs.length)];
        const holder = next() < 0.7 ? guestId : next() < 0.5 ? otherGuest : null;
        const old = holder !== null && next() < 0.15;
        const claimedAt = holder === null || old ? null : now - Math.floor(next() * 10 * DAY_MS);
        const expires = claimedAt !== null ? claimedAt + 7 * DAY_MS : now + Math.floor((next() - 0.4) * 5 * DAY_MS);
        const row: PassRow = { pass_id: `pass_${bandId}_${at}`, gig_id: gig.gigId, expires_at: expires, revoked: next() < 0.15 ? 1 : 0, claimed_by: holder, claimed_at: claimedAt };
        sql.exec(
          `INSERT INTO guest_passes (pass_id, gig_id, name, created_by, expires_at, revoked, code_id, claimed_by, can_see_chat, can_see_setlists, claim_key, claimed_at) VALUES (?, ?, 'G', 'admin', ?, ?, 'c', ?, 0, 0, NULL, ?)`,
          row.pass_id,
          row.gig_id,
          row.expires_at,
          row.revoked,
          row.claimed_by,
          row.claimed_at,
        );
        // Written here from the rule, not from stateOf: live is not revoked, before its end, and (for a pass with no claimed_at) its gig not ended.
        const live = !row.revoked && row.expires_at > now && (row.claimed_at !== null || gig.status !== "ended");
        return { row, moves: holder === guestId && live && !member };
      });
      return { bandId, db, sql, passes };
    });
    for (const band of bands) {
      const answer = keep!({ sql: band.sql, bandId: band.bandId }, guestId, accountId, now);
      const after = band.db.prepare(`SELECT pass_id, gig_id, expires_at, revoked, claimed_by, claimed_at FROM guest_passes ORDER BY pass_id`).all() as PassRow[];
      const wantMoved = band.passes.filter((pass) => pass.moves).length;
      const problem = (what: string) => new Error(`seed ${seed} (GUEST_KEEP_SEED=${base}, case ${index}, ${band.bandId}): ${what} ${js({ before: band.passes, after, answer, now })}`);
      if (answer.moved !== wantMoved) throw problem(`moved ${answer.moved}, want ${wantMoved}`);
      for (const pass of band.passes) {
        const now_ = after.find((row) => row.pass_id === pass.row.pass_id)!;
        const wantHolder = pass.moves ? accountId : pass.row.claimed_by;
        if (now_.claimed_by !== wantHolder) throw problem(`${pass.row.pass_id} is held by ${now_.claimed_by}, want ${wantHolder}`);
        if (now_.expires_at !== pass.row.expires_at || now_.claimed_at !== pass.row.claimed_at || now_.revoked !== pass.row.revoked) throw problem(`${pass.row.pass_id} changed beyond its holder`);
      }
      const wantGigs = [...new Set(band.passes.filter((pass) => pass.moves).map((pass) => pass.row.gig_id))].sort();
      if (js([...answer.gigIds].sort()) !== js(wantGigs)) throw problem(`gigIds ${js(answer.gigIds)}, want ${js(wantGigs)}`);
      const again = keep!({ sql: band.sql, bandId: band.bandId }, guestId, accountId, now);
      if (again.moved !== 0) throw problem(`a second keep moved ${again.moved}`);
    }
  }
});

// ---- Worker part: one real Worker with a short day -------------------------------------------------------------------

const state = mkdtempSync(join(tmpdir(), "check-guest-keep-state-"));
const { worker, base } = await startApi({ PASSWORD_PEPPER, GUEST_DAY_MS: String(TEST_DAY_MS) }, state);

/** A phone's cookie jar: it can hold a session and a guest cookie at once, as a guest phone that just made an account does. */
type Jar = { session: string; guest: string; name: string; userId: string };
const newJar = (): Jar => ({ session: "", guest: "", name: "", userId: "" });
const cookieOf = (jar: Jar | null) => (jar ? [jar.session && `mls_session=${jar.session}`, jar.guest && `mls_guest=${jar.guest}`].filter(Boolean).join("; ") : "");
const guestIdOf = (jar: Jar) => jar.guest.split(".")[0];

/** One call with exactly the jar's cookies. Each Set-Cookie the answer carries is kept in the jar, a cleared one empties it. */
async function post(jar: Jar | null, path: string, body: Json = {}, cookie = cookieOf(jar)): Promise<Reply> {
  const response = await fetch(new URL(path, base), {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  const setCookies = response.headers.getSetCookie();
  if (jar) {
    for (const line of setCookies) {
      const [pair] = line.split(";");
      const at = pair.indexOf("=");
      const [name, value] = [pair.slice(0, at), pair.slice(at + 1)];
      if (name === "mls_session") jar.session = value;
      if (name === "mls_guest") jar.guest = value;
    }
  }
  return { status: response.status, body: await response.json().catch(() => null), setCookies };
}

/** Rows of `table` across every saved database of the running Worker. */
function countRows(table: string, where = "1", ...args: string[]): number {
  let count = 0;
  for (const file of (readdirSync(state, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(state, file), { readOnly: true });
    try {
      if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table)) continue;
      count += (db.prepare(`SELECT count(*) AS n FROM "${table}" WHERE ${where}`).get(...args) as { n: number }).n;
    } finally {
      db.close();
    }
  }
  return count;
}

/** Makes an account on `jar`'s phone with a password, keeping any guest cookie it already holds. */
async function signUp(jar: Jar, name: string) {
  const salt = newSalt();
  const handle = `${name.toLowerCase().replace(/[^a-z]/g, "")}${randomBytes(3).toString("hex")}`;
  const made = ok(await post(jar, "/api/auth/password/create", { name, handle, salt, key: await passwordKey("violet tram 42 lantern", salt) }), `${name} signs up`);
  jar.name = name;
  jar.userId = made.account.userId;
  assert.ok(jar.session, `${name}'s phone holds a session`);
  return jar;
}

const until = async (at: number) => {
  while (Date.now() < at) await settle(Math.min(250, Math.max(1, at - Date.now())));
};

try {
  const ada = await signUp(newJar(), "Ada Bass");
  const mo = await signUp(newJar(), "Mo Keys");
  const bandId = ok(await post(ada, "/api/bands/create", { name: "The Blue Notes" }), "Ada makes a band").bandId as string;
  const invite = ok(await post(ada, "/api/codes", { kind: "band", bandId }), "a band invite").code as string;
  ok(await post(mo, "/api/bands/join", { code: invite }), "Mo joins");
  const song = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")).songs[0];
  delete song.id;
  const songId = ok(await post(ada, "/api/bands/library/share-song", { bandId, song: { ...song, title: "Keep Opener" }, choice: "public", localId: null }), "a chart").songId;
  const setlistId = ok(await post(ada, "/api/bands/library/share-setlist", { bandId, name: "Keep set", songIds: [songId], tags: [], choice: "public", localId: null }), "a setlist").setlistId;
  const today = new Date(Date.now() - 12 * 3_600_000).toISOString().slice(0, 10);
  const plan = async (name: string) =>
    ok(await post(ada, "/api/bands/gig/plan", { bandId, setlistId, name, date: today, lineup: [ada.userId, mo.userId], leader: ada.userId }), `Ada plans ${name}`).gig.gigId as string;
  const makePass = async (gigId: string, name: string, switches = true) =>
    ok(await post(ada, "/api/bands/guests/create", { bandId, gigId, passId: newPassId(), name, canSeeChat: switches, canSeeSetlists: switches }), `a pass for ${name}`) as { pass: Json; code: string };
  const passOf = async (passId: string, gigId: string) =>
    (ok(await post(ada, "/api/bands/guests/list", { bandId, gigId }), "Ada lists the passes").passes as Json[]).find((pass) => pass.passId === passId);
  /** A phone with no account accepts the pass and becomes a guest. */
  const guestAccepts = async (code: string) => {
    const phone = newJar();
    ok(await post(phone, "/api/guest/claim", { code, claimKey: newKey() }), "a phone with no account accepts the pass");
    assert.match(phone.guest, /^guest_/, "and holds a guest cookie");
    return phone;
  };
  const keep = (jar: Jar, cookie?: string) => post(jar, "/api/guest/keep", {}, cookie);

  await check("inside the seven days: on day 3 the guest makes an account and keeps the gig, its pack, chat and setlists under it, to the same end", async () => {
    const gigId = await plan("Friday at the Elks");
    const made = await makePass(gigId, "Sam on sax");
    const sam = await guestAccepts(made.code);
    const guestId = guestIdOf(sam);
    const before = await passOf(made.pass.passId, gigId);
    assert.equal(before.claimedBy, guestId, "the guest phone holds the pass");
    await until(before.claimedAt + 3 * TEST_DAY_MS);
    assert.equal(countRows("guests", "guest_id = ?", guestId), 1, "the guests row is there before");
    await signUp(sam, "Sam Rivera");
    const oldGuest = sam.guest;
    const kept = await keep(sam);
    assert.deepEqual(ok(kept, "keep on day 3"), { moved: 1 }, "one pass moves");
    assert.ok(kept.setCookies.some((line) => /^mls_guest=;.*Max-Age=0/.test(line)), `the guest cookie is cleared (${js(kept.setCookies)})`);
    assert.equal(sam.guest, "", "the phone holds no guest cookie now");
    const after = await passOf(made.pass.passId, gigId);
    assert.equal(after.claimedBy, sam.userId, "the pass is the account's");
    assert.equal(after.claimedName, "Sam Rivera", "the admin's Guests panel shows the account's name");
    assert.equal(after.expiresAt, before.expiresAt, "the end is the same millisecond");
    assert.equal(after.claimedAt, before.claimedAt, "and claimedAt is unchanged");
    assert.equal(countRows("guests", "guest_id = ?", guestId), 0, "the guests row is gone");
    assert.equal(countRows("guest_gigs", "user_id = ?", guestId), 0, "and the guest's index rows");
    assert.equal(countRows("guest_gigs", "user_id = ? AND gig_id = ?", sam.userId, gigId), 1, "the gig is indexed under the account");
    assert.equal(ok(await post(sam, "/api/bands/gig/open", { bandId, gigId }), "the gig opens under the account").gig.gigId, gigId);
    const pack = ok(await post(sam, "/api/bands/gig/pack", { bandId, gigId }), "the pack");
    assert.equal(pack.expiresAt, before.expiresAt, "the pack carries the same end");
    ok(await post(sam, "/api/chat/open", { roomId: bandId }), "the band chat (switch on)");
    ok(await post(sam, "/api/bands/library", { bandId }), "the setlists (switch on)");
    ok(await post(ada, "/api/bands/gig/end", { bandId, gigId }), "Ada ends the gig");
    const live = ok(await post(sam, "/api/bands/gig/live", {}), "gig/live as the account").gigs as Json[];
    assert.deepEqual(live.map((gig) => gig.gigId), [gigId], "gig/live lists the kept gig");
    assert.deepEqual(refusal(await post(null, "/api/bands/gig/open", { bandId, gigId }, `mls_guest=${oldGuest}`)), [401, "signed-out"], "the old guest cookie alone opens nothing now");
  });

  await check("after the seven days: on day 8 the guest makes an account, keep answers { moved: 0 }, every gig route refuses and gig/live lists nothing", async () => {
    const gigId = await plan("Day eight gig");
    const made = await makePass(gigId, "Kit");
    const kit = await guestAccepts(made.code);
    const guestId = guestIdOf(kit);
    const before = await passOf(made.pass.passId, gigId);
    await until(before.claimedAt + 8 * TEST_DAY_MS);
    assert.deepEqual(refusal(await post(kit, "/api/bands/gig/open", { bandId, gigId })), [410, "pass-ended"], "the guest's pass has ended");
    ok(await post(ada, "/api/bands/gig/end", { bandId, gigId }), "Ada ends the gig, so gig/live would list it for a holder");
    await signUp(kit, "Kit Lane");
    assert.deepEqual(ok(await keep(kit), "keep on day 8"), { moved: 0 }, "nothing moves");
    const after = await passOf(made.pass.passId, gigId);
    assert.equal(after.claimedBy, guestId, "the ended pass stays with the guest id");
    assert.equal(after.expiresAt, before.expiresAt, "with its end unchanged");
    for (const path of ["/api/bands/gig/open", "/api/bands/gig/pack"]) {
      const reply = await post(kit, path, { bandId, gigId });
      assert.ok(reply.status >= 400, `${path} refuses the account (${js(reply.body)})`);
    }
    assert.deepEqual(ok(await post(kit, "/api/bands/gig/live", {}), "gig/live as the account").gigs, [], "gig/live lists nothing");
    assert.equal(countRows("guest_gigs", "user_id = ?", kit.userId), 0, "nothing is indexed under the account");
    assert.equal(countRows("guests", "guest_id = ?", guestId), 0, "the guests row is gone");
  });

  await check("not moved: a pass revoked on day 3, and a pass whose guest's new account is already in the band", async () => {
    const gigId = await plan("Revoked gig");
    const made = await makePass(gigId, "Rae");
    const rae = await guestAccepts(made.code);
    const raeGuest = guestIdOf(rae);
    const before = await passOf(made.pass.passId, gigId);
    await until(before.claimedAt + 3 * TEST_DAY_MS);
    ok(await post(ada, "/api/bands/guests/revoke", { bandId, passId: made.pass.passId }), "Ada revokes on day 3");
    await signUp(rae, "Rae Moss");
    assert.deepEqual(ok(await keep(rae), "keep after revoke"), { moved: 0 }, "the revoked pass does not move");
    assert.equal((await passOf(made.pass.passId, gigId)).claimedBy, raeGuest, "it stays with the guest id");
    assert.deepEqual(refusal(await post(rae, "/api/bands/gig/open", { bandId, gigId })), [403, "not-a-member"], "and the account opens nothing");

    const memberGig = await plan("Member gig");
    const pass = await makePass(memberGig, "Wes");
    const wes = await guestAccepts(pass.code);
    const wesGuest = guestIdOf(wes);
    await signUp(wes, "Wes Hart");
    ok(await post(wes, "/api/bands/join", { code: invite }), "Wes's new account joins the band");
    const asMember = ok(await post(wes, "/api/bands/gig/open", { bandId, gigId: memberGig }), "Wes opens the gig as a member");
    assert.deepEqual(ok(await keep(wes), "keep as a member"), { moved: 0 }, "a member takes no pass");
    assert.equal((await passOf(pass.pass.passId, memberGig)).claimedBy, wesGuest, "the pass is left as it is");
    assert.equal(countRows("guest_gigs", "user_id = ?", wes.userId), 0, "no guest index row for the member");
    const still = ok(await post(wes, "/api/bands/gig/open", { bandId, gigId: memberGig }), "Wes still opens the gig as a member");
    assert.equal(js(still.guest ?? null), js(asMember.guest ?? null), "the member's own access is unchanged");
    ok(await post(wes, "/api/bands/library", { bandId }), "and the band library");
  });

  await check("proof: a session with no guest cookie, a guest cookie that fails its signature, or a guest cookie with no session moves nothing", async () => {
    const gigId = await plan("Proof gig");
    const made = await makePass(gigId, "Noa");
    const noa = await guestAccepts(made.code);
    const guestId = guestIdOf(noa);
    const guestCookie = noa.guest;
    await signUp(noa, "Noa Park");
    const sessionOnly = `mls_session=${noa.session}`;
    const forged = `${sessionOnly}; mls_guest=${guestCookie.slice(0, -2)}${guestCookie.endsWith("AA") ? "BB" : "AA"}`;
    const guestOnly = `mls_guest=${guestCookie}`;
    assert.deepEqual(refusal(await keep(newJar(), sessionOnly)), [400, "bad-request"], "a session with no guest cookie");
    assert.deepEqual(refusal(await keep(newJar(), forged)), [400, "bad-request"], "a guest cookie that fails its signature");
    assert.deepEqual(refusal(await keep(newJar(), guestOnly)), [401, "signed-out"], "a guest cookie with no session");
    assert.deepEqual(refusal(await keep(newJar(), "")), [401, "signed-out"], "neither");
    const before = await passOf(made.pass.passId, gigId);
    assert.equal(before.claimedBy, guestId, "nothing moved");
    assert.equal(countRows("guests", "guest_id = ?", guestId), 1, "and the guest is still there");
    ok(await post(null, "/api/bands/gig/open", { bandId, gigId }, guestOnly), "the guest cookie still opens the gig");
    assert.deepEqual(ok(await keep(noa), "both cookies in one request"), { moved: 1 }, "both cookies together move the pass");
    assert.equal((await passOf(made.pass.passId, gigId)).claimedBy, noa.userId, "to the account");
  });

  await check("twice: called twice in a row, and at once from two tabs, makes one move and no error", async () => {
    const gigId = await plan("Twice gig");
    const made = await makePass(gigId, "Ivy");
    const ivy = await guestAccepts(made.code);
    await signUp(ivy, "Ivy Cole");
    const both = cookieOf(ivy);
    assert.deepEqual(ok(await keep(newJar(), both), "the first keep"), { moved: 1 }, "the first call moves the pass");
    assert.deepEqual(ok(await keep(newJar(), both), "the same call again"), { moved: 0 }, "the second moves nothing, with no error");
    assert.equal((await passOf(made.pass.passId, gigId)).claimedBy, ivy.userId, "the account holds the pass");

    const tabsGig = await plan("Two tabs gig");
    const tabsPass = await makePass(tabsGig, "Lu");
    const lu = await guestAccepts(tabsPass.code);
    await signUp(lu, "Lu Gray");
    const cookie = cookieOf(lu);
    const answers = await Promise.all([keep(newJar(), cookie), keep(newJar(), cookie)]);
    assert.deepEqual(answers.map((answer) => answer.status), [200, 200], `both tabs are answered 200 (${js(answers.map((answer) => answer.body))})`);
    assert.equal(answers.reduce((sum, answer) => sum + answer.body.moved, 0), 1, "one move between them");
    assert.equal((await passOf(tabsPass.pass.passId, tabsGig)).claimedBy, lu.userId, "the account holds the pass");
    assert.equal(countRows("guest_gigs", "user_id = ? AND gig_id = ?", lu.userId, tabsGig), 1, "indexed once under the account");
  });

  await check("lost answer: the phone's keep is answered but the answer is lost; at most 3 tries this launch, and the next launch ends with the key removed and the gig under the account", async () => {
    const wiring = readFileSync(join(root, "src", "guest-phone.ts"), "utf8");
    const hook = wiring.slice(wiring.indexOf("export function useGuestPhone"));
    assert.ok(/keepGuestPasses\(/.test(hook), "useGuestPhone calls keepGuestPasses once an account is on the phone");
    assert.ok(!readFileSync(join(root, "src", "App.tsx"), "utf8").includes("keepGuestPasses"), "App.tsx is not touched for it");

    const gigId = await plan("Lost answer gig");
    const made = await makePass(gigId, "Bo");
    const bo = await guestAccepts(made.code);
    const before = await passOf(made.pass.passId, gigId);
    await signUp(bo, "Bo Lake");
    const store = new Map<string, string>();
    (globalThis as Json).localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, String(value)),
      removeItem: (key: string) => void store.delete(key),
    };
    const held = { bandId, gigId, bandName: "The Blue Notes", gigName: "Lost answer gig", acceptedAt: before.claimedAt, expiresAt: before.expiresAt, dismissed: [] };
    store.set("leadSheetsGuest", js({ guestId: guestIdOf(bo), claimKey: newKey(), passes: [held] }));
    type PhoneModule = { keepGuestPasses?: (send?: (input: string, init: RequestInit) => Promise<Response>) => Promise<boolean> };
    /** The phone's own fetch: the jar's cookies go with it, and what it sets comes back into the jar. */
    const phoneFetch = async (input: string, init: RequestInit) => {
      const response = await fetch(new URL(input, base), { ...init, headers: { ...(init.headers as Record<string, string>), origin, cookie: cookieOf(bo) } });
      for (const line of response.headers.getSetCookie()) if (line.startsWith("mls_guest=")) bo.guest = line.split(";")[0].slice("mls_guest=".length);
      return response;
    };
    let sent = 0;
    const launch1 = await load<PhoneModule>(`export * from "./src/guest-phone.ts";`, "browser");
    assert.equal(typeof launch1.keepGuestPasses, "function", "src/guest-phone.ts exports keepGuestPasses");
    const lost = async (input: string, init: RequestInit) => {
      sent += 1;
      await fetch(new URL(input, base), { ...init, headers: { ...(init.headers as Record<string, string>), origin, cookie: cookieOf(bo) } });
      throw new TypeError("the answer was lost");
    };
    assert.equal(await launch1.keepGuestPasses!(lost), false, "no answer this launch");
    assert.equal(sent, 3, "3 tries this launch, no more");
    assert.equal(await launch1.keepGuestPasses!(lost), false, "and none after the cap");
    assert.equal(sent, 3, "the cap holds for the launch");
    assert.ok(store.has("leadSheetsGuest"), "the key stays for the next launch");
    assert.equal((await passOf(made.pass.passId, gigId)).claimedBy, bo.userId, "the server already moved the pass");

    const launch2 = await load<PhoneModule>(`export * from "./src/guest-phone.ts";`, "browser");
    assert.equal(await launch2.keepGuestPasses!(phoneFetch), true, "the next launch is answered");
    assert.ok(!store.has("leadSheetsGuest"), "and the key is removed");
    assert.equal(bo.guest, "", "the guest cookie is cleared");
    ok(await post(bo, "/api/bands/gig/open", { bandId, gigId }), "the gig opens under the account");
    assert.equal(await launch2.keepGuestPasses!(phoneFetch), false, "with no key left, nothing is sent again");
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL check:guest-keep could not finish: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await worker.dispose().catch(() => {});
}

if (failed > 0) {
  console.log(`check:guest-keep: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-keep passed");
