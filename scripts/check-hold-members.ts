import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Phone, startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { bandInviteButton } from "./nav-band.ts";

/**
 * check:hold-members — the hold menu on a band's Members rows (src/band-page.tsx, src/hold-menu.tsx). A half-second
 * hold, the menu key or a right-click on another player's row opens Message, then for an admin Make admin or Remove
 * admin and Remove from band; a member sees Message only and their own row opens nothing. Remove admin and Remove from
 * band ask first. A swipe opens nothing and the lift after a hold fires nothing (EC-50). The server decides: POST
 * /api/bands/remove-admin refuses a member (403), keeps the last admin (409 last-admin), checks its ids and gives the
 * same band view when sent twice. Real Worker (Miniflare) and headless Edge/Chrome, with CDP touch for every finger case.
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
  offline: "Can't reach the server. Check your connection and try again.",
  notAdmin: "Only a band admin can do that.",
  askCreator: (name: string) => `Only ${name} can invite to this band. Ask them for the link.`,
  removeAdminAsk: (name: string) => `Remove ${name} as admin?`,
  removeAsk: (name: string) =>
    `Remove ${name} from the band? Their old invite link won't let them back in. To bring them back, reset the link under Show as QR and send the new one.`,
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

let apiBase = "";
const site = await openSite(root, "check-hold-members", () => apiBase);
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
  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = (look: "day" | "stage") => site.evaluate(`document.documentElement.dataset.theme = ${js(look)}`);

  // Page-side: count the calls a Members row can make, and on demand stall Remove admin (no answer) or refuse it.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__calls = { dm: 0, removeAdmin: 0, open: 0 }; window.__removeAdminMode = "pass"; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/chat/dm")) window.__calls.dm += 1; if (url.includes("/api/bands/open")) window.__calls.open += 1; if (url.includes("/api/bands/remove-admin")) { window.__calls.removeAdmin += 1; if (window.__removeAdminMode === "hang") { const signal = init && init.signal; window.__letGo = signal ? "held" : "no way to let go"; return new Promise((_, fail) => signal && signal.addEventListener("abort", () => { window.__letGo = "let go"; fail(new DOMException("stopped", "AbortError")); })); } if (window.__removeAdminMode === "refuse") return Promise.resolve(new Response(JSON.stringify({ error: "not-admin" }), { status: 403, headers: { "content-type": "application/json" } })); } return real(input, init); }; }`,
  });
  await site.send("Network.enable");
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders, as page expressions
  const rowOf = (name: string) =>
    `[...document.querySelectorAll(".band-page .bands-members li")].find((li) => li.firstElementChild?.firstChild?.textContent.trim() === ${js(name)})`;
  const nameOf = (name: string) => `${rowOf(name)}?.firstElementChild`;
  const rowButton = (name: string, label: string) =>
    `[...(${rowOf(name)}?.querySelectorAll("button:not(.hold-menu button)") ?? [])].find((b) => b.textContent.trim() === ${js(label)})`;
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
    if (scroll)
      assert.ok(found.top >= 0 && found.bottom <= (await site.evaluate<number>("innerHeight")), `${what} held still on screen (${js(found)})`);
    return found;
  };
  const menuItems = () => site.evaluate<string[]>(`[...document.querySelectorAll(".hold-menu [role=menuitem]")].map((b) => b.textContent.trim())`);
  const menuCount = () => site.evaluate<number>(`document.querySelectorAll(".hold-menu").length`);
  const askText = () => site.evaluate<string>(`document.querySelector(".hold-menu-ask")?.textContent ?? ""`);
  const focusedIs = (find: string) => site.evaluate<boolean>(`document.activeElement === ${find}`);
  const focusName = () =>
    site.evaluate<string>(
      `(() => { const el = document.activeElement; return el ? el.tagName + "." + el.className + " " + JSON.stringify((el.textContent ?? "").trim().slice(0, 30)) : "none"; })()`,
    );
  const expectFocus = async (find: string, what: string) => assert.ok(await focusedIs(find), `${what} (focus on ${await focusName()})`);
  const calls = () => site.evaluate<{ dm: number; removeAdmin: number; open: number }>(`({ ...window.__calls })`);
  const memberTexts = () => app.texts(".bands-members li > span:first-child");
  const actionTexts = () => app.texts(".bands-members li .friends-actions");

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
  const openMenu = async (name: string, how: "touch" | "mouse" = "touch") => {
    await hold(nameOf(name), name, how);
    await until(`document.querySelectorAll(".hold-menu").length === 1`, `the hold menu on ${name}`, 3000);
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

  // ---- boot: Sam signs up on this phone and makes Porch Band; Terry (made admin), Mike and Dana join it.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const samId = await site.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((body) => body.account.userId)`);
  assert.ok(samId, "Sam is signed in on this phone");
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");
  const ann = await passwordPlayer(base, origin, "Ann Horn", "annhorn");
  const porch = ok(await appCalls("/api/bands/create", { name: "Porch Band" }), "Sam makes Porch Band").bandId as string;
  const porchCode = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "a Porch Band code").code as string;
  for (const who of [terry, mike, dana]) ok(await who.call("/api/bands/join", { code: porchCode }), `${who.name} joins Porch Band`);
  ok(await appCalls("/api/bands/make-admin", { bandId: porch, userId: terry.userId }), "Sam makes Terry an admin");
  // Side Band is Terry's; Sam and Mike are members there.
  const side = ok(await terry.call("/api/bands/create", { name: "Side Band" }), "Terry makes Side Band").bandId as string;
  const sideCode = ok(await terry.call("/api/codes", { kind: "band", bandId: side }), "a Side Band code").code as string;
  ok(await appCalls("/api/bands/join", { code: sideCode }), "Sam joins Side Band");
  ok(await mike.call("/api/bands/join", { code: sideCode }), "Mike joins Side Band");

  type Player = { call: (path: string, body?: Loose) => Promise<Reply>; userId: string };
  /** `userId`'s role in `bandId` as `viewer` sees it from their own phone, or "out". */
  const roleIn = async (viewer: Player | "sam", bandId: string, userId: string) => {
    const reply = viewer === "sam" ? await appCalls("/api/bands/open", { bandId }) : await viewer.call("/api/bands/open", { bandId });
    const band = ok(reply, "the band view");
    return ((band.members as { userId: string; role: string }[]).find((m) => m.userId === userId)?.role ?? "out") as string;
  };

  /** The band page's Members, read fresh from the server. */
  const openMembers = async (bandId: string, rows: number) => {
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`!document.querySelector(".band-page")`, "the band page to close");
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=members`)}`);
    await until(
      `document.querySelector(".band-page")?.dataset.band === ${js(bandId)} && document.querySelectorAll(".band-page .bands-members li").length === ${rows}`,
      `Members of ${bandId}`,
      15000,
    );
  };
  /** A case's tidy-up: network on, Remove admin passes, no menu open. */
  const tidy = async () => {
    await site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await site.evaluate(`window.__removeAdminMode = "pass"`);
    for (let i = 0; i < 3 && (await menuCount()) > 0; i++) await key("Escape", 27);
  };

  // ======== server: POST /api/bands/remove-admin
  await check("member request gets 403", async () => {
    const before = await roleIn("sam", porch, terry.userId);
    assert.equal(before, "admin", "Terry is an admin to start");
    const asMember = await mike.call("/api/bands/remove-admin", { bandId: porch, userId: terry.userId });
    assert.equal(asMember.status, 403, `a member is refused (${js(asMember.body)})`);
    assert.equal(asMember.body.error, "not-admin", "as not-admin");
    const selfAsMember = await mike.call("/api/bands/remove-admin", { bandId: porch, userId: mike.userId });
    assert.equal(selfAsMember.status, 403, "a member is refused on their own row too");
    const outsider = await ann.call("/api/bands/remove-admin", { bandId: porch, userId: terry.userId });
    assert.equal(outsider.status, 403, `an outsider is refused (${js(outsider.body)})`);
    const signedOut = await new Phone(base).call("/api/bands/remove-admin", { bandId: porch, userId: terry.userId }, { origin });
    assert.equal(signedOut.status, 401, `a signed-out call is refused (${js(signedOut.body)})`);
    assert.equal(await roleIn(terry, porch, terry.userId), "admin", "Terry is still an admin");
    assert.equal(await roleIn("sam", porch, samId), "admin", "Sam is still an admin");
  });

  await check("last admin cannot be demoted", async () => {
    const solo = await terry.call("/api/bands/remove-admin", { bandId: side, userId: terry.userId });
    assert.equal(solo.status, 409, `Side Band's only admin is refused (${js(solo.body)})`);
    assert.equal(solo.body.error, "last-admin", "as last-admin");
    assert.equal(await roleIn(mike, side, terry.userId), "admin", "Terry is still Side Band's admin");
    const alone = ok(await ann.call("/api/bands/create", { name: "Ann Alone" }), "Ann makes a band of one").bandId as string;
    const lone = await ann.call("/api/bands/remove-admin", { bandId: alone, userId: ann.userId });
    assert.equal(lone.status, 409, "a band of one keeps its admin");
    assert.equal(await roleIn(ann, alone, ann.userId), "admin", "Ann is still admin");
  });

  await check("remove-admin checks its ids and is the same twice", async () => {
    const long = await appCalls("/api/bands/remove-admin", { bandId: porch, userId: "u".repeat(65) });
    assert.equal(long.status, 400, `a 65-character id is refused (${js(long.body)})`);
    const notString = await appCalls("/api/bands/remove-admin", { bandId: porch, userId: 7 });
    assert.equal(notString.status, 400, "a number id is refused");
    const badBand = await appCalls("/api/bands/remove-admin", { bandId: "band_'; DROP TABLE members; --", userId: mike.userId });
    assert.equal(badBand.status, 400, "a bad band id is refused");
    const stranger = await appCalls("/api/bands/remove-admin", { bandId: porch, userId: ann.userId });
    assert.equal(stranger.status, 404, `someone not in the band is not found (${js(stranger.body)})`);
    const quote = await appCalls("/api/bands/remove-admin", { bandId: porch, userId: "x' OR '1'='1" });
    assert.equal(quote.status, 404, "an id with quotes is just not found");
    assert.equal(await roleIn("sam", porch, terry.userId), "admin", "and no one's role moved");
    // Mike is already a member: twice is the same band view, and he stays a member.
    const first = ok(await appCalls("/api/bands/remove-admin", { bandId: porch, userId: mike.userId }), "remove-admin on a member");
    const second = ok(await appCalls("/api/bands/remove-admin", { bandId: porch, userId: mike.userId }), "the same call again");
    assert.deepEqual(second, first, "the same call twice gives the same band view");
    assert.equal((first.members as { userId: string; role: string }[]).find((m) => m.userId === mike.userId)?.role, "member");
    assert.equal(await roleIn("sam", porch, terry.userId), "admin", "Terry is untouched");
  });

  await check("only the creator mints a band code; a creator's code works while active (even if demoted) and stops when they leave", async () => {
    const duo = ok(await mike.call("/api/bands/create", { name: "Mike Duo" }), "Mike makes Mike Duo").bandId as string;
    const mikeCode = ok(await mike.call("/api/codes", { kind: "band", bandId: duo }), "Mike's code").code as string;
    ok(await dana.call("/api/bands/join", { code: mikeCode }), "Dana joins Mike Duo");
    ok(await mike.call("/api/bands/make-admin", { bandId: duo, userId: dana.userId }), "Mike makes Dana an admin");
    const danaInvite = await dana.call("/api/codes", { kind: "band", bandId: duo });
    assert.deepEqual([danaInvite.status, danaInvite.body.error], [403, "not-creator"], "non-creator admin Dana cannot mint a band code");
    ok(await dana.call("/api/bands/remove-admin", { bandId: duo, userId: mike.userId }), "Dana demotes creator Mike to member");
    assert.equal(ok(await ann.call("/api/bands/code", { code: mikeCode }), "Mike's link still works while Mike is active member").name, "Mike Duo");
    ok(await mike.call("/api/bands/leave", { bandId: duo }), "creator Mike leaves Mike Duo");
    const preview = await ann.call("/api/bands/code", { code: mikeCode });
    assert.deepEqual([preview.status, preview.body.error], [410, "code-stopped"], "Mike's link is stopped once Mike leaves");
    const join = await ann.call("/api/bands/join", { code: mikeCode });
    assert.deepEqual([join.status, join.body.error], [410, "code-stopped"], "and joining with it is refused");
    assert.equal(await roleIn(dana, duo, ann.userId), "out", "Ann is not in Mike Duo");
  });

  // ======== the screen
  await openMembers(porch, 4);

  await check("hold opens the member menu", async () => {
    try {
      const spot = await at(nameOf("Terry Bass"), "Terry's row");
      assert.ok(spot.hit, `Terry's name is the top element under the press (${js(spot)})`);
      const closedNames = await memberTexts();
      const closedActions = await actionTexts();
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
      assert.deepEqual(await menuItems(), ["Message", "Remove admin", "Remove from band"], "an admin's menu on another admin");
      assert.equal(await menuCount(), 1, "one menu");
      assert.equal(await site.evaluate<string>(`document.querySelector(".hold-menu").getAttribute("role")`), "menu");
      assert.equal(
        await site.evaluate<string>(`document.querySelector(".hold-menu").getAttribute("aria-label")`),
        "Terry Bass",
        "the menu is named for the row",
      );
      await expectFocus(menuButton("Message"), "the first choice takes focus");
      // The menu sits outside the row's name and its visible links, so what check:bands reads is unchanged.
      assert.deepEqual(await memberTexts(), closedNames, "the names read the same with the menu open");
      assert.deepEqual(await actionTexts(), closedActions, "the visible links read the same with the menu open");
      assert.equal(
        await site.evaluate<boolean>(
          `!!document.querySelector(".bands-members li > span:first-child .hold-menu, .bands-members .friends-actions .hold-menu")`,
        ),
        false,
      );
      await key("Escape", 27);
      await openMenu("Mike Keys");
      assert.deepEqual(await menuItems(), ["Message", "Make admin", "Remove from band"], "an admin's menu on a member");
    } finally {
      await tidy();
    }
  });

  await check("your own row opens no menu, and has no Remove", async () => {
    try {
      await hold(nameOf("Sam Rivera"), "Sam's own row");
      await settle(300);
      assert.equal(await menuCount(), 0, "a hold on your own row opens nothing");
      assert.equal(
        await site.evaluate<number>(`${rowOf("Sam Rivera")}.querySelectorAll("button").length`),
        0,
        "your own row has no Message and no Remove",
      );
    } finally {
      await tidy();
    }
  });

  await check("lifting after a hold does not fire Message (EC-50)", async () => {
    try {
      for (const how of ["touch", "mouse"] as const) {
        const before = await calls();
        await hold(rowButton("Mike Keys", "Message"), "Mike's Message", how, 900);
        await settle(400);
        assert.equal(await menuCount(), 1, `${how}: the hold on Message opens the row's menu`);
        assert.deepEqual(await menuItems(), ["Message", "Make admin", "Remove from band"], `${how}: no choice was taken by the lift`);
        assert.equal((await calls()).dm, before.dm, `${how}: the lift sent no Message`);
        assert.equal(await site.evaluate<string>("location.hash"), `#/band/${porch}?s=members`, `${how}: still on Members`);
        await key("Escape", 27);
        // A hold on Remove does not take its first step either.
        await hold(rowButton("Mike Keys", "Remove"), "Mike's Remove", how, 900);
        assert.equal(await menuCount(), 1, `${how}: a hold on Remove opens the menu`);
        assert.equal(await rowButtonThere("Mike Keys", "Yes, remove"), false, `${how}: the lift did not arm Remove`);
        await key("Escape", 27);
      }
    } finally {
      await tidy();
    }
  });
  async function rowButtonThere(name: string, label: string) {
    return site.evaluate<boolean>(`!!(${rowButton(name, label)})`);
  }

  await check("a 20 px drag opens nothing", async () => {
    try {
      for (const [dx, dy] of [
        [0, 20],
        [20, 0],
      ]) {
        const spot = await at(nameOf("Mike Keys"), "Mike's row");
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
      }
      const before = await calls();
      const spot = await at(rowButton("Mike Keys", "Message"), "Mike's Message");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "left", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: spot.x + 20, y: spot.y, button: "left", buttons: 1 });
      await settle(800);
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x + 20, y: spot.y, button: "left", clickCount: 1 });
      await settle(300);
      assert.equal(await menuCount(), 0, "a 20 px mouse drag opens no menu");
      assert.equal((await calls()).dm, before.dm, "and sends no Message");
    } finally {
      await tidy();
    }
  });

  await check("menu key and right-click open the menu; Escape and an outside tap close it, focus back on the row", async () => {
    try {
      await site.evaluate(`${rowButton("Mike Keys", "Message")}.focus()`);
      await key("ContextMenu", 93);
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu from the menu key", 3000);
      await key("ArrowDown", 40);
      await expectFocus(menuButton("Make admin"), "ArrowDown moves to Make admin");
      await key("End", 35);
      await expectFocus(menuButton("Remove from band"), "End moves to the last choice");
      await key("Escape", 27);
      assert.equal(await menuCount(), 0, "Escape closes the menu");
      await expectFocus(rowOf("Mike Keys"), "focus is back on the row after Escape");

      const spot = await at(nameOf("Mike Keys"), "Mike's row");
      await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: spot.x, y: spot.y, button: "right", clickCount: 1 });
      await until(`document.querySelectorAll(".hold-menu").length === 1`, "the menu from a right-click", 3000);
      const head = await at(`document.querySelector(".band-page-top h2")`, "the band's name");
      await tapAt(head.x, head.y, "touch");
      await settle(600);
      assert.equal(await menuCount(), 0, "an outside tap closes the menu");
      await expectFocus(rowOf("Mike Keys"), "focus is back on the row after an outside tap");
      // A tap on the row's own Message while its menu is open only closes the menu.
      const before = await calls();
      await openMenu("Mike Keys", "mouse");
      await tap(rowButton("Mike Keys", "Message"), "Mike's Message", "mouse");
      await settle(300);
      assert.equal(await menuCount(), 0, "a tap on the row closes its menu");
      assert.equal((await calls()).dm, before.dm, "and sends no Message");
    } finally {
      await tidy();
    }
  });

  await check("Cancel changes nothing", async () => {
    try {
      const before = await calls();
      await openMenu("Terry Bass");
      await pick("Remove admin");
      assert.equal(await askText(), WORDS.removeAdminAsk("Terry Bass"), "Remove admin asks first");
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      await expectFocus(rowOf("Terry Bass"), "focus is back on Terry's row");
      await openMenu("Dana Drums");
      await pick("Remove from band");
      assert.equal(await askText(), WORDS.removeAsk("Dana Drums"), "Remove from band asks first");
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      assert.equal((await calls()).removeAdmin, before.removeAdmin, "no request was sent");
      assert.equal(await roleIn(terry, porch, terry.userId), "admin", "Terry is still an admin");
      assert.equal(await roleIn(dana, porch, dana.userId), "member", "Dana is still in the band");
      assert.deepEqual(await memberTexts(), ["Sam RiveraAdmin", "Terry BassAdmin", "Dana Drums", "Mike Keys"], "the list is as it was");
    } finally {
      await tidy();
    }
  });

  const yesButton = `[...document.querySelectorAll(".hold-menu .hold-menu-action")][0]`;
  const problemIs = (words: string) =>
    until(`document.querySelector(".hold-menu [role=alert]")?.textContent.trim() === ${js(words)}`, `the words ${js(words)}`, READ_TIMEOUT_MS + 5000);
  const askRemoveTerry = async () => {
    await openMenu("Terry Bass");
    await pick("Remove admin");
    assert.equal(await askText(), WORDS.removeAdminAsk("Terry Bass"));
  };

  await check("offline Remove admin: plain words, Try again, role stays", async () => {
    try {
      await askRemoveTerry();
      await offline(true);
      // Two taps in one task send one request.
      await site.evaluate(`(() => { const b = ${yesButton}; b.click(); b.click(); })()`);
      await problemIs(WORDS.offline);
      assert.equal(await site.evaluate<string>(`${yesButton}.textContent.trim()`), "Try again", "the choice reads Try again");
      await tap(yesButton, "Try again");
      await problemIs(WORDS.offline);
      await offline(false);
      assert.equal(await roleIn(terry, porch, terry.userId), "admin", "Terry is still an admin");
      assert.deepEqual((await memberTexts()).slice(0, 2), ["Sam RiveraAdmin", "Terry BassAdmin"], "the list still shows Terry as admin");
    } finally {
      await tidy();
    }
  });

  await check("Remove admin with no answer: plain words after the read timeout, request let go, role stays", async () => {
    try {
      await askRemoveTerry();
      const before = await calls();
      await site.evaluate(`window.__removeAdminMode = "hang"`);
      const started = Date.now();
      await tap(yesButton, "Remove admin");
      await problemIs(WORDS.offline);
      const waited = Date.now() - started;
      assert.ok(waited >= READ_TIMEOUT_MS - 1000, `it waits out READ_TIMEOUT_MS before saying so (${waited} ms)`);
      assert.equal(await site.evaluate<string>(`window.__letGo`), "let go", "the stalled request is let go");
      assert.equal((await calls()).removeAdmin - before.removeAdmin, 1, "one request");
      assert.equal(await roleIn(terry, porch, terry.userId), "admin", "Terry is still an admin");
    } finally {
      await tidy();
    }
  });

  await check("refused Remove admin: plain words, role stays", async () => {
    try {
      await askRemoveTerry();
      const before = await calls();
      await site.evaluate(`window.__removeAdminMode = "refuse"`);
      await tap(yesButton, "Remove admin");
      await until(
        `(document.querySelector(".band-page > .account-error")?.textContent ?? "").trim() === ${js(WORDS.notAdmin)}`,
        "the words on the page",
        10000,
      );
      assert.equal(await menuCount(), 0, "a refusal Try again can't fix closes the menu");
      await until(`window.__calls.open > ${before.open}`, "the band read again", 10000);
      assert.equal(await roleIn(terry, porch, terry.userId), "admin", "Terry is still an admin");
      assert.deepEqual((await memberTexts()).slice(0, 2), ["Sam RiveraAdmin", "Terry BassAdmin"], "the list still shows Terry as admin");
    } finally {
      await tidy();
    }
  });

  await check("Remove admin makes them a member on both phones", async () => {
    try {
      await site.evaluate(`window.__noReload = true`);
      await askRemoveTerry();
      const before = await calls();
      await tap(yesButton, "Remove admin");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the menu to close", 10000);
      await until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Terry Bass is no longer an admin.")`, "the notice");
      assert.deepEqual(await memberTexts(), ["Sam RiveraAdmin", "Dana Drums", "Mike Keys", "Terry Bass"], "Sam's list shows Terry as a member");
      const after = await calls();
      assert.equal(after.removeAdmin - before.removeAdmin, 1, "one request");
      assert.equal(after.open, before.open, "with no reload of the band");
      assert.equal(await site.evaluate<boolean>(`window.__noReload === true`), true, "and no page reload");
      assert.equal(await roleIn(terry, porch, terry.userId), "member", "Terry's own phone sees he is a member");
      assert.equal(await roleIn("sam", porch, terry.userId), "member", "Sam's phone, from the server, agrees");
      await openMenu("Terry Bass");
      assert.deepEqual(await menuItems(), ["Message", "Make admin", "Remove from band"], "Terry's menu now offers Make admin");
    } finally {
      await tidy();
    }
  });

  await check("Make admin and Remove from band in the menu", async () => {
    try {
      await openMenu("Terry Bass");
      await pick("Make admin");
      await tap(yesButton, "Yes, make admin");
      await until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Terry Bass is now an admin.")`, "the Make admin notice");
      assert.equal(await menuCount(), 0, "the menu closed");
      assert.equal(await roleIn(terry, porch, terry.userId), "admin", "Terry is an admin again");
      await openMenu("Dana Drums");
      await pick("Remove from band");
      await tap(yesButton, "Remove from band");
      await until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Removed Dana Drums.")`, "the Remove notice", 10000);
      assert.deepEqual(await memberTexts(), ["Sam RiveraAdmin", "Terry BassAdmin", "Mike Keys"], "Dana leaves the list");
      assert.equal((await dana.call("/api/bands/open", { bandId: porch })).body.error, "not-a-member", "Dana's phone is out");
    } finally {
      await tidy();
    }
  });

  await check("Message in the menu opens the conversation", async () => {
    try {
      const before = await calls();
      await openMenu("Mike Keys");
      await pick("Message");
      await until(`location.hash.startsWith("#/messages/")`, "the conversation with Mike", 10000);
      assert.equal((await calls()).dm - before.dm, 1, "one Message");
    } finally {
      await tidy();
      await openMembers(porch, 3);
    }
  });

  // ======== two players: the band moves on while Sam's page is open
  const pageError = (words: string, what: string) =>
    until(
      `(document.querySelector(".band-page > .account-error")?.textContent ?? "").trim() === ${js(words)}`,
      `${js(words)} on the page after ${what}`,
      10000,
    );
  const pageErrorText = () => site.evaluate<string>(`(document.querySelector(".band-page > .account-error")?.textContent ?? "").trim()`);
  const notReloaded = async () => assert.equal(await site.evaluate<boolean>(`window.__noReload === true`), true, "with no page reload");
  /** Terry, on his own phone, takes Sam's admin role while Sam's page still shows Sam as admin. */
  const demoteSamElsewhere = async () => {
    await site.evaluate(`window.__noReload = true`);
    ok(await terry.call("/api/bands/remove-admin", { bandId: porch, userId: samId }), "Terry removes Sam as admin on his own phone");
    assert.ok((await memberTexts()).includes("Sam RiveraAdmin"), "Sam's open page still shows him as admin");
  };
  /** Sam's page after one refusal: the server's words, his own row without Admin, and no admin links or settings. */
  const caughtUp = async (what: string, words = WORDS.notAdmin) => {
    await pageError(words, what);
    await until(
      `[...document.querySelectorAll(".bands-members li > span:first-child")].some((s) => s.textContent.trim() === "Sam Rivera")`,
      `Sam's row without Admin after ${what}`,
      10000,
    );
    assert.deepEqual(await actionTexts(), [], `no Make admin or Remove links after ${what}`);
    assert.equal(
      await site.evaluate<boolean>(`[...document.querySelectorAll(".band-page button")].some((b) => b.textContent.trim() === "Band settings")`),
      false,
      `no Band settings after ${what}`,
    );
    assert.equal(await roleIn(mike, porch, mike.userId), "member", "Mike is still a member of the band");
    await notReloaded();
  };
  /** Porch Band's Members as many rows as the server holds, so these cases also run alone under HOLD_ONLY. */
  const openPorch = async () =>
    openMembers(porch, (ok(await appCalls("/api/bands/open", { bandId: porch }), "Porch Band").members as unknown[]).length);
  const reinstateSam = async () => {
    ok(await terry.call("/api/bands/make-admin", { bandId: porch, userId: samId }), "Terry makes Sam an admin again");
    await openPorch();
  };

  await check("demoted on another phone: a refused Make admin link brings the page up to date", async () => {
    try {
      await demoteSamElsewhere();
      await tap(rowButton("Mike Keys", "Make admin"), "Mike's Make admin");
      await tap(rowButton("Mike Keys", "Yes, make admin"), "Mike's Yes, make admin");
      await caughtUp("Make admin");
    } finally {
      await tidy();
      await reinstateSam();
    }
  });

  await check("demoted on another phone: a refused hold-menu choice closes the menu and brings the page up to date", async () => {
    try {
      await demoteSamElsewhere();
      await openMenu("Mike Keys");
      assert.deepEqual(await menuItems(), ["Message", "Make admin", "Remove from band"], "the out-of-date menu still offers admin choices");
      await pick("Remove from band");
      await tap(yesButton, "Remove from band");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the menu to close", 10000);
      await caughtUp("Remove from band");
      await openMenu("Mike Keys");
      assert.deepEqual(await menuItems(), ["Message"], "the menu now offers Message only");
    } finally {
      await tidy();
      await reinstateSam();
    }
  });

  const inviteButton = bandInviteButton("share");
  const noticeText = () => site.evaluate<string>(`document.querySelector(".bands-notice")?.textContent ?? ""`);
  /** A phone with no share sheet: Invite copies, and the copied text is kept in `__copied`. */
  const copyOnly = () =>
    site.evaluate(
      `(() => { window.__copied = null; Object.defineProperty(navigator, "share", { configurable: true, value: undefined }); Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (text) => { window.__copied = text; return Promise.resolve(); } } }); })()`,
    );
  /** A phone with a share sheet: each share's link lands in `__shared`. */
  const shareSheet = () =>
    site.evaluate(
      `(() => { window.__shared = []; Object.defineProperty(navigator, "share", { configurable: true, value: (data) => { window.__shared.push(data.url); return Promise.resolve(); } }); })()`,
    );
  const realNavigator = () => site.evaluate(`(() => { delete navigator.share; delete navigator.clipboard; })()`);

  await check("demoted on another phone: creator's Invite still copies a live link, while non-creator sees creator's-name words", async () => {
    try {
      await copyOnly();
      for (let i = 0; i < 5 && !(await noticeText()).includes("Link copied"); i++) {
        await tap(inviteButton, "Invite");
        await settle(500);
      }
      assert.ok(String(await site.evaluate("window.__copied")).startsWith(`${origin}/c/`), "while Sam is creator+admin, Invite copies the band's link");
      await demoteSamElsewhere();
      await copyOnly();
      await tap(inviteButton, "Invite");
      await until(`window.__copied !== null`, "demoted creator Sam still copies Porch Band's link", 10000);
      assert.ok(String(await site.evaluate("window.__copied")).startsWith(`${origin}/c/`), "demoted creator still copies a live link");

      // On Side Band (created by Terry), Sam is not the creator and sees Terry's name instead of copying.
      await openMembers(side, 3);
      await copyOnly();
      await tap(inviteButton, "Invite");
      await pageError(WORDS.askCreator("Terry Bass"), "Invite on Side Band");
      assert.equal(await site.evaluate("window.__copied"), null, "no link was copied on Side Band");
    } finally {
      await realNavigator();
      await tidy();
      await reinstateSam();
    }
  });

  await check("demoted on another phone: non-creator admin on Side Band shares nothing and sees creator's-name words", async () => {
    ok(await terry.call("/api/bands/make-admin", { bandId: side, userId: samId }), "Terry makes Sam admin of Side Band");
    try {
      await openMembers(side, 3);
      await shareSheet();
      await tap(inviteButton, "Invite");
      await pageError(WORDS.askCreator("Terry Bass"), "Invite on Side Band as admin");
      assert.equal(await site.evaluate<number>("window.__shared.length"), 0, "non-creator admin shares nothing");
    } finally {
      ok(await terry.call("/api/bands/remove-admin", { bandId: side, userId: samId }), "Terry demotes Sam on Side Band");
      await realNavigator();
      await tidy();
      await openPorch();
    }
  });

  await check("demoted on another phone: the creator's share sheet still opens in the Invite tap with a live link", async () => {
    try {
      await demoteSamElsewhere();
      await shareSheet();
      assert.equal(
        await site.evaluate<number>(`(() => { ${inviteButton}.click(); return window.__shared.length; })()`),
        1,
        "the share sheet opens inside the tap",
      );
      const shared = String(await site.evaluate("window.__shared[0]"));
      assert.ok(shared.startsWith(`${origin}/c/`), `Invite shares the band's link (${shared})`);
      assert.equal(ok(await ann.call("/api/bands/code", { code: shared.split("/c/")[1] ?? "" }), "the shared link after demotion").name, "Porch Band");
      await settle(500);
      assert.equal(await pageErrorText(), "", "the page shows no refusal for the demoted creator");
      await notReloaded();
    } finally {
      await realNavigator();
      await tidy();
      await reinstateSam();
    }
  });

  await check("demoted on another phone: coming back to the page shows the band as it is now", async () => {
    try {
      await demoteSamElsewhere();
      await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
      await until(
        `[...document.querySelectorAll(".bands-members li > span:first-child")].some((s) => s.textContent.trim() === "Sam Rivera")`,
        "Sam's row without Admin once the page is back in view",
        10000,
      );
      assert.deepEqual(await actionTexts(), [], "no Make admin or Remove links");
      await notReloaded();
    } finally {
      await realNavigator();
      await tidy();
      await reinstateSam();
    }
  });

  const showButton = (label: string) => `[...document.querySelectorAll(".band-page button")].find((b) => b.textContent.trim() === ${js(label)})`;
  const viewName = () => site.evaluate<string>(`document.querySelector(".band-page")?.dataset.view ?? ""`);
  /** Sam opens Show as QR and his code shows; Ann's phone opens the shown link, so its payload is a live Porch Band code. */
  const openQr = async () => {
    await tap(bandInviteButton("qr"), "Show as QR");
    await until(`!!(${showButton("Copy link")}) && !!document.querySelector(".band-page .codes-link")`, "Sam's code on Show as QR", 10000);
    const link = await site.evaluate<string>(`document.querySelector(".band-page .codes-link").textContent.trim()`);
    const code = link.split("/c/")[1] ?? "";
    assert.equal(ok(await ann.call("/api/bands/code", { code }), "the shown link while Sam is creator").name, "Porch Band");
    return code;
  };
  /** Terry demotes Sam while Show as QR is open; Sam is still Porch Band's creator so the link stays live. */
  const demoteOnQr = async (code: string) => {
    await site.evaluate(`window.__noReload = true`);
    ok(await terry.call("/api/bands/remove-admin", { bandId: porch, userId: samId }), "Terry removes Sam as admin on his own phone");
    assert.equal(ok(await ann.call("/api/bands/code", { code }), "creator's shown link stays live after demotion").name, "Porch Band");
    assert.equal(await viewName(), "invite", "Sam's Show as QR is still open");
  };

  await check("demoted on another phone: creator's Show as QR Copy link still copies the live link", async () => {
    try {
      await copyOnly();
      const code = await openQr();
      await demoteOnQr(code);
      await tap(showButton("Copy link"), "Copy link");
      await until(`window.__copied !== null`, "demoted creator copies link from Show as QR", 10000);
      assert.ok(String(await site.evaluate("window.__copied")).startsWith(`${origin}/c/`), "the copied link is live");
      assert.equal(await viewName(), "invite", "Show as QR stays open for the creator");
    } finally {
      await realNavigator();
      await tidy();
      await reinstateSam();
    }
  });

  await check("demoted on another phone: the creator's Show as QR Share link still opens in the tap and the QR stays", async () => {
    try {
      await shareSheet();
      const code = await openQr();
      await demoteOnQr(code);
      assert.equal(
        await site.evaluate<number>(`(() => { ${showButton("Share link")}.click(); return window.__shared.length; })()`),
        1,
        "the share sheet opens inside the tap",
      );
      assert.equal(String(await site.evaluate("window.__shared[0]")), `${origin}/c/${code}`, "Share link shares the shown link");
      await settle(500);
      assert.equal(await viewName(), "invite", "Show as QR stays open for the creator");
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".band-page .codes-qr")`), true, "the QR code stays on screen");
      await notReloaded();
    } finally {
      await realNavigator();
      await tidy();
      await reinstateSam();
    }
  });

  await check("demoted on another phone: non-creator Show as QR shows creator's-name words with no QR", async () => {
    try {
      await openMembers(side, 3);
      await tap(bandInviteButton("qr"), "Show as QR on Side Band");
      await until(`document.querySelector(".band-page")?.dataset.view === "invite"`, "Side Band invite view", 5000);
      assert.equal(
        await site.evaluate<string>(`(document.querySelector(".band-page .account-note")?.textContent ?? "").trim()`),
        WORDS.askCreator("Terry Bass"),
        "non-creator Show as QR shows creator's-name words",
      );
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".band-page .codes-qr")`), false, "no QR code shown");
    } finally {
      await realNavigator();
      await tidy();
      await openPorch();
    }
  });

  await check("offline: Show as QR's Copy link still copies the shown link and the view stays open", async () => {
    try {
      await openPorch();
      await copyOnly();
      await openQr();
      const link = await site.evaluate<string>(`document.querySelector(".band-page .codes-link").textContent.trim()`);
      await offline(true);
      await tap(showButton("Copy link"), "Copy link");
      await until(`window.__copied !== null`, "the shown link copied offline", 5000);
      assert.ok(String(await site.evaluate("window.__copied")).startsWith(`${origin}/c/`), "a band link was copied");
      assert.equal(await site.evaluate("window.__copied"), link, "the copied link is the one Show as QR shows");
      await until(`!!(${showButton("Copied")})`, "the button to say Copied", 5000);
      assert.equal(await viewName(), "invite", "Show as QR is still open");
      assert.equal(await pageErrorText(), "", "no error on the page");
    } finally {
      await realNavigator();
      await offline(false);
      await tidy();
      await openPorch();
    }
  });

  await check("offline: the header Invite still copies the band's link", async () => {
    try {
      await openPorch();
      await copyOnly();
      await tap(inviteButton, "Invite");
      await until(
        `(document.querySelector(".bands-notice")?.textContent ?? "").includes("Link copied") || (document.querySelector(".band-page > .account-error")?.textContent ?? "").includes("Making the link")`,
        "Invite online to copy or say it is making the link",
        10000,
      );
      if (!(await noticeText()).includes("Link copied")) {
        await tap(inviteButton, "Invite");
        await until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Link copied")`, "Invite online to copy", 10000);
      }
      const link = String(await site.evaluate("window.__copied"));
      assert.ok(link.startsWith(`${origin}/c/`), "online, Invite copies the band's link");
      await site.evaluate(`window.__copied = null`);
      await offline(true);
      await tap(inviteButton, "Invite");
      await until(`window.__copied !== null`, "the Invite link copied offline", 5000);
      assert.equal(await site.evaluate("window.__copied"), link, "offline, Invite copies the same link");
      await until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Link copied")`, "the notice to say Link copied", 5000);
      assert.equal(await viewName(), "band", "the band page stays on the band");
      assert.equal(await pageErrorText(), "", "no error on the page");
    } finally {
      await realNavigator();
      await offline(false);
      await tidy();
      await openPorch();
    }
  });

  await check("a member who already left: Remove from band says so and the row goes", async () => {
    try {
      ok(await ann.call("/api/bands/join", { code: porchCode }), "Ann joins Porch Band");
      await openPorch();
      const rows = (await memberTexts()).length;
      await site.evaluate(`window.__noReload = true`);
      await openMenu("Ann Horn");
      await pick("Remove from band");
      ok(await terry.call("/api/bands/remove", { bandId: porch, userId: ann.userId }), "Terry removes Ann on his own phone first");
      await tap(yesButton, "Remove from band");
      await until(`document.querySelectorAll(".hold-menu").length === 0`, "the menu to close", 10000);
      await pageError("That isn't in the band any more.", "Remove from band");
      await until(`document.querySelectorAll(".band-page .bands-members li").length === ${rows - 1}`, "Ann's row to go", 10000);
      assert.ok(!(await memberTexts()).includes("Ann Horn"), "Ann is off the list");
      await notReloaded();
    } finally {
      await tidy();
      await openPorch();
    }
  });

  await check("a member sees Message only", async () => {
    try {
      await openMembers(side, 3);
      assert.deepEqual(await actionTexts(), [], "a member has no admin links");
      for (const name of ["Terry Bass", "Mike Keys"]) {
        await openMenu(name);
        assert.deepEqual(await menuItems(), ["Message"], `a member's menu on ${name}`);
        await key("Escape", 27);
      }
      await hold(nameOf("Sam Rivera"), "Sam's own row");
      assert.equal(await menuCount(), 0, "and their own row opens nothing");
    } finally {
      await tidy();
      await openMembers(porch, 3);
    }
  });

  await check("screens: 360-1280 px, light and dark, touch and mouse: 44 px rows and links, 48 px choices, menu on screen", async () => {
    try {
      for (const width of [360, 390, 768, 1024, 1280])
        for (const look of ["day", "stage"] as const)
          for (const how of ["touch", "mouse"] as const) {
            const where = `${width} px ${look} ${how}`;
            await size(width);
            await theme(look);
            const row = await at(rowOf("Mike Keys"), `Mike's row at ${where}`);
            assert.ok(row.h >= 44, `Mike's row is at least 44 px tall at ${where} (${js(row)})`);
            for (const label of ["Message", "Make admin", "Remove"]) {
              const link = await at(rowButton("Mike Keys", label), `${label} at ${where}`, false);
              assert.ok(link.h >= 44 && link.w >= 44, `${label} is a 44 px hit box at ${where} (${js(link)})`);
            }
            await openMenu("Mike Keys", how);
            await settle(150);
            const seen = await site.evaluate<{
              items: { name: string; h: number; w: number }[];
              menu: Box;
              vw: number;
              vh: number;
              bg: string;
            }>(`(() => {
              const menu = document.querySelector(".hold-menu");
              const r = menu.getBoundingClientRect();
              const items = [...menu.querySelectorAll("[role=menuitem]")].map((b) => ({ name: b.textContent.trim(), h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }));
              return { items, menu: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, vw: innerWidth, vh: innerHeight, bg: getComputedStyle(menu).backgroundColor };
            })()`);
            assert.ok(
              seen.items.length === 3 && seen.items.every((item) => item.h >= 48 && item.w >= 44 && item.name),
              `48 px named choices at ${where} (${js(seen.items)})`,
            );
            assert.ok(
              seen.menu.left >= 0 && seen.menu.right <= seen.vw && seen.menu.top >= 0 && seen.menu.bottom <= seen.vh,
              `the menu is on screen at ${where} (${js(seen)})`,
            );
            assert.match(seen.bg, /^rgb\(/, `a solid surface at ${where} (${seen.bg})`);
            if (width === 390 || width === 1024) await shot(`hold-members-${width}-${look}-${how}`);
            await key("Escape", 27);
            assert.equal(await menuCount(), 0, `Escape closes it at ${where}`);
          }
      const colours: string[] = [];
      for (const look of ["day", "stage"] as const) {
        await theme(look);
        await openMenu("Mike Keys");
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
      errors.filter((line) => !/Failed to fetch|NetworkError|offline|AbortError|stopped/i.test(line)),
      [],
      "no page errors",
    );
  });
} finally {
  await site.close();
  await worker.dispose();
}

console.log(failed ? `check:hold-members: ${failed} failed` : "check:hold-members: all passed");
process.exit(failed ? 1 : 0);
