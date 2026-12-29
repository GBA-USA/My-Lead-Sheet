import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { BAND_MESSAGES as MESSAGES } from "../src/bands-model.ts";
import { bandMenuHref } from "../src/route.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Members rows: a ⋮ per row that opens the hold menu, no inline links, and the creator's Invite button (PLAN.md 3.4).
 * SHOTS=<folder> also saves the screenshots.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const LONG = "Terrance Featherstonehaugh Bass";
const WIDTHS = [360, 390, 768, 884, 1024, 1280];
const SHOTS = process.env.SHOTS;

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

await check("unit which rows get a ⋮", async () => {
  const result = await build({
    stdin: { contents: `export { memberActions } from "./src/band-page.tsx";`, resolveDir: root, loader: "tsx" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "import.meta.env": "{}" },
    logLevel: "silent",
  });
  const out = join(mkdtempSync(join(tmpdir(), "check-band-members-menu-")), "actions.mjs");
  writeFileSync(out, result.outputFiles[0].text);
  const { memberActions } = (await import(pathToFileURL(out).href)) as {
    memberActions: (isAdmin: boolean, mine: boolean, role: "admin" | "member") => string[];
  };
  assert.equal(typeof memberActions, "function", "memberActions is not exported");
  for (const role of ["admin", "member"] as const) {
    assert.deepEqual(memberActions(true, true, role), [], "an admin's own row has no ⋮");
    assert.deepEqual(memberActions(false, true, role), [], "a member's own row has no ⋮");
    assert.deepEqual(memberActions(false, false, role), ["message"], "a member gets Message only");
  }
  assert.deepEqual(memberActions(true, false, "member"), ["message", "make-admin", "remove"]);
  assert.deepEqual(memberActions(true, false, "admin"), ["message", "remove-admin", "remove"]);
});

let apiBase = "";
const site = await openSite(root, "check-band-members-menu", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const main = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = main.base;

try {
  const app = await appPage(site);
  const evaluate = <T>(expression: string) => site.evaluate<T>(expression);
  const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
  const frame = () => evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  const width = async (px: number) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width: px, height: 780, deviceScaleFactor: 1, mobile: px < 768 });
    await frame();
  };
  const theme = async (look: string) => {
    await evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
    await frame();
  };
  const appCall = async (path: string, body: object) => {
    const reply = await evaluate<{ status: number; body: Record<string, unknown> }>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
    assert.equal(reply.status, 200, `${path} ${js(reply.body)}`);
    return reply.body;
  };
  type Player = Awaited<ReturnType<typeof passwordPlayer>>;
  const ok = async (player: Player, path: string, body: object) => {
    const reply = await player.call(path, body);
    assert.equal(reply.status, 200, `${path} ${js(reply.body)}`);
    return reply.body as Record<string, unknown>;
  };

  const ROW = (name: string) => `[...document.querySelectorAll(".bands-members > li")].find((li) => li.querySelector("span").firstChild.textContent === ${js(name)})`;
  const DOTS = (name: string) => `${ROW(name)}?.querySelector("button[aria-label=${js(`Actions for ${name}`).replaceAll('"', "'")}]")`;
  const MENU = `document.querySelector(".bands-members .hold-menu")`;
  const menu = () => evaluate<string[]>(`[...(${MENU}?.querySelectorAll("button") ?? [])].map((b) => b.textContent.trim())`);
  const pick = async (label: string) => {
    await until(`[...(${MENU}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === ${js(label)})`, `${label} in the menu`);
    await evaluate(`[...${MENU}.querySelectorAll("button")].find((b) => b.textContent.trim() === ${js(label)}).click()`);
    await settle(80);
  };
  const open = async (name: string) => {
    await until(`!!(${DOTS(name)})`, `a ⋮ for ${name}`, 3000);
    await evaluate(`${DOTS(name)}.click()`);
    await until(`!!(${ROW(name)}).querySelector(".hold-menu")`, `${name}'s menu`);
  };
  const key = async (name: "Tab" | "Escape" | "Enter") => {
    const code = name === "Tab" ? 9 : name === "Escape" ? 27 : 13;
    const text = name === "Enter" ? { text: "\r", unmodifiedText: "\r" } : {};
    await site.send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code, ...text });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
    await settle(80);
  };
  const escape = async () => {
    if (await evaluate<boolean>(`!!${MENU}`)) await key("Escape");
    await until(`!${MENU}`, "the menu closed");
  };
  const hold = async (expression: string) => {
    const at = await evaluate<{ x: number; y: number }>(
      `(() => { const el = ${expression}; el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + Math.min(20, r.width / 2), y: r.top + r.height / 2 }; })()`,
    );
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...at });
    await settle(800);
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...at });
    await settle(150);
  };
  const INLINE = `[...document.querySelectorAll(".bands-members button, .bands-members a")].filter((el) => !el.closest(".hold-menu") && /message|admin|remove|keep|yes/i.test(el.textContent)).map((el) => el.textContent.trim())`;
  const INVITE = `[...document.querySelectorAll(".band-page a")].find((a) => a.textContent.trim() === "Invite")`;
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    const { data } = (await site.send("Page.captureScreenshot", {})) as { data: string };
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, "base64"));
  };

  await width(390);
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall", 20000);
  await app.signUp("Pat Keys");
  await until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Pat signed in", 15000);
  const me = await evaluate<string>(`localStorage.getItem("leadSheetsSignedIn")`);

  const host = await passwordPlayer(main.base, origin, "Harper Host", "harperbmm");
  const terry = await passwordPlayer(main.base, origin, LONG, "terrybmm");
  const sam = await passwordPlayer(main.base, origin, "Sam Other", "sambmm");
  const bandId = (await appCall("/api/bands/create", { name: "Porch Lights" })).bandId as string;
  const code = (await appCall("/api/codes", { kind: "band", bandId })).code as string;
  await ok(terry, "/api/bands/join", { code });
  await ok(sam, "/api/bands/join", { code });
  await appCall("/api/bands/make-admin", { bandId, userId: sam.userId });
  const hostBand = (await ok(host, "/api/bands/create", { name: "Host Lights" })).bandId as string;
  const hostCode = (await ok(host, "/api/codes", { kind: "band", bandId: hostBand })).code as string;
  await ok(terry, "/api/bands/join", { code: hostCode });
  await appCall("/api/bands/join", { code: hostCode });

  const members = async (band: string) => {
    await evaluate(`location.hash = "#/songs"`);
    await settle(150);
    await evaluate(`location.hash = ${js(bandMenuHref(band, "members"))}`);
    await until(`document.querySelectorAll(".bands-members > li").length >= 3`, "the Members list", 15000);
    await settle(200);
  };
  await members(bandId);

  await check("row-menu", async () => {
    for (const name of [LONG, "Sam Other"]) {
      const seen = await evaluate<{ w: number; h: number; gap: number } | null>(
        `(() => { const b = ${DOTS(name)}; if (!b) return null; const r = b.getBoundingClientRect(); return { w: r.width, h: r.height, gap: b.closest("li").getBoundingClientRect().right - r.right }; })()`,
      );
      assert.ok(seen, `no ⋮ for ${name}`);
      assert.ok(seen.w >= 44 && seen.h >= 44, `⋮ is ${seen.w}×${seen.h}`);
      assert.ok(seen.gap >= 0 && seen.gap <= 24, `⋮ sits at the right of the row (${seen.gap}px in)`);
    }
    await open(LONG);
    assert.deepEqual(await menu(), ["Message", "Make admin", "Remove from band"]);
    await evaluate(`${DOTS(LONG)}.click()`);
    await until(`!${MENU}`, "a second tap on the ⋮ closes the menu");
    await open("Sam Other");
    assert.deepEqual(await menu(), ["Message", "Remove admin", "Remove from band"]);
    await escape();
    assert.equal(await evaluate<boolean>(`!!(${ROW("Pat Keys")}).querySelector("button")`), false, "no control on your own row");
  });

  await check("no-inline", async () => {
    assert.deepEqual(await evaluate<string[]>(INLINE), [], "closed");
    await open(LONG);
    assert.deepEqual(await evaluate<string[]>(INLINE), [], "menu open");
    await pick("Remove from band");
    assert.deepEqual(await evaluate<string[]>(INLINE), [], "asking");
    await escape();
  });

  await check("invite-button", async () => {
    const seen = await evaluate<{ href: string; above: boolean; h: number; off: number } | null>(
      `(() => { const a = ${INVITE}; if (!a) return null; const r = a.getBoundingClientRect(); const range = document.createRange(); range.selectNodeContents(a); const t = range.getBoundingClientRect(); return { off: Math.abs(t.top + t.bottom - r.top - r.bottom) / 2, href: a.getAttribute("href"), above: r.bottom <= document.querySelector(".bands-members").getBoundingClientRect().top + 0.5, h: r.height }; })()`,
    );
    assert.ok(seen, "the creator sees no Invite");
    assert.equal(seen.href, bandMenuHref(bandId, "invite"));
    assert.ok(seen.above, "Invite is at the top of the list");
    assert.ok(seen.h >= 44, `Invite is ${seen.h}px tall`);
    assert.ok(seen.off <= 2, `the word Invite sits ${seen.off}px off the middle of its button`);
  });

  await check("invite-same-sheet", async () => {
    const landed = async (how: string) => {
      await until(`!!document.querySelector(".band-invite-sheet")`, `${how}: the Invite sheet`);
      assert.equal(await evaluate<string>("location.hash"), bandMenuHref(bandId, "invite"), how);
      assert.equal(await evaluate<number>(`document.querySelectorAll(".band-invite-sheet").length`), 1, how);
      await evaluate(`document.querySelector(".band-invite-sheet [aria-label=Close]").click()`);
      await until(`!document.querySelector(".band-invite-sheet") && !!document.querySelector(".bands-members")`, `${how}: closing returns to Members`);
      await settle(150);
      assert.equal(await evaluate<string>("location.hash"), bandMenuHref(bandId, "members"), `${how}: after close`);
    };
    assert.ok(await evaluate<boolean>(`!!(${INVITE})`), "no Invite button");
    await evaluate(`${INVITE}.click()`);
    await landed("the button");
    const HEADER = `document.querySelector('.shell-header [aria-label="Band menu"]')`;
    await evaluate(`${HEADER}.click()`);
    const ITEM = `[...${HEADER}.parentElement.querySelectorAll("[role=menu] a")].find((a) => a.textContent.trim() === "Invite")`;
    await until(`!!(${ITEM})`, "the header's Invite row");
    await evaluate(`${ITEM}.click()`);
    await landed("the header menu");
  });

  await check("keyboard", async () => {
    await evaluate(`(${INVITE} ?? document.body).focus()`);
    const onDots = `document.activeElement === (${DOTS(LONG)})`;
    for (let i = 0; i < 12 && !(await evaluate<boolean>(onDots)); i += 1) await key("Tab");
    assert.ok(await evaluate<boolean>(onDots), "Tab never reached the ⋮");
    await key("Enter");
    await until(`!!${MENU}`, "Enter opens the menu");
    await key("Escape");
    await until(`!${MENU}`, "Escape closes it");
    assert.ok(await evaluate<boolean>(onDots), "focus did not return to the ⋮");
  });

  await check("hold-still-works", async () => {
    await hold(`(${ROW(LONG)}).querySelector("span")`);
    assert.deepEqual(await menu(), ["Message", "Make admin", "Remove from band"], "a hold on the row");
    await escape();
    assert.ok(await evaluate<boolean>(`document.activeElement === (${ROW(LONG)})`), "after a hold, focus returns to the row");
    await hold(DOTS(LONG));
    assert.equal(await evaluate<number>(`document.querySelectorAll(".hold-menu").length`), 1, "a hold on the ⋮ leaves one menu open");
    await escape();
  });

  await check("widths", async () => {
    for (const px of WIDTHS) {
      await width(px);
      for (const look of ["day", "stage"]) {
        await theme(look);
        const seen = await evaluate<{ overflow: boolean; w: number; h: number; clear: boolean; inside: boolean } | null>(
          `(() => { const li = ${ROW(LONG)}; const b = ${DOTS(LONG)}; if (!b) return null; const name = li.querySelector("span").getBoundingClientRect(); const r = b.getBoundingClientRect(); return { overflow: document.documentElement.scrollWidth > innerWidth + 0.5, w: r.width, h: r.height, clear: name.right <= r.left + 0.5, inside: r.right <= li.getBoundingClientRect().right + 0.5 }; })()`,
        );
        assert.ok(seen, `${px}px ${look}: no ⋮`);
        assert.equal(seen.overflow, false, `${px}px ${look}: scrolls sideways`);
        assert.ok(seen.w >= 44 && seen.h >= 44, `${px}px ${look}: ⋮ is ${seen.w}×${seen.h}`);
        assert.ok(seen.clear && seen.inside, `${px}px ${look}: the name runs under the ⋮`);
        if (px === 390 || px === 1280) {
          await shot(`${px}-${look}-closed`);
          await open(LONG);
          assert.equal(await evaluate<boolean>(`document.documentElement.scrollWidth > innerWidth + 0.5`), false, `${px}px ${look}: the open menu scrolls sideways`);
          await shot(`${px}-${look}-open`);
          await escape();
        }
      }
    }
    await width(390);
    await theme("day");
  });

  await check("confirm-steps (a reply that never comes)", async () => {
    await evaluate(
      `window.__fetch = window.fetch; window.__sent = []; window.fetch = (u, o) => String(u).includes("/api/bands/make-admin") ? (window.__sent.push(String(u)), new Promise(() => {})) : window.__fetch(u, o)`,
    );
    try {
      await open(LONG);
      await pick("Make admin");
      assert.deepEqual(await menu(), ["Yes, make admin", "Cancel"], "asks once inside the menu");
      assert.equal(await evaluate<number>("window.__sent.length"), 0, "nothing sent before Yes");
      await pick("Yes, make admin");
      await until(`[...(${MENU}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Try again" && !b.disabled)`, "Try again", 30000);
      assert.equal(await evaluate<number>(`document.querySelectorAll(".bands-members button:disabled").length`), 0, "a control stayed disabled");
      await escape();
    } finally {
      await evaluate(`window.fetch = window.__fetch`);
    }
  });

  await check("confirm-steps (Make admin and Remove)", async () => {
    await evaluate(
      `window.__fetch = window.fetch; window.__sent = []; window.fetch = (u, o) => { if (o?.method === "POST" && String(u).includes("/api/bands/")) window.__sent.push(String(u)); return window.__fetch(u, o); }`,
    );
    const sent = () => evaluate<string[]>(`window.__sent.map((u) => new URL(u, location.href).pathname)`);
    try {
      await open(LONG);
      await pick("Make admin");
      await pick("Yes, make admin");
      await until(`(${ROW(LONG)}).querySelector("span small")?.textContent === "Admin"`, "Terry is an admin");
      await open("Sam Other");
      await pick("Remove from band");
      assert.deepEqual(await sent(), ["/api/bands/make-admin"], "Remove asks before it sends");
      await pick("Remove from band");
      await until(`!(${ROW("Sam Other")})`, "Sam is gone");
      assert.deepEqual(await sent(), ["/api/bands/make-admin", "/api/bands/remove"]);
    } finally {
      await evaluate(`window.fetch = window.__fetch`);
    }
  });

  await members(hostBand);

  await check("member-view", async () => {
    for (const name of [LONG, "Harper Host"]) {
      await open(name);
      assert.deepEqual(await menu(), ["Message"], name);
      await escape();
    }
    assert.equal(await evaluate<boolean>(`!!(${ROW("Pat Keys")}).querySelector("button")`), false, "a ⋮ on your own row");
    assert.deepEqual(await evaluate<string[]>(INLINE), []);
    assert.equal(await evaluate<boolean>(`!!(${INVITE})`), false, "a member sees Invite");
  });

  await ok(host, "/api/bands/make-admin", { bandId: hostBand, userId: me });
  await members(hostBand);

  await check("invite-button (an admin who did not create the band)", async () => {
    await until(`document.querySelectorAll(".bands-members > li small").length >= 2`, "Pat is an admin");
    assert.equal(await evaluate<boolean>(`!!(${INVITE})`), false, "a non-creator admin sees Invite");
  });

  await check("refused-kind", async () => {
    await open(LONG);
    await pick("Remove from band");
    await ok(host, "/api/bands/remove-admin", { bandId: hostBand, userId: me });
    await pick("Remove from band");
    await until(`document.querySelector(".band-page").textContent.includes(${js(MESSAGES["not-admin"])})`, "the refusal in words");
    assert.ok(await evaluate<boolean>(`!!(${ROW(LONG)})`), "Terry is still listed");
    await open(LONG);
    assert.deepEqual(await menu(), ["Message"], "the list was read again");
    await escape();
  });

  await check("no page errors", async () => assert.deepEqual((await app.errors()).filter((e) => !/403/.test(String(e))), [], "the page logged no errors"));
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  await site.close();
  await main.worker.dispose();
}

if (failed > 0) {
  console.log(`check:band-members-menu: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-members-menu passed");
