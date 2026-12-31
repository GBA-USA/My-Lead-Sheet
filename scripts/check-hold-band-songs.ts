import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:hold-band-songs — the hold menu on a band's Songs rows (src/band-library.tsx, src/hold-menu.tsx). A half-second
 * hold, the menu key or a right-click on a band song opens Open, Share in chat, Add to a setlist, and Stop sharing on the
 * player's own song only: a member and an admin get no Stop sharing on another's song, and nobody gets a copy. Add to a
 * setlist (src/setlist-picker.tsx) lists the player's setlists that can change, never a friend's saved link, and adds
 * the band song by reference. Stop sharing asks first, takes the song out of the band on every phone, and says why when
 * it does not land (offline, no answer within READ_TIMEOUT_MS, refused) with Try again sending one request each time.
 * A swipe and the lift after a hold open nothing; a tap still opens the song.
 * Real Worker (Miniflare) and headless Edge/Chrome, with CDP touch for every finger case.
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

const MENU = { other: ["Open", "Share in chat", "Add to a setlist"], own: ["Open", "Share in chat", "Add to a setlist", "Stop sharing"] };
const WORDS = {
  stopAsk: "Stop sharing Sam Tune with Porch Band?",
  stopOffline: "Couldn't stop sharing right now. Check your connection and try again.",
  stopNotYours: "Only the person who shared this can stop sharing it.",
  stopSignedOut: "You're signed out. Sign in and try again.",
  pickAsk: "Add Porch Light to a setlist",
  saveFailed: "This phone couldn't save the setlist. Free some space and try again.",
  pickNone: "No setlists you can change yet. Make one under Setlists.",
};
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as { setlists: { id: number; name: string }[] };
const BUILT_IN_SETLISTS = seed.setlists.map((s) => s.name);
const BUILT_IN_IDS = seed.setlists.map((s) => s.id);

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

let apiBase = "";
const site = await openSite(root, "check-hold-band-songs", () => apiBase);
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
  const waitFor = async (what: string, test: () => Promise<boolean>, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(300)) if (await test()) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = (look: "day" | "stage") => site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);

  // Page-side: count unshare-song calls and, on demand, stall them (no answer) or refuse them as not yours.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__unshares = 0; window.__unshareMode = "pass"; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/bands/library/unshare-song")) { window.__unshares += 1; if (window.__unshareMode === "hang") return new Promise(() => {}); if (window.__unshareMode === "refuse") return Promise.resolve(new Response(JSON.stringify({ error: "not-yours" }), { status: 403, headers: { "content-type": "application/json" } })); if (window.__unshareMode === "401") return Promise.resolve(new Response(JSON.stringify({ error: "signed-out" }), { status: 401, headers: { "content-type": "application/json" } })); } return real(input, init); }; }`,
  });
  await site.send("Network.enable");
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders, as page expressions
  const songRow = (title: string) =>
    `[...document.querySelectorAll(".band-library-songs .band-library-row")].find((b) => b.querySelector(".band-library-name")?.textContent.trim() === ${js(title)})`;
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
  /** Where to press `find`: on screen and still in the same place 120 ms later (a list still laying out moves a row). */
  const at = async (find: string, what: string, scroll = true) => {
    let found = await box(find, scroll);
    for (const end = Date.now() + 5000; Date.now() < end;) {
      await settle(120);
      const again = await box(find, false);
      const steady = !!found && !!again && Math.abs(again.x - found.x) < 1 && Math.abs(again.y - found.y) < 1;
      found = again;
      if (!steady || !found) continue;
      const onScreen = await site.evaluate<boolean>(`${found.top} >= 0 && ${found.bottom} <= innerHeight`);
      if (onScreen || !scroll) break;
      found = await box(find, true);
    }
    assert.ok(found, `${what} on screen`);
    if (scroll) assert.ok(found.top >= 0 && found.bottom <= (await site.evaluate<number>("innerHeight")), `${what} held still on screen (${js(found)})`);
    return found;
  };
  const menuItems = () => site.evaluate<string[]>(`[...document.querySelectorAll(".hold-menu [role=menuitem]")].map((b) => b.textContent.trim())`);
  const menuCount = () => site.evaluate<number>(`document.querySelectorAll(".hold-menu").length`);
  const hash = () => site.evaluate<string>("location.hash");
  const focusedIs = (find: string) => site.evaluate<boolean>(`document.activeElement === ${find}`);
  const focusName = () =>
    site.evaluate<string>(
      `(() => { const el = document.activeElement; return el ? el.tagName + "." + el.className + " " + JSON.stringify((el.textContent ?? "").trim().slice(0, 30)) : "none"; })()`,
    );
  const expectFocus = async (find: string, what: string) => assert.ok(await focusedIs(find), `${what} (focus on ${await focusName()})`);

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
  const key = async (name: string, code: number) => {
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: name, windowsVirtualKeyCode: code });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
    await settle(200);
  };
  const openMenu = async (find: string, what: string, how: "touch" | "mouse" = "touch") => {
    await hold(find, what, how);
    await until(`document.querySelectorAll(".hold-menu").length === 1`, `the hold menu on ${what}`, 3000);
  };
  const pick = async (label: string) => {
    await until(`!!(${menuButton(label)})`, `${label} in the menu`, 3000);
    await tap(menuButton(label), label);
  };
  const offline = async (on: boolean) => {
    await site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const probe = await site.evaluate<string>(`fetch("/api/me", { cache: "no-store" }).then(() => "network", () => "no network")`);
    assert.equal(probe, on ? "no network" : "network", `the page is ${on ? "offline" : "online"}`);
  };
  const shot = (name: string) => {
    if (!SHOTS) return Promise.resolve();
    mkdirSync(SHOTS, { recursive: true });
    return site
      .send("Page.captureScreenshot", { format: "png" })
      .then((reply: { data: string }) => writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64")));
  };
  /** This phone's stored setlists, as `{ id, name, refs }`, with each setlist's songs as refs (own songs `local/<id>`). */
  const storedSetlists = () =>
    site.evaluate<{ id: number; name: string; refs: string[]; link: boolean }[]>(`(() => {
      const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) ?? "{}");
      return (lib.setlists ?? []).map((s) => ({ id: s.id, name: s.name, refs: s.refs ?? s.songIds.map(String), link: !!(s.copy && s.copy.link) }));
    })()`);

  // ---- boot, then Sam signs up; Terry starts Porch Band and Sam joins; Sam starts Sam Band and Terry joins.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const porch = ok(await terry.call("/api/bands/create", { name: "Porch Band" }), "Terry makes Porch Band").bandId as string;
  const porchCode = ok(await terry.call("/api/codes", { kind: "band", bandId: porch }), "a Porch Band code").code as string;
  ok(await appCalls("/api/bands/join", { code: porchCode }), "Sam joins Porch Band");
  const samBand = ok(await appCalls("/api/bands/create", { name: "Sam Band" }), "Sam makes Sam Band").bandId as string;
  const samCode = ok(await appCalls("/api/codes", { kind: "band", bandId: samBand }), "a Sam Band code").code as string;
  ok(await terry.call("/api/bands/join", { code: samCode }), "Terry joins Sam Band");
  const roleIn = async (bandId: string) => {
    const body = ok(await appCalls("/api/bands/open", { bandId }), "Sam opens a band");
    return (body.role ?? body.band?.role) as string;
  };
  const share = (call: (path: string, body: object) => Promise<Reply>, bandId: string, title: string, artist: string, shareId: string) =>
    call("/api/bands/library/share-song", {
      bandId,
      song: { chordpro: `{title: ${title}}\n{artist: ${artist}}\n\n[G]Leave the porch light [C]on\n` },
      choice: "public",
      localId: null,
      shareId,
    });
  const porchLight = ok(await share((p, b) => terry.call(p, b), porch, "Porch Light", "Terry Bass", "porch-light"), "Terry shares Porch Light").songId as string;
  const samTune = ok(await share(appCalls, porch, "Sam Tune", "Sam Rivera", "sam-tune"), "Sam shares Sam Tune").songId as string;
  ok(await share((p, b) => terry.call(p, b), samBand, "Terry Tune", "Terry Bass", "terry-tune"), "Terry shares Terry Tune in Sam Band");
  /** Whether Terry, on his own phone, still has `songId` in Porch Band. */
  const terrySees = async (songId: string) =>
    ((ok(await terry.call("/api/bands/library", { bandId: porch }), "Terry's band library").songs ?? []) as { songId: string }[]).some(
      (row) => row.songId === songId,
    );

  const openBand = async (bandId: string, title: string) => {
    const want = `#/band/${bandId}?s=songs`;
    if ((await hash()) !== want) await site.evaluate(`location.hash = ${js(want)}`);
    await until(`location.hash === ${js(want)} && !!(${songRow(title)})`, `${title} on the band's Songs`, 15000);
  };
  /** A case's tidy-up: network on, page writes allowed, unshares pass, no menu. */
  const tidy = async () => {
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await site.evaluate(
      `(() => { if (window.__realSetItem) { Storage.prototype.setItem = window.__realSetItem; delete window.__realSetItem; } window.__unshareMode = "pass"; })()`,
    );
    for (let i = 0; i < 3 && (await menuCount()) > 0; i++) await key("Escape", 27);
  };

  await check("hold opens the band song menu", async () => {
    try {
      await openBand(porch, "Sam Tune");
      const spot = await at(songRow("Sam Tune"), "Sam Tune");
      assert.ok(spot.hit, `Sam Tune is the top element under the press (${js(spot)})`);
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
      assert.deepEqual(await menuItems(), MENU.own, "the owner's menu on their own band song");
      assert.equal(await menuCount(), 1, "one menu");
      assert.equal(await site.evaluate<string>(`${songRow("Sam Tune")}.getAttribute("aria-expanded")`), "true", "the row says its menu is open");
      assert.equal(await site.evaluate<string>(`document.querySelector(".hold-menu").getAttribute("role")`), "menu");
      await expectFocus(menuButton("Open"), "the first choice takes focus");
      assert.equal(await hash(), `#/band/${porch}?s=songs`, "the hold opened no song");
    } finally {
      await tidy();
    }
  });

  await check("member sees no Stop sharing on another's song", async () => {
    try {
      assert.equal(await roleIn(porch), "member", "Sam is a member of Porch Band");
      await openBand(porch, "Porch Light");
      await openMenu(songRow("Porch Light"), "Porch Light");
      assert.deepEqual(await menuItems(), MENU.other, "a member's menu on Terry's song");
    } finally {
      await tidy();
    }
  });

  await check("admin sees no Stop sharing", async () => {
    try {
      assert.equal(await roleIn(samBand), "admin", "Sam is Sam Band's admin");
      await openBand(samBand, "Terry Tune");
      for (const how of ["touch", "mouse"] as const) {
        await openMenu(songRow("Terry Tune"), "Terry Tune", how);
        assert.deepEqual(await menuItems(), MENU.other, `${how}: an admin's menu on Terry's song`);
        await key("Escape", 27);
      }
    } finally {
      await tidy();
    }
  });

  await check("no Copy item on any band song", async () => {
    try {
      for (const [bandId, title] of [
        [porch, "Sam Tune"],
        [porch, "Porch Light"],
        [samBand, "Terry Tune"],
      ]) {
        await openBand(bandId, title);
        await openMenu(songRow(title), title);
        const items = await menuItems();
        assert.ok(items.length >= 3, `${title} has a menu (${js(items)})`);
        assert.ok(!items.some((item) => /cop(y|ies)|my songs/i.test(item)), `no copy choice on ${title} (${js(items)})`);
        await key("Escape", 27);
      }
    } finally {
      await tidy();
    }
  });

  await check("lifting after a hold does not open the song (EC-47, EC-50, EC-61)", async () => {
    try {
      await openBand(porch, "Porch Light");
      for (const how of ["touch", "mouse"] as const) {
        await hold(songRow("Porch Light"), "Porch Light", how, 900);
        await settle(300);
        assert.equal(await menuCount(), 1, `${how}: the menu stays open after the lift`);
        assert.equal(await hash(), `#/band/${porch}?s=songs`, `${how}: the lift did not open the song`);
        assert.deepEqual(await menuItems(), MENU.other, `${how}: no choice was taken by the lift`);
        await key("Escape", 27);
        await expectFocus(songRow("Porch Light"), `${how}: Escape puts focus back on the row`);
      }
    } finally {
      await tidy();
    }
  });

  await check("a 20 px drag opens nothing", async () => {
    try {
      await openBand(porch, "Porch Light");
      for (const [dx, dy] of [
        [0, 20],
        [20, 0],
      ]) {
        const spot = await at(songRow("Porch Light"), "Porch Light");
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
        assert.equal(await hash(), `#/band/${porch}?s=songs`, "the swipe opened no song");
      }
      const spot = await at(songRow("Porch Light"), "Porch Light");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x + 20, y: spot.y, button: "left", buttons: 1 });
      await settle(800);
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x + 20, y: spot.y, button: "left", clickCount: 1 });
      await settle(300);
      assert.equal(await menuCount(), 0, "a 20 px mouse drag opens no menu");
      assert.equal(await hash(), `#/band/${porch}?s=songs`, "the drag opened no song");
    } finally {
      await tidy();
    }
  });

  await check("a tap still opens the song; Open in the menu opens it too", async () => {
    try {
      for (const how of ["touch", "mouse"] as const) {
        await openBand(porch, "Porch Light");
        await tap(songRow("Porch Light"), "Porch Light", how);
        await until(`location.hash === ${js(`#/band/${porch}/song/${porchLight}`)}`, `${how}: a tap opens Porch Light`);
      }
      await openBand(porch, "Porch Light");
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Open");
      await until(`location.hash === ${js(`#/band/${porch}/song/${porchLight}`)}`, "Open opens Porch Light");
      assert.equal(await menuCount(), 0, "the menu closed");
      // A tap on the row while its menu is open only closes the menu.
      await openBand(porch, "Porch Light");
      await openMenu(songRow("Porch Light"), "Porch Light", "mouse");
      await tap(songRow("Porch Light"), "Porch Light", "mouse");
      assert.equal(await menuCount(), 0, "a tap on the row closes its menu");
      assert.equal(await hash(), `#/band/${porch}?s=songs`, "and does not open the song");
    } finally {
      await tidy();
    }
  });

  await check("menu key and right-click open the menu; Escape closes it, focus back on the row", async () => {
    try {
      await openBand(porch, "Porch Light");
      // useHold (src/hooks.ts) drops a contextmenu within HOLD_ECHO_MS (1 s) of its own hold as that hold's echo, and the
      // case before ends a mouse hold on this row about a second ago; a menu key is a fresh press after that window.
      await settle(1100);
      await site.evaluate(`${songRow("Porch Light")}.focus()`);
      await key("ContextMenu", 93);
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu from the menu key", 3000);
      await key("ArrowDown", 40);
      await expectFocus(menuButton("Share in chat"), "ArrowDown moves to Share in chat");
      await key("End", 35);
      await expectFocus(menuButton("Add to a setlist"), "End moves to the last choice");
      await key("Escape", 27);
      assert.equal(await menuCount(), 0, "Escape closes the menu");
      await expectFocus(songRow("Porch Light"), "focus is back on the row after Escape");
      const spot = await at(songRow("Porch Light"), "Porch Light");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu from a right-click", 3000);
      assert.deepEqual(await menuItems(), MENU.other);
    } finally {
      await tidy();
    }
  });

  await check("Share in chat posts the song's card in the band chat", async () => {
    try {
      await openBand(porch, "Porch Light");
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Share in chat");
      await until(`location.hash === ${js(`#/band/${porch}?s=chat`)}`, "the band's Chat");
      await until(
        `[...document.querySelectorAll(".chat-band-song")].some((a) => a.textContent.includes("Porch Light") && a.getAttribute("href") === ${js(`#/band/${porch}/song/${porchLight}`)})`,
        "the Porch Light card in the band chat",
        15000,
      );
      await waitFor("Terry to see the Porch Light card", async () => {
        const messages = (ok(await terry.call("/api/chat/open", { roomId: porch }), "Terry opens the band chat").messages ?? []) as { kind: string; ref: string }[];
        return messages.filter((m) => m.kind === "band-song" && m.ref === porchLight).length === 1;
      });
    } finally {
      await tidy();
    }
  });

  await check("setlist holds the band song", async () => {
    try {
      await openBand(porch, "Porch Light");
      const before = await storedSetlists();
      const target = before.find((s) => !s.link);
      assert.ok(target, `an own setlist on the phone (${js(before.map((s) => s.name))})`);
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Add to a setlist");
      await until(`(document.querySelector(".hold-menu")?.textContent ?? "").includes(${js(WORDS.pickAsk)})`, "the setlist picker");
      await expectFocus(menuButton(target.name), "the first setlist takes focus");
      await pick(target.name);
      assert.equal(await menuCount(), 0, "the menu closed");
      const ref = `${porch}/${porchLight}`;
      const after = (await storedSetlists()).find((s) => s.id === target.id)!;
      assert.deepEqual(after.refs.slice(-1), [ref], `${target.name} ends with the band song by reference (${js(after.refs)})`);
      assert.equal(after.refs.length, target.refs.length + 1, "one song added");
      const raw = await site.evaluate<string>(`localStorage.getItem(${js(LIBRARY_KEY)})`);
      assert.equal((raw.match(/Porch Light/g) ?? []).length, 0, "no copy of the chart in the phone's library");
      // That setlist shows the song under Setlists, linked to the band song.
      await site.evaluate(`location.hash = "#/setlists"`);
      await until(
        `[...document.querySelectorAll("section.setlist")].some((s) => s.getAttribute("aria-label") === ${js(target.name)} && [...s.querySelectorAll("a.setlist-row")].some((a) => a.textContent.includes("Porch Light") && a.getAttribute("href") === ${js(`#/band/${porch}/song/${porchLight}`)}))`,
        `${target.name} shows Porch Light under Setlists`,
        15000,
      );
      // Again: that setlist now reads Already in it and is off.
      await openBand(porch, "Porch Light");
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Add to a setlist");
      await until(`!!document.querySelector(".setlist-picker-choice")`, "the setlist picker again");
      const choice = await site.evaluate<{ text: string; disabled: boolean }>(
        `(() => { const b = document.querySelector(${js(`.setlist-picker-choice[data-setlist="${target.id}"]`)}); return { text: b.textContent.trim(), disabled: b.disabled }; })()`,
      );
      assert.deepEqual(choice, { text: `${target.name} · Already in it`, disabled: true }, "a setlist that holds it is off");
    } finally {
      await tidy();
    }
  });

  await check("a saved-link setlist is not in the picker; Cancel adds nothing", async () => {
    try {
      await site.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}) ?? "{}");
        lib.setlists ??= [];
        const id = Math.max(900, ...lib.setlists.map((s) => s.id)) + 1;
        lib.setlists.push({ id, name: "Dana Picks", songIds: [1, 2], copy: { id: "copy-dana-picks-band", canSendOn: true, from: { name: "Dana" }, link: true } });
        localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
      })()`);
      await site.send("Page.reload");
      await app.library();
      await openBand(porch, "Sam Tune");
      const stored = await storedSetlists();
      assert.ok(stored.some((s) => s.name === "Dana Picks" && s.link), "Dana Picks is a saved link on the phone");
      await openMenu(songRow("Sam Tune"), "Sam Tune");
      await pick("Add to a setlist");
      await until(`!!document.querySelector(".setlist-picker-choice")`, "the setlist picker");
      const listed = await site.evaluate<string[]>(`[...document.querySelectorAll(".setlist-picker-choice")].map((b) => b.textContent.trim())`);
      assert.ok(!listed.some((name) => name.startsWith("Dana Picks")), `no saved link in the picker (${js(listed)})`);
      assert.deepEqual(
        listed,
        stored.filter((s) => !s.link).map((s) => s.name),
        "every setlist the player can change, in order",
      );
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.deepEqual(await storedSetlists(), stored, "Cancel changed no setlist");
      await expectFocus(songRow("Sam Tune"), "focus is back on the row");
    } finally {
      await tidy();
    }
  });

  await check("a refused local write keeps every setlist with the saveFailed words", async () => {
    try {
      await openBand(porch, "Sam Tune");
      const stored = await storedSetlists();
      const target = stored.find((s) => !s.link && !s.refs.includes(`${porch}/${samTune}`))!;
      await openMenu(songRow("Sam Tune"), "Sam Tune");
      await pick("Add to a setlist");
      await until(`!!(${menuButton(target.name)})`, "the setlist picker");
      await site.evaluate(`(() => {
        window.__realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === ${js(LIBRARY_KEY)}) throw new DOMException("full", "QuotaExceededError");
          return window.__realSetItem.call(this, key, value);
        };
      })()`);
      await pick(target.name);
      await until(`document.querySelector(".hold-menu [role=alert]")?.textContent.trim() === ${js(WORDS.saveFailed)}`, "the saveFailed words");
      assert.equal(await menuCount(), 1, "the picker stays up");
      assert.deepEqual(await storedSetlists(), stored, "no setlist changed");
    } finally {
      await tidy();
    }
  });

  /**
   * Reloads on My Songs and waits for the new page's library, not the old page's. Reloading on a band's page would let a
   * band load that fails at boot stand, since openBand only navigates when the hash differs.
   */
  const reload = async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs"`, "My Songs");
    await site.evaluate(`window.__oldPage = true`);
    await site.send("Page.reload");
    await until(`!window.__oldPage && document.readyState === "complete"`, "the reloaded page", 15000);
    await app.library();
  };
  /** Runs `run` with this phone's setlists set to `setlists` (stored shape), then puts the library back as it was. */
  const withSetlists = async (setlists: object[], run: () => Promise<void>) => {
    const saved = await site.evaluate<string>(`localStorage.getItem(${js(LIBRARY_KEY)})`);
    try {
      await site.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}));
        lib.setlists = ${js(setlists)};
        lib.seedPrints = { ...lib.seedPrints, setlists: {} };
        localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
      })()`);
      await reload();
      await run();
    } finally {
      await tidy();
      await site.evaluate(`localStorage.setItem(${js(LIBRARY_KEY)}, ${js(saved)})`);
      await reload();
    }
  };
  const pickerChoices = () => site.evaluate<string[]>(`[...document.querySelectorAll(".setlist-picker-choice")].map((b) => b.textContent.trim())`);

  await check("a phone with no setlists has none in the picker, and says where to make one", async () => {
    await withSetlists([], async () => {
      await openBand(porch, "Porch Light");
      assert.deepEqual(await storedSetlists(), [], "no setlist is on the phone");
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Add to a setlist");
      await until(`!!document.querySelector(".setlist-picker-panel")`, "the setlist picker");
      assert.equal(await site.evaluate<string>(`document.querySelector(".setlist-picker-none")?.textContent.trim() ?? ""`), WORDS.pickNone, "the empty words");
      assert.deepEqual(await pickerChoices(), [], "no setlist choice");
      await pick("Cancel");
    });
  });

  await check("an existing phone's two setlists from before are both choices, and one takes the band song", async () => {
    await withSetlists(seed.setlists, async () => {
      await openBand(porch, "Porch Light");
      const stored = await storedSetlists();
      assert.deepEqual(stored.map((s) => s.name), BUILT_IN_SETLISTS, "exactly the two setlists from before are on the phone");
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Add to a setlist");
      await until(`!!document.querySelector(".setlist-picker-choice")`, "the setlist picker");
      assert.deepEqual(await pickerChoices(), BUILT_IN_SETLISTS, "both are choices");
      const target = stored.at(-1)!;
      await pick(target.name);
      assert.equal(await menuCount(), 0, "the menu closed");
      const after = (await storedSetlists()).find((s) => s.id === target.id)!;
      assert.deepEqual(after.refs.slice(-1), [`${porch}/${porchLight}`], `${target.name} ends with the band song by reference (${js(after.refs)})`);
      assert.equal(after.refs.length, target.refs.length + 1, "one song added");
      await until(`document.querySelector("[role=status]")?.textContent.trim() === ${js(`Added Porch Light to ${target.name}.`)}`, "the Added words");
    });
  });

  await check("only saved links on the phone: the picker says none can change; Cancel adds nothing", async () => {
    const links = BUILT_IN_IDS.map((id, at) => ({
      id,
      name: `Dana Picks ${at + 1}`,
      songIds: [1],
      copy: { id: `copy-dana-only-${id}`, canSendOn: true, from: { name: "Dana" }, link: true },
    }));
    await withSetlists(links, async () => {
      await openBand(porch, "Porch Light");
      const stored = await storedSetlists();
      assert.ok(stored.length > 0 && stored.every((s) => s.link), `every setlist on the phone is a saved link (${js(stored)})`);
      await openMenu(songRow("Porch Light"), "Porch Light");
      await pick("Add to a setlist");
      await until(`!!document.querySelector(".setlist-picker-panel")`, "the setlist picker");
      assert.equal(await site.evaluate<string>(`document.querySelector(".setlist-picker-none")?.textContent.trim() ?? ""`), WORDS.pickNone, "the empty words");
      assert.deepEqual(await pickerChoices(), [], "no setlist choice");
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.deepEqual(await storedSetlists(), stored, "no setlist changed");
    });
  });

  await check("a setlist that took the song after the picker opened says already in it and adds nothing", async () => {
    const ref = `${porch}/${samTune}`;
    await withSetlists(seed.setlists, async () => {
      await openBand(porch, "Sam Tune");
      const target = (await storedSetlists())[0];
      await openMenu(songRow("Sam Tune"), "Sam Tune");
      await pick("Add to a setlist");
      await until(`!!(${menuButton(target.name)})`, "the setlist picker");
      // Another tab (or a sync) adds Sam Tune to the setlist while this picker is up.
      await site.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem(${js(LIBRARY_KEY)}));
        const s = lib.setlists.find((s) => s.id === ${target.id});
        s.refs = [...(s.refs ?? s.songIds.map((id) => "local/" + id)), ${js(ref)}];
        localStorage.setItem(${js(LIBRARY_KEY)}, JSON.stringify(lib));
      })()`);
      await pick(target.name);
      assert.equal(await menuCount(), 0, "the menu closed");
      await until(`!!document.querySelector("[role=status]")?.textContent.trim()`, "a notice");
      const said = await site.evaluate<string>(`document.querySelector("[role=status]").textContent.trim()`);
      assert.equal(said, `Sam Tune is already in ${target.name}.`, `the already-in-it words (said ${js(said)})`);
      const after = (await storedSetlists()).find((s) => s.id === target.id)!;
      assert.equal(after.refs.filter((r) => r === ref).length, 1, `${target.name} holds Sam Tune once (${js(after.refs)})`);
    });
  });

  const unshares = () => site.evaluate<number>(`window.__unshares`);
  const stopSamTune = async () => {
    await openBand(porch, "Sam Tune");
    await openMenu(songRow("Sam Tune"), "Sam Tune");
    assert.deepEqual(await menuItems(), MENU.own, "Sam Tune offers Stop sharing");
    await pick("Stop sharing");
    assert.equal(await site.evaluate<string>(`document.querySelector(".hold-menu-ask").textContent`), WORDS.stopAsk);
  };
  const yesButton = `[...document.querySelectorAll(".hold-menu .hold-menu-action")][0]`;
  const problemIs = (words: string) =>
    until(`document.querySelector(".hold-menu [role=alert]")?.textContent.trim() === ${js(words)}`, `the words ${js(words)}`, READ_TIMEOUT_MS + 5000);

  await check("Cancel keeps it", async () => {
    try {
      const before = await unshares();
      await stopSamTune();
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.equal((await unshares()) - before, 0, "no request");
      assert.ok(await site.evaluate<boolean>(`!!(${songRow("Sam Tune")})`), "Sam Tune is still in the band's Songs");
      assert.ok(await terrySees(samTune), "Terry still has Sam Tune");
      await expectFocus(songRow("Sam Tune"), "focus is back on the row");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing offline: plain words, Try again, still shared, one request per retry", async () => {
    try {
      await stopSamTune();
      await offline(true);
      const before = await unshares();
      // Two taps in one task send one request.
      await site.evaluate(`(() => { const b = ${yesButton}; b.click(); b.click(); })()`);
      await problemIs(WORDS.stopOffline);
      assert.equal((await unshares()) - before, 1, "one request for two taps");
      assert.equal(await site.evaluate<string>(`${yesButton}.textContent.trim()`), "Try again", "the choice reads Try again");
      await tap(yesButton, "Try again");
      await problemIs(WORDS.stopOffline);
      assert.equal((await unshares()) - before, 2, "one more request for the retry");
      await offline(false);
      assert.ok(await terrySees(samTune), "Sam Tune is still shared");
      assert.ok(await site.evaluate<boolean>(`!!(${songRow("Sam Tune")})`), "and still on Sam's band Songs");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing with no answer: plain words after the read timeout, still shared", async () => {
    try {
      await stopSamTune();
      const before = await unshares();
      await site.evaluate(`window.__unshareMode = "hang"`);
      const started = Date.now();
      await tap(yesButton, "Yes, stop");
      assert.equal(await site.evaluate<string>(`${yesButton}.textContent.trim()`), "Stopping…", "it says it is stopping");
      await problemIs(WORDS.stopOffline);
      const waited = Date.now() - started;
      assert.ok(waited >= READ_TIMEOUT_MS - 1000, `it waits out READ_TIMEOUT_MS before saying so (${waited} ms)`);
      assert.equal((await unshares()) - before, 1, "one request");
      assert.equal(await site.evaluate<string>(`${yesButton}.textContent.trim()`), "Try again");
      assert.ok(await terrySees(samTune), "Sam Tune is still shared");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing refused: plain words, Try again, still shared", async () => {
    try {
      await stopSamTune();
      const before = await unshares();
      await site.evaluate(`window.__unshareMode = "refuse"`);
      await tap(yesButton, "Yes, stop");
      await problemIs(WORDS.stopNotYours);
      assert.equal((await unshares()) - before, 1, "one request");
      await tap(yesButton, "Try again");
      await problemIs(WORDS.stopNotYours);
      assert.equal((await unshares()) - before, 2, "one more request for the retry");
      assert.ok(await terrySees(samTune), "Sam Tune is still shared");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing signed out (401): sign-in words, Try again, one request per tap, still shared, Cancel closes", async () => {
    try {
      await stopSamTune();
      const before = await unshares();
      await site.evaluate(`window.__unshareMode = "401"`);
      // Two taps in one task send one request.
      await site.evaluate(`(() => { const b = ${yesButton}; b.click(); b.click(); })()`);
      await problemIs(WORDS.stopSignedOut);
      assert.equal((await unshares()) - before, 1, "one request for two taps");
      assert.equal(await site.evaluate<string>(`${yesButton}.textContent.trim()`), "Try again", "the choice reads Try again");
      await tap(yesButton, "Try again");
      await problemIs(WORDS.stopSignedOut);
      assert.equal((await unshares()) - before, 2, "one more request for the retry");
      assert.ok(await terrySees(samTune), "Sam Tune is still shared");
      assert.ok(await site.evaluate<boolean>(`!!(${songRow("Sam Tune")})`), "and still on Sam's band Songs");
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu: not trapped");
    } finally {
      await tidy();
    }
  });

  await check("screens: 360-1280 px, light and dark, touch and mouse: 44 px rows, 48 px choices, menu on screen", async () => {
    try {
      await openBand(porch, "Porch Light");
      for (const width of [360, 390, 768, 1024, 1280])
        for (const look of ["day", "stage"] as const)
          for (const how of ["touch", "mouse"] as const) {
            const where = `${width} px ${look} ${how}`;
            await size(width);
            await theme(look);
            for (const title of ["Porch Light", "Sam Tune"]) {
              const row = await at(songRow(title), `${title} at ${where}`);
              assert.ok(row.w >= 44 && row.h >= 44 && row.name.includes(title), `${title} is a 44 px named hit box at ${where} (${js(row)})`);
            }
            await openMenu(songRow("Sam Tune"), `Sam Tune at ${where}`, how);
            await settle(150);
            const seen = await site.evaluate<{ items: { name: string; h: number; w: number }[]; menu: Box; vw: number; vh: number; bg: string }>(`(() => {
              const menu = document.querySelector(".hold-menu");
              const r = menu.getBoundingClientRect();
              const items = [...menu.querySelectorAll("[role=menuitem]")].map((b) => ({ name: b.textContent.trim(), h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }));
              return { items, menu: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, vw: innerWidth, vh: innerHeight, bg: getComputedStyle(menu).backgroundColor };
            })()`);
            assert.ok(
              seen.items.length === 4 && seen.items.every((item) => item.h >= 48 && item.w >= 44 && item.name),
              `48 px named choices at ${where} (${js(seen.items)})`,
            );
            assert.ok(
              seen.menu.left >= 0 && seen.menu.right <= seen.vw && seen.menu.top >= 0 && seen.menu.bottom <= seen.vh,
              `the menu is on screen at ${where} (${js(seen)})`,
            );
            assert.match(seen.bg, /^rgb\(/, `a solid surface at ${where} (${seen.bg})`);
            // The picker step: every choice and Cancel a 48 px box, on screen.
            await pick("Add to a setlist");
            await until(`!!document.querySelector(".setlist-picker-choice")`, `the picker at ${where}`);
            await settle(150);
            const picker = await site.evaluate<{ buttons: { h: number; w: number }[]; menu: Box; vw: number }>(`(() => {
              const menu = document.querySelector(".hold-menu");
              const r = menu.getBoundingClientRect();
              return { buttons: [...menu.querySelectorAll("button")].map((b) => ({ h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width })), menu: { left: r.left, right: r.right }, vw: innerWidth };
            })()`);
            assert.ok(picker.buttons.length >= 2 && picker.buttons.every((b) => b.h >= 44 && b.w >= 44), `44 px picker buttons at ${where} (${js(picker.buttons)})`);
            assert.ok(picker.menu.left >= 0 && picker.menu.right <= picker.vw, `the picker fits across at ${where}`);
            if (width === 390 || width === 1024) await shot(`band-song-menu-${width}-${look}-${how}`);
            await key("Escape", 27);
            assert.equal(await menuCount(), 0, `Escape closes it at ${where}`);
          }
      const colours: string[] = [];
      for (const look of ["day", "stage"] as const) {
        await theme(look);
        await openMenu(songRow("Sam Tune"), `Sam Tune ${look}`);
        colours.push(await site.evaluate<string>(`getComputedStyle(document.querySelector(".hold-menu")).backgroundColor`));
        await key("Escape", 27);
      }
      assert.notEqual(colours[0], colours[1], `day and stage menus differ (${js(colours)})`);
    } finally {
      await size(390);
      await site.evaluate(`delete document.documentElement.dataset.theme`);
      await tidy();
    }
  });

  await check("owner Stop sharing: the song leaves the band on both phones", async () => {
    try {
      await stopSamTune();
      const before = await unshares();
      await tap(yesButton, "Yes, stop");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the menu to close", 10000);
      assert.equal((await unshares()) - before, 1, "one request");
      await until(`!(${songRow("Sam Tune")}) && !!(${songRow("Porch Light")})`, "Sam Tune to leave Sam's band Songs", 10000);
      assert.equal(await terrySees(samTune), false, "Terry no longer has Sam Tune");
      assert.ok(await terrySees(porchLight), "Terry's own song stays");
    } finally {
      await tidy();
    }
  });

  await check("no page errors", async () => {
    const errors = await app.errors();
    assert.deepEqual(
      errors.filter((line) => !/Failed to fetch|NetworkError|offline/i.test(line)),
      [],
      "no page errors",
    );
  });
} finally {
  await site.close();
  await worker.dispose();
}

console.log(failed ? `check:hold-band-songs: ${failed} failed` : "check:hold-band-songs: all passed");
process.exit(failed ? 1 : 0);
