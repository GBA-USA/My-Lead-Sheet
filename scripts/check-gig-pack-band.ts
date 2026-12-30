import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type Plugin } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import type { GigPack, StoredGigPack } from "../src/gig-pack.ts";
import { Phone, startApi, TEST_ORIGIN } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * A gig pack on a phone belongs to one band. The Worker lets an admin choose a new gig's id (`gig/plan { gigId }`), so two
 * bands can hold gigs under the same id, and the phone's `gigPacks` store is keyed by gig id alone. Every reader of a pack
 * names the band it reads for and gets nothing for a pack of another band:
 * - `packToShow(bandId, gigId)` and `packsOnPhone(userId, bandId, gigIds)` skip a stored pack whose `gig.bandId` is not
 *   the band asked about, or that has no `gig.bandId` at all (a corrupt row).
 * - `downloadPack(userId, bandId, gigId)` treats a held pack of another band as no pack: it stores the fresh one and never
 *   keeps or merges the other band's charts through `packToKeep`, whatever its pack rev.
 * - The gig view at `#/gig/<bandA>/<gigId>` never shows band B's songs, even with band B's pack on the phone under that id.
 *   It offers Get ready, which brings band A's pack.
 * A lineup pack still shows with no signal, and a guest pack whose pass the server calls revoked still leaves the phone.
 *
 * Part 1 runs the phone's real `src/gig-pack.ts` with IndexedDB swapped for a Map and its `api` sent to a real Worker.
 * Part 2 runs the real app in headless Chrome against the same kind of Worker.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const dayFromNow = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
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

const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { songs: (SongContent & { id: number })[] };
const content = (song: SongContent & { id: number }): SongContent => {
  const copy: Partial<typeof song> = { ...song };
  delete copy.id; // the band gives each share its own id
  return copy as SongContent;
};
const A_SONGS = seed.songs.slice(0, 3);
const B_SONGS = seed.songs.slice(3, 6);
const A_TITLES = A_SONGS.map((song) => song.title);
const B_TITLES = B_SONGS.map((song) => song.title);
assert.equal(new Set([...A_TITLES, ...B_TITLES]).size, 6, "the two bands' songs have six different titles");

type Reply = { status: number; body: Record<string, unknown> };
type Caller = { call(path: string, body: unknown): Promise<Reply> };

/** A band of `admin` with `members`, its songs shared and one setlist of them. */
async function bandWith(admin: Phone & { name: string }, name: string, members: Caller[], songs: typeof A_SONGS) {
  const made = await admin.call("/api/bands/create", { name });
  assert.equal(made.status, 200, `${admin.name} makes ${name} (${js(made.body)})`);
  const bandId = made.body.bandId as string;
  const code = (await admin.call("/api/codes", { kind: "band", bandId })).body.code as string;
  for (const member of members) assert.equal((await member.call("/api/bands/join", { code })).status, 200, `a member joins ${name}`);
  const songIds: string[] = [];
  for (const song of songs) {
    const reply = await admin.call("/api/bands/library/share-song", { bandId, song: content(song), choice: "public", localId: null });
    assert.equal(reply.status, 200, `${admin.name} shares ${song.title} (${js(reply.body)})`);
    songIds.push(reply.body.songId);
  }
  const setlist = await admin.call("/api/bands/library/share-setlist", {
    bandId,
    name: `${name} set`,
    songIds,
    tags: [],
    choice: "public",
    localId: null,
  });
  assert.equal(setlist.status, 200, `${admin.name} shares a setlist (${js(setlist.body)})`);
  return { bandId, setlistId: setlist.body.setlistId as string };
}

async function planGig(admin: Phone, bandId: string, setlistId: string, gigId: string, lineup: string[], name: string) {
  const reply = await admin.call("/api/bands/gig/plan", { bandId, setlistId, gigId, name, date: dayFromNow(5), lineup, leader: lineup[0] });
  assert.equal(reply.status, 200, `${name} is planned (${js(reply.body)})`);
  assert.equal(reply.body.gig.gigId, gigId, `${name} keeps the gig id its admin chose`);
  assert.equal(reply.body.gig.bandId, bandId, `${name} is its own band's gig`);
}

/** One export of the phone's code, bundled the way the phone gets it. */
async function loadPhone<T>(contents: string, plugins: Plugin[]): Promise<T> {
  const bundled = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    logLevel: "silent",
    plugins,
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-gig-pack-band-")), "phone.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

type PackPhone = {
  packToShow(bandId: string, gigId: string): Promise<GigPack | null>;
  packsOnPhone(userId: string, bandId: string, gigIds: string[]): Promise<Record<string, GigPack>>;
  downloadPack(userId: string, bandId: string, gigId: string): Promise<GigPack>;
  settleEndedPacks(userId: string, bandId: string, gigIds: string[]): Promise<void>;
  getFromPhone(store: string, key: string): Promise<StoredGigPack | undefined>;
  putOnPhone(store: string, key: string, value: unknown): Promise<void>;
};

/**
 * A fresh phone: the real `src/gig-pack.ts`, its IndexedDB a Map of its own, its `api` sent through `answer`, which a
 * case swaps to go offline or to have the server refuse a guest pass. `calls` lists every path it asked.
 */
async function packPhone(who: Caller) {
  const tag = `p${Math.random().toString(36).slice(2)}`;
  const stubs: Record<string, string> = {
    "./phone-db": `const held = new Map();
      export const claimPhone = async () => {};
      export const getFromPhone = async (_store, key) => structuredClone(held.get(key));
      export const putOnPhone = async (_store, key, value) => void held.set(key, structuredClone(value));
      export const dropGigPacks = async (gone) => { for (const [key, pack] of held) if (gone(pack)) held.delete(key); };`,
    "./sign-in-methods": `export class ApiError extends Error { constructor(reason, status) { super(reason); this.reason = reason; this.status = status; } }
      export const api = async (path, body) => {
        const phone = globalThis.__packPhones[${js(tag)}];
        phone.calls.push(path);
        let reply;
        try { reply = await phone.answer(path, body); } catch { throw new ApiError("offline", 0); }
        if (reply.status !== 200) throw new ApiError(reply.body?.error ?? "offline", reply.status);
        return reply.body;
      };`,
  };
  const stub: Plugin = {
    name: "phone-stubs",
    setup(on) {
      on.onResolve({ filter: /(phone-db|sign-in-methods)(\.ts)?$/ }, (args) =>
        args.importer.endsWith("gig-pack.ts") || args.importer === "<stdin>"
          ? { path: `./${/(phone-db|sign-in-methods)/.exec(args.path)![1]}`, namespace: "phone-stub" }
          : undefined,
      );
      on.onLoad({ filter: /.*/, namespace: "phone-stub" }, (args) => ({ contents: stubs[args.path], loader: "js" }));
    },
  };
  const wire = { calls: [] as string[], answer: (path: string, body: unknown) => who.call(path, body) };
  const phones = ((globalThis as { __packPhones?: Record<string, typeof wire> }).__packPhones ??= {});
  phones[tag] = wire;
  const code = await loadPhone<PackPhone>(
    `export { packToShow, packsOnPhone, downloadPack, settleEndedPacks } from "./src/gig-pack.ts"; export { getFromPhone, putOnPhone } from "./src/phone-db.ts";`,
    [stub],
  );
  return { ...code, wire };
}

/** A song's title, from a parsed song or from the ChordPro text the app's requests get. */
const titleOf = (song: { title?: string; chordpro?: string }) => song.title ?? /\{(?:title|t):\s*([^}]*?)\s*\}/.exec(song.chordpro ?? "")?.[1];
const titlesOf = (pack: { songs: { song: object }[] } | null | undefined) => pack?.songs.map((item) => titleOf(item.song)) ?? null;
const offline = () => {
  throw new Error("no signal");
};

// Part 1: the phone's pack code against a real Worker.
{
  const api = await startApi({ PASSWORD_PEPPER });
  try {
    const origin = TEST_ORIGIN;
    const terry = await passwordPlayer(api.base, origin, "Terry Bass", "terrybass");
    const bea = await passwordPlayer(api.base, origin, "Bea Horns", "beahorns");
    const mike = await passwordPlayer(api.base, origin, "Mike Keys", "mikekeys");
    const lee = await passwordPlayer(api.base, origin, "Lee Sax", "leesax");
    const a = await bandWith(terry, "The Blue Notes", [mike], A_SONGS);
    const b = await bandWith(bea, "Rival Kicks", [mike, lee], B_SONGS);
    const shared = newGigId();
    await planGig(terry, a.bandId, a.setlistId, shared, [terry.userId, mike.userId], "Blue Notes at the Elks");
    await planGig(bea, b.bandId, b.setlistId, shared, [bea.userId, mike.userId], "Rival Kicks at the Elks");
    const bandAPack = await mike.call("/api/bands/gig/pack", { bandId: a.bandId, gigId: shared });
    assert.equal(bandAPack.status, 200, `the server still gives band A's pack (${js(bandAPack.body)})`);
    assert.deepEqual(titlesOf(bandAPack.body as StoredGigPack), A_TITLES, "the server's band A pack is band A's songs");
    for (const lineup of [
      [bea.userId, mike.userId, lee.userId],
      [bea.userId, mike.userId],
    ]) {
      const moved = await bea.call("/api/bands/gig/lineup", { bandId: b.bandId, gigId: shared, lineup });
      assert.equal(moved.status, 200, `Bea changes band B's lineup, which raises its pack rev (${js(moved.body)})`);
    }

    await check("same gigId two bands: band B's pack under the gig id never shows or stays as band A's pack", async () => {
      const phone = await packPhone(mike);
      assert.deepEqual(titlesOf(await phone.downloadPack(mike.userId, a.bandId, shared)), A_TITLES, "Mike gets ready for band A's gig");
      assert.deepEqual(titlesOf(await phone.packToShow(a.bandId, shared)), A_TITLES, "band A's gig shows band A's songs");
      assert.deepEqual(titlesOf(await phone.downloadPack(mike.userId, b.bandId, shared)), B_TITLES, "band B's pack lands under the same gig id");
      const held = await phone.getFromPhone("gigPacks", `${b.bandId}/${shared}`);
      assert.equal(held?.gig.bandId, b.bandId, "the phone now holds band B's pack under band B and that id");
      assert.ok(
        held!.packRev > (bandAPack.body as StoredGigPack).packRev,
        `band B's pack rev (${held!.packRev}) is above band A's (${bandAPack.body.packRev})`,
      );
      assert.deepEqual(titlesOf(await phone.packToShow(a.bandId, shared)), A_TITLES, "band A's gig still shows band A's pack beside band B's, never band B's songs (abuse-hardening)");
      assert.deepEqual(titlesOf(await phone.packToShow(b.bandId, shared)), B_TITLES, "band B's gig still shows band B's songs");
      assert.deepEqual(
        titlesOf(await phone.downloadPack(mike.userId, a.bandId, shared)),
        A_TITLES,
        "Get ready for band A brings band A's songs, not band B's newer pack",
      );
      const kept = await phone.getFromPhone("gigPacks", `${a.bandId}/${shared}`);
      assert.equal(kept?.gig.bandId, a.bandId, "the phone keeps band A's pack, whole");
      assert.deepEqual(titlesOf(kept), A_TITLES, "no band B chart is merged into band A's pack");
      assert.deepEqual(titlesOf(await phone.packToShow(a.bandId, shared)), A_TITLES, "band A's gig shows band A's songs again");
      assert.deepEqual(titlesOf(await phone.packToShow(b.bandId, shared)), B_TITLES, "and band B's gig keeps band B's pack, with none of band A's songs (abuse-hardening)");
    });

    await check("packsOnPhone for band A ignores a stored band B pack, and band A's settle leaves it alone", async () => {
      const phone = await packPhone(mike);
      await phone.downloadPack(mike.userId, b.bandId, shared);
      assert.deepEqual(Object.keys(await phone.packsOnPhone(mike.userId, a.bandId, [shared])), [], "band A's page lists no pack for the gig id");
      assert.deepEqual(titlesOf((await phone.packsOnPhone(mike.userId, b.bandId, [shared]))[shared]), B_TITLES, "band B's page lists band B's pack");
      phone.wire.calls.length = 0;
      await phone.settleEndedPacks(mike.userId, a.bandId, [shared]);
      assert.deepEqual(phone.wire.calls, [], "band A's settle downloads nothing over band B's pack");
      const held = await phone.getFromPhone("gigPacks", `${b.bandId}/${shared}`);
      assert.equal(held?.gig.bandId, b.bandId, "band B's pack is still on the phone after band A's settle");
      assert.deepEqual(titlesOf(held), B_TITLES, "with band B's songs");
    });

    const solo = newGigId();
    await planGig(terry, a.bandId, a.setlistId, solo, [terry.userId, mike.userId], "Blue Notes Sunday brunch");

    await check("offline happy: a single-band lineup pack shows from the phone with no signal and no server call", async () => {
      const phone = await packPhone(mike);
      assert.deepEqual(titlesOf(await phone.downloadPack(mike.userId, a.bandId, solo)), A_TITLES, "Mike gets ready for the brunch");
      phone.wire.answer = offline;
      phone.wire.calls.length = 0;
      const shown = await phone.packToShow(a.bandId, solo);
      assert.deepEqual(titlesOf(shown), A_TITLES, "the brunch shows its songs with no signal");
      assert.equal(shown?.gig.gigId, solo, "the right gig");
      assert.equal(shown?.expiresAt, null, "a lineup pack has no end");
      const listed = await phone.packsOnPhone(mike.userId, a.bandId, [solo]);
      assert.deepEqual(Object.keys(listed), [solo], "band A's page lists the brunch pack");
      assert.deepEqual(titlesOf(listed[solo]), A_TITLES, "with its songs");
      assert.deepEqual(phone.wire.calls, [], "nothing asked the server");
    });

    await check("guest pack: a live pass shows its pack, and a pass the server calls revoked still takes it off the phone", async () => {
      const phone = await packPhone(mike);
      const fresh = (await mike.call("/api/bands/gig/pack", { bandId: a.bandId, gigId: solo })).body as StoredGigPack;
      const guestPack: StoredGigPack = { ...fresh, secret: null, expiresAt: Date.now() + 3_600_000 };
      await phone.putOnPhone("gigPacks", solo, guestPack);
      phone.wire.answer = async (path) => (path === "/api/bands/gig/open" ? { status: 200, body: { gig: fresh.gig } } : { status: 500, body: {} });
      assert.deepEqual(titlesOf(await phone.packToShow(a.bandId, solo)), A_TITLES, "a pass the server still honours shows the guest's pack");
      assert.ok(phone.wire.calls.includes("/api/bands/gig/open"), "the guest's pack asked the server about the pass");
      phone.wire.answer = async (path) =>
        path === "/api/bands/gig/open" ? { status: 403, body: { error: "pass-revoked" } } : { status: 500, body: {} };
      assert.equal(await phone.packToShow(a.bandId, solo), null, "a revoked pass shows nothing");
      assert.equal(await phone.getFromPhone("gigPacks", solo), undefined, "and its pack has left the phone");
      await phone.putOnPhone("gigPacks", solo, { ...guestPack, expiresAt: Date.now() - 1000 });
      assert.equal(await phone.packToShow(a.bandId, solo), null, "an ended pass shows nothing");
      assert.equal(await phone.getFromPhone("gigPacks", solo), undefined, "and its pack has left the phone too");
    });

    await check("corrupt stored pack with no gig.bandId is treated as absent", async () => {
      const phone = await packPhone(mike);
      const fresh = (await mike.call("/api/bands/gig/pack", { bandId: a.bandId, gigId: solo })).body as StoredGigPack;
      const gig: Partial<StoredGigPack["gig"]> = { ...fresh.gig };
      delete gig.bandId;
      const corrupt = { ...fresh, gig, packRev: fresh.packRev + 50, songs: fresh.songs.slice(0, 1) };
      await phone.putOnPhone("gigPacks", solo, corrupt);
      phone.wire.answer = offline;
      assert.equal(await phone.packToShow(a.bandId, solo), null, "the gig shows no pack from a row with no band");
      assert.deepEqual(Object.keys(await phone.packsOnPhone(mike.userId, a.bandId, [solo])), [], "band A's page lists none");
      await phone.putOnPhone("gigPacks", solo, { ...corrupt, gig: undefined });
      assert.equal(await phone.packToShow(a.bandId, solo), null, "a row with no gig at all shows no pack");
      assert.deepEqual(Object.keys(await phone.packsOnPhone(mike.userId, a.bandId, [solo])), [], "and lists none");
      await phone.putOnPhone("gigPacks", solo, corrupt);
      phone.wire.answer = (path, body) => mike.call(path, body);
      assert.deepEqual(
        titlesOf(await phone.downloadPack(mike.userId, a.bandId, solo)),
        A_TITLES,
        "Get ready brings the whole pack, not the corrupt row's higher rev",
      );
      const kept = await phone.getFromPhone("gigPacks", `${a.bandId}/${solo}`);
      assert.equal(kept?.gig.bandId, a.bandId, "the stored pack names its band again");
      assert.deepEqual(titlesOf(kept), A_TITLES, "with all its songs");
    });
  } finally {
    await api.worker.dispose();
  }
}

// Part 2: the gig view in the real app, with band B's pack on the phone under band A's gig id.
{
  let apiBase = "";
  const site = await openSite(root, "check-gig-pack-band", () => apiBase);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
  apiBase = base;
  try {
    const app = await appPage(site);
    const appCalls = (path: string, body: object) =>
      site.evaluate<Reply>(
        `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      );
    const me = () => site.evaluate<{ account?: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`).then((reply) => reply.account);
    const packsHeld = () =>
      site.evaluate<StoredGigPack[]>(`(async () => {
        const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        try {
          if (!db.objectStoreNames.contains("gigPacks")) return [];
          return await new Promise((done, fail) => { const r = db.transaction("gigPacks").objectStore("gigPacks").getAll(); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
        } finally { db.close(); }
      })()`);
    const heldFor = async (gigId: string) => (await packsHeld()).find((pack) => pack.gig?.gigId === gigId);
    const until = async (read: () => Promise<boolean>, what: string, ms = 20000) => {
      for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await read()) return;
      assert.fail(`timed out waiting for ${what}`);
    };
    const go = (hash: string) => site.evaluate(`location.hash = ${js(hash)}`);
    const gigView = (id: string) => `document.querySelector(${js(`.gig-view[data-gig="${id}"]`)})`;
    const viewText = (id: string) => site.evaluate<string>(`${gigView(id)}?.textContent ?? ""`);
    const bandPage = (id: string) => `document.querySelector(${js(`.band-page[data-band="${id}"]`)})`;

    const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
    const bea = await passwordPlayer(base, origin, "Bea Horns", "beahorns");
    await site.send("Network.enable");
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
    await app.signUp("Sam Rivera");
    const sam = await me();
    assert.ok(sam, "Sam is signed in on the phone");
    const samCalls: Caller = { call: (path, body) => appCalls(path, body as object) };
    const a = await bandWith(terry, "The Blue Notes", [samCalls], A_SONGS);
    const b = await bandWith(bea, "Rival Kicks", [samCalls], B_SONGS);
    const shared = newGigId();
    await planGig(terry, a.bandId, a.setlistId, shared, [terry.userId, sam.userId], "Blue Notes at the Elks");
    await planGig(bea, b.bandId, b.setlistId, shared, [bea.userId, sam.userId], "Rival Kicks at the Elks");

    await check("same gigId two bands, gig page: band A's gig view never shows band B's songs, and Get ready brings band A's", async () => {
      await go(`#/band/${b.bandId}`);
      await until(() => site.evaluate<boolean>(`${bandPage(b.bandId)}?.dataset.view === "band"`), "band B's page");
      await until(async () => (await heldFor(shared))?.gig.bandId === b.bandId, "band B's pack on the phone under the shared gig id");
      await go(`#/gig/${a.bandId}/${shared}`);
      await until(() => site.evaluate<boolean>(`!!${gigView(shared)} && !${gigView(shared)}.textContent.includes("Loading")`), "band A's gig view");
      await sleep(500);
      const seen = await viewText(shared);
      for (const title of B_TITLES) assert.ok(!seen.includes(title), `band A's gig view shows no band B song (saw ${title} in ${js(seen)})`);
      assert.ok(
        !(await site.evaluate<boolean>(`!!document.querySelector(".gig-count")`)),
        `band A's gig view counts no songs on this phone (${js(seen)})`,
      );
      assert.ok(seen.includes("Get ready"), `band A's gig view offers Get ready (${js(seen)})`);
      await app.click("Get ready", gigView(shared));
      await until(
        () => site.evaluate<boolean>(`document.querySelector(".gig-count")?.textContent === "3 songs on this phone"`),
        "band A's pack on the gig view",
      );
      const after = await viewText(shared);
      assert.equal(
        await site.evaluate<string>(`document.querySelector(".gig-now .gig-title")?.textContent ?? ""`),
        A_TITLES[0],
        "band A's first song is Now",
      );
      for (const title of B_TITLES) assert.ok(!after.includes(title), `still no band B song after Get ready (saw ${title})`);
      const held = (await packsHeld()).find((pack) => pack.gig?.gigId === shared && pack.gig?.bandId === a.bandId);
      assert.equal(held?.gig.bandId, a.bandId, "the phone now holds band A's pack for the gig id, beside band B's (abuse-hardening keys packs by band and gig)");
      assert.deepEqual(titlesOf(held), A_TITLES, "with band A's songs only");
      assert.deepEqual(await app.errors(), [], "no page errors");
    });
  } finally {
    await site.close();
    await worker.dispose();
  }
}

if (failed) {
  console.log(`${failed} case(s) failed`);
  process.exit(1);
}
console.log("all gig-pack band cases pass");
process.exit(0);
