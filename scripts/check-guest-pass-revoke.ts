import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { appPage, readQr, settle } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";

/**
 * guest-pass-revoke (VET2 D10, D11, D12 revoke half). UI-only check; one case per pass condition, named by it.
 *
 * - `endLine(ms)` carries a calendar date (month + day) along with weekday and time for a pass ending today,
 *   tomorrow, and in 7 days — both in pure checks and on screen in the admin's Guests panel and QR panel.
 * - Tapping Revoke asks "Revoke this pass?" with "Yes, revoke" and "Cancel" before sending any revoke request.
 *   Cancel keeps the pass live and its QR on screen; an offline revoke failure keeps the pass live and shows the offline line.
 *   A revoke the server never answers gives up, shows the offline line and gives Revoke back.
 * - Confirming "Yes, revoke" on the pass whose QR is on screen closes the QR/link panel immediately and marks the
 *   row "Ended by the band"; revoking a different pass from the list leaves the on-screen QR panel open.
 * - All screens: 360, 390, 768, 1024, 1280 px in day (light) and stage (dark) themes fit without overflow.
 *
 * Set SHOTS to a folder to keep screenshots.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);
const DAY_MS = 24 * 60 * 60 * 1000;
const OFFLINE_LINE = "Can't reach the server. Check your connection and try again.";
const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = ["day", "stage"];

let failed = 0;
async function check(name: string, run: () => Promise<void> | void) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ---- pure part: endLine carries a date for today, tomorrow, and in 7 days ------------------------------------------

async function loadPhone<T>(contents: string): Promise<T> {
  const bundled = await build({
    stdin: { contents, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    loader: { ".css": "empty" },
    logLevel: "silent",
  });
  const file = join(mkdtempSync(join(tmpdir(), "check-guest-pass-revoke-")), "phone.mjs");
  writeFileSync(file, bundled.outputFiles[0].text);
  return import(pathToFileURL(file).href);
}

const guestMod = await loadPhone<{ endLine?: (ms: number) => string }>(`export * from "./src/guest-pass.tsx";`);

function assertHasDateAndTime(line: string, ms: number, label: string) {
  const date = new Date(ms);
  const month = date.toLocaleDateString(undefined, { month: "short" });
  const day = String(date.getDate());
  assert.ok(line.startsWith("Ends "), `${label}: starts with "Ends " (got ${js(line)})`);
  assert.ok(line.includes(month), `${label}: includes month ${js(month)} (got ${js(line)})`);
  assert.match(line, new RegExp(`(?<!\\d)${day}(?!\\d)`), `${label}: includes day ${day} (got ${js(line)})`);
  assert.match(line, /\d{1,2}:\d{2}/, `${label}: includes time (got ${js(line)})`);
}

await check('"end line date" pure: endLine carries a date for a pass ending today, tomorrow and in 7 days', () => {
  assert.equal(typeof guestMod.endLine, "function", "src/guest-pass.tsx exports endLine(ms)");
  const endLine = guestMod.endLine!;
  const today7pm = new Date(2026, 11, 13, 19, 0).getTime();
  const tomorrow6am = new Date(2026, 11, 14, 6, 0).getTime();
  const in7Days7pm = new Date(2026, 11, 20, 19, 0).getTime();

  const todayText = endLine(today7pm);
  const tomorrowText = endLine(tomorrow6am);
  const weekText = endLine(in7Days7pm);

  assertHasDateAndTime(todayText, today7pm, "today");
  assertHasDateAndTime(tomorrowText, tomorrow6am, "tomorrow");
  assertHasDateAndTime(weekText, in7Days7pm, "in 7 days");
  assert.notEqual(todayText, weekText, `today (${js(todayText)}) and +7 days (${js(weekText)}) differ because both include their date`);
});

// ---- browser part (local API stub, no Worker needed) ---------------------------------------------------------------

type StubPass = {
  passId: string;
  gigId: string;
  name: string;
  expiresAt: number;
  revoked: boolean;
  claimedBy: string | null;
  claimedName: string | null;
  canSeeChat: boolean;
  canSeeSetlists: boolean;
  code: string;
};

const BAND_ID = "band_blue_notes";
const GIG_ID = "gig_elks_friday";
const USER = { userId: "u-terry", handle: "terrybass", displayName: "Terry Bass", ways: [] };
const today = () => new Date().toLocaleDateString("en-CA");
const newPassId = () => `pass_${randomBytes(12).toString("base64url")}`;
const newGuestCode = () => `guest.${randomBytes(12).toString("base64url")}`;

const passes: StubPass[] = [];
const revokeCalls: string[] = [];
/** The pass whose revoke the stub never answers, and the replies it holds open until the check ends. */
const STALL_NAME = "Stall test pass";
const held: ServerResponse[] = [];
let origin = "http://localhost";

async function readJson(req: IncomingMessage): Promise<Record<string, any>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, any>;
  } catch {
    return {};
  }
}

const stubServer = createServer(async (req, res) => {
  const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
  const body = await readJson(req);
  const send = (status: number, payload: unknown) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(payload));
  };
  const gig = {
    gigId: GIG_ID,
    bandId: BAND_ID,
    setlistId: "set_friday",
    name: "Friday at the Elks",
    date: today(),
    lineup: [USER.userId],
    leader: USER.userId,
    backup: null,
    route: "auto",
    status: "planned",
  };

  if (path === "/api/me") return send(200, { account: USER });
  if (path === "/api/auth/config") return send(200, { google: false, password: false, previewOpen: false });
  if (path === "/api/chat") return send(200, { chats: [] });
  if (path === "/api/bands") return send(200, { bands: [{ bandId: BAND_ID, name: "The Blue Notes", role: "admin", members: 1 }] });
  if (path === "/api/bands/open")
    return send(200, {
      bandId: BAND_ID,
      name: "The Blue Notes",
      role: "admin",
      scrollWithLeader: false,
      members: [{ userId: USER.userId, name: USER.displayName, role: "admin" }],
    });
  if (path === "/api/bands/library") return send(200, { songs: [], setlists: [], aliases: {} });
  if (path === "/api/bands/gig/list")
    return send(200, { gigs: [{ gig, packRev: 1, receipts: [], songIds: [], songCount: 0 }], past: [] });
  if (path === "/api/bands/gig/live") return send(200, { gigs: [] });
  if (path === "/api/bands/gig/pack")
    return send(200, { gig, songs: [], scrollWithLeader: false, secret: "sec_stub", packRev: 1, expiresAt: null });
  if (path === "/api/bands/gig/open") return send(200, { gig, packRev: 1, receipts: [], songIds: [], songCount: 0 });
  if (path === "/api/codes") return send(200, { code: "band.stub0000", link: `${origin}/c/band.stub0000`, expiresAt: Date.now() + 7 * DAY_MS });
  if (path === "/api/backup") return send(200, { pulled: body.since ?? 0, changes: [] });
  if (path === "/api/shares/live") return send(200, { live: [] });
  if (path === "/api/bands/guests/list") {
    const view = passes.map(({ code: _code, ...rest }) => rest);
    return send(200, { passes: view });
  }
  if (path === "/api/bands/guests/create") {
    let found = passes.find((p) => p.passId === body.passId);
    if (!found) {
      found = {
        passId: String(body.passId ?? newPassId()),
        gigId: String(body.gigId ?? GIG_ID),
        name: String(body.name ?? ""),
        expiresAt: Number(body.expiresAt ?? Date.now() + DAY_MS),
        revoked: false,
        claimedBy: null,
        claimedName: null,
        canSeeChat: Boolean(body.canSeeChat),
        canSeeSetlists: Boolean(body.canSeeSetlists),
        code: newGuestCode(),
      };
      passes.unshift(found);
    }
    const { code, ...pass } = found;
    return send(200, { pass, code, link: `${origin}/c/${code}`, expiresAt: found.expiresAt });
  }
  if (path === "/api/bands/guests/revoke") {
    const passId = String(body.passId ?? "");
    revokeCalls.push(passId);
    const found = passes.find((p) => p.passId === passId);
    if (!found) return send(404, { error: "not-found" });
    if (found.name === STALL_NAME) return void held.push(res);
    found.revoked = true;
    const { code: _code, ...pass } = found;
    return send(200, { pass });
  }
  return send(200, {});
});

await new Promise<void>((resolve) => stubServer.listen(0, "127.0.0.1", resolve));
const stubAddr = stubServer.address();
const stubBase = `http://127.0.0.1:${typeof stubAddr === "object" && stubAddr ? stubAddr.port : 0}`;

const seedPass = (name: string, expiresAt = Date.now() + DAY_MS) => {
  const pass: StubPass = {
    passId: newPassId(),
    gigId: GIG_ID,
    name,
    expiresAt,
    revoked: false,
    claimedBy: null,
    claimedName: null,
    canSeeChat: false,
    canSeeSetlists: false,
    code: newGuestCode(),
  };
  passes.unshift(pass);
  return pass;
};

if (shots) mkdirSync(shots, { recursive: true });

// Choose a timezone where `now` is well before 21:00 local so `now + 2h` is strictly today, `+1d` is tomorrow, `+7d` is in 7 days.
const tz = new Date().getUTCHours() < 5 ? "Asia/Tokyo" : "America/New_York";

const site: Site = await openSite(
  root,
  "check-guest-pass-revoke",
  () => stubBase,
  process.platform === "win32" ? ["--no-sandbox"] : [],
);
origin = site.origin.replace("127.0.0.1", "localhost");

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Emulation.setTimezoneOverride", { timezoneId: tz });

  const waitFor = async (expression: string, what: string, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(80)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
    throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
  };

  let navSeq = 0;
  const card = `document.querySelector(${js(`.band-page [data-gig="${GIG_ID}"]`)})`;
  const guestsPanel = `${card}?.querySelector(".guest-passes")`;
  const qrPanel = `${guestsPanel}?.querySelector(".guest-pass-code")`;
  const rowOf = (name: string) =>
    `[...(${guestsPanel}?.querySelectorAll("ul.friends-list > li") ?? [])].find((li) => (li.querySelector("span")?.textContent ?? "").trim().startsWith(${js(name)}))`;

  const clickIn = async (scope: string, exactText: string) => {
    const clicked = await site.evaluate<boolean>(
      `(() => { const el = [...((${scope})?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(exactText)} && !b.disabled); el?.click(); return !!el; })()`,
    );
    assert.ok(clicked, `button ${js(exactText)} to tap inside ${scope}`);
    await settle(150);
  };
  const hasButtonIn = (scope: string, exactText: string) =>
    site.evaluate<boolean>(`[...((${scope})?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === ${js(exactText)})`);
  const textIn = (scope: string) => site.evaluate<string>(`(${scope})?.textContent ?? ""`);

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.library();
  await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(USER.userId)})`);

  const openGuests = async () => {
    await site.send("Network.setBlockedURLs", { urls: [] });
    await site.send("Page.navigate", { url: `${origin}/?r=${(navSeq += 1)}#/band/${BAND_ID}` });
    await waitFor(`!!document.querySelector(${js(`.band-page[data-band="${BAND_ID}"] .band-tabs`)})`, "the band page");
    await app.click("Gigs", `document.querySelector(".band-tabs")`);
    await waitFor(`!!${card}`, "tonight's gig card");
    await clickIn(card, "Guests");
    await waitFor(`!!${guestsPanel}`, "the Guests panel");
  };

  const makePassInUi = async (name: string) => {
    await clickIn(guestsPanel, "+ Guest pass");
    await waitFor(`!!${card}?.querySelector(".guest-pass-form")`, "the guest pass form");
    await app.type("Name (optional)", name);
    await clickIn(`${card}?.querySelector(".guest-pass-form")`, "Show my code");
    await waitFor(`!!${qrPanel}?.querySelector(".codes-qr svg")`, `QR code for ${name}`);
    await waitFor(`!!${rowOf(name)}`, `list row for ${name}`);
  };

  const sweep = async (label: string, target: string, alsoCheckButtons: string[] = []) => {
    for (const width of WIDTHS) {
      await site.send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 2, mobile: width < 1000 });
      for (const theme of THEMES) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle(120);
        const box = await site.evaluate<{
          left: number;
          right: number;
          shown: boolean;
          page: number;
          color: string;
          back: string;
          buttons: { label: string; shown: boolean; left: number; right: number; top: number; bottom: number; color: string; bg: string }[];
        } | null>(`(() => {
          const el = ${target};
          if (!el) return null;
          el.scrollIntoView({ block: "center" });
          const r = el.getBoundingClientRect();
          const style = getComputedStyle(el);
          const labels = ${js(alsoCheckButtons)};
          const buttons = labels.map((lbl) => {
            const b = [...el.querySelectorAll("button")].find((btn) => btn.textContent.trim() === lbl);
            if (!b) return { label: lbl, shown: false, left: -1, right: -1, top: -1, bottom: -1, color: "", bg: "" };
            const br = b.getBoundingClientRect();
            const bs = getComputedStyle(b);
            return { label: lbl, shown: br.width > 0 && br.height > 0, left: br.left, right: br.right, top: br.top, bottom: br.bottom, color: bs.color, bg: bs.backgroundColor };
          });
          return {
            left: r.left,
            right: r.right,
            shown: r.width > 0 && r.height > 0,
            page: document.documentElement.scrollWidth,
            color: style.color,
            back: getComputedStyle(document.body).backgroundColor,
            buttons,
          };
        })()`);
        assert.ok(box, `${label} at ${width}px ${theme}: on screen`);
        assert.ok(box.shown && box.left >= 0 && box.right <= width + 0.5, `${label} at ${width}px ${theme}: inside viewport (${js(box)})`);
        assert.ok(box.page <= width, `${label} at ${width}px ${theme}: no sideways scroll (${box.page} > ${width})`);
        assert.notEqual(box.color, box.back, `${label} at ${width}px ${theme}: readable against background`);
        for (const btn of box.buttons) {
          assert.ok(btn.shown && btn.left >= 0 && btn.right <= width + 0.5, `${label} ${js(btn.label)} at ${width}px ${theme}: inside viewport (${js(btn)})`);
          assert.notEqual(btn.color, btn.bg, `${label} ${js(btn.label)} at ${width}px ${theme}: text readable against button fill`);
          assert.ok(btn.bottom - btn.top >= 43.5, `${label} ${js(btn.label)} at ${width}px ${theme}: 44 px tap target (height ${btn.bottom - btn.top})`);
        }
        if (box.buttons.length === 2) {
          const [a, b] = box.buttons;
          const overlaps = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
          assert.ok(!overlaps, `${label} buttons do not overlap at ${width}px ${theme} (${js([a, b])})`);
        }
        await app.shot(shots && `${shots}/${label}-${width}-${theme}.png`);
      }
    }
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
  };

  // ---- Case 1: end line date in the real browser UI for today, tomorrow, and in 7 days -----------------------------

  await check('"end line date" in app: passes ending today, tomorrow and in 7 days each show a calendar date', async () => {
    const baseNow = Date.now();
    const todayEnd = baseNow + 2 * 60 * 60 * 1000;
    const tomorrowEnd = baseNow + DAY_MS;
    const weekEnd = todayEnd + 7 * DAY_MS;

    seedPass("Today pass", todayEnd);
    seedPass("Tomorrow pass", tomorrowEnd);
    seedPass("Next week pass", weekEnd);

    await openGuests();
    for (const label of ["Today pass", "Tomorrow pass", "Next week pass"]) await waitFor(`!!${rowOf(label)}`, `${label} in Guests list`);

    const checkRowDate = async (name: string, ms: number) => {
      const info = await site.evaluate<{ small: string; month: string; day: string }>(`(() => {
        const li = ${rowOf(name)};
        const d = new Date(${ms});
        return {
          small: li?.querySelector("span small")?.textContent?.trim() ?? "",
          month: d.toLocaleDateString(undefined, { month: "short" }),
          day: String(d.getDate()),
        };
      })()`);
      assert.ok(info.small.startsWith("Ends "), `${name}: starts with "Ends " (got ${js(info.small)})`);
      assert.ok(info.small.includes(info.month), `${name}: includes month ${js(info.month)} (got ${js(info.small)})`);
      assert.match(info.small, new RegExp(`(?<!\\d)${info.day}(?!\\d)`), `${name}: includes day ${info.day} (got ${js(info.small)})`);
      assert.match(info.small, /\d{1,2}:\d{2}/, `${name}: includes time (got ${js(info.small)})`);
      return info.small;
    };

    const todaySmall = await checkRowDate("Today pass", todayEnd);
    await checkRowDate("Tomorrow pass", tomorrowEnd);
    const weekSmall = await checkRowDate("Next week pass", weekEnd);
    assert.notEqual(todaySmall, weekSmall, `today (${js(todaySmall)}) and +7 days (${js(weekSmall)}) have distinct end lines`);
  });

  // ---- Case 2: Happy — make a pass, revoke with Yes: list shows Ended by the band and the QR panel is gone ---------

  await check('"qr closes": make a pass, confirm Yes, revoke: list shows Ended by the band and QR/link panel vanishes at once', async () => {
    await openGuests();
    await makePassInUi("Sam on sax");

    const qrLink = readQr(await site.evaluate<string>(`${qrPanel}.querySelector(".codes-qr").innerHTML`));
    assert.match(qrLink, /\/c\/guest\./, "QR code decodes to a guest pass link");
    assert.ok((await textIn(qrPanel)).includes(qrLink), "link text is shown in QR panel");

    const qrEndNote = await site.evaluate<string>(`${qrPanel}.querySelector(".account-note")?.textContent?.trim() ?? ""`);
    const samPass = passes.find((p) => p.name === "Sam on sax")!;
    assert.ok(samPass && !samPass.revoked, "Sam on sax pass is live on the server");
    const samExpected = await site.evaluate<{ month: string; day: string }>(`(() => {
      const d = new Date(${samPass.expiresAt});
      return { month: d.toLocaleDateString(undefined, { month: "short" }), day: String(d.getDate()) };
    })()`);
    assert.ok(
      qrEndNote.startsWith("Ends ") && qrEndNote.includes(samExpected.month) && new RegExp(`(?<!\\d)${samExpected.day}(?!\\d)`).test(qrEndNote),
      `QR panel end line carries date (got ${js(qrEndNote)})`,
    );

    // Tap Revoke -> confirm step appears, QR panel stays up until confirmed.
    await clickIn(rowOf("Sam on sax"), "Revoke");
    await waitFor(`(${rowOf("Sam on sax")})?.textContent?.includes("Revoke this pass?")`, '"Revoke this pass?" confirmation prompt');
    assert.ok(await hasButtonIn(rowOf("Sam on sax"), "Yes, revoke"), '"Yes, revoke" button is offered');
    assert.ok(await hasButtonIn(rowOf("Sam on sax"), "Cancel"), '"Cancel" button is offered');
    assert.ok(await site.evaluate<boolean>(`!!${qrPanel}`), "QR panel stays visible before Yes, revoke is tapped");

    // Sweep all screen widths and light/dark themes on the confirm step and QR panel.
    await sweep("qr-and-guests", guestsPanel);
    await sweep("revoke-confirm", `${rowOf("Sam on sax")}?.querySelector('[role="alertdialog"]')`, ["Yes, revoke", "Cancel"]);

    // Confirm Yes, revoke -> QR & link vanish at once, row reads Ended by the band.
    await clickIn(rowOf("Sam on sax"), "Yes, revoke");
    await waitFor(`!${qrPanel} && !${guestsPanel}?.querySelector(".codes-qr") && !${guestsPanel}?.querySelector(".codes-link")`, "QR and link panel gone after revoke");
    await waitFor(`(${rowOf("Sam on sax")})?.textContent?.includes("Ended by the band")`, 'row shows "Ended by the band"');
    assert.ok(!(await hasButtonIn(rowOf("Sam on sax"), "Revoke")), "Revoke button is gone for the ended pass");
    assert.ok(!(await textIn(rowOf("Sam on sax"))).includes("Revoke this pass?"), "confirm prompt is closed");
    assert.equal(samPass.revoked, true, "server marks Sam on sax pass revoked");
  });

  // ---- Case 3: Revoking a different pass from the list keeps the on-screen QR panel open ---------------------------

  await check("revoking a different pass from the list keeps the on-screen QR panel open, then revoking the shown pass closes it", async () => {
    const other = seedPass("Other fill-in", Date.now() + 2 * DAY_MS);
    await openGuests();
    await makePassInUi("Shown QR pass");
    await waitFor(`!!${rowOf("Other fill-in")}`, "Other fill-in row in list");

    const shownLink = readQr(await site.evaluate<string>(`${qrPanel}.querySelector(".codes-qr").innerHTML`));
    assert.match(shownLink, /\/c\/guest\./, "Shown QR pass QR code is on screen");

    // Revoke "Other fill-in" (not the one whose QR is on screen).
    await clickIn(rowOf("Other fill-in"), "Revoke");
    await waitFor(`(${rowOf("Other fill-in")})?.textContent?.includes("Revoke this pass?")`, 'confirm on "Other fill-in"');
    await clickIn(rowOf("Other fill-in"), "Yes, revoke");
    await waitFor(`(${rowOf("Other fill-in")})?.textContent?.includes("Ended by the band")`, '"Other fill-in" marked Ended by the band');

    // Shown QR pass's QR panel MUST still be visible and live!
    assert.ok(await site.evaluate<boolean>(`!!${qrPanel}?.querySelector(".codes-qr svg")`), "QR panel for the live pass stays on screen");
    assert.equal(readQr(await site.evaluate<string>(`${qrPanel}.querySelector(".codes-qr").innerHTML`)), shownLink, "same QR code stays on screen");
    assert.equal(other.revoked, true, "Other fill-in is revoked on server");
    const shownServer = passes.find((p) => p.name === "Shown QR pass")!;
    assert.equal(shownServer.revoked, false, "Shown QR pass is still live on server");

    // Now revoke "Shown QR pass" -> its QR panel closes.
    await clickIn(rowOf("Shown QR pass"), "Revoke");
    await waitFor(`(${rowOf("Shown QR pass")})?.textContent?.includes("Revoke this pass?")`, 'confirm on "Shown QR pass"');
    await clickIn(rowOf("Shown QR pass"), "Yes, revoke");
    await waitFor(`!${qrPanel}`, "QR panel vanishes when its own pass is revoked");
    await waitFor(`(${rowOf("Shown QR pass")})?.textContent?.includes("Ended by the band")`, '"Shown QR pass" marked Ended by the band');
    assert.equal(shownServer.revoked, true, "Shown QR pass is revoked on server");
  });

  // ---- Case 4: Failure — Cancel keeps the pass live ----------------------------------------------------------------

  await check('"cancel keeps": tapping Revoke then Cancel sends no revoke request, keeps the pass live and keeps its QR', async () => {
    await openGuests();
    await makePassInUi("Cancel test pass");
    const serverPass = passes.find((p) => p.name === "Cancel test pass")!;
    assert.equal(serverPass.revoked, false, "pass starts live");
    const callsBefore = revokeCalls.length;

    await clickIn(rowOf("Cancel test pass"), "Revoke");
    await waitFor(`(${rowOf("Cancel test pass")})?.textContent?.includes("Revoke this pass?")`, '"Revoke this pass?" prompt');
    assert.equal(revokeCalls.length, callsBefore, "tapping Revoke alone sends no revoke request");
    assert.ok(await hasButtonIn(rowOf("Cancel test pass"), "Yes, revoke"), "Yes, revoke shown");
    assert.ok(await hasButtonIn(rowOf("Cancel test pass"), "Cancel"), "Cancel shown");

    await clickIn(rowOf("Cancel test pass"), "Cancel");
    await waitFor(`!(${rowOf("Cancel test pass")})?.textContent?.includes("Revoke this pass?")`, "confirm prompt closed after Cancel");
    assert.equal(revokeCalls.length, callsBefore, "Cancel sends no revoke request");
    assert.ok(await hasButtonIn(rowOf("Cancel test pass"), "Revoke"), "Revoke button is back after Cancel");
    assert.ok(!(await textIn(rowOf("Cancel test pass"))).includes("Ended by the band"), "row is still live");
    assert.ok(await site.evaluate<boolean>(`!!${qrPanel}?.querySelector(".codes-qr svg")`), "QR panel stays on screen after Cancel");
    assert.equal(serverPass.revoked, false, "server pass is still live");
  });

  // ---- Case 5: Failure — Offline revoke keeps the pass live and shows the offline line -----------------------------

  await check("offline revoke failure keeps the pass live, keeps its QR panel, and shows the offline line", async () => {
    await openGuests();
    await makePassInUi("Offline test pass");
    const serverPass = passes.find((p) => p.name === "Offline test pass")!;
    assert.equal(serverPass.revoked, false, "pass starts live");

    await site.send("Network.setBlockedURLs", { urls: ["*/api/*"] });
    try {
      await clickIn(rowOf("Offline test pass"), "Revoke");
      await waitFor(`(${rowOf("Offline test pass")})?.textContent?.includes("Revoke this pass?")`, '"Revoke this pass?" prompt while offline');
      await clickIn(rowOf("Offline test pass"), "Yes, revoke");
      await waitFor(
        `(${guestsPanel}?.querySelector('.account-error[role="alert"]')?.textContent ?? "").includes(${js(OFFLINE_LINE)})`,
        "offline error line",
      );
      assert.ok(!(await textIn(rowOf("Offline test pass"))).includes("Ended by the band"), "pass stays live in the list after failed revoke");
      assert.ok(await hasButtonIn(rowOf("Offline test pass"), "Revoke"), "Revoke button returns so admin can retry");
      assert.ok(await site.evaluate<boolean>(`!!${qrPanel}?.querySelector(".codes-qr svg")`), "QR panel stays on screen when revoke fails");
    } finally {
      await site.send("Network.setBlockedURLs", { urls: [] });
    }
    assert.equal(serverPass.revoked, false, "pass is still live on the server");
  });

  // ---- Case 6: Failure — a revoke the server never answers gives up, lets the admin back out or retry ----------------

  await check("stalled revoke: no answer gives up within 25 s, shows the offline line and gives Revoke back", async () => {
    await openGuests();
    await makePassInUi(STALL_NAME);
    const serverPass = passes.find((p) => p.name === STALL_NAME)!;

    await clickIn(rowOf(STALL_NAME), "Revoke");
    await waitFor(`(${rowOf(STALL_NAME)})?.textContent?.includes("Revoke this pass?")`, '"Revoke this pass?" prompt');
    await clickIn(rowOf(STALL_NAME), "Yes, revoke");
    for (const end = Date.now() + 8000; !held.length && Date.now() < end; ) await settle(80);
    assert.equal(held.length, 1, "the stub holds the revoke request open");
    await waitFor(
      `(${guestsPanel}?.querySelector('.account-error[role="alert"]')?.textContent ?? "").includes(${js(OFFLINE_LINE)})`,
      "the offline line after a revoke with no answer",
      25_000,
    );
    const buttons = await site.evaluate<[string, boolean][]>(
      `[...((${rowOf(STALL_NAME)})?.querySelectorAll("button") ?? [])].map((b) => [b.textContent.trim(), b.disabled])`,
    );
    assert.deepEqual(buttons, [["Revoke", false]], "the ask closes and Revoke is tappable again");
    assert.ok(!(await textIn(rowOf(STALL_NAME))).includes("Ended by the band"), "pass stays live in the list");
    assert.ok(await site.evaluate<boolean>(`!!${qrPanel}?.querySelector(".codes-qr svg")`), "QR panel stays on screen");
    assert.equal(serverPass.revoked, false, "pass is still live on the server");
  });

  await check("no page errors", async () => {
    assert.deepEqual(await app.errors(), [], "the page logged no errors");
  });
} finally {
  for (const res of held) res.destroy();
  await site.close();
  stubServer.close();
}

if (failed > 0) {
  console.log(`check:guest-pass-revoke: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-pass-revoke passed");
