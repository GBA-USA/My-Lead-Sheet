import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { SongContent } from "../src/band-library-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { type BandSectionName, bandPageReady, bandSectionSelected, openBandSection } from "./nav-band.ts";

/**
 * import-setlist: Plan a gig opens a Setlist step first (cook brief import-setlist). One case per pass condition, named by it.
 *
 * Contract. `#/band/<bandId>/plan/<gigId>` with no `?setlist=`, or with a setlist the band no longer has, shows
 * `.gig-setlist-pick` inside the Plan gig screen, headed "Setlist", with up to three groups `[data-group]`, each headed
 * by an `h4`: "Shared with this band" (`band`, every band setlist, rows `li[data-setlist]`), "Mine" (`mine`, this
 * account's own setlists on the phone that are not yet in this band: no friend's saved link, no row
 * another account left, rows `li[data-own]`) and "Create a new setlist" (`new`, a "+ New setlist" button). A group with
 * no rows is not shown. A band row opens the form at once. A Mine row asks once, "Private" or "Public", shares that
 * setlist with the band through the builder's share (src/band-add.ts), then opens the form from the band's copy. A failed
 * share keeps the step open with plain words in `[role=alert]` and plans nothing. "+ New setlist" opens the setlist
 * builder; its Save stores the setlist under Setlists, and the new setlist is the Mine pick when the builder closes.
 * A non-admin never sees the step. An admin who did not create the band gets only the band group and plain words that
 * only the creator can share setlists, never Mine or Create. A kept plan whose setlist is gone opens the step with its typed fields kept.
 */

type Reply = { status: number; body: Record<string, unknown> };
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const gigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const dayFromNow = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as {
  songs: (SongContent & { id: number })[];
  setlists: { id: number; name: string }[];
};
const content = (song: SongContent & { id: number }): SongContent => {
  const { id, ...rest } = song;
  void id;
  return rest;
};
const titleOf = (chordpro: string) => (/\{(?:title|t):\s*([^}]*)\}/.exec(chordpro)?.[1] ?? "").trim();
/** A band song's title in either reply shape: `{ chordpro }` for a caller that asks for it (the phone), else the old song object. */
const songTitle = (song: { chordpro?: string; title?: string } | undefined) =>
  typeof song?.chordpro === "string" ? titleOf(song.chordpro) : (song?.title ?? "").trim();
const GROUPS = { band: "Shared with this band", mine: "Mine", new: "Create a new setlist" };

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

// ---------------------------------------------------------------- The groups, as a pure function, over seeded lists

type OwnSetlist = { id: number; name: string; songRefs: string[]; copy?: Record<string, unknown>; band?: { bandId: string; setlistId: string; state: "adding" | "linked" } };
type BandRow = {
  setlistId: string;
  name: string;
  songIds: string[];
  tags: string[];
  sharedBy: string;
  sharedAs: "private" | "public";
  rev: number;
};
type Groups = { band: BandRow[]; mine: OwnSetlist[] };
type GroupsInput = { bandSetlists: BandRow[]; own: OwnSetlist[]; foreign: number[] };

async function loadGroups(): Promise<(input: GroupsInput) => Groups> {
  const bundled = await build({
    stdin: { contents: `export { setlistGroups } from "./src/gig-setlist-pick.tsx";`, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-import-setlist-")), "groups.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  const loaded = (await import(pathToFileURL(file).href)) as { setlistGroups?: (input: GroupsInput) => Groups };
  assert.equal(typeof loaded.setlistGroups, "function", "src/gig-setlist-pick.tsx exports setlistGroups");
  return loaded.setlistGroups!;
}

await check("seeded 500+ loop: each setlist is listed once, in one group", async () => {
  const setlistGroups = await loadGroups();
  let state = 20261210;
  const next = (n: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    // The high bits: an LCG's low bits repeat with a short period, so `state % 2` and `state % 4` would move together.
    return (state >>> 16) % n;
  };
  // Rule flip (starter-songs-swap): the setlists the app shipped are the player's own, so the list treats them like any other.
  const shipped = new Set(seed.setlists.map((item) => item.id));
  let runs = 0;
  const sawEveryShape = { shipped: 0, link: 0, foreign: 0, inBand: 0, landed: 0, duplicate: 0 };
  for (let run = 0; run < 600; run += 1) {
    const own: OwnSetlist[] = [];
    for (const id of shipped) if (next(2)) own.push({ id, name: `Shipped ${id}`, songRefs: [] });
    const count = next(8);
    for (let i = 0; i < count; i += 1) {
      const id = 900 + next(12);
      const kind = next(6);
      const copy =
        kind === 0
          ? { id: `c${id}`, link: true, from: { userId: "u_friend", name: "Friend" } }
          : kind === 1
            ? { id: `c${id}`, canSendOn: false }
            : undefined;
      own.push({ id, name: `Own ${id}`, songRefs: [`local/${next(5) + 1}`], ...(copy ? { copy } : {}) });
    }
    // A link goes on every entry with the id, since a phone holds one setlist per id.
    for (const id of new Set(own.map((item) => item.id))) {
      if (next(2)) continue;
      // The row it names is one of this band's below, or not read yet.
      const band = { bandId: "band_here", setlistId: `set_${run}_${next(7)}`, state: next(3) ? ("linked" as const) : ("adding" as const) };
      for (const item of own) if (item.id === id) item.band = band;
    }
    const foreign = [...new Set(own.filter(() => next(5) === 0).map((item) => item.id))];
    const rows: BandRow[] = [];
    const rowCount = next(7);
    for (let i = 0; i < rowCount; i += 1) {
      rows.push({
        setlistId: `set_${run}_${i}`,
        name: `Band ${i}`,
        songIds: [],
        tags: [],
        sharedBy: next(2) ? "u_me" : `u_other${next(3)}`,
        sharedAs: next(2) ? "public" : "private",
        rev: 1,
      });
    }
    const { band, mine } = setlistGroups({ bandSetlists: rows, own, foreign });
    runs += 1;

    const bandIds = band.map((row) => row.setlistId);
    assert.deepEqual([...bandIds].sort(), rows.map((row) => row.setlistId).sort(), `run ${run}: the band group lists every band setlist`);
    assert.equal(new Set(bandIds).size, bandIds.length, `run ${run}: no band setlist twice`);

    const linkedHere = new Set(own.filter((item) => rows.some((row) => row.setlistId === item.band?.setlistId)).map((item) => item.id));
    const eligible = new Set(
      own
        .filter(
          (item) => !(item.copy?.link === true && item.copy?.from) && !foreign.includes(item.id) && !linkedHere.has(item.id),
        )
        .map((item) => item.id),
    );
    const mineIds = mine.map((item) => item.id);
    assert.equal(new Set(mineIds).size, mineIds.length, `run ${run}: no own setlist twice in Mine (${js(mineIds)})`);
    assert.deepEqual([...mineIds].sort(), [...eligible].sort(), `run ${run}: Mine lists each own setlist not yet in the band, once`);
    for (const id of mineIds) assert.ok(!linkedHere.has(id), `run ${run}: own setlist ${id} is in the band group, so not in Mine`);

    if (own.some((item) => shipped.has(item.id))) sawEveryShape.shipped += 1;
    if (own.some((item) => item.copy?.link)) sawEveryShape.link += 1;
    if (foreign.length) sawEveryShape.foreign += 1;
    if (linkedHere.size) sawEveryShape.inBand += 1;
    if (own.some((item) => item.band && !linkedHere.has(item.id))) sawEveryShape.landed += 1;
    if (new Set(own.map((item) => item.id)).size < own.length) sawEveryShape.duplicate += 1;
  }
  assert.ok(runs >= 500, `${runs} seeded runs`);
  for (const [shape, seen] of Object.entries(sawEveryShape)) assert.ok(seen > 20, `the seeded lists hold the ${shape} shape often (${seen})`);
});

await check("no screen puts READ_TIMEOUT_MS on a whole api() call, body included: reads go through read() in src/within.ts", () => {
  const wholeCall = /within\((?:(?!within\()[^;])*?\bapi\b(?:(?!within\()[^;])*?READ_TIMEOUT_MS\)/g;
  const found = readdirSync(join(root, "src"))
    .filter((name) => /\.tsx?$/.test(name))
    .flatMap((name) => [...readFileSync(join(root, "src", name), "utf8").matchAll(wholeCall)].map((hit) => `src/${name}: ${hit[0].slice(0, 60).replace(/\s+/g, " ")}`));
  assert.deepEqual(found, [], "use read() from src/within.ts, which gives up on no headers or a quiet body, not on a slow one");
});

// ---------------------------------------------------------------- The app, with a Worker

let apiBase = "";
const site = await openSite(root, "check-import-setlist", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
try {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      window.__calls = { plan: 0, shareSetlist: 0, readsFailed: 0 };
      // Deep fix of PR #214: each path in __hold never answers (exact pathname match), counted in __calls.held;
      // __refusePlan makes gig/plan answer 403 not-allowed.
      window.__calls.held = 0;
      window.__hold = [];
      window.__refusePlan = false;
      window.__failShare = false;
      // "offline" (no answer), "signed-out" (401), "not-creator" (403 not-creator) or "hang" (never settles): how the next
      // share-setlist, or the step's own library read, fails.
      window.__shareFails = null;
      window.__readFails = null;
      // Fix round of PR #214: a path in __slow answers its headers at once, then "trickle" sends the real body, padded
      // to 40 KB, in 20 chunks 1 s apart; "stall" sends no bytes until the path leaves __slow. Counted in __calls.slowed.
      window.__calls.slowed = 0;
      window.__slow = {};
      const slowBody = async (path, reply, signal) => {
        const text = await reply.text();
        const bytes = new TextEncoder().encode(text + " ".repeat(Math.max(0, 40000 - text.length)));
        const tick = () => new Promise((done) => setTimeout(done, 1000));
        const body = new ReadableStream({
          async start(out) {
            if (window.__slow[path] === "stall") {
              while (window.__slow[path] === "stall" && !signal?.aborted) await new Promise((done) => setTimeout(done, 200));
              if (signal?.aborted) return out.error(new DOMException("aborted", "AbortError"));
              out.enqueue(bytes);
              return out.close();
            }
            const size = Math.ceil(bytes.length / 20);
            for (let at = 0; at < bytes.length; at += size) {
              await tick();
              if (signal?.aborted) return out.error(new DOMException("aborted", "AbortError"));
              out.enqueue(bytes.slice(at, at + size));
            }
            out.close();
          },
        });
        const headers = new Headers(reply.headers);
        headers.delete("content-length");
        return new Response(body, { status: reply.status, headers });
      };
      // Setlists' own sync reads /api/bands, then each band's library once; any other library read is the step's own.
      let followReads = 0;
      window.__armRead = (how) => { followReads = 0; window.__readFails = how; };
      const refuse = (how) => how === "hang"
        ? new Promise(() => {})
        : how === "offline"
        ? Promise.reject(new TypeError("Failed to fetch"))
        : how === "not-creator"
        ? new Response(JSON.stringify({ error: "not-creator" }), { status: 403, headers: { "content-type": "application/json" } })
        : new Response(JSON.stringify({ error: "signed-out" }), { status: 401, headers: { "content-type": "application/json" } });
      const fetchNext = window.fetch;
      window.fetch = async (input, init) => {
        const url = String(input?.url ?? input);
        const path = new URL(url, location.href).pathname;
        if (window.__hold.includes(path)) {
          window.__calls.held += 1;
          return new Promise(() => {});
        }
        if (url.includes("/api/bands/gig/plan")) window.__calls.plan += 1;
        if (path === "/api/bands/gig/plan" && window.__refusePlan)
          return new Response(JSON.stringify({ error: "not-allowed" }), { status: 403, headers: { "content-type": "application/json" } });
        if (url.includes("/api/bands/library/share-setlist")) {
          window.__calls.shareSetlist += 1;
          if (window.__failShare) return new Response(JSON.stringify({ error: "failed" }), { status: 503, headers: { "content-type": "application/json" } });
          if (window.__shareFails) return refuse(window.__shareFails);
        }
        if (path === "/api/bands") {
          const reply = await fetchNext(input, init);
          const body = await reply.clone().json().catch(() => ({}));
          followReads = Array.isArray(body.bands) ? body.bands.length : 0;
          return reply;
        }
        if (window.__slow[path]) {
          window.__calls.slowed += 1;
          return slowBody(path, await fetchNext(input, init), init?.signal);
        }
        if (path === "/api/bands/library") {
          if (followReads > 0) followReads -= 1;
          else if (window.__readFails) {
            window.__calls.readsFailed += 1;
            return refuse(window.__readFails);
          }
        }
        return fetchNext(input, init);
      };
    })();`,
  });
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const calls = () => site.evaluate<{ plan: number; shareSetlist: number; readsFailed: number }>("({ ...window.__calls })");
  const hash = () => site.evaluate<string>("location.hash");
  const page = (bandId: string, view = "band") => `document.querySelector(${js(`.band-page[data-band="${bandId}"][data-view="${view}"]`)})`;
  const onPage = (bandId: string, view = "band") =>
    app.until(`!!${page(bandId, view)} && !${page(bandId, view)}.textContent.includes("Loading")`, `the ${view} screen of ${bandId}`, 15000);
  const plan = (bandId: string) => page(bandId, "plan");
  const step = (bandId: string) => `${plan(bandId)}?.querySelector(".gig-setlist-pick")`;
  const planText = (bandId: string) => site.evaluate<string>(`${plan(bandId)}?.textContent ?? ""`);
  const buttonsIn = (bandId: string) =>
    site.evaluate<string[]>(`[...(${plan(bandId)}?.querySelectorAll("button") ?? [])].map((b) => b.textContent.trim())`);
  const hasForm = (bandId: string) => site.evaluate<boolean>(`!!${plan(bandId)}?.querySelector("form")`);
  const openBand = async (bandId: string) => {
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    await onPage(bandId);
  };
  const section = async (bandId: string, name: BandSectionName) => {
    await openBandSection(site, bandId, name);
    await app.until(bandSectionSelected(bandId, name), `the ${name} section`);
  };
  /** The band's setlists under Setlists > Shared with me (mark link `#/setlists?band=<id>`). */
  const sharedOf = async (bandId: string) => {
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await site.evaluate(`location.hash = ${js(`#/setlists?band=${bandId}`)}`);
    await app.until(`!!document.querySelector(".shared-setlists[data-ready=true]")`, "Setlists > Shared with me", 15000);
  };
  const sharedRows = (bandId: string) => `document.querySelectorAll(${js(`.shared-setlists[data-ready=true] .shared-setlist-row[data-key^="${bandId}/"]`)})`;
  const atStep = async (bandId: string) => {
    await app.until(`location.hash.startsWith(${js(`#/band/${bandId}/plan/gig_`)})`, "the Plan gig route", 15000);
    await onPage(bandId, "plan");
    await app.until(`!!${step(bandId)} && !${step(bandId)}.textContent.includes("Loading")`, "the Setlist step", 15000);
  };
  /** Leaves a healthy Setlist step with the phone's Back: the step has no Back to the band of its own. */
  const leaveStep = async (bandId: string) => {
    assert.ok(!(await buttonsIn(bandId)).includes("Back to the band"), "a healthy Setlist step has no Back to the band");
    await site.evaluate("history.back()");
    await app.until(`!location.hash.includes("/plan/")`, "the phone's Back leaves the Setlist step");
    await onPage(bandId);
  };
  /** Bands > the band > Gigs > Plan a gig. */
  const planFromGigs = async (bandId: string) => {
    await openBand(bandId);
    await section(bandId, "Gigs");
    await app.click("Plan a gig", page(bandId));
    await atStep(bandId);
  };
  type Shown = { title: string; heads: string[]; band: string[]; mine: string[]; picked: string[] };
  const shown = (bandId: string) =>
    site.evaluate<Shown>(`(() => {
      const s = ${step(bandId)};
      const names = (group) => [...(s?.querySelectorAll('[data-group="' + group + '"] li .band-library-name') ?? [])].map((el) => el.textContent.trim());
      return {
        title: s?.querySelector("h3")?.textContent.trim() ?? "",
        heads: [...(s?.querySelectorAll("[data-group] h4") ?? [])].map((h) => h.textContent.trim()),
        band: names("band"),
        mine: names("mine"),
        picked: [...(s?.querySelectorAll('[aria-current="true"] .band-library-name') ?? [])].map((el) => el.textContent.trim()),
      };
    })()`);
  const tapRow = async (bandId: string, group: "band" | "mine", name: string) => {
    const tapped = await site.evaluate<boolean>(
      `(() => { const b = [...(${step(bandId)}?.querySelectorAll('[data-group="${group}"] li button') ?? [])].find((b) => b.querySelector(".band-library-name")?.textContent.trim() === ${js(name)} && !b.disabled); b?.click(); return !!b; })()`,
    );
    assert.ok(tapped, `a ${name} row in ${GROUPS[group]}`);
    await settle();
  };
  const askShown = (bandId: string) => site.evaluate<string>(`${step(bandId)}?.querySelector(".gig-setlist-ask")?.textContent.trim() ?? ""`);
  const alertText = (bandId: string) => site.evaluate<string>(`${step(bandId)}?.querySelector("[role=alert]")?.textContent.trim() ?? ""`);
  const atForm = (bandId: string, setlist: string) =>
    app.until(
      `!!${plan(bandId)}?.querySelector("form") && ${plan(bandId)}.textContent.includes(${js(`From ${setlist}`)})`,
      `the form from ${setlist}`,
      30000,
    );
  const setField = async (bandId: string, label: string, value: string) => {
    const set = await site.evaluate<boolean>(
      `(() => { const field = [...(${plan(bandId)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control; if (!field) return false; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value").set.call(field, ${js(value)}); field.dispatchEvent(new Event("input", { bubbles: true })); field.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`,
    );
    assert.ok(set, `the ${label} field on the Plan gig screen`);
    await settle();
  };
  const fieldValue = (bandId: string, label: string) =>
    site.evaluate<string>(
      `[...(${plan(bandId)}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control?.value ?? ""`,
    );
  const cancelForm = async (bandId: string) => {
    await app.click("Cancel", plan(bandId));
    await onPage(bandId);
  };
  const bandLibrary = async (who: Player, bandId: string) =>
    (await who.call("/api/bands/library", { bandId })).body as {
      songs: { songId: string; song: { chordpro?: string; title?: string } }[];
      setlists: BandRow[];
    };
  const bandSetlist = async (who: Player, bandId: string, name: string) => {
    const lib = await bandLibrary(who, bandId);
    const row = lib.setlists.find((item) => item.name === name);
    if (!row) return null;
    const titles = row.songIds.map((id) => songTitle(lib.songs.find((song) => song.songId === id)?.song));
    return { ...row, titles };
  };
  const gigsOf = async (who: Player, bandId: string) =>
    ((await who.call("/api/bands/gig/list", { bandId })).body.gigs as { gig: { gigId: string; name: string; setlistId: string } }[]).map(
      (item) => item.gig,
    );
  const ownNames = () =>
    site.evaluate<string[]>(`JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}").setlists?.map((s) => s.name) ?? []`);

  async function band(admin: Player, name: string, members: Player[]) {
    const bandId = (await admin.call("/api/bands/create", { name })).body.bandId as string;
    const code = (await admin.call("/api/codes", { kind: "band", bandId })).body.code as string;
    for (const member of members) assert.equal((await member.call("/api/bands/join", { code })).status, 200, `${member.name} joins ${name}`);
    return { bandId, code };
  }
  async function share(who: Player, bandId: string, songs: SongContent[], name: string) {
    const songIds: string[] = [];
    for (const song of songs) {
      const shared = await who.call("/api/bands/library/share-song", { bandId, song, choice: "public" });
      assert.equal(shared.status, 200, `${song.title} is shared (${js(shared.body)})`);
      songIds.push(shared.body.songId);
    }
    const set = await who.call("/api/bands/library/share-setlist", { bandId, name, songIds, tags: [], choice: "public" });
    assert.equal(set.status, 200, `${name} is shared (${js(set.body)})`);
    return set.body.setlistId as string;
  }

  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const tides = await band(terry, "The Low Tides", []);
  const tidesSet = await share(terry, tides.bandId, seed.songs.slice(7, 8).map(content), "Tides set");

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "the service worker to take control of the page", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");

  await app.signUp("Sam Rivera");
  const sam = await site.evaluate<{ userId: string }>(`fetch("/api/me").then((r) => r.json()).then((reply) => reply.account)`);
  const samPhone = { call: appCalls };
  const blueId = (await appCalls("/api/bands/create", { name: "The Blue Notes" })).body.bandId as string;
  const blueCode = (await appCalls("/api/codes", { kind: "band", bandId: blueId })).body.code as string;
  for (const member of [terry, mike]) assert.equal((await member.call("/api/bands/join", { code: blueCode })).status, 200, `${member.name} joins The Blue Notes`);
  assert.equal((await appCalls("/api/bands/make-admin", { bandId: blueId, userId: terry.userId })).status, 200, "Sam makes Terry an admin");
  const blue = { bandId: blueId, code: blueCode };
  const fridaySet = await share(samPhone, blue.bandId, seed.songs.slice(7, 9).map(content), "Friday set");
  const sundaySet = await share(samPhone, blue.bandId, seed.songs.slice(9, 11).map(content), "Sunday set");
  assert.equal((await appCalls("/api/bands/join", { code: tides.code })).status, 200, "Sam joins The Low Tides as a member");

  // Rule flip (starter-songs-swap): Sam's phone held the 2 setlists the app shipped, and they are the player's own now.
  await check("the 2 setlists the app shipped are the player's own: they are listed as Mine, and can be deleted", async () => {
    const both = (await appCalls("/api/bands/create", { name: "First Room" })).body.bandId as string;
    await planFromGigs(both);
    const seen = await shown(both);
    assert.deepEqual(seen.heads, [GROUPS.mine, GROUPS.new], "Mine and Create");
    assert.deepEqual([...seen.mine].sort(), ["Biker church", "Worship Set"], "exactly the 2 shipped setlists");
    for (const name of ["Worship Set", "Biker church"]) {
      await site.evaluate(`location.hash = "#/setlists"`);
      const row = `[...document.querySelectorAll(".setlists .setlist-name-btn")].find((b) => b.textContent.trim() === ${js(name)})`;
      await app.until(`!!${row}`, `${name} on Setlists`);
      await site.evaluate(`${row}.click()`);
      await app.until(`!!document.querySelector(".setlist-builder[role=dialog]")`, `the builder on ${name}`);
      await app.click("Delete setlist", `document.querySelector(".setlist-builder")`);
      await app.click("Yes, delete", `document.querySelector(".setlist-builder")`);
      await app.until(`!document.querySelector(".setlist-builder[role=dialog]") && !${row}`, `${name} to go`);
    }
    assert.deepEqual(await ownNames(), [], "both are gone from the phone");
  });

  await check("no setlists shows only Create", async () => {
    const empty = (await appCalls("/api/bands/create", { name: "Empty Room" })).body.bandId as string;
    await planFromGigs(empty);
    const seen = await shown(empty);
    assert.equal(seen.title, "Setlist", "the step is headed Setlist");
    assert.deepEqual(seen.heads, [GROUPS.new], "only the Create group, since the band and Sam have no setlist");
    assert.deepEqual([...seen.band, ...seen.mine], [], "no rows");
    assert.ok(
      await site.evaluate<boolean>(
        `[...(${step(empty)}?.querySelectorAll('[data-group="new"] button') ?? [])].some((b) => b.textContent.trim() === "+ New setlist")`,
      ),
      "a + New setlist button",
    );
    assert.equal(await hasForm(empty), false, "no plan form before a setlist is picked");
  });

  // Sam's own setlists, as an older build stored them: `songIds` only, no `refs`, ids after every id already there.
  const OWN = [
    { name: "Porch set", songs: seed.songs.slice(0, 3) },
    { name: "Bar set", songs: seed.songs.slice(3, 5) },
    { name: "Wedding set", songs: seed.songs.slice(5, 7) },
  ];
  await site.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
    for (const own of ${js(OWN.map((item) => ({ name: item.name, songIds: item.songs.map((song) => song.id) })))}) {
      const id = Math.max(900, ...lib.setlists.map((s) => s.id)) + 1;
      lib.setlists.push({ id, name: own.name, songIds: own.songIds });
    }
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
  await site.send("Page.reload");
  await app.library();
  assert.deepEqual(
    (await ownNames()).filter((name) => OWN.some((item) => item.name === name)),
    OWN.map((item) => item.name),
    "the three old-shape own setlists load",
  );

  await check("Plan a gig opens the Setlist step", async () => {
    await planFromGigs(blue.bandId);
    assert.ok(!(await hash()).includes("?setlist="), `the route names no setlist yet (${await hash()})`);
    const seen = await shown(blue.bandId);
    assert.equal(seen.title, "Setlist", "the step is headed Setlist");
    assert.deepEqual(seen.heads, [GROUPS.band, GROUPS.mine, GROUPS.new], "three groups in order");
    assert.deepEqual([...seen.band].sort(), ["Friday set", "Sunday set"], "the 2 band setlists");
    assert.deepEqual([...seen.mine].sort(), ["Bar set", "Porch set", "Wedding set"], "the 3 own setlists, and no deleted one");
    assert.equal(await hasForm(blue.bandId), false, "no form yet");
    assert.equal(
      await site.evaluate<string>(`${plan(blue.bandId)}.querySelector("h2")?.textContent.trim()`),
      "Plan gig",
      "still the Plan gig screen",
    );

    await openBand(blue.bandId);
    await section(blue.bandId, "Gigs");
    await app.until(`(${page(blue.bandId)}.querySelector(".next-gig")?.textContent ?? "").includes("No gig planned.")`, "No gig planned on the card");
    await app.click("Plan gig", `${page(blue.bandId)}.querySelector(".next-gig")`);
    await atStep(blue.bandId);
    assert.deepEqual((await shown(blue.bandId)).heads, [GROUPS.band, GROUPS.mine, GROUPS.new], "the card's Plan gig opens the same step");
  });

  await check("a band setlist pick opens the plan form from it", async () => {
    await planFromGigs(blue.bandId);
    await tapRow(blue.bandId, "band", "Friday set");
    await atForm(blue.bandId, "Friday set");
    assert.ok((await hash()).endsWith(`?setlist=${fridaySet}`), `the route now names Friday set (${await hash()})`);
    assert.equal(await askShown(blue.bandId), "", "no Private or Public question for a band setlist");
    await cancelForm(blue.bandId);
  });

  let porchGig = "";
  await check("own setlist is shared, then planned", async () => {
    await planFromGigs(blue.bandId);
    const before = await calls();
    await tapRow(blue.bandId, "mine", "Porch set");
    await app.until(
      `(${step(blue.bandId)}?.querySelector(".gig-setlist-ask")?.textContent ?? "").includes("Porch set")`,
      "the Private or Public question",
    );
    assert.deepEqual((await shown(blue.bandId)).picked, ["Porch set"], "the picked row is marked");
    assert.equal(await hasForm(blue.bandId), false, "no form before the share");
    // A double tap on Public: both clicks land before React paints.
    await site.evaluate(
      `(() => { const b = [...${step(blue.bandId)}.querySelectorAll(".gig-setlist-ask button")].find((b) => b.textContent.trim() === "Public"); b.click(); b.click(); })()`,
    );
    await atForm(blue.bandId, "Porch set");
    assert.equal((await calls()).shareSetlist - before.shareSetlist, 1, "one share request for a double tap");
    assert.equal(
      await site.evaluate<boolean>(`!!${step(blue.bandId)}`),
      false,
      "the question is asked once: the form follows, not a second question",
    );
    const row = await bandSetlist(terry, blue.bandId, "Porch set");
    assert.ok(row, "Terry sees Porch set in the band");
    assert.equal(row.sharedBy, sam.userId, "shared by Sam");
    assert.equal(row.sharedAs, "public", "as Public");
    assert.deepEqual(
      row.titles,
      OWN[0].songs.map((song) => song.title),
      "with Sam's songs in Sam's order",
    );
    assert.ok((await hash()).endsWith(`?setlist=${row.setlistId}`), "the plan points at the band's Porch set");

    porchGig = (await hash()).match(/\/plan\/([\w-]+)/)![1];
    await setField(blue.bandId, "Gig name", "Porch night");
    await setField(blue.bandId, "Date", dayFromNow(4));
    await app.click("Send to band", plan(blue.bandId));
    await onPage(blue.bandId);
    await app.until(
      `(document.querySelector(".bands-notice")?.textContent ?? "").includes("Sent Porch night to the band.")`,
      "the sent notice",
      15000,
    );
    const gig = (await gigsOf(terry, blue.bandId)).find((item) => item.gigId === porchGig);
    assert.ok(gig, "the band has the gig");
    assert.equal(gig.setlistId, row.setlistId, "planned from the band's Porch set");
    const pack = await terry.call("/api/bands/gig/pack", { bandId: blue.bandId, gigId: porchGig });
    assert.equal(pack.status, 200, `Terry gets the pack (${js(pack.body)})`);
    assert.deepEqual(
      (pack.body.songs as { song: { chordpro?: string; title?: string } }[]).map((item) => songTitle(item.song)),
      OWN[0].songs.map((song) => song.title),
      "the gig's pack holds the setlist's songs",
    );

    // The second screen: Setlists > Shared with me shows the shared setlist with no reload.
    await sharedOf(blue.bandId);
    await app.until(
      `[...${sharedRows(blue.bandId)}].some((row) => row.dataset.name === "Porch set")`,
      "Porch set in Setlists > Shared with me",
      15000,
    );
    // And the step now lists Porch set once, with the band's setlists.
    await planFromGigs(blue.bandId);
    const seen = await shown(blue.bandId);
    assert.deepEqual(
      seen.band.filter((name) => name === "Porch set"),
      ["Porch set"],
      "Porch set is in the band group once",
    );
    assert.ok(!seen.mine.includes("Porch set"), "and no longer in Mine");
  });

  await check("failed share makes no gig", async () => {
    const gigsBefore = (await gigsOf(terry, blue.bandId)).length;
    await planFromGigs(blue.bandId);
    const before = await calls();
    await site.evaluate(`window.__failShare = true`);
    try {
      await tapRow(blue.bandId, "mine", "Wedding set");
      await app.click("Public", `${step(blue.bandId)}.querySelector(".gig-setlist-ask")`);
      await app.until(`!!${step(blue.bandId)}?.querySelector("[role=alert]")`, "the words after a failed share", 30000);
      const words = await alertText(blue.bandId);
      assert.match(words, /^[A-Z][^]*\.$/, `plain words (${words})`);
      assert.ok(!/failed|503|error|refused/i.test(words), `no machine words (${words})`);
      assert.ok((await shown(blue.bandId)).mine.includes("Wedding set"), "the step stays open with Wedding set in Mine");
      assert.equal(await hasForm(blue.bandId), false, "no form");
      assert.ok((await calls()).shareSetlist > before.shareSetlist, "the share was tried");
      assert.equal((await calls()).plan, before.plan, "no plan request left the phone");
      assert.equal((await gigsOf(terry, blue.bandId)).length, gigsBefore, "the band has no new gig");
      assert.equal(await bandSetlist(terry, blue.bandId, "Wedding set"), null, "and no Wedding set");
    } finally {
      await site.evaluate(`window.__failShare = false`);
    }
    // Once the server takes it, Public again goes on to the form.
    await app.click("Public", `${step(blue.bandId)}.querySelector(".gig-setlist-ask")`);
    await atForm(blue.bandId, "Wedding set");
    await cancelForm(blue.bandId);
    assert.equal((await gigsOf(terry, blue.bandId)).length, gigsBefore, "Cancel plans nothing");
  });

  // More own setlists for the error branches, stored as the phone stores them now. Mixed set holds a song from The Low
  // Tides, so The Blue Notes can't take it (src/band-add.ts shareBlock "other-band").
  const tidesSong = (await bandLibrary(terry, tides.bandId)).songs[0].songId;
  const ERRORS = [
    { name: "Gate set", songIds: [seed.songs[11].id] },
    { name: "Dock set", songIds: [seed.songs[12].id] },
    { name: "Pier set", songIds: [seed.songs[13].id] },
    { name: "Hang set", songIds: [seed.songs[14].id] },
    { name: "Mixed set", songIds: [seed.songs[0].id], refs: [`local/${seed.songs[0].id}`, `${tides.bandId}/${tidesSong}`] },
  ];
  await site.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
    for (const own of ${js(ERRORS)}) lib.setlists.push({ id: Math.max(900, ...lib.setlists.map((s) => s.id)) + 1, ...own });
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
  })()`);
  await site.send("Page.reload");
  await app.library();
  const bandRows = async (name: string) => (await bandLibrary(terry, blue.bandId)).setlists.filter((row) => row.name === name).length;
  const ask = (bandId: string) => `${step(bandId)}.querySelector(".gig-setlist-ask")`;
  const askButtons = (bandId: string) =>
    site.evaluate<string[]>(`[...(${step(bandId)}?.querySelectorAll(".gig-setlist-ask button") ?? [])].map((b) => b.textContent.trim())`);
  const askFor = (bandId: string, name: string) =>
    app.until(`(${step(bandId)}?.querySelector(".gig-setlist-ask")?.textContent ?? "").includes(${js(name)})`, `the question for ${name}`);
  const wordsAfter = async (bandId: string) => {
    await app.until(`!!${step(bandId)}?.querySelector("[role=alert]")`, "the words after a failed share", 30000);
    return alertText(bandId);
  };

  await check("a setlist the band can't take says why and asks nothing", async () => {
    await planFromGigs(blue.bandId);
    const before = await calls();
    await tapRow(blue.bandId, "mine", "Mixed set");
    await askFor(blue.bandId, "Mixed set");
    assert.equal(
      await alertText(blue.bandId),
      "Mixed set can't be shared: it has a song from another band. Remove that song to share it.",
      "the step says why, in plain words",
    );
    assert.deepEqual(await askButtons(blue.bandId), ["Cancel"], "no Private or Public, only Cancel");
    assert.equal((await calls()).shareSetlist, before.shareSetlist, "nothing is sent");
    // Escape leaves the question, as Cancel does.
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await app.until(`!${ask(blue.bandId)}`, "Escape to close the question");
    assert.deepEqual((await shown(blue.bandId)).picked, [], "nothing is picked");
    assert.equal(await hasForm(blue.bandId), false, "no form");
    assert.equal(await bandRows("Mixed set"), 0, "the band has no Mixed set");
  });

  await check("an offline or signed-out share says so and plans nothing", async () => {
    await planFromGigs(blue.bandId);
    const before = await calls();
    await tapRow(blue.bandId, "mine", "Gate set");
    await askFor(blue.bandId, "Gate set");
    try {
      await site.evaluate(`window.__shareFails = "offline"`);
      await app.click("Public", ask(blue.bandId));
      assert.equal(await wordsAfter(blue.bandId), "Can't reach the server. Check your connection and try again.", "offline words");
      await site.evaluate(`window.__shareFails = "signed-out"`);
      await app.click("Public", ask(blue.bandId));
      await app.until(
        `${step(blue.bandId)}?.querySelector("[role=alert]")?.textContent.trim() === "You're signed out. Sign in and try again."`,
        "the signed-out words",
        30000,
      );
      assert.equal(await hasForm(blue.bandId), false, "no form");
      assert.equal((await calls()).plan, before.plan, "no plan request left the phone");
      assert.equal(await bandRows("Gate set"), 0, "the band has no Gate set");
      assert.ok((await shown(blue.bandId)).mine.includes("Gate set"), "Gate set is still in Mine");
    } finally {
      await site.evaluate(`window.__shareFails = null`);
    }
    await app.click("Public", ask(blue.bandId));
    await atForm(blue.bandId, "Gate set");
    assert.equal(await bandRows("Gate set"), 1, "once the server answers, the band has Gate set once");
    await cancelForm(blue.bandId);
  });

  for (const [how, name, words] of [
    ["offline", "Dock set", "The band's setlists didn't load. Check your connection and tap Try again."],
    ["signed-out", "Pier set", "Sign in again to plan from it."],
  ] as const) {
    await check(`a share that lands, then its read fails (${how}): the step says it is shared, and Try again plans without a second share`, async () => {
      await planFromGigs(blue.bandId);
      const before = await calls();
      await tapRow(blue.bandId, "mine", name);
      await askFor(blue.bandId, name);
      try {
        await site.evaluate(`window.__armRead(${js(how)})`);
        await app.click("Private", ask(blue.bandId));
        assert.equal(await wordsAfter(blue.bandId), words, `the ${how} words`);
        assert.ok((await calls()).readsFailed > before.readsFailed, "the step's own read failed (the stub refused it)");
        assert.equal(await bandRows(name), 1, `the share landed: the band has ${name}`);
        assert.ok(
          (await askShown(blue.bandId)).startsWith(`${name} is shared with The Blue Notes.`),
          `the step says ${name} is shared (${await askShown(blue.bandId)})`,
        );
        assert.deepEqual(await askButtons(blue.bandId), ["Try again", "Cancel"], "Try again, not Private or Public again");
        const box = await site.evaluate<{ height: number; name: string }>(
          `(() => { const b = [...${ask(blue.bandId)}.querySelectorAll("button")].find((b) => b.textContent.trim() === "Try again"); const r = b.getBoundingClientRect(); return { height: r.height, name: b.textContent.trim() }; })()`,
        );
        assert.ok(box.height >= 44 && box.name, `Try again is a named 44 px box (${js(box)})`);
        // Cancel, then the stale Mine row again: still no second question, the same Try again.
        await app.click("Cancel", ask(blue.bandId));
        await tapRow(blue.bandId, "mine", name);
        await askFor(blue.bandId, name);
        assert.deepEqual(await askButtons(blue.bandId), ["Try again", "Cancel"], "the Mine row again asks no second share");
      } finally {
        await site.evaluate(`window.__armRead(null)`);
      }
      const atRetry = await calls();
      await app.click("Try again", ask(blue.bandId));
      await atForm(blue.bandId, name);
      const after = await calls();
      assert.equal(after.shareSetlist - before.shareSetlist, 1, "one share request in all");
      assert.equal(after.shareSetlist, atRetry.shareSetlist, "Try again sends no second share");
      assert.equal(await bandRows(name), 1, `the band has ${name} once`);
      const row = await bandSetlist(terry, blue.bandId, name);
      assert.ok((await hash()).endsWith(`?setlist=${row!.setlistId}`), "the plan points at the band's row");
      await cancelForm(blue.bandId);
    });
  }

  // GUARD runtime (verify of PR #214, P1): a read that never answers must not freeze the step behind `sharing`.
  await check("a share that lands, then its read never answers: the step stops waiting, and Try again and Cancel can be tapped", async () => {
    await planFromGigs(blue.bandId);
    const before = await calls();
    await tapRow(blue.bandId, "mine", "Hang set");
    await askFor(blue.bandId, "Hang set");
    const enabled = () =>
      site.evaluate<{ text: string; on: boolean }[]>(
        `[...(${step(blue.bandId)}?.querySelectorAll("button") ?? [])].map((b) => ({ text: b.textContent.trim(), on: !b.disabled }))`,
      );
    try {
      await site.evaluate(`window.__armRead("hang")`);
      await app.click("Public", ask(blue.bandId));
      await app.until(`!!${step(blue.bandId)}?.querySelector("[role=alert]")`, "the words once the held read is given up on", 45000);
      assert.equal(await alertText(blue.bandId), "The band's setlists didn't load. Check your connection and tap Try again.", "the didn't-load words");
      assert.ok((await calls()).readsFailed > before.readsFailed, "the step's own read was held (the stub never answered it)");
      assert.equal(await bandRows("Hang set"), 1, "the share landed: the band has Hang set");
      assert.deepEqual(await askButtons(blue.bandId), ["Try again", "Cancel"], "Try again, not Private or Public again");
      const off = (await enabled()).filter((b) => !b.on).map((b) => b.text);
      assert.deepEqual(off, [], "every step control can be tapped again");
    } finally {
      await site.evaluate(`window.__armRead(null)`);
    }
    await app.click("Try again", ask(blue.bandId));
    await atForm(blue.bandId, "Hang set");
    assert.equal((await calls()).shareSetlist - before.shareSetlist, 1, "one share request in all");
    assert.equal(await bandRows("Hang set"), 1, "the band has Hang set once");
    await cancelForm(blue.bandId);
  });

  await check("an empty name is refused and stores nothing", async () => {
    await planFromGigs(blue.bandId);
    const names = await ownNames();
    await app.click("+ New setlist", step(blue.bandId));
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "New setlist"`, "the new setlist sheet", 15000);
    await app.click("Save", `document.querySelector(".setlist-builder")`);
    await app.until(`(document.querySelector(".setlist-builder")?.textContent ?? "").includes("Give the setlist a name.")`, "the empty-name words");
    assert.deepEqual(await ownNames(), names, "no setlist is stored");
    await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-name").focus()`);
    await site.send("Input.insertText", { text: "   " });
    await app.click("Save", `document.querySelector(".setlist-builder")`);
    await settle();
    assert.deepEqual(await ownNames(), names, "a name of spaces stores nothing either");
    await site.evaluate(`document.querySelector(".setlist-builder-close")?.click()`);
    await app.until(`!document.querySelector(".setlist-builder")`, "the builder to close");
    assert.deepEqual((await shown(blue.bandId)).picked, [], "nothing is picked");
  });

  await check("new setlist shows on the Setlists tab", async () => {
    await planFromGigs(blue.bandId);
    await app.click("+ New setlist", step(blue.bandId));
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "New setlist"`, "the new setlist sheet", 15000);
    await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-name").focus()`);
    await site.send("Input.insertText", { text: "Harbor set" });
    await app.click("Save", `document.querySelector(".setlist-builder")`);
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Harbor set"`, "the Harbor set builder");
    assert.ok((await ownNames()).includes("Harbor set"), "saved on the phone under Setlists");
    await app.click("+ Add songs", `document.querySelector(".setlist-builder")`);
    await app.until(`document.querySelectorAll(".setlist-picker-check").length >= 2`, "the song picker");
    await site.evaluate(`[...document.querySelectorAll(".setlist-picker-check")].slice(0, 2).forEach((box) => box.click())`);
    await settle();
    await app.click("Add", `document.querySelector(".setlist-builder")`);
    await app.until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 2`, "two rows");
    const seenUnder = await shown(blue.bandId);
    assert.ok(seenUnder.mine.includes("Harbor set"), "Harbor set is in Mine while the builder is open");
    assert.deepEqual(seenUnder.picked, ["Harbor set"], "and it is the pick");
    await site.evaluate(`document.querySelector(".setlist-builder-close")?.click()`);
    await app.until(`!document.querySelector(".setlist-builder")`, "the builder to close");
    await app.until(
      `(${step(blue.bandId)}?.querySelector(".gig-setlist-ask")?.textContent ?? "").includes("Harbor set")`,
      "the Private or Public question for Harbor set",
    );
    await app.click("Private", `${step(blue.bandId)}.querySelector(".gig-setlist-ask")`);
    await atForm(blue.bandId, "Harbor set");
    const row = await bandSetlist(terry, blue.bandId, "Harbor set");
    assert.ok(row, "the band has Harbor set");
    assert.equal(row.sharedAs, "private", "as Private");
    assert.equal(row.titles.length, 2, "with its 2 songs");
    await cancelForm(blue.bandId);

    await site.evaluate(`location.hash = "#/setlists"`);
    await app.until(
      `[...document.querySelectorAll(".setlists-mine .setlist-name-btn")].some((b) => b.textContent.trim() === "Harbor set")`,
      "Harbor set under Setlists > Mine",
      15000,
    );
  });

  await check("Plan again with a gone setlist opens the same step, keeping what was typed", async () => {
    // Shared with me has no Plan a gig: Gigs > Plan a gig > the Setlist step > Sunday set (pin list E).
    await planFromGigs(blue.bandId);
    await tapRow(blue.bandId, "band", "Sunday set");
    await atForm(blue.bandId, "Sunday set");
    const route = await hash();
    await setField(blue.bandId, "Gig name", "Harbor fest");
    assert.equal(
      (await appCalls("/api/bands/library/unshare-setlist", { bandId: blue.bandId, setlistId: sundaySet })).status,
      200,
      "Sam takes Sunday set out of the band",
    );
    // The typed plan warns before the page goes (gig-plan.tsx), so the reload would wait on "Leave site?" for ever. The
    // plan is kept as typed; take the warning off first, as check:unsaved-edit-guard's stopAsking does.
    await site.send("Runtime.evaluate", {
      expression: `for (const { listener, useCapture } of getEventListeners(window).beforeunload ?? []) removeEventListener("beforeunload", listener, useCapture); true`,
      includeCommandLineAPI: true,
    });
    await site.evaluate(`window.__beforeReload = true; location.reload()`);
    await app.until(`!window.__beforeReload`, "the reload");
    assert.equal(await hash(), route, "the kept plan's route still names the gone setlist");
    await atStep(blue.bandId);
    assert.match(await site.evaluate<string>(`${step(blue.bandId)}.textContent`), /isn't in the band any more/, "the step says the setlist is gone");
    assert.ok(!(await shown(blue.bandId)).band.includes("Sunday set"), "and does not list it");
    await tapRow(blue.bandId, "band", "Friday set");
    await atForm(blue.bandId, "Friday set");
    assert.equal(await fieldValue(blue.bandId, "Gig name"), "Harbor fest", "the typed name is kept");
    assert.equal((await hash()).split("?")[0], route.split("?")[0], "the same gig id");
    await cancelForm(blue.bandId);
  });

  await check("a non-admin member sees no step", async () => {
    await openBand(tides.bandId);
    await section(tides.bandId, "Gigs");
    assert.ok(
      !(await site.evaluate<string[]>(`[...${page(tides.bandId)}.querySelectorAll("button")].map((b) => b.textContent.trim())`)).some((text) =>
        text.startsWith("Plan"),
      ),
      "no Plan button for a member",
    );
    await site.evaluate(`location.hash = ${js(`#/band/${tides.bandId}/plan/${gigId()}`)}`);
    await onPage(tides.bandId, "plan");
    await app.until(`(${plan(tides.bandId)}?.textContent ?? "").includes("Only a band admin can do that.")`, "the refusal words", 15000);
    assert.equal(await site.evaluate<boolean>(`!!${step(tides.bandId)}`), false, "no Setlist step");
    assert.equal(await hasForm(tides.bandId), false, "and no form");
    assert.ok(!(await planText(tides.bandId)).includes("Tides set"), "no setlist is offered");
    assert.deepEqual(await buttonsIn(tides.bandId), ["Back to the band"], "Back to the band is the way out");
    assert.ok(tidesSet, "the band does have a setlist");
  });

  await check("at 360, 390, 768, 1024 and 1280, light and dark, every control has a named 44 px hit box and nothing spills", async () => {
    await planFromGigs(blue.bandId);
    await tapRow(blue.bandId, "mine", "Bar set");
    await app.until(`!!${step(blue.bandId)}?.querySelector(".gig-setlist-ask")`, "the question, so its buttons are measured too");
    const problems: string[] = [];
    const looks: Record<string, string> = {};
    for (const width of [360, 390, 768, 1024, 1280]) {
      for (const theme of ["day", "stage"]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 600 ? 800 : 900, deviceScaleFactor: 2, mobile: width < 600 });
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle(300);
        const found = await site.evaluate<{ problems: string[]; look: string }>(`(() => {
          const s = ${step(blue.bandId)};
          if (!s) return { problems: ["no step"], look: "" };
          const out = [];
          const lum = (c) => { const [r, g, b] = c.match(/[\\d.]+/g).slice(0, 3).map((v) => { v = Number(v) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const backOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\\(.*,\\s*0\\)$/.test(c) && c !== "transparent") return c; } return "rgb(255, 255, 255)"; };
          for (const b of s.querySelectorAll("button")) {
            if (b.getClientRects().length === 0) continue;
            const r = b.getBoundingClientRect();
            const name = (b.getAttribute("aria-label") || b.textContent || "").trim();
            if (!name) out.push("a button with no name");
            if (r.height < 44 || r.width < 44) out.push(name + " is " + Math.round(r.width) + "x" + Math.round(r.height));
            if (r.right > innerWidth + 0.5 || r.left < -0.5) out.push(name + " runs off the screen");
            const fg = lum(getComputedStyle(b.querySelector(".band-library-name") ?? b).color);
            const bg = lum(backOf(b));
            const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
            if (ratio < 4.5) out.push(name + " reads at " + ratio.toFixed(2) + ":1");
          }
          if (document.documentElement.scrollWidth > innerWidth + 1) out.push("the page scrolls sideways (" + document.documentElement.scrollWidth + ")");
          const row = s.querySelector('[data-group="band"] li button');
          return { problems: out, look: row ? getComputedStyle(row).color + "/" + backOf(row) : "" };
        })()`);
        problems.push(...found.problems.map((problem) => `${width} ${theme}: ${problem}`));
        looks[`${width} ${theme}`] = found.look;
        await app.shot(shots && `${shots}/setlist-step-${width}-${theme}.png`);
      }
    }
    for (const width of [360, 390, 768, 1024, 1280])
      assert.notEqual(looks[`${width} day`], looks[`${width} stage`], `light and dark differ at ${width}`);
    await site.evaluate(
      `delete document.documentElement.dataset.theme; localStorage.getItem("leadSheetsTheme") && (document.documentElement.dataset.theme = localStorage.getItem("leadSheetsTheme"))`,
    );
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    assert.deepEqual(problems, [], "every control is a named 44 px box that fits and reads");
    await app.click("Cancel", `${step(blue.bandId)}.querySelector(".gig-setlist-ask")`);
  });

  /** The middle of a band row, scrolled into view, so a real touch or mouse lands on whatever is drawn there. */
  const rowPoint = (bandId: string, name: string) =>
    site.evaluate<{ x: number; y: number } | null>(`(() => {
      const b = [...(${step(bandId)}?.querySelectorAll('[data-group="band"] li button') ?? [])].find((b) => b.querySelector(".band-library-name")?.textContent.trim() === ${js(name)});
      if (!b) return null;
      b.scrollIntoView({ block: "center" });
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);

  await check("a finger tap at 390 and a mouse click at 1280 on a band row open the form", async () => {
    await planFromGigs(blue.bandId);
    await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    try {
      const at = await rowPoint(blue.bandId, "Friday set");
      assert.ok(at, "the Friday set row");
      await settle(200);
      await site.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x, y: at.y }] });
      await site.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await atForm(blue.bandId, "Friday set");
    } finally {
      await site.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    }
    await cancelForm(blue.bandId);

    await site.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    try {
      await planFromGigs(blue.bandId);
      const at = await rowPoint(blue.bandId, "Friday set");
      assert.ok(at, "the Friday set row at 1280");
      await settle(200);
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
        await site.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 });
      await atForm(blue.bandId, "Friday set");
      await cancelForm(blue.bandId);
    } finally {
      await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    }
  });

  type Cookie = { name: string; value: string; domain: string; path: string; secure: boolean; httpOnly: boolean; sameSite?: string; expires: number };
  /** The browser's session cookie, and a setter that puts another account's session in its place. */
  const session = async () => {
    const cookies = (await site.send("Network.getCookies", { urls: [origin] })).cookies as Cookie[];
    const cookie = cookies.find((c) => c.name === "mls_session");
    assert.ok(cookie, "Sam's session cookie in the browser");
    const put = (value: string) => {
      const { name, domain, path, secure, httpOnly, sameSite, expires } = cookie;
      return site.send("Network.setCookie", { name, value, domain, path, secure, httpOnly, ...(sameSite ? { sameSite } : {}), ...(expires > 0 ? { expires } : {}) });
    };
    return { samCookie: cookie, put };
  };
  const sessionOf = (who: Player) => who.cookie.split("=").slice(1).join("=");

  // Fix 2 (CI Deep verify at 17ffcb6, check:gig-plan-record "back as Sam, the draft is still there"): after a reload the
  // app names the account this phone last saw until /api/me answers. The plan screen must not build its form for that
  // cached account while another one is signed in on the browser: no draft leaks across, and none looks lost.
  await check("a reload after another account signed in on this browser plans as that account, never with the cached account's draft", async () => {
    await planFromGigs(blue.bandId);
    await tapRow(blue.bandId, "band", "Friday set");
    await atForm(blue.bandId, "Friday set");
    await setField(blue.bandId, "Gig name", "Cached night");
    const { samCookie, put } = await session();
    // Every /api/me answers 3 s late after a reload, so the plan screen opens while the phone still names the cached account.
    const { identifier } = (await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `(() => {
        if (sessionStorage.getItem("__holdMe") !== "1") return;
        window.__meAnswered = false;
        const next = window.fetch;
        window.fetch = (input, init) => {
          if (new URL(String(input?.url ?? input), location.href).pathname !== "/api/me") return next(input, init);
          return new Promise((done) => setTimeout(done, 3000)).then(() => next(input, init)).finally(() => { window.__meAnswered = true; });
        };
      })();`,
    })) as { identifier: string };
    /** Reloads, then samples the Gig name field every 100 ms until /api/me has answered and the screen has settled. */
    const reloadAndWatch = async () => {
      // The typed plan warns before the page goes, so take the warning off first (as in "Plan again with a gone setlist").
      await site.send("Runtime.evaluate", {
        expression: `for (const { listener, useCapture } of getEventListeners(window).beforeunload ?? []) removeEventListener("beforeunload", listener, useCapture); true`,
        includeCommandLineAPI: true,
      });
      await site.evaluate(`sessionStorage.setItem("__holdMe", "1"); window.__beforeReload = true; location.reload()`);
      await app.until(`!window.__beforeReload && document.readyState === "complete"`, "the reload", 15000);
      const seen: string[] = [];
      const read = `(() => { const field = [...document.querySelectorAll(".plan-gig label")].find((l) => l.textContent.trim() === "Gig name")?.control; return { answered: window.__meAnswered === true, value: field ? field.value : null }; })()`;
      const until = Date.now() + 20000;
      while (Date.now() < until) {
        const now = await site.evaluate<{ answered: boolean; value: string | null }>(read).catch(() => ({ answered: false, value: null }));
        if (now.value !== null) seen.push(now.value);
        if (now.answered && now.value !== null) {
          await settle(1000);
          return { seen: [...new Set(seen)], final: (await site.evaluate<{ value: string | null }>(read)).value };
        }
        await settle(100);
      }
      throw new Error(`the plan form never came back (seen ${js([...new Set(seen)])})`);
    };
    try {
      await put(sessionOf(terry));
      const asTerry = await reloadAndWatch();
      assert.ok(!asTerry.seen.includes("Cached night"), `with Terry signed in, Sam's draft never shows (Gig name seen: ${js(asTerry.seen)})`);
      assert.equal(asTerry.final, "", "Terry gets his own blank plan");
      await put(samCookie.value);
      const asSam = await reloadAndWatch();
      assert.deepEqual(asSam.seen, ["Cached night"], "back as Sam, the form only ever shows his draft (never a blank one for Terry)");
      assert.equal(asSam.final, "Cached night", "and his draft is still there");
      assert.ok(!(await gigsOf(terry, blue.bandId)).some((gig) => gig.name === "Cached night"), "and no gig was sent");
    } finally {
      await put(samCookie.value);
      await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
      await site.evaluate(`sessionStorage.removeItem("__holdMe")`);
    }
    await cancelForm(blue.bandId);
  });

  // Verify of PR #214, P2: the app asks /api/me once, at launch, so a tab that was not reloaded still names Sam. When the
  // browser's session is another account's by the time Plan a gig loads, the screen says so and offers Reload.
  for (const [who, player] of [
    ["Terry, an admin", terry],
    ["Mike, a member", mike],
  ] as const) {
    await check(`a tab not reloaded after ${who} signed in on this browser: Plan a gig says so and offers Reload`, async () => {
      const { samCookie, put } = await session();
      await openBand(blue.bandId);
      await section(blue.bandId, "Gigs");
      try {
        await put(sessionOf(player));
        await app.click("Plan a gig", page(blue.bandId));
        await app.until(
          `(${plan(blue.bandId)}?.textContent ?? "").includes("You're signed in as someone else in another tab. Reload to continue.")`,
          "the other-account words",
          20000,
        );
        assert.equal(await site.evaluate<boolean>(`!!${step(blue.bandId)}`), false, "no Setlist step");
        assert.equal(await hasForm(blue.bandId), false, "and no form");
        const buttons = await site.evaluate<{ text: string; height: number }[]>(
          `[...${plan(blue.bandId)}.querySelectorAll("button")].map((b) => ({ text: b.textContent.trim(), height: b.getBoundingClientRect().height }))`,
        );
        assert.deepEqual(
          buttons.map((b) => b.text),
          ["Reload", "Back to the band"],
          "Reload, and Back to the band",
        );
        assert.ok(buttons.every((b) => b.height >= 44), `each is a 44 px box (${js(buttons)})`);
      } finally {
        await put(samCookie.value);
      }
      await site.evaluate(`window.__beforeReload = true; [...${plan(blue.bandId)}.querySelectorAll("button")].find((b) => b.textContent.trim() === "Reload").click()`);
      await app.until(`!window.__beforeReload && document.readyState === "complete"`, "Reload", 15000);
      await atStep(blue.bandId);
      await leaveStep(blue.bandId);
    });
  }

  // Deep fix of PR #214 (verify P1, src/plan-gig.tsx:79): a read that never answers must end in words and a way on,
  // never "Loading…" for good. These cases use their own 40 s waits (the reads give up after 15 s) and never the 15 s
  // helpers while a hold is armed. Each `finally` clears the hold and goes back to the band by hash.
  const held = () => site.evaluate<number>("window.__calls.held");
  const hold = (paths: string[]) => site.evaluate(`window.__hold = ${js(paths)}; window.__refusePlan = false; true`);
  const release = () => site.evaluate(`window.__hold = []; window.__refusePlan = false; true`);
  const pageText = (bandId: string) => site.evaluate<string>(`document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})?.textContent ?? ""`);
  const OFFLINE_WORDS = "Can't reach the server. Check your connection and try again.";
  for (const path of ["/api/me", "/api/bands/open", "/api/bands/library"]) {
    await check(`Plan a gig whose open read ${path} never answers: the offline words, Try again and Back to the band, then Try again opens the step`, async () => {
      await openBand(blue.bandId);
      await section(blue.bandId, "Gigs");
      const before = await held();
      try {
        await hold([path]);
        await app.click("Plan a gig", page(blue.bandId));
        const shown = await app
          .until(`(${plan(blue.bandId)}?.textContent ?? "").includes(${js(OFFLINE_WORDS)})`, "the offline words", 40000)
          .then(() => true, () => false);
        assert.ok(shown, `the offline words within 40 s (plan screen shows: ${js(await planText(blue.bandId))})`);
        assert.ok((await held()) > before, `${path} was held`);
        assert.equal(await site.evaluate<boolean>(`!!${step(blue.bandId)}`), false, "no Setlist step");
        assert.equal(await hasForm(blue.bandId), false, "and no form");
        const buttons = await site.evaluate<{ text: string; height: number; named: boolean }[]>(
          `[...${plan(blue.bandId)}.querySelectorAll("button")].map((b) => ({ text: b.textContent.trim(), height: b.getBoundingClientRect().height, named: !!(b.getAttribute("aria-label") || b.textContent.trim()) }))`,
        );
        assert.deepEqual(buttons.map((b) => b.text), ["Try again", "Back to the band"], "Try again, and Back to the band");
        assert.ok(buttons.every((b) => b.height >= 44 && b.named), `each is a named 44 px box (${js(buttons)})`);
        await release();
        await app.click("Try again", plan(blue.bandId));
        await atStep(blue.bandId);
        await leaveStep(blue.bandId);
      } finally {
        await release();
        if (!(await hash()).startsWith(`#/band/${blue.bandId}`) || (await hash()).includes("/plan/")) {
          await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
        }
      }
    });
  }

  await check("Send refused, then the who-is-signed-in read never answers: the not-admin words and Send works again", async () => {
    await planFromGigs(blue.bandId);
    await tapRow(blue.bandId, "band", "Friday set");
    await atForm(blue.bandId, "Friday set");
    await setField(blue.bandId, "Gig name", "Held night");
    await setField(blue.bandId, "Date", dayFromNow(6));
    const before = await held();
    try {
      await site.evaluate(`window.__hold = ["/api/me"]; window.__refusePlan = true; true`);
      await app.click("Send to band", plan(blue.bandId));
      const shown = await app
        .until(
          `(${plan(blue.bandId)}?.textContent ?? "").includes("Only a band admin can do that.") && ![...${plan(blue.bandId)}.querySelectorAll("button")].find((b) => b.textContent.trim() === "Send to band")?.disabled`,
          "the not-admin words and Send enabled",
          40000,
        )
        .then(() => true, () => false);
      const send = await site.evaluate<boolean | null>(`[...(${plan(blue.bandId)}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Send to band")?.disabled ?? null`);
      assert.ok(shown, `the not-admin words and Send enabled within 40 s (Send disabled: ${send}; plan screen shows: ${js(await planText(blue.bandId))})`);
      assert.ok((await held()) > before, "/api/me was held");
      assert.ok(!(await gigsOf(terry, blue.bandId)).some((gig) => gig.name === "Held night"), "and no gig was sent");
    } finally {
      await release();
    }
    await cancelForm(blue.bandId).catch(async () => {
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      await onPage(blue.bandId);
    });
  });

  await check("the band page whose /api/bands/open never answers: its header and the offline words, not Loading for good", async () => {
    const before = await held();
    try {
      await hold(["/api/bands/open"]);
      await site.evaluate(`location.hash = "#/bands"`);
      await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      const shown = await app
        .until(`!!${page(blue.bandId)}?.querySelector("h2") && ${page(blue.bandId)}.textContent.includes(${js(OFFLINE_WORDS)})`, "the header and the offline words", 40000)
        .then(() => true, () => false);
      assert.ok(shown, `the header and the offline words within 40 s (band page shows: ${js(await pageText(blue.bandId))})`);
      assert.ok((await held()) > before, "/api/bands/open was held");
    } finally {
      await release();
    }
    await openBand(blue.bandId);
  });

  await check("the band page's Gigs whose /api/bands/gig/list never answers: the offline words, not Loading for good", async () => {
    const before = await held();
    try {
      await hold(["/api/bands/gig/list"]);
      await site.evaluate(`location.hash = "#/bands"`);
      await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      await app.until(bandPageReady(blue.bandId), "the band page", 15000);
      await section(blue.bandId, "Gigs");
      const shown = await app
        .until(`${page(blue.bandId)}.textContent.includes(${js(OFFLINE_WORDS)}) && !${page(blue.bandId)}.textContent.includes("Loading")`, "the offline words", 40000)
        .then(() => true, () => false);
      assert.ok(shown, `the offline words within 40 s (band page shows: ${js(await pageText(blue.bandId))})`);
      assert.ok((await held()) > before, "/api/bands/gig/list was held");
    } finally {
      await release();
    }
    await openBand(blue.bandId);
  });

  await check("the band page whose /api/bands/library never answers: Songs and Setlists show the offline words and Shared with me its saved rows, not Loading for good", async () => {
    const before = await held();
    try {
      await hold(["/api/bands/library"]);
      await site.evaluate(`location.hash = "#/bands"`);
      await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      await app.until(bandPageReady(blue.bandId), "the band page", 15000);
      for (const name of ["Songs", "Setlists"] as const) {
        await section(blue.bandId, name);
        const shown = await app
          .until(`${page(blue.bandId)}.textContent.includes(${js(OFFLINE_WORDS)}) && !${page(blue.bandId)}.textContent.includes("Loading")`, "the offline words", 40000)
          .then(() => true, () => false);
        assert.ok(shown, `${name}: the offline words within 40 s (band page shows: ${js(await pageText(blue.bandId))})`);
      }
      // Setlists > Shared with me reads the same library: this phone's saved rows, not Loading for good.
      await sharedOf(blue.bandId);
      const saved = await app
        .until(`${sharedRows(blue.bandId)}.length > 0 && !document.querySelector(".shared-setlists").textContent.includes("Loading")`, "the saved rows", 40000)
        .then(() => true, () => false);
      assert.ok(saved, "Shared with me: the band's setlists saved on this phone within 40 s");
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      await app.until(bandPageReady(blue.bandId), "the band page again", 15000);
      await app.until(`${page(blue.bandId)}.textContent.includes(${js(OFFLINE_WORDS)}) && !${page(blue.bandId)}.textContent.includes("Loading")`, "the band page's offline words again", 40000);
      assert.ok((await held()) > before, "/api/bands/library was held");
      const again = await site.evaluate<{ name: string; height: number }[]>(
        `[...${page(blue.bandId)}.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Try again").map((b) => ({ name: b.textContent.trim(), height: b.getBoundingClientRect().height }))`,
      );
      assert.equal(again.length, 1, `one Try again (band page shows: ${js(await pageText(blue.bandId))})`);
      assert.ok(again[0].height >= 44, `Try again is 44 px or more (${again[0].height})`);
      await release();
      await app.click("Try again", page(blue.bandId));
      const back = await app
        .until(`!${page(blue.bandId)}.textContent.includes(${js(OFFLINE_WORDS)}) && !${page(blue.bandId)}.textContent.includes("Loading") && !!${page(blue.bandId)}.querySelector(".band-setlist-row, .band-setlists-empty, .band-library-row, .band-library-songs-empty, .friends-list")`, "the band's setlists", 20000)
        .then(() => true, () => false);
      assert.ok(back, `Try again loads the library (band page shows: ${js(await pageText(blue.bandId))})`);
    } finally {
      await release();
    }
    await openBand(blue.bandId);
  });

  // Fix round of PR #214 (verify P2, src/within.ts:7): the 15 s limit counts until headers, then only a body that goes
  // quiet for 15 s. A big library on a slow link sends bytes for 20 s and still opens; a body that stops never does.
  const slowed = () => site.evaluate<number>("window.__calls.slowed");
  const slow = (path: string, how: "trickle" | "stall" | null) =>
    site.evaluate(`${how ? `window.__slow[${js(path)}] = ${js(how)}` : `delete window.__slow[${js(path)}]`}; true`);
  const LIBRARY_SHOWN = `!!${page(blue.bandId)}?.querySelector(".band-library-row, .band-library-songs-empty, .friends-list")`;

  await check("Plan a gig whose /api/bands/library body trickles in over 20 s: the Setlist step opens, never the offline words", async () => {
    await openBand(blue.bandId);
    await section(blue.bandId, "Gigs");
    const before = await slowed();
    try {
      await slow("/api/bands/library", "trickle");
      await app.click("Plan a gig", page(blue.bandId));
      const opened = await app
        .until(`!!${step(blue.bandId)} && !${step(blue.bandId)}.textContent.includes("Loading") || (${plan(blue.bandId)}?.textContent ?? "").includes(${js(OFFLINE_WORDS)})`, "the step or the offline words", 40000)
        .then(() => true, () => false);
      assert.ok(opened, `the step within 40 s (plan screen shows: ${js(await planText(blue.bandId))})`);
      assert.ok((await slowed()) > before, "/api/bands/library trickled");
      assert.ok(!(await planText(blue.bandId)).includes(OFFLINE_WORDS), `no offline words (plan screen shows: ${js(await planText(blue.bandId))})`);
      await atStep(blue.bandId);
      await slow("/api/bands/library", null);
      await leaveStep(blue.bandId);
    } finally {
      await slow("/api/bands/library", null);
      if ((await hash()).includes("/plan/")) await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
    }
  });

  await check("the band page whose /api/bands/library body trickles in over 20 s: Songs and Setlists show the library, never the offline words", async () => {
    const before = await slowed();
    try {
      await slow("/api/bands/library", "trickle");
      await site.evaluate(`location.hash = "#/bands"`);
      await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      await app.until(bandPageReady(blue.bandId), "the band page", 15000);
      for (const name of ["Songs", "Setlists"] as const) {
        if (name === "Setlists") {
          // Setlists > Shared with me mark link: the band's rows, never the offline words.
          await sharedOf(blue.bandId);
          const listed = await app
            .until(`${sharedRows(blue.bandId)}.length > 0 && !document.querySelector(".shared-setlists").textContent.includes("Loading")`, "the band's rows", 40000)
            .then(() => true, () => false);
          const words = await site.evaluate<string>(`document.querySelector(".shared-setlists")?.textContent ?? ""`);
          assert.ok(listed && !words.includes("No signal"), `${name}: the band's setlists within 40 s, no offline words (Setlists shows: ${js(words)})`);
          continue;
        }
        await section(blue.bandId, name);
        const settled = await app
          .until(`(${LIBRARY_SHOWN} && !${page(blue.bandId)}.textContent.includes("Loading")) || ${page(blue.bandId)}.textContent.includes(${js(OFFLINE_WORDS)})`, "the library or the offline words", 40000)
          .then(() => true, () => false);
        const text = await pageText(blue.bandId);
        assert.ok(settled && !text.includes(OFFLINE_WORDS), `${name}: the library within 40 s, no offline words (band page shows: ${js(text)})`);
      }
      assert.ok((await slowed()) > before, "/api/bands/library trickled");
    } finally {
      await slow("/api/bands/library", null);
    }
    await openBand(blue.bandId);
  });

  await check("Plan a gig whose /api/bands/library sends headers, then no bytes: the offline words and Try again by 32 s, then Try again opens the step", async () => {
    await openBand(blue.bandId);
    await section(blue.bandId, "Gigs");
    const before = await slowed();
    try {
      await slow("/api/bands/library", "stall");
      await app.click("Plan a gig", page(blue.bandId));
      const shown = await app
        .until(`(${plan(blue.bandId)}?.textContent ?? "").includes(${js(OFFLINE_WORDS)})`, "the offline words", 32000)
        .then(() => true, () => false);
      assert.ok(shown, `the offline words within 32 s (plan screen shows: ${js(await planText(blue.bandId))})`);
      assert.ok((await slowed()) > before, "/api/bands/library stalled");
      const buttons = await site.evaluate<{ text: string; height: number }[]>(
        `[...${plan(blue.bandId)}.querySelectorAll("button")].map((b) => ({ text: b.textContent.trim(), height: b.getBoundingClientRect().height }))`,
      );
      assert.deepEqual(buttons.map((b) => b.text), ["Try again", "Back to the band"], "Try again, and Back to the band");
      assert.ok(buttons.every((b) => b.height >= 44), `each is a 44 px box (${js(buttons)})`);
      await slow("/api/bands/library", null);
      await app.click("Try again", plan(blue.bandId));
      await atStep(blue.bandId);
      await leaveStep(blue.bandId);
    } finally {
      await slow("/api/bands/library", null);
      if ((await hash()).includes("/plan/")) await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
    }
  });

  await check("Get ready whose /api/bands/gig/pack never answers: the download words, and Get ready and Plan a gig tap again", async () => {
    await openBand(blue.bandId);
    await section(blue.bandId, "Gigs");
    const card = `${page(blue.bandId)}?.querySelector(${js(`.gig-card[data-gig="${porchGig}"]`)})`;
    await app.until(`!!${card}`, "the Porch night card", 15000);
    const before = await held();
    try {
      await hold(["/api/bands/gig/pack"]);
      await app.click("Get ready", card);
      const shown = await app
        .until(`${page(blue.bandId)}.textContent.includes("Can't download now")`, "the download words", 40000)
        .then(() => true, () => false);
      assert.ok(shown, `the download words within 40 s (band page shows: ${js(await pageText(blue.bandId))})`);
      assert.ok((await held()) > before, "/api/bands/gig/pack was held");
      const stuck = await site.evaluate<string[]>(
        `[...${page(blue.bandId)}.querySelectorAll("button")].filter((b) => b.disabled && ["Get ready", "Plan a gig"].includes(b.textContent.trim())).map((b) => b.textContent.trim())`,
      );
      assert.deepEqual(stuck, [], "Get ready and Plan a gig are not left disabled");
    } finally {
      await release();
    }
    await openBand(blue.bandId);
  });

  // Fix round 5 of PR #214 (Deep verify 48714350026, check:ux-theme-sweep THEME_BAIT): a reply read() rebuilt after
  // the body arrives keeps the server's url, so code that reads `response.url` inside json() still finds the path.
  await check("with json() reading new URL(this.url) as the theme bait does: the band page leaves Loading, shows its tabs, Plan a gig opens, every /api reply has its url", async () => {
    await site.evaluate(`(() => {
      window.__jsonUrls = [];
      window.__jsonNext = Response.prototype.json;
      Response.prototype.json = async function () {
        const body = await window.__jsonNext.call(this);
        window.__jsonUrls.push(this.url);
        new URL(this.url).pathname;
        return body;
      };
      return true;
    })()`);
    try {
      await site.evaluate(`location.hash = "#/bands"`);
      await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab");
      await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
      const left = await app
        .until(`${bandPageReady(blue.bandId)} && !${page(blue.bandId)}.textContent.includes("Loading")`, "the band page ready", 20000)
        .then(() => true, () => false);
      assert.ok(left, `the band page leaves Loading and shows its section (band page shows: ${js(await pageText(blue.bandId))})`);
      await section(blue.bandId, "Gigs");
      await app.click("Plan a gig", page(blue.bandId));
      await atStep(blue.bandId);
      const urls = await site.evaluate<string[]>("window.__jsonUrls");
      const paths = urls.filter(Boolean).map((url) => new URL(url).pathname);
      for (const path of ["/api/bands/open", "/api/bands/library", "/api/me"])
        assert.ok(paths.includes(path), `${path} was read through json() (read: ${js(paths)})`);
      assert.deepEqual(urls.filter((url) => !url), [], `every json() reply has a url (urls: ${js(urls)})`);
      await leaveStep(blue.bandId);
    } finally {
      await site.evaluate(`Response.prototype.json = window.__jsonNext; true`);
      if ((await hash()).includes("/plan/")) await site.evaluate(`location.hash = ${js(`#/band/${blue.bandId}`)}`);
    }
  });

  // Deep fix of PR #297: only a band's creator can share a setlist into it (worker/room-library.ts share-setlist), so a
  // non-creator admin's Setlist step offers only the band's own setlists and says why, and a not-creator refusal says
  // who can share, never "Try again later". Terry creates both bands below; Sam joins and Terry makes Sam an admin.
  const NOT_CREATOR = "Only a band's creator can share setlists to it.";
  const nonCreatorAdmin = async (name: string) => {
    const made = await band(terry, name, []);
    assert.equal((await appCalls("/api/bands/join", { code: made.code })).status, 200, `Sam joins ${name}`);
    assert.equal((await terry.call("/api/bands/make-admin", { bandId: made.bandId, userId: sam.userId })).status, 200, `Terry makes Sam an admin of ${name}`);
    return made.bandId;
  };

  await check("a non-creator admin's Setlist step offers only the band's setlists, says why, and plans from one", async () => {
    const owls = await nonCreatorAdmin("The Night Owls");
    await share(terry, owls, seed.songs.slice(0, 1).map(content), "Owl set");
    await planFromGigs(owls);
    const before = await calls();
    const seen = await shown(owls);
    assert.deepEqual(seen.heads, [GROUPS.band], `only the band group, no Mine and no Create (heads ${js(seen.heads)})`);
    assert.deepEqual(seen.band, ["Owl set"], "the band's setlist");
    assert.deepEqual(seen.mine, [], "none of Sam's own setlists is offered");
    assert.ok((await site.evaluate<string>(`${step(owls)}?.textContent ?? ""`)).includes(NOT_CREATOR), "the step says only the creator can share setlists");
    assert.ok(!(await buttonsIn(owls)).includes("+ New setlist"), "no + New setlist button");
    await tapRow(owls, "band", "Owl set");
    await atForm(owls, "Owl set");
    assert.equal((await calls()).shareSetlist, before.shareSetlist, "no share-setlist left the phone");
    await cancelForm(owls);
  });

  await check("a non-creator admin in a band with no setlist: the step says none yet and why, and offers no share", async () => {
    const quiet = await nonCreatorAdmin("The Quiet Owls");
    await planFromGigs(quiet);
    const seen = await shown(quiet);
    assert.deepEqual(seen.heads, [], `no groups (heads ${js(seen.heads)})`);
    const text = await planText(quiet);
    assert.ok(text.includes("No setlist in this band yet."), `says the band has no setlist yet (${text})`);
    assert.ok(text.includes(NOT_CREATOR), `says only the creator can share one (${text})`);
    assert.ok(!text.includes("Share a setlist first"), `never asks Sam to share (${text})`);
    const buttons = await buttonsIn(quiet);
    assert.ok(!buttons.includes("+ New setlist") && !buttons.includes("Go to Setlists"), `no share way out offered (${js(buttons)})`);
    assert.ok(buttons.includes("Back to the band"), "Back to the band");
    await app.click("Back to the band", plan(quiet));
    await onPage(quiet);
  });

  await check("a not-creator refusal of a share says who can share, never Try again later", async () => {
    await planFromGigs(blue.bandId);
    const before = await calls();
    await tapRow(blue.bandId, "mine", "Bar set");
    await askFor(blue.bandId, "Bar set");
    try {
      await site.evaluate(`window.__shareFails = "not-creator"`);
      await app.click("Public", ask(blue.bandId));
      assert.equal(await wordsAfter(blue.bandId), NOT_CREATOR, "the not-creator words");
      assert.ok((await calls()).shareSetlist > before.shareSetlist, "the share was tried");
      assert.equal(await hasForm(blue.bandId), false, "no form");
      assert.equal(await bandRows("Bar set"), 0, "the band has no Bar set");
    } finally {
      await site.evaluate(`window.__shareFails = null`);
    }
    await app.click("Cancel", ask(blue.bandId));
    await app.until(`!${ask(blue.bandId)}`, "Cancel to close the question");
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:import-setlist: ${failed} failed`);
  process.exit(1);
}
console.log("check:import-setlist passed");
