// Scratch probe for the fix round: the song-search results box at 360 px, with the app's own markup from
// src/song-search.tsx, screenshotted in stage, day and contrast.
// usage: node --experimental-strip-types search-results-shot.ts <repoRoot> <outDir>
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
const [root, out] = process.argv.slice(2);
const { openSite } = await import(pathToFileURL(join(root, "scripts/chrome.ts")).href);
const site = await openSite(root, "search-results-shot");
try {
  await site.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await site.send("Page.navigate", { url: `${site.origin}/#/songs` });
  for (let end = Date.now() + 15000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) if (await site.evaluate(`!!document.querySelector(".song-list a.song-row")`)) break;
  const rows = ["Blue Water", "Night Train", "Open Road"].map((t, i) => `<li><button type="button" class="song-row song-search-row"><span class="song-title">${t}</span><span class="song-artist">Artist ${i + 1}</span><span class="song-meta">199${i} · 3:3${i}</span></button></li>`).join("");
  await site.evaluate(`(() => { const list = document.querySelector(".song-list"); const s = document.createElement("section"); s.className = "song-search"; s.innerHTML = ${JSON.stringify(`<ul class="song-search-results" aria-label="Songs found">${rows}</ul>`)}; list.before(s); s.scrollIntoView(); })()`);
  for (const theme of ["stage", "day", "contrast"]) {
    await site.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`);
    await new Promise((r) => setTimeout(r, 150));
    const box = await site.evaluate<{ x: number; y: number; w: number; h: number }>(`(() => { const r = document.querySelector(".song-search-results").getBoundingClientRect(); return { x: 0, y: Math.max(0, r.top - 12), w: 360, h: r.height + 120 }; })()`);
    const shot = await site.send("Page.captureScreenshot", { format: "png", clip: { x: box.x, y: box.y, width: box.w, height: box.h, scale: 1 } });
    writeFileSync(join(out, `search-results-${theme}-360.png`), Buffer.from(shot.data, "base64"));
    console.log(`wrote search-results-${theme}-360.png`);
  }
} finally {
  await site.close();
}
