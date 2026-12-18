import assert from "node:assert/strict";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { openSite } from "./chrome.ts";
import type { SongContent } from "../src/band-library-model.ts";
import { newSalt, passwordKey } from "../src/password.ts";
import { readFileSync } from "node:fs";

const root = fileURLToPath(new URL("..", import.meta.url));
const filter = process.argv[2] ?? "";
const wanted = (label: string) => filter === "" || label.includes(filter) || filter.includes(label);
const PEPPER = "check-only-password-pepper-0123456789abcdef";
const DAY = 24 * 60 * 60 * 1000;
const HOLD = 30 * DAY;
const SIGNED_OUT_CLOSE = 4401;

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function sqliteFiles(state: string) {
  return (readdirSync(state, { recursive: true }) as string[]).filter((file) => file.endsWith(".sqlite")).map((file) => join(state, file));
}

function eachDb(state: string, visit: (db: DatabaseSync) => void) {
  for (const file of sqliteFiles(state)) {
    const db = new DatabaseSync(file);
    try {
      visit(db);
    } finally {
      db.close();
    }
  }
}

function tableCount(state: string, table: string, where: string, args: string[]): number {
  let count = 0;
  eachDb(state, (db) => {
    const has = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table);
    if (!has) return;
    const row = db.prepare(`SELECT count(*) AS n FROM "${table}" WHERE ${where}`).get(...args) as { n: number };
    count += row.n;
  });
  return count;
}

function heldUntil(state: string, handle: string): number | null {
  let found: number | null = null;
  eachDb(state, (db) => {
    const has = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'held_handles'`).get();
    if (!has) return;
    const row = db.prepare(`SELECT held_until FROM held_handles WHERE handle = ?`).get(handle) as { held_until: number } | undefined;
    if (row) found = row.held_until;
  });
  return found;
}

function setHeldUntil(state: string, handle: string, until: number) {
  let wrote = 0;
  eachDb(state, (db) => {
    const has = db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'held_handles'`).get();
    if (!has) return;
    wrote += db.prepare(`UPDATE held_handles SET held_until = ? WHERE handle = ?`).run(until, handle).changes;
  });
  if (wrote !== 1) throw new Error(`held_handles update for @${handle} changed ${wrote} rows`);
}

async function createPassword(phone: Phone, name: string, handle: string) {
  const salt = newSalt();
  const key = await passwordKey("violet tram 42 lantern", salt);
  return phone.call("/api/auth/password/create", { name, handle, salt, key });
}

type Started = Awaited<ReturnType<typeof startApi>>;

async function deleteProof() {
  const label = "delete removes account and sign-in rows; old session 401";
  if (!wanted(label)) return;
  const state = mkdtempSync(join(tmpdir(), "account-delete-"));
  const { worker, base } = await startApi({ PASSWORD_PEPPER: PEPPER }, state);
  const sockets: WebSocket[] = [];
  try {
    const anon = await new Phone(base).call("/api/me/delete", { confirm: "DELETE" });
    assert.equal(anon.status, 401, `signed out (${anon.status} ${JSON.stringify(anon.body)})`);

    const phone = new Phone(base);
    const made = await phone.createAccount("Sam Rivera");
    assert.equal(made.status, 200, `account created (${JSON.stringify(made.body)})`);
    const userId = made.body.account.userId as string;
    const handle = made.body.account.handle as string;
    const salt = newSalt();
    const added = await phone.call("/api/me/password", { salt, key: await passwordKey("violet tram 42 lantern", salt) });
    assert.equal(added.status, 200, `password added (${JSON.stringify(added.body)})`);

    // A room with no band or DM meta is no-room (abuse-hardening), so the socket opens in the one bare room left: a live
    // Test with a bandmate room. A band would close it as not-a-member when the delete leaves the band, before sign-out.
    const sync = await phone.call("/api/codes", { kind: "sync-check" });
    assert.equal(sync.status, 200, `a sync-check code is made (${JSON.stringify(sync.body)})`);
    const soloRoom = (await phone.call("/api/codes/sync-check", { code: sync.body.code })).body.room as string;
    const ws = new WebSocket(phone.socketUrl(soloRoom), { headers: { origin: TEST_ORIGIN, cookie: phone.cookie } } as unknown as string[]);
    sockets.push(ws);
    const opened = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 5000);
      ws.addEventListener("message", () => (clearTimeout(timer), resolve(true)), { once: true });
      ws.addEventListener("close", () => (clearTimeout(timer), resolve(false)), { once: true });
    });
    assert.equal(opened, true, "a room socket is open");
    const closed = new Promise<number>((resolve) => ws.addEventListener("close", (event) => resolve(event.code)));

    const bad = await phone.call("/api/me/delete", { confirm: "delete" });
    assert.deepEqual([bad.status, bad.body.error], [400, "bad-confirm"], `lowercase confirm (${JSON.stringify(bad.body)})`);
    const session = phone.cookie;
    const gone = await phone.call("/api/me/delete", { confirm: "DELETE", currentKey: await passwordKey("violet tram 42 lantern", salt) });
    assert.equal(gone.status, 200, `delete (${JSON.stringify(gone.body)})`);
    assert.equal(phone.cookie, "", "the reply clears the cookie");
    phone.cookie = session;
    const again = await phone.call("/api/me");
    assert.equal(again.status, 401, `old session (${again.status})`);
    for (const end = Date.now() + 5000; ws.readyState === WebSocket.OPEN && Date.now() < end; ) await sleep(50);
    if (ws.readyState === WebSocket.OPEN) ws.close();
    const code = await closed;
    assert.equal(code, SIGNED_OUT_CLOSE, `the open socket closes (${code})`);

    await worker.dispose();
    assert.equal(tableCount(state, "users", "user_id = ?", [userId]), 0, "users row is gone");
    for (const table of ["passkeys", "passwords", "google_logins", "backup_codes", "open_rooms"]) {
      assert.equal(tableCount(state, table, "user_id = ?", [userId]), 0, `${table} has no row for the deleted account`);
    }
    const until = heldUntil(state, handle);
    assert.ok(until !== null && Math.abs(until - (Date.now() + HOLD)) < 60_000, `the @name is held 30 days (${until})`);
    check(true, label);
  } catch (error) {
    check(false, `${label} (${error instanceof Error ? error.message : String(error)})`);
    await worker.dispose().catch(() => undefined);
  } finally {
    for (const ws of sockets) ws.close();
  }
}

async function holdProof() {
  const label = "held handle refused day 29, free day 31";
  if (!wanted(label)) return;
  const state = mkdtempSync(join(tmpdir(), "account-hold-"));
  let worker: Started["worker"] | null = null;
  try {
    let started = await startApi({ PASSWORD_PEPPER: PEPPER }, state);
    worker = started.worker;
    const phone = new Phone(started.base);
    const made = await createPassword(phone, "Held Name", "heldname");
    assert.equal(made.status, 200, `password account (${JSON.stringify(made.body)})`);
    const heldSalt = (await phone.call("/api/auth/password/salt", { handle: "heldname" })).body.salt;
    assert.equal((await phone.call("/api/me/delete", { confirm: "DELETE", currentKey: await passwordKey("violet tram 42 lantern", heldSalt) })).status, 200, "deleted");
    await worker.dispose();
    worker = null;

    const day29 = Date.now() + DAY;
    setHeldUntil(state, "heldname", day29);
    started = await startApi({ PASSWORD_PEPPER: PEPPER }, state);
    worker = started.worker;
    const refused = await createPassword(new Phone(started.base), "Held Name", "heldname");
    assert.deepEqual([refused.status, refused.body.error], [409, "handle-taken"], `day 29 (${JSON.stringify(refused.body)})`);
    const skipped = await new Phone(started.base).call("/api/auth/passkey/create/options", { name: "Held Name" });
    assert.equal(skipped.status, 200, "passkey options");
    assert.notEqual(skipped.body.options?.user?.name, "@heldname", `a new passkey is not offered the held @name (${skipped.body.options?.user?.name})`);
    await worker.dispose();
    worker = null;

    setHeldUntil(state, "heldname", Date.now() - DAY);
    started = await startApi({ PASSWORD_PEPPER: PEPPER }, state);
    worker = started.worker;
    const freed = await createPassword(new Phone(started.base), "Held Name", "heldname");
    assert.equal(freed.status, 200, `day 31 (${JSON.stringify(freed.body)})`);
    assert.equal(freed.body.account?.handle, "heldname", "the @name is free on day 31");
    check(true, label);
  } catch (error) {
    check(false, `${label} (${error instanceof Error ? error.message : String(error)})`);
  } finally {
    await worker?.dispose().catch(() => undefined);
  }
}

const seed = JSON.parse(readFileSync(`${root}data/library.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const chart = (title: string, artist: string, lyric: string): SongContent => {
  const { id: _id, ...song } = seed.songs[0];
  return { ...song, title, artist, body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }] }] };
};

async function bandsProof() {
  const label = "leaves bands; sole admin hands off; setlists stay";
  if (!wanted(label)) return;
  const { worker, base } = await startApi();
  try {
    const terry = new Phone(base);
    const ann = new Phone(base);
    const mike = new Phone(base);
    const dana = new Phone(base);
    assert.equal((await terry.createAccount("Terry Bass")).status, 200, "Terry");
    assert.equal((await ann.createAccount("Ann Horn")).status, 200, "Ann");
    await sleep(5);
    assert.equal((await mike.createAccount("Mike Keys")).status, 200, "Mike");
    assert.equal((await dana.createAccount("Dana Drums")).status, 200, "Dana");

    const danas = await dana.call("/api/bands/create", { name: "Dana's Band" });
    const danaId = danas.body.bandId as string;
    const danaCode = (await dana.call("/api/codes", { kind: "band", bandId: danaId })).body.code as string;
    assert.equal((await terry.call("/api/bands/join", { code: danaCode })).status, 200, "Terry joins Dana");

    const made = await terry.call("/api/bands/create", { name: "Keep The Songs" });
    const bandId = made.body.bandId as string;
    const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;
    assert.equal((await ann.call("/api/bands/join", { code })).status, 200, "Ann joins");
    await sleep(5);
    assert.equal((await mike.call("/api/bands/join", { code })).status, 200, "Mike joins");

    const shared = await terry.call("/api/bands/library/share-song", {
      bandId,
      song: chart("Chain Breaker", "Terry Bass", "Break every chain tonight"),
      choice: "private",
      localId: 101,
    });
    assert.equal(shared.status, 200, `song shared (${JSON.stringify(shared.body)})`);
    const setlist = await terry.call("/api/bands/library/share-setlist", {
      bandId,
      name: "Friday at Elks",
      songIds: [shared.body.songId],
      tags: ["Bar"],
      choice: "private",
      localId: 7,
    });
    assert.equal(setlist.status, 200, `setlist shared (${JSON.stringify(setlist.body)})`);

    assert.equal((await terry.call("/api/me/delete", { confirm: "DELETE" })).status, 200, "Terry deletes");
    assert.equal((await terry.call("/api/bands")).status, 401, "Terry's session is gone");

    const kept = await ann.call("/api/bands/open", { bandId });
    const names = (kept.body.members as { name: string; role: string }[]).map((member) => `${member.name}${member.role === "admin" ? " (admin)" : ""}`);
    assert.deepEqual(names, ["Ann Horn (admin)", "Mike Keys"], `Ann is admin and Terry is gone (${names.join(", ")})`);
    const library = await ann.call("/api/bands/library", { bandId });
    assert.equal(library.body.setlists?.[0]?.name, "Friday at Elks", `the setlist stays (${JSON.stringify(library.body.setlists)})`);
    assert.deepEqual([(await ann.call("/api/bands/leave", { bandId })).status, (await ann.call("/api/bands/leave", { bandId })).body.error], [409, "last-admin"], "public Leave still refuses a sole admin");

    const danaOpen = await dana.call("/api/bands/open", { bandId: danaId });
    const danaNames = (danaOpen.body.members as { name: string }[]).map((member) => member.name);
    assert.deepEqual([danaOpen.body.role, danaNames], ["admin", ["Dana Drums"]], `Terry left Dana's band (${danaNames.join(", ")})`);
    check(true, label);
  } catch (error) {
    check(false, `${label} (${error instanceof Error ? error.message : String(error)})`);
  } finally {
    await worker.dispose();
  }
}

async function backupProof() {
  const label = "self-room backup rows gone";
  if (!wanted(label)) return;
  const state = mkdtempSync(join(tmpdir(), "account-backup-"));
  const { worker, base } = await startApi({}, state);
  try {
    const terry = new Phone(base);
    const ann = new Phone(base);
    assert.equal((await terry.createAccount("Terry Bass")).status, 200, "Terry");
    assert.equal((await ann.createAccount("Ann Horn")).status, 200, "Ann");
    const terryRow = { key: "leadSheetsTextScale", kind: "settings", value: "terry-scale", base: 0 };
    const annRow = { key: "leadSheetsTextScale", kind: "settings", value: "ann-scale", base: 0 };
    const saved = await terry.call("/api/backup", { since: 0, changes: [terryRow] });
    assert.equal(saved.status, 200, `Terry's backup (${JSON.stringify(saved.body)})`);
    assert.equal(saved.body.rows?.some((row: { key: string; value: string }) => row.key === terryRow.key && row.value === terryRow.value), true, "the self room stored Terry's row");
    const kept = await ann.call("/api/backup", { since: 0, changes: [annRow] });
    assert.equal(kept.status, 200, `Ann's backup (${JSON.stringify(kept.body)})`);
    assert.equal((await terry.call("/api/me/delete", { confirm: "DELETE" })).status, 200, "Terry deletes");
    await worker.dispose();
    assert.equal(tableCount(state, "backup_items", "value = ?", [terryRow.value]), 0, "Terry's backup row is gone");
    assert.equal(tableCount(state, "backup_items", "value = ?", [annRow.value]), 1, "Ann's backup row stays");
    check(true, label);
  } catch (error) {
    check(false, `${label} (${error instanceof Error ? error.message : String(error)})`);
    await worker.dispose().catch(() => undefined);
  }
}

async function screenProof() {
  const label = "confirm, typed DELETE, signed-out start";
  if (!wanted(label)) return;
  let apiBase = "";
  const site = await openSite(root, "check-account-delete", () => apiBase);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost" });
  apiBase = base;
  const js = JSON.stringify;
  const until = async (expression: string, what: string, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  const click = (text: string) =>
    site.evaluate<boolean>(`(() => { const el = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`);
  try {
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await site.send("Page.enable");
    await site.send("WebAuthn.enable");
    await site.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await until(`!!document.querySelector(".shell-header [aria-label=Settings]")`, "the library");
    const touch = await site.evaluate<number>("navigator.maxTouchPoints");
    assert.ok(touch > 0, `touch is on (${touch})`);
    await site.evaluate(`document.querySelector(".shell-header [aria-label=Settings]").click()`);
    await until(`!!document.querySelector(".settings")`, "Settings");
    assert.equal(await click("Sign in"), true, "Sign in");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "start");
    await click("New here? Create an account");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "create"`, "create");
    await site.evaluate(`[...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === "Your name (what bandmates see)").control.focus()`);
    await site.send("Input.insertText", { text: "Sam Rivera" });
    assert.equal(await click("Sign in with Face ID or fingerprint"), true, "create");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "account");
    assert.equal(await click("Delete account"), true, "Delete account link");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "delete"`, "confirm");
    const copy = await site.evaluate<string>(`document.querySelector(".account-sheet").innerText`);
    assert.match(copy, /stay with the band/, "the screen says band setlists stay");
    assert.match(copy, /30 days/, "the screen says the @name is held 30 days");
    await site.evaluate(`[...document.querySelectorAll(".account-sheet label")].find((l) => l.textContent.trim() === "Type DELETE to confirm").control.focus()`);
    await site.send("Input.insertText", { text: "DELETE" });
    await until(`!document.querySelector(".account-sheet button.account-primary")?.disabled`, "Delete enables");
    const shot = Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64");
    mkdirSync(join(root, "artifacts"), { recursive: true });
    mkdirSync("/opt/cursor/artifacts", { recursive: true });
    writeFileSync(join(root, "artifacts/delete-confirm-390.png"), shot);
    writeFileSync("/opt/cursor/artifacts/delete-confirm-390.png", shot);
    const box = await site.evaluate<{ width: number; height: number }>(`({ width: innerWidth, height: innerHeight })`);
    assert.deepEqual(box, { width: 390, height: 844 }, `viewport (${box.width}x${box.height})`);
    assert.equal(await click("Delete"), true, "Delete");
    await until(`document.querySelector(".account-sheet")?.dataset.step === "start"`, "signed-out start");
    check(true, label);
  } catch (error) {
    check(false, `${label} (${error instanceof Error ? error.message : String(error)})`);
  } finally {
    await site.close().catch(() => undefined);
    await worker.dispose().catch(() => undefined);
  }
}

await deleteProof();
await holdProof();
await bandsProof();
await backupProof();
await screenProof();

if (!filter) process.exit(failures === 0 ? 0 : 1);
process.exit(failures === 0 ? 0 : 1);
