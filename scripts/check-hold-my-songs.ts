import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:hold-my-songs — the hold menu on My Songs rows (src/library-lists.tsx, src/hold-menu.tsx). A half-second hold,
 * the menu key or a right-click on a song opens Add to setlist, Share to band, Send to a friend, Edit, Stop sharing
 * (while a band holds it) and Delete; a built-in song has no Edit or Delete, signed out there is no Share, Send or Stop
 * sharing, and a friend's saved link has Add to setlist and Remove link only. A band song that search finds gets the
 * Band Songs menu. A swipe opens nothing and the lift after a hold opens nothing; a tap still opens the song. Real
 * Worker (Miniflare) and headless Edge/Chrome, with CDP touch for every finger case.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };
type Box = { x: number; y: number; w: number; h: number; top: number; bottom: number; left: number; right: number; name: string; hit: boolean };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.HOLD_SHOTS ?? "";
const READ_TIMEOUT_MS = 15_000;
const LIBRARY_KEY = "leadSheetsLibraryV2";

const MENU = {
  signedOutOwn: ["Add to setlist", "Edit", "Delete"],
  builtInSignedOut: ["Add to setlist"],
  link: ["Add to setlist", "Remove link"],
  own: ["Add to setlist", "Share to band", "Send to a friend", "Edit", "Delete"],
  shared: ["Add to setlist", "Share to band", "Send to a friend", "Edit", "Stop sharing", "Delete"],
  builtIn: ["Add to setlist", "Share to band", "Send to a friend"],
  band: ["Open", "Share in chat", "Add to a setlist"],
};
const WORDS = {
  deleteAsk: "Delete Porch Song? It leaves My Songs and your setlists.",
  deleteBarn: "Delete Barn Song? It leaves My Songs and your setlists. It also stops sharing with Porch Band.",
  removeAsk: "Remove the link to Dana Tune? It leaves My Songs and your setlists.",
  shareOffline: "Couldn't share right now. Check your connection and try again.",
  sharePrivate: "This was shared with you privately.",
  shared: "Shared Porch Song as Public.",
  stopAsk: "Stop sharing Porch Song with Porch Band?",
  stopOffline: "Couldn't stop sharing right now. Check your connection and try again.",
  stopNotYours: "Only the person who shared this can stop sharing it.",
  stopped: "Stopped sharing Porch Song with Porch Band.",
  added: "Added Porch Song to Worship Set.",
};

let failed = 0;
/** HOLD_ONLY=<regex> runs only the cases it names (setup still runs), for a quick rerun of one case. */
const only = process.env.HOLD_ONLY ? new RegExp(process.env.HOLD_ONLY) : null;
async function check(name: string, run: () => Promise<void>) {
  if (only && !only.test(name)) return;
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

// Static: the rows' colours come from theme tokens only.
await check("song-row.css uses theme tokens only", async () => {
  const css = readFileSync(join(root, "src", "song-row.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const raw = css.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|(?<![-\w])(?:white|black)(?![-\w])/gi) ?? [];
  assert.deepEqual(raw, [], "no raw colour in src/song-row.css");
});

let apiBase = "";
const site = await openSite(root, "check-hold-my-songs", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;

try {
  const app = await appPage(site);
  const until = app.until;
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const waitFor = async (what: string, test: () => Promise<boolean>, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(300)) if (await test()) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = (look: "day" | "stage") => site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);

  // Page-side: count share-song and unshare-song calls, keep each share's body, and on demand stall them (no answer)
  // or refuse them.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__calls = { share: 0, unshare: 0 }; window.__shareIds = []; window.__mode = { share: "pass", unshare: "pass" }; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); const kind = url.includes("/api/bands/library/share-song") ? "share" : url.includes("/api/bands/library/unshare-song") ? "unshare" : null; if (kind) { window.__calls[kind] += 1; if (kind === "share") { try { window.__shareIds.push(JSON.parse(init.body).shareId); } catch {} } const mode = window.__mode[kind]; if (mode === "hang") return new Promise(() => {}); if (mode === "refuse") return Promise.resolve(new Response(JSON.stringify({ error: kind === "share" ? "private_copy" : "not-yours" }), { status: 403, headers: { "content-type": "application/json" } })); } return real(input, init); }; }`,
  });
  await site.send("Network.enable");
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders, as page expressions
  const songRow = (title: string) =>
    `[...document.querySelectorAll(".song-list .song-row")].find((r) => r.querySelector(".song-title")?.textContent.trim() === ${js(title)})`;
  const menuButton = (label: string) => `[...document.querySelectorAll(".hold-menu button")].find((b) => b.textContent.trim() === ${js(label)})`;

  const box = (find: string, scroll = true) =>
    site.evaluate<Box | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      ${scroll ? `el.scrollIntoView({ block: "center" });` : ""}
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { x, y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, name: (el.getAttribute("aria-label") || el.textContent || "").trim(), hit: el.contains(document.elementFromPoint(x, y)) };
    })()`);
  /** Where to press `find`: on screen and still in the same place 120 ms later. */
  const at = async (find: string, what: string) => {
    let found = await box(find);
    for (const end = Date.now() + 5000; Date.now() < end;) {
      await settle(120);
      const again = await box(find, false);
      const steady = !!found && !!again && Math.abs(again.x - found.x) < 1 && Math.abs(again.y - found.y) < 1;
      found = again;
      if (!steady || !found) continue;
      if (await site.evaluate<boolean>(`${found.top} >= 0 && ${found.bottom} <= innerHeight`)) break;
      found = await box(find, true);
    }
    assert.ok(found, `${what} on screen`);
    assert.ok(found.top >= 0 && found.bottom <= (await site.evaluate<number>("innerHeight")), `${what} held still on screen (${js(found)})`);
    return found;
  };
  const menuItems = () => site.evaluate<string[]>(`[...document.querySelectorAll(".hold-menu [role=menuitem]")].map((b) => b.textContent.trim())`);
  const menuCount = () => site.evaluate<number>(`document.querySelectorAll(".hold-menu").length`);
  const menuText = () => site.evaluate<string>(`document.querySelector(".hold-menu")?.textContent ?? ""`);
  const note = () => site.evaluate<string>(`document.querySelector(".song-list-note")?.textContent.trim() ?? ""`);
  const hash = () => site.evaluate<string>("location.hash");
  const focusName = () =>
    site.evaluate<string>(
      `(() => { const el = document.activeElement; return el ? el.tagName + "." + el.className + " " + JSON.stringify((el.textContent ?? "").trim().slice(0, 30)) : "none"; })()`,
    );

  // ---- input
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x = 0, y = 0) =>
    site.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
  const tapAt = async (x: number, y: number, how: "touch" | "mouse" = "touch") => {
    if (how === "touch") {
      await touch("touchStart", x, y);
      await touch("touchEnd");
    } else
      for (const type of ["mousePressed", "mouseReleased"])
        await site.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await settle(200);
  };
  const tap = async (find: string, what: string, how: "touch" | "mouse" = "touch") => {
    const spot = await at(find, what);
    await tapAt(spot.x, spot.y, how);
  };
  /** A finger (or the left mouse button) held on `find` for `ms`, then lifted. */
  const hold = async (find: string, what: string, how: "touch" | "mouse" = "touch", ms = 800) => {
    const spot = await at(find, what);
    if (how === "touch") await touch("touchStart", spot.x, spot.y);
    else await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
    await settle(ms);
    if (how === "touch") await touch("touchEnd");
    else await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
    await settle(250);
    return spot;
  };
  const key = async (name: string, code: number, modifiers = 0) => {
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: name, windowsVirtualKeyCode: code, modifiers });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code, modifiers });
    await settle(200);
  };
  const openMenu = async (title: string, how: "touch" | "mouse" = "touch") => {
    await hold(songRow(title), title, how);
    await until(`document.querySelectorAll(".hold-menu").length === 1`, `the hold menu on ${title}`, 3000);
  };
  const pick = async (label: string) => {
    await until(`!!(${menuButton(label)})`, `${label} in the menu`, 5000);
    await tap(menuButton(label), label);
  };
  const shot = (name: string) => {
    if (!SHOTS) return Promise.resolve();
    mkdirSync(SHOTS, { recursive: true });
    return site
      .send("Page.captureScreenshot", { format: "png" })
      .then((reply: { data: string }) => writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64")));
  };

  // ---- app moves
  const openSongs = async () => {
    if ((await hash()) !== "#/songs") await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && document.querySelectorAll(".song-list .song-row").length > 0`, "My Songs", 15000).catch(
      async (error) => {
        const seen = await site.evaluate<string>(
          `location.hash + " | " + (document.querySelector("main")?.innerText ?? document.body.innerText).slice(0, 200).replace(/\\s+/g, " ")`,
        );
        throw new Error(`${error instanceof Error ? error.message : error} (saw ${seen})`);
      },
    );
  };
  const offline = async (on: boolean) => {
    await site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const probe = await site.evaluate<string>(`fetch("/api/me", { cache: "no-store" }).then(() => "network", () => "no network")`);
    assert.equal(probe, on ? "no network" : "network", `the page is ${on ? "offline" : "online"}`);
  };
  /** A case's tidy-up: network on, calls pass, no menu or sheet, back on My Songs with no search. */
  const tidy = async () => {
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await site.evaluate(`window.__mode = { share: "pass", unshare: "pass" }`);
    for (let i = 0; i < 3 && (await menuCount()) > 0; i++) await key("Escape", 27);
    await site.evaluate(`document.querySelector(".send-song-sheet .account-close")?.click()`);
    if (await site.evaluate<boolean>(`!!document.querySelector(".song-editor")`)) await key("Escape", 27);
    // A band song opened from search: Back to the list.
    await site.evaluate(`[...document.querySelectorAll(".search-open button")].find((b) => b.textContent.trim() === "Back")?.click()`);
    // The search stays across pages, and a search that matches nothing lists no rows: clear it before waiting for rows.
    if ((await hash()) !== "#/songs") await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && !!document.querySelector("input.search-box")`, "the My Songs search box").catch(async (error) => {
      const seen = await site.evaluate<string>(`location.hash + " | " + document.body.innerText.slice(0, 300).replace(/\\s+/g, " ")`);
      throw new Error(`${error instanceof Error ? error.message : error} (saw ${seen})`);
    });
    if (await site.evaluate<boolean>(`!!document.querySelector("input.search-box")?.value`)) {
      await site.evaluate(`(() => { const box = document.querySelector("input.search-box"); box.focus(); box.select(); })()`);
      await key("Backspace", 8);
    }
    await openSongs();
  };
  const library = () =>
    site.evaluate<{ songs: Loose[]; setlists: Loose[]; lastSongId?: number }>(`JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) ?? "{}")`);
  const songIdOf = async (title: string) => {
    const lib = await library();
    const song = (lib.songs ?? []).find(
      (s: Loose) => s.title === title || (typeof s.chordpro === "string" && s.chordpro.includes(`{title: ${title}}`)),
    );
    return song ? (song.id as number) : null;
  };
  const setlistRefs = async (name: string) => {
    const lib = await library();
    const setlist = (lib.setlists ?? []).find((s: Loose) => s.name === name);
    return setlist ? ((setlist.refs ?? setlist.songIds.map((id: number) => `local/${id}`)) as string[]) : null;
  };
  /** Adds a song to this phone's library as stored, and reloads, so My Songs lists it. */
  const seedSong = async (title: string, copy?: object) => {
    await site.evaluate(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) ?? "{}");
      lib.songs ??= [];
      const id = Math.max(lib.lastSongId ?? 0, 100, ...lib.songs.map((s) => s.id)) + 1;
      lib.songs.push({ id, chordpro: ${js(`{title: ${title}}\n{artist: Sam}\n{key: G}\n\n[G]Leave the ${title.toLowerCase()} [C]on\n`)}${copy ? `, copy: ${js(copy)}` : ""} });
      lib.lastSongId = id;
      localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
    })()`);
    await site.send("Page.reload");
    await app.library();
    await openSongs();
    await until(`!!(${songRow(title)})`, `${title} in My Songs`);
  };

  // ---- boot, signed out
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();
  await seedSong("Porch Song");
  await seedSong("Barn Song");

  await check("signed out shows no Send, Share or Stop sharing; built-in songs show no Edit or Delete", async () => {
    try {
      await openSongs();
      await openMenu("Porch Song");
      assert.deepEqual(await menuItems(), MENU.signedOutOwn, "signed out, an own song offers Add to setlist, Edit and Delete");
      await key("Escape", 27);
      await openMenu("Fire Away");
      assert.deepEqual(await menuItems(), MENU.builtInSignedOut, "signed out, a built-in song offers Add to setlist only");
    } finally {
      await tidy();
    }
  });

  await check("saved link has Add to setlist and Remove link", async () => {
    try {
      await seedSong("Dana Tune", { id: "copy-dana-tune", canSendOn: true, from: { name: "Dana" }, link: true });
      await openMenu("Dana Tune");
      assert.deepEqual(await menuItems(), MENU.link, "a friend's saved link has two items only");
      await pick("Remove link");
      assert.equal(await menuText().then((text) => text.includes(WORDS.removeAsk)), true, `Remove link asks first (${await menuText()})`);
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.ok(await site.evaluate<boolean>(`!!(${songRow("Dana Tune")})`), "Cancel keeps the link in My Songs");
      await site.evaluate(`window.__noReload = "dana"`);
      await openMenu("Dana Tune");
      await pick("Remove link");
      await pick("Remove link");
      await until(`!(${songRow("Dana Tune")})`, "the link leaves My Songs");
      assert.equal(await songIdOf("Dana Tune"), null, "the link leaves this phone's library");
      assert.equal(await site.evaluate<string>(`window.__noReload ?? ""`), "dana", "no reload");
    } finally {
      await tidy();
    }
  });

  // ---- Sam signs up; Terry starts Porch Band, shares Porch Light, and Sam joins.
  await app.signUp("Sam Rivera");
  await openSongs();
  await until(`!!(${songRow("Porch Song")}) && !!(${songRow("Barn Song")})`, "Sam's songs after signing up", 15000);
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const porch = ok(await terry.call("/api/bands/create", { name: "Porch Band" }), "Terry makes Porch Band").bandId as string;
  const code = ok(await terry.call("/api/codes", { kind: "band", bandId: porch }), "a band code").code as string;
  ok(await appCalls("/api/bands/join", { code }), "Sam joins Porch Band");
  ok(
    await terry.call("/api/bands/library/share-song", {
      bandId: porch,
      song: { chordpro: "{title: Porch Light}\n{artist: Terry}\n\n[G]Leave the porch light [C]on\n" },
      choice: "public",
      localId: 1,
      shareId: "porch-light",
    }),
    "Terry shares Porch Light",
  );
  /** How many band songs titled `title` Terry sees in Porch Band. */
  const terryCount = async (title: string) =>
    ((ok(await terry.call("/api/bands/library", { bandId: porch }), "Terry's band library").songs ?? []) as { song: Loose }[]).filter((row) =>
      (typeof row.song === "string" ? row.song : (row.song?.chordpro ?? row.song?.title ?? "")).includes(title),
    ).length;
  const calls = () => site.evaluate<{ share: number; unshare: number }>(`({ ...window.__calls })`);

  await check("hold opens the song menu", async () => {
    try {
      await openSongs();
      const spot = await at(songRow("Porch Song"), "Porch Song");
      assert.ok(spot.hit, `Porch Song is the top element under the press (${js(spot)})`);
      await site.evaluate(`(() => {
        const t = (window.__hold = { down: null, up: null, menu: null, upBeforeMenu: null });
        addEventListener("pointerdown", (e) => { t.down ??= e.timeStamp; t.type = e.pointerType; }, { capture: true, once: true });
        addEventListener("pointerup", (e) => { t.up ??= e.timeStamp; }, { capture: true, once: true });
        const seen = new MutationObserver(() => {
          if (!document.querySelector(".hold-menu")) return;
          t.menu = performance.now();
          t.upBeforeMenu = t.up !== null;
          seen.disconnect();
        });
        seen.observe(document.body, { childList: true, subtree: true });
      })()`);
      await touch("touchStart", spot.x, spot.y);
      let timed: { down: number | null; menu: number | null; upBeforeMenu: boolean | null; type: string } | null = null;
      for (const end = Date.now() + 2000; Date.now() < end; await settle(40)) {
        timed = await site.evaluate(`window.__hold`);
        if (timed?.menu) break;
      }
      await touch("touchEnd");
      await settle(250);
      assert.ok(timed?.down !== null && timed?.menu, `the menu opened while the finger was down (${js(timed)})`);
      assert.equal(timed.type, "touch", "a finger pressed");
      assert.equal(timed.upBeforeMenu, false, "no lift before the menu");
      const gap = timed.menu - timed.down!;
      assert.ok(gap >= 450 && gap < 1000, `the menu opens about half a second into the hold (${gap.toFixed(0)} ms)`);
      assert.deepEqual(await menuItems(), MENU.own, "an own song's menu, signed in");
      assert.equal(await menuCount(), 1, "one menu");
      assert.equal(await site.evaluate<string>(`${songRow("Porch Song")}.getAttribute("aria-expanded")`), "true", "the row says its menu is open");
      assert.ok(
        await site.evaluate<boolean>(`document.activeElement === ${menuButton("Add to setlist")}`),
        `the first choice takes focus (${await focusName()})`,
      );
      assert.equal(await hash(), "#/songs", "the hold did not open the song");
      await key("Escape", 27);
      await openMenu("Fire Away");
      assert.deepEqual(await menuItems(), MENU.builtIn, "a built-in song has no Edit or Delete");
    } finally {
      await tidy();
    }
  });

  await check("lifting after a hold does not open the song", async () => {
    try {
      for (const how of ["touch", "mouse"] as const) {
        await openSongs();
        await hold(songRow("Porch Song"), "Porch Song", how, 900);
        await settle(300);
        assert.equal(await menuCount(), 1, `${how}: the menu stays open after the lift`);
        assert.equal(await hash(), "#/songs", `${how}: still on My Songs`);
        assert.deepEqual(await menuItems(), MENU.own, `${how}: no choice was taken by the lift`);
        await key("Escape", 27);
      }
    } finally {
      await tidy();
    }
  });

  await check("swipe opens nothing", async () => {
    try {
      await openSongs();
      for (const [dx, dy] of [
        [0, 20],
        [20, 0],
      ]) {
        const spot = await at(songRow("Porch Song"), "Porch Song");
        await touch("touchStart", spot.x, spot.y);
        for (let step = 1; step <= 4; step++) {
          await touch("touchMove", spot.x + (dx * step) / 4, spot.y + (dy * step) / 4);
          await settle(16);
        }
        await settle(800);
        assert.equal(await menuCount(), 0, `a ${dx ? "sideways" : "downward"} 20 px swipe opens no menu while the finger rests`);
        await touch("touchEnd");
        await settle(300);
        assert.equal(await menuCount(), 0, "no menu after the lift");
        assert.equal(await hash(), "#/songs", "the swipe did not open the song");
      }
      const spot = await at(songRow("Porch Song"), "Porch Song");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x + 20, y: spot.y, button: "left", buttons: 1 });
      await settle(800);
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x + 20, y: spot.y, button: "left", clickCount: 1 });
      await settle(300);
      assert.equal(await menuCount(), 0, "a 20 px mouse drag opens no menu");
      assert.equal(await hash(), "#/songs", "the drag did not open the song");
    } finally {
      await tidy();
    }
  });

  await check("a tap still opens the song; the menu key and a right-click open the menu; Escape closes it, focus back on the row", async () => {
    try {
      const id = await songIdOf("Porch Song");
      await openSongs();
      await tap(songRow("Porch Song"), "Porch Song");
      await until(`location.hash.startsWith("#/song/${id}")`, "a tap opens the song");
      await openSongs();
      await site.evaluate(`${songRow("Porch Song")}.focus()`);
      await key("ContextMenu", 93);
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu key opens the menu", 3000);
      await key("Escape", 27);
      assert.equal(await menuCount(), 0, "Escape closes the menu");
      assert.ok(await site.evaluate<boolean>(`document.activeElement === ${songRow("Porch Song")}`), `focus back on the row (${await focusName()})`);
      const spot = await at(songRow("Porch Song"), "Porch Song");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "a right-click opens the menu", 3000);
      // An outside tap on plain text (the page title), as check:hold-setlists does; a tap on another row would open it.
      const title = await at(`document.querySelector(".shell-title")`, "the page title");
      await tapAt(title.x, title.y);
      assert.equal(await menuCount(), 0, "a press outside closes the menu");
      assert.equal(await hash(), "#/songs", "still on My Songs");
    } finally {
      await tidy();
    }
  });

  await check("hold, Add to setlist: the song is in the picked setlist", async () => {
    try {
      const id = await songIdOf("Porch Song");
      await openMenu("Porch Song");
      await pick("Add to setlist");
      await until(`!!document.querySelector(".setlist-picker-panel")`, "the setlist picker");
      await pick("Cancel");
      assert.ok(!(await setlistRefs("Worship Set"))?.includes(`local/${id}`), "Cancel adds nothing");
      await openMenu("Porch Song");
      await pick("Add to setlist");
      await tap(`document.querySelector(".setlist-picker-panel [data-setlist]")`, "Worship Set");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the picker closes");
      assert.ok((await setlistRefs("Worship Set"))?.includes(`local/${id}`), "Porch Song is in Worship Set");
      assert.equal(await note(), WORDS.added, "My Songs says so");
      await openMenu("Porch Song");
      await pick("Add to setlist");
      assert.ok(
        await site.evaluate<boolean>(
          `[...document.querySelectorAll(".setlist-picker-panel [data-setlist]")].some((b) => b.disabled && b.textContent.includes("Already in it"))`,
        ),
        "Worship Set now shows Already in it",
      );
    } finally {
      await tidy();
    }
  });

  /** Holds Porch Song, picks Share to band, then Porch Band, then Public: the Share button waits. */
  const askShare = async (title: string) => {
    await openMenu(title);
    await pick("Share to band");
    await until(`!!(${menuButton("Porch Band")})`, "Porch Band in the band list", 15000);
    await pick("Porch Band");
    await until(`!!document.querySelector(".hold-menu .band-library-share")`, "the share question");
    await pick("Public");
  };

  await check("Share offline, with no answer or refused: plain words, Try again, no double send", async () => {
    try {
      const before = (await calls()).share;
      await site.evaluate(`window.__shareIds = []`);
      await askShare("Porch Song");
      await offline(true);
      await pick("Share");
      await until(`(document.querySelector(".hold-menu")?.textContent ?? "").includes(${js(WORDS.shareOffline)})`, "the offline words");
      assert.ok(!!(await site.evaluate<boolean>(`!!(${menuButton("Try again")})`)), "offline: Try again");
      await offline(false);
      await site.evaluate(`window.__mode.share = "refuse"`);
      await pick("Try again");
      await until(`(document.querySelector(".hold-menu")?.textContent ?? "").includes(${js(WORDS.sharePrivate)})`, "the refusal words");
      await site.evaluate(`window.__mode.share = "hang"`);
      await pick("Try again");
      await settle(READ_TIMEOUT_MS + 1500);
      assert.ok((await menuText()).includes(WORDS.shareOffline), `no answer reads as no signal (${await menuText()})`);
      await site.evaluate(`window.__mode.share = "pass"`);
      // Two taps in one go send one share.
      await until(`!!(${menuButton("Try again")}) && !${menuButton("Try again")}.disabled`, "Try again ready");
      await site.evaluate(`(() => { const b = ${menuButton("Try again")}; b.click(); b.click(); })()`);
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the share lands and the menu closes", 15000);
      assert.equal(await note(), WORDS.shared, "My Songs says it is shared");
      const ids = await site.evaluate<string[]>(`window.__shareIds`);
      assert.equal((await calls()).share - before, 4, `one request per try (${js(ids)})`);
      assert.equal(new Set(ids).size, 1, `every try names the same share (${js(ids)})`);
      assert.equal(await terryCount("Porch Song"), 1, "Porch Band holds Porch Song once");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing offline, with no answer or refused: plain words, Try again, still shared; then it lands", async () => {
    try {
      await openMenu("Porch Song");
      await until(`!!(${menuButton("Stop sharing")})`, "Stop sharing once a band holds it", 15000);
      assert.deepEqual(await menuItems(), MENU.shared, "a shared song's menu");
      const before = (await calls()).unshare;
      await pick("Stop sharing");
      assert.ok((await menuText()).includes(WORDS.stopAsk), `Stop sharing asks first (${await menuText()})`);
      await offline(true);
      await pick("Yes, stop");
      await until(`(document.querySelector(".hold-menu")?.textContent ?? "").includes(${js(WORDS.stopOffline)})`, "the offline words");
      await offline(false);
      await site.evaluate(`window.__mode.unshare = "refuse"`);
      await pick("Try again");
      await until(`(document.querySelector(".hold-menu")?.textContent ?? "").includes(${js(WORDS.stopNotYours)})`, "the refusal words");
      await site.evaluate(`window.__mode.unshare = "hang"`);
      await pick("Try again");
      await settle(READ_TIMEOUT_MS + 1500);
      assert.ok((await menuText()).includes(WORDS.stopOffline), `no answer reads as no signal (${await menuText()})`);
      assert.equal(await terryCount("Porch Song"), 1, "still shared");
      await site.evaluate(`window.__mode.unshare = "pass"`);
      await site.evaluate(`(() => { const b = ${menuButton("Try again")}; b.click(); b.click(); })()`);
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the stop lands and the menu closes", 15000);
      assert.equal(await note(), WORDS.stopped, "My Songs says so");
      assert.equal((await calls()).unshare - before, 4, "one request per try");
      assert.equal(await terryCount("Porch Song"), 0, "Porch Band no longer holds Porch Song");
      await openMenu("Porch Song");
      await settle(1500);
      assert.deepEqual(await menuItems(), MENU.own, "no Stop sharing once no band holds it");
    } finally {
      await tidy();
    }
  });

  await check("Send to a friend opens the send sheet; offline it says so with Try again", async () => {
    try {
      await openMenu("Porch Song");
      await pick("Send to a friend");
      await until(`document.querySelectorAll(".send-song-sheet").length === 1`, "one send sheet");
      assert.equal(await menuCount(), 0, "the menu closed");
      await site.evaluate(`document.querySelector(".send-song-sheet .account-close").click()`);
      await until(`!document.querySelector(".send-song-sheet")`, "the sheet closes");
      await offline(true);
      await openMenu("Porch Song");
      await pick("Send to a friend");
      await until(
        `!!document.querySelector(".send-song-sheet .account-error") && [...document.querySelectorAll(".send-song-sheet button")].some((b) => b.textContent.trim() === "Try again")`,
        "the sheet's offline words and Try again",
        20000,
      );
    } finally {
      await tidy();
    }
  });

  await check("Edit opens the song editor on that song", async () => {
    try {
      const id = await songIdOf("Porch Song");
      await openMenu("Porch Song");
      await pick("Edit");
      await until(
        `location.hash.startsWith("#/song/${id}") && document.querySelector(".song-editor h2")?.textContent.trim() === "Edit song"`,
        "the editor on Porch Song",
        10000,
      );
      assert.ok(
        await site.evaluate<boolean>(`[...document.querySelectorAll(".song-editor input")].some((input) => input.value === "Porch Song")`),
        "the editor holds Porch Song",
      );
    } finally {
      await tidy();
    }
  });

  await check("Delete asks first; Cancel keeps the song", async () => {
    try {
      await openMenu("Porch Song");
      await pick("Delete");
      assert.ok((await menuText()).includes(WORDS.deleteAsk), `Delete asks first (${await menuText()})`);
      assert.ok(!(await menuText()).includes("stops sharing"), "no band holds it, so no stops-sharing line");
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.ok(await site.evaluate<boolean>(`!!(${songRow("Porch Song")})`), "Porch Song stays in My Songs");
      assert.ok((await songIdOf("Porch Song")) !== null, "Porch Song stays on this phone");
    } finally {
      await tidy();
    }
  });

  await check("hold, Delete, confirm: gone from the list and an open setlist, no reload", async () => {
    try {
      const id = await songIdOf("Barn Song");
      // Barn Song goes in Worship Set and to Porch Band, from the menu.
      await openMenu("Barn Song");
      await pick("Add to setlist");
      await tap(`document.querySelector(".setlist-picker-panel [data-setlist]")`, "Worship Set");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the picker closes");
      await askShare("Barn Song");
      await pick("Share");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "Barn Song shared", 15000);
      assert.equal(await terryCount("Barn Song"), 1, "Porch Band holds Barn Song");
      await site.evaluate(`window.__noReload = "barn"`);
      await openMenu("Barn Song");
      await until(`!!(${menuButton("Stop sharing")})`, "Barn Song shows as shared", 15000);
      await pick("Delete");
      assert.ok((await menuText()).includes(WORDS.deleteBarn), `Delete names the band (${await menuText()})`);
      await pick("Delete");
      await until(`!(${songRow("Barn Song")})`, "Barn Song leaves My Songs");
      assert.equal(await songIdOf("Barn Song"), null, "Barn Song leaves this phone's library");
      assert.ok(!(await setlistRefs("Worship Set"))?.includes(`local/${id}`), "Barn Song leaves Worship Set");
      await site.evaluate(`location.hash = "#/setlists"`);
      await until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-new-btn")`, "Setlists");
      assert.ok(
        await site.evaluate<boolean>(`!document.querySelector(".setlists")?.textContent.includes("Barn Song")`),
        "the open Setlists page shows no Barn Song",
      );
      assert.equal(await site.evaluate<string>(`window.__noReload ?? ""`), "barn", "no reload");
      await waitFor("Porch Band to lose Barn Song", async () => (await terryCount("Barn Song")) === 0);
    } finally {
      await tidy();
    }
  });

  await check("a band song found by search gets the Band Songs menu", async () => {
    try {
      // Setlists saves the band's songs on this phone, so search can find them.
      await site.evaluate(`location.hash = "#/setlists"`);
      await until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-new-btn")`, "Setlists");
      await waitFor("Porch Light on this phone", async () => {
        await openSongs();
        await site.evaluate(`document.querySelector("input.search-box").focus()`);
        await site.send("Input.insertText", { text: "Porch Light" });
        await settle(600);
        if (await site.evaluate<boolean>(`!!(${songRow("Porch Light")})`)) return true;
        await tidy();
        await site.evaluate(`location.hash = "#/setlists"`);
        await settle(1500);
        return false;
      });
      await openMenu("Porch Light");
      assert.deepEqual(await menuItems(), MENU.band, "the Band Songs menu");
      await pick("Open");
      await until(`!!document.querySelector(".search-open")`, "Open shows the band song");
    } finally {
      await tidy();
    }
  });

  await check("screens: 360-1280 px, light and dark, touch and mouse: 44 px rows, 48 px choices, menu on screen", async () => {
    try {
      for (const width of [360, 390, 768, 1024, 1280]) {
        await size(width, width >= 1024 ? 800 : 844);
        for (const look of ["day", "stage"] as const) {
          await theme(look);
          for (const how of ["touch", "mouse"] as const) {
            await openSongs();
            await openMenu("Porch Song", how);
            const row = await box(songRow("Porch Song"), false);
            assert.ok(row && row.h >= 44 && row.w >= 44, `${width} ${look} ${how}: the row is at least 44 px (${js(row)})`);
            const measured = await site.evaluate<{
              items: { h: number; w: number }[];
              left: number;
              right: number;
              bottom: number;
              bg: string;
              width: number;
              height: number;
            }>(`(() => {
              const menu = document.querySelector(".hold-menu");
              menu.scrollIntoView({ block: "nearest" });
              const r = menu.getBoundingClientRect();
              return { items: [...menu.querySelectorAll("button")].map((b) => ({ h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width })), left: r.left, right: r.right, bottom: r.bottom, bg: getComputedStyle(menu).backgroundColor, width: innerWidth, height: innerHeight };
            })()`);
            for (const item of measured.items)
              assert.ok(item.h >= 44 && item.w >= 44, `${width} ${look} ${how}: each choice is at least 44 px (${js(item)})`);
            assert.ok(measured.left >= 0 && measured.right <= measured.width, `${width} ${look} ${how}: the menu fits across (${js(measured)})`);
            assert.ok(measured.bottom <= measured.height, `${width} ${look} ${how}: the menu is on screen (${js(measured)})`);
            assert.ok(!/rgba\(0, 0, 0, 0\)|transparent/.test(measured.bg), `${width} ${look} ${how}: a solid surface (${measured.bg})`);
            await shot(`my-songs-${width}-${look}-${how}`);
            await key("Escape", 27);
          }
        }
      }
    } finally {
      await size(390);
      await theme("day");
      await tidy();
    }
  });

  await check("no page errors", async () => {
    assert.deepEqual(await app.errors(), [], "no uncaught errors or rejections");
  });
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
console.log("check:hold-my-songs: all passed");
