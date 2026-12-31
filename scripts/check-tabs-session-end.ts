import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openSite, type Site } from "./chrome.ts";
import { passwordKey } from "../src/password.ts";

/**
 * check:tabs-session-end — a sign-out or an account switch in one tab shows in every other open tab of the app at once,
 * with no reload and nothing deleted (src/storage.ts hears the signed-in mark, src/account.tsx `useAccount` follows it).
 *
 * Real Worker (Miniflare) and real headless Chrome (`CHROME`) with two tabs on one profile, so they share localStorage and
 * the sign-in cookie as two tabs on a phone do. Every wait polls until the screen shows what it waits for; nothing sleeps a
 * fixed time. Tab 2 carries a marker set once at load, so a reload would show. Made-up players and songs only.
 * SHOTS=<folder> saves both tabs at every width, light and dark.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.SHOTS ?? "";
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"] as const;
const PASSWORD = "violet tram 42 lantern"; // scripts/app-page.ts passwordPlayer's password
// The keys this check reads, written out so a renamed key fails here: src/storage.ts SIGNED_IN_KEY, LIBRARY_KEY.
const KEYS = { mark: "leadSheetsSignedIn", library: "leadSheetsLibraryV2" };
// The words the Settings door shows (src/settings.tsx SettingsDoor), written here so a change to them fails this check.
const GUEST = "Guest";
/**
 * Re-pin (signin-wall-on): the Worker requires an account, so a signed-out tab shows the sign-in wall (the sign-in screen with no ✕
 * and nothing of the app behind it) where it showed the Guest door; the signed-out asserts wait for the wall.
 */
const WALL = `(() => { const sheet = document.querySelector(".account-sheet[data-step]"); return sheet?.dataset.step === "start" && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
void GUEST;
const FOLLOW_MS = 2000;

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

// Wrangler, as it loads, sends Node's fetch through its own proxy dispatcher when proxy variables are set, and that one
// refuses the content-length of the page's forwarded POSTs. Everything here stays on this machine, so Node's own dispatcher
// is kept from before wrangler loads and put back after.
const DISPATCHER = Symbol.for("undici.globalDispatcher.1");
const slots = globalThis as unknown as Record<symbol, unknown>;
await fetch("data:,start"); // the first fetch makes Node set up its own dispatcher
const nodeDispatcher = slots[DISPATCHER];
const { unstable_readConfig } = await import("wrangler");
const { startApi } = await import("./api-session.ts");
const { existingPhoneScript, PASSWORD_PEPPER, passwordPlayer } = await import("./app-page.ts");
const keepNodeFetch = () => {
  if (nodeDispatcher !== undefined) slots[DISPATCHER] = nodeDispatcher;
};
keepNodeFetch();

const configured = unstable_readConfig({ config: "worker/wrangler.jsonc", env: "test" }).vars.MY_SONGS_PER_ACCOUNT;
const MY_SONGS_PER_ACCOUNT = typeof configured === "string" ? configured : "";

// The name is unique per run, so this run finds its own Chrome profile and the port Chrome wrote there.
const NAME = `check-tabs-session-end-${process.pid}`;
let apiBase = "";
const site = await openSite(root, NAME, () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, MY_SONGS_PER_ACCOUNT });
keepNodeFetch();
apiBase = base;

/** A second tab in the same Chrome, on the same profile: a page target of its own, driven on its own DevTools socket. */
async function secondTab(): Promise<Site> {
  const profile = readdirSync(tmpdir()).find((entry) => entry.startsWith(`${NAME}-chrome-`));
  assert.ok(profile, "this run's Chrome profile");
  const port = readFileSync(join(tmpdir(), profile, "DevToolsActivePort"), "utf8")
    .split("\n")[0]
    .trim();
  // A window of its own, so both tabs stay on screen and draw frames, as two app windows side by side do.
  const browser = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as { webSocketDebuggerUrl: string };
  const control = new WebSocket(browser.webSocketDebuggerUrl);
  await new Promise((resolve) => control.addEventListener("open", resolve, { once: true }));
  const targetId = await new Promise<string>((resolve, reject) => {
    control.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id !== 1) return;
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result.targetId);
    });
    control.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true } }));
  });
  control.close();
  const socket = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
  await new Promise((resolve) => socket.addEventListener("open", resolve, { once: true }));
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });
  let nextId = 0;
  const send: Site["send"] = (method, params = {}) => {
    const id = (nextId += 1);
    socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  };
  const evaluate = async <T>(expression: string): Promise<T> => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value as T;
  };
  return { origin: site.origin, send, evaluate, close: async () => socket.close() };
}

/** A song as this build stores one, for addSong to copy. */
let stored = "";
new Function("localStorage", await existingPhoneScript())({ setItem: (_key: string, text: string) => (stored = text) });
const TEMPLATE = JSON.parse(stored).songs[0] as { id: number };

/** One tab, driven the way a player taps it. Waits poll the screen each frame until it shows what they wait for. */
function tab(page: Site, label: string) {
  const until = async (expression: string, what: string, ms = 15000) => {
    const ok = await page.evaluate<boolean>(`new Promise((done) => {
      const end = performance.now() + ${ms};
      const look = () => { let seen = false; try { seen = !!(${expression}); } catch {} if (seen) return done(true); if (performance.now() > end) return done(false); setTimeout(look, 16); };
      look();
    })`);
    if (!ok) throw new Error(`${label}: timed out waiting for ${what} (${await page.evaluate<string>("location.href")}, door ${js(await door())})`);
  };
  const door = () => page.evaluate<string>(`document.querySelector(".shell-header [aria-label=Settings]")?.textContent.trim() ?? ""`);
  const titles = () => page.evaluate<string[]>(`[...document.querySelectorAll(".song-list .song-title")].map((t) => t.textContent.trim())`);
  // Re-pin (signin-wall-on): a signed-out tab is ready on the sign-in wall.
  // Rule flip (starter-songs-swap): these accounts are made through the API, so they start with no songs, and a tab with none is ready too.
  const ready = () =>
    until(
      `!!document.querySelector(".shell-header [aria-label=Settings] .settings-door-initial") || ${WALL}`,
      "My Songs, or the sign-in wall signed out",
    );
  const open = async () => {
    await page.send("Page.enable");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await page.send("Page.navigate", { url: `${origin}/#/songs` });
    await until(`location.origin === ${js(origin)} && document.readyState === "complete"`, "the app to load");
    await ready();
  };
  const reload = async () => {
    await page.evaluate(`window.__beforeReload = true; location.reload(); true`);
    await until(`!window.__beforeReload && document.readyState === "complete"`, "the reload");
    await ready();
  };
  /** Signs in to the API with a password from this tab, as the sign-in sheet's request does; the cookie lands in the profile both tabs share. */
  const signInCookie = async (player: { handle: string }) => {
    const salt = await page.evaluate<string>(
      `fetch("/api/auth/password/salt", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ handle: player.handle }))} }).then((r) => r.json()).then((b) => b.salt)`,
    );
    const key = await passwordKey(PASSWORD, salt);
    const status = await page.evaluate<number>(
      `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ handle: player.handle, key }))} }).then((r) => r.status)`,
    );
    assert.equal(status, 200, `${label}: ${player.handle} signs in`);
  };
  /** Settings, Account, then Sign out, as a player taps it; then the sheet and Settings close. */
  const signOut = async () => {
    const button = (scope: string, text: string) =>
      `[...document.querySelectorAll(${js(`${scope} button`)})].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled)`;
    const tap = async (scope: string, text: string) => {
      await until(button(scope, text), `${text} to tap`);
      await page.evaluate(`${button(scope, text)}.click(); true`);
    };
    await page.evaluate(`document.querySelector(".settings") || document.querySelector(".shell-header [aria-label=Settings]").click(); true`);
    await tap(".settings [role=group][aria-label=Account]", "Account");
    await tap(".account-sheet[data-step=account]", "Sign out");
    await until(
      `localStorage.getItem(${js(KEYS.mark)}) === null && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`,
      "the sign-out",
    );
    // Re-pin (signin-wall-on): signed out where an account is required, the sheet is the wall: no ✕ and no Settings behind it.
    if (await page.evaluate<boolean>(`!document.querySelector(".account-sheet[data-step] .account-close")`)) return until(WALL, "the sign-in wall after Sign out");
    await tap(".account-sheet[data-step]", "✕");
    await until(`!document.querySelector(".account-sheet[data-step]")`, "the sign-in sheet to close");
    await page.evaluate(`document.querySelector(".settings") && document.querySelector(".shell-header [aria-label=Back]").click(); true`);
    await until(`!document.querySelector(".settings")`, "Settings to close");
  };
  /** Adds a made-up song to this phone's library the way a save leaves it: a stored song under a new id and title. */
  const addSong = (title: string) =>
    page.evaluate<boolean>(`(() => {
      const library = JSON.parse(localStorage.getItem(${js(KEYS.library)}));
      const song = ${js(TEMPLATE)};
      song.id = Math.max(song.id, ...library.songs.map((s) => s.id)) + 1;
      if (typeof song.chordpro === "string") song.chordpro = song.chordpro.replace(/^\\{title: .*\\}$/m, "{title: " + ${js(title)} + "}");
      song.title = ${js(title)};
      library.songs.push(song);
      localStorage.setItem(${js(KEYS.library)}, JSON.stringify(library));
      return true;
    })()`);
  /** Every stored value on this phone that holds `text`: a song the phone still keeps somewhere. */
  const kept = (text: string) =>
    page.evaluate<string[]>(`Object.keys(localStorage).filter((k) => (localStorage.getItem(k) ?? "").includes(${js(text)}))`);
  /** Counts /api/me requests from now on, and records every door word and song title the screen shows, each frame. */
  const watch = () =>
    page.evaluate(`(() => {
      window.__watch = { me: 0, doors: [], titles: [] };
      if (!window.__fetchWrapped) {
        window.__fetchWrapped = true;
        const real = window.fetch.bind(window);
        window.fetch = (input, init) => { if (String(input instanceof Request ? input.url : input).includes("/api/me")) window.__watch.me += 1; return real(input, init); };
      }
      const look = () => {
        const d = document.querySelector(".shell-header [aria-label=Settings]")?.textContent.trim() ?? "";
        if (window.__watch.doors.at(-1) !== d) window.__watch.doors.push(d);
        for (const t of document.querySelectorAll(".song-list .song-title")) if (!window.__watch.titles.includes(t.textContent.trim())) window.__watch.titles.push(t.textContent.trim());
        requestAnimationFrame(look);
      };
      if (!window.__watching) { window.__watching = true; look(); }
      return true;
    })()`);
  const watched = () => page.evaluate<{ me: number; doors: string[]; titles: string[] }>(`window.__watch`);
  return { page, until, door, titles, open, reload, signInCookie, signOut, addSong, kept, watch, watched };
}

const ada = await passwordPlayer(base, origin, "Ada Keys", "adakeys");
const ben = await passwordPlayer(base, origin, "Ben Horn", "benhorn");
const ADA_SONG = "Lantern Road Ada";
const BEN_SONG = "Harbor Lights Ben";

const one = tab(site, "tab 1");
const two = tab(await secondTab(), "tab 2");
/** Both tabs signed in as `player`, as after a sign-in in tab 1 and a launch of tab 2; tab 2 gets a marker a reload would drop. */
const bothSignedIn = async (player: typeof ada, initial: string) => {
  await one.signInCookie(player);
  await one.reload();
  await one.until(
    `localStorage.getItem(${js(KEYS.mark)}) === ${js(player.userId)} && document.querySelector(".settings-door-initial")?.textContent.trim() === ${js(initial)}`,
    `${player.handle} in tab 1`,
  );
  await two.reload();
  await two.until(`document.querySelector(".settings-door-initial")?.textContent.trim() === ${js(initial)}`, `${player.handle} in tab 2`);
  await two.page.evaluate(`window.__sameLoad = true`);
};
const sameLoad = () => two.page.evaluate<boolean>(`window.__sameLoad === true`);

await one.open();
await two.open();

// Setup: Ben backs up a song of his own from this phone, then signs out, so an account switch to Ben has songs to bring back.
async function benHasSong() {
  await bothSignedIn(ben, "B");
  await one.addSong(BEN_SONG);
  await one.reload();
  // Polls Ben's backup on the server until the song tab 1's sync sent is there.
  const backedUp = async () => {
    const reply = await fetch(new URL("/api/backup", base), {
      method: "POST",
      headers: { "content-type": "application/json", origin, "x-song-shape": "chordpro", cookie: ben.cookie },
      body: js({ since: 0, changes: [] }),
    });
    const { rows } = (await reply.json()) as { rows: { key: string; value: string | null }[] };
    return rows.some((row) => row.value?.includes(BEN_SONG));
  };
  for (const end = Date.now() + 15000; !(await backedUp()); await new Promise((next) => setTimeout(next, 100))) {
    if (Date.now() > end) throw new Error("Ben's song never reached his backup");
  }
  await one.signOut();
  await two.reload();
  await two.until(
    WALL,
    "tab 2 signed out after setup",
  );
}

try {
  await benHasSong();
} catch (error) {
  failed += 1;
  console.log(`FAIL setup (Ben backs up a song): ${error instanceof Error ? error.message : String(error)}`);
}

await check(
  "sign out in another tab: both tabs signed in as A, sign out in tab 1, tab 2 shows signed out within 2 s, no reload, no data deleted",
  async () => {
    await bothSignedIn(ada, "A");
    await one.addSong(ADA_SONG);
    await two.until(
      `[...document.querySelectorAll(".song-list .song-title")].some((t) => t.textContent.trim() === ${js(ADA_SONG)})`,
      "Ada's song in tab 2",
    );
    await one.reload();
    await two.watch();
    const keptBefore = await one.kept(ADA_SONG);
    assert.ok(keptBefore.length > 0, "Ada's song is stored on this phone");
    const started = Date.now();
    await one.signOut();
    await two.until(
      WALL,
      "the signed-out door in tab 2",
      FOLLOW_MS,
    );
    const took = Date.now() - started;
    assert.ok(await sameLoad(), "tab 2 was not reloaded");
    await two.until(
      `![...document.querySelectorAll(".song-list .song-title")].some((t) => t.textContent.trim() === ${js(ADA_SONG)})`,
      "Ada's song gone from tab 2's list",
      FOLLOW_MS,
    );
    assert.ok((await two.kept(ADA_SONG)).length > 0, `Ada's song is still stored on this phone (was at ${js(keptBefore)})`);
    assert.equal(await two.page.evaluate<string | null>(`localStorage.getItem(${js(KEYS.mark)})`), null, "no mark came back");
    console.log(`     tab 2 followed the sign-out in ${took} ms`);
  },
);

await check("switch in another tab: A signs out and B signs in in tab 1, tab 2 shows B's avatar and songs, never A's", async () => {
  await bothSignedIn(ada, "A");
  await two.watch();
  await one.signOut();
  await one.signInCookie(ben);
  await one.reload();
  await one.until(`localStorage.getItem(${js(KEYS.mark)}) === ${js(ben.userId)}`, "Ben in tab 1");
  await two.until(`document.querySelector(".settings-door-initial")?.textContent.trim() === "B"`, "Ben's avatar in tab 2", FOLLOW_MS);
  await two.until(
    `[...document.querySelectorAll(".song-list .song-title")].some((t) => t.textContent.trim() === ${js(BEN_SONG)})`,
    "Ben's song in tab 2",
  );
  assert.ok(await sameLoad(), "tab 2 was not reloaded");
  const seen = await two.watched();
  const afterB = seen.doors.slice(seen.doors.indexOf("B"));
  assert.ok(!afterB.includes("A"), `tab 2 never showed A after B (doors ${js(seen.doors)})`);
  const listed = await two.titles();
  assert.ok(!listed.includes(ADA_SONG), `tab 2 does not list Ada's song as Ben (${js(listed)})`);
  assert.ok((await two.kept(ADA_SONG)).length > 0, "Ada's song is still stored on this phone");
  await one.signOut();
  await two.until(
    WALL,
    "tab 2 signed out",
    FOLLOW_MS,
  );
});

await check("unrelated key: a storage event for another key changes nothing in tab 2; the mark right after it is still followed", async () => {
  await bothSignedIn(ada, "A");
  await two.watch();
  const before = { door: await two.door(), titles: await two.titles() };
  await one.page.evaluate(`localStorage.setItem("leadSheetsTabsProbe", String(Date.now())); true`);
  await two.until(`localStorage.getItem("leadSheetsTabsProbe") !== null`, "the unrelated key in tab 2");
  // Two frames after the unrelated key reached tab 2, so a re-read it caused would be on screen.
  await two.page.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  const after = { door: await two.door(), titles: await two.titles() };
  assert.deepEqual(after, before, "tab 2's door and list did not change");
  assert.equal((await two.watched()).me, 0, "tab 2 asked the server nothing");
  assert.equal((await two.watched()).doors.length, 1, "tab 2's door never moved");
  // Tab 2 still listens: the mark itself, moved right after, is followed.
  await one.signOut();
  await two.until(
    WALL,
    "tab 2 to follow the mark after the unrelated key",
    FOLLOW_MS,
  );
  await one.page.evaluate(`localStorage.removeItem("leadSheetsTabsProbe"); true`);
});

await check(
  "both tabs at 360/390/768/1024/1280 px, light and dark: tab 2 follows a sign-out at every size, inside the screen, door 44 px",
  async () => {
    const size = (t: ReturnType<typeof tab>, width: number) =>
      t.page.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 1024 });
    const look = async (t: ReturnType<typeof tab>, theme: string, width: number, what: string) => {
      await t.page.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
      await size(t, width);
      await t.until(`document.documentElement.clientWidth === ${width}`, `${width} px`);
      await t.page.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
      // Re-pin (signin-wall-on): signed out, the tab shows the wall, not the door: its smallest button stands in for the door's 44 px.
      const box = await t.page.evaluate<{ page: number; w: number; h: number; right: number }>(`(() => {
      const walled = ${WALL};
      const rects = walled ? [...document.querySelectorAll(".account-sheet button")].map((b) => b.getBoundingClientRect()).filter((r) => r.height > 0) : [document.querySelector(".shell-header [aria-label=Settings]").getBoundingClientRect()];
      return { page: document.documentElement.scrollWidth, w: Math.min(...rects.map((r) => r.width)), h: Math.min(...rects.map((r) => r.height)), right: Math.max(...rects.map((r) => r.right)) };
    })()`);
      assert.ok(box.page <= width, `${what} at ${width} px ${theme}: no sideways scroll (${box.page})`);
      assert.ok(box.w >= 44 && box.h >= 44, `${what} at ${width} px ${theme}: the door is 44 px (${box.w}x${box.h})`);
      assert.ok(box.right <= width, `${what} at ${width} px ${theme}: the door is on screen`);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        writeFileSync(
          join(SHOTS, `${what.replace(/\W+/g, "-")}-${width}-${theme}.png`),
          Buffer.from((await t.page.send("Page.captureScreenshot", { format: "png" })).data, "base64"),
        );
      }
    };
    for (const theme of THEMES) {
      for (const width of WIDTHS) {
        await bothSignedIn(ada, "A");
        await look(one, theme, width, "tab1-signed-in");
        await look(two, theme, width, "tab2-signed-in");
        await one.signOut();
        await two.until(
          WALL,
          `tab 2 signed out at ${width} px ${theme}`,
          FOLLOW_MS,
        );
        assert.ok(await sameLoad(), `tab 2 was not reloaded at ${width} px ${theme}`);
        await look(one, theme, width, "tab1-signed-out");
        await look(two, theme, width, "tab2-signed-out");
      }
    }
  },
);

await site.close();
await worker.dispose();
if (failed > 0) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("tabs-session-end: all passed");
process.exit(0);
