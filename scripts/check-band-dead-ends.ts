import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle, WIDTH } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * band-dead-ends (cook brief band-page-dead-ends): a band link that does not open shows a plain page with a way back,
 * and signing out on a band page shows no "not in this band" words. One case per evidence row, named by it:
 *
 * - malformed band id: `#/band/abc`, a 200-character id, a trailing slash and a `?query` (the Worker answers
 *   `400 bad-request`) show "This band isn't there any more." and Back to bands, never Loading or "Something went wrong".
 *   A well-formed id of no band (`404 no-band`) still lands on Bands with that notice, as before.
 * - 500 try again: `/api/bands/open` answering 500 shows the page with a Try again that reads the band again.
 * - sign out mid-read: Sign out while the band reads are slow, with PREVIEW_OPEN_ACCESS=1 and without it: no
 *   "not in this band" or "You left" words, ever.
 * - busy with nothing held: a refusal that is not a gone band (`429 busy`), with no band and no cache, shows its words,
 *   Try again and Back to bands, not Loading.
 * - never answers: `/api/bands/open` with no answer keeps the header and the offline words, not the gone page.
 * - removed after a shared-phone switch: one account opens the band and signs out, a real member opens it next on the
 *   same phone, an admin removes them, and they land on Bands with "You're not in this band any more."
 *
 * The page's band reads are held, slowed or answered by a `fetch` wrapper the page loads before the app. Signs a
 * browser in with a virtual passkey. Set SHOTS to a folder to save the dead-link page and the Try again page at 360,
 * 390, 768, 1024 and 1280 px, light (day) and dark (stage).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
const js = (value: unknown) => JSON.stringify(value);

const GONE_WORDS = "This band isn't there any more.";
const OFFLINE_WORDS = "Can't reach the server. Check your connection and try again.";
const RAW_WORDS = "Something went wrong";
const REMOVED_WORDS = "You're not in this band any more.";
const STRANGER_WORDS = /not in this band|You left/;

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * `__rules[path]` changes one API path's fetch: `hold` never answers (until the read gives up and aborts), `reply` answers
 * `status` and `body` without the server, `slow` sends at once and hands the answer over `ms` later, `late` sends only after `ms` (so with whatever cookie the phone holds by then). `__words` keeps every
 * `.bands-notice` text the page ever showed.
 */
const PAGE_SCRIPT = `
  window.__rules = {};
  window.__seen = [];
  window.__words = [];
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
    const rule = window.__rules[path];
    window.__seen.push({ path, rule: rule ? rule.kind : "" });
    if (!rule) return realFetch(input, init);
    if (rule.kind === "hold")
      return new Promise((_, fail) => init?.signal?.addEventListener("abort", () => fail(new DOMException("held", "AbortError"))));
    if (rule.kind === "reply")
      return Promise.resolve(new Response(JSON.stringify(rule.body), { status: rule.status, headers: { "content-type": "application/json" } }));
    if (rule.kind === "late") return new Promise((done) => setTimeout(done, rule.ms)).then(() => realFetch(input, init));
    const sent = realFetch(input, init);
    return new Promise((done) => setTimeout(done, rule.ms)).then(() => sent);
  };
  new MutationObserver(() => {
    for (const el of document.querySelectorAll(".bands-notice")) {
      const words = el.textContent.trim();
      if (words && !window.__words.includes(words)) window.__words.push(words);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
`;

let apiBase = "";
const site = await openSite(root, "check-band-dead-ends", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const vars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const open = await startApi({ ...vars, PREVIEW_OPEN_ACCESS: "1" });
const closed = await startApi({ ...vars, ACCOUNT_REQUIRED: "1" });

try {
  const app = await appPage(site);
  await site.send("Page.addScriptToEvaluateOnNewDocument", { source: PAGE_SCRIPT });

  const page = `document.querySelector(".band-page")`;
  const pageText = () => site.evaluate<string>(`${page}?.textContent ?? ""`);
  const buttons = () => site.evaluate<string[]>(`[...(${page}?.querySelectorAll("button") ?? [])].map((b) => b.textContent.trim())`);
  const hash = () => site.evaluate<string>("location.hash");
  const rules = (set: Record<string, object>) => site.evaluate(`window.__rules = ${js(set)}; true`);
  const words = () => site.evaluate<string[]>("window.__words");
  const forgetWords = () => site.evaluate("window.__words = []; true");
  const inPage = (path: string, body?: object) =>
    site.evaluate<{ status: number; body: { error?: string; bandId?: string; account?: { userId: string } } }>(
      `fetch(${js(path)}, ${body ? `{ method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }` : "{}"}).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const me = async () => (await inPage("/api/me")).body.account as { userId: string } | undefined;
  const toBands = async () => {
    await site.evaluate(`location.hash = "#/bands"`);
    await app.until(`!!document.querySelector(".bands-tab")`, "the Bands tab", 15000);
  };
  const goTo = async (to: string) => {
    await toBands();
    await site.evaluate(`location.hash = ${js(to)}`);
    await settle(100);
  };

  /** A browser that has never opened the app, pointed at `worker`, signed up with a passkey as `name`, holding one band. */
  const freshPlayer = async (worker: { base: string }, name: string, bandName: string) => {
    apiBase = worker.base;
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    await app.until(
      `!!document.querySelector(".shell-header [aria-label=Settings]") || document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`,
      "the library or sign-in screen",
      15000,
    );
    await app.signUp(name);
    const made = await inPage("/api/bands/create", { name: bandName });
    assert.equal(made.status, 200, `${name} makes ${bandName} (${js(made.body)})`);
    return made.body.bandId as string;
  };
  const onBand = (bandId: string, name: string) =>
    app.until(
      `${page}?.dataset.band === ${js(bandId)} && ${page}.querySelector("h2")?.textContent === ${js(name)} && !!${page}.querySelector(".bands-members")`,
      `${name}'s page with Members`,
      15000,
    );

  const bandId = await freshPlayer(open, "Dana Reed", "Dead Ends");
  await goTo(`#/band/${bandId}`);
  await onBand(bandId, "Dead Ends");

  await check(
    "malformed band id: #/band/abc, a 200-character id, a trailing slash and ?query show the band-gone page and Back to bands; a well-formed missing id still lands on Bands",
    async () => {
      const long = `band_${"x".repeat(195)}`;
      assert.equal(long.length, 200, "the long id is 200 characters");
      const links: [string, string][] = [
        ["#/band/abc", "abc"],
        [`#/band/${long}`, long],
        ["#/band/abc/", "abc"],
        ["#/band/abc?x=1", "abc"],
        [`#/band/${long}/?s=songs&utm=chat`, long],
      ];
      for (const [link, id] of links) {
        const answer = await inPage("/api/bands/open", { bandId: id });
        assert.deepEqual([answer.status, answer.body.error], [400, "bad-request"], `the Worker answers 400 bad-request for ${link}`);
        await goTo(link);
        const shown = await app
          .until(
            `(${page}?.textContent ?? "").includes(${js(GONE_WORDS)}) && [...${page}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Back to bands")`,
            "the band-gone page",
            10000,
          )
          .then(
            () => true,
            () => false,
          );
        assert.ok(
          shown,
          `${link}: "${GONE_WORDS}" and Back to bands within 10 s (page shows ${js(await pageText())}, buttons ${js(await buttons())})`,
        );
        await settle(600);
        const text = await pageText();
        assert.ok(!text.includes("Loading"), `${link}: no Loading (${js(text)})`);
        assert.ok(!text.includes(RAW_WORDS), `${link}: no raw "${RAW_WORDS}" (${js(text)})`);
        assert.ok(!(await site.evaluate<boolean>(`!!${page}.querySelector(".band-tabs")`)), `${link}: no band tabs for a band that is not there`);
        await app.click("Back to bands", page);
        await app.until(`location.hash === "#/bands" && !!document.querySelector(".bands-tab")`, `${link}: Bands after Back to bands`);
      }

      const missing = `band_${"Q".repeat(22)}`;
      const answer = await inPage("/api/bands/open", { bandId: missing });
      assert.deepEqual([answer.status, answer.body.error], [404, "no-band"], "a well-formed id of no band answers 404 no-band");
      await forgetWords();
      await goTo(`#/band/${missing}`);
      await app.until(
        `location.hash === "#/bands" && (document.querySelector(".bands-notice")?.textContent ?? "").includes(${js(GONE_WORDS)})`,
        "Bands with the band-gone notice, as before",
        15000,
      );
      assert.deepEqual(await app.errors(), [], "the page logged no errors");
    },
  );

  await check(
    "500 try again: /api/bands/open answering 500 shows the page with a Try again that reads the band again, not Loading and not the gone page",
    async () => {
      await forgetWords();
      await rules({ "/api/bands/open": { kind: "reply", status: 500, body: {} } });
      try {
        await goTo(`#/band/${bandId}`);
        const shown = await app
          .until(`[...(${page}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Try again")`, "a Try again button", 10000)
          .then(
            () => true,
            () => false,
          );
        assert.ok(shown, `a Try again button within 10 s (page shows ${js(await pageText())}, buttons ${js(await buttons())})`);
        const text = await pageText();
        assert.ok(text.includes(OFFLINE_WORDS), `the error words show (${js(text)})`);
        assert.ok(!text.includes("Loading"), `no Loading (${js(text)})`);
        assert.ok(!text.includes(GONE_WORDS), `not the gone page (${js(text)})`);
        assert.equal(await hash(), `#/band/${bandId}?s=members`, "the page stays on the band");
      } finally {
        await rules({});
      }
      await app.click("Try again", page);
      await onBand(bandId, "Dead Ends");
      assert.ok(!(await buttons()).includes("Try again"), "Try again leaves once the band reads");
      assert.deepEqual(await words(), [], "no notice on the way");
    },
  );

  await check(
    "busy with nothing held: /api/bands/open refused 429 busy, with no band and no cache, shows the words with Try again and Back to bands, not Loading",
    async () => {
      await forgetWords();
      await rules({ "/api/bands/open": { kind: "reply", status: 429, body: { error: "busy" } } });
      try {
        await goTo(`#/band/${bandId}`);
        const both = `["Try again", "Back to bands"].every((t) => [...(${page}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === t))`;
        const shown = await app.until(both, "Try again and Back to bands", 10000).then(
          () => true,
          () => false,
        );
        assert.ok(shown, `Try again and Back to bands within 10 s (page shows ${js(await pageText())}, buttons ${js(await buttons())})`);
        await settle(600);
        const text = await pageText();
        assert.ok(!text.includes("Loading"), `no Loading (${js(text)})`);
        assert.ok(!text.includes(GONE_WORDS), `not the gone page (${js(text)})`);
        assert.ok(!(await site.evaluate<boolean>(`!!${page}.querySelector("h2")`)), `no band header, since no band read (${js(text)})`);
        const said = await site.evaluate<string>(`${page}.querySelector(".account-error")?.textContent ?? ""`);
        assert.ok(said.length > 0, `the refusal's words show (${js(text)})`);
        assert.equal(await hash(), `#/band/${bandId}?s=members`, "the page stays on the band");
      } finally {
        await rules({});
      }
      await app.click("Try again", page);
      await onBand(bandId, "Dead Ends");
      assert.ok(!(await buttons()).includes("Back to bands"), "Back to bands leaves once the band reads");
      assert.deepEqual(await words(), [], "no notice on the way");
    },
  );

  await check("never answers:/api/bands/open with no answer keeps the header and the offline words, not the gone page", async () => {
    await forgetWords();
    await rules({ "/api/bands/open": { kind: "hold" } });
    try {
      await goTo(`#/band/${bandId}`);
      const shown = await app
        .until(`!!${page}?.querySelector("h2") && ${page}.textContent.includes(${js(OFFLINE_WORDS)})`, "the header and the offline words", 40000)
        .then(
          () => true,
          () => false,
        );
      assert.ok(shown, `the header and the offline words within 40 s (page shows ${js(await pageText())})`);
      const text = await pageText();
      assert.ok(!text.includes(GONE_WORDS) && !text.includes("Back to bands"), `not the gone page (${js(text)})`);
      assert.ok(!text.includes(RAW_WORDS), `no raw "${RAW_WORDS}" (${js(text)})`);
      assert.equal(await hash(), `#/band/${bandId}?s=members`, "the page stays on the band");
      assert.ok(
        (await site.evaluate<number>(`window.__seen.filter((s) => s.path === "/api/bands/open" && s.rule === "hold").length`)) > 0,
        "/api/bands/open was held",
      );
    } finally {
      await rules({});
    }
    assert.deepEqual(await words(), [], "no notice on the way");
    await goTo(`#/band/${bandId}`);
    await onBand(bandId, "Dead Ends");
  });

  /** Sign out from Settings while the page's band reads are slow, then watch the words for long after they land. */
  const signOutMidRead = async (bandOf: string, label: string) => {
    await goTo(`#/band/${bandOf}`);
    await onBand(bandOf, "Dead Ends");
    const before = await me();
    assert.ok(before, `${label}: signed in first`);
    await forgetWords();
    // The library and gigs answer late; the band read goes out only after Sign out, so the page that asked for it is gone when it lands.
    const slow = { kind: "slow", ms: 3000 };
    await rules({ "/api/bands/open": { kind: "late", ms: 5000 }, "/api/bands/library": slow, "/api/bands/gig/list": slow });
    await goTo(`#/band/${bandOf}`);
    await app.until(`!!${page}`, `${label}: the band page reading`);
    await app.openMenu();
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, `${label}: the account screen`);
    await app.click("Sign out");
    await settle(9000);
    await rules({});
    await settle(2000);
    const seen = await words();
    assert.ok(
      !seen.some((said) => STRANGER_WORDS.test(said)),
      `${label}: no "not in this band" or "You left" words after Sign out (seen ${js(seen)}, at ${await hash()})`,
    );
    assert.notEqual((await me())?.userId, before.userId, `${label}: the phone is no longer ${before.userId}`);
    return seen;
  };

  await check(
    'sign out mid-read: Sign out on a band page with slow band reads shows no "not in this band" words, with PREVIEW_OPEN_ACCESS=1 and without it',
    async () => {
      await signOutMidRead(bandId, "PREVIEW_OPEN_ACCESS=1");
      assert.ok(await me(), "PREVIEW_OPEN_ACCESS=1: the phone went on as its own preview account");
      await site.evaluate(
        `document.querySelector(".account-sheet") && [...document.querySelectorAll(".account-sheet button")].find((b) => b.textContent.trim() === "✕")?.click(); true`,
      );
      await app.closeMenu();

      const closedBand = await freshPlayer(closed, "Eli Park", "Dead Ends");
      await signOutMidRead(closedBand, "no preview");
      assert.equal(await me(), undefined, "no preview: the phone is signed out");
      await site.evaluate(`location.hash = ${js(`#/band/${closedBand}`)}`);
      await app.until(
        `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".account-sheet[data-step] .account-close") && !document.querySelector(".shell-header, .band-page")`,
        "no preview: the band link shows the sign-in wall with no close button and no app behind it",
        10000,
      );
      assert.ok(
        !(await site.evaluate<string>(`document.body.innerText ?? ""`)).includes("Dead Ends"),
        "no preview: nothing of the band shows behind the wall",
      );
      assert.ok(
        await site.evaluate<boolean>(
          `[...document.querySelectorAll(".account-sheet[data-step] button")].some((b) => b.textContent.trim() === "New here? Create an account")`,
        ),
        "no preview: the wall offers Create an account, never trapped",
      );
      apiBase = open.base;
    },
  );

  await check(
    "removed after a shared-phone switch: Jon opens the band and signs out, Kim (a real member) opens it on the same phone, the admin removes Kim, and Kim lands on Bands with the not-a-member words",
    async () => {
      const admin = await passwordPlayer(closed.base, origin, "Ivy Cole", "ivycole");
      const shared = (await admin.call("/api/bands/create", { name: "Shared Phone" })).body.bandId as string;
      const code = (await admin.call("/api/codes", { kind: "band", bandId: shared })).body.code as string;
      await freshPlayer(closed, "Jon Hale", "Jon Band");
      assert.equal((await inPage("/api/bands/join", { code })).status, 200, "Jon joins Shared Phone");
      await goTo(`#/band/${shared}`);
      await onBand(shared, "Shared Phone");
      await app.openMenu();
      await app.pick("Account");
      await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "Jon's account screen");
      await app.click("Sign out");
      await app.until(`document.querySelector(".account-sheet")?.dataset.step !== "account"`, "Jon signed out");
      await site.evaluate(
        `document.querySelector(".account-sheet") && [...document.querySelectorAll(".account-sheet button")].find((b) => b.textContent.trim() === "✕")?.click(); true`,
      );
      await app.closeMenu();
      // Kim signs in away from the band page, so the first band page Kim sees on this phone is this band, as a member.
      await site.evaluate(`location.hash = "#/songs"`);
      await settle(300);
      // Kim's own Face ID on the shared phone (as check:ux-invite-links does); no reload, so the app keeps running as it was.
      await site.send("WebAuthn.disable");
      await site.send("WebAuthn.enable");
      await site.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
      await app.signUp("Kim Lau").catch(async (error) => {
        const sheet = await site.evaluate<string>(
          `(() => { const s = document.querySelector(".account-sheet"); return s ? s.dataset.step + ": " + s.textContent : "no sheet"; })()`,
        );
        throw new Error(`${error instanceof Error ? error.message : String(error)} (sheet ${js(sheet.slice(0, 300))})`);
      });
      const kim = await me();
      assert.ok(kim, "Kim is signed in");
      assert.equal((await inPage("/api/bands/join", { code })).status, 200, "Kim joins Shared Phone");
      await goTo(`#/band/${shared}`);
      await onBand(shared, "Shared Phone");
      await forgetWords();
      assert.equal((await admin.call("/api/bands/remove", { bandId: shared, userId: kim.userId })).status, 200, "Ivy removes Kim");
      // Back in view: the page reads its gigs again, and the server now refuses Kim.
      await site.evaluate(`document.dispatchEvent(new Event("visibilitychange")); true`);
      const landed = await app.until(`location.hash === "#/bands"`, "Bands after the refusal", 20000).then(
        () => true,
        () => false,
      );
      assert.ok(landed, `Kim lands on Bands within 20 s (at ${await hash()}, page shows ${js(await pageText())})`);
      await settle(600);
      const seen = await words();
      assert.ok(seen.includes(REMOVED_WORDS), `Kim sees ${js(REMOVED_WORDS)} (seen ${js(seen)})`);
      apiBase = open.base;
    },
  );

  if (shots) {
    mkdirSync(shots, { recursive: true });
    const shotBand = await freshPlayer(open, "Fay Moss", "Dead Ends");
    const sizes: [number, number, boolean][] = [
      [360, 780, true],
      [WIDTH, 844, true],
      [768, 1024, false],
      [1024, 768, false],
      [1280, 800, false],
    ];
    const shoot = async (name: string) => {
      for (const theme of ["day", "stage"]) {
        for (const [width, height, mobile] of sizes) {
          await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
          await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}; true`);
          await settle(300);
          const wide = await site.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`);
          if (!wide) {
            failed += 1;
            console.log(`FAIL ${name} at ${width} px ${theme}: the page is wider than the screen`);
          }
          await app.shot(`${shots}/${name}-${width}-${theme}.png`);
        }
      }
      await site.send("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: 844, deviceScaleFactor: 2, mobile: true });
    };
    await goTo("#/band/abc");
    await app.until(`(${page}?.textContent ?? "").includes(${js(GONE_WORDS)})`, "the band-gone page for shots", 10000);
    await shoot("dead-link");
    await rules({ "/api/bands/open": { kind: "reply", status: 500, body: {} } });
    await goTo(`#/band/${shotBand}`);
    await app.until(
      `[...(${page}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Try again")`,
      "Try again for shots",
      10000,
    );
    await shoot("try-again");
    await rules({});
  }
} finally {
  await site.close();
  await open.worker.dispose();
  await closed.worker.dispose();
}

if (failed) {
  console.log(`check:band-dead-ends: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-dead-ends passed");
