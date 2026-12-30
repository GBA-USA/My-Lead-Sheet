// Copy to scripts/zz-row-parity.ts and run there: the signed-out Bands row in its wrapper against the bare button it replaced.
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
let base = "";
const site = await openSite(fileURLToPath(new URL("..", import.meta.url)), "zz-row-parity", () => base);
const origin = site.origin.replace("127.0.0.1", "localhost");
const api = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "" });
base = api.base;
let bad = 0;
/** The picture once three captures in a row are the same, so a running transition is never compared. */
async function still(): Promise<string> {
  let last = "", same = 0;
  for (let n = 0; n < 30; n += 1) {
    const now = (await site.send("Page.captureScreenshot", { format: "png" })).data as string;
    same = now === last ? same + 1 : 0;
    if (same === 2) return now;
    last = now;
    await settle(100);
  }
  throw new Error("the picture never settled");
}
try {
  const app = await appPage(site);
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`!!document.querySelector(".shell-header .nav-menu-btn")`, "the app", 20000);
  for (const width of [360, 390, 768, 1024, 1280])
    for (const theme of ["day", "stage"]) {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height: 780, deviceScaleFactor: 2, mobile: width < 768 });
      await site.evaluate(`document.documentElement.dataset.theme = "${theme}"; document.querySelector(".nav-menu-btn").getAttribute("aria-expanded") === "true" || document.querySelector(".nav-menu-btn").click()`);
      await settle(400);
      const look = async () => ({
        box: await site.evaluate<string>(`JSON.stringify([...document.querySelectorAll(".nav-menu-panel, .nav-menu-panel [data-nav]")].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }))`),
        png: await still(),
      });
      const wrapped = await look();
      const had = await site.evaluate<boolean>(`(() => { const row = document.querySelector(".nav-tree-row-bands"); if (!row) return false; window.__row = row; row.replaceWith(row.firstElementChild); return true; })()`);
      await settle(150);
      const bare = await look();
      await site.evaluate(`(() => { const b = document.querySelector("[data-nav=bands]"); b.replaceWith(__row); __row.append(b); })()`);
      const ok = had && wrapped.box === bare.box && wrapped.png === bare.png;
      if (!ok) bad += 1;
      console.log(`${ok ? "ok  " : "FAIL"} ${width} ${theme} wrapper=${had} boxes same=${wrapped.box === bare.box} pixels same=${wrapped.png === bare.png} ${wrapped.box}${wrapped.box === bare.box ? "" : ` vs ${bare.box}`}`);
    }
} finally {
  await site.close();
  await api.worker.dispose();
}
process.exit(bad ? 1 : 0);
