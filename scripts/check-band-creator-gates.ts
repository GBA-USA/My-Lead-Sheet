import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { signedText, type CodeFields } from "../src/code-link.ts";
import { Phone, startApi, TEST_SECRET } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { bandPageReady, closeBandInvite, inviteShown, openBandInvite, RESET_LINK_BUTTON } from "./nav-band.ts";

/**
 * check:band-creator-gates — API and phone-UI check for creator-only invite, reset-link, and setlist assignment gates.
 *
 * Players: creator (Terry Bass), admin (Mike Keys), member (Dana Drums), removed (Ann Horn), stranger (Lee Sax), plus joiners.
 * 1. Invite: creator 200; admin, member, removed, stranger each refused 403 not-creator (and DM room has no creator).
 * 2. Creator demoted to member still mints and their link works; an admin never mints.
 * 3. Reset link: creator only (403 not-creator for others); it stops every live band link.
 * 4. Never-ending creator link previews and joins; after the creator leaves the band it answers 410 code-stopped.
 * 5. Legacy admin link (seeded 7-day life, Q-A): joins while maker is active admin, code-stopped once demoted, code-ended after end.
 * 6. Assign: creator shares a setlist 200; admin, member, removed, stranger refused 403 not-creator; share-song stays open to members.
 * 7. Earlier member-shared setlist (seeded) takes edit-setlist from its sharer and the creator and unshare-setlist from its sharer, and not-yours from an admin.
 * 8. No refusal body carries a band name, member name, or setlist name.
 * 9. Phone UI: admin's & member's band page show creator's-name words on Invite and Show as QR with no /api/codes request;
 *    creator-left words; updated Make admin question; builder's band list shows only created bands;
 *    UI proof across 344, 360, 412, 884 px in stage and day themes with contrast spot check, >= 44 px tap boxes, no horizontal scroll.
 * 10. Builder: a member of bands who created none sees "Only a band's creator can share setlists to it.", not the no-band words.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };
type Player = Phone & { name: string; userId: string };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.BCG_SHOTS ?? "";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const NINE_YEARS_MS = 9 * 365 * DAY_MS;
const TEN_YEARS_MS = 10 * 365 * DAY_MS;

const WORDS = {
  notCreator: "Only the person who created this band can do that.",
  askCreator: (name: string) => `Only ${name} can invite to this band. Ask them for the link.`,
  creatorGone: "The person who created this band is no longer in it, so it can't take new invites.",
  makeAdminAsk: (name: string) => `Make ${name} an admin? Admins can remove members and change band settings.`,
  shareLoading: "Loading your bands…",
  shareNotCreator: "Only a band's creator can share setlists to it.",
};

let failed = 0;
const only = process.env.BCG_ONLY ? new RegExp(process.env.BCG_ONLY) : null;
async function check(name: string, run: () => Promise<void>) {
  if (only && !only.test(name)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};

const refusal = (reply: Reply) => [reply.status, reply.body.error] as const;

async function player(base: string, name: string): Promise<Player> {
  const phone = new Phone(base);
  const made = ok(await phone.createAccount(name), `${name} signs up`);
  return Object.assign(phone, { name, userId: made.account.userId as string });
}

const randomB64 = (bytes: number) => Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");

async function signCode(fields: CodeFields): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(TEST_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const text = signedText(fields);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`code:${text}`)));
  return `${text}.${Buffer.from(mac).toString("base64url")}`;
}

function hasTable(db: DatabaseSync, table: string): boolean {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table);
}

/** Runs `work` directly against a matching DO SQLite database inside the Miniflare persist directory, then restarts the Worker. */
async function withDoDb<T>(
  stateDir: string,
  apiRef: { current: Awaited<ReturnType<typeof startApi>> | null },
  phones: Phone[],
  extraVars: Record<string, string>,
  match: (db: DatabaseSync) => boolean,
  work: (db: DatabaseSync) => T | Promise<T>,
  label: string,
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
        if (!match(db)) continue;
        found = true;
        result = await work(db);
        break;
      } finally {
        db.close();
      }
    }
    assert.ok(found, `found ${label} in ${stateDir} (${files.length} sqlite files)`);
    return result;
  } finally {
    apiRef.current = await startApi(extraVars, stateDir);
    for (const phone of phones) Object.assign(phone, { base: apiRef.current.base });
  }
}

const sampleSong = (title: string, lyric: string) => ({
  title,
  artist: "Band Original",
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 112,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 210,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [{ heading: "Verse 1", lines: [{ chords: "G   C   D   G", lyrics: lyric }] }],
});

// ============================================================================
// Part 1: API-level checks (cases 1-8) against real Worker under Miniflare
// ============================================================================
const stateDir = mkdtempSync(join(tmpdir(), "check-band-creator-gates-"));
const apiVars = { ACCOUNT_REQUIRED: "1" };
const apiRef: { current: Awaited<ReturnType<typeof startApi>> | null } = { current: await startApi(apiVars, stateDir) };

try {
  const base = apiRef.current.base;
  const creator = await player(base, "Terry Bass");
  const admin = await player(base, "Mike Keys");
  const member = await player(base, "Dana Drums");
  const removed = await player(base, "Ann Horn");
  const stranger = await player(base, "Lee Sax");
  const joiner = await player(base, "Pat Vox");
  const joiner2 = await player(base, "Kim Guitar");
  const allPhones = [creator, admin, member, removed, stranger, joiner, joiner2];

  const bandName = "Velvet Horizon";
  const bandId = ok(await creator.call("/api/bands/create", { name: bandName }), "creator creates band").bandId as string;
  const setupCode = ok(await creator.call("/api/codes", { kind: "band", bandId }), "creator mints initial invite").code as string;
  for (const who of [admin, member, removed]) {
    ok(await who.call("/api/bands/join", { code: setupCode }), `${who.name} joins band`);
  }
  ok(await creator.call("/api/bands/make-admin", { bandId, userId: admin.userId }), "creator makes admin an admin");
  ok(await creator.call("/api/bands/remove", { bandId, userId: removed.userId }), "creator removes removed member");

  // --------------------------------------------------------------------------
  // Case 1: Invite: creator 200; admin, member, removed, stranger -> not-creator
  // --------------------------------------------------------------------------
  await check("1. Invite: creator 200; admin, member, removed, stranger each refused not-creator", async () => {
    const made = ok(await creator.call("/api/codes", { kind: "band", bandId }), "creator mints invite");
    assert.ok(typeof made.code === "string" && made.code.startsWith("band."), `creator gets band code (${js(made)})`);

    for (const [label, who] of [
      ["admin", admin],
      ["member", member],
      ["removed", removed],
      ["stranger", stranger],
    ] as const) {
      const reply = await who.call("/api/codes", { kind: "band", bandId });
      assert.deepEqual(refusal(reply), [403, "not-creator"], `${label} (${who.name}) is refused not-creator on invite (${js(reply.body)})`);
    }

    // DM room never gains a creator.
    const dmId = ok(await creator.call("/api/chat/dm", { userId: admin.userId }), "open DM").roomId as string;
    const dmInvite = await creator.call("/api/codes", { kind: "band", bandId: dmId });
    assert.equal(dmInvite.status, 400, `DM id is refused bad-request on band invite (${js(dmInvite.body)})`);
  });

  // --------------------------------------------------------------------------
  // Case 2: Creator demoted to member still mints; an admin never does
  // --------------------------------------------------------------------------
  await check("2. A creator demoted to member still mints; an admin never does", async () => {
    ok(await admin.call("/api/bands/remove-admin", { bandId, userId: creator.userId }), "admin demotes creator to member");
    try {
      const view = ok(await creator.call("/api/bands/open", { bandId }), "demoted creator opens band");
      assert.equal(view.role, "member", "creator is now role member");
      assert.equal(view.created, true, "demoted creator still has created: true");

      const demotedInvite = ok(await creator.call("/api/codes", { kind: "band", bandId }), "demoted creator still mints invite");
      assert.ok(typeof demotedInvite.code === "string", "demoted creator received a code");

      const adminTry = await admin.call("/api/codes", { kind: "band", bandId });
      assert.deepEqual(refusal(adminTry), [403, "not-creator"], `sole admin still cannot mint invite (${js(adminTry.body)})`);

      const preview = ok(await joiner.call("/api/bands/code", { code: demotedInvite.code }), "demoted creator's link previews");
      assert.equal(preview.name, bandName, "preview names the band");
      assert.equal(preview.invitedBy, creator.name, "preview names the creator");
      const joined = ok(await joiner.call("/api/bands/join", { code: demotedInvite.code }), "demoted creator's link joins");
      assert.equal(joined.role, "member", "joiner enters as member");
    } finally {
      ok(await admin.call("/api/bands/make-admin", { bandId, userId: creator.userId }), "reinstate creator as admin");
    }
  });

  // --------------------------------------------------------------------------
  // Case 3: Reset link: creator only; it stops every live band link
  // --------------------------------------------------------------------------
  await check("3. Reset link: creator only; it stops every live band link", async () => {
    const creatorCode = ok(await creator.call("/api/codes", { kind: "band", bandId }), "creator gets live code").code as string;
    const seededAdminCode = await withDoDb(
      stateDir,
      apiRef,
      allPhones,
      apiVars,
      (db) => hasTable(db, "codes"),
      async (db) => {
        const now = Date.now();
        const fields: CodeFields = { kind: "band", codeId: randomB64(12), expiresAt: now + 30 * 60 * 1000, nonce: randomB64(6) };
        db.prepare(
          `INSERT INTO codes (code_id, kind, target_id, created_by, nonce, expires_at, stopped_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        ).run(fields.codeId, fields.kind, bandId, admin.userId, fields.nonce, fields.expiresAt, fields.expiresAt - WEEK_MS);
        return signCode(fields);
      },
      "Directory codes table",
    );

    for (const [label, who] of [
      ["admin", admin],
      ["member", member],
      ["removed", removed],
      ["stranger", stranger],
    ] as const) {
      const reply = await who.call("/api/bands/reset-link", { bandId });
      assert.deepEqual(refusal(reply), [403, "not-creator"], `${label} is refused not-creator on reset-link (${js(reply.body)})`);
    }

    // Both live links still work before the creator resets.
    ok(await stranger.call("/api/bands/code", { code: creatorCode }), "creator code still previews before reset");
    ok(await stranger.call("/api/bands/code", { code: seededAdminCode }), "legacy admin code still previews before reset");

    const reset = ok(await creator.call("/api/bands/reset-link", { bandId }), "creator resets link");
    assert.equal(reset.stopped, 2, `reset-link stops both live links (stopped=${reset.stopped})`);

    for (const [label, code] of [
      ["creator", creatorCode],
      ["legacy admin", seededAdminCode],
    ] as const) {
      assert.deepEqual(refusal(await stranger.call("/api/bands/code", { code })), [410, "code-stopped"], `${label} code preview is stopped`);
      assert.deepEqual(refusal(await stranger.call("/api/bands/join", { code })), [410, "code-stopped"], `${label} code join is stopped`);
    }
  });

  // --------------------------------------------------------------------------
  // Case 4: Never-ending creator link works; after creator leaves -> code-stopped
  // --------------------------------------------------------------------------
  await check("4. Never-ending creator link previews and joins; after creator leaves it answers code-stopped", async () => {
    const leavingBandId = ok(await creator.call("/api/bands/create", { name: "Leaving Horizon" }), "creator creates band").bandId as string;
    const invite = ok(await creator.call("/api/codes", { kind: "band", bandId: leavingBandId }), "creator mints never-ending link");
    assert.ok(invite.expiresAt - Date.now() >= NINE_YEARS_MS, "link is never-ending");

    ok(await admin.call("/api/bands/join", { code: invite.code }), "admin joins");
    ok(await creator.call("/api/bands/make-admin", { bandId: leavingBandId, userId: admin.userId }), "admin promoted so creator can leave");

    const previewBefore = ok(await joiner.call("/api/bands/code", { code: invite.code }), "preview works while creator is active");
    assert.deepEqual(previewBefore, { name: "Leaving Horizon", invitedBy: creator.name, member: false }, "preview shows band and creator");
    ok(await joiner.call("/api/bands/join", { code: invite.code }), "join works while creator is active");

    ok(await creator.call("/api/bands/leave", { bandId: leavingBandId }), "creator leaves band");

    assert.deepEqual(refusal(await stranger.call("/api/bands/code", { code: invite.code })), [410, "code-stopped"], "preview answers code-stopped after creator left");
    assert.deepEqual(refusal(await stranger.call("/api/bands/join", { code: invite.code })), [410, "code-stopped"], "join answers code-stopped after creator left");
    assert.deepEqual(refusal(await creator.call("/api/codes", { kind: "band", bandId: leavingBandId })), [403, "not-creator"], "former creator cannot mint invite after leaving");
    assert.deepEqual(refusal(await creator.call("/api/bands/reset-link", { bandId: leavingBandId })), [403, "not-creator"], "former creator cannot reset link after leaving");
  });

  // --------------------------------------------------------------------------
  // Case 5: Legacy admin link (7-day life, Q-A): active admin joins, demoted -> code-stopped, ended -> code-ended
  // --------------------------------------------------------------------------
  await check("5. Legacy admin link (7-day life): joins while active admin, code-stopped once demoted, code-ended after own end", async () => {
    const legacyBandId = ok(await creator.call("/api/bands/create", { name: "Legacy Bridge" }), "creator creates band").bandId as string;
    const creatorInvite = ok(await creator.call("/api/codes", { kind: "band", bandId: legacyBandId }), "creator invite").code as string;
    ok(await admin.call("/api/bands/join", { code: creatorInvite }), "admin joins");
    ok(await creator.call("/api/bands/make-admin", { bandId: legacyBandId, userId: admin.userId }), "admin promoted");

    const seeded = await withDoDb(
      stateDir,
      apiRef,
      allPhones,
      apiVars,
      (db) => hasTable(db, "codes"),
      async (db) => {
        const now = Date.now();
        const insert = db.prepare(
          `INSERT INTO codes (code_id, kind, target_id, created_by, nonce, expires_at, stopped_at, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
        );
        // Live 7-day legacy admin link (not killed early, not extended).
        const liveFields: CodeFields = { kind: "band", codeId: randomB64(12), expiresAt: now + 15 * 60 * 1000, nonce: randomB64(6) };
        insert.run(liveFields.codeId, liveFields.kind, legacyBandId, admin.userId, liveFields.nonce, liveFields.expiresAt, liveFields.expiresAt - WEEK_MS);
        // Ended 7-day legacy admin link.
        const endedFields: CodeFields = { kind: "band", codeId: randomB64(12), expiresAt: now - 60 * 1000, nonce: randomB64(6) };
        insert.run(endedFields.codeId, endedFields.kind, legacyBandId, admin.userId, endedFields.nonce, endedFields.expiresAt, endedFields.expiresAt - WEEK_MS);
        // Non-legacy (10-year) admin link: must NEVER work because only short-lived legacy admin links are grandfathered.
        const longFields: CodeFields = { kind: "band", codeId: randomB64(12), expiresAt: now + TEN_YEARS_MS, nonce: randomB64(6) };
        insert.run(longFields.codeId, longFields.kind, legacyBandId, admin.userId, longFields.nonce, longFields.expiresAt, now);
        return {
          liveCode: await signCode(liveFields),
          endedCode: await signCode(endedFields),
          longCode: await signCode(longFields),
        };
      },
      "Directory codes table",
    );

    // Non-legacy admin link is refused code-stopped even while admin is active.
    assert.deepEqual(refusal(await joiner2.call("/api/bands/code", { code: seeded.longCode })), [410, "code-stopped"], "non-legacy admin link is refused code-stopped");
    assert.deepEqual(refusal(await joiner2.call("/api/bands/join", { code: seeded.longCode })), [410, "code-stopped"], "non-legacy admin link cannot join");

    // Ended legacy admin link answers code-ended (never extended).
    assert.deepEqual(refusal(await joiner2.call("/api/bands/code", { code: seeded.endedCode })), [410, "code-ended"], "ended legacy admin link preview answers code-ended");
    assert.deepEqual(refusal(await joiner2.call("/api/bands/join", { code: seeded.endedCode })), [410, "code-ended"], "ended legacy admin link join answers code-ended");

    // Live legacy admin link previews and joins while maker is an active admin (never killed early).
    const preview = ok(await joiner.call("/api/bands/code", { code: seeded.liveCode }), "live legacy admin link previews while active admin");
    assert.deepEqual(preview, { name: "Legacy Bridge", invitedBy: admin.name, member: false }, "preview shows band and legacy admin inviter");
    const joined = ok(await joiner.call("/api/bands/join", { code: seeded.liveCode }), "live legacy admin link joins while active admin");
    assert.equal(joined.role, "member", "joiner enters as member");

    // Once the maker is demoted to member, the legacy admin link answers code-stopped.
    ok(await creator.call("/api/bands/remove-admin", { bandId: legacyBandId, userId: admin.userId }), "creator demotes admin");
    assert.deepEqual(refusal(await joiner2.call("/api/bands/code", { code: seeded.liveCode })), [410, "code-stopped"], "demoted legacy admin link preview answers code-stopped");
    assert.deepEqual(refusal(await joiner2.call("/api/bands/join", { code: seeded.liveCode })), [410, "code-stopped"], "demoted legacy admin link join answers code-stopped");
  });

  // --------------------------------------------------------------------------
  // Case 6: Assign: creator shares a setlist 200; admin and member not-creator
  // --------------------------------------------------------------------------
  await check("6. Assign: creator shares a setlist 200; admin and member not-creator", async () => {
    // share-song remains open to regular members (Q-E).
    const song = ok(
      await member.call("/api/bands/library/share-song", {
        bandId,
        song: sampleSong("Member Groove", "Playing through the night"),
        choice: "public",
        localId: null,
      }),
      "member can still share a song",
    );
    const payload = { bandId, name: "Midnight Encore", songIds: [song.songId], tags: ["Live"], choice: "public", localId: null };

    const creatorShare = ok(await creator.call("/api/bands/library/share-setlist", payload), "creator shares setlist 200");
    assert.equal(creatorShare.name, "Midnight Encore", "creator setlist stored");

    for (const [label, who] of [
      ["admin", admin],
      ["member", member],
      ["removed", removed],
      ["stranger", stranger],
    ] as const) {
      const reply = await who.call("/api/bands/library/share-setlist", { ...payload, name: `${label} Attempt` });
      assert.deepEqual(refusal(reply), [403, "not-creator"], `${label} is refused not-creator on share-setlist (${js(reply.body)})`);
    }

    // Demoted creator can still assign a setlist.
    ok(await admin.call("/api/bands/remove-admin", { bandId, userId: creator.userId }), "demote creator");
    try {
      const demotedShare = ok(
        await creator.call("/api/bands/library/share-setlist", { ...payload, name: "Demoted Creator Set" }),
        "demoted creator still shares setlist",
      );
      assert.equal(demotedShare.name, "Demoted Creator Set", "demoted creator setlist stored");
    } finally {
      ok(await admin.call("/api/bands/make-admin", { bandId, userId: creator.userId }), "reinstate creator");
    }
  });

  // --------------------------------------------------------------------------
  // Case 7: Earlier member-shared setlist (seeded) keeps sharer's edit/unshare, the creator may edit it, an admin gets not-yours
  // --------------------------------------------------------------------------
  await check("7. Member's setlist shared before the gate (seeded) still takes edit-setlist and unshare-setlist from sharer, edit-setlist from creator, and not-yours from an admin", async () => {
    // Confirm the gate is active for new member setlists.
    assert.deepEqual(
      refusal(await member.call("/api/bands/library/share-setlist", { bandId, name: "Blocked New Set", songIds: [], tags: [], choice: "public", localId: null })),
      [403, "not-creator"],
      "member cannot share a new setlist",
    );

    const seededSetlistId = `setlist_${randomB64(16)}`;
    await withDoDb(
      stateDir,
      apiRef,
      allPhones,
      apiVars,
      (db) =>
        hasTable(db, "meta") &&
        hasTable(db, "band_setlists") &&
        (db.prepare(`SELECT name FROM meta WHERE id = 1`).get() as { name?: string } | undefined)?.name === bandName,
      (db) => {
        const now = Date.now() - DAY_MS;
        const origId = `orig_${randomB64(16)}`;
        const shareId = `${bandId}/${seededSetlistId}`;
        db.prepare(`INSERT INTO shares (id, owner_id, parent_id, choice) VALUES (?, ?, NULL, 'public')`).run(origId, member.userId);
        db.prepare(`INSERT INTO shares (id, owner_id, parent_id, choice) VALUES (?, ?, ?, 'public')`).run(shareId, member.userId, origId);
        db.prepare(
          `INSERT INTO band_setlists (setlist_id, share_id, name, song_ids, tags, shared_by, local_id, shared_at, updated_by, updated_at, rev) VALUES (?, ?, ?, '[]', '[]', ?, NULL, ?, ?, ?, 1)`,
        ).run(seededSetlistId, shareId, "Earlier Member Set", member.userId, now, member.userId, now);
      },
      `Room DB for ${bandName}`,
    );

    // An admin who neither shared it nor created the band gets not-yours on edit-setlist and unshare-setlist.
    assert.deepEqual(
      refusal(await admin.call("/api/bands/library/edit-setlist", { bandId, setlistId: seededSetlistId, base: 1, name: "Hijacked", songIds: [], tags: [] })),
      [403, "not-yours"],
      "admin gets not-yours editing member's earlier setlist",
    );
    assert.deepEqual(
      refusal(await admin.call("/api/bands/library/unshare-setlist", { bandId, setlistId: seededSetlistId })),
      [403, "not-yours"],
      "admin gets not-yours unsharing member's earlier setlist",
    );

    // The creator may edit it (check:band-db-truth covers the creator removing one).
    const byCreator = ok(
      await creator.call("/api/bands/library/edit-setlist", { bandId, setlistId: seededSetlistId, base: 1, name: "Earlier Member Set, Fixed", songIds: [], tags: [] }),
      "creator edits member's earlier setlist",
    );
    assert.deepEqual([byCreator.name, byCreator.rev, byCreator.sharedBy], ["Earlier Member Set, Fixed", 2, member.userId], "creator's edit saved with rev 2, still the member's share");

    // Original sharer (member) can still edit and unshare it.
    const edited = ok(
      await member.call("/api/bands/library/edit-setlist", { bandId, setlistId: seededSetlistId, base: 2, name: "Earlier Member Set Revised", songIds: [], tags: ["Acoustic"] }),
      "sharer edits earlier member setlist",
    );
    assert.deepEqual([edited.name, edited.rev], ["Earlier Member Set Revised", 3], "edit saved with rev 3");

    ok(await member.call("/api/bands/library/unshare-setlist", { bandId, setlistId: seededSetlistId }), "sharer unshares earlier member setlist");
    const lib = ok(await creator.call("/api/bands/library", { bandId }), "read band library");
    assert.equal((lib.setlists as { setlistId: string }[]).some((s) => s.setlistId === seededSetlistId), false, "unshared setlist is gone");
  });

  // --------------------------------------------------------------------------
  // Case 8: No refusal body carries a band name, member name, or setlist name
  // --------------------------------------------------------------------------
  await check("8. No refusal body carries a band name, member name or setlist name", async () => {
    const forbidden = [
      bandName,
      "Velvet",
      "Horizon",
      creator.name,
      "Terry",
      "Bass",
      admin.name,
      "Mike",
      "Keys",
      member.name,
      "Dana",
      "Drums",
      removed.name,
      "Ann",
      "Horn",
      stranger.name,
      "Lee",
      "Sax",
      "SecretSetlistName",
    ];
    const refusals: [string, Reply][] = [
      ["admin invite", await admin.call("/api/codes", { kind: "band", bandId })],
      ["member invite", await member.call("/api/codes", { kind: "band", bandId })],
      ["removed invite", await removed.call("/api/codes", { kind: "band", bandId })],
      ["stranger invite", await stranger.call("/api/codes", { kind: "band", bandId })],
      ["admin reset-link", await admin.call("/api/bands/reset-link", { bandId })],
      ["member reset-link", await member.call("/api/bands/reset-link", { bandId })],
      ["removed reset-link", await removed.call("/api/bands/reset-link", { bandId })],
      ["stranger reset-link", await stranger.call("/api/bands/reset-link", { bandId })],
      ["admin share-setlist", await admin.call("/api/bands/library/share-setlist", { bandId, name: "SecretSetlistName", songIds: [], tags: [], choice: "public", localId: null })],
      ["member share-setlist", await member.call("/api/bands/library/share-setlist", { bandId, name: "SecretSetlistName", songIds: [], tags: [], choice: "public", localId: null })],
      ["removed share-setlist", await removed.call("/api/bands/library/share-setlist", { bandId, name: "SecretSetlistName", songIds: [], tags: [], choice: "public", localId: null })],
      ["stranger share-setlist", await stranger.call("/api/bands/library/share-setlist", { bandId, name: "SecretSetlistName", songIds: [], tags: [], choice: "public", localId: null })],
    ];
    for (const [label, reply] of refusals) {
      assert.deepEqual(refusal(reply), [403, "not-creator"], `${label} refused with 403 not-creator`);
      assert.deepEqual(Object.keys(reply.body), ["error"], `${label} body has only error key (${js(reply.body)})`);
      const text = js(reply.body).toLowerCase();
      for (const word of forbidden) {
        assert.equal(text.includes(word.toLowerCase()), false, `${label} refusal body leaks "${word}": ${js(reply.body)}`);
      }
    }
  });
} finally {
  if (apiRef.current) await apiRef.current.worker.dispose();
  rmSync(stateDir, { recursive: true, force: true });
}

// ============================================================================
// Part 2: Phone UI check + standard UI proof (case 9)
// ============================================================================
await check("9. Phone UI: admin/member band page words, no /api/codes call, creator-left words, Make admin words, builder band list, and UI proof", async () => {
  let apiBase = "";
  const site = await openSite(root, "check-band-creator-gates", () => apiBase);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
  apiBase = base;
  try {
    const app = await appPage(site);
    const appCalls = (path: string, body: object) =>
      site.evaluate<Reply>(
        `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      );

    await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__codeCalls = []; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/codes")) window.__codeCalls.push(url); return real(input, init); }; }`,
    });

    const size = async (width: number, height = 844) => {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 820 });
      await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };
    const theme = async (look: "day" | "stage") => {
      await site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
      await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };
    const shot = async (name: string) => {
      if (!SHOTS) return;
      mkdirSync(SHOTS, { recursive: true });
      const reply: { data: string } = await site.send("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64"));
    };
    const contrastRatio = (selector: string) =>
      site.evaluate<{ ratio: number; fg: string; bg: string }>(`(() => {
        const parse = (s) => {
          const m = /rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/.exec(s);
          return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : [0, 0, 0, 0];
        };
        const lum = ([r, g, b]) => {
          const lin = [r, g, b].map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
          return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
        };
        const el = ${selector};
        if (!el) return { ratio: 0, fg: "missing", bg: "missing" };
        const fg = getComputedStyle(el).color;
        let bg = "rgb(255, 255, 255)";
        let cur = el;
        while (cur) {
          const c = getComputedStyle(cur).backgroundColor;
          const p = parse(c);
          if (p[3] > 0.5) { bg = c; break; }
          cur = cur.parentElement;
        }
        const l1 = lum(parse(fg)), l2 = lum(parse(bg));
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        return { ratio: Math.round(ratio * 100) / 100, fg, bg };
      })()`);
    const buttonHeight = (expr: string) =>
      site.evaluate<{ h: number; w: number; left: number; right: number } | null>(`(() => {
        const el = ${expr};
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { h: r.height, w: r.width, left: r.left, right: r.right };
      })()`);

    // Sign up Sam Rivera on the phone.
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall");
    await app.signUp("Sam Rivera");
    const samId = await site.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((b) => b.account.userId)`);

    // Create peers on the server.
    const terry = await passwordPlayer(base, origin, "Terry Bass", "terrygate");
    const mike = await passwordPlayer(base, origin, "Mike Keys", "mikegate");
    const dana = await passwordPlayer(base, origin, "Dana Drums", "danagate");
    const pat = await passwordPlayer(base, origin, "Pat Vox", "patgate");

    // 1) Sam creates "Sam's Own Band".
    const samsBand = ok(await appCalls("/api/bands/create", { name: "Sam's Own Band" }), "Sam creates own band").bandId as string;

    // 2) Terry creates "Terry's Band"; Sam and Mike join; Terry makes Sam an admin (not creator!).
    const terrysBand = ok(await terry.call("/api/bands/create", { name: "Terry's Band" }), "Terry creates band").bandId as string;
    const terryCode = ok(await terry.call("/api/codes", { kind: "band", bandId: terrysBand }), "Terry invite").code as string;
    ok(await appCalls("/api/bands/join", { code: terryCode }), "Sam joins Terry's Band");
    ok(await mike.call("/api/bands/join", { code: terryCode }), "Mike joins Terry's Band");
    ok(await terry.call("/api/bands/make-admin", { bandId: terrysBand, userId: samId }), "Terry makes Sam admin");

    // 3) Dana creates "Dana's Band"; Sam joins as a regular member.
    const danasBand = ok(await dana.call("/api/bands/create", { name: "Dana's Band" }), "Dana creates band").bandId as string;
    const danaCode = ok(await dana.call("/api/codes", { kind: "band", bandId: danasBand }), "Dana invite").code as string;
    ok(await appCalls("/api/bands/join", { code: danaCode }), "Sam joins Dana's Band");

    // 4) Pat creates "Founder Left Band"; Sam joins, becomes admin, then Pat leaves.
    const leftBand = ok(await pat.call("/api/bands/create", { name: "Founder Left Band" }), "Pat creates band").bandId as string;
    const patCode = ok(await pat.call("/api/codes", { kind: "band", bandId: leftBand }), "Pat invite").code as string;
    ok(await appCalls("/api/bands/join", { code: patCode }), "Sam joins Founder Left Band");
    ok(await pat.call("/api/bands/make-admin", { bandId: leftBand, userId: samId }), "Pat makes Sam admin");
    ok(await pat.call("/api/bands/leave", { bandId: leftBand }), "Pat leaves Founder Left Band");

    const openBandMembers = async (id: string) => {
      await site.evaluate(`location.hash = "#/songs"`);
      await app.until(`!document.querySelector(".band-page")`, "band page closed");
      await site.evaluate(`location.hash = ${js(`#/band/${id}?s=members`)}`);
      await app.until(`${bandPageReady(id)} && document.querySelectorAll(".band-page .bands-members li").length > 0`, `band ${id} members`, 15000);
    };

    // ---- Admin's band page (Terry's Band): Make admin words, invite sheet words, no /api/codes, UI proof ----
    await site.evaluate(`window.__codeCalls = []`);
    await openBandMembers(terrysBand);
    await settle(600);
    assert.deepEqual(await site.evaluate<string[]>("window.__codeCalls"), [], "opening admin's band page sent no /api/codes request");

    // Check Make admin question on Mike Keys' row (Sam is admin of Terry's Band).
    const mikeMakeAdminBtn = `[...document.querySelectorAll(".band-page .bands-members li")].find((li) => li.textContent.includes("Mike Keys"))?.querySelectorAll("button")`;
    await site.evaluate(`([...(${mikeMakeAdminBtn} ?? [])].find((b) => b.textContent.trim() === "Make admin")).click()`);
    await app.until(
      `(document.querySelector(".band-page .member-ask")?.textContent ?? "").trim() === ${js(WORDS.makeAdminAsk("Mike Keys"))}`,
      "Make admin asks updated question without invite",
      5000,
    );
    await site.evaluate(`([...(${mikeMakeAdminBtn} ?? [])].find((b) => b.textContent.trim() === "Keep")).click()`);

    // Open invite sheet on admin's band page.
    await openBandInvite(site);
    await app.until(inviteShown(), "admin invite sheet", 5000);
    await settle(600);
    const adminInviteNote = await site.evaluate<string>(`(document.querySelector(".band-invite-sheet .account-note")?.textContent ?? "").trim()`);
    assert.equal(adminInviteNote, WORDS.askCreator("Terry Bass"), "admin invite sheet shows creator's name words");
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".band-invite-sheet .codes-qr")`), false, "admin sees no QR code");
    assert.equal(await site.evaluate<boolean>(`!!(${RESET_LINK_BUTTON})`), false, "admin sees no Reset link button");
    assert.deepEqual(await site.evaluate<string[]>("window.__codeCalls"), [], "admin opening invite sheet sent no /api/codes request");

    // UI proof for admin's invite sheet (344, 360, 412, 884 px; stage & day; contrast; >= 44 px tap boxes; no horizontal scroll).
    const widths = [344, 360, 412, 884];
    for (const look of ["stage", "day"] as const) {
      await theme(look);
      for (const width of widths) {
        await size(width);
        const scrollOk = await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`);
        assert.equal(scrollOk, true, `admin invite sheet has no horizontal scroll at ${width}px ${look}`);
        for (const [label, expr] of [
          ["Close (×)", `document.querySelector(".band-invite-sheet [aria-label=Close]")`],
          ["Close", `[...document.querySelectorAll(".band-invite-sheet button")].find((b) => b.textContent.trim() === "Close")`],
        ] as const) {
          const box = await buttonHeight(expr);
          assert.ok(box && box.h >= 44 && box.left >= 0 && box.right <= width + 0.5, `admin ${label} tap box >= 44px at ${width}px ${look} (${js(box)})`);
        }
        if (width === 360) {
          const c = await contrastRatio(`document.querySelector(".band-invite-sheet .account-note")`);
          assert.ok(c.ratio >= 4.5, `admin invite sheet words contrast >= 4.5 in ${look} (got ${c.ratio}, fg=${c.fg}, bg=${c.bg})`);
          await shot(`admin-qr-${width}-${look}`);
        }
      }
    }
    await closeBandInvite(site);

    // ---- Member's band page (Dana's Band): invite sheet words, no /api/codes, UI proof ----
    await size(360);
    await theme("stage");
    await openBandMembers(danasBand);
    await openBandInvite(site);
    await app.until(inviteShown(), "member invite sheet", 5000);
    await settle(400);
    assert.equal(
      await site.evaluate<string>(`(document.querySelector(".band-invite-sheet .account-note")?.textContent ?? "").trim()`),
      WORDS.askCreator("Dana Drums"),
      "member invite sheet shows creator's name words",
    );
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".band-invite-sheet .codes-qr")`), false, "member sees no QR code");
    assert.equal(await site.evaluate<boolean>(`!!(${RESET_LINK_BUTTON})`), false, "member sees no Reset link button");
    assert.deepEqual(await site.evaluate<string[]>("window.__codeCalls"), [], "member opening invite sheet sent no /api/codes request");
    for (const look of ["stage", "day"] as const) {
      await theme(look);
      for (const width of widths) {
        await size(width);
        assert.equal(await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`), true, `member invite sheet has no horizontal scroll at ${width}px ${look}`);
        for (const [label, expr] of [
          ["Close (×)", `document.querySelector(".band-invite-sheet [aria-label=Close]")`],
          ["Close", `[...document.querySelectorAll(".band-invite-sheet button")].find((b) => b.textContent.trim() === "Close")`],
        ] as const) {
          const box = await buttonHeight(expr);
          assert.ok(box && box.h >= 44 && box.left >= 0 && box.right <= width + 0.5, `member ${label} tap box >= 44px at ${width}px ${look} (${js(box)})`);
        }
        if (width === 360) {
          const c = await contrastRatio(`document.querySelector(".band-invite-sheet .account-note")`);
          assert.ok(c.ratio >= 4.5, `member invite sheet words contrast >= 4.5 in ${look} (got ${c.ratio}, fg=${c.fg}, bg=${c.bg})`);
          await shot(`member-qr-${width}-${look}`);
        }
      }
    }
    await closeBandInvite(site);

    // ---- Creator-left band page (Founder Left Band): creator gone words, no /api/codes ----
    await size(360);
    await openBandMembers(leftBand);
    await openBandInvite(site);
    await app.until(inviteShown(), "creator-left invite sheet", 5000);
    await settle(400);
    assert.equal(
      await site.evaluate<string>(`(document.querySelector(".band-invite-sheet .account-note")?.textContent ?? "").trim()`),
      WORDS.creatorGone,
      "creator-left invite sheet shows creator-gone words",
    );
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".band-invite-sheet .codes-qr")`), false, "creator-left sees no QR code");
    assert.equal(await site.evaluate<boolean>(`!!(${RESET_LINK_BUTTON})`), false, "creator-left sees no Reset link button");
    assert.deepEqual(await site.evaluate<string[]>("window.__codeCalls"), [], "creator-left page sent no /api/codes request");
    await closeBandInvite(site);

    // ---- Builder's Share with a band list: shows ONLY Sam's Own Band (not Terry's, Dana's, or Founder Left) ----
    await site.evaluate(`location.hash = "#/setlists"`);
    await app.until(`!!document.querySelector(".setlists-mine .setlist-name-btn")`, "setlists Mine loaded", 15000);
    await site.evaluate(`document.querySelector(".setlists-mine .setlist-name-btn").click()`);
    await app.until(`!!document.querySelector(".setlist-builder .setlist-builder-share")`, "Share with a band button", 10000);
    await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-share").click()`);
    await app.until(`document.querySelectorAll(".setlist-builder .setlist-builder-band").length > 0`, "builder band list loaded", 15000);
    const shownBands = await site.evaluate<string[]>(
      `[...document.querySelectorAll(".setlist-builder .setlist-builder-band")].map((b) => b.textContent.trim())`,
    );
    assert.deepEqual(shownBands, ["Sam's Own Band"], `builder band list shows only the band Sam created (got ${js(shownBands)})`);

    // UI proof for builder's band list across 344, 360, 412, 884 px in stage and day themes.
    for (const look of ["stage", "day"] as const) {
      await theme(look);
      for (const width of widths) {
        await size(width);
        assert.equal(await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`), true, `builder share view has no horizontal scroll at ${width}px ${look}`);
        for (const [label, expr] of [
          ["Sam's Own Band", `document.querySelector(".setlist-builder .setlist-builder-band")`],
          ["Cancel", `[...document.querySelectorAll(".setlist-builder button")].find((b) => b.textContent.trim() === "Cancel")`],
        ] as const) {
          const box = await buttonHeight(expr);
          assert.ok(box && box.h >= 44 && box.left >= 0 && box.right <= width + 0.5, `builder ${label} tap box >= 44px at ${width}px ${look} (${js(box)})`);
        }
        if (width === 360) {
          const c = await contrastRatio(`document.querySelector(".setlist-builder .setlist-builder-band")`);
          assert.ok(c.ratio >= 4.5, `builder band row contrast >= 4.5 in ${look} (got ${c.ratio}, fg=${c.fg}, bg=${c.bg})`);
          await shot(`builder-bands-${width}-${look}`);
        }
      }
    }

    await check("10. Builder: a member of bands who created none of them is told only a band's creator can share setlists, not that they have no band", async () => {
      await size(360);
      await theme("stage");
      const samCode = ok(await appCalls("/api/codes", { kind: "band", bandId: samsBand }), "Sam's invite").code as string;
      ok(await terry.call("/api/bands/join", { code: samCode }), "Terry joins Sam's Own Band");
      ok(await appCalls("/api/bands/make-admin", { bandId: samsBand, userId: terry.userId }), "Sam makes Terry an admin");
      ok(await appCalls("/api/bands/leave", { bandId: samsBand }), "Sam leaves Sam's Own Band");
      const bands = (await site.evaluate<{ bands: { name: string; created?: boolean }[] }>(`fetch("/api/bands").then((r) => r.json())`)).bands;
      assert.deepEqual(
        bands.map((band) => [band.name, band.created === true]).sort(),
        [["Dana's Band", false], ["Founder Left Band", false], ["Terry's Band", false]],
        "Sam is in three bands and created none of them",
      );
      await site.evaluate(`location.hash = "#/songs"`);
      await app.until(`!document.querySelector(".setlist-builder")`, "builder closed", 10000);
      await site.evaluate(`location.hash = "#/setlists"`);
      await app.until(`!!document.querySelector(".setlists-mine .setlist-name-btn")`, "setlists Mine loaded again", 15000);
      await site.evaluate(`document.querySelector(".setlists-mine .setlist-name-btn").click()`);
      await app.until(`!!document.querySelector(".setlist-builder .setlist-builder-share")`, "Share with a band button again", 10000);
      await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-share").click()`);
      const note = `(document.querySelector(".setlist-builder-share-view .account-note[role=status]")?.textContent ?? "").trim()`;
      const view = `(document.querySelector(".setlist-builder-share-view")?.textContent ?? "(no share view)").trim()`;
      await app.until(`${note} !== "" && ${note} !== ${js(WORDS.shareLoading)}`, "builder share view settled", 15000).catch(async (error) => {
        throw new Error(`${error instanceof Error ? error.message : error}; the share view says ${js(await site.evaluate<string>(view))}`);
      });
      const shown = await site.evaluate<string>(note);
      assert.equal(shown, WORDS.shareNotCreator, `the builder names why there is no band to pick (got ${js(shown)})`);
      assert.equal(await site.evaluate<number>(`document.querySelectorAll(".setlist-builder .setlist-builder-band").length`), 0, "no band is offered");
      for (const look of ["stage", "day"] as const) {
        await theme(look);
        for (const width of widths) {
          await size(width);
          assert.equal(await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`), true, `not-creator builder words have no horizontal scroll at ${width}px ${look}`);
          if (width === 360) {
            const c = await contrastRatio(`document.querySelector(".setlist-builder-share-view .account-note")`);
            assert.ok(c.ratio >= 4.5, `not-creator builder words contrast >= 4.5 in ${look} (got ${c.ratio}, fg=${c.fg}, bg=${c.bg})`);
            await shot(`builder-not-creator-${width}-${look}`);
          }
        }
      }
    });
  } finally {
    await site.close();
    await worker.dispose();
  }
});

console.log(failed ? `\ncheck:band-creator-gates: ${failed} failed` : "\ncheck:band-creator-gates: all passed");
process.exit(failed ? 1 : 0);
