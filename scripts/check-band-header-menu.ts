import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { passwordKey } from "../src/password.ts";
import { bandMenuHref } from "../src/route.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { bandPageReady, bandSectionSelected, inviteShown } from "./nav-band.ts";

/**
 * Band page header ⋮ menu (src/band-header-menu.tsx), Wave 1 cook band-header-menu.
 *
 * Unit: which rows show as a pure function of route, role, created, and guest.
 * Live: opens, members-link, invite-same-sheet, member-no-invite, not-elsewhere, removed-member,
 * keys-and-escape, no-signal, widths (360–1280 px, day and stage).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const PASSWORD = "violet tram 42 lantern";
const LONG_NAME = "The Extraordinarily Long Named Band Crew";
const WIDTHS = [360, 390, 768, 884, 1024, 1280];
const BAND = "band_header_menu";

type Row = { label: string; href: string };
type RowsFn = (input: {
  routeName: string;
  bandId: string | null;
  role: "creator" | "admin" | "member" | null;
  created: boolean;
  guest: boolean;
}) => Row[];

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

async function loadRows(): Promise<RowsFn> {
  const file = join(root, "src/band-header-menu.tsx");
  if (!existsSync(file)) throw new Error("src/band-header-menu.tsx is missing");
  const result = await build({
    stdin: {
      contents: `export { bandHeaderRows } from "./src/band-header-menu.tsx";`,
      resolveDir: root,
      loader: "tsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
  });
  const out = join(mkdtempSync(join(tmpdir(), "check-band-header-menu-")), "rows.mjs");
  writeFileSync(out, result.outputFiles[0].text);
  const mod = (await import(pathToFileURL(out).href)) as { bandHeaderRows: RowsFn };
  if (typeof mod.bandHeaderRows !== "function") throw new Error("bandHeaderRows is not exported");
  return mod.bandHeaderRows;
}

await check("unit creator on the band route sees Members then Invite", async () => {
  const rows = await loadRows();
  assert.deepEqual(rows({ routeName: "band", bandId: BAND, role: "creator", created: true, guest: false }), [
    { label: "Members", href: bandMenuHref(BAND, "members") },
    { label: "Invite", href: bandMenuHref(BAND, "invite") },
  ]);
});

await check("unit member on the band route sees Members only", async () => {
  const rows = await loadRows();
  assert.deepEqual(rows({ routeName: "band", bandId: BAND, role: "member", created: false, guest: false }), [
    { label: "Members", href: bandMenuHref(BAND, "members") },
  ]);
  assert.deepEqual(rows({ routeName: "band", bandId: BAND, role: "admin", created: false, guest: false }), [
    { label: "Members", href: bandMenuHref(BAND, "members") },
  ]);
});

await check("unit Invite follows created, not a disabled row", async () => {
  const rows = await loadRows();
  assert.deepEqual(
    rows({ routeName: "band", bandId: BAND, role: "member", created: true, guest: false }).map((row) => row.label),
    ["Members", "Invite"],
    "created true shows Invite",
  );
  assert.deepEqual(
    rows({ routeName: "band", bandId: BAND, role: "admin", created: false, guest: false }).map((row) => row.label),
    ["Members"],
    "created false hides Invite",
  );
});

await check("unit guest, signed-out, non-member, and other routes hide every row", async () => {
  const rows = await loadRows();
  const hidden: Parameters<RowsFn>[0][] = [
    { routeName: "band", bandId: BAND, role: "creator", created: true, guest: true },
    { routeName: "band", bandId: BAND, role: null, created: true, guest: false },
    { routeName: "songs", bandId: BAND, role: "creator", created: true, guest: false },
    { routeName: "band-song", bandId: BAND, role: "creator", created: true, guest: false },
    { routeName: "bands", bandId: null, role: "creator", created: true, guest: false },
    { routeName: "room", bandId: BAND, role: "creator", created: true, guest: false },
  ];
  for (const input of hidden) assert.deepEqual(rows(input), [], js(input));
});

let apiBase = "";
const site = await openSite(root, "check-band-header-menu", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const main = await startApi({ ...vars, ACCOUNT_REQUIRED: "1" });
apiBase = main.base;

const BTN = `document.querySelector('.shell-header [aria-label="Band menu"]')`;
const MENU = `document.querySelector('.shell-header [aria-label="Band menu"]')?.parentElement?.querySelector("[role=menu]")`;
const MENU_OPEN = `!!(${MENU}) && (${MENU}).getClientRects().length > 0`;
const DOOR = `document.querySelector('.shell-header [aria-label=Settings]')`;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
  const hash = () => evaluate<string>("location.hash");
  const width = async (px: number) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width: px, height: 780, deviceScaleFactor: 2, mobile: px < 768 });
    await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = async (look: "day" | "stage") => {
    await evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
    await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const go = async (to: string, ready: string, what: string) => {
    await evaluate(`location.hash = ${js(to)}`);
    await until(ready, what, 15000);
  };
  const appCall = (path: string, body: object) =>
    evaluate<{ status: number; body: Record<string, unknown> }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const ok = (reply: { status: number; body: Record<string, unknown> }, what: string) => {
    assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
    return reply.body;
  };
  const key = async (name: "Tab" | "Escape" | "Enter" | " ") => {
    const code = name === "Tab" ? 9 : name === "Escape" ? 27 : name === "Enter" ? 13 : 32;
    const keyCode = name === " " ? "Space" : name;
    const text = name === "Enter" ? "\r" : name === " " ? " " : undefined;
    await site.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: name,
      code: keyCode,
      windowsVirtualKeyCode: code,
      ...(text ? { text, unmodifiedText: text } : {}),
    });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: keyCode, windowsVirtualKeyCode: code });
    await settle(60);
  };
  const box = (expression: string) =>
    evaluate<{ left: number; right: number; width: number; height: number } | null>(
      `(() => { const el = ${expression}; if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, width: r.width, height: r.height }; })()`,
    );
  const menuRows = () =>
    evaluate<{ text: string; href: string | null; disabled: boolean }[]>(
      `[...(${MENU}?.querySelectorAll("a, button") ?? [])].map((el) => ({ text: el.textContent.trim(), href: el.getAttribute("href"), disabled: el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true" }))`,
    );
  const openBandMenu = async () => {
    await until(`!!${BTN}`, "the Band menu button", 15000);
    if (!(await evaluate<boolean>(MENU_OPEN))) await evaluate(`${BTN}.click()`);
    await until(MENU_OPEN, "the Band menu open");
  };
  const setOffline = async (offline: boolean) => {
    await site.send("Network.emulateNetworkConditions", {
      offline,
      latency: 0,
      downloadThroughput: offline ? 0 : -1,
      uploadThroughput: offline ? 0 : -1,
    });
    await evaluate(`window.dispatchEvent(new Event(${js(offline ? "offline" : "online")}))`);
    await settle(150);
  };
  const signOutBrowser = async () => {
    await evaluate(`document.querySelector(".band-invite-sheet [aria-label=Close]")?.click()`);
    await settle(200);
    if (await evaluate<boolean>(`!!document.querySelector(".settings")`)) await app.closeMenu();
    await go("#/songs", `!!document.querySelector(".song-list") || !!document.querySelector(".account-sheet[data-step]")`, "My Songs before sign-out");
    await app.openMenu();
    await app.pick("Account");
    await until(`[...document.querySelectorAll(".account-sheet[data-step=account] button")].some((b) => b.textContent.trim() === "Sign out")`, "Sign out");
    await evaluate(`[...document.querySelectorAll(".account-sheet[data-step=account] button")].find((b) => b.textContent.trim() === "Sign out").click()`);
    await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall after sign-out", 20000);
  };
  const signInAs = async (player: { handle: string; userId: string; name: string }, to: string, ready: string) => {
    await signOutBrowser();
    const saltRes = ok(
      await evaluate<{ status: number; body: Record<string, unknown> }>(
        `fetch("/api/auth/password/salt", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ handle: player.handle }))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      ),
      `salt for ${player.name}`,
    );
    const keyBits = await passwordKey(PASSWORD, saltRes.salt as string);
    ok(
      await evaluate<{ status: number; body: Record<string, unknown> }>(
        `fetch("/api/auth/password/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ handle: player.handle, key: keyBits }))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
      ),
      `sign in ${player.name}`,
    );
    await evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(player.userId)})`);
    await evaluate(`window.__beforeReload = true; location.hash = ${js(to)}; location.reload()`);
    await until(`!window.__beforeReload && (${ready})`, `${player.name} at ${to}`, 20000);
  };

  await width(390);
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall", 20000);
  await app.signUp("Pat Keys");
  await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Pat signed in", 15000);

  const pat = await passwordPlayer(main.base, origin, "Pat Keys Host", "patbhmhost");
  const bandId = ok(await appCall("/api/bands/create", { name: "Porch Lights" }), "Pat makes Porch Lights").bandId as string;
  const code = ok(await appCall("/api/codes", { kind: "band", bandId }), "Porch Lights invite").code as string;
  const hostBand = ok(await pat.call("/api/bands/create", { name: "Host Lights" }), "host band for remove").bandId as string;
  const hostCode = ok(await pat.call("/api/codes", { kind: "band", bandId: hostBand }), "host invite").code as string;

  const terry = await passwordPlayer(main.base, origin, "Terry Bass", "terrybhm");
  ok(await terry.call("/api/bands/join", { code }), "Terry joins Porch Lights");
  ok(await terry.call("/api/bands/join", { code: hostCode }), "Terry joins Host Lights");
  const sam = await passwordPlayer(main.base, origin, "Sam Other", "sambhm");

  await go(`#/band/${bandId}`, bandPageReady(bandId), "Pat on Porch Lights");

  await check("opens", async () => {
    await until(`!!${BTN}`, "Band menu on the band page", 15000);
    assert.equal(await evaluate<string | null>(`${BTN}.getAttribute("aria-label")`), "Band menu");
    const btn = (await box(BTN))!;
    const door = (await box(DOOR))!;
    assert.ok(btn && door, "Band menu and profile door");
    assert.ok(btn.width >= 44 && btn.height >= 44, `Band menu is at least 44 px (${btn.width}×${btn.height})`);
    assert.ok(btn.right <= door.left + 0.5, `Band menu ${js(btn)} sits left of the profile door ${js(door)}`);
    await openBandMenu();
    const rows = await menuRows();
    assert.deepEqual(
      rows.map((row) => row.text),
      ["Members", "Invite"],
      `creator rows ${js(rows)}`,
    );
    assert.equal(rows[0].href, bandMenuHref(bandId, "members"));
    assert.equal(rows[1].href, bandMenuHref(bandId, "invite"));
    assert.ok(
      rows.every((row) => !row.disabled),
      "no disabled row",
    );
    await evaluate(`${BTN}.click()`);
    await until(`!(${MENU_OPEN})`, "the Band menu shut");
  });

  await check("members-link", async () => {
    await go(`#/band/${bandId}`, bandPageReady(bandId), "Porch Lights");
    await openBandMenu();
    const tapped = await evaluate<boolean>(
      `(() => { const a = ${MENU}?.querySelector(${js(`a[href="${bandMenuHref(bandId, "members")}"]`)}); a?.click(); return !!a; })()`,
    );
    assert.ok(tapped, "Members link in the header menu");
    await until(`${bandSectionSelected(bandId, "Members")} && location.hash === ${js(bandMenuHref(bandId, "members"))}`, "Members from the header menu", 10000);
    assert.equal(await hash(), bandMenuHref(bandId, "members"));
  });

  await check("invite-same-sheet", async () => {
    await go(`#/band/${bandId}`, bandPageReady(bandId), "Porch Lights");
    await evaluate(`location.hash = ${js(bandMenuHref(bandId, "invite"))}`);
    await until(inviteShown(), "Invite sheet from the address", 10000);
    const fromAddress = await evaluate<string>(`document.querySelector(".band-invite-sheet h2")?.textContent.trim() ?? ""`);
    await evaluate(`location.hash = ${js(`#/band/${bandId}`)}`);
    await until(`${bandPageReady(bandId)} && !(${inviteShown()})`, "band page after the invite address");
    await openBandMenu();
    const tapped = await evaluate<boolean>(
      `(() => { const a = ${MENU}?.querySelector(${js(`a[href="${bandMenuHref(bandId, "invite")}"]`)}); a?.click(); return !!a; })()`,
    );
    assert.ok(tapped, "Invite link in the header menu");
    await until(`${inviteShown()} && location.hash === ${js(bandMenuHref(bandId, "invite"))}`, "Invite sheet from the header menu", 10000);
    const fromMenu = await evaluate<string>(`document.querySelector(".band-invite-sheet h2")?.textContent.trim() ?? ""`);
    assert.equal(fromMenu, fromAddress, "header Invite opens the same sheet title");
    assert.equal(await evaluate<number>(`document.querySelectorAll(".band-invite-sheet").length`), 1, "one Invite sheet");
    assert.ok(fromMenu.startsWith("Invite to "), `sheet title ${js(fromMenu)}`);
    await evaluate(`document.querySelector(".band-invite-sheet [aria-label=Close]")?.click()`);
    await until(`!(${inviteShown()})`, "Invite sheet closed");
  });

  await check("member-no-invite", async () => {
    await signInAs(terry, `#/band/${bandId}`, `${bandPageReady(bandId)}`);
    await until(`!!${BTN}`, "Band menu for the member", 15000);
    await openBandMenu();
    const rows = await menuRows();
    assert.deepEqual(
      rows.map((row) => row.text),
      ["Members"],
      `member rows ${js(rows)}`,
    );
    assert.equal(rows[0].href, bandMenuHref(bandId, "members"));
    assert.ok(!rows.some((row) => /invite/i.test(row.text) || row.disabled), "no Invite row and no disabled Invite");
    await evaluate(`${BTN}.click()`);
  });

  await check("not-elsewhere", async () => {
    await go("#/songs", `!!document.querySelector(".song-list")`, "My Songs");
    assert.equal(await evaluate<boolean>(`!!${BTN}`), false, "no Band menu on My Songs");
    await go("#/bands", `!!document.querySelector(".bands-tab")`, "Bands");
    assert.equal(await evaluate<boolean>(`!!${BTN}`), false, "no Band menu on Bands");
    await go(`#/messages/${bandId}`, `!!document.querySelector(".shell-header")`, "band chat room");
    await settle(400);
    assert.equal(await evaluate<boolean>(`!!${BTN}`), false, "no Band menu on the band chat room");
    await go(`#/band/${bandId}`, bandPageReady(bandId), "back on the band page");
    await until(`!!${BTN}`, "Band menu on the band route");
    await signInAs(sam, `#/band/${bandId}`, `location.hash === "#/bands" || ${bandPageReady(bandId)} || !!document.querySelector(".bands-tab")`);
    await settle(800);
    assert.equal(await evaluate<boolean>(`!!${BTN}`), false, "a signed-in stranger sees no Band menu");
  });

  await check("removed-member", async () => {
    await signInAs(terry, `#/band/${hostBand}`, `${bandPageReady(hostBand)}`);
    await until(`!!${BTN}`, "Band menu before removal", 15000);
    ok(await pat.call("/api/bands/remove", { bandId: hostBand, userId: terry.userId }), "host removes Terry");
    await evaluate(`window.__beforeReload = true; location.hash = ${js(`#/band/${hostBand}`)}; location.reload()`);
    await until(`!window.__beforeReload && (location.hash === "#/bands" || !!document.querySelector(".bands-tab"))`, "removed member leaves the band page", 15000);
    await settle(400);
    assert.equal(await evaluate<boolean>(`!!${BTN}`), false, "removed member sees no Band menu");
  });

  await check("keys-and-escape", async () => {
    await signInAs(terry, `#/band/${bandId}`, bandPageReady(bandId));
    await until(`!!${BTN}`, "Band menu for keys", 15000);
    await evaluate(`${BTN}.focus()`);
    await key("Enter");
    await until(MENU_OPEN, "Enter opens the Band menu");
    await key("Escape");
    await until(`!(${MENU_OPEN})`, "Escape closes the Band menu");
    assert.equal(await evaluate<boolean>(`document.activeElement === ${BTN}`), true, "Escape returns focus to Band menu");
    await key(" ");
    await until(MENU_OPEN, "Space opens the Band menu");
    await key("Tab");
    const focused = await evaluate<string>(`document.activeElement?.textContent.trim() ?? ""`);
    assert.equal(focused, "Members", `Tab from the open menu lands on Members (got ${js(focused)})`);
    await key("Escape");
    await until(`!(${MENU_OPEN})`, "Escape closes after Tab");
  });

  await check("no-signal", async () => {
    await go(`#/band/${bandId}`, `${bandPageReady(bandId)} && !!${BTN}`, "band page with Band menu");
    await setOffline(true);
    await settle(300);
    assert.equal(await evaluate<boolean>(`!!${BTN}`), true, "Band menu stays with no signal");
    await openBandMenu();
    const rows = await menuRows();
    assert.deepEqual(
      rows.map((row) => row.text),
      ["Members"],
      `offline member rows ${js(rows)}`,
    );
    await evaluate(`${MENU}.querySelector("a").click()`);
    await until(`${bandSectionSelected(bandId, "Members")}`, "Members with no signal", 10000);
    await setOffline(false);
  });

  await check("widths", async () => {
    await signOutBrowser();
    await app.signUp("Pat Width");
    await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Pat Width signed in", 15000);
    const wideId = ok(await appCall("/api/bands/create", { name: LONG_NAME }), "long band for widths").bandId as string;
    await go(`#/band/${wideId}`, bandPageReady(wideId), "long band page");
    await until(`!!${BTN}`, "Band menu on the long band", 15000);
    for (const look of ["day", "stage"] as const) {
      await theme(look);
      for (const px of WIDTHS) {
        await width(px);
        await settle(80);
        const seen = await evaluate<{
          overflow: boolean;
          titleCutOk: boolean;
          btn: { width: number; height: number; left: number; right: number };
          door: { width: number; height: number; left: number };
          title: { left: number; right: number; width: number };
          menu: { right: number };
        }>(`(() => {
          const title = document.querySelector(".shell-header .shell-title");
          const btn = ${BTN};
          const door = ${DOOR};
          const menu = document.querySelector(".shell-header .nav-menu-btn");
          const tb = title.getBoundingClientRect(), bb = btn.getBoundingClientRect(), db = door.getBoundingClientRect(), mb = menu.getBoundingClientRect();
          return {
            overflow: document.documentElement.scrollWidth > innerWidth + 0.5,
            titleCutOk: tb.right <= bb.left + 0.5 && mb.right <= tb.left + 0.5 && bb.right <= db.left + 0.5,
            btn: { width: bb.width, height: bb.height, left: bb.left, right: bb.right },
            door: { width: db.width, height: db.height, left: db.left },
            title: { left: tb.left, right: tb.right, width: tb.width },
            menu: { right: mb.right },
          };
        })()`);
        assert.equal(seen.overflow, false, `${px}px ${look}: no horizontal overflow`);
        assert.ok(seen.titleCutOk, `${px}px ${look}: title shortens before Band menu or door squeeze ${js(seen)}`);
        assert.ok(seen.btn.width >= 44 && seen.btn.height >= 44, `${px}px ${look}: Band menu ${seen.btn.width}×${seen.btn.height}`);
        assert.ok(seen.door.width >= 44 && seen.door.height >= 44, `${px}px ${look}: profile door ${seen.door.width}×${seen.door.height}`);
        if (px <= 390) {
          const cut = await evaluate<boolean>(`(() => { const t = document.querySelector(".shell-header .shell-title"); return t.scrollWidth > t.clientWidth + 0.5; })()`);
          assert.ok(cut, `${px}px ${look}: the long title is cut`);
        }
      }
    }
    await width(390);
    await theme("day");
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await site.close();
  await main.worker.dispose();
}

if (failed > 0) {
  console.log(`check:band-header-menu: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-header-menu passed");
