// Old vs new for share-cleanup (one run, not a check case). Builds the base tree (BASE_TREE) and this tree, signs a
// player in on each, and reads Setlists, a band page, Plan a gig and a song at 360, 390, 768, 1024 and 1280 px, light
// (day) and dark (stage). For each screen it compares relations, not pixel pins: the visible elements in document order
// (tag, classes, own text), each one's box relative to the viewport width, and no sideways overflow. It also records
// the screenshot hash. Run from this worktree: node --experimental-strip-types reports/share-cleanup/old-vs-new.ts
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "../../scripts/api-session.ts";
import { appPage, PASSWORD_PEPPER, settle } from "../../scripts/app-page.ts";
import { openSite } from "../../scripts/chrome.ts";

const here = fileURLToPath(new URL("../..", import.meta.url));
const baseTree = process.env.BASE_TREE;
if (!baseTree) throw new Error("BASE_TREE names the base worktree");
const outDir = process.env.SHOTS_DIR ?? "";
const js = (value: unknown) => JSON.stringify(value);
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];
const SONGS = ["Low Tide", "Harbor Lights", "Salt Road"];

/** Visible elements in order, with their box as a share of the viewport width, so a layout reads the same at any pixel ratio. */
const SIGNATURE = `(() => {
  const w = innerWidth;
  const r = (n) => Math.round((n / w) * 1000) / 1000;
  const rows = [];
  for (const el of document.body.querySelectorAll("*")) {
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    if (box.width === 0 || box.height === 0 || style.visibility === "hidden" || style.display === "none") continue;
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(" ").replace(/\\s+/g, " ").slice(0, 60);
    rows.push([el.tagName, String(el.className), own, r(box.left), r(box.top), r(box.width), r(box.height), style.color, style.backgroundColor].join("|"));
  }
  return { rows, overflow: document.documentElement.scrollWidth > innerWidth, theme: document.documentElement.dataset.theme };
})()`;

type Screen = { key: string; rows: string[]; overflow: boolean; theme: string; png: string };

/** One tree on its own Worker (fresh storage), so both trees start from the same empty server. */
async function runTree(root: string, label: string): Promise<Screen[]> {
  let apiBase = "";
  const site = await openSite(root, `share-cleanup-${label}`, () => apiBase);
  const origin = site.origin.replace("127.0.0.1", "localhost");
  const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
  apiBase = base;
  const app = await appPage(site);
  const appCalls = (path: string, body: object) =>
    site.evaluate<{ status: number; body: Record<string, string> }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const screens: Screen[] = [];
  try {
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
    if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
    await app.until("!!navigator.serviceWorker?.controller", "the service worker", 60000);
    await app.library();
    await app.signUp("Sam Rivera");
    const bandId = (await appCalls("/api/bands/create", { name: "Sam's Trio" })).body.bandId;
    /** The first built-in song without its phone id: the chart every shared test song copies. */
    const content = await site.evaluate<Record<string, unknown>>(
      `fetch("/data/library.json").then((r) => r.json()).then((d) => { const { id, ...song } = d.songs[0]; return song; })`,
    );
    const songIds: string[] = [];
    for (const title of SONGS) {
      const song = {
        ...content,
        title,
        artist: "Sam Rivera",
        body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: `${title} tonight` }] }],
      };
      const shared = await appCalls("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null });
      if (shared.status !== 200) throw new Error(`${title} share: ${js(shared)}`);
      songIds.push(shared.body.songId);
    }
    const set = await appCalls("/api/bands/library/share-setlist", {
      bandId,
      name: "Friday set",
      songIds,
      tags: ["pier"],
      choice: "public",
      localId: null,
    });
    if (set.status !== 200) throw new Error(`setlist share: ${js(set)}`);

    const page = `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
    const SCREENS: [string, () => Promise<void>][] = [
      [
        "setlists",
        async () => {
          await site.evaluate(`location.hash = "#/setlists"`);
          await app.until(
            `!!document.querySelector(".setlists") && !!document.querySelector(".shared-setlists[data-ready=true] .shared-setlist-row")`,
            "Setlists with Shared with me",
            15000,
          );
        },
      ],
      [
        "band-page",
        async () => {
          await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=songs`)}`);
          await app.until(
            `${page}?.dataset.view === "band" && !${page}.textContent.includes("Loading") && ${page}.querySelectorAll(".band-library-songs li").length === 3`,
            "the band page",
            15000,
          );
        },
      ],
      [
        "plan-gig",
        async () => {
          await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=songs`)}`);
          await app.until(`!!${page}?.querySelector(".next-gig")`, "Next gig", 15000);
          await app.click("Plan gig", `${page}.querySelector(".next-gig")`);
          await app.until(`location.hash.includes("/plan/") && !!document.querySelector(".plan-gig .gig-setlist-pick")`, "Plan a gig", 15000);
        },
      ],
      [
        "song",
        async () => {
          await site.evaluate(`location.hash = "#/song/1"`);
          await app.until(`!!document.querySelector(".sheet .sheet-name")`, "a song", 15000);
        },
      ],
    ];
    for (const [name, open] of SCREENS) {
      for (const width of WIDTHS) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: width < 700 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 700 });
        await open();
        for (const theme of THEMES) {
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
          await settle(400);
          const sig = await site.evaluate<{ rows: string[]; overflow: boolean; theme: string }>(SIGNATURE);
          const png = Buffer.from((await site.send("Page.captureScreenshot", { format: "png" })).data, "base64");
          const key = `${name}@${width}/${theme}`;
          if (outDir) writeFileSync(join(outDir, `${label}-${name}-${width}-${theme}.png`), png);
          screens.push({ key, ...sig, png: createHash("sha256").update(png).digest("hex").slice(0, 16) });
        }
        await site.evaluate(`location.hash = "#/songs"`);
        await app.until(`!!document.querySelector(".song-list")`, "My Songs");
      }
    }
    const errors = await app.errors();
    if (errors.length) console.log(`${label} page errors: ${js(errors)}`);
  } finally {
    await site.close();
    await worker.dispose();
  }
  return screens;
}

if (outDir) mkdirSync(outDir, { recursive: true });
let differ = 0;
{
  const old = await runTree(baseTree, "base");
  const now = await runTree(here, "head");
  console.log(`screens: base ${old.length}, head ${now.length}`);
  for (const [index, before] of old.entries()) {
    const after = now[index];
    const same =
      after && after.key === before.key && js(after.rows) === js(before.rows) && after.overflow === before.overflow && after.theme === before.theme;
    if (!same) differ += 1;
    console.log(
      `${same ? "same" : "DIFF"} ${before.key}: ${before.rows.length} elements, theme ${before.theme}, overflow ${before.overflow}; png base ${before.png} head ${after?.png}${before.png === after?.png ? " (equal)" : " (pixels differ)"}`,
    );
    if (!same && after) {
      const gone = before.rows.filter((row) => !after.rows.includes(row)).slice(0, 5);
      const added = after.rows.filter((row) => !before.rows.includes(row)).slice(0, 5);
      console.log(`  only base: ${js(gone)}\n  only head: ${js(added)}`);
    }
  }
  console.log(differ === 0 ? `all ${old.length} screens match the base` : `${differ} screen(s) differ`);
}
process.exit(differ === 0 ? 0 : 1);
