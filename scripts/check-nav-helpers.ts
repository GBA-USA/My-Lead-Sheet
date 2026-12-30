import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import {
  BAND_SECTION_NAMES,
  RESET_LINK_BUTTON,
  bandPageReady,
  bandSectionNames,
  bandSectionSelected,
  inviteShown,
  openBandInvite,
  openBandSection,
  resetBandLink,
} from "./nav-band.ts";
import { leaveScreen, openSection, SECTION_NAMES, type SectionName, sectionNames, sectionSelected } from "./nav-shell.ts";

/**
 * The checks' ways around the app (scripts/nav-shell.ts, scripts/nav-band.ts) land where they say, on the built app. Every
 * check that opens a section or leaves a screen through the ☰ menu, taps a band tab, or Show as QR's Reset link goes through these, so a Bands UI
 * change that moves one of them shows here first, by name, and is fixed in one helper.
 *
 * - `openSection` lands on each menu section's route `#/<name>` with that row current; `sectionNames` reads `SECTION_NAMES` in order.
 * - `openBandSection` lands on each band section (`?s=<section>`, Songs may be the bare band route) with that tab selected;
 *   `bandSectionNames` reads `BAND_SECTION_NAMES` in order.
 * - `leaveScreen` from a song lands on the song list.
 * - `openBandInvite(qr)` opens the invite view (`inviteShown`); `resetBandLink` there asks "Reset the link?".
 * - A tab that is not there throws, never passes quietly. So does a control the player cannot see (no box, `visibility: hidden`)
 *   or one marked `aria-disabled`, the walker's `ui.press` rule (src/test-driver.ts `isVisible`).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: { id: number; title: string }[] };
const SONG = seed.songs[0];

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

let apiBase = "";
const site = await openSite(root, "check-nav-helpers", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;
try {
  const app = await appPage(site);
  type Reply = { status: number; body: Record<string, unknown> };
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const hash = () => site.evaluate<string>("location.hash");
  const go = async (to: string, ready: string, what: string) => {
    await site.evaluate(`location.hash = ${js(to)}`);
    await app.until(ready, what, 15000);
  };

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone", 15000);
  await app.signUp("Terry Bass");
  const created = await appCalls("/api/bands/create", { name: "The Porch Lights" });
  assert.equal(created.status, 200, `Terry makes The Porch Lights (${js(created.body)})`);
  const bandId = created.body.bandId as string;
  const code = (await appCalls("/api/codes", { kind: "band", bandId })).body.code as string;
  const sam = await passwordPlayer(base, origin, "Sam Rivera", "samrivera");
  assert.equal((await sam.call("/api/bands/join", { code })).status, 200, "Sam joins The Porch Lights");

  await check("openSection lands on each top tab's route with that tab selected, from every other tab", async () => {
    await go("#/songs", `!!document.querySelector(".song-list")`, "My Songs");
    const order: SectionName[] = ["setlists", "bands", "songs", "bands", "setlists", "songs"];
    for (const name of order) {
      await openSection(site, name);
      await app.until(`location.hash.startsWith(${js(`#/${name}`)}) && ${sectionSelected(name)}`, `${SECTION_NAMES[name]} open and selected`);
      for (const other of Object.keys(SECTION_NAMES) as SectionName[]) {
        if (other !== name) assert.equal(await site.evaluate<boolean>(sectionSelected(other)), false, `${other} is not selected while ${name} is open`);
      }
    }
  });

  await check("sectionNames reads the top tabs in SECTION_NAMES order", async () => {
    assert.deepEqual(await sectionNames(site), Object.values(SECTION_NAMES));
  });

  await check("openBandSection lands on each band section with that tab selected", async () => {
    await go(`#/band/${bandId}`, bandPageReady(bandId), "the band page");
    for (const name of [...BAND_SECTION_NAMES.slice(1), ...BAND_SECTION_NAMES]) {
      await openBandSection(site, bandId, name);
      await app.until(bandSectionSelected(bandId, name), `the ${name} section selected`);
      const at = await hash();
      const lower = name.toLowerCase();
      assert.ok(at === `#/band/${bandId}?s=${lower}` || (name === "Setlists" && at === `#/band/${bandId}`), `${name} lands on its route (at ${at})`);
      for (const other of BAND_SECTION_NAMES) {
        if (other !== name) assert.equal(await site.evaluate<boolean>(bandSectionSelected(bandId, other)), false, `${other} is not selected while ${name} is open`);
      }
    }
  });

  await check("openBandSection with no band id taps the open band page's tab", async () => {
    await openBandSection(site, null, "Members");
    await app.until(bandSectionSelected(null, "Members"), "Members selected on the open band page");
    assert.equal(await hash(), `#/band/${bandId}?s=members`);
  });

  await check("bandSectionNames reads the band tabs in BAND_SECTION_NAMES order", async () => {
    assert.deepEqual(await bandSectionNames(site), [...BAND_SECTION_NAMES]);
  });

  await check("a tab that is not there throws instead of passing quietly", async () => {
    await assert.rejects(openBandSection(site, "no-such-band", "Chat"), /no Chat section/);
    assert.equal(await hash(), `#/band/${bandId}?s=members`, "nothing moved");
  });

  await check("leaveScreen from a song lands on the song list", async () => {
    await go("#/songs", `!!document.querySelector(".song-list")`, "My Songs");
    await go(`#/song/${SONG.id}`, `!!document.querySelector(".sheet .sheet-name")`, SONG.title);
    await leaveScreen(site);
    await app.until(`location.hash === "#/songs" && !!document.querySelector(".song-list") && !document.querySelector(".sheet .sheet-name")`, "the song list after Back");
  });

  await check("openBandInvite(qr) opens the invite view, and resetBandLink there asks Reset the link?", async () => {
    await go(`#/band/${bandId}`, bandPageReady(bandId), "the band page");
    assert.equal(await site.evaluate<boolean>(inviteShown()), false, "the invite view is closed before the tap");
    await openBandInvite(site, "qr");
    await app.until(inviteShown(), "the invite view", 10000);
    await resetBandLink(site, 10000);
    await app.until(`document.querySelector(".band-invite-sheet")?.textContent.includes("Reset the link?")`, "the Reset the link? ask", 10000);
  });

  const HIDE_MARK = "data-nav-helpers-hide";
  const hideWith = (css: string) =>
    `(() => { const s = document.createElement("style"); s.setAttribute(${js(HIDE_MARK)}, ""); s.textContent = ${js(css)}; document.head.append(s); return true; })()`;
  const ariaDisable = (find: string) => `(() => { const el = ${find}; el.setAttribute("aria-disabled", "true"); el.setAttribute(${js(HIDE_MARK)}, ""); return true; })()`;
  const unhide = () =>
    site.evaluate(`(() => {
      for (const el of document.querySelectorAll(${js(`[${HIDE_MARK}]`)})) {
        if (el.tagName === "STYLE") el.remove();
        else { el.removeAttribute("aria-disabled"); el.removeAttribute(${js(HIDE_MARK)}); }
      }
      return true;
    })()`);
  const refuses = async (screen: [string, string, string], hide: string, tap: () => Promise<void>, refusal: RegExp) => {
    await go(...screen);
    const at = await hash();
    await site.evaluate(hide);
    try {
      await assert.rejects(tap(), refusal);
      assert.equal(await hash(), at, "nothing moved");
    } finally {
      await unhide();
      await site.evaluate(`(() => { const menu = document.querySelector(".shell-header .nav-menu-btn"); if (menu?.getAttribute("aria-expanded") === "true") menu.click(); return true; })()`);
    }
  };
  const SONG_SCREEN: [string, string, string] = [`#/song/${SONG.id}`, `!!document.querySelector(".sheet .sheet-name")`, SONG.title];
  const BAND_SCREEN: [string, string, string] = [`#/band/${bandId}`, bandPageReady(bandId), "the band page"];

  await check("a header ☰ the player cannot see (display: none) is not clicked, so leaving the screen throws", () =>
    refuses(SONG_SCREEN, hideWith(`.shell-header .nav-menu-btn { display: none !important; }`), () => leaveScreen(site), /no menu row that leaves the screen/),
  );

  await check("a menu row with visibility: hidden throws instead of being clicked", () =>
    refuses(["#/songs", `!!document.querySelector(".song-list")`, "My Songs"], hideWith(`.nav-menu-panel [data-nav=setlists] { visibility: hidden !important; }`), () => openSection(site, "setlists"), /no menu row setlists/),
  );

  await check("a band page that is not shown throws instead of navigating", () =>
    refuses(BAND_SCREEN, hideWith(`.band-page { display: none !important; }`), () => openBandSection(site, bandId, "Chat"), /no Chat section/),
  );

  const INVITE_SCREEN: [string, string, string] = [`#/band/${bandId}?s=invite`, `${inviteShown()} && !!(${RESET_LINK_BUTTON})`, "the invite sheet"];
  await check("a band button marked aria-disabled throws instead of being clicked", () =>
    refuses(INVITE_SCREEN, ariaDisable(RESET_LINK_BUTTON), () => resetBandLink(site), /no enabled Reset link on the invite sheet/),
  );

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:nav-helpers: ${failed} failed`);
  process.exit(1);
}
console.log("check:nav-helpers passed");
