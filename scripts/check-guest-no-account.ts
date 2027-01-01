import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * signin-guest-phone: a person with no account opens a guest invite, taps Join and is on the gig with no sign-in screen
 * at any step. Their phone holds only that gig and what its pass opens, with or without a signal, until the pass ends.
 * Every case drives the built app in headless Chrome (`CHROME` names the browser) against a real local Worker. Cases are
 * named by the evidence rows of docs/cooks/signin-guest-phone.md. Paths come from fileURLToPath and path.join so the
 * script runs on Windows and Linux.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = JSON.stringify;
const ENDED_BY_BAND = "This pass was ended by the band";
const PASS_ENDED = "This pass has ended";
const GUEST_KEY = "leadSheetsGuest";
/** The sign-in sheet only: src/account.tsx is the one sheet that sets `data-step`. The pass sheet shares the `account-sheet` look. */
const SIGN_IN = ".account-sheet[data-step]";
const OLD_SIGN_IN_LINE = "Sign in or create an account to join the gig as a guest.";

type Seed = { songs: (SongContent & { id: number; title: string })[] };
const seed = JSON.parse(readFileSync(join(root, "scripts", "fixtures", "seed-15.json"), "utf8")) as Seed;
const builtIn = seed.songs.slice(0, 6).map((song) => song.title);
const chart = (index: number, title: string): SongContent => {
  const { id: _id, ...song } = seed.songs[index];
  return { ...song, title, body: [{ heading: "Tag", lines: [{ chords: "G", lyrics: `${title} tag line` }] }, ...song.body] };
};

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

type Reply = { status: number; body: any };
const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
  return reply.body;
};
const newPassId = () => `pass_${randomBytes(16).toString("base64url")}`;
const today = () => new Date().toLocaleDateString("en-CA");

let apiBase = "";
const site = await openSite(root, "check-guest-no-account", () => apiBase).catch((error: Error) => {
  console.log(`FAIL the browser checks could start: ${error.message.split("\n")[0]}`);
  process.exit(1);
});
const origin = site.origin.replace("127.0.0.1", "localhost");
const apiVars = { APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER };
const workers: { dispose(): Promise<void> }[] = [];

/** One band on a Worker at `base`: Terry's band with tonight's gig of two charts, and the ways to make and list passes. */
async function bandOn(base: string) {
  const terry = await passwordPlayer(base, origin, "Terry Bass", `terry${randomBytes(3).toString("hex")}`);
  const bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
  const share = async (title: string, index: number) =>
    ok(await terry.call("/api/bands/library/share-song", { bandId, song: chart(index, title), choice: "public", localId: null }), `Terry shares ${title}`).songId as string;
  const songIds = [await share("Elks Opener", 0), await share("Elks Closer", 1)];
  const setlistId = ok(await terry.call("/api/bands/library/share-setlist", { bandId, name: "Friday set", songIds, tags: [], choice: "public", localId: null }), "Terry shares Friday set").setlistId as string;
  const gigId = ok(await terry.call("/api/bands/gig/plan", { bandId, setlistId, name: "Friday at the Elks", date: today(), lineup: [terry.userId], leader: terry.userId }), "Terry plans Friday at the Elks").gig.gigId as string;
  const makePass = async (name: string) =>
    ok(await terry.call("/api/bands/guests/create", { bandId, gigId, passId: newPassId(), name, canSeeChat: false, canSeeSetlists: false }), `a pass for ${name}`) as { code: string; link: string; pass: { passId: string } };
  const passOf = async (passId: string) => (ok(await terry.call("/api/bands/guests/list", { bandId, gigId }), "Terry lists the passes").passes as any[]).find((pass) => pass.passId === passId);
  return { terry, bandId, gigId, makePass, passOf };
}

let world: Awaited<ReturnType<typeof bandOn>>;
/** Points the app at a fresh Worker (`dayMs` shortens a guest's 7 days) with its own band. */
async function useWorker(extra: Record<string, string> = {}) {
  const started = await startApi({ ...apiVars, ...extra });
  workers.push(started.worker);
  apiBase = started.base;
  world = await bandOn(started.base);
}

try {
  await useWorker();
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    // __signIn records whether the sign-in sheet or its old guest line was ever in the page, from the very first frame.
    // __shown records whether a chart title of tonight's set was ever on screen.
    source: `window.__signIn = false; window.__shown = []; new MutationObserver(() => { if (document.querySelector(${js(SIGN_IN)}) || (document.body?.textContent ?? "").includes(${js(OLD_SIGN_IN_LINE)})) window.__signIn = true; const text = document.body?.textContent ?? ""; for (const title of ["Elks Opener", "Elks Closer"]) if (text.includes(title) && !__shown.includes(title)) __shown.push(title); }).observe(document, { childList: true, subtree: true, characterData: true });`,
  });
  const waitFor = async (expression: string, what: string, ms = 15000) => {
    for (const end = Date.now() + ms; Date.now() < end; await settle(100)) if (await site.evaluate<boolean>(expression).catch(() => false)) return;
    throw new Error(`timed out waiting for ${what} at ${await site.evaluate<string>("location.href").catch(() => "?")}`);
  };
  const bodyText = () => site.evaluate<string>(`document.body.textContent`);
  /** No sign-in screen now, and none since this page loaded. */
  const noSignIn = async (step: string) => {
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(${js(SIGN_IN)}) || window.__signIn`), false, `no sign-in screen at ${step}`);
  };
  const tap = async (start: string, scope = "document") => {
    const tapped = await site.evaluate<boolean>(`(() => { const el = [...(${scope}?.querySelectorAll("button, a") ?? [])].find((b) => b.textContent.trim().startsWith(${js(start)}) && !b.disabled); el?.click(); return !!el; })()`);
    assert.ok(tapped, `a button starting ${js(start)} to tap`);
    await settle();
  };
  /** Re-pin (signin-wall-on): the sign-in screen with no ✕ and nothing of the app behind it, a phone with no account and no pass where one is required. */
  const WALL = `(() => { const sheet = document.querySelector(${js(SIGN_IN)}); return sheet?.dataset.step === "start" && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
  const fresh = async () => {
    await site.send("Network.setBlockedURLs", { urls: [] });
    await site.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    await site.send("Page.navigate", { url: `${origin}/#/songs` });
    // Re-pin (signin-wall-on): a new phone with no account and no pass opens on the sign-in wall, not the library.
    await waitFor(WALL, "the sign-in wall on a new phone");
  };
  /** Opens `url` with the server unreachable, and proves it: a call to the API gets no answer at all. */
  const openWithNoSignal = async (url: string) => {
    await site.send("Network.setBlockedURLs", { urls: ["*/api/*", "*/c/*"] });
    await site.send("Page.navigate", { url });
    const probe = await site.evaluate<string>(`fetch("/api/auth/config").then((r) => "answered " + r.status, () => "no network")`);
    assert.equal(probe, "no network", "the server really is unreachable");
  };
  const guestRecord = () => site.evaluate<any>(`JSON.parse(localStorage.getItem(${js(GUEST_KEY)}) ?? "null")`);
  const packsOnPhone = () =>
    site.evaluate<{ gig: { gigId: string } }[]>(`(async () => {
      if (!(await indexedDB.databases()).some((db) => db.name === "mls-phone")) return [];
      const db = await new Promise((done, fail) => { const r = indexedDB.open("mls-phone"); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      try {
        if (!db.objectStoreNames.contains("gigPacks")) return [];
        return await new Promise((done, fail) => { const r = db.transaction("gigPacks").objectStore("gigPacks").getAll(); r.onsuccess = () => done(r.result); r.onerror = () => fail(r.error); });
      } finally { db.close(); }
    })()`);
  const passSheet = `document.querySelector(".guest-pass-sheet")`;
  const gigView = () => `document.querySelector(${js(`.gig-view[data-gig="${world.gigId}"]`)})`;
  const guestHome = `document.querySelector(".guest-home")`;
  const onGig = () => `location.hash === ${js(`#/gig/${world.bandId}/${world.gigId}`)} && !!${gigView()}`;

  /** A fresh phone with no account opens `link`, sees the pass sheet and joins, with no sign-in screen at any step. */
  const joinFresh = async (link: string, mark: string) => {
    await fresh();
    // Re-pin (signin-wall-on): before the link the phone is walled; from the link on (a new page) no sign-in screen shows at any step.
    assert.ok(await site.evaluate<boolean>(WALL), `${mark}: the sign-in wall before the link`);
    await site.send("Page.navigate", { url: link });
    await waitFor(`(${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest") || !!document.querySelector(${js(SIGN_IN)})`, `${mark}: the pass sheet`);
    await noSignIn(`${mark}: the landing`);
    await tap("Join as a guest", passSheet);
    await waitFor(onGig(), `${mark}: the gig view after Join`);
    await noSignIn(`${mark}: the gig view`);
  };
  /** On the gig view, downloads tonight's songs and waits for them. */
  const getReady = async () => {
    await waitFor(`[...(${gigView()}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Get ready") || (${gigView()}?.textContent ?? "").includes("Elks Opener")`, "Get ready or the songs");
    if (!(await site.evaluate<boolean>(`(${gigView()}?.textContent ?? "").includes("Elks Opener")`))) await tap("Get ready", gigView());
    await waitFor(`(${gigView()}?.textContent ?? "").includes("Elks Opener")`, "tonight's songs on the phone");
  };

  await check("join with no account", async () => {
    const made = await world.makePass("Robin");
    await joinFresh(made.link, "the link");
    const sheetWords = await site.evaluate<string>(`document.body.textContent`);
    assert.ok(!sheetWords.includes(OLD_SIGN_IN_LINE), "the old sign-in line is gone");
    const record = await guestRecord();
    assert.match(record?.guestId ?? "", /^guest_[A-Za-z0-9_-]{22}$/, "the phone keeps a guest id to label its data");
    assert.match(record?.claimKey ?? "", /^[A-Za-z0-9_-]{22}$/, "and the claim key it joined with");
    const pass = record.passes.find((held: any) => held.gigId === world.gigId);
    assert.ok(pass, "the pass is kept on the phone");
    assert.equal(pass.bandId, world.bandId);
    assert.equal(pass.bandName, "The Blue Notes");
    assert.equal(pass.gigName, "Friday at the Elks");
    assert.equal(typeof pass.acceptedAt, "number");
    assert.equal(typeof pass.expiresAt, "number");
    assert.deepEqual(pass.dismissed, [], "no reminder dismissed yet");
    const held = await world.passOf(made.pass.passId);
    assert.match(held.claimedBy ?? "", /^guest_/, "the pass is held by a guest, not an account");
    assert.equal(await site.evaluate<string | null>(`localStorage.getItem("leadSheetsSignedIn")`), null, "and no account is marked on the phone");

    // Input variants: the link with ?query, a trailing slash, and the same link opened twice.
    const queried = await world.makePass("Queried");
    await fresh();
    await site.send("Page.navigate", { url: `${queried.link}?from=text` });
    await waitFor(`(${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest") || /isn't working|isn't there|Something went wrong/.test(document.body.textContent)`, "the ?query link's answer");
    await noSignIn("the ?query link");
    assert.ok((await bodyText()).trim().length > 0, "the ?query link is no blank page");
    await site.evaluate("window.__beforeTrailingSlash = true");
    await site.send("Page.navigate", { url: `${queried.link}/` });
    await waitFor(`!window.__beforeTrailingSlash && ((${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest") || /isn't working|isn't there|Something went wrong/.test(document.body.textContent))`, "the trailing-slash link's answer");
    await noSignIn("the trailing-slash link");
    assert.ok((await bodyText()).trim().length > 0, "the trailing-slash link is no blank page");
    assert.ok((await bodyText()).includes("Join Friday at the Elks as a guest"), "and shows the same invite sheet");
    await joinFresh(queried.link, "opened once");
    await site.send("Page.navigate", { url: queried.link });
    await waitFor(`(${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest")`, "the pass sheet, opened twice");
    await noSignIn("opened twice");
    await tap("Join as a guest", passSheet);
    await waitFor(onGig(), "the gig view after the second Join");
    assert.ok(!(await bodyText()).includes("belongs to another account"), "the phone that holds the pass is not told it belongs to another");
    assert.equal((await guestRecord()).passes.filter((held: any) => held.gigId === world.gigId).length, 1, "one record for the pass, opened twice");

    // A link opened while another sheet is open: the sign-in sheet the visitor opened from Settings gives way to the pass sheet.
    const other = await world.makePass("Other sheet");
    await fresh();
    // Re-pin (signin-wall-on): signed out, the open sign-in sheet is the wall itself (no Settings to open it from).
    await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "the sign-in sheet the visitor sees");
    await site.send("Page.navigate", { url: other.link });
    await waitFor(`(${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest")`, "the pass sheet over the sign-in sheet");
    await noSignIn("a link opened while another sheet was open");
    await tap("Join as a guest", passSheet);
    await waitFor(onGig(), "the gig view");
    await noSignIn("the gig view after the other sheet");
  });

  await check("no signal", async () => {
    await joinFresh((await world.makePass("Offline")).link, "no signal");
    await getReady();
    await openWithNoSignal(`${origin}/?n=1#/songs`);
    await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "the guest home with no signal");
    assert.match(await site.evaluate<string>(`${guestHome}.textContent`), /Ends /, "it says when the pass ends");
    await noSignIn("the guest home with no signal");
    await tap("Open gig", guestHome);
    await waitFor(`${onGig()} && (${gigView()}.textContent ?? "").includes("Elks Opener")`, "the gig's songs from the phone with no signal");
    await tap("Open sheet", gigView());
    await waitFor(`location.hash.endsWith("/0") && document.body.textContent.includes("Elks Opener tag line")`, "the first chart from the phone with no signal");
    await noSignIn("the chart with no signal");
  });

  await check("join retried", async () => {
    const made = await world.makePass("Retry");
    await fresh();
    // The first claim reaches the Worker but its answer never comes back to the screen; the second goes through.
    // The stub goes on every new document, since the landing loads the page.
    const stub = await site.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `window.__claims = []; { const real = window.fetch; window.fetch = (input, init) => { if (String(input).includes("/api/guest/claim")) { __claims.push(JSON.parse(init.body)); const sent = real(input, init); return __claims.length === 1 ? sent.then(() => new Promise(() => {})) : sent; } return real(input, init); }; }`,
    });
    try {
      await site.send("Page.navigate", { url: made.link });
      await waitFor(`(${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest")`, "the pass sheet");
      await noSignIn("the landing");
      await tap("Join as a guest", passSheet);
      await waitFor(`/Can't reach the server/.test(${passSheet}?.textContent ?? "") && [...${passSheet}.querySelectorAll("button")].some((b) => /^(Join as a guest|Try again)$/.test(b.textContent.trim()) && !b.disabled)`, "the offline words and a way to try again", 30000);
      const held = await world.passOf(made.pass.passId);
      assert.match(held.claimedBy ?? "", /^guest_/, "the first claim did reach the Worker");
      const kept = await guestRecord();
      assert.match(kept?.claimKey ?? "", /^[A-Za-z0-9_-]{22}$/, "the claim key was kept before the request went out");
      await tap((await site.evaluate<boolean>(`[...${passSheet}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Join as a guest")`)) ? "Join as a guest" : "Try again", passSheet);
      if (!(await site.evaluate<boolean>(`location.hash.startsWith("#/gig/")`)) && (await site.evaluate<boolean>(`[...(${passSheet}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Join as a guest" && !b.disabled)`))) {
        await tap("Join as a guest", passSheet);
      }
      await waitFor(onGig(), "the gig view after the retry");
      const claims = await site.evaluate<{ code: string; claimKey?: string }[]>("window.__claims");
      assert.equal(claims.length, 2, "two claims went out");
      assert.ok(claims[0].claimKey && claims[0].claimKey === claims[1].claimKey, "the retry sent the same claim key");
      assert.equal(claims[0].claimKey, kept.claimKey, "the one kept on the phone");
      assert.ok(!(await bodyText()).includes("belongs to another account"), "no pass-claimed refusal");
      assert.equal((await world.passOf(made.pass.passId)).claimedBy, held.claimedBy, "one pass, held by the one guest");
      assert.equal((await guestRecord()).passes.filter((pass: any) => pass.gigId === world.gigId).length, 1, "one pass record on the phone");
      await noSignIn("the retry");
    } finally {
      await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: stub.identifier });
    }
  });

  await check("nothing else", async () => {
    await joinFresh((await world.makePass("Only the gig")).link, "nothing else");
    for (const route of ["#/songs", "#/setlists", "#/bands", "#/messages"]) {
      await site.evaluate(`location.hash = ${js(route)}`);
      await waitFor(`location.hash === ${js(route)} && (${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, `the guest home at ${route}`);
      await settle(300);
      const text = await bodyText();
      assert.ok(!(await site.evaluate<boolean>(`!!document.querySelector("[role=tablist], [data-nav=songs], [data-nav=setlists], [data-nav=bands]")`)), `no tabs and no section rows in the ☰ menu at ${route}`);
      assert.ok(!text.includes("My Songs"), `nothing of My Songs at ${route}`);
      for (const title of builtIn) assert.ok(!text.includes(title), `no built-in song (${title}) at ${route}`);
      assert.ok(!/\+ New band|Scan a code/.test(text), `no Bands screen at ${route}`);
      assert.ok(await site.evaluate<boolean>(`[...${guestHome}.querySelectorAll("button, a")].some((b) => b.textContent.trim() === "Create account")`), `Create account at ${route}`);
      await noSignIn(route);
    }
    await tap("Create account", guestHome);
    await waitFor(`!!document.querySelector(${js(SIGN_IN)})`, "the sign-in screen Create account opens");
    await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);
    await waitFor(`!document.querySelector(${js(SIGN_IN)}) && (${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, "the guest home again after the sign-in screen closes");
  });

  await check("pass over", async () => {
    // A Worker whose guest day is short, so an accepted pass ends about 30 s after Join.
    await useWorker({ GUEST_DAY_MS: String(Math.ceil(30_000 / 7)) });
    // While the gig view is open.
    await joinFresh((await world.makePass("Open view")).link, "pass over, view open");
    await getReady();
    const ends = (await guestRecord()).passes[0].expiresAt as number;
    assert.ok(ends > Date.now(), "the pass is live after Join");
    for (; Date.now() < ends + 800; ) await settle(250);
    await waitFor(`!(${gigView()}?.textContent ?? "").includes("Elks Opener") && document.body.textContent.includes(${js(PASS_ENDED)})`, "the charts off the open gig view and the ended words");
    await waitFor(`!(JSON.parse(localStorage.getItem(${js(GUEST_KEY)}) ?? "null")?.passes ?? []).length`, "the pass record gone");
    assert.equal((await packsOnPhone()).length, 0, "the pack gone from the phone");

    // While the app is closed.
    await joinFresh((await world.makePass("Closed app")).link, "pass over, app closed");
    await getReady();
    const closedEnds = (await guestRecord()).passes[0].expiresAt as number;
    await site.send("Page.navigate", { url: "about:blank" });
    for (; Date.now() < closedEnds + 800; ) await settle(250);
    await openWithNoSignal(`${origin}/?closed=1#/songs`);
    await app.library();
    await settle(800);
    assert.deepEqual(await site.evaluate<string[]>("window.__shown"), [], "no chart of the ended pass shows, not even for one frame");
    assert.equal(((await guestRecord())?.passes ?? []).length, 0, "the record gone on the next open");
    assert.equal((await packsOnPhone()).length, 0, "the pack gone on the next open");
    assert.ok(!(await bodyText()).includes("Friday at the Elks"), "nothing of the gig on the phone");

    // Revoked while away: the next open says the band ended the pass and offers Create account.
    await useWorker();
    const made = await world.makePass("Away");
    await joinFresh(made.link, "revoked while away");
    await getReady();
    await site.send("Page.navigate", { url: "about:blank" });
    ok(await world.terry.call("/api/bands/guests/revoke", { bandId: world.bandId, passId: made.pass.passId }), "Terry revokes the pass while the app is closed");
    await site.send("Page.navigate", { url: `${origin}/?away=1#/songs` });
    await waitFor(`document.body.textContent.includes(${js(ENDED_BY_BAND)})`, "the band-ended words on the next open");
    assert.ok(await site.evaluate<boolean>(`[...document.querySelectorAll("button, a")].some((b) => b.textContent.trim() === "Create account")`), "Create account is offered");
    await waitFor(`!(JSON.parse(localStorage.getItem(${js(GUEST_KEY)}) ?? "null")?.passes ?? []).length`, "the revoked pass's record gone");
    assert.equal((await packsOnPhone()).length, 0, "the revoked pass's pack gone");
    await noSignIn("revoked while away");
  });

  await check("shared phone", async () => {
    await joinFresh((await world.makePass("Shared")).link, "shared phone");
    await getReady();
    await site.evaluate(`location.hash = "#/songs"`);
    await waitFor(`!!${guestHome}`, "the guest home");
    await tap("Create account", guestHome);
    const steps = await app.signUp("Ann Shared");
    assert.ok(steps.length > 0, "Ann makes an account on the guest's phone");
    await waitFor(`!document.querySelector(".guest-home") && !!document.querySelector(".nav-menu-panel [data-nav=songs]")`, "the account's own app, no guest home");
    // Re-pin (signin-guest-keep fix round 1): a guest who makes an account while the pass is live keeps the gig under the
    // new account until the pass ends. The guest key goes, the gig opens as the account, and it stays with the account.
    await waitFor(`localStorage.getItem(${js(GUEST_KEY)}) === null`, "the guest key gone once the account is on the phone");
    await site.send("Page.navigate", { url: `${origin}/?ann=1#/gig/${world.bandId}/${world.gigId}` });
    await waitFor(`!!${gigView()}`, "the gig address, as the account");
    assert.equal(await site.evaluate<string | null>(`localStorage.getItem(${js(GUEST_KEY)})`), null, "no guest key while the account is signed in");
    await getReady();
    await waitFor(`(${gigView()}?.textContent ?? "").includes("Elks Opener")`, "the moved pass's charts, as the account");
    await site.send("Page.navigate", { url: `${origin}/?ann=3#/songs` });
    await app.library();
    assert.ok(!(await site.evaluate<boolean>(`!!document.querySelector(".guest-home")`)), "the account is shown its own app, not the guest home");
    await app.openMenu();
    await app.pick("Account");
    await waitFor(`document.querySelector(${js(SIGN_IN)})?.dataset.step === "account"`, "the account screen");
    await app.click("Sign out", `document.querySelector(${js(SIGN_IN)})`);
    await waitFor(`document.querySelector(${js(SIGN_IN)})?.dataset.step === "start"`, "signed out");
    // Re-pin (signin-wall-on): signed out where an account is required, the phone is on the sign-in wall (no ✕, no library);
    // the guest home must not come back there either.
    await waitFor(WALL, "the sign-in wall after sign-out");
    await settle(2500);
    assert.ok(!(await site.evaluate<boolean>(`!!document.querySelector(".guest-home")`)), "no guest home after sign-out: the pass went with the account");
    assert.equal(await site.evaluate<string | null>(`localStorage.getItem(${js(GUEST_KEY)})`), null, "the guest key stays gone after sign-out");
    assert.ok(await site.evaluate<boolean>(WALL), "the signed-out phone shows the sign-in wall");
    // Ann signs back in: the moved pass stayed with her account, not with the guest phone.
    await waitFor(`document.querySelector(${js(SIGN_IN)})?.dataset.step === "start"`, "the start screen");
    await app.click("Sign in with Face ID or fingerprint", `document.querySelector(${js(SIGN_IN)})`);
    await waitFor(`document.querySelector(${js(SIGN_IN)})?.dataset.step === "account" || !document.querySelector(${js(SIGN_IN)})`, "Ann signed back in");
    if (await site.evaluate<boolean>(`!!document.querySelector(${js(SIGN_IN)})`)) await app.click("✕", `document.querySelector(${js(SIGN_IN)})?.querySelector(".account-top")`);
    await app.closeMenu();
    await site.send("Page.navigate", { url: `${origin}/?ann=4#/gig/${world.bandId}/${world.gigId}` });
    await waitFor(`!!${gigView()}`, "the gig address, as Ann again");
    await getReady();
    await waitFor(`(${gigView()}?.textContent ?? "").includes("Elks Opener")`, "the gig still opens under Ann's account");
    assert.equal(await site.evaluate<string | null>(`localStorage.getItem(${js(GUEST_KEY)})`), null, "and no guest key came back");
  });

  await check("screens", async () => {
    const made = await world.makePass("Screens");
    await joinFresh((await world.makePass("Screens home")).link, "screens");
    const measure = (scope: string) =>
      site.evaluate<{ small: string[]; wrapped: string[]; page: number; width: number; bg: string; fancy: string[] }>(`(() => {
        const box = ${scope};
        const small = [...box.querySelectorAll("button, a")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.height < 44 || r.width < 44); }).map((el) => el.textContent.trim() + " " + Math.round(el.getBoundingClientRect().width) + "x" + Math.round(el.getBoundingClientRect().height));
        const rows = [...box.querySelectorAll("[data-row]")];
        const wrapped = rows.filter((row) => { const line = parseFloat(getComputedStyle(row).lineHeight) || 20; return [...row.children].some((child) => child.getBoundingClientRect().height > line * 1.6 && !child.matches("button, a")) || row.getBoundingClientRect().height > Math.max(48, line * 1.6) * 1.5; }).map((row) => row.textContent.trim());
        const fancy = [box, ...box.querySelectorAll("*")].filter((el) => { const s = getComputedStyle(el); return s.backgroundImage !== "none" || s.backdropFilter && s.backdropFilter !== "none"; }).map((el) => el.className);
        return { small, wrapped, page: document.documentElement.scrollWidth, width: innerWidth, bg: getComputedStyle(document.body).backgroundColor, fancy };
      })()`);
    const backgrounds: Record<string, string> = {};
    // Light is the app's Day theme and dark its default Stage theme (src/storage.ts THEMES), chosen in Settings and kept on the phone.
    for (const [theme, saved] of [["light", "day"], ["dark", "stage"]]) {
      await site.evaluate(`localStorage.setItem("leadSheetsTheme", ${js(saved)}); document.documentElement.dataset.theme = ${js(saved)}`);
      for (const width of [360, 390, 768, 1024, 1280]) {
        await site.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 768 });
        await site.evaluate(`location.hash = "#/songs"`);
        await waitFor(`(${guestHome}?.textContent ?? "").includes("Friday at the Elks")`, `the guest home at ${width} px ${theme}`);
        await settle(200);
        const home = await measure(guestHome);
        assert.deepEqual(home.small, [], `guest home controls are 44 px at ${width} px ${theme}`);
        assert.ok(home.page <= home.width, `the guest home fits ${width} px ${theme}`);
        assert.deepEqual(home.fancy, [], `no gradients or glassy panels on the guest home (${theme})`);
        if (width === 360) {
          assert.ok(await site.evaluate<boolean>(`${guestHome}.querySelectorAll("[data-row]").length > 0`), "the guest home has its rows");
          assert.deepEqual(home.wrapped, [], `one line per guest home row at 360 px ${theme}`);
        }
        backgrounds[theme] = home.bg;

        await site.send("Page.navigate", { url: made.link });
        await waitFor(`(${passSheet}?.textContent ?? "").includes("Join Friday at the Elks as a guest")`, `the pass sheet at ${width} px ${theme}`);
        await settle(200);
        const sheet = await measure(passSheet);
        assert.deepEqual(sheet.small, [], `pass sheet controls are 44 px at ${width} px ${theme}`);
        assert.ok(sheet.page <= sheet.width, `the pass sheet fits ${width} px ${theme}`);
        await tap("Not now", passSheet);
      }
    }
    assert.notEqual(backgrounds.light, backgrounds.dark, "the theme tokens change between light and dark");
  });
} catch (error) {
  failed += 1;
  console.log(`FAIL check:guest-no-account could not finish: ${error instanceof Error ? error.stack : String(error)}`);
} finally {
  await site.close().catch(() => {});
  for (const worker of workers) await worker.dispose().catch(() => {});
}

if (failed > 0) {
  console.log(`check:guest-no-account: ${failed} failed`);
  process.exit(1);
}
console.log("check:guest-no-account passed");
