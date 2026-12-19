import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * check:member-confirms — on a band's Members (src/band-page.tsx), Make admin asks first, from the row's link and from
 * the row's hold menu: "Make <name> an admin? …", then Yes, make admin, or Keep (row) / Cancel (menu), which change
 * nothing. A member's own make-admin request is still refused (403 not-admin). Remove from band says, in the row beside
 * Yes, remove and in the menu, that the old invite link won't let the player back in: the Worker keeps a removed player
 * out of any code made before the removal (worker/room-members.ts join), and Invite hands back the same live code
 * (worker/codes.ts reuse), so only Reset link under Show as QR makes one that works. Real Worker (Miniflare) and
 * headless Edge/Chrome with CDP touch, at 360 to 1280 px in day and stage.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };
type Box = { x: number; y: number; w: number; h: number; top: number; bottom: number; left: number; right: number; hit: boolean };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.MC_SHOTS ?? "";

const WORDS = {
  makeAdminAsk: (name: string) => `Make ${name} an admin? Admins can invite, remove members and end gigs.`,
  removeAsk: (name: string) =>
    `Remove ${name} from the band? Their old invite link won't let them back in. To bring them back, reset the link under Show as QR and send the new one.`,
  yesMakeAdmin: "Yes, make admin",
  keep: "Keep",
  nowAdmin: (name: string) => `${name} is now an admin.`,
};

let failed = 0;
/** MC_ONLY=<regex> runs only the cases it names (setup still runs). */
const only = process.env.MC_ONLY ? new RegExp(process.env.MC_ONLY) : null;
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
const site = await openSite(root, "check-member-confirms", () => apiBase);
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

  // Page-side: count every make-admin request the page sends.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__makeAdmin = 0; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/bands/make-admin")) window.__makeAdmin += 1; return real(input, init); }; }`,
  });
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders, as page expressions
  const rowOf = (name: string) =>
    `[...document.querySelectorAll(".band-page .bands-members li")].find((li) => li.firstElementChild?.firstChild?.textContent.trim() === ${js(name)})`;
  const nameOf = (name: string) => `${rowOf(name)}?.firstElementChild`;
  const rowButton = (name: string, label: string) =>
    `[...(${rowOf(name)}?.querySelectorAll("button:not(.hold-menu button)") ?? [])].find((b) => b.textContent.trim() === ${js(label)})`;
  const rowAsk = (name: string) => `${rowOf(name)}?.querySelector(".member-ask")`;
  const menuButton = (label: string) => `[...document.querySelectorAll(".hold-menu button")].find((b) => b.textContent.trim() === ${js(label)})`;
  const yesButton = `[...document.querySelectorAll(".hold-menu .hold-menu-action")][0]`;

  const box = (find: string, scroll = true) =>
    site.evaluate<Box | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      ${scroll ? `el.scrollIntoView({ block: "center" });` : ""}
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { x, y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, hit: el.contains(document.elementFromPoint(x, y)) };
    })()`);
  /** Where to press `find`: on screen and still in the same place 120 ms later. */
  const at = async (find: string, what: string) => {
    let found = await box(find);
    for (const end = Date.now() + 5000; Date.now() < end;) {
      await settle(120);
      const again = await box(find, false);
      const steady = !!found && !!again && Math.abs(again.x - found.x) < 1 && Math.abs(again.y - found.y) < 1;
      found = again;
      if (steady && found) break;
    }
    assert.ok(found, `${what} on screen`);
    return found;
  };
  const rowTexts = (name: string) =>
    site.evaluate<string[]>(`[...(${rowOf(name)}?.querySelectorAll("button:not(.hold-menu button)") ?? [])].map((b) => b.textContent.trim())`);
  const askText = () => site.evaluate<string>(`document.querySelector(".hold-menu-ask")?.textContent ?? ""`);
  const menuCount = () => site.evaluate<number>(`document.querySelectorAll(".hold-menu").length`);
  const sent = () => site.evaluate<number>(`window.__makeAdmin`);
  const noticeHas = (words: string, what: string) =>
    until(`(document.querySelector(".bands-notice")?.textContent ?? "").includes(${js(words)})`, what, 10000);

  // ---- input
  const touch = (type: "touchStart" | "touchEnd", x = 0, y = 0) =>
    site.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
  const tap = async (find: string, what: string) => {
    const spot = await at(find, what);
    await touch("touchStart", spot.x, spot.y);
    await touch("touchEnd");
    await settle(250);
  };
  const openMenu = async (name: string) => {
    const spot = await at(nameOf(name), name);
    await touch("touchStart", spot.x, spot.y);
    await settle(800);
    await touch("touchEnd");
    await settle(250);
    await until(`document.querySelectorAll(".hold-menu").length === 1`, `the hold menu on ${name}`, 3000);
  };
  const pick = async (label: string) => {
    await until(`!!(${menuButton(label)})`, `${label} in the menu`, 3000);
    await tap(menuButton(label), label);
  };
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    const reply: { data: string } = await site.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64"));
  };

  // ---- boot: Sam signs up on this phone and makes Porch Band; Mike, Dana and Lee join it as members.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const samId = await site.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((body) => body.account.userId)`);
  assert.ok(samId, "Sam is signed in on this phone");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");
  const lee = await passwordPlayer(base, origin, "Lee Sax", "leesax");
  const porch = ok(await appCalls("/api/bands/create", { name: "Porch Band" }), "Sam makes Porch Band").bandId as string;
  const oldCode = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "Porch Band's invite code").code as string;
  for (const who of [mike, dana, lee]) ok(await who.call("/api/bands/join", { code: oldCode }), `${who.name} joins Porch Band`);

  type Player = { call: (path: string, body?: Loose) => Promise<Reply>; userId: string };
  /** `userId`'s role in Porch Band as `viewer` sees it from their own phone, or "out". */
  const roleIn = async (viewer: Player | "sam", userId: string) => {
    const reply = viewer === "sam" ? await appCalls("/api/bands/open", { bandId: porch }) : await viewer.call("/api/bands/open", { bandId: porch });
    const band = ok(reply, "the band view");
    return ((band.members as { userId: string; role: string }[]).find((m) => m.userId === userId)?.role ?? "out") as string;
  };
  /** Porch Band's Members, opened fresh, so no ask is left over from an earlier case. */
  const openMembers = async () => {
    const rows = (ok(await appCalls("/api/bands/open", { bandId: porch }), "Porch Band").members as unknown[]).length;
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`!document.querySelector(".band-page")`, "the band page to close");
    await site.evaluate(`location.hash = ${js(`#/band/${porch}?s=members`)}`);
    await until(
      `document.querySelector(".band-page")?.dataset.band === ${js(porch)} && document.querySelectorAll(".band-page .bands-members li").length === ${rows}`,
      "Porch Band's Members",
      15000,
    );
  };

  /** A case's tidy-up: Mike and Dana back to members, the page opened fresh. */
  const tidy = async () => {
    for (const who of [mike, dana])
      if ((await roleIn("sam", who.userId)) === "admin")
        ok(await appCalls("/api/bands/remove-admin", { bandId: porch, userId: who.userId }), `${who.name} back to member`);
    await openMembers();
  };

  await openMembers();

  await check("row and hold menu ask", async () => {
    try {
      const before = await sent();
      await tap(rowButton("Mike Keys", "Make admin"), "Mike's Make admin");
      await until(`!!(${rowAsk("Mike Keys")})`, "the ask in Mike's row", 3000);
      assert.equal(
        await site.evaluate<string>(`${rowAsk("Mike Keys")}.textContent.trim()`),
        WORDS.makeAdminAsk("Mike Keys"),
        "the row asks first, in plain words",
      );
      const buttons = await rowTexts("Mike Keys");
      assert.ok(buttons.includes(WORDS.yesMakeAdmin) && buttons.includes(WORDS.keep), `the row offers Yes, make admin and Keep (${js(buttons)})`);
      assert.ok(!buttons.includes("Make admin"), "Make admin itself has turned into the question");
      await settle(500);
      assert.equal(await sent(), before, "the row sent no make-admin request");
      assert.equal(await roleIn(mike, mike.userId), "member", "Mike is still a member");

      await openMembers();
      await openMenu("Dana Drums");
      await pick("Make admin");
      assert.equal(await menuCount(), 1, "the menu stays open to ask");
      assert.equal(await askText(), WORDS.makeAdminAsk("Dana Drums"), "the hold menu asks first, in the same words");
      assert.equal(await site.evaluate<string>(`${yesButton}?.textContent.trim() ?? ""`), WORDS.yesMakeAdmin, "its yes reads Yes, make admin");
      await settle(500);
      assert.equal(await sent(), before, "the menu sent no make-admin request");
      assert.equal(await roleIn(dana, dana.userId), "member", "Dana is still a member");
    } finally {
      await tidy();
    }
  });

  await check("keep", async () => {
    try {
      const before = await sent();
      await tap(rowButton("Mike Keys", "Make admin"), "Mike's Make admin");
      await tap(rowButton("Mike Keys", WORDS.keep), "Keep");
      assert.equal(await site.evaluate<boolean>(`!!(${rowAsk("Mike Keys")})`), false, "Keep takes the question away");
      assert.ok((await rowTexts("Mike Keys")).includes("Make admin"), "and Make admin is back");
      assert.equal(
        await site.evaluate<boolean>(`document.activeElement === ${rowButton("Mike Keys", "Make admin")}`),
        true,
        "focus is back on Make admin",
      );

      await openMenu("Dana Drums");
      await pick("Make admin");
      await pick("Cancel");
      assert.equal(await menuCount(), 0, "Cancel closes the menu");
      await settle(500);
      assert.equal(await sent(), before, "no make-admin request was sent");
      for (const [who, player] of [
        ["Mike", mike],
        ["Dana", dana],
      ] as const) {
        assert.equal(await roleIn("sam", player.userId), "member", `${who} is a member on Sam's phone`);
        assert.equal(await roleIn(player, player.userId), "member", `${who} is a member on ${who}'s phone`);
      }
      const list = await app.texts(".bands-members li > span:first-child");
      assert.deepEqual([...list].sort(), ["Dana Drums", "Lee Sax", "Mike Keys", "Sam RiveraAdmin"], `the list is as it was (${js(list)})`);

      // The server still decides: a member's own make-admin request is refused.
      for (const target of [dana.userId, mike.userId]) {
        const raw = await mike.call("/api/bands/make-admin", { bandId: porch, userId: target });
        assert.deepEqual([raw.status, raw.body.error], [403, "not-admin"], `a member's raw make-admin request gets 403 (${js(raw.body)})`);
      }
      assert.equal(await roleIn(dana, dana.userId), "member", "Dana is still a member");
      assert.equal(await roleIn(mike, mike.userId), "member", "Mike is still a member");
    } finally {
      await tidy();
    }
  });

  await check("yes, make admin on both phones", async () => {
    try {
      const before = await sent();
      await tap(rowButton("Mike Keys", "Make admin"), "Mike's Make admin");
      await tap(rowButton("Mike Keys", WORDS.yesMakeAdmin), "Yes, make admin");
      await noticeHas(WORDS.nowAdmin("Mike Keys"), "Mike's notice");
      await until(`(${nameOf("Mike Keys")})?.textContent.trim() === "Mike KeysAdmin"`, "Admin on Mike's row on Sam's phone");
      assert.equal(await roleIn(mike, mike.userId), "admin", "Mike's own phone has him as admin");
      assert.equal(await site.evaluate<boolean>(`!!(${rowAsk("Mike Keys")})`), false, "the question is gone");

      await openMenu("Dana Drums");
      await pick("Make admin");
      await tap(yesButton, WORDS.yesMakeAdmin);
      await noticeHas(WORDS.nowAdmin("Dana Drums"), "Dana's notice");
      assert.equal(await menuCount(), 0, "the menu closed");
      await until(`(${nameOf("Dana Drums")})?.textContent.trim() === "Dana DrumsAdmin"`, "Admin on Dana's row on Sam's phone");
      assert.equal(await roleIn(dana, dana.userId), "admin", "Dana's own phone has her as admin");
      assert.equal((await sent()) - before, 2, "one request per Yes");
    } finally {
      await tidy();
    }
  });

  await check("remove sentence", async () => {
    try {
      await tap(rowButton("Lee Sax", "Remove"), "Lee's Remove");
      await until(`!!(${rowAsk("Lee Sax")})`, "the ask in Lee's row", 3000);
      assert.equal(
        await site.evaluate<string>(`${rowAsk("Lee Sax")}.textContent.trim()`),
        WORDS.removeAsk("Lee Sax"),
        "the row says it beside Yes, remove",
      );
      assert.ok((await rowTexts("Lee Sax")).includes("Yes, remove"), "Yes, remove is in the same row");

      await openMembers();
      await openMenu("Lee Sax");
      await pick("Remove from band");
      assert.equal(await askText(), WORDS.removeAsk("Lee Sax"), "the hold menu says it too");
      await tap(yesButton, "Remove from band");
      await noticeHas("Removed Lee Sax.", "the Remove notice");
      assert.equal(await roleIn("sam", lee.userId), "out", "Lee is out");

      // The words are true: the old link, and the one Invite still hands out, keep Lee out; Reset link makes one that works.
      const back = await lee.call("/api/bands/join", { code: oldCode });
      assert.deepEqual([back.status, back.body.error], [410, "code-removed"], `Lee's old invite link won't let him back in (${js(back.body)})`);
      const invite = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "the code Invite shares now").code as string;
      assert.equal(invite, oldCode, "Invite still shares the same link");
      await app.click("Show as QR", `document.querySelector(".band-page-top")`);
      await until(`document.querySelector(".band-page")?.dataset.view === "invite"`, "Show as QR");
      // Reset link is briefly disabled while the page is busy; find it enabled and tap it in one step.
      await until(
        `(() => { const b = [...document.querySelectorAll(".band-page button")].find((b) => b.textContent.trim() === "Reset link" && !b.disabled); b?.click(); return !!b; })()`,
        "Sam taps Reset link",
        10000,
      );
      await until(
        `(() => { const b = [...document.querySelectorAll(".band-page button")].find((b) => b.textContent.trim() === "Yes, reset" && !b.disabled); b?.click(); return !!b; })()`,
        "Sam taps Yes, reset",
        10000,
      );
      await noticeHas("Link reset.", "the Reset link notice");
      const fresh = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "the new code").code as string;
      assert.notEqual(fresh, oldCode, "Reset link makes a new link");
      ok(await lee.call("/api/bands/join", { code: fresh }), "the new one lets Lee back in");
      assert.equal(await roleIn(lee, lee.userId), "member", "Lee is back as a member");
    } finally {
      await tidy();
    }
  });

  await check("screens 360-1280 px, day and stage", async () => {
    const colours: Record<string, string> = {};
    try {
      for (const width of [360, 390, 768, 1024, 1280])
        for (const look of ["day", "stage"] as const) {
          const where = `${width} px ${look}`;
          await size(width, width >= 1024 ? 800 : 844);
          await theme(look);
          await openMembers();
          await tap(rowButton("Mike Keys", "Make admin"), `Make admin at ${where}`);
          await until(`!!(${rowAsk("Mike Keys")})`, `the row ask at ${where}`, 3000);
          const ask = await box(rowAsk("Mike Keys"));
          const vw = await site.evaluate<number>("innerWidth");
          assert.ok(ask && ask.left >= 0 && ask.right <= vw && ask.h > 0, `the row ask is on screen at ${where} (${js(ask)})`);
          assert.equal(await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`), true, `no sideways scroll at ${where}`);
          for (const label of [WORDS.yesMakeAdmin, WORDS.keep]) {
            const b = await box(rowButton("Mike Keys", label), false);
            assert.ok(b && b.h >= 44 && b.w >= 44 && b.left >= 0 && b.right <= vw, `${label} is a 44 px target on screen at ${where} (${js(b)})`);
          }
          colours[look] = await site.evaluate<string>(`getComputedStyle(${rowAsk("Mike Keys")}).color`);
          await shot(`row-make-admin-${width}-${look}`);
          await tap(rowButton("Mike Keys", WORDS.keep), `Keep at ${where}`);
          await tap(rowButton("Mike Keys", "Remove"), `Remove at ${where}`);
          await until(`!!(${rowAsk("Mike Keys")})`, `the remove ask at ${where}`, 3000);
          const removeAsk = await box(rowAsk("Mike Keys"));
          assert.ok(removeAsk && removeAsk.left >= 0 && removeAsk.right <= vw, `the row's remove ask is on screen at ${where} (${js(removeAsk)})`);
          await shot(`row-remove-${width}-${look}`);
          await openMembers();
          await openMenu("Mike Keys");
          await pick("Make admin");
          const menuAsk = await box(`document.querySelector(".hold-menu-ask")`, false);
          const vh = await site.evaluate<number>("innerHeight");
          assert.ok(
            menuAsk && menuAsk.left >= 0 && menuAsk.right <= vw && menuAsk.top >= 0 && menuAsk.bottom <= vh,
            `the menu ask is on screen at ${where} (${js(menuAsk)})`,
          );
          await shot(`menu-make-admin-${width}-${look}`);
          await pick("Cancel");
          await openMenu("Mike Keys");
          await pick("Remove from band");
          const menuRemove = await box(`document.querySelector(".hold-menu-ask")`, false);
          assert.ok(
            menuRemove && menuRemove.left >= 0 && menuRemove.right <= vw && menuRemove.top >= 0 && menuRemove.bottom <= vh,
            `the menu's remove ask is on screen at ${where} (${js(menuRemove)})`,
          );
          await shot(`menu-remove-${width}-${look}`);
          await pick("Cancel");
        }
      assert.notEqual(colours.day, colours.stage, `the ask follows the theme (${js(colours)})`);
      assert.equal(await roleIn("sam", mike.userId), "member", "nothing changed Mike's role");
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

console.log(failed ? `check:member-confirms: ${failed} failed` : "check:member-confirms: all passed");
process.exit(failed ? 1 : 0);
