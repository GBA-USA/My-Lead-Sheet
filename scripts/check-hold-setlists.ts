import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:hold-setlists — the hold menu on Setlists rows (src/hold-menu.tsx). A half-second hold, the menu key or a
 * right-click on a Mine row opens Edit, Live, Show code, Stop sharing (while a band holds it) and Delete setlist (not
 * for a built-in one); a friend's saved link and every Shared with me row offer Live only. A swipe opens nothing and
 * the lift after a hold opens nothing. Delete works like the builder's: the row leaves this phone at once, offline
 * too, and the follow unshares it from the band. Stop sharing says why when it does not land and keeps the row shared.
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

const WORDS = {
  deleteAsk: "Delete this setlist? Your songs stay in My Songs.",
  stopsPorch: " It also stops sharing with Porch Band.",
  saveFailed: "This phone couldn't save the setlist. Free some space and try again.",
  stopOffline: "Couldn't stop sharing right now. Check your connection and try again.",
  stopNotYours: "Only the person who shared this can stop sharing it.",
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

// Static: the menu's colours come from theme tokens only.
await check("hold-menu.css uses theme tokens only", async () => {
  const css = readFileSync(join(root, "src", "hold-menu.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const raw = css.match(/#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(|\b(?:white|black)\b/gi) ?? [];
  assert.deepEqual(raw, [], "no raw colour in src/hold-menu.css");
});

let apiBase = "";
const site = await openSite(root, "check-hold-setlists", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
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

  // Page-side: count unshare-setlist calls and, on demand, stall them (no answer) or refuse them as not yours.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__unshares = 0; window.__unshareMode = "pass"; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/bands/library/unshare-setlist")) { window.__unshares += 1; if (window.__unshareMode === "hang") return new Promise(() => {}); if (window.__unshareMode === "refuse") return Promise.resolve(new Response(JSON.stringify({ error: "not-yours" }), { status: 403, headers: { "content-type": "application/json" } })); } return real(input, init); }; }`,
  });
  await site.send("Network.enable");
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders, as page expressions
  const mineRow = (name: string) => `[...document.querySelectorAll(".setlists .setlist-name-btn")].find((b) => b.textContent.trim() === ${js(name)})`;
  const sharedRow = (name: string) => `document.querySelector(${js(`.shared-setlist-row[data-name="${name}"]`)})`;
  const menuButton = (label: string) => `[...document.querySelectorAll(".hold-menu button")].find((b) => b.textContent.trim() === ${js(label)})`;
  const button = (label: string, scope = ".setlist-builder") =>
    `[...document.querySelectorAll(${js(`${scope} button`)})].find((b) => b.textContent.trim() === ${js(label)} || b.getAttribute("aria-label") === ${js(label)})`;

  const box = (find: string, scroll = true) =>
    site.evaluate<Box | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      ${scroll ? `el.scrollIntoView({ block: "center" });` : ""}
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { x, y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, name: (el.getAttribute("aria-label") || el.textContent || "").trim(), hit: el.contains(document.elementFromPoint(x, y)) };
    })()`);
  /**
   * Where to press `find`: on screen and still in the same place 120 ms later. A list that is still laying out moves a
   * row, and #sheet-scroll can go back to the top after the scroll here (runner verify, Dec 12: Porch Set steady at
   * y 1244 of 844, scrollTop 0), so a row that holds still off screen is scrolled to again. `hit` says whether it is the
   * top element at its middle; a menu's backdrop may cover it on purpose, so only the timed case asserts it.
   */
  const at = async (find: string, what: string, scroll = true) => {
    let found = await box(find, scroll);
    const rescrolled: number[] = [];
    for (const end = Date.now() + 5000; Date.now() < end;) {
      await settle(120);
      const again = await box(find, false);
      const steady = !!found && !!again && Math.abs(again.x - found.x) < 1 && Math.abs(again.y - found.y) < 1;
      found = again;
      if (!steady || !found) continue;
      const onScreen = await site.evaluate<boolean>(`${found.top} >= 0 && ${found.bottom} <= innerHeight`);
      if (onScreen || !scroll) break;
      rescrolled.push(Math.round(found.y));
      found = await box(find, true);
    }
    assert.ok(found, `${what} on screen`);
    if (scroll)
      assert.ok(
        found.top >= 0 && found.bottom <= (await site.evaluate<number>("innerHeight")),
        `${what} held still on screen (${js(found)}, scrolled to again from y ${rescrolled.join(", ") || "none"})`,
      );
    return found;
  };
  const menuItems = () => site.evaluate<string[]>(`[...document.querySelectorAll(".hold-menu [role=menuitem]")].map((b) => b.textContent.trim())`);
  const menuCount = () => site.evaluate<number>(`document.querySelectorAll(".hold-menu").length`);
  const menuText = () => site.evaluate<string>(`document.querySelector(".hold-menu")?.textContent ?? ""`);
  const builderOpen = () => site.evaluate<boolean>(`!!document.querySelector(".setlist-builder")`);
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
  /** A finger (or the left mouse button) held on `find` for `ms`, then lifted unless `lift` is false. */
  const hold = async (find: string, what: string, how: "touch" | "mouse" = "touch", ms = 800, lift = true) => {
    const spot = await at(find, what);
    if (how === "touch") await touch("touchStart", spot.x, spot.y);
    else await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
    await settle(ms);
    if (!lift) return spot;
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

  // ---- app moves
  const openSetlists = async () => {
    if ((await site.evaluate<string>("location.hash")) !== "#/setlists") await site.evaluate(`location.hash = "#/setlists"`);
    await until(`location.hash === "#/setlists" && !!document.querySelector(".setlists-new-btn")`, "the Setlists tab", 15000);
  };
  /** A case's tidy-up: no menu, no builder, back on Setlists, network on, page writes allowed, unshares pass. */
  const tidy = async () => {
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await site.evaluate(
      `(() => { if (window.__realSetItem) { Storage.prototype.setItem = window.__realSetItem; delete window.__realSetItem; } window.__unshareMode = "pass"; })()`,
    );
    for (let i = 0; i < 3 && (await menuCount()) > 0; i++) await key("Escape", 27);
    await site.evaluate(`document.querySelector(".setlist-code-sheet .account-close")?.click()`);
    if (await builderOpen()) {
      await site.evaluate(`document.querySelector(".setlist-builder-close")?.click()`);
      await until(`!document.querySelector(".setlist-builder")`, "the builder to close");
    }
    await openSetlists();
  };
  const offline = async (on: boolean) => {
    await site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const probe = await site.evaluate<string>(`fetch("/api/me", { cache: "no-store" }).then(() => "network", () => "no network")`);
    assert.equal(probe, on ? "no network" : "network", `the page is ${on ? "offline" : "online"}`);
  };
  const ownStored = (name: string) =>
    site.evaluate<boolean>(`(JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}").setlists ?? []).some((s) => s.name === ${js(name)})`);
  const shot = (name: string) => {
    if (!SHOTS) return Promise.resolve();
    mkdirSync(SHOTS, { recursive: true });
    return site
      .send("Page.captureScreenshot", { format: "png" })
      .then((reply: { data: string }) => writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64")));
  };

  // ---- boot, signed in as Sam
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall", 15000);
  await app.signUp("Sam Rivera");
  await app.library();

  await check("a saved-link setlist under Mine shows Live only", async () => {
    try {
      await site.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}");
        lib.setlists ??= [];
        const id = Math.max(900, ...lib.setlists.map((s) => s.id)) + 1;
        lib.setlists.push({ id, name: "Dana Picks", songIds: [1, 2], copy: { id: "copy-dana-picks", canSendOn: true, from: { name: "Dana" }, link: true } });
        localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
      })()`);
      await site.send("Page.reload");
      await app.library();
      await openSetlists();
      await until(`!!(${mineRow("Dana Picks")})`, "Dana Picks under Mine");
      await openMenu(mineRow("Dana Picks"), "Dana Picks");
      assert.deepEqual(await menuItems(), ["Live"], "a saved link is read-only");
      await pick("Live");
      await until(`/^#\\/live\\/\\d+\\/0$/.test(location.hash)`, "Live from the saved link");
    } finally {
      await tidy();
      // Signed in, the phone checks its saved links with the server; this one was only ever on the phone.
      await site.evaluate(`(() => {
        const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2"));
        lib.setlists = lib.setlists.filter((s) => s.name !== "Dana Picks");
        localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
      })()`);
      await site.send("Page.reload");
      await app.library();
    }
  });

  // ---- Sam starts Porch Band and Terry joins it (so Sam, the creator, can assign setlists to Porch Band);
  // Terry starts Terry's Band and Sam joins it (so Terry, its creator, shares Terry Set for Shared with me).
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const porch = ok(await appCalls("/api/bands/create", { name: "Porch Band" }), "Sam makes Porch Band").bandId as string;
  const code = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "a band code").code as string;
  ok(await terry.call("/api/bands/join", { code }), "Terry joins Porch Band");
  const terryBand = ok(await terry.call("/api/bands/create", { name: "Terry's Band" }), "Terry makes Terry's Band").bandId as string;
  const terryCode = ok(await terry.call("/api/codes", { kind: "band", bandId: terryBand }), "Terry's band code").code as string;
  ok(await appCalls("/api/bands/join", { code: terryCode }), "Sam joins Terry's Band");
  const terrySong = ok(
    await terry.call("/api/bands/library/share-song", {
      bandId: terryBand,
      song: { chordpro: "{title: Porch Light}\n{artist: Terry}\n\n[G]Leave the porch light [C]on\n" },
      choice: "public",
      localId: 1,
      shareId: "porch-light",
    }),
    "Terry shares Porch Light",
  ).songId as string;
  const terrySet = ok(
    await terry.call("/api/bands/library/share-setlist", {
      bandId: terryBand,
      name: "Terry Set",
      songIds: [terrySong],
      tags: [],
      choice: "public",
      localId: 2,
    }),
    "Terry shares Terry Set",
  ).setlistId as string;
  /** Whether Terry, on his own phone, still has `name` in Porch Band. */
  const terrySees = async (name: string) =>
    ((ok(await terry.call("/api/bands/library", { bandId: porch }), "Terry's band library").setlists ?? []) as { name: string }[]).some(
      (row) => row.name === name,
    );

  /** Sam makes `name` in the builder with two songs, and shares it with Porch Band when `share`. */
  const makeSetlist = async (name: string, share: boolean) => {
    await openSetlists();
    await site.evaluate(`document.querySelector(".setlists-new-btn").click()`);
    await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "New setlist"`, "the new setlist sheet");
    await site.evaluate(`document.querySelector(".setlist-builder .setlist-builder-name").focus()`);
    await site.send("Input.insertText", { text: name });
    await app.click("Save", `document.querySelector(".setlist-builder")`);
    await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === ${js(name)}`, `the ${name} builder`);
    await app.click("+ Add songs", `document.querySelector(".setlist-builder")`);
    await until(`document.querySelectorAll(".setlist-picker-check").length >= 3`, "the song picker");
    await site.evaluate(`[...document.querySelectorAll(".setlist-picker-check")].slice(0, 2).forEach((box) => box.click())`);
    await settle();
    await app.click("Add", `document.querySelector(".setlist-builder")`);
    await until(`document.querySelectorAll(".setlist-builder .setlist-builder-row").length === 2`, "two rows");
    if (share) {
      await app.click("Share with a band", `document.querySelector(".setlist-builder")`);
      await until(`!!${button("Porch Band")}`, "the band list");
      await app.click("Porch Band", `document.querySelector(".setlist-builder")`);
      await app.click("Public", `document.querySelector(".setlist-builder")`);
      await app.click("Share", `document.querySelector(".setlist-builder")`);
      await until(
        `document.querySelector(".setlist-builder-shares")?.textContent.includes("Shared with Porch Band")`,
        `${name} shared with Porch Band`,
        20000,
      );
      await waitFor(`Terry to see ${name}`, () => terrySees(name));
    }
    await site.evaluate(`document.querySelector(".setlist-builder-close")?.click()`);
    await until(`!document.querySelector(".setlist-builder")`, "the builder to close");
  };
  await makeSetlist("Porch Set", false);
  await makeSetlist("Friday Set", true);
  await makeSetlist("Saturday Set", true);
  await makeSetlist("Sunday Set", true);
  /** Shared with me on this phone lists Sam's own band rows too; wait for one to arrive. */
  const sharedArrives = async (name: string) => {
    await openSetlists();
    await waitFor(`${name} under Shared with me`, async () => {
      if (await site.evaluate<boolean>(`!!(${sharedRow(name)})`)) return true;
      await site.evaluate(`location.hash = "#/songs"`);
      await settle(300);
      await openSetlists();
      return site.evaluate<boolean>(`!!(${sharedRow(name)})`);
    });
  };

  await check("hold opens the setlist menu", async () => {
    try {
      await openSetlists();
      const spot = await at(mineRow("Porch Set"), "Porch Set");
      assert.ok(spot.hit, `Porch Set is the top element under the press (${js(spot)})`);
      await site.evaluate(`(() => {
        const t = (window.__hold = { down: null, up: null, menu: null, upBeforeMenu: null });
        addEventListener("pointerdown", (e) => { t.down ??= e.timeStamp; t.type = e.pointerType; t.target = (e.target.closest("button")?.textContent ?? e.target.nodeName).trim().slice(0, 40); }, { capture: true, once: true });
        t.ends = [];
        for (const type of ["pointercancel", "pointerleave", "pointerout", "lostpointercapture"]) addEventListener(type, (e) => { if (t.menu === null) t.ends.push(type + "@" + Math.round(e.timeStamp)); }, { capture: true });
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
      const stillDown = (await site.evaluate<number | null>(`window.__hold.up`)) === null;
      await touch("touchEnd");
      await settle(250);
      assert.ok(timed?.down !== null && timed?.menu, `the menu opened while the finger was down (${js(timed)})`);
      assert.equal(timed.type, "touch", "a finger pressed");
      assert.equal((timed as { target?: string }).target, "Porch Set", "the finger pressed Porch Set");
      assert.equal(timed.upBeforeMenu, false, "no lift before the menu");
      assert.ok(stillDown, "the finger was still down when the menu showed");
      const gap = timed.menu - timed.down!;
      assert.ok(gap >= 450 && gap < 1000, `the menu opens about half a second into the hold (${gap.toFixed(0)} ms)`);
      assert.deepEqual(await menuItems(), ["Edit", "Live", "Show code", "Delete setlist"], "an own setlist's menu");
      assert.equal(await menuCount(), 1, "one menu");
      assert.equal(await site.evaluate<string>(`${mineRow("Porch Set")}.getAttribute("aria-expanded")`), "true", "the row says its menu is open");
      await expectFocus(menuButton("Edit"), "the first choice takes focus");
      assert.equal(await site.evaluate<string>(`document.querySelector(".hold-menu").getAttribute("role")`), "menu");
    } finally {
      await tidy();
    }
  });

  await check("lifting after a hold does not open the setlist (EC-47, EC-50, EC-61)", async () => {
    try {
      for (const how of ["touch", "mouse"] as const) {
        await openSetlists();
        await hold(mineRow("Porch Set"), "Porch Set", how, 900);
        await settle(300);
        assert.equal(await menuCount(), 1, `${how}: the menu stays open after the lift`);
        assert.equal(await builderOpen(), false, `${how}: the lift did not open the builder`);
        assert.equal(await site.evaluate<string>("location.hash"), "#/setlists", `${how}: still on Setlists`);
        assert.deepEqual(await menuItems(), ["Edit", "Live", "Show code", "Delete setlist"], `${how}: no choice was taken by the lift`);
        await key("Escape", 27);
      }
    } finally {
      await tidy();
    }
  });

  await check("swipe opens nothing", async () => {
    try {
      await openSetlists();
      // A finger that moves 20 px, down or across, then rests: no menu, and its lift opens nothing.
      for (const [dx, dy] of [
        [0, 20],
        [20, 0],
      ]) {
        const spot = await at(mineRow("Porch Set"), "Porch Set");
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
        assert.equal(await builderOpen(), false, "the swipe did not open the builder");
      }
      // A 20 px mouse drag, held past half a second.
      const spot = await at(mineRow("Porch Set"), "Porch Set");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x + 20, y: spot.y, button: "left", buttons: 1 });
      await settle(800);
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x + 20, y: spot.y, button: "left", clickCount: 1 });
      await settle(300);
      assert.equal(await menuCount(), 0, "a 20 px mouse drag opens no menu");
      assert.equal(await builderOpen(), false, "the drag did not open the builder");
    } finally {
      await tidy();
    }
  });

  await check("a tap still opens the builder; Edit and Live in the menu open the setlist", async () => {
    try {
      await openSetlists();
      await tap(mineRow("Porch Set"), "Porch Set");
      await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Porch Set"`, "a tap opens the builder");
      await tidy();
      await openMenu(mineRow("Porch Set"), "Porch Set");
      await pick("Edit");
      await until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Porch Set"`, "Edit opens the builder");
      assert.equal(await menuCount(), 0, "the menu closed");
      await tidy();
      await openMenu(mineRow("Porch Set"), "Porch Set");
      await pick("Live");
      await until(`/^#\\/live\\/\\d+\\/0$/.test(location.hash)`, "Live opens the setlist live");
    } finally {
      await tidy();
    }
  });

  await check("signed in, Show code in the menu opens the setlist's code sheet", async () => {
    try {
      await openMenu(mineRow("Porch Set"), "Porch Set");
      await pick("Show code");
      await until(
        `document.querySelector(".setlist-code-sheet h2")?.textContent.trim() === "Porch Set"`,
        "Show code opens Porch Set's code sheet",
        5000,
      );
      assert.equal(await menuCount(), 0, "the menu closed");
      assert.equal(
        await site.evaluate<number>(`document.querySelectorAll(".setlist-code-sheet .setlist-code-songs input[type=checkbox]").length`),
        2,
        "the sheet lists Porch Set's two songs",
      );
      assert.equal(await builderOpen(), false, "Show code opened no builder");
      await key("Escape", 27);
      await until(`!document.querySelector(".setlist-code-sheet")`, "Escape closes the code sheet", 3000);
    } finally {
      await tidy();
    }
  });

  await check("menu key and right-click open the menu; Escape and an outside tap close it, focus back on the row", async () => {
    try {
      await openSetlists();
      await site.evaluate(`${mineRow("Porch Set")}.focus()`);
      await key("ContextMenu", 93);
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu from the menu key", 3000);
      await key("ArrowDown", 40);
      await expectFocus(menuButton("Live"), "ArrowDown moves to Live");
      await key("End", 35);
      await expectFocus(menuButton("Delete setlist"), "End moves to the last choice");
      await key("Escape", 27);
      assert.equal(await menuCount(), 0, "Escape closes the menu");
      await expectFocus(mineRow("Porch Set"), "focus is back on the row after Escape");

      const spot = await at(mineRow("Porch Set"), "Porch Set");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu from a right-click", 3000);
      // An outside tap on plain text (the Mine heading), by finger.
      const head = await at(`[...document.querySelectorAll(".setlists-part-head")].find((h) => h.textContent.trim() === "Mine")`, "the Mine heading");
      await site.evaluate(`(() => {
        window.__taps = [];
        for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "focusin", "focusout"])
          addEventListener(type, (e) => window.__taps?.push(type + ":" + (e.target?.className || e.target?.tagName) + "@" + (document.activeElement?.className || document.activeElement?.tagName)), true);
      })()`);
      await tapAt(head.x, head.y, "touch");
      await settle(800);
      assert.equal(await menuCount(), 0, "an outside tap closes the menu");
      assert.ok(
        await focusedIs(mineRow("Porch Set")),
        `focus is back on the row after an outside tap (${await focusName()} ${await site.evaluate<string>(`JSON.stringify(window.__taps)`)})`,
      );
      await site.evaluate(`window.__taps = null`);
      // The same by mouse: its mousedown on plain text moves focus to the page, and the menu brings it back.
      await openMenu(mineRow("Porch Set"), "Porch Set", "mouse");
      const headAgain = await at(
        `[...document.querySelectorAll(".setlists-part-head")].find((h) => h.textContent.trim() === "Mine")`,
        "the Mine heading",
      );
      await tapAt(headAgain.x, headAgain.y, "mouse");
      await settle(300);
      assert.equal(await menuCount(), 0, "an outside click closes the menu");
      await expectFocus(mineRow("Porch Set"), "focus is back on the row after an outside click");
      assert.equal(await builderOpen(), false, "the outside tap opened nothing");
      // A tap on the row while its menu is open only closes the menu.
      await openMenu(mineRow("Porch Set"), "Porch Set", "mouse");
      await tap(mineRow("Porch Set"), "Porch Set", "mouse");
      assert.equal(await menuCount(), 0, "a tap on the row closes its menu");
      assert.equal(await builderOpen(), false, "and does not open the builder");
    } finally {
      await tidy();
    }
  });

  await check("Cancel keeps it", async () => {
    try {
      await openMenu(mineRow("Porch Set"), "Porch Set");
      await pick("Delete setlist");
      await until(`(document.querySelector(".hold-menu")?.textContent ?? "").includes(${js(WORDS.deleteAsk)})`, "the delete question");
      assert.equal(
        await site.evaluate<string>(`document.querySelector(".hold-menu-ask").textContent`),
        WORDS.deleteAsk,
        "the builder's words, not shared",
      );
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.ok(await site.evaluate<boolean>(`!!(${mineRow("Porch Set")})`), "Porch Set is still in Mine");
      assert.ok(await ownStored("Porch Set"), "and still stored on the phone");
      await expectFocus(mineRow("Porch Set"), "focus is back on the row");
    } finally {
      await tidy();
    }
  });

  await check("a refused local write keeps the row with the saveFailed words", async () => {
    try {
      await openMenu(mineRow("Porch Set"), "Porch Set");
      await pick("Delete setlist");
      await site.evaluate(`(() => {
        window.__realSetItem = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (key === "leadSheetsLibraryV2") throw new DOMException("full", "QuotaExceededError");
          return window.__realSetItem.call(this, key, value);
        };
      })()`);
      await pick("Yes, delete");
      await until(`document.querySelector(".hold-menu [role=alert]")?.textContent.trim() === ${js(WORDS.saveFailed)}`, "the saveFailed words");
      assert.ok(await site.evaluate<boolean>(`!!(${mineRow("Porch Set")})`), "Porch Set stays in Mine");
      assert.ok(await ownStored("Porch Set"), "and stays stored");
    } finally {
      await tidy();
    }
  });

  await check("shared row has Live only", async () => {
    try {
      await sharedArrives("Terry Set");
      await sharedArrives("Sunday Set");
      // Terry's setlist and Sam's own band row alike: Shared with me is read-only, so no Edit and no Delete.
      for (const name of ["Terry Set", "Sunday Set"]) {
        await openMenu(sharedRow(name), name);
        assert.deepEqual(await menuItems(), ["Live"], `${name} under Shared with me offers Live only`);
        await key("Escape", 27);
        await expectFocus(sharedRow(name), `focus is back on ${name}'s row`);
      }
      await openMenu(sharedRow("Terry Set"), "Terry Set", "mouse");
      await pick("Live");
      await until(`[...document.querySelectorAll("[role=dialog] button")].some((b) => b.textContent.trim() === "Play Solo")`, "the Live sheet");
      await app.click("Play Solo");
      await until(`location.hash === ${js(`#/live/band/${terryBand}/${terrySet}/0`)}`, "Live from Shared with me");
    } finally {
      await tidy();
    }
  });

  await check("signed in, a built-in setlist has no Delete", async () => {
    try {
      await openMenu(mineRow("Worship Set"), "Worship Set");
      const items = await menuItems();
      assert.ok(!items.includes("Delete setlist"), `no Delete on a built-in setlist (${js(items)})`);
      assert.deepEqual(items.slice(0, 2), ["Edit", "Live"]);
    } finally {
      await tidy();
    }
  });

  await check("hold Delete leaves the bandmate's phone", async () => {
    try {
      await sharedArrives("Friday Set");
      await openMenu(mineRow("Friday Set"), "Friday Set");
      assert.deepEqual(await menuItems(), ["Edit", "Live", "Show code", "Stop sharing", "Delete setlist"], "a shared setlist's menu");
      await pick("Delete setlist");
      assert.equal(
        await site.evaluate<string>(`document.querySelector(".hold-menu-ask").textContent`),
        WORDS.deleteAsk + WORDS.stopsPorch,
        "the builder's words, with the band",
      );
      await pick("Yes, delete");
      assert.equal(await site.evaluate<boolean>(`!!(${mineRow("Friday Set")})`), false, "Friday Set leaves Mine at once");
      assert.equal(await ownStored("Friday Set"), false, "and leaves the phone's storage");
      assert.equal(await menuCount(), 0, "the menu closed");
      await until(
        `document.activeElement?.classList.contains("setlists-new-btn") && document.activeElement.textContent.trim() === "+ New setlist"`,
        "focus on + New setlist",
        3000,
      );
      await waitFor("Friday Set to leave Terry's phone", async () => !(await terrySees("Friday Set")));
    } finally {
      await tidy();
    }
  });

  await check("Delete offline leaves this phone at once; the follow unshares it on reconnect", async () => {
    try {
      await openSetlists();
      await offline(true);
      await openMenu(mineRow("Saturday Set"), "Saturday Set");
      await pick("Delete setlist");
      await pick("Yes, delete");
      assert.equal(await site.evaluate<boolean>(`!!(${mineRow("Saturday Set")})`), false, "Saturday Set leaves Mine at once, offline");
      assert.equal(await ownStored("Saturday Set"), false, "and leaves the phone's storage");
      await settle(2500);
      assert.ok(await terrySees("Saturday Set"), "with no signal the band still holds it");
      await offline(false);
      await waitFor("Saturday Set to leave Terry's phone after reconnect", async () => !(await terrySees("Saturday Set")));
      assert.equal(await ownStored("Saturday Set"), false, "it does not come back");
    } finally {
      await tidy();
    }
  });

  const unshares = () => site.evaluate<number>(`window.__unshares`);
  const stopSunday = async () => {
    await openMenu(mineRow("Sunday Set"), "Sunday Set");
    assert.ok((await menuItems()).includes("Stop sharing"), "Sunday Set offers Stop sharing");
    await pick("Stop sharing");
    assert.equal(await site.evaluate<string>(`document.querySelector(".hold-menu-ask").textContent`), "Stop sharing Sunday Set with Porch Band?");
  };
  const yesButton = `[...document.querySelectorAll(".hold-menu .hold-menu-action")][0]`;
  const problemIs = (words: string) =>
    until(`document.querySelector(".hold-menu [role=alert]")?.textContent.trim() === ${js(words)}`, `the words ${js(words)}`, READ_TIMEOUT_MS + 5000);

  await check("Stop sharing offline: plain words, Try again, still shared, one request per retry", async () => {
    try {
      await sharedArrives("Sunday Set");
      await stopSunday();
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
      assert.ok(await terrySees("Sunday Set"), "Sunday Set is still shared");
      assert.ok((await menuText()).includes("Stop sharing Sunday Set"), "the question stays up for another try");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing with no answer: plain words after the read timeout, still shared", async () => {
    try {
      await stopSunday();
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
      assert.ok(await terrySees("Sunday Set"), "Sunday Set is still shared");
    } finally {
      await tidy();
    }
  });

  await check("Stop sharing refused: plain words, Try again, still shared", async () => {
    try {
      await stopSunday();
      const before = await unshares();
      await site.evaluate(`window.__unshareMode = "refuse"`);
      await tap(yesButton, "Yes, stop");
      await problemIs(WORDS.stopNotYours);
      assert.equal((await unshares()) - before, 1, "one request");
      await tap(yesButton, "Try again");
      await problemIs(WORDS.stopNotYours);
      assert.equal((await unshares()) - before, 2, "one more request for the retry");
      assert.ok(await terrySees("Sunday Set"), "Sunday Set is still shared");
      assert.ok(await site.evaluate<boolean>(`!!(${mineRow("Sunday Set")})`), "and still in Mine");
    } finally {
      await tidy();
    }
  });

  // Deep verify at 0728408 (check:import-setlist): a screen's timed request goes through read() in src/within.ts, which
  // lets go of the request when it gives up. A bare within(api(...)) leaves it open, so a stop the player was told failed
  // could still land later.
  await check("Stop sharing that gets no answer lets go of its request when it gives up", async () => {
    try {
      await sharedArrives("Sunday Set");
      await stopSunday();
      const before = await unshares();
      await site.evaluate(`(() => {
        window.__letGo = "not sent";
        const prev = window.fetch;
        window.__fetchBeforeLetGo = prev;
        window.fetch = (input, init) => {
          const url = String(input && input.url ? input.url : input);
          if (!url.includes("/api/bands/library/unshare-setlist")) return prev(input, init);
          window.__unshares += 1;
          const signal = init && init.signal;
          window.__letGo = signal ? "held" : "no way to let go";
          return new Promise((_, fail) => signal && signal.addEventListener("abort", () => { window.__letGo = "let go"; fail(new DOMException("stopped", "AbortError")); }));
        };
      })()`);
      const started = Date.now();
      await tap(yesButton, "Yes, stop");
      await problemIs(WORDS.stopOffline);
      const waited = Date.now() - started;
      assert.ok(waited >= READ_TIMEOUT_MS - 1000, `it waits out READ_TIMEOUT_MS before saying so (${waited} ms)`);
      assert.equal(await site.evaluate<string>(`window.__letGo`), "let go", "the stalled request is let go when the menu gives up");
      assert.equal((await unshares()) - before, 1, "one request");
      assert.equal(await site.evaluate<string>(`${yesButton}.textContent.trim()`), "Try again");
      assert.ok(await terrySees("Sunday Set"), "Sunday Set is still shared");
    } finally {
      await site.evaluate(
        `(() => { if (window.__fetchBeforeLetGo) { window.fetch = window.__fetchBeforeLetGo; delete window.__fetchBeforeLetGo; } })()`,
      );
      await tidy();
    }
  });

  await check("Stop sharing lands: the band loses it, the menu closes, Mine keeps it", async () => {
    try {
      await stopSunday();
      const before = await unshares();
      await tap(yesButton, "Yes, stop");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the menu to close", 10000);
      assert.equal((await unshares()) - before, 1, "one request");
      await expectFocus(mineRow("Sunday Set"), "focus is back on the row");
      assert.equal(await terrySees("Sunday Set"), false, "Terry no longer has Sunday Set");
      assert.ok(await ownStored("Sunday Set"), "Sunday Set stays in Mine");
      await waitFor("Stop sharing to leave Sunday Set's menu", async () => {
        await openMenu(mineRow("Sunday Set"), "Sunday Set");
        const items = await menuItems();
        await key("Escape", 27);
        return !items.includes("Stop sharing");
      });
    } finally {
      await tidy();
    }
  });

  await check("signed in, a friend's saved link under Shared with me: Live opens it, and with no songs Live is off", async () => {
    try {
      // Two saved links from Dana; the server never shared these copy ids, so it answers them unknown and the phone keeps them.
      const picksId = await site.evaluate<number>(`(() => {
        const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") ?? "{}");
        lib.setlists ??= [];
        const id = Math.max(900, ...lib.setlists.map((s) => s.id)) + 1;
        const from = { name: "Dana" };
        lib.setlists.push({ id, name: "Dana Picks", songIds: [1, 2], copy: { id: "copy-dana-picks-in", canSendOn: true, from, link: true } });
        lib.setlists.push({ id: id + 1, name: "Dana Empty", songIds: [], copy: { id: "copy-dana-empty-in", canSendOn: true, from, link: true } });
        localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
        return id;
      })()`);
      await site.send("Page.reload");
      await app.library();
      await openSetlists();
      await until(`!!(${sharedRow("Dana Picks")}) && !!(${sharedRow("Dana Empty")})`, "Dana's saved links under Shared with me");
      assert.match(
        await site.evaluate<string>(`${sharedRow("Dana Picks")}.getAttribute("aria-label")`),
        /2 songs, From Dana$/,
        "Dana Picks reads From Dana",
      );
      await openMenu(sharedRow("Dana Picks"), "Dana Picks under Shared with me");
      assert.deepEqual(await menuItems(), ["Live"], "a friend's row under Shared with me offers Live only");
      await pick("Live");
      await until(`location.hash === ${js(`#/live/${picksId}/0`)}`, "Live from Dana's row under Shared with me");
      await tidy();
      await openMenu(sharedRow("Dana Empty"), "Dana Empty under Shared with me");
      assert.deepEqual(await menuItems(), ["Live"], "the empty one offers Live only");
      assert.equal(await site.evaluate<boolean>(`${menuButton("Live")}.disabled`), true, "with no songs, Live is off");
      const spot = await at(menuButton("Live"), "the off Live", false);
      await tapAt(spot.x, spot.y);
      await settle(300);
      assert.equal(await site.evaluate<string>("location.hash"), "#/setlists", "the off Live goes nowhere");
      await key("Escape", 27);
      assert.equal(await menuCount(), 0, "Escape closes the menu");
    } finally {
      await tidy();
    }
  });

  await check("screens: 360-1280 px, light and dark, touch and mouse: 48 px choices, 44 px named rows, menu on screen", async () => {
    try {
      for (const width of [360, 390, 768, 1024, 1280])
        for (const look of ["day", "stage"] as const)
          for (const how of ["touch", "mouse"] as const) {
            const where = `${width} px ${look} ${how}`;
            await size(width);
            await theme(look);
            await openSetlists();
            const row = await at(mineRow("Porch Set"), `Porch Set at ${where}`);
            assert.ok(row.w >= 44 && row.h >= 44 && row.name === "Porch Set", `the Mine row is a 44 px named hit box at ${where} (${js(row)})`);
            const shared = await at(sharedRow("Terry Set"), `Terry Set at ${where}`);
            assert.ok(
              shared.w >= 44 && shared.h >= 44 && shared.name.startsWith("Terry Set"),
              `the Shared with me row is a 44 px named hit box at ${where}`,
            );
            await openMenu(mineRow("Porch Set"), `Porch Set at ${where}`, how);
            await settle(150);
            const seen = await site.evaluate<{
              items: { name: string; h: number; w: number }[];
              menu: Box;
              vw: number;
              vh: number;
              bg: string;
              text: string;
            }>(`(() => {
              const menu = document.querySelector(".hold-menu");
              const r = menu.getBoundingClientRect();
              const items = [...menu.querySelectorAll("[role=menuitem]")].map((b) => ({ name: b.textContent.trim(), h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }));
              return { items, menu: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, vw: innerWidth, vh: innerHeight, bg: getComputedStyle(menu).backgroundColor, text: getComputedStyle(menu.querySelector("[role=menuitem]")).color };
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
            if (width === 390 || width === 1024) await shot(`hold-menu-${width}-${look}-${how}`);
            await key("Escape", 27);
            assert.equal(await menuCount(), 0, `Escape closes it at ${where}`);
            if (width !== 360 && width !== 1280) continue;
            // The Shared with me row's menu, at the narrowest and widest screens.
            await openMenu(sharedRow("Terry Set"), `Terry Set at ${where}`, how);
            await settle(150);
            const other = await site.evaluate<{ items: { name: string; h: number; w: number }[]; menu: Box; vw: number; vh: number }>(`(() => {
              const menu = document.querySelector(".hold-menu");
              const r = menu.getBoundingClientRect();
              const items = [...menu.querySelectorAll("[role=menuitem]")].map((b) => ({ name: b.textContent.trim(), h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }));
              return { items, menu: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, vw: innerWidth, vh: innerHeight };
            })()`);
            assert.ok(
              other.items.length === 1 && other.items[0].name === "Live" && other.items[0].h >= 48 && other.items[0].w >= 44,
              `the Shared with me menu has one 48 px Live at ${where} (${js(other.items)})`,
            );
            assert.ok(
              other.menu.left >= 0 && other.menu.right <= other.vw && other.menu.top >= 0 && other.menu.bottom <= other.vh,
              `the Shared with me menu is on screen at ${where} (${js(other)})`,
            );
            await key("Escape", 27);
            assert.equal(await menuCount(), 0, `Escape closes the Shared with me menu at ${where}`);
          }
      // Day and stage paint the menu differently.
      const colours: string[] = [];
      for (const look of ["day", "stage"] as const) {
        await theme(look);
        await openMenu(mineRow("Porch Set"), `Porch Set ${look}`);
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

console.log(failed ? `check:hold-setlists: ${failed} failed` : "check:hold-setlists: all passed");
process.exit(failed ? 1 : 0);
