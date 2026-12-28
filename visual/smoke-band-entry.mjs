// Usage: node smoke-band-entry.mjs <url> <outDir>  Preview-only: when ACCOUNT_REQUIRED=1 (PR #285, Terry Dec 18 2026), fresh context shows sign-in wall and signed-in context reaches Band ("+ New band"). When open access, fresh context opens straight into Band with no login. Read-only (creates nothing).
// Updated 2026-12-24 after PR #299 (nav-hamburger): open Bands via .shell-header .nav-menu-btn -> .nav-menu-panel [data-nav=bands].
import { chromium } from "playwright-core"; import { mkdirSync, writeFileSync } from "node:fs";
const [url, out] = process.argv.slice(2); mkdirSync(out, { recursive: true }); const res = [];
const me = await fetch(`${url}/api/me`).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) })).catch(() => ({ status: 0, body: null }));
const wallOn = Boolean(me.body && me.body.accountRequired);
const watch = `window.__login = new Set(); new MutationObserver(() => {
  if (document.querySelector(".account-sheet[data-step]")) __login.add("sign-in sheet");
  if ([...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Sign in" && !b.closest(".songs-sign-in"))) __login.add("Sign in button");
  const hit = [...document.querySelectorAll(".songs-sign-in")].map((p) => p.innerText).reduce((text, words) => text.split(words).join(""), document.body?.innerText ?? "").match(/Continue as|Sign in to|Sign in with|Create an account|Face ID|fingerprint|[Pp]asskey|[Pp]assword/);
  if (hit) __login.add(hit[0]); }).observe(document, { subtree: true, childList: true, characterData: true });`;
const launchOpts = process.env.SMOKE_BROWSER ? { executablePath: process.env.SMOKE_BROWSER, args: ["--mute-audio"] } : { executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] };
async function openBands(pg) {
  await pg.evaluate(() => {
    const btn = document.querySelector(".shell-header .nav-menu-btn");
    if (!btn) throw new Error("no .shell-header .nav-menu-btn");
    if (btn.getAttribute("aria-expanded") !== "true") btn.click();
  });
  await pg.waitForSelector(".nav-menu-panel [data-nav=bands]", { state: "visible", timeout: 5000 });
  await pg.evaluate(() => document.querySelector(".nav-menu-panel [data-nav=bands]").click());
}
const b = await chromium.launch(launchOpts);
for (const [n, w, h, m] of [["phone", 390, 844, true], ["desktop", 1280, 800, false]]) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, isMobile: m, hasTouch: m });
  if (!wallOn) await ctx.addInitScript(watch);
  const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", (e) => errs.push(String(e)));
  let ok = false, got = {};
  try {
    if (wallOn) {
      await pg.goto(`${url}/`, { waitUntil: "networkidle" }); await pg.waitForTimeout(800);
      const wall = await pg.evaluate(() => ({ sheet: !!document.querySelector(".account-sheet[data-step]"), hasNav: !!document.querySelector(".shell-header .nav-menu-btn"), over: document.documentElement.scrollWidth > innerWidth }));
      const enter = await ctx.request.post(`${url}/api/preview-enter`, { headers: { origin: url } });
      if (enter.status() !== 200) throw new Error(`preview-enter status ${enter.status()}`);
      await pg.goto(`${url}/`, { waitUntil: "networkidle" }); await pg.waitForTimeout(800);
      const first = await pg.evaluate(() => ({ hash: location.hash, text: document.body.innerText.length, hasNav: !!document.querySelector(".shell-header .nav-menu-btn") }));
      await openBands(pg);
      await pg.waitForFunction(() => [...document.querySelectorAll("button")].some((x) => x.textContent.trim() === "+ New band"), null, { timeout: 15000 });
      await pg.waitForTimeout(800);
      const note = await pg.evaluate(() => document.querySelector(".bands-tab-note")?.textContent ?? null);
      await pg.screenshot({ path: `${out}/${n}_bands.png` });
      got = { wall, first, note, errs }; ok = wall.sheet && !wall.over && first.hasNav && first.text > 100 && errs.length === 0;
    } else {
      await pg.goto(`${url}/`, { waitUntil: "networkidle" }); await pg.waitForTimeout(800);
      const first = await pg.evaluate(() => ({ hash: location.hash, text: document.body.innerText.length, hasNav: !!document.querySelector(".shell-header .nav-menu-btn") }));
      await openBands(pg);
      await pg.waitForFunction(() => [...document.querySelectorAll("button")].some((x) => x.textContent.trim() === "+ New band"), null, { timeout: 15000 });
      await pg.waitForTimeout(800);
      const login = await pg.evaluate(() => [...window.__login]);
      const note = await pg.evaluate(() => document.querySelector(".bands-tab-note")?.textContent ?? null);
      await pg.screenshot({ path: `${out}/${n}_bands.png` });
      got = { first, login, note, errs }; ok = first.hasNav && first.text > 100 && login.length === 0 && errs.length === 0;
    }
  } catch (e) { got = { error: String(e), login: wallOn ? null : await pg.evaluate(() => [...(window.__login||[])]).catch(() => null), errs }; await pg.screenshot({ path: `${out}/${n}_fail.png` }).catch(() => {}); }
  res.push({ check: wallOn ? `${n} wall + signed-in Band reachable` : `${n} fresh context: app opens, Band reachable, no login`, ok, got }); await ctx.close();
}
await b.close(); writeFileSync(`${out}/SMOKE-BAND.json`, JSON.stringify(res, null, 2));
for (const r of res) console.log(`${r.ok ? "ok  " : "FAIL"} ${r.check} ${JSON.stringify(r.got).slice(0, 200)}`);
process.exit(res.every((r) => r.ok) ? 0 : 1);
