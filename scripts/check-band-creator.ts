import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { Phone, startApi } from "./api-session.ts";

/**
 * check:band-creator — API-level check for additive creator flags and band setlist count.
 * Two players (Terry Bass, Mike Keys) against the real Worker under Miniflare:
 * 1. Maker's /api/bands row has created: true; joined member's has created: false.
 * 2. /api/bands setlists counts 0, then 1 after a share, then 0 after the unshare.
 * 3. /api/bands/open names createdBy, marks exactly one member row creator: true, and preserves member order.
 * 4. An admin who did not create the band has created: false after make-admin.
 * 5. After the creator leaves (another admin exists), createdBy stays their id, no row has creator: true, and nobody's created is true.
 * 6. A DM room and a removed member get no band view, as today.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };
type MemberRow = { userId: string; name: string; role: string; creator?: true };
type BandSummaryRow = { bandId: string; name: string; role: string; members: number; created?: boolean; setlists?: number };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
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

async function player(base: string, name: string) {
  const phone = new Phone(base);
  const made = ok(await phone.createAccount(name), `${name} signs up`);
  return Object.assign(phone, { name, userId: made.account.userId as string });
}
type Player = Awaited<ReturnType<typeof player>>;

async function bandsFor(who: Player): Promise<BandSummaryRow[]> {
  return ok(await who.call("/api/bands"), `${who.name} lists bands`).bands as BandSummaryRow[];
}

async function bandRow(who: Player, bandId: string): Promise<BandSummaryRow> {
  const row = (await bandsFor(who)).find((band) => band.bandId === bandId);
  assert.ok(row, `${who.name} sees ${bandId} on /api/bands`);
  return row;
}

async function makeBandWithMember(maker: Player, joiner: Player, name: string) {
  const created = ok(await maker.call("/api/bands/create", { name }), `${maker.name} creates ${name}`);
  const bandId = created.bandId as string;
  const code = ok(await maker.call("/api/codes", { kind: "band", bandId }), `${maker.name} makes invite`).code as string;
  const joined = ok(await joiner.call("/api/bands/join", { code }), `${joiner.name} joins ${name}`);
  return { bandId, created, joined };
}

function assertCreatorFlags(view: Record<string, Loose>, expectedCreatorId: string, expectedCreated: boolean, creatorActive: boolean, label: string) {
  assert.equal(view.createdBy, expectedCreatorId, `${label}: createdBy is ${expectedCreatorId}`);
  assert.equal(view.created, expectedCreated, `${label}: created is ${expectedCreated}`);
  const members = view.members as MemberRow[];
  const marked = members.filter((m) => m.creator === true);
  if (creatorActive) {
    assert.deepEqual(
      marked.map((m) => m.userId),
      [expectedCreatorId],
      `${label}: exactly one member row has creator: true`,
    );
  } else {
    assert.deepEqual(marked, [], `${label}: no member row has creator: true`);
  }
  for (const m of members) {
    if (m.userId !== expectedCreatorId || !creatorActive) {
      assert.equal("creator" in m, false, `${label}: non-creator ${m.name} does not carry creator`);
    }
  }
}

async function workerModule<T>(entry: string): Promise<{ mod: T; cleanup: () => void }> {
  const bundled = await build({
    stdin: { contents: entry, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    external: ["cloudflare:workers"],
    logLevel: "silent",
  });
  const dir = mkdtempSync(join(tmpdir(), "check-band-creator-"));
  const file = join(dir, "worker.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  const mod = (await import(pathToFileURL(file).href)) as T;
  return { mod, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

const { worker, base } = await startApi({ ACCOUNT_REQUIRED: "1" });
try {
  const terry = await player(base, "Terry Bass");
  const mike = await player(base, "Mike Keys");

  await check("1. maker's /api/bands row has created: true; joined member's has created: false", async () => {
    const { bandId, created, joined } = await makeBandWithMember(terry, mike, "Creator List Band");
    assertCreatorFlags(created, terry.userId, true, true, "create reply");
    assertCreatorFlags(joined, terry.userId, false, true, "join reply");

    const terryRow = await bandRow(terry, bandId);
    const mikeRow = await bandRow(mike, bandId);
    assert.equal(terryRow.created, true, "maker's /api/bands row has created: true");
    assert.equal(mikeRow.created, false, "joined member's /api/bands row has created: false");
    assert.equal(terryRow.role, "admin", "maker is admin");
    assert.equal(mikeRow.role, "member", "joiner is member");
    assert.equal(terryRow.members, 2, "two active members");
  });

  await check("2. setlists counts 0, then 1 after a share, then 0 after the unshare", async () => {
    const { bandId } = await makeBandWithMember(terry, mike, "Setlist Count Band");
    assert.equal((await bandRow(terry, bandId)).setlists, 0, "maker sees 0 setlists before sharing");
    assert.equal((await bandRow(mike, bandId)).setlists, 0, "member sees 0 setlists before sharing");

    const shared = ok(
      await terry.call("/api/bands/library/share-setlist", {
        bandId,
        name: "Friday Night Set",
        songIds: [],
        tags: [],
        choice: "public",
        localId: null,
      }),
      "share a setlist",
    );
    const setlistId = shared.setlistId as string;
    assert.equal((await bandRow(terry, bandId)).setlists, 1, "maker sees 1 setlist after sharing");
    assert.equal((await bandRow(mike, bandId)).setlists, 1, "member sees 1 setlist after sharing");

    ok(await terry.call("/api/bands/library/unshare-setlist", { bandId, setlistId }), "unshare the setlist");
    assert.equal((await bandRow(terry, bandId)).setlists, 0, "maker sees 0 setlists after unsharing");
    assert.equal((await bandRow(mike, bandId)).setlists, 0, "member sees 0 setlists after unsharing");
  });

  await check("3. open names createdBy, marks exactly one member row creator: true, and keeps member order", async () => {
    const { bandId } = await makeBandWithMember(terry, mike, "Open Order Band");

    const terryOpen = ok(await terry.call("/api/bands/open", { bandId }), "maker opens band");
    assertCreatorFlags(terryOpen, terry.userId, true, true, "maker open");
    assert.deepEqual(
      (terryOpen.members as MemberRow[]).map((m) => m.userId),
      [terry.userId, mike.userId],
      "admin comes before member, same order as on base",
    );

    const mikeOpen = ok(await mike.call("/api/bands/open", { bandId }), "member opens band");
    assertCreatorFlags(mikeOpen, terry.userId, false, true, "member open");
    assert.deepEqual(
      (mikeOpen.members as MemberRow[]).map((m) => m.userId),
      [terry.userId, mike.userId],
      "member sees the same member order",
    );

    const settingsReply = ok(await terry.call("/api/bands/settings", { bandId, scrollWithLeader: true }), "maker changes settings");
    assertCreatorFlags(settingsReply, terry.userId, true, true, "settings reply");

    // Promote Mike Keys: both are admins, so display_name order puts Mike Keys before Terry Bass (same as base).
    const promoted = ok(await terry.call("/api/bands/make-admin", { bandId, userId: mike.userId }), "promote Mike Keys");
    assertCreatorFlags(promoted, terry.userId, true, true, "make-admin reply");
    const openAfterPromote = ok(await terry.call("/api/bands/open", { bandId }), "open after promote");
    assertCreatorFlags(openAfterPromote, terry.userId, true, true, "open after promote");
    assert.deepEqual(
      (openAfterPromote.members as MemberRow[]).map((m) => m.userId),
      [mike.userId, terry.userId],
      "two admins keep alphabetical display_name order (Mike Keys before Terry Bass), not creator-first",
    );
  });

  await check("4. an admin who did not create the band has created: false after make-admin", async () => {
    const { bandId } = await makeBandWithMember(terry, mike, "Admin Not Creator Band");
    const promoted = ok(await terry.call("/api/bands/make-admin", { bandId, userId: mike.userId }), "make Mike an admin");
    assertCreatorFlags(promoted, terry.userId, true, true, "make-admin reply");

    const mikeSummary = await bandRow(mike, bandId);
    assert.equal(mikeSummary.role, "admin", "Mike is an admin in /api/bands");
    assert.equal(mikeSummary.created, false, "non-creator admin still has created: false in /api/bands");

    const mikeOpen = ok(await mike.call("/api/bands/open", { bandId }), "Mike opens band as admin");
    assert.equal(mikeOpen.role, "admin", "Mike is an admin in open");
    assertCreatorFlags(mikeOpen, terry.userId, false, true, "non-creator admin open");

    const mikeSettings = ok(await mike.call("/api/bands/settings", { bandId, scrollWithLeader: true }), "Mike updates settings as admin");
    assertCreatorFlags(mikeSettings, terry.userId, false, true, "non-creator admin settings reply");

    const demoted = ok(await terry.call("/api/bands/remove-admin", { bandId, userId: mike.userId }), "demote Mike");
    assertCreatorFlags(demoted, terry.userId, true, true, "remove-admin reply");
  });

  await check("5. after the creator leaves, createdBy stays their id, no row has creator: true, and nobody has created: true", async () => {
    const { bandId } = await makeBandWithMember(terry, mike, "Creator Left Band");
    ok(await terry.call("/api/bands/make-admin", { bandId, userId: mike.userId }), "make Mike admin so creator can leave");
    ok(await terry.call("/api/bands/leave", { bandId }), "creator leaves band");

    assert.equal((await bandsFor(terry)).some((b) => b.bandId === bandId), false, "band is off the creator's /api/bands list");
    const creatorReopen = await terry.call("/api/bands/open", { bandId });
    assert.deepEqual([creatorReopen.status, creatorReopen.body.error], [403, "not-a-member"], "former creator cannot open the band");

    const mikeOpen = ok(await mike.call("/api/bands/open", { bandId }), "remaining admin opens band");
    assertCreatorFlags(mikeOpen, terry.userId, false, false, "remaining admin open after creator left");
    assert.deepEqual(
      (mikeOpen.members as MemberRow[]).map((m) => m.userId),
      [mike.userId],
      "only the remaining admin is in members",
    );

    const mikeSummary = await bandRow(mike, bandId);
    assert.equal(mikeSummary.role, "admin", "remaining member is admin");
    assert.equal(mikeSummary.created, false, "remaining admin has created: false in /api/bands");
  });

  await check("6. a DM room and a removed member get no band view, as today", async () => {
    const { bandId } = await makeBandWithMember(terry, mike, "Removed And DM Band");
    const dmRoomId = ok(await terry.call("/api/chat/dm", { userId: mike.userId }), "open DM between bandmates").roomId as string;
    assert.ok(dmRoomId.startsWith("dm_"), `DM room id starts with dm_ (${dmRoomId})`);

    for (const who of [terry, mike]) {
      const dmOpen = await who.call("/api/bands/open", { bandId: dmRoomId });
      assert.deepEqual([dmOpen.status, dmOpen.body.error], [400, "bad-request"], `${who.name} gets no band view for a DM room`);
      assert.equal("createdBy" in dmOpen.body, false, "DM refusal carries no createdBy");
      assert.equal("created" in dmOpen.body, false, "DM refusal carries no created");
      assert.equal("members" in dmOpen.body, false, "DM refusal carries no members");
      assert.equal((await bandsFor(who)).some((b) => b.bandId === dmRoomId), false, `DM room never appears on ${who.name}'s /api/bands`);
    }

    // Room-level guard: even if called directly on a DM room's SQLite store, bandRoom.summary returns null and bandRoom.view refuses.
    const { DatabaseSync } = await import("node:sqlite");
    const { mod, cleanup } = await workerModule<{
      createMemberTables: (sql: Loose) => void;
      createChatTables: (sql: Loose) => void;
      createLibraryTables: (sql: Loose) => void;
      chatRoom: { createDm: (band: Loose, people: [Loose, Loose], now: number) => void };
      bandRoom: { summary: (band: Loose, userId: string) => Loose; view: (band: Loose, userId: string) => Loose };
    }>(
      `export { createMemberTables, bandRoom } from "./worker/room-members.ts";
       export { createChatTables, chatRoom } from "./worker/room-chat.ts";
       export { createLibraryTables } from "./worker/room-library.ts";`,
    );
    try {
      const db = new DatabaseSync(":memory:");
      const sql = {
        exec(query: string, ...bindings: unknown[]) {
          const reads = /^\s*(SELECT|PRAGMA|WITH)\b/i.test(query) || /\bRETURNING\b/i.test(query);
          const rows = reads ? (db.prepare(query).all(...(bindings as never[])) as Record<string, unknown>[]) : [];
          if (!reads) db.prepare(query).run(...(bindings as never[]));
          return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
        },
      };
      mod.createMemberTables(sql);
      mod.createChatTables(sql);
      mod.createLibraryTables(sql);
      const dmStore = { sql, bandId: dmRoomId };
      mod.chatRoom.createDm(dmStore, [{ userId: terry.userId, name: terry.name }, { userId: mike.userId, name: mike.name }], Date.now());
      assert.equal(mod.bandRoom.summary(dmStore, terry.userId), null, "bandRoom.summary returns null for a DM room");
      assert.throws(() => mod.bandRoom.view(dmStore, terry.userId), /no-band/, "bandRoom.view refuses a DM room");
    } finally {
      cleanup();
    }

    // Remove Mike from the band: the admin's remove reply still carries creator flags; Mike gets no band view.
    const removed = ok(await terry.call("/api/bands/remove", { bandId, userId: mike.userId }), "Terry removes Mike");
    assertCreatorFlags(removed, terry.userId, true, true, "remove reply");
    assert.deepEqual(
      (removed.members as MemberRow[]).map((m) => m.userId),
      [terry.userId],
      "Mike is removed from members",
    );

    const mikeOpen = await mike.call("/api/bands/open", { bandId });
    assert.deepEqual([mikeOpen.status, mikeOpen.body.error], [403, "not-a-member"], "removed member gets no band view");
    assert.equal("createdBy" in mikeOpen.body, false, "removed-member refusal carries no createdBy");
    assert.equal("created" in mikeOpen.body, false, "removed-member refusal carries no created");
    assert.equal("members" in mikeOpen.body, false, "removed-member refusal carries no members");
    assert.equal((await bandsFor(mike)).some((b) => b.bandId === bandId), false, "removed band is off Mike's /api/bands");
  });
} finally {
  await worker.dispose();
}

console.log(failed ? `\n${failed} check(s) failed` : "\ncheck:band-creator passed");
process.exit(failed ? 1 : 0);
