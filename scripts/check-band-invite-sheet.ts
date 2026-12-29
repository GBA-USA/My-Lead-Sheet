import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME, SESSION_ENDED_KEY } from "../src/data-kinds.ts";
import { bandMenuHref } from "../src/route.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, readQr, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { answerMemberAsk, bandPageReady, bandSectionSelected, inviteShown, memberAsk, pickMemberAction, RESET_LINK_BUTTON } from "./nav-band.ts";

/**
 * Band invite sheet (batch bands-redesign-20261222, wave 4).
 *
 * I1  creator's sheet: title "Invite to <band>", QR (>= 200 px, black on white), four rows in order,
 *     enlarge/return QR, clipboard refusal fallback, two helper lines, no "Stop this code", no phone input.
 * I2  QR decodes (readQr) to the copied link; link origin comes from APP_ORIGIN; Copy reads "Copied".
 * I3  sms href starts sms:?&body= and decodes to exact text; mailto href decodes to exact subject and text;
 *     tested with band name "Tom & Jerry #1 🎸".
 * I4  second phone opens the copied link, signs in, joins as member, not admin.
 * I5  link end at least 9 years out; sheet says "Doesn't expire".
 * I6  Reset link asks first (Cancel keeps old link); after Yes old link says reset and sheet shows new QR.
 * I7  admin and member (and creator-left) at the address: wave 2 words and Close, no rows, no /api/codes request.
 * I8  rows off under "Making the link…" until the link exists; offline line and Try again recovers;
 *     a link already made stays usable offline.
 * I9  ×, outside tap, Escape and phone Back each close it and keep the band page as it was; focus returns.
 * I10 no Invite or Show as QR button on the band page; removeAsk points at "under Invite".
 * I11 signed-out visitor opening the link can close and carry on, or sign in and join.
 * I12 no network request leaves the phone on SMS or mail tap.
 * I13 rows >= 44 px at 344, 360, 412, 884 px; enlarged QR fits at 344 px.
 * I14 the ☰ menu Invite row (#/band/<id>?s=invite) opens the sheet for the creator (plus ?invite=1 & ?s=members&invite=1).
 * I15 a reset the server never answers: offline words and an enabled Reset link in about 15 s; if it lands late, the
 *     sheet shows the new link.
 * I16 a reset that lands but whose reply is lost: offline words, and the sheet offers the new link, never the dead one.
 * I17 the same with the new link's request stalled: the words once, with Try again, which recovers.
 * I18 cold open with the band read stalled, then failed: Loading, the words, Try again and Close; Try again recovers.
 * I19 a reset's 401 that arrives after the sheet closed and another player signed up leaves that player signed in.
 * UI  360, 390, 768, 1024, 1280 px, light (day) and dark (stage), for the sheet, enlarged QR, reset question,
 *     and non-creator's words.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Reply = { status: number; body: Record<string, any> };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.SHOTS ?? "";
const CHROME_FLAGS = process.env.MLS_CHROME_FLAGS ? process.env.MLS_CHROME_FLAGS.split(" ").filter(Boolean) : [];
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const DAY_MS = 24 * 60 * 60 * 1000;
const NINE_YEARS_MS = 9 * 365 * DAY_MS;
const OFFLINE = "Can't reach the server. Check your connection and try again.";
const SPECIAL_BAND = "Tom & Jerry #1 🎸";
const EXPECTED_ROWS = ["Show QR code", "Copy invite link", "Invite by phone number", "Invite by email"];

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

let apiBase = "";
const site = await openSite(root, "check-band-invite-sheet", () => apiBase, CHROME_FLAGS);
const origin = site.origin.replace("127.0.0.1", "localhost");
const baseVars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const main = await startApi({ ...baseVars, ACCOUNT_REQUIRED: "1" });
apiBase = main.base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      window.__codeCalls = [];
      window.__netCalls = [];
      window.__held = [];
      {
        // Rules by path (see \`rule\`) live in sessionStorage so they also hold for a page's first requests.
        const ruleFor = (url) => {
          try {
            return JSON.parse(sessionStorage.getItem("__rules") ?? "{}")[new URL(url, location.href).pathname];
          } catch {
            return undefined;
          }
        };
        const lost = () => new TypeError("Failed to fetch");
        const net = window.fetch.bind(window);
        const real = (input, init) => {
          const url = String(input && input.url ? input.url : input);
          const mode = ruleFor(url);
          if (mode === "fail") return Promise.reject(lost());
          if (mode === "lose") return net(input, init).then(() => Promise.reject(lost()));
          if (mode !== "hold") return net(input, init);
          return new Promise((resolve, reject) => {
            window.__held.push({
              path: new URL(url, location.href).pathname,
              pass: () => net(input, init).then(resolve, reject),
              lose: () => reject(lost()),
              answer: (status, body) => resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })),
            });
          });
        };
        window.__realFetch = real;
        window.fetch = (input, init) => {
          const url = String(input && input.url ? input.url : input);
          window.__netCalls.push(url);
          if (url.includes("/api/codes")) window.__codeCalls.push(url);
          return real(input, init);
        };
        const realBeacon = navigator.sendBeacon?.bind(navigator);
        if (realBeacon) {
          navigator.sendBeacon = (url, data) => {
            window.__netCalls.push(String(url));
            return realBeacon(url, data);
          };
        }
      }
    `,
  });

  const evaluate = <T>(expr: string) => site.evaluate<T>(expr);
  const until = (expr: string, what: string, ms = 8000) => app.until(expr, what, ms);
  const offline = async (on: boolean) => {
    await site.send("Network.emulateNetworkConditions", {
      offline: on,
      latency: 0,
      downloadThroughput: on ? 0 : -1,
      uploadThroughput: on ? 0 : -1,
    });
    await evaluate(`window.dispatchEvent(new Event(${js(on ? "offline" : "online")}))`);
    await settle(150);
  };
  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = async (look: "day" | "stage") => {
    await evaluate(`document.documentElement.dataset.theme = ${js(look)}`);
    await evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const shot = async (name: string) => {
    if (!SHOTS) return;
    const reply: { data: string } = await site.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64"));
  };
  const appCall = (path: string, body: object) =>
    evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const ok = (reply: Reply, what: string) => {
    assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
    return reply.body;
  };
  const key = async (name: "Escape" | "Tab") => {
    const code = name === "Escape" ? 27 : 9;
    await site.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: name, code: name, windowsVirtualKeyCode: code });
    await site.send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
    await settle(120);
  };
  const tapAt = async (x: number, y: number) => {
    await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await site.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
    await site.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
    await settle(150);
  };

  const SHEET = `document.querySelector(".band-invite-sheet")`;
  const BACKDROP = `document.querySelector(".band-invite-backdrop")`;
  const QR_BOX = `${SHEET}?.querySelector(".codes-qr")`;
  const QR_SVG = `${QR_BOX}?.querySelector("svg")`;
  const ROWS = `[...(${SHEET}?.querySelectorAll(".band-invite-row") ?? [])]`;
  const CLOSE_X = `${SHEET}?.querySelector("[aria-label=Close]")`;
  const page = (bandId: string) => `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;

  const goBand = async (bandId: string, hash = `#/band/${bandId}`) => {
    await evaluate(`location.hash = "#/songs"`);
    await until(`!!document.querySelector(".song-list")`, "My Songs");
    await evaluate(`location.hash = ${js(hash)}`);
    await until(`${bandPageReady(bandId)}`, `band page ready at ${hash}`, 15000);
  };
  const openMenuAndClickInvite = async (bandId: string) => {
    const MENU_BTN = `document.querySelector(".shell-header .nav-menu-btn")`;
    const PANEL = `document.querySelector(".nav-menu-panel")`;
    const BANDS_TOGGLE = `${PANEL}?.querySelector("[data-nav=bands]")?.parentElement?.querySelector("button[aria-expanded][aria-controls]")`;
    const BANDS_BOX = `(() => { const t = ${BANDS_TOGGLE}; const id = t?.getAttribute("aria-controls"); return id ? document.getElementById(id) : null; })()`;
    const bandToggle = `(() => { const box = ${BANDS_BOX}; if (!box) return null; const a = [...box.querySelectorAll("a[href]")].find((el) => el.getAttribute("href") === ${js(bandMenuHref(bandId, "setlists"))}); return a?.parentElement?.querySelector("button[aria-expanded][aria-controls]") ?? null; })()`;
    const inviteLink = `(() => { const t = ${bandToggle}; const id = t?.getAttribute("aria-controls"); const box = id ? document.getElementById(id) : null; return box ? [...box.querySelectorAll("a[href]")].find((el) => el.getAttribute("href") === ${js(bandMenuHref(bandId, "invite"))}) ?? null : null; })()`;
    if (!(await evaluate<boolean>(`${MENU_BTN}?.getAttribute("aria-expanded") === "true"`))) {
      await evaluate(`${MENU_BTN}.click()`);
    }
    await until(`!!${BANDS_TOGGLE}`, "Bands toggle in ☰ menu", 15000);
    if ((await evaluate<string>(`${BANDS_TOGGLE}.getAttribute("aria-expanded")`)) !== "true") {
      await evaluate(`${BANDS_TOGGLE}.click()`);
    }
    await until(`!!${bandToggle}`, "band toggle in ☰ menu", 10000);
    if ((await evaluate<string>(`${bandToggle}.getAttribute("aria-expanded")`)) !== "true") {
      await evaluate(`${bandToggle}.click()`);
    }
    await until(`!!${inviteLink}`, "Invite row in ☰ menu", 10000);
    await evaluate(`${inviteLink}.click()`);
  };
  const installCopyMock = () =>
    evaluate(`(() => {
      window.__copied = null;
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: (text) => { window.__copied = text; return Promise.resolve(); } },
      });
    })()`);
  const installCopyRefused = () =>
    evaluate(`(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
      });
    })()`);
  const restoreClipboard = () => evaluate(`delete navigator.clipboard`);

  const contrastRatio = (selector: string) =>
    evaluate<{ ratio: number; fg: string; bg: string }>(`(() => {
      const parse = (s) => {
        const m = /rgba?\\(\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)\\s*,\\s*(\\d+(?:\\.\\d+)?)(?:\\s*,\\s*(\\d+(?:\\.\\d+)?))?\\s*\\)/.exec(s);
        return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : [0, 0, 0, 0];
      };
      const lum = ([r, g, b]) => {
        const lin = [r, g, b].map((c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
      };
      const el = ${selector};
      if (!el) return { ratio: 0, fg: "missing", bg: "missing" };
      const fg = getComputedStyle(el).color;
      let bg = "rgb(255, 255, 255)";
      let cur = el;
      while (cur) {
        const c = getComputedStyle(cur).backgroundColor;
        const p = parse(c);
        if (p[3] > 0.5) { bg = c; break; }
        cur = cur.parentElement;
      }
      const l1 = lum(parse(fg)), l2 = lum(parse(bg));
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      return { ratio: Math.round(ratio * 100) / 100, fg, bg };
    })()`);

  // Boot & sign up Sam Rivera on phone 1.
  await size(390);
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall", 15000);
  await app.signUp("Sam Rivera");
  await app.library();
  const samId = (await evaluate<{ account: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`)).account.userId;

  // Peers on the server.
  const terry = await passwordPlayer(main.base, origin, "Terry Bass", "terryinvite");
  const mike = await passwordPlayer(main.base, origin, "Mike Keys", "mikeinvite");
  const dana = await passwordPlayer(main.base, origin, "Dana Drums", "danainvite");
  const pat = await passwordPlayer(main.base, origin, "Pat Vox", "patinvite");

  // Bands:
  // 1) Sam creates "Sam's Trio" (with Mike as a member, so we can check removeAsk in I10).
  const trioId = ok(await appCall("/api/bands/create", { name: "Sam's Trio" }), "Sam creates Sam's Trio").bandId as string;
  const setupCode = ok(await appCall("/api/codes", { kind: "band", bandId: trioId }), "initial Trio code").code as string;
  ok(await mike.call("/api/bands/join", { code: setupCode }), "Mike joins Sam's Trio");

  // 2) Sam creates "Tom & Jerry #1 🎸" for I3 encoding test.
  const specialId = ok(await appCall("/api/bands/create", { name: SPECIAL_BAND }), "Sam creates special band").bandId as string;

  // 3) Terry creates "Terry's Band"; Sam joins and is made admin (non-creator admin).
  const adminBandId = ok(await terry.call("/api/bands/create", { name: "Terry's Band" }), "Terry creates Terry's Band").bandId as string;
  const terryCode = ok(await terry.call("/api/codes", { kind: "band", bandId: adminBandId }), "Terry code").code as string;
  ok(await appCall("/api/bands/join", { code: terryCode }), "Sam joins Terry's Band");
  ok(await terry.call("/api/bands/make-admin", { bandId: adminBandId, userId: samId }), "Terry makes Sam admin");

  // 4) Dana creates "Dana's Band"; Sam joins as regular member.
  const memberBandId = ok(await dana.call("/api/bands/create", { name: "Dana's Band" }), "Dana creates Dana's Band").bandId as string;
  const danaCode = ok(await dana.call("/api/codes", { kind: "band", bandId: memberBandId }), "Dana code").code as string;
  ok(await appCall("/api/bands/join", { code: danaCode }), "Sam joins Dana's Band");

  // 5) Pat creates "Founder Left Band"; Sam joins as admin and Pat leaves.
  const leftBandId = ok(await pat.call("/api/bands/create", { name: "Founder Left Band" }), "Pat creates Founder Left Band").bandId as string;
  const patCode = ok(await pat.call("/api/codes", { kind: "band", bandId: leftBandId }), "Pat code").code as string;
  ok(await appCall("/api/bands/join", { code: patCode }), "Sam joins Founder Left Band");
  ok(await pat.call("/api/bands/make-admin", { bandId: leftBandId, userId: samId }), "Pat makes Sam admin");
  ok(await pat.call("/api/bands/leave", { bandId: leftBandId }), "Pat leaves Founder Left Band");

  // --------------------------------------------------------------------------
  // I14: ☰ menu Invite row (#/band/<id>?s=invite) opens the sheet for creator
  // --------------------------------------------------------------------------
  await check("I14 menu Invite row (#/band/<id>?s=invite) opens the sheet for the creator, plus ?invite=1 and ?s=members&invite=1", async () => {
    await goBand(trioId);
    await openMenuAndClickInvite(trioId);
    await until(`${inviteShown()} && !!${QR_SVG}`, "invite sheet opened via menu Invite row", 6000);
    assert.equal(await evaluate<string>("location.hash"), `#/band/${trioId}?s=invite`, "hash is #/band/<id>?s=invite");
    await evaluate(`${CLOSE_X}.click()`);
    await until(`!(${inviteShown()})`, "sheet closed after menu Invite");

    // Also ?invite=1 and ?s=members&invite=1
    await goBand(trioId, `#/band/${trioId}?invite=1`);
    await until(`${inviteShown()} && !!${QR_SVG}`, "invite sheet opened via ?invite=1", 15000);
    await evaluate(`${CLOSE_X}.click()`);
    await until(`!(${inviteShown()}) && ${bandSectionSelected(trioId, "Setlists")}`, "closed ?invite=1 back to Setlists");

    await goBand(trioId, `#/band/${trioId}?s=members&invite=1`);
    await until(`${inviteShown()} && !!${QR_SVG}`, "invite sheet opened via ?s=members&invite=1", 15000);
    await evaluate(`${CLOSE_X}.click()`);
    await until(`!(${inviteShown()}) && ${bandSectionSelected(trioId, "Members")}`, "closed ?s=members&invite=1 back to Members");
  });

  // --------------------------------------------------------------------------
  // I1: creator's sheet contents, QR >= 200 px black on white, 4 rows in order,
  //     Show QR code enlarge/return, clipboard refusal fallback, two lines
  // --------------------------------------------------------------------------
  let copiedLink = "";
  await check("I1 creator's sheet: title, QR >= 200 px black on white, four rows in order, enlarge/return, fallback, two lines, no Stop this code or phone input", async () => {
    await goBand(trioId);
    await evaluate(`location.hash = ${js(`#/band/${trioId}?s=invite`)}`);
    await until(`${inviteShown()} && !!${QR_SVG}`, "creator invite sheet with QR", 6000);

    const info = await evaluate<{
      title: string;
      rows: string[];
      text: string;
      inputs: number;
      hasStop: boolean;
      qrW: number;
      qrH: number;
      svgHtml: string;
      hintAfterMail: boolean;
      expiryAfterHint: boolean;
    }>(`(() => {
      const s = ${SHEET};
      const rows = ${ROWS};
      const qr = ${QR_BOX}.getBoundingClientRect();
      const mail = rows[3];
      const hint = [...s.querySelectorAll("p")].find((p) => p.textContent.trim() === "Nothing opened? Copy the link instead.");
      const expiry = [...s.querySelectorAll("p")].find((p) => p.textContent.trim() === "Doesn't expire. Anyone with this link can join Sam's Trio as a member after they sign in.");
      return {
        title: s.querySelector("h2")?.textContent.trim() ?? "",
        rows: rows.map((el) => el.textContent.trim()),
        text: s.textContent ?? "",
        inputs: s.querySelectorAll("input, textarea").length,
        hasStop: [...s.querySelectorAll("button")].some((b) => b.textContent.trim() === "Stop this code"),
        qrW: qr.width,
        qrH: qr.height,
        svgHtml: ${QR_BOX}.innerHTML,
        hintAfterMail: !!(mail && hint && (mail.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING)),
        expiryAfterHint: !!(hint && expiry && (hint.compareDocumentPosition(expiry) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    })()`);

    assert.equal(info.title, "Invite to Sam's Trio", "title is Invite to <band>");
    assert.deepEqual(info.rows, EXPECTED_ROWS, `four rows in exact order (${js(info.rows)})`);
    assert.ok(info.qrW >= 200 && info.qrH >= 200, `QR at least 200 px (${info.qrW}x${info.qrH})`);
    assert.ok(info.svgHtml.includes('fill="white"') && info.svgHtml.includes('fill="black"'), "QR SVG is black on white");
    assert.equal(info.inputs, 0, "no phone number or text input in sheet");
    assert.equal(info.hasStop, false, "Stop this code is gone");
    assert.equal(info.hintAfterMail, true, "'Nothing opened? Copy the link instead.' appears after rows 3 and 4");
    assert.equal(info.expiryAfterHint, true, "'Doesn't expire. Anyone with this link can join Sam's Trio as a member after they sign in.' appears after rows");

    // Check QR stays black on white in both stage (dark) and day (light) themes.
    for (const look of ["stage", "day"] as const) {
      await theme(look);
      const qrCheck = await evaluate<{ bgFill: string; darkFill: string; w: number }>(`(() => {
        const svg = ${QR_SVG};
        const rects = [...svg.querySelectorAll("rect")];
        return { bgFill: rects[0]?.getAttribute("fill") ?? "", darkFill: rects[1]?.getAttribute("fill") ?? "", w: ${QR_BOX}.getBoundingClientRect().width };
      })()`);
      assert.deepEqual([qrCheck.bgFill, qrCheck.darkFill], ["white", "black"], `QR black on white in ${look} theme`);
      assert.ok(qrCheck.w >= 200, `QR >= 200 px in ${look} theme (${qrCheck.w})`);
    }
    await theme("stage");

    // Show QR code enlarges to sheet width; second tap returns.
    const normalW = await evaluate<number>(`${QR_BOX}.getBoundingClientRect().width`);
    await evaluate(`${ROWS}[0].click()`);
    await settle(150);
    const enlargedW = await evaluate<number>(`${QR_BOX}.getBoundingClientRect().width`);
    const sheetInnerW = await evaluate<number>(`(() => { const s = ${SHEET}; const cs = getComputedStyle(s); return s.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); })()`);
    assert.ok(enlargedW > normalW + 20, `Show QR code enlarges QR (${normalW} -> ${enlargedW})`);
    assert.ok(Math.abs(enlargedW - sheetInnerW) <= 4, `enlarged QR fills sheet width (${enlargedW} vs ${sheetInnerW})`);
    await evaluate(`${ROWS}[0].click()`);
    await settle(150);
    const returnedW = await evaluate<number>(`${QR_BOX}.getBoundingClientRect().width`);
    assert.ok(Math.abs(returnedW - normalW) <= 2, `second tap returns QR to normal width (${returnedW} vs ${normalW})`);

    // Clipboard refusal fallback: shows link + "Select the link above and copy it."
    try {
      await installCopyRefused();
      await evaluate(`getSelection()?.removeAllRanges()`);
      await evaluate(`${ROWS}[1].click()`);
      await until(`[...${SHEET}.querySelectorAll("[role=alert]")].some((el) => el.textContent.trim() === "Select the link above and copy it.")`, "clipboard refusal fallback words", 5000);
      const shownFallback = await evaluate<string>(`${SHEET}.querySelector(".codes-link")?.textContent.trim() ?? ""`);
      assert.ok(shownFallback.startsWith(`${origin}/c/band.`), `refusal fallback shows full link (${shownFallback})`);
      assert.equal((await evaluate<string>(`getSelection()?.toString() ?? ""`)).trim(), shownFallback, "refusal fallback selects the link");
      assert.equal(await evaluate<string>(`${ROWS}[1].textContent.trim()`), "Copy invite link", "button does not claim Copied when refused");
    } finally {
      await restoreClipboard();
    }
  });

  // --------------------------------------------------------------------------
  // I2: QR decodes (readQr) to the copied link; Copy reads "Copied"; APP_ORIGIN
  // --------------------------------------------------------------------------
  await check("I2 QR decodes (readQr) to the copied link, origin matches APP_ORIGIN, button reads Copied", async () => {
    try {
      await installCopyMock();
      await evaluate(`${ROWS}[1].click()`);
      await until(`${ROWS}[1]?.textContent.trim() === "Copied"`, "Copy invite link reads Copied", 5000);
      copiedLink = await evaluate<string>("window.__copied");
      assert.ok(copiedLink.startsWith(`${origin}/c/band.`), `copied link starts with APP_ORIGIN (${copiedLink})`);
      const decoded = readQr(await evaluate<string>(`${QR_BOX}.innerHTML`));
      assert.equal(decoded, copiedLink, "QR decodes to the exact copied link");
    } finally {
      await restoreClipboard();
    }
  });

  // --------------------------------------------------------------------------
  // I5: link end at least 9 years out; sheet says "Doesn't expire"
  // --------------------------------------------------------------------------
  await check("I5 link end at least 9 years out and sheet says Doesn't expire", async () => {
    const serverCode = ok(await appCall("/api/codes", { kind: "band", bandId: trioId }), "fetch current Trio code");
    assert.ok(serverCode.expiresAt - Date.now() >= NINE_YEARS_MS, `expiresAt is >= 9 years out (${((serverCode.expiresAt - Date.now()) / DAY_MS).toFixed(1)} days)`);
    assert.equal(serverCode.link, copiedLink, "sheet link matches server code link");
    assert.ok((await evaluate<string>(`${SHEET}.textContent`)).includes("Doesn't expire"), "sheet says Doesn't expire");
  });

  // --------------------------------------------------------------------------
  // I12: no network request leaves the phone on SMS or mail tap
  // --------------------------------------------------------------------------
  await check("I12 no request leaves the phone on SMS or mail tap", async () => {
    await evaluate(`(() => {
      window.__netCalls = [];
      window.__clickedHrefs = [];
      window.__preventHandler = (e) => {
        const a = e.target?.closest?.("a");
        if (a && /^(sms|mailto):/i.test(a.getAttribute("href") ?? "")) {
          window.__clickedHrefs.push({ href: a.getAttribute("href"), alreadyPrevented: e.defaultPrevented });
          e.preventDefault();
        }
      };
      document.addEventListener("click", window.__preventHandler);
    })()`);
    try {
      await evaluate(`${ROWS}[2].click()`);
      await evaluate(`${ROWS}[3].click()`);
      await settle(400);
      const netCalls = await evaluate<string[]>("window.__netCalls");
      const clicked = await evaluate<{ href: string; alreadyPrevented: boolean }[]>("window.__clickedHrefs");
      assert.deepEqual(netCalls, [], `no network request on SMS or mail tap (${js(netCalls)})`);
      assert.equal(clicked.length, 2, "both SMS and mail anchor clicks reached document naturally");
      assert.equal(clicked[0].alreadyPrevented, false, "SMS click not suppressed by app");
      assert.equal(clicked[1].alreadyPrevented, false, "mail click not suppressed by app");
      assert.ok(clicked[0].href.startsWith("sms:?&body="), "SMS href starts sms:?&body=");
      assert.ok(clicked[1].href.startsWith("mailto:?subject="), "mail href starts mailto:?subject=");
    } finally {
      await evaluate(`document.removeEventListener("click", window.__preventHandler)`);
    }
  });

  // --------------------------------------------------------------------------
  // I3: sms and mailto hrefs with special chars "Tom & Jerry #1 🎸"
  // --------------------------------------------------------------------------
  await check("I3 sms and mailto hrefs encode special band name 'Tom & Jerry #1 🎸' exactly", async () => {
    await goBand(specialId, `#/band/${specialId}?s=invite`);
    await until(`${inviteShown()} && !!${QR_SVG}`, "special band invite sheet", 6000);
    const specialLink = readQr(await evaluate<string>(`${QR_BOX}.innerHTML`));
    assert.ok(specialLink.startsWith(`${origin}/c/band.`), `special band QR link (${specialLink})`);

    const hrefs = await evaluate<{ sms: string; mail: string }>(`({ sms: ${ROWS}[2]?.getAttribute("href") ?? "", mail: ${ROWS}[3]?.getAttribute("href") ?? "" })`);
    const expectedText = `Join ${SPECIAL_BAND} on ${APP_NAME}: ${specialLink}`;
    const expectedSubject = `Join ${SPECIAL_BAND} on ${APP_NAME}`;

    assert.ok(hrefs.sms.startsWith("sms:?&body="), `sms href starts sms:?&body= (${hrefs.sms})`);
    const rawSmsBody = hrefs.sms.slice("sms:?&body=".length);
    assert.equal(rawSmsBody, encodeURIComponent(expectedText), `sms body is encodeURIComponent encoded (${rawSmsBody})`);
    assert.equal(decodeURIComponent(rawSmsBody), expectedText, "sms body decodes to exact text");

    assert.ok(hrefs.mail.startsWith("mailto:?subject="), `mailto href starts mailto:?subject= (${hrefs.mail})`);
    const mailQuery = hrefs.mail.slice("mailto:?".length);
    const parts = Object.fromEntries(mailQuery.split("&").map((kv) => kv.split("=")));
    assert.ok(parts.subject && parts.body, `mailto has subject and body (${hrefs.mail})`);
    assert.equal(parts.subject, encodeURIComponent(expectedSubject), `mailto subject is encodeURIComponent encoded (${parts.subject})`);
    assert.equal(parts.body, encodeURIComponent(expectedText), `mailto body is encodeURIComponent encoded (${parts.body})`);
    assert.equal(decodeURIComponent(parts.subject), expectedSubject, "mailto subject decodes to exact subject");
    assert.equal(decodeURIComponent(parts.body), expectedText, "mailto body decodes to exact text");
  });

  // --------------------------------------------------------------------------
  // I4: second phone opens copied link, signs in, joins as member, not admin
  // --------------------------------------------------------------------------
  await check("I4 second phone opens copied link, signs in, joins as member, not admin", async () => {
    const landRes = await fetch(copiedLink, { redirect: "manual" });
    assert.equal(landRes.status, 302, "copied link redirects to app");
    const loc = landRes.headers.get("location") ?? "";
    assert.ok(loc.startsWith(`${origin}/?open=bands&code=`), `redirect location (${loc})`);

    const second = await openSite(root, "check-band-invite-sheet-p2", () => apiBase, CHROME_FLAGS);
    try {
      const app2 = await appPage(second);
      await second.send("Page.navigate", { url: copiedLink });
      await app2.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "second phone sign-in wall on invite link", 15000);
      await app2.signUp("Lee Joiner");
      await app2.until(`document.querySelector(".band-page")?.dataset.band === ${js(trioId)}`, "second phone lands on Sam's Trio after sign-up", 20000);
      const view = await second.evaluate<{ role: string; members: { name: string; role: string }[] }>(
        `fetch("/api/bands/open", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ bandId: trioId }))} }).then((r) => r.json())`,
      );
      assert.equal(view.role, "member", "second phone joined as member, not admin");
      const leeRow = view.members.find((m) => m.name === "Lee Joiner");
      assert.equal(leeRow?.role, "member", "member list shows Lee Joiner as member");
    } finally {
      await second.close();
    }
  });

  // --------------------------------------------------------------------------
  // I6: Reset link asks first; Cancel keeps old; Yes stops old and shows new QR
  // --------------------------------------------------------------------------
  await check("I6 Reset link asks first; after Yes old link says reset and sheet shows new QR", async () => {
    // Also reproduce check:member-confirms flow: remove Lee Joiner (creates a .bands-notice on .band-page),
    // then open Invite and reset the link — the sheet's "Link reset." must be the first .bands-notice in the DOM.
    await goBand(trioId, `#/band/${trioId}?s=members`);
    await until(`${page(trioId)}.textContent.includes("Lee Joiner")`, "Lee Joiner on Trio Members", 15000);
    const leeRow = `[...${page(trioId)}.querySelectorAll(".bands-members li")].find((li) => li.textContent.includes("Lee Joiner"))`;
    await pickMemberAction(site, leeRow, "Remove from band");
    await answerMemberAsk(site, leeRow, "Remove from band");
    await until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes("Removed Lee Joiner.")`, "Removed Lee Joiner notice", 10000);

    await evaluate(`location.hash = ${js(`#/band/${trioId}?s=invite`)}`);
    await until(`${inviteShown()} && !!${QR_SVG} && !!(${RESET_LINK_BUTTON})`, "Trio invite sheet with Reset link", 6000);
    const oldLink = readQr(await evaluate<string>(`${QR_BOX}.innerHTML`));

    await evaluate(`(${RESET_LINK_BUTTON}).click()`);
    await until(`${SHEET}.textContent.includes("Reset the link? The old link and QR stop working.")`, "Reset link confirmation question", 5000);
    await app.click("Cancel", SHEET);
    await until(`!!(${RESET_LINK_BUTTON}) && !${SHEET}.textContent.includes("Reset the link?")`, "Cancel returns to Reset link", 5000);
    assert.equal((await fetch(oldLink, { redirect: "manual" })).status, 302, "old link still works after Cancel");

    await evaluate(`(${RESET_LINK_BUTTON}).click()`);
    await until(`${SHEET}.textContent.includes("Reset the link? The old link and QR stop working.")`, "Reset link question again", 5000);
    await app.click("Yes, reset", SHEET);
    await until(`!!${QR_SVG} && ${SHEET}.textContent.includes("Link reset.")`, "Link reset notice and new QR", 15000);
    assert.ok(
      (await evaluate<string>(`document.querySelector(".bands-notice")?.textContent ?? ""`)).includes("Link reset."),
      "first .bands-notice in DOM shows Link reset. (no stale band-page notice ahead of sheet)",
    );
    await until(`(() => { const svg = ${QR_BOX}?.innerHTML ?? ""; return svg.includes("<svg"); })()`, "new QR rendered", 10000);
    const newLink = readQr(await evaluate<string>(`${QR_BOX}.innerHTML`));
    assert.notEqual(newLink, oldLink, "sheet shows a new QR after Yes, reset");

    const oldLanding = await fetch(oldLink, { redirect: "manual" });
    assert.equal(oldLanding.status, 410, "old link returns 410 after reset");
    const oldText = await oldLanding.text();
    assert.ok(oldText.includes("This link was reset"), `old link page says reset (${oldText.slice(0, 160)})`);
    assert.equal((await fetch(newLink, { redirect: "manual" })).status, 302, "new link redirects");
  });

  // --------------------------------------------------------------------------
  // I7: admin, member, and creator-left see wave 2 words and Close; no rows, no /api/codes
  // --------------------------------------------------------------------------
  await check("I7 admin, member, and creator-left see wave 2 words and Close, no rows, no /api/codes request", async () => {
    const cases: [string, string, string][] = [
      ["admin", adminBandId, "Only Terry Bass can invite to this band. Ask them for the link."],
      ["member", memberBandId, "Only Dana Drums can invite to this band. Ask them for the link."],
      ["creator-left", leftBandId, "The person who created this band is no longer in it, so it can't take new invites."],
    ];
    for (const [role, bandId, expectedWords] of cases) {
      await evaluate(`window.__codeCalls = []`);
      await goBand(bandId, `#/band/${bandId}?s=invite`);
      await until(`${inviteShown()} && ${SHEET}.textContent.includes(${js(expectedWords)})`, `${role} sees wave 2 words`, 6000);
      await settle(400);
      const state = await evaluate<{ rows: number; qr: number; reset: boolean; hasClose: boolean; codeCalls: string[] }>(`({
        rows: ${ROWS}.length,
        qr: ${SHEET}.querySelectorAll(".codes-qr").length,
        reset: !!(${RESET_LINK_BUTTON}),
        hasClose: [...${SHEET}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Close"),
        codeCalls: window.__codeCalls,
      })`);
      assert.deepEqual(state, { rows: 0, qr: 0, reset: false, hasClose: true, codeCalls: [] }, `${role} gets words + Close, no rows/QR/reset, no /api/codes`);
      await app.click("Close", SHEET);
      await until(`!(${inviteShown()})`, `${role} Close closes sheet`, 5000);
    }
  });

  // --------------------------------------------------------------------------
  // I8: rows off until link exists; offline line + Try again recovers; made link stays usable offline
  // --------------------------------------------------------------------------
  await check("I8 rows off under Making the link… until ready; offline line and Try again recovers; made link stays usable offline", async () => {
    await goBand(trioId);
    // Hold /api/codes before opening the sheet.
    await evaluate(`(() => {
      const real = window.fetch.bind(window);
      window.__restoreCodesHold = () => { window.fetch = real; };
      window.__heldCode = null;
      window.fetch = (input, init) => {
        const url = String(input && input.url ? input.url : input);
        if (url.includes("/api/codes")) {
          return new Promise((resolve, reject) => {
            window.__heldCode = {
              fail: () => reject(new TypeError("Failed to fetch")),
              pass: () => real(input, init).then(resolve, reject),
            };
          });
        }
        return real(input, init);
      };
    })()`);
    try {
      await evaluate(`location.hash = ${js(`#/band/${trioId}?s=invite`)}`);
      await until(`${inviteShown()} && ${SHEET}.textContent.includes("Making the link…")`, "Making the link… while /api/codes is pending", 6000);
      const offState = await evaluate<{ rows: number; btn0Disabled: boolean; btn1Disabled: boolean; a2Off: boolean; a3Off: boolean }>(`(() => {
        const r = ${ROWS};
        return {
          rows: r.length,
          btn0Disabled: !!r[0]?.disabled,
          btn1Disabled: !!r[1]?.disabled,
          a2Off: !r[2]?.getAttribute("href") && r[2]?.getAttribute("aria-disabled") === "true",
          a3Off: !r[3]?.getAttribute("href") && r[3]?.getAttribute("aria-disabled") === "true",
        };
      })()`);
      assert.deepEqual(offState, { rows: 4, btn0Disabled: true, btn1Disabled: true, a2Off: true, a3Off: true }, "all four rows off until link exists");

      // Fail the /api/codes request -> offline message + Try again.
      await evaluate(`window.__heldCode.fail()`);
      await until(`${SHEET}.textContent.includes(${js(OFFLINE)}) && [...${SHEET}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Try again")`, "offline line and Try again button", 10000);
      assert.equal(await evaluate<boolean>(`!!${ROWS}[1]?.disabled`), true, "rows stay off while failed");

      // Restore fetch and tap Try again -> recovers.
      await evaluate(`window.__restoreCodesHold()`);
      await app.click("Try again", SHEET);
      await until(`!!${QR_SVG} && !${ROWS}[0].disabled && !${ROWS}[1].disabled && !!${ROWS}[2].getAttribute("href") && !!${ROWS}[3].getAttribute("href")`, "Try again recovers QR and rows", 15000);

      // Already-made link stays usable when phone goes offline.
      const madeLink = readQr(await evaluate<string>(`${QR_BOX}.innerHTML`));
      await installCopyMock();
      await offline(true);
      try {
        await evaluate(`${ROWS}[1].click()`);
        await until(`${ROWS}[1]?.textContent.trim() === "Copied"`, "already-made link still copies offline", 5000);
        assert.equal(await evaluate<string>("window.__copied"), madeLink, "copied link matches already-made link offline");
        assert.equal(await evaluate<boolean>(`!!${QR_SVG}`), true, "QR stays visible offline");
      } finally {
        await offline(false);
        await restoreClipboard();
      }
    } finally {
      await evaluate(`window.__restoreCodesHold?.()`);
    }
  });

  // --------------------------------------------------------------------------
  // I9: ×, outside tap, Escape and Back each close it and keep the page; focus returns
  // --------------------------------------------------------------------------
  await check("I9 ×, outside tap, Escape and phone Back each close the sheet, keep the page as it was, and return focus", async () => {
    await goBand(trioId, `#/band/${trioId}?s=members`);
    await until(`${bandSectionSelected(trioId, "Members")} && ${page(trioId)}.querySelectorAll(".bands-members li").length >= 2`, "Members section loaded", 15000);

    const openFromMenu = async () => {
      await openMenuAndClickInvite(trioId);
      await until(`${inviteShown()} && !!${QR_SVG}`, "sheet open over Members", 6000);
      // Behind the sheet, the band page stayed on Members.
      assert.equal(await evaluate<boolean>(bandSectionSelected(trioId, "Members")), true, "band page stays on Members behind sheet");
    };
    const assertClosedAndFocused = async (how: string) => {
      await until(`!(${inviteShown()}) && ${bandSectionSelected(trioId, "Members")}`, `${how} closes sheet and keeps Members`, 10000);
      assert.equal(await evaluate<string>("location.hash"), `#/band/${trioId}?s=members`, `${how} restores Members hash`);
      const focusOk = await evaluate<{ tag: string; visible: boolean; inBandOrHeader: boolean }>(`(() => {
        const el = document.activeElement;
        return {
          tag: el?.tagName ?? "",
          visible: !!(el && el !== document.body && el.getClientRects().length > 0),
          inBandOrHeader: !!(el && (el.closest(".shell-header") || el.closest(".band-page"))),
        };
      })()`);
      assert.ok(focusOk.visible && focusOk.inBandOrHeader, `${how} returns focus to visible control (${js(focusOk)})`);
    };

    // 1. × button
    await openFromMenu();
    await evaluate(`${CLOSE_X}.click()`);
    await assertClosedAndFocused("×");

    // 2. Outside tap on backdrop
    await openFromMenu();
    const outPt = await evaluate<{ x: number; y: number }>(`(() => {
      const b = ${BACKDROP}.getBoundingClientRect();
      const s = ${SHEET}.getBoundingClientRect();
      return s.top > 20 ? { x: b.left + 10, y: b.top + 10 } : { x: b.left + 4, y: b.top + 4 };
    })()`);
    await tapAt(outPt.x, outPt.y);
    await assertClosedAndFocused("outside tap");

    // 3. Escape
    await openFromMenu();
    await key("Escape");
    await assertClosedAndFocused("Escape");

    // 4. Phone Back (history.back())
    await openFromMenu();
    await evaluate(`history.back()`);
    await assertClosedAndFocused("phone Back");
  });

  // --------------------------------------------------------------------------
  // I10: no Invite or Show as QR button on the band page; removeAsk says "under Invite"
  // --------------------------------------------------------------------------
  await check("I10 no Invite or Show as QR button on the band page and removeAsk says 'under Invite'", async () => {
    for (const [label, bandId] of [
      ["creator", trioId],
      ["admin", adminBandId],
      ["member", memberBandId],
    ] as const) {
      await goBand(bandId);
      const btns = await evaluate<string[]>(`[...${page(bandId)}.querySelectorAll("button")].map((b) => b.textContent.trim())`);
      assert.ok(!btns.includes("Invite") && !btns.includes("Show as QR"), `${label} band page has no Invite or Show as QR button (${js(btns)})`);
    }

    // Check MEMBER_MENU.removeAsk says "under Invite" (not "under Show as QR")
    await goBand(trioId, `#/band/${trioId}?s=members`);
    await until(`${page(trioId)}.querySelectorAll(".bands-members li").length >= 2`, "Trio members");
    const mikeRow = `[...${page(trioId)}.querySelectorAll(".bands-members li")].find((li) => li.textContent.includes("Mike Keys"))`;
    await pickMemberAction(site, mikeRow, "Remove from band");
    await until(`${memberAsk(mikeRow)}.includes("reset the link under Invite")`, "removeAsk says 'under Invite'", 5000);
    assert.equal(await evaluate<boolean>(`${memberAsk(mikeRow)}.includes("Show as QR")`), false, "removeAsk no longer mentions Show as QR");
  });

  // --------------------------------------------------------------------------
  // I13: rows >= 44 px at 344, 360, 412, 884 px; enlarged QR fits at 344 px
  // --------------------------------------------------------------------------
  await check("I13 rows >= 44 px at 344, 360, 412, 884 px and enlarged QR fits at 344 px", async () => {
    await goBand(trioId, `#/band/${trioId}?s=invite`);
    await until(`${inviteShown()} && !!${QR_SVG}`, "sheet open for I13", 6000);
    for (const width of [344, 360, 412, 884]) {
      await size(width);
      const m = await evaluate<{ scrollW: number; innerW: number; qrW: number; rows: { text: string; h: number; left: number; right: number }[] }>(`(() => {
        const rows = ${ROWS}.map((el) => { const r = el.getBoundingClientRect(); return { text: el.textContent.trim(), h: r.height, left: r.left, right: r.right }; });
        return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, qrW: ${QR_BOX}.getBoundingClientRect().width, rows };
      })()`);
      assert.ok(m.scrollW <= m.innerW, `no horizontal scroll at ${width}px (${m.scrollW} > ${m.innerW})`);
      assert.ok(m.qrW >= 200, `QR >= 200px at ${width}px (${m.qrW})`);
      for (const row of m.rows) {
        assert.ok(row.h >= 44 && row.left >= 0 && row.right <= width + 0.5, `row "${row.text}" >= 44px and fits at ${width}px (${js(row)})`);
      }
      if (width === 344) {
        await evaluate(`${ROWS}[0].click()`);
        await settle(150);
        const big = await evaluate<{ scrollW: number; innerW: number; left: number; right: number; w: number }>(`(() => {
          const r = ${QR_BOX}.getBoundingClientRect();
          return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, left: r.left, right: r.right, w: r.width };
        })()`);
        assert.ok(big.scrollW <= big.innerW && big.left >= 0 && big.right <= 344.5 && big.w > m.qrW, `enlarged QR fits at 344px (${js(big)})`);
        await evaluate(`${ROWS}[0].click()`);
        await settle(150);
      }
    }
    await size(390);
  });

  // --------------------------------------------------------------------------
  // I11: signed-out visitor opening the link can close and carry on, or sign in and join
  // --------------------------------------------------------------------------
  await check("I11 signed-out visitor opening the link can close and carry on, or sign in and join", async () => {
    let openBase = "";
    const openSite2 = await openSite(root, "check-band-invite-sheet-open", () => openBase, CHROME_FLAGS);
    const origin2 = openSite2.origin.replace("127.0.0.1", "localhost");
    const openApi = await startApi({ ...baseVars, APP_ORIGIN: origin2, ACCOUNT_REQUIRED: "" });
    openBase = openApi.base;
    try {
      // Create a band on the open-mode server (where signed-out visitors can close the sign-in sheet and carry on).
      const host = await passwordPlayer(openApi.base, origin2, "Host Player", "hostopen");
      const openBandId = ok(await host.call("/api/bands/create", { name: "Open Jam" }), "Host creates Open Jam").bandId as string;
      const openInvite = ok(await host.call("/api/codes", { kind: "band", bandId: openBandId }), "Host invite");
      const openLink = openInvite.link as string;
      assert.ok(openLink.startsWith(`${origin2}/c/`), `open server link uses APP_ORIGIN (${openLink})`);

      const app2 = await appPage(openSite2);
      await openSite2.send("Page.navigate", { url: openLink });
      const signInSheet = `document.querySelector(".account-sheet[data-step]")`;
      await app2.until(`${signInSheet}?.dataset.step === "start"`, "sign-in sheet opens for signed-out visitor", 15000);
      assert.ok((await openSite2.evaluate<string>(`${signInSheet}.textContent`)).includes("Sign in to join the band."), "sign-in sheet explains the invite");

      // Visitor closes the sign-in sheet and carries on in My Songs.
      await app2.click("✕", signInSheet);
      await app2.until(`!${signInSheet} && !!document.querySelector(".song-list")`, "visitor closes sign-in sheet and carries on in My Songs", 10000);
      assert.equal(await openSite2.evaluate<string | null>(`localStorage.getItem("leadSheetsPendingInvite")`), null, "pending invite cleared on close");

      // Visitor opens the link again and signs in -> joins Open Jam as member.
      await openSite2.send("Page.navigate", { url: openLink });
      await app2.until(`${signInSheet}?.dataset.step === "start"`, "sign-in sheet opens again", 15000);
      await app2.signUp("Visitor Pat");
      await app2.until(`document.querySelector(".band-page")?.dataset.band === ${js(openBandId)}`, "visitor joins Open Jam after signing in", 20000);
      const role = await openSite2.evaluate<string>(
        `fetch("/api/bands/open", { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js({ bandId: openBandId }))} }).then((r) => r.json()).then((b) => b.role)`,
      );
      assert.equal(role, "member", "signed-in visitor joined as member");
    } finally {
      await openSite2.close();
      await openApi.worker.dispose();
    }
  });

  // --------------------------------------------------------------------------
  // UI proof: 360, 390, 768, 1024, 1280 px, light (day) and dark (stage),
  // for sheet, enlarged QR, reset question, and non-creator's words.
  // --------------------------------------------------------------------------
  await check("UI proof: 360/390/768/1024/1280 px, day & stage, for sheet, enlarged QR, reset question, and non-creator", async () => {
    const widths = [360, 390, 768, 1024, 1280];
    const assertLayout = async (label: string, width: number, look: string) => {
      const m = await evaluate<{ scrollW: number; innerW: number; left: number; right: number; badBtns: string[] }>(`(() => {
        const s = ${SHEET};
        const r = s.getBoundingClientRect();
        const badBtns = [...s.querySelectorAll("button, a.band-invite-row")].filter((el) => {
          const b = el.getBoundingClientRect();
          return b.height < 44 || b.left < 0 || b.right > innerWidth + 0.5;
        }).map((el) => el.textContent.trim() + ":" + Math.round(el.getBoundingClientRect().height));
        return { scrollW: document.documentElement.scrollWidth, innerW: innerWidth, left: r.left, right: r.right, badBtns };
      })()`);
      assert.ok(m.scrollW <= m.innerW, `${label} no horizontal scroll at ${width}px ${look} (${m.scrollW} > ${m.innerW})`);
      assert.ok(m.left >= 0 && m.right <= width + 0.5, `${label} fits viewport at ${width}px ${look} (${m.left}..${m.right})`);
      assert.deepEqual(m.badBtns, [], `${label} all controls >= 44px at ${width}px ${look}`);
    };

    try {
      // Creator states: sheet, enlarged QR, reset question
      await goBand(trioId, `#/band/${trioId}?s=invite`);
      await until(`${inviteShown()} && !!${QR_SVG}`, "creator sheet for UI proof", 6000);
      for (const look of ["day", "stage"] as const) {
        await theme(look);
        for (const width of widths) {
          await size(width, width >= 1024 ? 800 : 844);
          await assertLayout("sheet", width, look);
          if (width === 390) {
            const c = await contrastRatio(`${SHEET}.querySelector("h2")`);
            assert.ok(c.ratio >= 4.5, `title contrast >= 4.5 in ${look} (${js(c)})`);
            await shot(`invite-sheet-${width}-${look}`);
          }
          // Enlarged QR
          await evaluate(`${ROWS}[0].click()`);
          await settle(100);
          await assertLayout("enlarged QR", width, look);
          if (width === 390) await shot(`invite-qr-large-${width}-${look}`);
          await evaluate(`${ROWS}[0].click()`);
          await settle(100);
          // Reset question (also verify Yes, reset and Cancel are hit-testable without scrolling at 800px laptop height)
          await evaluate(`(${RESET_LINK_BUTTON}).click()`);
          await until(`${SHEET}.textContent.includes("Reset the link?")`, "reset question", 5000);
          await assertLayout("reset question", width, look);
          const resetBtns = await evaluate<{ label: string; hit: boolean; h: number; w: number; lines: number }[]>(`(() => {
            return ["Yes, reset", "Cancel"].map((label) => {
              const el = [...${SHEET}.querySelectorAll("button")].find((b) => b.textContent.trim() === label);
              if (!el) return { label, hit: false, h: 0, w: 0, lines: 0 };
              const r = el.getBoundingClientRect();
              const x = r.left + r.width / 2, y = r.top + r.height / 2;
              const range = document.createRange();
              range.selectNodeContents(el);
              const lines = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
              return { label, hit: el.contains(document.elementFromPoint(x, y)), h: r.height, w: r.width, lines };
            });
          })()`);
          for (const b of resetBtns) {
            assert.ok(b.hit && b.h >= 44 && b.w >= 44 && b.lines === 1, `reset button ${b.label} hit-testable 1-line 44px at ${width}px ${look} (${js(b)})`);
          }
          if (width === 390) await shot(`invite-reset-${width}-${look}`);
          await app.click("Cancel", SHEET);
          await until(`!!(${RESET_LINK_BUTTON})`, "reset question closed", 5000);
        }
      }

      // High-contrast 2px border check (pins check:ux-theme-sweep BORDERS rule)
      await evaluate(`document.documentElement.dataset.theme = "contrast"`);
      await size(390, 844);
      const thinControls = await evaluate<string[]>(`(() => {
        const s = ${SHEET};
        return [...s.querySelectorAll("button, a.band-invite-row")].filter((el) => {
          const st = getComputedStyle(el);
          return ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(st["border" + side + "Width"]) < 2 || st["border" + side + "Style"] === "none");
        }).map((el) => el.textContent.trim());
      })()`);
      assert.deepEqual(thinControls, [], `all invite sheet controls have 2px border in high contrast (${js(thinControls)})`);

      // Non-creator state
      await goBand(adminBandId, `#/band/${adminBandId}?s=invite`);
      await until(`${inviteShown()} && ${SHEET}.textContent.includes("Only Terry Bass can invite")`, "non-creator sheet for UI proof", 15000);
      for (const look of ["day", "stage"] as const) {
        await theme(look);
        for (const width of widths) {
          await size(width, width >= 1024 ? 800 : 844);
          await assertLayout("non-creator", width, look);
          if (width === 390) {
            const c = await contrastRatio(`${SHEET}.querySelector(".account-note")`);
            assert.ok(c.ratio >= 4.5, `non-creator note contrast >= 4.5 in ${look} (${js(c)})`);
            await shot(`invite-noncreator-${width}-${look}`);
          }
        }
      }
    } finally {
      await size(390);
      await theme("stage");
    }
  });

  // --------------------------------------------------------------------------
  // I15-I19: replies that stall, get lost, or come too late. I19 signs Sam out, so it stays last.
  // --------------------------------------------------------------------------
  const RESET = "/api/bands/reset-link";
  const OPEN = "/api/bands/open";
  /** Longer than the 15 s the sheet may wait, shorter than twice that. */
  const GIVE_UP_MS = 20_000;
  /** hold: wait for `held`; lose: reach the server, drop the reply; fail: never leave the phone; null: back to normal. */
  const rule = (path: string, mode: "hold" | "lose" | "fail" | null) =>
    evaluate(`(() => {
      const rules = JSON.parse(sessionStorage.getItem("__rules") ?? "{}");
      if (${js(mode)}) rules[${js(path)}] = ${js(mode)}; else delete rules[${js(path)}];
      sessionStorage.setItem("__rules", JSON.stringify(rules));
    })()`);
  const noRules = () => evaluate(`sessionStorage.removeItem("__rules"); window.__held = []; true`);
  const heldFor = (path: string) => `window.__held.find((h) => h.path === ${js(path)})`;
  const shownLink = async () => {
    const svg = await evaluate<string>(`${QR_BOX}?.innerHTML ?? ""`);
    return svg.includes("<svg") ? readQr(svg) : null;
  };
  const linkOtherThan = async (old: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(100)) {
      const link = await shownLink();
      if (link !== null && link !== old) return link;
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  const landing = async (link: string) => (await fetch(link, { redirect: "manual" })).status;
  const openTrioInvite = async () => {
    await goBand(trioId);
    await evaluate(`location.hash = ${js(`#/band/${trioId}?s=invite`)}`);
    await until(`${inviteShown()} && !!${QR_SVG} && !!(${RESET_LINK_BUTTON})`, "Trio invite sheet with its QR", 15000);
    const link = await shownLink();
    assert.ok(link, "the sheet shows a link");
    return link;
  };
  const tapReset = async () => {
    await evaluate(`(${RESET_LINK_BUTTON}).click()`);
    await until(`${SHEET}.textContent.includes("Reset the link?")`, "reset question", 5000);
    await app.click("Yes, reset", SHEET);
  };
  const offlineLines = `[...(${SHEET}?.querySelectorAll("[role=alert]") ?? [])].filter((el) => el.textContent.trim() === ${js(OFFLINE)}).length`;
  const sheetButton = (words: string) => `[...(${SHEET}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(words)})`;
  const resetReady = `(${RESET_LINK_BUTTON})?.disabled === false`;

  await check("I15 a stalled reset gives the offline words and an enabled Reset link; landing late, it swaps the dead link for the new one", async () => {
    const old = await openTrioInvite();
    try {
      await rule(RESET, "hold");
      await tapReset();
      await until(`${offlineLines} === 1 && ${resetReady}`, "offline words and an enabled Reset link after a stalled reset", GIVE_UP_MS);
      assert.equal(await evaluate<boolean>(`${SHEET}.textContent.includes("Link reset.")`), false, "no Link reset. before the server answered");
      await evaluate(`${heldFor(RESET)}.pass()`);
      const fresh = await linkOtherThan(old, "the new link once the stalled reset landed");
      assert.deepEqual([await landing(old), await landing(fresh)], [410, 302], "old link is dead, the shown link works");
      await until(`${SHEET}.textContent.includes("Link reset.") && ${offlineLines} === 0`, "Link reset. in place of the offline words");
    } finally {
      await noRules();
    }
  });

  await check("I16 a reset whose reply is lost gives the offline words and the new link, not the dead one", async () => {
    const old = await openTrioInvite();
    try {
      await rule(RESET, "lose");
      await tapReset();
      await until(`${offlineLines} === 1 && ${resetReady}`, "offline words after a lost reply", GIVE_UP_MS);
      const fresh = await linkOtherThan(old, "the new link after a lost reply");
      assert.deepEqual([await landing(old), await landing(fresh)], [410, 302], "old link is dead, the shown link works");
      assert.equal(await evaluate<number>(offlineLines), 1, "the offline words stay, once");
      assert.equal(await evaluate<boolean>(`${SHEET}.textContent.includes("Link reset.")`), false, "no Link reset. on a reply that never came");
      assert.equal(await evaluate<boolean>(`document.activeElement === ${RESET_LINK_BUTTON}`), true, "focus is back on Reset link");
    } finally {
      await noRules();
    }
  });

  await check("I17 a lost reset reply, then a stalled link request: the words once with Try again, which recovers", async () => {
    const old = await openTrioInvite();
    try {
      await rule("/api/codes", "hold");
      await rule(RESET, "lose");
      await tapReset();
      await until(`!!${sheetButton("Try again")}`, "Try again after the link request stalled", GIVE_UP_MS);
      assert.equal(await evaluate<number>(offlineLines), 1, "the offline words show once");
      assert.equal(await shownLink(), null, "no QR while the link is unknown");
      await noRules();
      await app.click("Try again", SHEET);
      const fresh = await linkOtherThan(old, "the new link after Try again");
      assert.equal(await landing(fresh), 302, "the shown link works");
      assert.equal(await evaluate<number>(offlineLines), 0, "Try again clears the offline words");
    } finally {
      await noRules();
    }
  });

  await check("I18 cold open with the band read stalled, then failed: Loading, words, Try again, Close; Try again recovers", async () => {
    await goBand(trioId);
    assert.deepEqual(await app.errors(), [], "no uncaught page errors before the reload clears the list");
    try {
      await rule(OPEN, "hold");
      await evaluate(`window.__beforeLoad = true; history.replaceState(null, "", ${js(`#/band/${trioId}?s=invite`)})`);
      await site.send("Page.reload");
      await until(`!window.__beforeLoad && ${inviteShown()} && ${SHEET}.textContent.includes("Loading…")`, "Loading… while the band read is held", 15000);
      assert.equal(await evaluate<number>(`${ROWS}.length`), 0, "no invite rows before the band is read");
      await rule(OPEN, "fail");
      await evaluate(`window.__held.filter((h) => h.path === ${js(OPEN)}).forEach((h) => h.lose())`);
      const failedBand = `${offlineLines} === 1 && !!${sheetButton("Try again")} && !!${sheetButton("Close")}`;
      await until(failedBand, "the offline words, Try again and Close");
      await app.click("Close", SHEET);
      await until(`!(${inviteShown()})`, "Close shuts the sheet");
      await evaluate(`location.hash = ${js(`#/band/${trioId}?s=invite`)}`);
      await until(failedBand, "the same words on reopening");
      await noRules();
      await app.click("Try again", SHEET);
      await until(`!!${QR_SVG} && ${offlineLines} === 0`, "Try again reads the band and shows the QR", 15000);
    } finally {
      await noRules();
    }
  });

  await check("I19 a reset's 401 arriving after the sheet closed and another player signed up leaves that player signed in", async () => {
    await openTrioInvite();
    try {
      await rule(RESET, "hold");
      await tapReset();
      await until(`!!${heldFor(RESET)}`, "the held reset");
      await evaluate(`window.__sameLoad = true; ${CLOSE_X}.click(); true`);
      await until(`!(${inviteShown()})`, "sheet closed over the held reset");
      await app.openMenu();
      await app.pick("Account");
      await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "account"`, "the account screen");
      await app.click("Sign out");
      await until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "signed out");
      await app.signUp("Nora Next");
      await app.library();
      const next = await evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((r) => r.account.displayName)`);
      assert.equal(next, "Nora Next", "the phone is the next player's");
      await rule("/api/me", "fail");
      assert.equal(await evaluate<boolean>(`window.__sameLoad === true && !!${heldFor(RESET)}`), true, "same page load, reset still held");
      await evaluate(`${heldFor(RESET)}.answer(401, { error: "signed-out" })`);
      await settle(1500);
      assert.deepEqual(
        await evaluate(`({ ended: localStorage.getItem(${js(SESSION_ENDED_KEY)}), signIn: !!document.querySelector(".account-sheet[data-step]") })`),
        { ended: null, signIn: false },
        "the next player's session is not ended",
      );
    } finally {
      await noRules();
    }
  });

  await check("no page errors", async () => {
    assert.deepEqual(await app.errors(), [], "no uncaught page errors");
  });
} finally {
  await site.close();
  await main.worker.dispose();
}

if (failed) {
  console.log(`check:band-invite-sheet: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-invite-sheet passed");
