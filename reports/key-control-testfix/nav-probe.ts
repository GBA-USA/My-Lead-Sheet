/**
 * Measures the lyric-edit navigation race on the unfixed waits, one browser at a time.
 *   node --experimental-strip-types reports/key-control-testfix/nav-probe.ts
 * Per CPU rate: how slow a fixed loop runs before and after a navigation (is the throttle still on?), whether the page
 * that answers right after Page.navigate is the old one, and how long after /api/me's entry the sign-in wall shows.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startApi } from "../../scripts/api-session.ts";
import { appPage, PASSWORD_PEPPER } from "../../scripts/app-page.ts";
import { openSite } from "../../scripts/chrome.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const library = JSON.stringify(JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")));
let apiBase = "";
const site = await openSite(root, "nav-probe", () => apiBase);
const { worker, base } = await startApi({ APP_ORIGIN: site.origin, RP_ID: "127.0.0.1", PASSWORD_PEPPER });
apiBase = base;
const WALL = `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".shell-header")`;
const loop = () => site.evaluate<number>(`(() => { const t = performance.now(); let x = 0; for (let i = 0; i < 2e7; i += 1) x += i % 7; return Math.round(performance.now() - t + x * 0); })()`);
try {
  const page = await appPage(site);
  await site.send("Network.enable");
  let n = 0;
  for (const rate of [1, 4, 10, 20]) {
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Emulation.setCPUThrottlingRate", { rate });
    const loopBefore = await loop();
    await site.send("Page.navigate", { url: `${site.origin}/?n=${(n += 1)}#/songs` });
    await page.until(`document.readyState === "complete" && !!document.querySelector(".app")`, "load", 30000);
    const loopAfter = await loop();
    await site.send("Emulation.setCPUThrottlingRate", { rate });
    const loopReapplied = await loop();
    let stale = 0;
    const wallLag: number[] = [];
    for (let round = 0; round < 6; round += 1) {
      await site.send("Network.clearBrowserCookies");
      await site.evaluate(`localStorage.clear(); localStorage.setItem("leadSheetsLibraryV2", ${JSON.stringify(library)})`);
      n += 1;
      await site.send("Page.navigate", { url: `${site.origin}/?n=${n}#/song/901` });
      if ((await site.evaluate<string>("location.search")) !== `?n=${n}`) stale += 1;
      wallLag.push(
        await site.evaluate<number>(`new Promise((done) => {
          let seen = 0;
          const look = () => {
            if (!seen && performance.getEntriesByType("resource").some((e) => new URL(e.name).pathname === "/api/me")) seen = performance.now();
            if (seen && ${WALL}) return done(Math.round(performance.now() - seen));
            if (performance.now() > 60000) return done(-1);
            setTimeout(look, 5);
          };
          look();
        })`),
      );
    }
    console.log(JSON.stringify({ rate, loopBefore, loopAfter, loopReapplied, stale: `${stale}/6`, wallLagMs: wallLag }));
  }
} finally {
  await site.close();
  await worker.dispose();
}
