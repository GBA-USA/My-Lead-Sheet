import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { signedText, type CodeFields } from "../src/code-link.ts";
import { Phone, startApi, TEST_ORIGIN, TEST_SECRET } from "./api-session.ts";

/**
 * check:band-invite-forever — pins spec #17:
 *   1. A band invite's expiresAt is at least 9 years out; a second ask returns the same code.
 *   2. With CODE_MINUTE_MS small, a friend-now code ends while the band invite made beside it still previews and joins.
 *   3. A legacy invite (a codes row seeded with a 7-day life in the Worker's DO SQLite via persist + node:sqlite)
 *      still joins before its end, is refused code-ended after it, and a new ask by the same maker returns a
 *      different, never-ending code while the legacy one is still live.
 *   4. Reset link stops both the legacy and the new code.
 *   5. Joining adds role member, never admin; a second join by the same player changes nothing.
 *   6. A removed member is refused code-removed on the never-ending link, and gets in with a link made after Reset link.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const NINE_YEARS_MS = 9 * 365 * DAY_MS;
const TEN_YEARS_MS = 10 * 365 * DAY_MS;
const DAY_MINUTES = 24 * 60;

const js = JSON.stringify;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

type Reply = { status: number; body: Record<string, any> };
type Player = Phone & { name: string; userId: string };

const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};

async function player(base: string, name: string): Promise<Player> {
  const phone = new Phone(base);
  const made = ok(await phone.createAccount(name), `${name} signs up`);
  return Object.assign(phone, { name, userId: made.account.userId as string });
}

/** The Worker's own clock, read from a fresh passkey sign-in cookie (same pattern as check:codes). */
async function serverClock(phone: Phone) {
  const { body } = await phone.call("/api/auth/passkey/sign-in/options", {});
  const answer = await phone.authenticator.get(body.options);
  return async () => {
    ok(await phone.call("/api/auth/passkey/sign-in/finish", answer), "a phone signs in again");
    const issuedAt = Number(phone.cookie.split(".").at(-2));
    assert.ok(Number.isSafeInteger(issuedAt), `the session cookie carries the server's time (${phone.cookie})`);
    return issuedAt;
  };
}

/** Opens a /c/<code> link as a plain browser or phone camera app (no cookie, no redirects). */
async function land(base: string, code: string) {
  const response = await fetch(new URL(`/c/${code}`, base), { redirect: "manual" });
  return { status: response.status, location: response.headers.get("location") ?? "", text: await response.text() };
}

/** Signs a code payload using the exact same HMAC-SHA256 scheme as worker/codes.ts. */
async function signCode(fields: CodeFields): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(TEST_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const text = signedText(fields);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`code:${text}`)));
  return `${text}.${Buffer.from(mac).toString("base64url")}`;
}

const randomB64 = (bytes: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");

function hasTable(db: DatabaseSync, table: string): boolean {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table);
}

/** Seeds legacy rows directly into the Directory DO's codes table inside the Miniflare persist folder. */
async function withCodesDb<T>(
  stateDir: string,
  apiRef: { current: Awaited<ReturnType<typeof startApi>> | null },
  phones: Phone[],
  extraVars: Record<string, string>,
  work: (db: DatabaseSync) => T | Promise<T>,
): Promise<T> {
  assert.ok(apiRef.current, "Worker running");
  await apiRef.current.worker.dispose();
  apiRef.current = null;
  try {
    const files = (readdirSync(stateDir, { recursive: true }) as string[])
      .filter((name) => name.endsWith(".sqlite"))
      .map((name) => join(stateDir, name));
    let found = false;
    let result!: T;
    for (const file of files) {
      const db = new DatabaseSync(file);
      try {
        if (!hasTable(db, "codes")) continue;
        found = true;
        result = await work(db);
        break;
      } finally {
        db.close();
      }
    }
    assert.ok(found, `found Directory codes table in ${stateDir} (${files.length} sqlite files)`);
    return result;
  } finally {
    apiRef.current = await startApi(extraVars, stateDir);
    for (const phone of phones) Object.assign(phone, { base: apiRef.current.base });
  }
}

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

// ---------------------------------------------------------------------------
// Case 1: never-ending expiry + reuse
// ---------------------------------------------------------------------------
await check("1. band invite expiresAt is at least 9 years out and a second ask returns the same code", async () => {
  const { worker, base } = await startApi();
  try {
    const terry = await player(base, "Terry Bass");
    const mike = await player(base, "Mike Keys");
    const bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry creates band").bandId as string;

    const [stampBefore, stampAfter] = [await serverClock(terry), await serverClock(mike)];
    const before = await stampBefore();
    const first = ok(await terry.call("/api/codes", { kind: "band", bandId }), "first band invite");
    const after = await stampAfter();

    assert.ok(Number.isSafeInteger(first.expiresAt), `expiresAt is an integer (${first.expiresAt})`);
    assert.ok(first.expiresAt - before >= NINE_YEARS_MS, `expiresAt is at least 9 years out (got ${((first.expiresAt - before) / DAY_MS).toFixed(1)} days)`);
    assert.ok(first.expiresAt - after <= TEN_YEARS_MS + 60_000, `expiresAt is roughly 10 years out (got ${((first.expiresAt - after) / DAY_MS).toFixed(1)} days)`);
    assert.equal(first.link, `${TEST_ORIGIN}/c/${first.code}`, "link matches code");

    const second = ok(await terry.call("/api/codes", { kind: "band", bandId }), "second band invite");
    assert.equal(second.code, first.code, "second ask returns the same code");
    assert.equal(second.expiresAt, first.expiresAt, "second ask keeps the same expiresAt");

    const landed = await land(base, first.code);
    assert.equal(landed.status, 302, "landing redirects");
    assert.equal(landed.location, `${TEST_ORIGIN}/?open=bands&code=${first.code}`, "landing points to bands screen");
  } finally {
    await worker.dispose();
  }
});

// ---------------------------------------------------------------------------
// Case 2: small CODE_MINUTE_MS — friend-now ends while band invite still works
// ---------------------------------------------------------------------------
await check("2. with CODE_MINUTE_MS small, friend-now ends while the band invite made beside it still previews and joins", async () => {
  // At 0.1 ms/min: friend-now (10 min) = 1 ms, a legacy 7-day band code = 1,008 ms, a 10-year band code = 525,600 ms (~8.76 min).
  const codeMinuteMs = 0.1;
  const { worker, base } = await startApi({ CODE_MINUTE_MS: String(codeMinuteMs) });
  try {
    const tess = await player(base, "Tess Short");
    const sam = await player(base, "Sam Joins");
    const bandId = ok(await tess.call("/api/bands/create", { name: "The Long Tides" }), "Tess creates band").bandId as string;

    const madeAt = Date.now();
    const inPerson = ok(await tess.call("/api/codes", { kind: "friend-now" }), "friend-now code");
    const invite = ok(await tess.call("/api/codes", { kind: "band", bandId }), "band invite");

    assert.ok(Number.isSafeInteger(inPerson.expiresAt), `friend-now expiresAt is an integer (${inPerson.expiresAt})`);
    assert.ok(Number.isSafeInteger(invite.expiresAt), `band invite expiresAt is an integer (${invite.expiresAt})`);

    // Wait past friend-now's real end AND past what a reverted 7-day band invite would last at this scale.
    const legacyBandEnd = madeAt + 7 * DAY_MINUTES * codeMinuteMs;
    await sleep(Math.max(inPerson.expiresAt, legacyBandEnd) - Date.now() + 250);

    const endedPreview = await sam.call("/api/friends/code", { code: inPerson.code });
    assert.deepEqual([endedPreview.status, endedPreview.body.error], [410, "code-ended"], "friend-now code has ended");
    assert.equal((await land(base, inPerson.code)).status, 410, "friend-now /c/ link is refused");

    const preview = ok(await sam.call("/api/bands/code", { code: invite.code }), "band invite still previews");
    assert.deepEqual(preview, { name: "The Long Tides", invitedBy: "Tess Short", member: false }, "preview shows band and inviter");

    const joined = ok(await sam.call("/api/bands/join", { code: invite.code }), "band invite still joins");
    assert.equal(joined.role, "member", "joined as regular member");
  } finally {
    await worker.dispose();
  }
});

// ---------------------------------------------------------------------------
// Cases 3, 4, 5, 6 share one persistent Worker so legacy rows can be seeded cleanly.
// ---------------------------------------------------------------------------
const stateDir = mkdtempSync(join(tmpdir(), "check-band-invite-forever-"));
const apiRef: { current: Awaited<ReturnType<typeof startApi>> | null } = { current: await startApi({}, stateDir) };
try {
  const terry = await player(apiRef.current.base, "Terry Bass");
  const mike = await player(apiRef.current.base, "Mike Keys");
  const dana = await player(apiRef.current.base, "Dana Drums");
  const ann = await player(apiRef.current.base, "Ann Horn");
  const lee = await player(apiRef.current.base, "Lee Sax");
  const phones = [terry, mike, dana, ann, lee];
  const bandId = ok(await terry.call("/api/bands/create", { name: "Legacy Notes" }), "Terry creates band").bandId as string;

  let liveLegacyCode = "";
  let endedLegacyCode = "";
  let endedLegacyExpiresAt = 0;
  let freshCode = "";
  let freshAfterResetCode = "";

  // Case 3: legacy 7-day invite seeded in DO SQLite
  await check("3. legacy 7-day invite joins before end, is refused code-ended after end, and new ask returns a different never-ending code", async () => {
    const seeded = await withCodesDb(stateDir, apiRef, phones, {}, async (db) => {
      const now = Date.now();
      // Live legacy code: whole life is exactly 7 days, still has 10 minutes left.
      const liveFields: CodeFields = {
        kind: "band",
        codeId: randomB64(12),
        expiresAt: now + 10 * 60 * 1000,
        nonce: randomB64(6),
      };
      const liveCreatedAt = liveFields.expiresAt - WEEK_MS;
      // Ended legacy code: whole life is exactly 7 days, ended 1 minute ago.
      const endedFields: CodeFields = {
        kind: "band",
        codeId: randomB64(12),
        expiresAt: now - 60 * 1000,
        nonce: randomB64(6),
      };
      const endedCreatedAt = endedFields.expiresAt - WEEK_MS;

      const insert = db.prepare(
        `INSERT INTO codes (code_id, kind, target_id, created_by, nonce, expires_at, stopped_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      );
      insert.run(liveFields.codeId, liveFields.kind, bandId, terry.userId, liveFields.nonce, liveFields.expiresAt, liveCreatedAt);
      insert.run(endedFields.codeId, endedFields.kind, bandId, terry.userId, endedFields.nonce, endedFields.expiresAt, endedCreatedAt);
      return {
        liveCode: await signCode(liveFields),
        endedCode: await signCode(endedFields),
        endedExpiresAt: endedFields.expiresAt,
      };
    });
    liveLegacyCode = seeded.liveCode;
    endedLegacyCode = seeded.endedCode;
    endedLegacyExpiresAt = seeded.endedExpiresAt;

    const base = apiRef.current!.base;
    // Ended legacy code is refused code-ended (before any storeCode deletes ended rows).
    const endedJoin = await dana.call("/api/bands/join", { code: endedLegacyCode });
    assert.deepEqual([endedJoin.status, endedJoin.body.error], [410, "code-ended"], "ended legacy invite is refused code-ended");
    const endedPage = await land(base, endedLegacyCode);
    assert.equal(endedPage.status, 410, "ended legacy /c/ link returns 410");
    assert.ok(
      endedPage.text.includes(`This link ended on ${dayOf(endedLegacyExpiresAt)}. Ask for a fresh one.`),
      `ended legacy page names its end date (${endedPage.text})`,
    );

    // Live legacy code still joins before its end.
    const mikeJoin = ok(await mike.call("/api/bands/join", { code: liveLegacyCode }), "Mike joins with live legacy invite");
    assert.equal(mikeJoin.role, "member", "Mike joined as member via legacy invite");

    // Asking again while the legacy code is still live must NOT hand back the 7-day code.
    const beforeAsk = await (await serverClock(terry))();
    const fresh = ok(await terry.call("/api/codes", { kind: "band", bandId }), "Terry asks for band invite while legacy code is live");
    freshCode = fresh.code;
    assert.notEqual(fresh.code, liveLegacyCode, "new ask does not reuse the live 7-day legacy invite");
    assert.ok(fresh.expiresAt - beforeAsk >= NINE_YEARS_MS, `new code is never-ending (${((fresh.expiresAt - beforeAsk) / DAY_MS).toFixed(1)} days)`);

    // Legacy code is still live (not killed by minting the new code).
    const stillLive = ok(await dana.call("/api/bands/code", { code: liveLegacyCode }), "legacy code is still live after minting new code");
    assert.equal(stillLive.name, "Legacy Notes", "legacy code preview still works");
  });

  // Case 4: Reset link stops both the legacy and the new code
  await check("4. Reset link stops both the legacy and the new code", async () => {
    const base = apiRef.current!.base;
    const reset = ok(await terry.call("/api/bands/reset-link", { bandId }), "Terry resets link");
    assert.equal(reset.stopped, 2, `reset-link stops both the legacy and the new code (stopped=${reset.stopped})`);

    for (const [label, code] of [
      ["legacy", liveLegacyCode],
      ["new", freshCode],
    ] as const) {
      const tried = await ann.call("/api/bands/join", { code });
      assert.deepEqual([tried.status, tried.body.error], [410, "code-stopped"], `${label} code is stopped after Reset link`);
      assert.equal((await land(base, code)).status, 410, `${label} /c/ link returns 410 after Reset link`);
    }

    const beforeAsk = await (await serverClock(terry))();
    const next = ok(await terry.call("/api/codes", { kind: "band", bandId }), "Terry gets fresh code after Reset link");
    freshAfterResetCode = next.code;
    assert.notEqual(freshAfterResetCode, liveLegacyCode, "post-reset code differs from legacy");
    assert.notEqual(freshAfterResetCode, freshCode, "post-reset code differs from stopped new code");
    assert.ok(next.expiresAt - beforeAsk >= NINE_YEARS_MS, "post-reset code is never-ending");
  });

  // Case 5: Joining adds role member, never admin; second join changes nothing
  await check("5. joining adds role member, never admin; a second join by the same player changes nothing", async () => {
    const join1 = ok(await ann.call("/api/bands/join", { code: freshAfterResetCode }), "Ann joins with never-ending link");
    assert.equal(join1.role, "member", "join reply role is member");
    const annRow1 = (join1.members as { userId: string; role: string }[]).find((m) => m.userId === ann.userId);
    assert.ok(annRow1, "Ann appears in members");
    assert.equal(annRow1.role, "member", "Ann's member role is member, never admin");

    const join2 = ok(await ann.call("/api/bands/join", { code: freshAfterResetCode }), "Ann joins a second time");
    assert.equal(join2.role, "member", "second join reply role is still member");
    assert.deepEqual(join2.members, join1.members, "second join changes nothing in members");
  });

  // Case 6: Removed member refused code-removed on never-ending link, gets in with link made after Reset link
  await check("6. removed member is refused code-removed on the never-ending link and gets in with a link made after Reset link", async () => {
    ok(await terry.call("/api/bands/remove", { bandId, userId: ann.userId }), "Terry removes Ann");
    const removedAt = Date.now();

    const blocked = await ann.call("/api/bands/join", { code: freshAfterResetCode });
    assert.deepEqual([blocked.status, blocked.body.error], [410, "code-removed"], "removed Ann is refused code-removed on the never-ending link");

    // Same never-ending link still joins Lee, who was never removed.
    const leeJoin = ok(await lee.call("/api/bands/join", { code: freshAfterResetCode }), "Lee joins with the same never-ending link");
    assert.equal(leeJoin.role, "member", "Lee joined as member");

    // Ensure the clock advances past remove's changed_at before minting the post-reset code.
    while (Date.now() <= removedAt) await sleep(2);
    ok(await terry.call("/api/bands/reset-link", { bandId }), "Terry resets link after removing Ann");
    const beforeAsk = await (await serverClock(terry))();
    const afterReset = ok(await terry.call("/api/codes", { kind: "band", bandId }), "Terry makes new link after Reset link");
    assert.notEqual(afterReset.code, freshAfterResetCode, "post-reset link is a new code");
    assert.ok(afterReset.expiresAt - beforeAsk >= NINE_YEARS_MS, "post-reset link is never-ending");

    const back = ok(await ann.call("/api/bands/join", { code: afterReset.code }), "Ann rejoins with link made after Reset link");
    assert.equal(back.role, "member", "Ann rejoins as regular member");
    const annRow = (back.members as { userId: string; role: string }[]).find((m) => m.userId === ann.userId);
    assert.equal(annRow?.role, "member", "Ann is listed as member after rejoin");
  });
} finally {
  if (apiRef.current) await apiRef.current.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
}

if (failed) {
  console.log(`check:band-invite-forever: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-invite-forever passed");
