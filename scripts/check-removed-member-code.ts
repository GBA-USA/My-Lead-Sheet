import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { bandPageReady, inviteShown, openBandInvite, RESET_LINK_BUTTON } from "./nav-band.ts";

/**
 * check:removed-member-code — a removed player who opens the band invite they had before Remove is told the truth:
 * `POST /api/bands/join` answers 410 code-removed (worker/room-members.ts join) and the app says "You were removed from
 * this band. Ask an admin for a new link." (src/code-link.ts CODE_REFUSED), while the /c/ link of that live code still
 * goes on to the app (worker/codes.ts codeLanding). A link made after the removal still lets them back in. A band invite
 * that was reset says so on its /c/ page, headline and text (worker/codes.ts HEADLINE, whyLine); other kinds keep "This
 * code was stopped". Reset link under Show as QR (src/band-page.tsx) asks first: Cancel keeps the old link working, Yes
 * stops it. Real Worker (Miniflare) and headless Edge/Chrome with CDP touch, at 360 to 1280 px in day and stage.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Reply = { status: number; body: Record<string, Loose> };
type Box = { x: number; y: number; w: number; h: number; top: number; bottom: number; left: number; right: number; hit: boolean; lines: number };

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const SHOTS = process.env.RMC_SHOTS ?? "";

const WORDS = {
  removed: "You were removed from this band. Ask an admin for a new link.",
  removedHeadline: "You were removed from this band",
  resetHeadline: "This link was reset",
  stoppedHeadline: "This code was stopped",
  resetAsk: "Reset the link? The old link and QR stop working.",
  yes: "Yes, reset",
  cancel: "Cancel",
  resetLink: "Reset link",
  offline: "Can't reach the server. Check your connection and try again.",
  notAdmin: "Only a band admin can do that.",
  linkReset: "Link reset.",
};

let failed = 0;
/** RMC_ONLY=<regex> runs only the cases it names (setup still runs). */
const only = process.env.RMC_ONLY ? new RegExp(process.env.RMC_ONLY) : null;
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

/** A phone's own camera app or a plain browser opening the link: no cookie, redirects not followed. */
async function land(base: string, code: string) {
  const reply = await fetch(new URL(`/c/${code}`, base), { redirect: "manual" });
  return { status: reply.status, location: reply.headers.get("location") ?? "", text: await reply.text() };
}
const headline = (page: { text: string }) => /<h1>([^<]*)<\/h1>/.exec(page.text)?.[1] ?? "";
const why = (page: { text: string }) => /<\/h1><p>([^<]*)<\/p>/.exec(page.text)?.[1] ?? "";

let apiBase = "";
const site = await openSite(root, "check-removed-member-code", () => apiBase);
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

  // Page-side: count every reset-link request the page sends.
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `window.__resets = 0; { const real = window.fetch.bind(window); window.fetch = (input, init) => { const url = String(input && input.url ? input.url : input); if (url.includes("/api/bands/reset-link")) window.__resets += 1; return real(input, init); }; }`,
  });
  await site.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });

  // ---- finders, as page expressions
  const pageButton = (label: string) => `[...document.querySelectorAll(".band-invite-sheet button")].find((b) => b.textContent.trim() === ${js(label)})`;
  const askNode = `[...document.querySelectorAll(".band-invite-sheet p, .band-invite-sheet span")].find((el) => el.textContent.trim() === ${js(WORDS.resetAsk)})`;
  const box = (find: string, scroll = true) =>
    site.evaluate<Box | null>(`(() => {
      const el = ${find};
      if (!el) return null;
      ${scroll ? `el.scrollIntoView({ block: "center" });` : ""}
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const range = document.createRange();
      range.selectNodeContents(el);
      const lines = new Set([...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top))).size;
      return { x, y, w: r.width, h: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right, hit: el.contains(document.elementFromPoint(x, y)), lines };
    })()`);
  /** Where to press `find`: on screen, enabled, and still in the same place 120 ms later. */
  const at = async (find: string, what: string) => {
    let found = await box(find);
    for (const end = Date.now() + 8000; Date.now() < end;) {
      await settle(120);
      const again = await box(find, false);
      const enabled = await site.evaluate<boolean>(`!!(${find}) && !(${find}).disabled`);
      const steady = !!found && !!again && enabled && Math.abs(again.x - found.x) < 1 && Math.abs(again.y - found.y) < 1;
      found = again;
      if (steady && found) break;
    }
    assert.ok(found, `${what} on screen`);
    return found;
  };
  const touch = (type: "touchStart" | "touchEnd", x = 0, y = 0) =>
    site.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y, id: 1 }] });
  const tap = async (find: string, what: string) => {
    const spot = await at(find, what);
    assert.ok(spot.hit, `${what} is not covered (${js(spot)})`);
    await touch("touchStart", spot.x, spot.y);
    await touch("touchEnd");
    await settle(250);
  };
  const resets = () => site.evaluate<number>(`window.__resets`);
  const noticeHas = (words: string, what: string) =>
    until(`(document.querySelector(".band-invite-sheet .bands-notice")?.textContent ?? "").includes(${js(words)})`, what, 10000);
  const shot = async (name: string) => {
    if (!SHOTS) return;
    mkdirSync(SHOTS, { recursive: true });
    const reply: { data: string } = await site.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(reply.data, "base64"));
  };
  const sheetAlert = `[...document.querySelectorAll(".bands-sheet [role=alert]")].map((el) => el.textContent.trim()).join(" | ")`;
  const pageAlert = `[...document.querySelectorAll(".band-invite-sheet [role=alert]")].map((el) => el.textContent.trim()).join(" | ")`;
  const pageNotice = `(document.querySelector(".band-invite-sheet .bands-notice")?.textContent ?? "")`;
  await site.send("Network.enable");
  const offline = (off: boolean) => site.send("Network.emulateNetworkConditions", { offline: off, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  /** After any way out of the ask: it is gone, and Reset link is back, enabled and focused. */
  const askClosedOnReset = (what: string) =>
    until(
      `!(${askNode}) && !(${pageButton(WORDS.yes)}) && !!(${RESET_LINK_BUTTON}) && !(${RESET_LINK_BUTTON}).disabled && document.activeElement === ${RESET_LINK_BUTTON}`,
      what,
      10000,
    );

  // ---- boot: Sam signs up on this phone and makes Porch Band. Mike, on his own phone, makes Mike's Band.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "the sign-in wall on a new phone");
  await app.signUp("Sam Rivera");
  const samId = await site.evaluate<string>(`fetch("/api/me").then((r) => r.json()).then((body) => body.account.userId)`);
  assert.ok(samId, "Sam is signed in on this phone");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const lee = await passwordPlayer(base, origin, "Lee Sax", "leesax");
  const ann = await passwordPlayer(base, origin, "Ann Vox", "annvox");
  const dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");

  const mikes = ok(await mike.call("/api/bands/create", { name: "Mike's Band" }), "Mike makes Mike's Band").bandId as string;
  const before = ok(await mike.call("/api/codes", { kind: "band", bandId: mikes }), "Mike's invite before anyone is removed") as { code: string; link: string };
  ok(await appCalls("/api/bands/join", { code: before.code }), "Sam joins Mike's Band");
  ok(await lee.call("/api/bands/join", { code: before.code }), "Lee joins Mike's Band");
  ok(await mike.call("/api/bands/remove", { bandId: mikes, userId: lee.userId }), "Mike removes Lee");
  ok(await mike.call("/api/bands/remove", { bandId: mikes, userId: samId }), "Mike removes Sam");

  const porch = ok(await appCalls("/api/bands/create", { name: "Porch Band" }), "Sam makes Porch Band").bandId as string;

  /** Porch Band's Show as QR, opened fresh, so no ask is left over from an earlier step. */
  const openInvite = async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`!document.querySelector(".band-page")`, "the band page to close");
    await site.evaluate(`location.hash = ${js(`#/band/${porch}`)}`);
    await until(bandPageReady(porch), "Porch Band's page", 15000);
    await openBandInvite(site, "qr");
    await until(`${inviteShown()} && !!(${RESET_LINK_BUTTON})`, "Show as QR with Reset link", 15000);
  };

  await check("removed old link", async () => {
    const back = await lee.call("/api/bands/join", { code: before.code });
    assert.deepEqual([back.status, back.body.error], [410, "code-removed"], `Lee's pre-removal invite says he was removed (${js(back.body)})`);
    assert.ok(!/Mike|Lee/.test(js(back.body)), `the refusal names nobody and no band (${js(back.body)})`);
    assert.equal((await lee.call("/api/bands/join", { code: before.code })).body.error, "code-removed", "asking again gives the same answer");

    const landed = await land(base, before.code);
    assert.equal(landed.status, 302, `the /c/ link of that live code still goes on to the app (${landed.status} ${landed.text.slice(0, 120)})`);
    assert.match(landed.location, /[?&]open=bands&code=/, "to the Bands screen with the code");

    ok(await ann.call("/api/bands/join", { code: before.code }), "the same link still joins Ann, who was never removed");

    await site.send("Page.navigate", { url: before.link });
    await until(`(${sheetAlert}).length > 0`, "the refusal in the Bands sheet", 15000);
    assert.equal(await site.evaluate<string>(sheetAlert), WORDS.removed, "the app tells Sam the truth, in plain words");
    assert.ok(!(await site.evaluate<string>(sheetAlert)).includes("Mike"), "the words name nobody");
  });

  await check("new link rejoins", async () => {
    // What the removed words tell a player to do: get a new link. The old one keeps saying so until then.
    assert.equal((await lee.call("/api/bands/join", { code: before.code })).body.error, "code-removed", "before a new link, Lee's old one says he was removed");
    ok(await mike.call("/api/bands/reset-link", { bandId: mikes }), "Mike resets the link");
    const after = ok(await mike.call("/api/codes", { kind: "band", bandId: mikes }), "the link made after the removal") as { code: string; link: string };
    assert.notEqual(after.code, before.code, "it is a new link");
    const joined = ok(await lee.call("/api/bands/join", { code: after.code }), "the new link lets Lee back in");
    assert.ok((joined.members as { userId: string; role: string }[]).some((m) => m.userId === lee.userId && m.role === "member"), "Lee is a member again");

    await site.send("Page.navigate", { url: after.link });
    await until(`document.querySelector(".band-page")?.dataset.band === ${js(mikes)}`, "Mike's Band's page after the new link", 20000);
    await until(`(document.querySelector(".band-page .bands-notice")?.textContent ?? "").includes("You joined Mike's Band.")`, "the joined notice", 10000);
    const members = ok(await appCalls("/api/bands/open", { bandId: mikes }), "Sam opens Mike's Band").members as { userId: string; role: string }[];
    assert.ok(members.some((m) => m.userId === samId && m.role === "member"), "Sam is a member again");
  });

  await check("reset headline", async () => {
    const tides = ok(await terry.call("/api/bands/create", { name: "The Low Tides" }), "Terry makes a band").bandId as string;
    const invite = ok(await terry.call("/api/codes", { kind: "band", bandId: tides }), "Terry's invite").code as string;
    ok(await terry.call("/api/bands/reset-link", { bandId: tides }), "Terry taps Reset link");
    const page = await land(base, invite);
    assert.equal(page.status, 410, "a reset band link is refused at the link");
    assert.equal(headline(page), WORDS.resetHeadline, `the headline says reset (${page.text})`);
    assert.match(why(page), /^This link was reset on [A-Z][a-z]+ \d{1,2}, \d{4}\. Ask for a fresh one\.$/, `and so does the text (${page.text})`);
    assert.ok(!/Terry|Low Tides/.test(page.text), "the page names nobody and no band");

    const stoppedOne = ok(await terry.call("/api/codes", { kind: "band", bandId: tides }), "Terry's next invite").code as string;
    ok(await terry.call("/api/codes/stop", { code: stoppedOne }), "Terry stops it from Show as QR");
    const stoppedPage = await land(base, stoppedOne);
    assert.deepEqual([stoppedPage.status, headline(stoppedPage)], [410, WORDS.resetHeadline], "a band link stopped one at a time says reset too");
    assert.match(why(stoppedPage), /^This link was reset on /, "in its text as well");

    const friend = ok(await terry.call("/api/codes", { kind: "friend-link" }), "Terry's friend link").code as string;
    ok(await terry.call("/api/codes/stop", { code: friend }), "Terry stops his friend link");
    assert.equal(headline(await land(base, friend)), WORDS.stoppedHeadline, "every other kind keeps This code was stopped");
  });

  await check("reset asks", async () => {
    await openInvite();
    const oldCode = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "Porch Band's invite").code as string;
    const sent = await resets();

    await tap(RESET_LINK_BUTTON, "Reset link");
    await until(`!!(${askNode})`, "the Reset the link? ask", 5000);
    assert.equal(await site.evaluate<boolean>(`!!(${pageButton(WORDS.yes)}) && !!(${pageButton(WORDS.cancel)})`), true, "the ask offers Yes, reset and Cancel");
    assert.equal(await site.evaluate<boolean>(`document.activeElement === ${pageButton(WORDS.cancel)}`), true, "focus moves to Cancel when the ask opens");
    assert.equal(await site.evaluate<boolean>(`!!(${RESET_LINK_BUTTON})`), false, "Reset link itself has turned into the question");
    await settle(500);
    assert.equal(await resets(), sent, "asking sent no reset");

    await tap(pageButton(WORDS.cancel), "Cancel");
    await until(`!(${askNode}) && !!(${RESET_LINK_BUTTON})`, "Cancel to take the ask away", 5000);
    await settle(300);
    assert.equal(await resets(), sent, "Cancel sent no reset");
    assert.equal(await site.evaluate<boolean>(`document.activeElement === ${RESET_LINK_BUTTON}`), true, "focus is back on Reset link");
    ok(await ann.call("/api/bands/join", { code: oldCode }), "after Cancel the old link still works");

    await tap(RESET_LINK_BUTTON, "Reset link again");
    await until(`!!(${askNode})`, "the ask again", 5000);
    await tap(pageButton(WORDS.yes), "Yes, reset");
    await noticeHas("Link reset.", "the Link reset notice");
    assert.equal(await resets(), sent + 1, "Yes sent one reset");
    const stopped = await dana.call("/api/bands/join", { code: oldCode });
    assert.deepEqual([stopped.status, stopped.body.error], [410, "code-stopped"], `after Yes the old link is stopped (${js(stopped.body)})`);
    const fresh = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "the new invite").code as string;
    assert.notEqual(fresh, oldCode, "and Show as QR has a new one");
    ok(await dana.call("/api/bands/join", { code: fresh }), "which works");
    assert.equal(await site.evaluate<boolean>(`!!(${askNode})`), false, "the ask is gone after Yes");
    await until(`document.activeElement === ${RESET_LINK_BUTTON}`, "focus back on Reset link after Yes", 5000);
  });

  await check("reset ask screens 360-1280 px, day and stage", async () => {
    const colours: Record<string, string> = {};
    const sent = await resets();
    try {
      for (const width of [360, 390, 768, 1024, 1280])
        for (const look of ["day", "stage"] as const) {
          const where = `${width} px ${look}`;
          await size(width, width >= 1024 ? 800 : 844);
          await theme(look);
          await openInvite();
          const vw = await site.evaluate<number>("innerWidth");
          const reset = await box(pageButton(WORDS.resetLink));
          assert.ok(reset && reset.h >= 44 && reset.w >= 44 && reset.lines === 1 && reset.left >= 0 && reset.right <= vw, `Reset link is a one-line 44 px target at ${where} (${js(reset)})`);
          await tap(RESET_LINK_BUTTON, `Reset link at ${where}`);
          await until(`!!(${askNode})`, `the ask at ${where}`, 5000);
          const ask = await box(askNode);
          assert.ok(ask && ask.left >= 0 && ask.right <= vw && ask.h > 0, `the ask is on screen at ${where} (${js(ask)})`);
          for (const label of [WORDS.yes, WORDS.cancel]) {
            const b = await box(pageButton(label), false);
            assert.ok(b && b.h >= 44 && b.w >= 44 && b.lines === 1 && b.left >= 0 && b.right <= vw && b.hit, `${label} is a one-line 44 px target on screen at ${where} (${js(b)})`);
          }
          assert.equal(await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`), true, `no sideways scroll at ${where}`);
          colours[look] = await site.evaluate<string>(`getComputedStyle(${askNode}).color`);
          await shot(`reset-ask-${width}-${look}`);
          await tap(pageButton(WORDS.cancel), `Cancel at ${where}`);
          await until(`!(${askNode})`, `Cancel at ${where}`, 5000);
        }
      assert.notEqual(colours.day, colours.stage, `the ask follows the theme (${js(colours)})`);
      assert.equal(await resets(), sent, "looking at the ask everywhere reset nothing");
    } finally {
      await size(390);
      await site.evaluate(`delete document.documentElement.dataset.theme`);
    }
  });

  await check("reset asks: Yes with no signal", async () => {
    await openInvite();
    const held = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "Porch Band's invite before the Yes").code as string;
    const sent = await resets();
    await tap(RESET_LINK_BUTTON, "Reset link");
    await until(`!!(${askNode})`, "the ask", 5000);
    await offline(true);
    try {
      await tap(pageButton(WORDS.yes), "Yes, reset with no signal");
      await until(`(${pageAlert}).includes(${js(WORDS.offline)})`, "the connection error", 15000);
      await askClosedOnReset("the ask to close with Reset link enabled and focused");
      assert.ok(!(await site.evaluate<string>(pageNotice)).includes(WORDS.linkReset), "no Link reset notice");
    } finally {
      await offline(false);
    }
    await settle(1500);
    assert.equal(await resets(), sent + 1, "one reset was tried, and nothing is resent when the signal comes back");
    ok(await lee.call("/api/bands/join", { code: held }), "the old link still works, since nothing was reset");

    await tap(RESET_LINK_BUTTON, "Reset link once the signal is back");
    await until(`!!(${askNode}) && !(${pageButton(WORDS.yes)}).disabled`, "the ask again, ready for a tap", 5000);
    await tap(pageButton(WORDS.cancel), "Cancel");
    await askClosedOnReset("Cancel to close the ask");
  });

  await check("reset asks: demoted creator still resets; non-creator admin is refused not-creator", async () => {
    ok(await appCalls("/api/bands/make-admin", { bandId: porch, userId: ann.userId }), "Sam makes Ann an admin");
    const annInvite = await ann.call("/api/codes", { kind: "band", bandId: porch });
    assert.deepEqual([annInvite.status, annInvite.body.error], [403, "not-creator"], "non-creator admin Ann cannot mint an invite");
    const annReset = await ann.call("/api/bands/reset-link", { bandId: porch });
    assert.deepEqual([annReset.status, annReset.body.error], [403, "not-creator"], "non-creator admin Ann cannot reset the link");
    const beforeCode = ok(await appCalls("/api/codes", { kind: "band", bandId: porch }), "Sam's invite").code as string;
    await openInvite();
    const sent = await resets();
    await tap(RESET_LINK_BUTTON, "Reset link");
    await until(`!!(${askNode})`, "the ask", 5000);
    ok(await ann.call("/api/bands/remove-admin", { bandId: porch, userId: samId }), "Ann, on her phone, makes Sam a member");
    try {
      await tap(pageButton(WORDS.yes), "Yes, reset as demoted creator");
      await noticeHas(WORDS.linkReset, "demoted creator still resets the link");
      assert.equal(await resets(), sent + 1, "one reset was sent");
      const stopped = await terry.call("/api/bands/join", { code: beforeCode });
      assert.deepEqual([stopped.status, stopped.body.error], [410, "code-stopped"], "old link was stopped");
    } finally {
      ok(await ann.call("/api/bands/make-admin", { bandId: porch, userId: samId }), "Ann makes Sam an admin again");
    }
  });

  await check("no page errors", async () => {
    const errors = await app.errors();
    assert.deepEqual(
      errors.filter((line) => !/Failed to fetch|NetworkError|offline|AbortError/i.test(line)),
      [],
      "no page errors",
    );
  });
} finally {
  await site.close();
  await worker.dispose();
}

console.log(failed ? `check:removed-member-code: ${failed} failed` : "check:removed-member-code: all passed");
process.exit(failed ? 1 : 0);
