import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import { startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * signin-guest-week (docs/PLAN-signin-guest.md 3.5; Terry decisions 3 and 7, Q1 and Q10): every guest pass runs a flat
 * 7 days from the moment it is accepted, even if its gig ends sooner, and the admin no longer picks a length. An invite
 * nobody accepted stays open until the end of its gig's date in UTC-12, and never once its gig has ended. A pass
 * accepted before `claimed_at` was kept keeps its stored end and still ends with its gig. The Worker runs with a short
 * `GUEST_DAY_MS`, so "day 6" is seconds away; worker/wrangler.jsonc never sets it. The old-pass case stops the Worker,
 * writes a row straight into the Room's saved table and starts it again on the same state. The panel case drives the
 * built app in headless Chrome (`CHROME` names the browser). Paths come from fileURLToPath and path.join (Windows and Linux).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** One test day. Seven of them is the whole pass, so the timed cases take seconds. */
const TEST_DAY_MS = 2000;
const WEEK_LINE = "A guest gets 7 days from when they accept.";
const INVITE_LINE = "An invite stays open until the gig.";
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];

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
type Reply = { status: number; body: Json };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const refusal = (reply: Reply) => [reply.status, reply.body?.error];
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
/** A `YYYY-MM-DD` day moved by whole calendar days. */
const dayPlus = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** Today on a clock in `zone`. */
const todayIn = (zone: string, at = Date.now()) => new Date(at).toLocaleDateString("en-CA", { timeZone: zone });
/** The end of the gig's date on the latest clock any phone can be on (UTC-12): its UTC day start + 36 hours. */
const inviteDeadline = (date: string) => Date.parse(`${date}T00:00:00Z`) + 36 * HOUR_MS;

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
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-week-")), "bundle.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

type PassState = "live" | "revoked" | "ended";
type StateRow = { revoked: 0 | 1; expires_at: number; claimed_at: number | null };
type WorkerGuest = {
  stateOf?: (row: StateRow, gigStatus: string | undefined, now: number) => PassState;
  inviteEnd?: (gigDate: string) => number;
  guestDayMs?: (value: string | undefined) => number;
  PASS_DAYS?: number;
};
const workerGuest = await load<WorkerGuest>(`export * from "./worker/room-guest.ts";`);
const phone = await load<Record<string, unknown>>(`export * from "./src/guest-pass.tsx";`, "browser");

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

// ---- pure part: the config, the phone and the rule itself --------------------------------------------------------

await check("config: no block of worker/wrangler.jsonc sets GUEST_DAY_MS, and unset means 24 hours", () => {
  const config = readFileSync(join(root, "worker", "wrangler.jsonc"), "utf8");
  assert.ok(!config.includes("GUEST_DAY_MS"), "worker/wrangler.jsonc names GUEST_DAY_MS, so a short day could reach Live");
  assert.ok(readFileSync(join(root, "worker", "index.ts"), "utf8").includes("GUEST_DAY_MS?: string"), "worker/index.ts Env declares GUEST_DAY_MS");
  assert.equal(typeof workerGuest.guestDayMs, "function", "worker/room-guest.ts exports guestDayMs");
  assert.equal(workerGuest.guestDayMs!(undefined), DAY_MS, "unset is 24 hours");
  assert.equal(workerGuest.guestDayMs!(""), DAY_MS, "empty is 24 hours");
  assert.equal(workerGuest.guestDayMs!(String(TEST_DAY_MS)), TEST_DAY_MS, "a check's short day is read");
  assert.equal(workerGuest.PASS_DAYS, 7, "a pass lasts 7 days");
});

await check("no picker: the phone has no pass length to pick and says a guest gets 7 days", () => {
  for (const gone of ["passEnds", "lastPickDay"]) assert.ok(!(gone in phone), `src/guest-pass.tsx no longer exports ${gone}`);
  const source = readFileSync(join(root, "src", "guest-pass.tsx"), "utf8");
  for (const gone of ["Tonight only", "One week", "Pick a date", "Last day", "pass-too-long", "PassLength", "expiresAt: ends"])
    assert.ok(!source.includes(gone), `src/guest-pass.tsx still has ${js(gone)}`);
  assert.equal(phone.WEEK_LINE, WEEK_LINE, "the 7-day line");
  assert.equal(phone.INVITE_LINE, INVITE_LINE, "the invite line");
  assert.equal(phone.ACCEPTED, "Accepted");
  assert.equal(phone.NOT_ACCEPTED, "Not accepted yet");
  const refusals = readFileSync(join(root, "worker", "refused.ts"), "utf8");
  assert.ok(!refusals.includes("pass-too-long"), "the pass-too-long refusal is gone");
});

await check("seeded loop: 500 passes with random claim and gig end times follow the real stateOf rule", () => {
  assert.equal(typeof workerGuest.stateOf, "function", "worker/room-guest.ts exports stateOf(row, gigStatus, now)");
  const stateOf = workerGuest.stateOf!;
  const base = Number(process.env.GUEST_WEEK_SEED ?? Date.now() % 100000);
  const week = 7 * DAY_MS;
  for (let index = 0; index < 500; index += 1) {
    const seed = base + index;
    const next = seeded(seed);
    const madeAt = Date.UTC(2026, 11, 1) + Math.floor(next() * 30 * DAY_MS);
    const claimedAt = madeAt + Math.floor(next() * 3 * DAY_MS);
    const gigEndsAt = madeAt + Math.floor(next() * 12 * DAY_MS);
    const now = madeAt + Math.floor(next() * 14 * DAY_MS);
    const revoked = next() < 0.15 ? 1 : 0;
    const old = next() < 0.2;
    const storedEnd = madeAt + Math.floor(next() * 20 * DAY_MS);
    const gigStatus = now >= gigEndsAt ? "ended" : next() < 0.5 ? "live" : "planned";
    const row: StateRow = old ? { revoked, expires_at: storedEnd, claimed_at: null } : { revoked, expires_at: claimedAt + week, claimed_at: claimedAt };
    const want: PassState = revoked ? "revoked" : old ? (storedEnd <= now || gigStatus === "ended" ? "ended" : "live") : now >= claimedAt + week ? "ended" : "live";
    const got = stateOf(row, gigStatus, now);
    if (got !== want) throw new Error(`seed ${seed} (GUEST_WEEK_SEED=${base}, case ${index}): ${js({ row, gigStatus, now })} is ${got}, want ${want}`);
  }
});

// ---- Worker part: one real Worker with a short day, phones made straight against the API -------------------------

let apiBase = "";
const chrome = process.env.CHROME ?? "/usr/bin/google-chrome";
const opened = existsSync(chrome) ? openSite(root, "check-guest-week", () => apiBase) : Promise.reject(new Error(`no browser at ${chrome} (set CHROME)`));
const site: Site | null = await opened.catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  failed += 1;
  return null;
});
const origin = site ? site.origin.replace("127.0.0.1", "localhost") : TEST_ORIGIN;
const vars = { APP_ORIGIN: origin, RP_ID: site ? "localhost" : "app.test", PASSWORD_PEPPER, GUEST_DAY_MS: String(TEST_DAY_MS) };
const state = mkdtempSync(join(tmpdir(), "check-guest-week-state-"));
let { worker, base } = await startApi(vars, state);
apiBase = base;

type Who = { cookie: string; userId: string; name: string };
/** One call as `who`, always to the Worker running now, so the phones outlive a restart. */
async function post(who: Who | null, path: string, body: Json): Promise<Reply> {
  const response = await fetch(new URL(path, base), {
    method: "POST",
    headers: { "content-type": "application/json", origin, ...(who?.cookie ? { cookie: who.cookie } : {}) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

/** The Room's saved database that holds `passId`. */
function roomDbWith(passId: string): string {
  for (const file of (readdirSync(state, { recursive: true }) as string[]).filter((name) => name.endsWith(".sqlite"))) {
    const db = new DatabaseSync(join(state, file), { readOnly: true });
    try {
      if (!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'guest_passes'`).get()) continue;
      if (db.prepare(`SELECT 1 FROM guest_passes WHERE pass_id = ?`).get(passId)) return join(state, file);
    } finally {
      db.close();
    }
  }
  throw new Error(`no saved room holds ${passId}`);
}

try {
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const guests = await Promise.all(
    ["Sam Rivera", "Kit Lane", "Noa Park", "Rae Moss", "Ivy Cole", "Wes Hart"].map((name) => passwordPlayer(base, origin, name, name.toLowerCase().replace(" ", ""))),
  );
  const [sam, kit, noa, rae, ivy, wes] = guests;
  const bandId = ok(await post(terry, "/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
  const invite = ok(await post(terry, "/api/codes", { kind: "band", bandId }), "a band invite").code as string;
  ok(await post(mike, "/api/bands/join", { code: invite }), "Mike joins");
  const song = JSON.parse(readFileSync(join(root, "data", "library.json"), "utf8")).songs[0];
  delete song.id;
  const songId = ok(await post(terry, "/api/bands/library/share-song", { bandId, song: { ...song, title: "Week Opener" }, choice: "public", localId: null }), "a chart").songId;
  const setlistId = ok(await post(terry, "/api/bands/library/share-setlist", { bandId, name: "Week set", songIds: [songId], tags: [], choice: "public", localId: null }), "a setlist").setlistId;
  const plan = async (name: string, date: string) =>
    ok(await post(terry, "/api/bands/gig/plan", { bandId, setlistId, name, date, lineup: [terry.userId, mike.userId], leader: terry.userId }), `Terry plans ${name}`).gig.gigId as string;
  /** Today on the clock furthest behind, so the gig's date is today for every phone. */
  const today = todayIn("Etc/GMT+12");
  const gigDate = async (gigId: string) => (ok(await post(terry, "/api/bands/gig/open", { bandId, gigId }), "the gig").gig.date as string);

  type PassFields = { name?: string; gig: string; canSeeChat?: boolean; canSeeSetlists?: boolean; expiresAt?: number };
  /** Makes a pass the way today's phone does: no `expiresAt`, unless a case sends one the way an older app did. */
  const makePass = async (fields: PassFields, who: Who = terry) => {
    const sent: Json = { bandId, gigId: fields.gig, passId: newPassId(), name: fields.name ?? "", canSeeChat: fields.canSeeChat ?? false, canSeeSetlists: fields.canSeeSetlists ?? false };
    if (fields.expiresAt !== undefined) sent.expiresAt = fields.expiresAt;
    return post(who, "/api/bands/guests/create", sent);
  };
  const passOf = async (passId: string, gig: string) =>
    (ok(await post(terry, "/api/bands/guests/list", { bandId, gigId: gig }), "Terry lists the passes").passes as Json[]).find((pass) => pass.passId === passId);
  /** Waits until `at` on the real clock. */
  const until = async (at: number) => {
    while (Date.now() < at) await settle(Math.min(250, Math.max(1, at - Date.now())));
  };
  const opensGig = async (who: Who, gigId: string) => post(who, "/api/bands/gig/open", { bandId, gigId });

  const tonight = await plan("Friday at the Elks", today);

  await check("seven days from accepting: the end is exactly 7 days of GUEST_DAY_MS after the claim, whatever expiresAt the admin's phone sent", async () => {
    const made = ok(await makePass({ name: "Sam on sax", gig: tonight, expiresAt: Date.now() + 1000 }), "a pass sent with a one-second end");
    assert.equal(made.pass.expiresAt, inviteDeadline(today), "until accepted, the pass ends with the invite deadline, not the sent end");
    const before = Date.now();
    const claimed = ok(await post(sam, "/api/guest/claim", { code: made.code }), "Sam accepts");
    const after = Date.now();
    const pass = await passOf(made.pass.passId, tonight);
    assert.equal(typeof pass.claimedAt, "number", `the pass keeps when it was accepted (${js(pass)})`);
    assert.ok(pass.claimedAt >= before && pass.claimedAt <= after, `claimedAt ${pass.claimedAt} is the claim's own time [${before}, ${after}]`);
    assert.equal(pass.expiresAt, pass.claimedAt + 7 * TEST_DAY_MS, "the end is 7 days after the claim");
    assert.ok(pass.expiresAt >= before + 7 * TEST_DAY_MS, "not before 7 days from the request");
    assert.ok(pass.expiresAt <= after + 7 * TEST_DAY_MS, "not after 7 days plus the request time");
    assert.equal(claimed.expiresAt, pass.expiresAt, "the claim's answer says the new end");
    const again = ok(await post(sam, "/api/guest/claim", { code: made.code }), "Sam's phone sends the claim again");
    assert.equal(again.expiresAt, pass.expiresAt, "a repeated claim does not restart the 7 days");
    assert.equal((await passOf(made.pass.passId, tonight)).claimedAt, pass.claimedAt, "and does not move claimedAt");
    const pack = ok(await post(sam, "/api/bands/gig/pack", { bandId, gigId: tonight }), "Sam's pack");
    assert.equal(pack.expiresAt, pass.expiresAt, "the pack carries the 7-day end");
  });

  await check("invite today: an invite for a gig dated today is still open at 23:00 in UTC-10", async () => {
    const hawaiiToday = todayIn("Pacific/Honolulu");
    const gig = await plan("Luau tonight", hawaiiToday);
    const made = ok(await makePass({ name: "Hula", gig }), "an invite for tonight's gig in Hawaii");
    const late = Date.parse(`${hawaiiToday}T23:00:00-10:00`);
    assert.equal(made.pass.expiresAt, inviteDeadline(hawaiiToday), "the invite stays open to the end of its date in UTC-12");
    assert.ok(made.pass.expiresAt > late, `still open at 23:00 in UTC-10 (${new Date(made.pass.expiresAt).toISOString()} > ${new Date(late).toISOString()})`);
    assert.equal(made.expiresAt, made.pass.expiresAt + 7 * TEST_DAY_MS, "its link lasts until the invite closes + 7 days of GUEST_DAY_MS (Terry, Dec 17 2026, Q1 option 2)");
    assert.equal(typeof workerGuest.stateOf, "function", "worker/room-guest.ts exports stateOf");
    assert.equal(workerGuest.stateOf!({ revoked: 0, expires_at: made.pass.expiresAt, claimed_at: null }, "planned", late), "live", "the rule says live at 23:00 UTC-10");
    ok(await post(kit, "/api/guest/open", { code: made.code }), "the invite opens now");
  });

  await check("gig ends first: the gig ends on day 1, the guest still opens the gig, its pack, the chat and setlists on day 6, and all refuse after day 7", async () => {
    const gig = await plan("Saturday wedding", today);
    const made = ok(await makePass({ name: "Kit", gig, canSeeChat: true, canSeeSetlists: true }), "a pass with both switches on");
    ok(await post(kit, "/api/guest/claim", { code: made.code }), "Kit accepts");
    const pass = await passOf(made.pass.passId, gig);
    assert.equal(typeof pass.claimedAt, "number", "accepted now");
    await until(pass.claimedAt + TEST_DAY_MS);
    ok(await post(terry, "/api/bands/gig/end", { bandId, gigId: gig }), "Terry ends the gig on day 1");
    assert.equal(ok(await opensGig(kit, gig), "the ended gig on day 1").gig.status, "ended", "the gig has ended");
    await until(pass.claimedAt + 6 * TEST_DAY_MS);
    assert.ok(Date.now() < pass.expiresAt, "still inside the 7 days");
    ok(await opensGig(kit, gig), "day 6: the gig opens");
    assert.equal(ok(await post(kit, "/api/bands/gig/pack", { bandId, gigId: gig }), "day 6: the pack").songIds.length, 1, "with tonight's chart");
    ok(await post(kit, "/api/chat/open", { roomId: bandId }), "day 6: the band chat (switch on)");
    ok(await post(kit, "/api/bands/library", { bandId }), "day 6: the setlists (switch on)");
    await until(pass.expiresAt + 300);
    assert.deepEqual(refusal(await opensGig(kit, gig)), [410, "pass-ended"], "after day 7 the gig refuses pass-ended");
    assert.deepEqual(refusal(await post(kit, "/api/bands/gig/pack", { bandId, gigId: gig })), [410, "pass-ended"], "and the pack");
    const chat = await post(kit, "/api/chat/open", { roomId: bandId });
    assert.ok(chat.status >= 400, `and the chat (${js(chat)})`);
    const library = await post(kit, "/api/bands/library", { bandId });
    assert.ok(library.status >= 400, `and the setlists (${js(library)})`);
  });

  await check("not accepted: an invite made 10 days before its gig is still open on day 9, closes once the gig's date has passed, and at once when its gig has ended", async () => {
    const date = dayPlus(today, 10);
    const gig = await plan("Ten days out", date);
    assert.equal(await gigDate(gig), date);
    const made = ok(await makePass({ name: "Noa", gig }), "an invite 10 days before the gig");
    const madeAt = Date.now();
    assert.equal(made.pass.expiresAt, inviteDeadline(date), "open until the end of the gig's date in UTC-12, not 7 days from making");
    assert.equal(made.pass.claimedAt ?? null, null, "not accepted");
    assert.equal(typeof workerGuest.stateOf, "function", "worker/room-guest.ts exports stateOf");
    const row = { revoked: 0 as const, expires_at: made.pass.expiresAt, claimed_at: null };
    assert.equal(workerGuest.stateOf!(row, "planned", madeAt + 9 * DAY_MS), "live", "still open on day 9");
    assert.equal(workerGuest.stateOf!(row, "planned", Date.parse(`${dayPlus(date, 2)}T00:00:00Z`)), "ended", "closed once the gig's date has passed");
    assert.equal(workerGuest.stateOf!(row, "ended", madeAt), "ended", "closed at once when its gig has ended");
    ok(await post(noa, "/api/guest/open", { code: made.code }), "the invite opens now");
    ok(await post(terry, "/api/bands/gig/end", { bandId, gigId: gig }), "Terry ends the gig early");
    assert.deepEqual(refusal(await post(noa, "/api/guest/open", { code: made.code })), [410, "pass-ended"], "the invite closes at once");
    assert.deepEqual(refusal(await post(noa, "/api/guest/claim", { code: made.code })), [410, "pass-ended"], "and can't be accepted");
    assert.deepEqual(refusal(await makePass({ name: "Late", gig })), [409, "gig-ended"], "and no new pass is made for the ended gig");
  });

  await check("revoke on day 2: the pass is refused pass-revoked at once, as today", async () => {
    const gig = await plan("Sunday brunch", today);
    const made = ok(await makePass({ name: "Rae", gig }), "a pass for Rae");
    ok(await post(rae, "/api/guest/claim", { code: made.code }), "Rae accepts");
    const pass = await passOf(made.pass.passId, gig);
    await until(pass.claimedAt + 2 * TEST_DAY_MS);
    ok(await opensGig(rae, gig), "day 2: the gig opens");
    ok(await post(terry, "/api/bands/guests/revoke", { bandId, passId: made.pass.passId }), "Terry revokes");
    assert.deepEqual(refusal(await opensGig(rae, gig)), [410, "pass-revoked"], "refused at once");
    assert.ok(Date.now() < pass.expiresAt, "well inside the 7 days");
    assert.equal((await passOf(made.pass.passId, gig)).expiresAt, pass.expiresAt, "revoke does not move the end");
  });

  await check("old request: an older app's request with expiresAt far in the future is accepted, and the end is still the Worker's", async () => {
    const far = ok(await makePass({ name: "Old app", gig: tonight, expiresAt: Date.now() + 400 * DAY_MS }), "an older app sends an end 400 days out");
    assert.equal(far.pass.expiresAt, inviteDeadline(today), "the invite ends at the Worker's deadline");
    const past = ok(await makePass({ name: "Old app past", gig: tonight, expiresAt: Date.now() - 1000 }), "and one already past");
    assert.equal(past.pass.expiresAt, inviteDeadline(today), "the same deadline");
    const before = Date.now();
    ok(await post(ivy, "/api/guest/claim", { code: far.code }), "Ivy accepts the old app's pass");
    const after = Date.now();
    const pass = await passOf(far.pass.passId, tonight);
    assert.ok(pass.expiresAt >= before + 7 * TEST_DAY_MS && pass.expiresAt <= after + 7 * TEST_DAY_MS, `7 days from accepting (${js(pass)})`);
    assert.deepEqual(refusal(await makePass({ name: "Mike's", gig: tonight, expiresAt: Date.now() + 30 * DAY_MS }, mike)), [403, "not-admin"], "a non-admin still hears not-admin");
  });

  await check("claimed before: an old pass (claimed_by set, no claimed_at, written straight into the table) keeps its stored end and still ends with its gig", async () => {
    const gig = await plan("Old pass gig", today);
    const marker = ok(await makePass({ name: "Marker", gig }), "a pass to find the band's saved room by").pass.passId as string;
    const oldId = newPassId();
    const storedEnd = Date.now() + 30 * DAY_MS;
    await worker.dispose();
    const file = roomDbWith(marker);
    const db = new DatabaseSync(file);
    try {
      const columns = (db.prepare(`SELECT name FROM pragma_table_info('guest_passes')`).all() as { name: string }[]).map((column) => column.name);
      assert.ok(columns.includes("claimed_at"), `guest_passes has claimed_at (${columns.join(", ")})`);
      db.prepare(
        `INSERT INTO guest_passes (pass_id, gig_id, name, created_by, expires_at, revoked, code_id, claimed_by, can_see_chat, can_see_setlists) VALUES (?, ?, 'Wes', ?, ?, 0, 'old-code', ?, 1, 1)`,
      ).run(oldId, gig, terry.userId, storedEnd, wes.userId);
    } finally {
      db.close();
    }
    ({ worker, base } = await startApi(vars, state));
    apiBase = base;
    const pass = await passOf(oldId, gig);
    assert.equal(pass.claimedAt ?? null, null, "no claimed_at was made up for it");
    assert.equal(pass.expiresAt, storedEnd, "it keeps its stored end");
    assert.equal(ok(await opensGig(wes, gig), "Wes opens the gig with the old pass").guest.expiresAt, storedEnd, "the gig view is told the stored end");
    ok(await post(terry, "/api/bands/gig/end", { bandId, gigId: gig }), "Terry ends the gig");
    assert.deepEqual(refusal(await opensGig(wes, gig)), [410, "pass-ended"], "the old pass still ends with its gig");
    const reread = new DatabaseSync(roomDbWith(oldId), { readOnly: true });
    try {
      const row = reread.prepare(`SELECT expires_at, claimed_at FROM guest_passes WHERE pass_id = ?`).get(oldId) as { expires_at: number; claimed_at: number | null };
      assert.deepEqual({ ...row }, { expires_at: storedEnd, claimed_at: null }, "no row was rewritten");
    } finally {
      reread.close();
    }
  });

  if (site) {
    const app = await appPage(site);
    const waitFor = async (expression: string, what: string, ms = 8000) => {
      for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
      throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
    };
    const tap = async (start: string, scope: string) => {
      const tapped = await site.evaluate<boolean>(
        `(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim().startsWith(${js(start)}) && !b.disabled); el?.click(); return !!el; })()`,
      );
      assert.ok(tapped, `a button starting ${js(start)} to tap`);
      await settle();
    };
    const card = `document.querySelector(${js(`.band-page [data-gig="${tonight}"]`)})`;
    const openPanel = async () => {
      await site.send("Page.navigate", { url: "about:blank" });
      await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
      await site.send("Network.clearBrowserCookies");
      await site.send("Page.navigate", { url: `${origin}/#/songs` });
      const [name, value] = terry.cookie.split("=");
      await site.send("Network.setCookie", { name, value, url: origin, path: "/", secure: true, httpOnly: true });
      await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(terry.userId)})`);
      await site.send("Page.navigate", { url: `${origin}/?as=terry#/band/${bandId}` });
      await waitFor(`!!document.querySelector(${js(`.band-page[data-band="${bandId}"] .band-tabs`)})`, "the band page", 15000);
      await app.click("Gigs", `document.querySelector(".band-tabs")`);
      await waitFor(`!!${card}`, "tonight's gig card");
      await tap("Guests", card);
      await waitFor(`!!${card}?.querySelector(".guest-passes li")`, "the Guests list");
    };

    /** Measures the panel (or the form) at one width and theme: the 7-day line, each row's words, every control's box. */
    const measure = (scope: string) =>
      site.evaluate<Json>(`(() => {
        const root = ${scope};
        if (!root) return null;
        const week = [...root.querySelectorAll("p")].find((el) => el.textContent.trim() === ${js(WEEK_LINE)});
        const invite = [...root.querySelectorAll("p")].find((el) => el.textContent.trim() === ${js(INVITE_LINE)});
        const lineBox = (el) => {
          if (!el) return null;
          el.scrollIntoView({ block: "center" });
          const range = document.createRange();
          range.selectNodeContents(el);
          const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
          const r = el.getBoundingClientRect();
          return { lines: tops.size, left: r.left, right: r.right, color: getComputedStyle(el).color };
        };
        const controls = [...root.querySelectorAll("button, input, select, label, [role=switch], [role=radio]")].filter((el) => el.getClientRects().length > 0 && !(el.tagName === "INPUT" && el.closest("label")) && !(el.tagName === "LABEL" && el.htmlFor));
        const small = controls.map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.height < 44 - 0.5).map(({ el, r }) => el.tagName + ":" + el.textContent.trim().slice(0, 30) + ":" + Math.round(r.height));
        const styled = [root, ...root.querySelectorAll("*")].map((el) => getComputedStyle(el));
        let back = "rgba(0, 0, 0, 0)";
        for (let el = week; el && back === "rgba(0, 0, 0, 0)"; el = el.parentElement) back = getComputedStyle(el).backgroundColor;
        return {
          week: lineBox(week),
          invite: lineBox(invite),
          back,
          rows: [...root.querySelectorAll(".guest-passes li")].map((li) => li.textContent),
          pickers: root.querySelectorAll("[role=radiogroup], input[type=radio], input[type=date]").length,
          small,
          gradients: styled.filter((s) => s.backgroundImage.includes("gradient")).length,
          glass: styled.filter((s) => s.backdropFilter && s.backdropFilter !== "none").length,
          page: document.documentElement.scrollWidth,
        };
      })()`);

    await check("panel: no picker, the 7-day line on one line at 360 px, each row Not accepted yet or Accepted with a dated end, every control 44 px, at 5 widths in light and dark", async () => {
      await openPanel();
      const seen: string[] = [];
      for (const width of WIDTHS) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1000 });
        for (const theme of THEMES) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(150);
          const at = `${width}px ${theme}`;
          const box = await measure(card);
          if (!box) {
            seen.push(`${at}: no gig card`);
            continue;
          }
          if (!box.week) seen.push(`${at}: no ${js(WEEK_LINE)} line`);
          else {
            if (box.week.lines !== 1) seen.push(`${at}: the 7-day line takes ${box.week.lines} lines`);
            if (box.week.left < 0 || box.week.right > width + 0.5) seen.push(`${at}: the 7-day line leaves the screen`);
            if (box.week.color === box.back) seen.push(`${at}: the 7-day line can't be read on its background`);
          }
          if (!box.invite) seen.push(`${at}: no ${js(INVITE_LINE)} line`);
          if (box.pickers > 0) seen.push(`${at}: ${box.pickers} length pickers`);
          if (box.page > width) seen.push(`${at}: sideways scroll ${box.page}`);
          if (box.gradients || box.glass) seen.push(`${at}: ${box.gradients} gradients, ${box.glass} glassy panels`);
          for (const small of box.small) seen.push(`${at}: control under 44 px: ${small}`);
          const rows: string[] = box.rows;
          if (!rows.some((row) => row.includes("Not accepted yet"))) seen.push(`${at}: no "Not accepted yet" row`);
          if (!rows.some((row) => row.includes("Accepted"))) seen.push(`${at}: no "Accepted" row`);
          for (const row of rows) if (!/Ends \w+/.test(row) && !row.includes("Ended by the band")) seen.push(`${at}: a row with no dated end: ${js(row)}`);
        }
      }
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await site.evaluate(`document.documentElement.dataset.theme = "day"`);
      await tap("+ Guest pass", card);
      const form = await measure(card);
      assert.ok(form, "the + Guest pass form");
      if (form.pickers > 0) seen.push(`form: ${form.pickers} length pickers`);
      if (!form.week || form.week.lines !== 1) seen.push(`form: the 7-day line (${js(form.week)})`);
      for (const small of form.small) seen.push(`form: control under 44 px: ${small}`);
      assert.deepEqual(seen, [], `the Guests panel:\n  ${seen.join("\n  ")}`);
    });
  }
} catch (error) {
  failed += 1;
  console.log(`FAIL check:guest-week could not finish: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await site?.close().catch(() => {});
  await worker.dispose().catch(() => {});
}

if (failed > 0) {
  console.log(`check:guest-week: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-week passed");
