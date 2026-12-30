import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { SongContent } from "../src/band-library-model.ts";
import { APP_NAME } from "../src/data-kinds.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";
import { answerMemberAsk, BAND_SECTION_NAMES, bandPageReady, bandSectionNames, bandSectionSelected, closeBandInvite, inviteShown, openBandSection, pickMemberAction } from "./nav-band.ts";
import { leaveScreen } from "./nav-shell.ts";

/**
 * Band page lands on Setlists (batch bands-redesign-20261222, wave 3).
 *
 * P1  #/band/<id> shows Setlists, hash stays, header "Groovist – <name>".
 * P2  no tab row, gig card, circles, or links to Songs/Gigs.
 * P3  rows show name, song count, updated date in server order.
 * P4  member opens setlist read-only, Live plays, song opens, return lands on band setlists.
 * P5  empty shows "No setlists yet." (present, not whole page).
 * P6  offline held rows + note + Try again once.
 * P7  old band setlists addresses open band setlists; mark link still marks Shared with me.
 * P8  ?s=songs and ?s=gigs render (gig card in Gigs); unknown ?s= shows Setlists.
 * P9  &invite=1 opens invite view via nav-band helpers and closes back.
 * P10 Members shows Creator on one row; all member actions work.
 * P11 removed/gone/signed-out/account-switch words unchanged.
 * P12 owner rename in the band shows in Mine, the same setlist.
 * P13 Shared with me unchanged.
 * R1  coming back to the page (visibilitychange) reads the library again: a rename and a new setlist show.
 * R2  an older library read landing after a newer one never puts old rows back.
 * R3  the return's read fails, the older one works: its rows show (Setlists, Songs).
 * R4  every read fails: offline words, one Try again, and it recovers (Setlists, Songs).
 * R5  no read ever answers: the same, past the 15 s read limit.
 * R6  the signal comes back with a setlist open, the band answering before the library: the view, the
 *     editor and its typed text stay (390 and 360 px), also when that library read then fails.
 * R7  a save refused because another phone saved first: the name field shows that phone's name, and the next name saves.
 * R8  a save that landed with its answer lost: Try again reads Saved, with no conflict words.
 * R9  the library refreshes behind an open editor after another phone saved: Enter, or Try again after a lost
 *     answer, is refused and never overwrites that phone's change.
 * G1  &invite=1 for a member who can't invite.  G2 the sharer's Edit of a band-only setlist.
 * G3  the open view's code can't load.
 * UI  360/390/768/1024/1280 px, light and dark, tap boxes >= 44 px, no horizontal scroll,
 *     for setlists (0, 2, 30 rows), opened setlist, Chat, Members, and unlinked Gigs.
 */

type Reply = { status: number; body: Record<string, any> };
type Player = Awaited<ReturnType<typeof passwordPlayer>>;

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const seed = JSON.parse(readFileSync(`${root}scripts/fixtures/seed-15.json`, "utf8")) as { songs: (SongContent & { id: number })[] };
const content = ({ id: _id, ...song }: SongContent & { id: number }): SongContent => song;
const chart = (title: string, artist: string, lyric: string): SongContent => ({
  ...content(seed.songs[0]),
  title,
  artist,
  body: [{ heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }] }],
});
const gigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const dayFromNow = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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

async function makeBand(creator: Player, name: string, members: Player[] = []) {
  const made = await creator.call("/api/bands/create", { name });
  assert.equal(made.status, 200, `create ${name}`);
  const bandId = made.body.bandId as string;
  const code = (await creator.call("/api/codes", { kind: "band", bandId })).body.code as string;
  for (const member of members) assert.equal((await member.call("/api/bands/join", { code })).status, 200, `${member.name} joins ${name}`);
  return { bandId, code };
}

let apiBase = "";
const site = await openSite(root, "check-band-page-setlists", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  const offline = (on: boolean) => site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const size = async (width: number, height = 844) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  await size(390);

  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(`fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`);
  const ok = async (path: string, body: object, what: string) => {
    const reply = await appCalls(path, body);
    assert.equal(reply.status, 200, `${what} (${js(reply.body)})`);
    return reply.body;
  };
  const page = (bandId: string) => `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
  const go = async (hash: string) => {
    await site.evaluate(`location.hash = ${js(hash)}`);
  };
  const goBand = async (bandId: string, hash = `#/band/${bandId}`) => {
    await go("#/songs");
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await go(hash);
    await app.until(`${bandPageReady(bandId)} && !${page(bandId)}.textContent.includes("Loading")`, `band page ready at ${hash}`, 15000);
  };
  const setlistRows = (bandId: string) =>
    site.evaluate<{ name: string; meta: string; id: string }[]>(
      `[...(${page(bandId)}?.querySelectorAll(".band-setlists .band-setlist-row") ?? [])].map((b) => ({ name: b.querySelector(".band-setlist-name")?.textContent.trim() ?? "", meta: b.querySelector(".band-setlist-meta")?.textContent.trim() ?? "", id: b.dataset.setlist ?? "" }))`,
    );
  // An open setlist has an address and no Back button; its name is a field with Edit on, and each change saves at once.
  const setHref = (bandId: string, setlistId: string) => `#/band/${bandId}?s=setlists&set=${setlistId}`;
  const phoneBack = async () => {
    await site.evaluate("history.back()");
    await settle();
  };
  const savedLine = (open: string) => `${open}?.querySelector(".band-setlist-saving [role=status]")?.textContent.trim() === "Saved"`;
  const nameField = (open: string) => `[...(${open}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === "Setlist name")?.control`;
  const typedName = (open: string) => site.evaluate<string | null>(`${nameField(open)}?.value ?? null`);
  const fillName = async (open: string, name: string) => {
    await site.evaluate(`(() => {
      const el = ${nameField(open)};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${js(name)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await settle();
  };
  const pressEnter = async (open: string) => {
    await site.evaluate(`${nameField(open)}.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))`);
    await settle();
  };
  const enterName = async (open: string, name: string) => {
    await fillName(open, name);
    await pressEnter(open);
  };
  const signOut = async () => {
    await app.openMenu();
    await app.until(`[...document.querySelectorAll(".settings [role=group][aria-label=Account] button")].some((b) => b.textContent.trim() === "Account")`, "Account row", 15000);
    await app.pick("Account");
    await app.until(`document.querySelector(".account-sheet")?.dataset.step === "account"`, "Account sheet");
    await app.click("Sign out", `document.querySelector(".account-sheet")`);
    await app.until(`!localStorage.getItem("leadSheetsSignedIn") && document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "signed out wall", 15000);
  };

  // Players: Terry creates The Low Tides (2 setlists + 1 gig), Empty Band (0 setlists), Big Band (30 setlists), and Gone Band.
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const dana = await passwordPlayer(base, origin, "Dana Drums", "danadrums");

  const tides = await makeBand(terry, "The Low Tides", [mike]);
  const s1 = (await terry.call("/api/bands/library/share-song", { bandId: tides.bandId, song: chart("Harbor Lights", "Terry Bass", "Harbor lights are low"), choice: "public" })).body.songId as string;
  const s2 = (await terry.call("/api/bands/library/share-song", { bandId: tides.bandId, song: chart("Salt Road", "Terry Bass", "Down the salt road home"), choice: "public" })).body.songId as string;
  // Share Zebra Set FIRST, then Alpha Set AFTER a small pause so server order (shared_at) is Zebra Set, Alpha Set (non-alphabetical).
  const zebraSet = (await terry.call("/api/bands/library/share-setlist", { bandId: tides.bandId, name: "Zebra Set", songIds: [s1, s2], tags: [], choice: "public" })).body.setlistId as string;
  await settle(25);
  const alphaSet = (await terry.call("/api/bands/library/share-setlist", { bandId: tides.bandId, name: "Alpha Set", songIds: [s1], tags: [], choice: "public" })).body.setlistId as string;
  const emptyBand = await makeBand(terry, "Empty Band");
  const bigBand = await makeBand(terry, "Big Band");
  const bigSong = (await terry.call("/api/bands/library/share-song", { bandId: bigBand.bandId, song: chart("Big Tune", "Terry Bass", "Thirty sets tonight"), choice: "public" })).body.songId as string;
  for (let i = 1; i <= 30; i += 1) {
    const r = await terry.call("/api/bands/library/share-setlist", { bandId: bigBand.bandId, name: `Set ${String(i).padStart(2, "0")}`, songIds: [bigSong], tags: [], choice: "public" });
    assert.equal(r.status, 200, `Big Band set ${i}`);
  }
  await terry.call("/api/chat/send", { roomId: tides.bandId, msgId: crypto.randomUUID().replace(/-/g, ""), text: "Soundcheck at six" });

  // Boot app, install SW for offline P6, and sign up Sam.
  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  await site.evaluate("Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise((done) => setTimeout(done, 20000, false))])");
  if (!(await site.evaluate<boolean>("!!navigator.serviceWorker.controller"))) await site.send("Page.reload");
  await app.until("!!navigator.serviceWorker?.controller", "service worker controller", 60000);
  await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall", 15000);
  await app.signUp("Sam Rivera");
  await app.library();
  const samId = (await site.evaluate<{ account: { userId: string } }>(`fetch("/api/me").then((r) => r.json())`)).account.userId;

  await ok("/api/bands/join", { code: tides.code }, "Sam joins The Low Tides");
  await ok("/api/bands/join", { code: emptyBand.code }, "Sam joins Empty Band");
  await ok("/api/bands/join", { code: bigBand.code }, "Sam joins Big Band");

  // Plan a gig in The Low Tides with Sam on lineup (so next-gig card exists in Gigs, and NOT on Setlists).
  const tidesGig = gigId();
  assert.equal(
    (await terry.call("/api/bands/gig/plan", { bandId: tides.bandId, setlistId: zebraSet, gigId: tidesGig, name: "Friday at the Elks", date: dayFromNow(3), lineup: [terry.userId, samId], leader: terry.userId })).status,
    200,
    "Terry plans Friday at the Elks",
  );

  // Sam creates his own band for P9 (invite), P10 (Creator + member actions), and P12 (owner rename in Mine).
  const samsBand = (await ok("/api/bands/create", { name: "Sam's Trio" }, "Sam creates Sam's Trio")).bandId as string;
  const samsCode = (await ok("/api/codes", { kind: "band", bandId: samsBand }, "Sam's invite code")).code as string;
  assert.equal((await mike.call("/api/bands/join", { code: samsCode })).status, 200, "Mike joins Sam's Trio");
  assert.equal((await dana.call("/api/bands/join", { code: samsCode })).status, 200, "Dana joins Sam's Trio");

  await check("P1 #/band/<id> shows Setlists, hash stays, header 'Groovist – <name>'", async () => {
    await goBand(tides.bandId);
    await app.until(`${bandSectionSelected(tides.bandId, "Setlists")} && ${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "Setlists rows on #/band/<id>", 15000);
    await settle(300);
    assert.equal(await site.evaluate<string>("location.hash"), `#/band/${tides.bandId}`, "hash stays #/band/<id>");
    assert.equal(await site.evaluate<string>(`document.querySelector(".shell-header .shell-title")?.textContent.trim() ?? ""`), `${APP_NAME} – The Low Tides`, "header reads Groovist – The Low Tides");
    assert.deepEqual(await bandSectionNames(site), [...BAND_SECTION_NAMES], "data-sections lists Setlists, Chat, Members");
    assert.deepEqual([...BAND_SECTION_NAMES], ["Setlists", "Chat", "Members"], "BAND_SECTION_NAMES is Setlists, Chat, Members");
    assert.equal(await site.evaluate<string>(`${page(tides.bandId)}.querySelector(".band-section-head")?.textContent.trim() ?? ""`), "Setlists", "section heading reads Setlists");
  });

  await check("P2 no tab row, gig card, circles, or links to Songs/Gigs", async () => {
    await goBand(tides.bandId);
    await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "Setlists loaded", 15000);
    const forbidden = await site.evaluate<{ tabs: number; nextGig: number; circles: number; badLinks: string[] }>(`(() => {
      const p = ${page(tides.bandId)};
      const badLinks = [...p.querySelectorAll("a, button")].map((el) => ({ text: el.textContent.trim(), href: el.getAttribute("href") ?? "" })).filter((x) => /^(Songs|Gigs)$/i.test(x.text) || /[?&]s=(songs|gigs)\\b/.test(x.href)).map((x) => x.text || x.href);
      return {
        tabs: p.querySelectorAll(".band-tabs, [role=tablist], [role=tab]").length,
        nextGig: p.querySelectorAll(".next-gig").length,
        circles: p.querySelectorAll(".band-status-faces, .band-status-face, .band-status-door").length,
        badLinks,
      };
    })()`);
    assert.deepEqual(forbidden, { tabs: 0, nextGig: 0, circles: 0, badLinks: [] }, "no tab row, gig card, circles, or Songs/Gigs links on band setlists");
  });

  await check("P3 rows show name, song count, updated date in server order", async () => {
    await goBand(tides.bandId);
    await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "two setlist rows", 15000);
    const rows = await setlistRows(tides.bandId);
    assert.deepEqual(rows.map((r) => r.name), ["Zebra Set", "Alpha Set"], "rows stay in server order (not alphabetical)");
    assert.match(rows[0].meta, /^2 songs · updated [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/, `Zebra Set meta (${js(rows[0].meta)})`);
    assert.match(rows[1].meta, /^1 song · updated [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/, `Alpha Set meta (${js(rows[1].meta)})`);
  });

  await check("P4 member opens setlist read-only, Live plays, song opens, return lands on band setlists", async () => {
    await goBand(tides.bandId);
    await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "two setlist rows", 15000);
    await site.evaluate(`${page(tides.bandId)}.querySelector('.band-setlist-row[data-name="Zebra Set"]').click()`);
    await app.until(`!!${page(tides.bandId)}.querySelector(".shared-setlist-open .band-setlist-view h3")`, "opened read-only setlist view", 15000);
    assert.equal(await site.evaluate<string>(`${page(tides.bandId)}.querySelector(".shared-setlist-open .band-setlist-view h3").textContent.trim()`), "Zebra Set", "setlist title");
    const buttons = await site.evaluate<string[]>(`[...${page(tides.bandId)}.querySelectorAll(".shared-setlist-open button")].map((b) => b.textContent.trim())`);
    assert.ok(buttons.includes("Live") && !buttons.includes("Back"), `Live and no Back (${js(buttons)})`);
    assert.ok(!buttons.includes("Edit"), `non-sharer member gets no Edit (${js(buttons)})`);
    await app.click("Live", `${page(tides.bandId)}.querySelector(".shared-setlist-open")`);
    await app.until(`[...document.querySelectorAll("[role=dialog] button")].some((b) => b.textContent.trim() === "Play Solo")`, "the Live sheet");
    await app.click("Play Solo");
    await app.until(`location.hash === ${js(`#/live/band/${tides.bandId}/${zebraSet}/0`)}`, "band Live hash", 15000);
    await app.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === "Harbor Lights"`, "first song opens in Live", 15000);
    await leaveScreen(site);
    await app.until(`location.hash === ${js(`#/band/${tides.bandId}`)} && ${bandSectionSelected(tides.bandId, "Setlists")}`, "return lands on band setlists", 15000);
    await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "band setlists rows shown after return", 15000);
  });

  await check("P5 empty shows 'No setlists yet.' (present, not whole page)", async () => {
    await goBand(emptyBand.bandId);
    await app.until(`${page(emptyBand.bandId)}.textContent.includes("No setlists yet.")`, "empty note on Empty Band", 15000);
    const seen = await site.evaluate<{ heading: string; sectionHead: string; emptyText: string; rows: number }>(`(() => {
      const p = ${page(emptyBand.bandId)};
      return {
        heading: p.querySelector(".band-page-top h2")?.textContent.trim() ?? "",
        sectionHead: p.querySelector(".band-section-head")?.textContent.trim() ?? "",
        emptyText: p.querySelector(".band-setlists-empty")?.textContent.trim() ?? "",
        rows: p.querySelectorAll(".band-setlists .band-setlist-row").length,
      };
    })()`);
    assert.deepEqual(seen, { heading: "Empty Band", sectionHead: "Setlists", emptyText: "No setlists yet.", rows: 0 }, "empty note is present inside the band page, not replacing it");
  });

  await check("P6 offline held rows + note + Try again once", async () => {
    await goBand(tides.bandId);
    await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "setlists held on phone before going offline", 15000);
    await settle(400);
    await offline(true);
    try {
      await site.evaluate(`window.__beforeReload = true; location.reload()`);
      await app.until(`!window.__beforeReload && ${bandPageReady(tides.bandId)}`, "band page reloaded offline", 15000);
      await app.until(`${page(tides.bandId)}.textContent.includes("Can't reach the server") && ${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "offline note and held rows", 15000);
      const rows = await setlistRows(tides.bandId);
      assert.deepEqual(rows.map((r) => r.name), ["Zebra Set", "Alpha Set"], "held rows shown in order offline");
      const tryAgainCount = await site.evaluate<number>(`[...${page(tides.bandId)}.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Try again").length`);
      assert.equal(tryAgainCount, 1, "Try again appears exactly once");
      await offline(false);
      await app.click("Try again", page(tides.bandId));
      await app.until(`!${page(tides.bandId)}.textContent.includes("Can't reach the server") && ${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "Try again recovers live rows", 15000);
    } finally {
      await offline(false);
    }
  });

  await check("P7 old band setlists addresses open band setlists; mark link still marks Shared with me", async () => {
    for (const hash of [`#/band/${tides.bandId}?s=setlists`, `#/band/${tides.bandId}/setlists`]) {
      await goBand(tides.bandId, hash);
      await app.until(`${bandSectionSelected(tides.bandId, "Setlists")} && ${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, `band setlists at ${hash}`, 15000);
      assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".shared-setlists")`), false, `${hash} does not redirect to Setlists > Shared with me`);
    }
    await go("#/songs");
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await go(`#/setlists?band=${tides.bandId}&setlist=${zebraSet}`);
    await app.until(`location.hash.startsWith("#/setlists") && !!document.querySelector('.shared-setlists[data-ready=true] .shared-setlist-row[aria-current=true][data-name="Zebra Set"]')`, "mark link still marks Shared with me", 15000);
  });

  await check("P8 ?s=songs and ?s=gigs render (gig card in Gigs); unknown ?s= shows Setlists", async () => {
    await goBand(tides.bandId, `#/band/${tides.bandId}?s=songs`);
    await app.until(`${bandSectionSelected(tides.bandId, "Songs")} && ${page(tides.bandId)}.querySelectorAll(".band-library-songs li").length === 2`, "Songs section renders band songs", 15000);
    assert.equal(await site.evaluate<number>(`${page(tides.bandId)}.querySelectorAll(".next-gig").length`), 0, "no gig card in Songs");

    await goBand(tides.bandId, `#/band/${tides.bandId}?s=gigs`);
    await app.until(`${bandSectionSelected(tides.bandId, "Gigs")} && ${page(tides.bandId)}.querySelector(".next-gig")?.dataset.nextGig === ${js(tidesGig)}`, "Gigs section renders next-gig card", 15000);
    assert.ok(await site.evaluate<boolean>(`!!${page(tides.bandId)}.querySelector(${js(`.gig-card[data-gig="${tidesGig}"]`)})`), "Gigs section renders the gig card");

    await goBand(tides.bandId, `#/band/${tides.bandId}?s=unknown-part`);
    await app.until(`${bandSectionSelected(tides.bandId, "Setlists")} && ${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "unknown ?s= shows Setlists", 15000);
  });

  await check("P9 &invite=1 opens invite sheet via nav-band helpers and closes back", async () => {
    await goBand(samsBand, `#/band/${samsBand}?invite=1`);
    await app.until(inviteShown(), "invite sheet opened by ?invite=1", 15000);
    await app.until(`!!document.querySelector(".codes-qr svg")`, "QR code rendered for creator", 15000);
    await closeBandInvite(site);
    await app.until(`!(${inviteShown()}) && ${bandSectionSelected(samsBand, "Setlists")}`, "Close dismisses invite sheet to Setlists", 15000);
    assert.equal(await site.evaluate<boolean>(`location.hash.includes("invite=1")`), false, "invite=1 cleared from hash on Close");

    await goBand(samsBand, `#/band/${samsBand}?s=members&invite=1`);
    await app.until(inviteShown(), "invite sheet opened by ?s=members&invite=1", 15000);
    await closeBandInvite(site);
    await app.until(`!(${inviteShown()}) && ${bandSectionSelected(samsBand, "Members")}`, "Close returns to Members", 15000);
    assert.equal(await site.evaluate<string>("location.hash"), `#/band/${samsBand}?s=members`, "hash returns to Members without invite=1");
  });

  await check("P10 Members shows Creator on one row; all member actions work", async () => {
    await goBand(samsBand);
    await openBandSection(site, samsBand, "Members");
    await app.until(`${bandSectionSelected(samsBand, "Members")} && ${page(samsBand)}.querySelectorAll(".bands-members li").length === 3`, "Members with 3 rows", 15000);
    assert.equal(await site.evaluate<string>(`${page(samsBand)}.querySelector(".band-section-head")?.textContent.trim() ?? ""`), "Members", "section heading reads Members");

    const creators = await site.evaluate<string[]>(`[...${page(samsBand)}.querySelectorAll(".bands-members li")].filter((li) => /\\bCreator\\b/.test(li.textContent)).map((li) => li.firstElementChild?.firstChild?.textContent.trim() ?? "")`);
    assert.deepEqual(creators, ["Sam Rivera"], "Creator label shown on exactly one row (the creator)");

    // Make admin on Mike
    const mikeRow = `[...${page(samsBand)}.querySelectorAll(".bands-members li")].find((li) => li.firstElementChild?.firstChild?.textContent.trim() === "Mike Keys")`;
    await pickMemberAction(site, mikeRow, "Make admin");
    await answerMemberAsk(site, mikeRow, "Yes, make admin");
    await app.until(`${page(samsBand)}.textContent.includes("Mike Keys is now an admin.")`, "Make admin works", 15000);

    // Remove Dana
    const danaRow = `[...${page(samsBand)}.querySelectorAll(".bands-members li")].find((li) => li.firstElementChild?.firstChild?.textContent.trim() === "Dana Drums")`;
    await pickMemberAction(site, danaRow, "Remove from band");
    await answerMemberAsk(site, danaRow, "Remove from band");
    await app.until(`${page(samsBand)}.textContent.includes("Removed Dana Drums.") && ${page(samsBand)}.querySelectorAll(".bands-members li").length === 2`, "Remove works", 15000);

    // Band settings opens at its own address, and the phone's Back closes it to Members
    await app.click("Band settings", page(samsBand));
    await app.until(`location.hash === ${js(`#/band/${samsBand}/settings`)} && ${page(samsBand)}?.dataset.view === "settings"`, "Band settings opens at its address", 15000);
    await site.evaluate("history.back()");
    await app.until(`${page(samsBand)}?.dataset.view === "band" && ${bandSectionSelected(samsBand, "Members")}`, "the phone's Back returns to the band's Members", 15000);

    // Message Mike opens DM room
    await pickMemberAction(site, mikeRow, "Message");
    await app.until(`location.hash.startsWith("#/messages/") && !!document.querySelector(".room")`, "Message opens DM room", 15000);

    // Leave a disposable band
    const leaveBand = await makeBand(terry, "Leave Check");
    await ok("/api/bands/join", { code: leaveBand.code }, "Sam joins Leave Check");
    await goBand(leaveBand.bandId, `#/band/${leaveBand.bandId}?s=members`);
    await app.until(`${page(leaveBand.bandId)}.querySelectorAll(".bands-members li").length === 2`, "Leave Check members", 15000);
    const leaveCreators = await site.evaluate<string[]>(`[...${page(leaveBand.bandId)}.querySelectorAll(".bands-members li")].filter((li) => /\\bCreator\\b/.test(li.textContent)).map((li) => li.firstElementChild?.firstChild?.textContent.trim() ?? "")`);
    assert.deepEqual(leaveCreators, ["Terry Bass"], "Terry is labelled Creator on Leave Check");
    await app.click("Leave band", page(leaveBand.bandId));
    await app.click("Yes, leave Leave Check", page(leaveBand.bandId));
    await app.until(`location.hash === "#/bands" && (document.querySelector(".bands-notice")?.textContent ?? "").includes("You left Leave Check.")`, "Leave band works", 15000);
  });

  await check("P12 a setlist shared from Mine is the band's, and the owner's rename in the band shows in Mine", async () => {
    // Sam creates an own setlist in Mine, shares it with Sam's Trio via builder, verifies it on #/band/<id>, renames it there, and finds the new name in Mine.
    await go("#/setlists");
    await app.until(`!!document.querySelector(".setlists-actions")`, "Setlists page", 15000);
    await app.click("+ New setlist");
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "New setlist"`, "New setlist builder", 15000);
    await site.evaluate(`(() => { const el = document.querySelector(".setlist-builder .setlist-builder-name"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "Porch Original"); el.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await app.click("Save", `document.querySelector(".setlist-builder")`);
    await app.until(`document.querySelector(".setlist-builder h2")?.textContent.trim() === "Porch Original"`, "Porch Original created", 15000);
    await app.click("Share with a band", `document.querySelector(".setlist-builder")`);
    await app.until(`[...document.querySelectorAll(".setlist-builder button")].some((b) => b.textContent.trim().startsWith("Sam's Trio"))`, "Sam's Trio in share list", 15000);
    await site.evaluate(`[...document.querySelectorAll(".setlist-builder button")].find((b) => b.textContent.trim().startsWith("Sam's Trio")).click()`);
    await app.click("Public", `document.querySelector(".setlist-builder")`);
    await app.click("Share", `document.querySelector(".setlist-builder")`);
    await app.until(`(document.querySelector(".setlist-builder-shares")?.textContent ?? "").includes("Shared with Sam's Trio")`, "Porch Original shared with Sam's Trio", 20000);
    await site.evaluate(`document.querySelector(".setlist-builder-close").click()`);
    await app.until(`!document.querySelector(".setlist-builder")`, "builder closed");

    await goBand(samsBand);
    await app.until(`${page(samsBand)}.querySelectorAll(".band-setlists .band-setlist-row").length === 1`, "Porch Original on band page", 15000);
    assert.deepEqual((await setlistRows(samsBand)).map((r) => r.name), ["Porch Original"], "initial setlist name on band page");

    const open = `${page(samsBand)}?.querySelector(".shared-setlist-open")`;
    await site.evaluate(`${page(samsBand)}.querySelector('.band-setlist-row[data-name="Porch Original"]').click()`);
    await app.until(`[...(${open}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Edit")`, "Edit for the owner", 15000);
    await app.click("Edit", open);
    await enterName(open, "Porch Renamed");
    await app.until(savedLine(open), "Saved in the bar", 15000);

    await go("#/setlists");
    await app.until(`[...document.querySelectorAll(".setlists-mine .setlist-name-btn")].some((b) => b.textContent.trim() === "Porch Renamed")`, "the new name in Mine", 20000);
    assert.equal(await site.evaluate<boolean>(`[...document.querySelectorAll(".setlists-mine .setlist-name-btn")].some((b) => b.textContent.trim() === "Porch Original")`), false, "one setlist, not two");
  });

  await check("P13 Shared with me unchanged", async () => {
    await go("#/setlists");
    await app.until(`!!document.querySelector('.shared-setlists[data-ready=true] .shared-setlist-row[data-name="Zebra Set"]')`, "Zebra Set still in Shared with me", 15000);
    const byLine = await site.evaluate<string>(`document.querySelector('.shared-setlist-row[data-name="Zebra Set"] .shared-setlist-by')?.textContent.trim() ?? ""`);
    assert.equal(byLine, "Shared by Terry Bass · The Low Tides", "Shared with me row subtitle unchanged");
    await site.evaluate(`document.querySelector('.shared-setlist-row[data-name="Zebra Set"]').click()`);
    await app.until(`document.querySelector(".shared-setlist-open .band-setlist-view h3")?.textContent.trim() === "Zebra Set"`, "Shared with me opens read-only view", 15000);
    assert.equal(await site.evaluate<string>("location.hash"), setHref(tides.bandId, zebraSet), "at the setlist's address in its band");
    await phoneBack();
    await app.until(`!document.querySelector(".shared-setlist-open") && !!document.querySelector(".shared-setlists")`, "the phone's Back returns to Shared with me", 15000);
  });

  // ---- Reads that land late, fail or never answer (R), on a band of their own so no other case's row counts move.
  const backBand = await makeBand(terry, "Back Again");
  await ok("/api/bands/join", { code: backBand.code }, "Sam joins Back Again");
  const backSong = (await terry.call("/api/bands/library/share-song", { bandId: backBand.bandId, song: chart("Ferry Bell", "Terry Bass", "Ring the ferry bell"), choice: "public" })).body.songId as string;
  const shareSet = async (name: string) => {
    const reply = await terry.call("/api/bands/library/share-setlist", { bandId: backBand.bandId, name, songIds: [backSong], tags: [], choice: "public" });
    assert.equal(reply.status, 200, `Terry shares ${name}`);
    return reply.body.setlistId as string;
  };
  const backSet = await shareSet("Dock Set");
  const renameSet = async (name: string) => {
    const now = (await terry.call("/api/bands/library", { bandId: backBand.bandId })).body.setlists.find((row: { setlistId: string }) => row.setlistId === backSet);
    const reply = await terry.call("/api/bands/library/edit-setlist", { bandId: backBand.bandId, setlistId: backSet, base: now.rev, name, songIds: now.songIds, tags: now.tags });
    assert.equal(reply.status, 200, `Terry renames the set to ${name} (${js(reply.body)})`);
  };
  const back = page(backBand.bandId);
  const backNames = `[...(${back}?.querySelectorAll(".band-setlists .band-setlist-name") ?? [])].map((n) => n.textContent.trim())`;
  const comeBack = () => site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
  const offlineShown = `${back}.textContent.includes("Can't reach the server") && !${back}.textContent.includes("Loading") && [...${back}.querySelectorAll("button")].filter((b) => b.textContent.trim() === "Try again").length === 1`;

  /** Holds every answer to the band's library read in `__lib`, in the order asked, until a case lets it answer or fails it. `__bandAnswered` says its band read came back. */
  const holdReads = (bandId = backBand.bandId) =>
    site.evaluate(`(() => {
      const real = (window.__realFetch ??= window.fetch);
      const lib = (window.__lib = []);
      window.__bandAnswered = false;
      window.fetch = (input, init) => {
        const reply = real(input, init);
        if (!String(init?.body).includes(${js(bandId)})) return reply;
        if (input === "/api/bands/open") reply.then((r) => r.ok && (window.__bandAnswered = true), () => {});
        if (input !== "/api/bands/library") return reply;
        const held = { answered: false };
        reply.then(() => (held.answered = true), () => {});
        lib.push(held);
        return new Promise((resolve, reject) => {
          held.works = () => void reply.then(resolve, reject);
          held.fails = () => reject(new TypeError("Failed to fetch"));
        });
      };
    })()`);
  const freeReads = () => site.evaluate(`void (window.fetch = window.__realFetch ?? window.fetch)`);
  /** The band answered and its library read is still out, so the section says Loading. Returns how many reads are out. */
  const openHeld = async (hash: string) => {
    await go("#/songs");
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    await settle(500);
    await holdReads();
    await go(hash);
    await app.until(`!!${back}?.textContent.includes("Loading") && window.__lib.length > 0 && window.__lib.every((held) => held.answered)`, `library reads held at ${hash}`, 15000);
    await settle(500);
    return site.evaluate<number>("window.__lib.length");
  };
  /** Comes back to the page with `out` reads still held and waits for the read that asks for. */
  const comeBackHeld = async (out: number) => {
    await comeBack();
    await app.until(`window.__lib.length === ${out + 1} && window.__lib[${out}].answered`, "the return asks for the library again", 5000);
  };

  await check("R1 return refresh: a setlist renamed and one added on the server show when the page comes back, with no reload", async () => {
    await goBand(backBand.bandId);
    await app.until(`${js(js(["Dock Set"]))} === JSON.stringify(${backNames})`, "Dock Set on the band page", 15000);
    await settle(500);
    await site.evaluate(`window.__sameLoad = true`);
    await renameSet("Pier Set");
    await shareSet("Late Set");
    await settle(500);
    assert.deepEqual(await site.evaluate<string[]>(backNames), ["Dock Set"], "nothing changes on screen before the return");
    await comeBack();
    await app.until(`${js(js(["Pier Set", "Late Set"]))} === JSON.stringify(${backNames})`, "the renamed and the added setlist after the return", 15000);
    assert.equal(await site.evaluate<boolean>("window.__sameLoad === true"), true, "the page never reloaded");
  });

  await check("R2 overtaken read: an older answer landing after the newer one never puts the old name back", async () => {
    try {
      const out = await openHeld(`#/band/${backBand.bandId}`);
      await renameSet("Harbor Set");
      await comeBackHeld(out);
      await site.evaluate(`window.__lib[${out}].works()`);
      await app.until(`${backNames}[0] === "Harbor Set"`, "the new name from the newer read", 10000);
      await site.evaluate(`window.__lib.slice(0, ${out}).forEach((held) => held.works())`);
      await settle(800);
      assert.deepEqual(await site.evaluate<string[]>(backNames), ["Harbor Set", "Late Set"], "the new name stays once the older read lands");
    } finally {
      await freeReads();
    }
  });

  const SHOWN = {
    Setlists: { hash: `#/band/${backBand.bandId}`, rows: `${back}.querySelectorAll(".band-setlists .band-setlist-row").length === 2` },
    Songs: { hash: `#/band/${backBand.bandId}?s=songs`, rows: `${back}.querySelectorAll(".band-library-songs li").length === 1` },
  };
  for (const [name, { hash, rows }] of Object.entries(SHOWN)) {
    const live = `${rows} && !${back}.textContent.includes("Can't reach the server") && !${back}.textContent.includes("Loading")`;
    await check(`R3 ${name}: the return's read fails and the older one works, so its rows show`, async () => {
      try {
        const out = await openHeld(hash);
        await comeBackHeld(out);
        await site.evaluate(`window.__lib[${out}].fails()`);
        await settle(300);
        // Free first: Songs asks once more when its rows first show.
        await freeReads();
        await site.evaluate(`window.__lib.slice(0, ${out}).forEach((held) => held.works())`);
        await app.until(live, `${name} rows from the older read`, 10000);
      } finally {
        await freeReads();
      }
    });

    await check(`R4 ${name}: every read fails, so the offline words and one Try again show, and Try again recovers`, async () => {
      try {
        const out = await openHeld(hash);
        await comeBackHeld(out);
        await site.evaluate(`window.__lib[${out}].fails()`);
        await settle(300);
        await site.evaluate(`window.__lib.slice(0, ${out}).forEach((held) => held.fails())`);
        await app.until(offlineShown, `${name} offline words with one Try again`, 10000);
        await freeReads();
        await app.click("Try again", back);
        await app.until(live, `${name} rows after Try again`, 15000);
      } finally {
        await freeReads();
      }
    });
  }

  await check("R5 no read ever answers: past the 15 s limit the offline words and Try again show, and Try again recovers", async () => {
    try {
      await comeBackHeld(await openHeld(`#/band/${backBand.bandId}`));
      await app.until(offlineShown, "offline words with one Try again past the read limit", 22000);
      await freeReads();
      await app.click("Try again", back);
      await app.until(SHOWN.Setlists.rows, "rows after Try again", 15000);
    } finally {
      await freeReads();
    }
  });

  await check("G1 &invite=1 for a member who is not the creator says who can invite, and Close returns to Setlists", async () => {
    await goBand(tides.bandId, `#/band/${tides.bandId}?invite=1`);
    await app.until(`${inviteShown()} && (document.querySelector(".band-invite-sheet")?.textContent ?? "").includes("Only Terry Bass can invite to this band. Ask them for the link.")`, "who can invite", 15000);
    assert.equal(await site.evaluate<number>(`document.querySelectorAll(".codes-qr").length`), 0, "no QR code for a member who can't invite");
    await closeBandInvite(site);
    await app.until(`!(${inviteShown()}) && ${bandSectionSelected(tides.bandId, "Setlists")}`, "Close returns to Setlists", 15000);
    assert.equal(await site.evaluate<string>("location.hash"), `#/band/${tides.bandId}`, "invite=1 is gone from the address");
  });

  await check("G2 a setlist its sharer holds only in the band: Edit on the band page renames it and the row follows", async () => {
    const own = (await ok("/api/bands/create", { name: "Sam Solo" }, "Sam creates Sam Solo")).bandId as string;
    await ok("/api/bands/library/share-setlist", { bandId: own, name: "Old Porch", songIds: [], tags: [], choice: "public" }, "Sam shares Old Porch");
    const open = `${page(own)}.querySelector(".shared-setlist-open")`;
    await goBand(own);
    await app.until(`!!${page(own)}.querySelector('.band-setlist-row[data-name="Old Porch"]')`, "Old Porch row", 15000);
    await site.evaluate(`${page(own)}.querySelector('.band-setlist-row[data-name="Old Porch"]').click()`);
    await app.until(`[...(${open}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Edit")`, "Edit for the sharer", 15000);
    await app.click("Edit", open);
    await enterName(open, "New Porch");
    await app.until(savedLine(open), "Saved in the bar", 15000);
    await phoneBack();
    await app.until(`!${open} && !!${page(own)}.querySelector('.band-setlist-row[data-name="New Porch"]')`, "the row has the new name", 15000);
  });

  /** Sam's own band with one setlist that lives only in the band, opened from the rows this phone holds with no signal.
   * Then the signal is back: the band answers and its library read is held in `__lib`. */
  const openThenSignal = async (bandName: string, setName: string, beforeSignal: (open: string) => Promise<void>) => {
    const own = (await ok("/api/bands/create", { name: bandName }, `Sam creates ${bandName}`)).bandId as string;
    await ok("/api/bands/library/share-setlist", { bandId: own, name: setName, songIds: [], tags: [], choice: "public" }, `Sam shares ${setName}`);
    const row = `${page(own)}?.querySelector('.band-setlist-row[data-name="${setName}"]')`;
    const open = `${page(own)}?.querySelector(".shared-setlist-open")`;
    const editShown = `[...(${open}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Edit")`;
    await goBand(own);
    await app.until(`!!${row}`, `${setName} row`, 15000);
    // Once with a signal, so the view's code is on the phone.
    await site.evaluate(`${row}.click()`);
    await app.until(editShown, "the view opens with a signal", 15000);
    await phoneBack();
    await app.until(`!${open} && !!${row}`, "back to the rows", 15000);
    await settle(400);
    await offline(true);
    await site.evaluate(`window.__beforeReload = true; location.reload()`);
    await app.until(`!window.__beforeReload && !!${row} && ${page(own)}.textContent.includes("Can't reach the server")`, "the held row with no signal", 20000);
    await site.evaluate(`${row}.click()`);
    await app.until(editShown, "the view opens with no signal", 15000);
    await beforeSignal(open);
    await holdReads(own);
    await offline(false);
    await comeBack();
    await app.until(`window.__bandAnswered && window.__lib.length > 0`, "the band answers with its library read held", 15000);
    await settle(500);
    return { own, open };
  };
  const libraryLands = async (own: string) => {
    await site.evaluate(`window.__lib.forEach((held) => held.works())`);
    await app.until(`![...${page(own)}.querySelectorAll("button")].some((b) => b.textContent.trim() === "Try again")`, "the library lands", 10000);
    await settle(500);
  };
  const typeName = (name: string) => async (open: string) => {
    if (!(await site.evaluate<boolean>(`!!${nameField(open)}`))) await app.click("Edit", open);
    await fillName(open, name);
    assert.equal(await typedName(open), name, "the name is typed");
  };
  const signalCase = (name: string, run: () => Promise<void>) =>
    check(name, async () => {
      try {
        await run();
      } finally {
        await offline(false);
        await freeReads();
        await size(390);
      }
    });

  for (const width of [390, 360]) {
    await signalCase(`R6 ${width} px: the signal comes back with the editor open, the band before the library, and the typed name stays and saves`, async () => {
      await size(width);
      const typed = `Typed ${width}`;
      const { own, open } = await openThenSignal(`Sam Signal ${width}`, "Attic Set", typeName(typed));
      assert.equal(await typedName(open), typed, "the typed name once the band answers and the library has not");
      await libraryLands(own);
      assert.equal(await typedName(open), typed, "the typed name once the library lands");
      await freeReads();
      await pressEnter(open);
      await app.until(savedLine(open), "Saved in the bar", 15000);
      await phoneBack();
      await app.until(`!${open} && !!${page(own)}.querySelector('.band-setlist-row[data-name="${typed}"]')`, "the row has the typed name", 15000);
    });
  }

  await signalCase("R6 read-only: the signal comes back with a setlist open, the band before the library, and it stays open", async () => {
    const { own, open } = await openThenSignal("Sam Signal View", "Cellar Set", async () => {});
    const heading = () => site.evaluate<string | null>(`${open}?.querySelector(".band-setlist-view h3")?.textContent.trim() ?? null`);
    assert.equal(await heading(), "Cellar Set", "the open setlist once the band answers and the library has not");
    await libraryLands(own);
    assert.equal(await heading(), "Cellar Set", "the open setlist once the library lands");
  });

  await signalCase("R6 library fails: the band answers, its library read fails, and the typed name stays", async () => {
    const { open } = await openThenSignal("Sam Signal Lost", "Garage Set", typeName("Typed Lost"));
    await site.evaluate(`window.__lib.forEach((held) => held.fails())`);
    await settle(500);
    assert.equal(await typedName(open), "Typed Lost", "the typed name once the library read fails");
  });

  // ---- Two phones on Sam's account (R7 to R9): the other phone is a direct call with the same session, which this page never hears of.
  const REFUSED = "Someone in the band changed it first. This is the latest; make your change again.";
  const pairBand = (await ok("/api/bands/create", { name: "Sam Two Phones" }, "Sam creates Sam Two Phones")).bandId as string;
  const pairOpen = `${page(pairBand)}?.querySelector(".shared-setlist-open")`;
  /** In the bar's status line, or under the name field for a name typed before the other phone's came in. */
  const refusedWords = `[...(${pairOpen}?.querySelectorAll(".band-setlist-saving [role=status], .band-setlist-name-edit [role=alert]") ?? [])].some((el) => el.textContent.includes(${js(REFUSED)}))`;
  const onServer = async (setlistId: string) =>
    (await ok("/api/bands/library", { bandId: pairBand }, "the band's library")).setlists.find((row: { setlistId: string }) => row.setlistId === setlistId) as { name: string; rev: number; songIds: string[]; tags: string[] };
  const otherPhoneSaves = async (setlistId: string, name: string) => {
    const now = await onServer(setlistId);
    await ok("/api/bands/library/edit-setlist", { bandId: pairBand, setlistId, base: now.rev, name, songIds: now.songIds, tags: now.tags }, `the other phone saves ${name}`);
  };
  /** Shares `setName`, opens it on the band page and types `typed` in its editor. */
  const editOnPage = async (setName: string, typed: string) => {
    const setlistId = (await ok("/api/bands/library/share-setlist", { bandId: pairBand, name: setName, songIds: [], tags: [], choice: "public" }, `Sam shares ${setName}`)).setlistId as string;
    const row = `${page(pairBand)}?.querySelector('.band-setlist-row[data-name="${setName}"]')`;
    await goBand(pairBand);
    await app.until(`!!${row}`, `${setName} row`, 15000);
    await site.evaluate(`${row}.click()`);
    await app.until(`[...(${pairOpen}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Edit")`, "the open view with Edit", 15000);
    await typeName(typed)(pairOpen);
    return setlistId;
  };
  /** Enter in the name field: a save whose request lands on the server and whose answer never reaches the page. */
  const saveLosesAnswer = async (setlistId: string, typed: string) => {
    await site.evaluate(`(() => {
      const real = (window.__realFetch ??= window.fetch);
      window.fetch = async (input, init) => {
        const reply = await real(input, init);
        if (input === "/api/bands/library/edit-setlist") throw new TypeError("Failed to fetch");
        return reply;
      };
    })()`);
    await pressEnter(pairOpen);
    await app.until(`[...(${pairOpen}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "Try again")`, "Try again after the lost answer", 15000);
    await freeReads();
    assert.equal((await onServer(setlistId)).name, typed, "the save landed on the server");
    assert.equal(await typedName(pairOpen), typed, "the editor keeps the typed name");
  };
  const refusedShowing = async (name: string) => {
    await app.until(refusedWords, "the refusal words", 15000);
    await app.until(`${nameField(pairOpen)}?.value === ${js(name)}`, `the name field reads ${name} with the refusal words`, 10000);
    assert.equal(await site.evaluate<boolean>(refusedWords), true, "the refusal words stay beside the latest name");
  };
  /** The name field holds `shown`; a new name saves, and the row behind the view follows. */
  const editsAgain = async (setlistId: string, shown: string, next: string) => {
    assert.equal(await typedName(pairOpen), shown, "the field starts from the server's name");
    await typeName(next)(pairOpen);
    await pressEnter(pairOpen);
    await app.until(`${savedLine(pairOpen)} && !${refusedWords}`, "Saved in the bar for the second save", 15000);
    assert.equal((await onServer(setlistId)).name, next, "the second save is on the server");
    await phoneBack();
    await app.until(`!${pairOpen} && !!${page(pairBand)}.querySelector('.band-setlist-row[data-name="${next}"]')`, "the row has the second save's name", 15000);
  };
  /** The page comes back into view and its library read lands behind the open editor. */
  const refreshBehindEditor = async () => {
    await holdReads(pairBand);
    await comeBack();
    await app.until(`window.__lib.length > 0 && window.__lib.every((held) => held.answered)`, "the return asks for the library", 10000);
    await site.evaluate(`window.__lib.forEach((held) => held.works())`);
    await settle(500);
    await freeReads();
  };
  /** Sends the save with `act` and waits for its answer, good or refused; the other phone's name must still be on the server. */
  const neverOverwrites = async (act: () => Promise<void>, setlistId: string, other: string) => {
    await act();
    await app.until(`${refusedWords} || ${savedLine(pairOpen)}`, "an answer to the save", 15000);
    assert.equal((await onServer(setlistId)).name, other, "the other phone's change is still on the server");
    await refusedShowing(other);
  };

  for (const width of [390, 360]) {
    await signalCase(`R7 ${width} px: a save refused because another phone saved first shows that phone's name, and the next name saves`, async () => {
      await size(width);
      const other = `Other Phone ${width}`;
      const setlistId = await editOnPage(`Old Porch ${width}`, `Mine ${width}`);
      await otherPhoneSaves(setlistId, other);
      await pressEnter(pairOpen);
      await refusedShowing(other);
      await editsAgain(setlistId, other, `Second Try ${width}`);
    });

    await signalCase(`R8 ${width} px: a save landed and its answer was lost, so Try again reads Saved, never the conflict words`, async () => {
      await size(width);
      const landed = `Landed ${width}`;
      const setlistId = await editOnPage(`Lost Porch ${width}`, landed);
      await saveLosesAnswer(setlistId, landed);
      const { rev } = await onServer(setlistId);
      await app.click("Try again", pairOpen);
      await app.until(savedLine(pairOpen), "Saved in the bar", 15000);
      assert.deepEqual([await site.evaluate<boolean>(refusedWords), await typedName(pairOpen), (await onServer(setlistId)).rev], [false, landed, rev], "no conflict words, the landed name, and nothing written twice");
      await editsAgain(setlistId, landed, `After Landed ${width}`);
    });

    await signalCase(`R9 ${width} px: the library refreshes behind the open editor after another phone saved, and Enter never overwrites it`, async () => {
      await size(width);
      const other = `Behind Phone ${width}`;
      const setlistId = await editOnPage(`Quiet Porch ${width}`, `Stale ${width}`);
      await otherPhoneSaves(setlistId, other);
      await refreshBehindEditor();
      assert.equal(await typedName(pairOpen), `Stale ${width}`, "the typed name stays through the refresh");
      await neverOverwrites(() => pressEnter(pairOpen), setlistId, other);
      await editsAgain(setlistId, other, `Behind Again ${width}`);
    });
  }

  await signalCase("R9 lost answer: another phone saves and the library refreshes before Try again, which never overwrites it", async () => {
    const setlistId = await editOnPage("Twice Porch", "Twice Landed");
    await saveLosesAnswer(setlistId, "Twice Landed");
    await otherPhoneSaves(setlistId, "Twice Other");
    await refreshBehindEditor();
    await neverOverwrites(() => app.click("Try again", pairOpen), setlistId, "Twice Other");
  });

  await check("G3 the open view's code can't load: the note says so, the phone's Back leaves it, and it opens once the signal is back", async () => {
    const tidesPage = page(tides.bandId);
    const tapZebra = `${tidesPage}.querySelector('.band-setlist-row[data-name="Zebra Set"]').click()`;
    const zebraRow = `!!${tidesPage}?.querySelector('.band-setlist-row[data-name="Zebra Set"]')`;
    await go(`#/band/${tides.bandId}`);
    await site.send("Network.setBypassServiceWorker", { bypass: true });
    await site.send("Network.setBlockedURLs", { urls: ["*/assets/shared-setlists-*"] });
    try {
      await site.evaluate(`window.__beforeReload = true; location.reload()`);
      await app.until(`!window.__beforeReload && ${zebraRow}`, "band page with the view's code blocked", 20000);
      await site.evaluate(tapZebra);
      await app.until(`${tidesPage}.querySelector(".shared-setlist-open [role=alert]")?.textContent.trim() === "This setlist couldn't load. Check your connection and try again."`, "the couldn't-load note", 20000);
      await site.send("Network.setBlockedURLs", { urls: [] });
      assert.ok(!(await site.evaluate<string[]>(`[...${tidesPage}.querySelectorAll(".shared-setlist-open button")].map((b) => b.textContent.trim())`)).includes("Back"), "no Back button");
      await phoneBack();
      await app.until(`!${tidesPage}.querySelector(".shared-setlist-open") && ${zebraRow}`, "the phone's Back returns to the rows", 15000);
      await site.evaluate(tapZebra);
      await app.until(`${tidesPage}.querySelectorAll(".shared-setlist-open .band-setlist-songs li").length === 2`, "the setlist opens on the next tap", 15000);
    } finally {
      await site.send("Network.setBlockedURLs", { urls: [] });
      await site.send("Network.setBypassServiceWorker", { bypass: false });
    }
  });

  await check("UI proof: 360/390/768/1024/1280 px, light and dark, tap boxes >= 44 px, no horizontal scroll", async () => {
    const WIDTHS = [360, 390, 768, 1024, 1280];
    const THEMES = ["day", "stage"] as const;
    const problems: string[] = [];
    const checkLayout = async (label: string, width: number, theme: string) => {
      const seen = await site.evaluate<{ page: number; scroll: number; short: string[]; over: string[] }>(`(() => {
        const scroller = document.getElementById("sheet-scroll");
        const p = document.querySelector(".band-page");
        const short = [];
        const over = [];
        for (const el of p?.querySelectorAll("button, a[href]") ?? []) {
          if (!el.getClientRects().length || getComputedStyle(el).visibility === "hidden") continue;
          const r = el.getBoundingClientRect();
          if (r.height < 43.5 || r.width < 43.5) short.push(el.textContent.trim().slice(0, 24) + " " + Math.round(r.width) + "x" + Math.round(r.height));
          if (r.right > innerWidth + 1) over.push(el.textContent.trim().slice(0, 24) + " right=" + Math.round(r.right));
        }
        return { page: document.documentElement.scrollWidth, scroll: scroller ? scroller.scrollWidth : 0, short, over };
      })()`);
      if (seen.page > width + 1 || seen.scroll > width + 1) problems.push(`${label} @${width} ${theme}: horizontal overflow page=${seen.page} scroll=${seen.scroll}`);
      if (seen.short.length) problems.push(`${label} @${width} ${theme}: short tap boxes ${js(seen.short.slice(0, 4))}`);
      if (seen.over.length) problems.push(`${label} @${width} ${theme}: past right edge ${js(seen.over.slice(0, 4))}`);
    };

    const views: { name: string; open: () => Promise<void> }[] = [
      {
        name: "setlists-0",
        open: async () => {
          await goBand(emptyBand.bandId);
          await app.until(`${page(emptyBand.bandId)}.textContent.includes("No setlists yet.")`, "empty setlists", 15000);
        },
      },
      {
        name: "setlists-2",
        open: async () => {
          await goBand(tides.bandId);
          await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "2 setlists", 15000);
        },
      },
      {
        name: "setlists-30",
        open: async () => {
          await goBand(bigBand.bandId);
          await app.until(`${page(bigBand.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 30`, "30 setlists", 15000);
        },
      },
      {
        name: "opened-setlist",
        open: async () => {
          await goBand(tides.bandId);
          await app.until(`${page(tides.bandId)}.querySelectorAll(".band-setlists .band-setlist-row").length === 2`, "2 setlists", 15000);
          await site.evaluate(`${page(tides.bandId)}.querySelector('.band-setlist-row[data-name="Zebra Set"]').click()`);
          await app.until(`!!${page(tides.bandId)}.querySelector(".shared-setlist-open .band-setlist-view h3")`, "opened setlist", 15000);
        },
      },
      {
        name: "chat",
        open: async () => {
          await goBand(tides.bandId, `#/band/${tides.bandId}?s=chat`);
          await app.until(`${bandSectionSelected(tides.bandId, "Chat")} && !!${page(tides.bandId)}.querySelector(".chat-composer")`, "chat", 15000);
        },
      },
      {
        name: "members",
        open: async () => {
          await goBand(samsBand, `#/band/${samsBand}?s=members`);
          await app.until(`${bandSectionSelected(samsBand, "Members")} && ${page(samsBand)}.querySelectorAll(".bands-members li").length >= 2`, "members", 15000);
        },
      },
      {
        name: "unlinked-gigs",
        open: async () => {
          await goBand(tides.bandId, `#/band/${tides.bandId}?s=gigs`);
          await app.until(`${bandSectionSelected(tides.bandId, "Gigs")} && !!${page(tides.bandId)}.querySelector(".next-gig")`, "unlinked gigs", 15000);
        },
      },
    ];

    try {
      for (const view of views) {
        await view.open();
        for (const width of WIDTHS) {
          await size(width);
          for (const theme of THEMES) {
            await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
            await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
            await checkLayout(view.name, width, theme);
          }
        }
      }
    } finally {
      await site.evaluate(`delete document.documentElement.dataset.theme`);
      await size(390);
    }
    assert.deepEqual(problems, [], `UI layout problems: ${problems.slice(0, 8).join("; ")}`);
  });

  await check("P11 removed/gone/signed-out/account-switch words unchanged", async () => {
    // Removed from band
    const removedBand = await makeBand(terry, "Removed Band");
    await ok("/api/bands/join", { code: removedBand.code }, "Sam joins Removed Band");
    await goBand(removedBand.bandId);
    await go("#/songs");
    await app.until(`!!document.querySelector(".song-list")`, "My Songs");
    assert.equal((await terry.call("/api/bands/remove", { bandId: removedBand.bandId, userId: samId })).status, 200, "Terry removes Sam");
    await go(`#/band/${removedBand.bandId}`);
    await app.until(`location.hash === "#/bands" && (document.querySelector(".bands-notice")?.textContent ?? "").includes("You're not in this band any more.")`, "removed words on #/bands", 15000);

    // Bad/gone band id (400 bad-request)
    await go("#/band/bad!id");
    await app.until(`location.hash === "#/band/bad!id"`, "bad id route");
    await go("#/band/not_a_real_band_id_xyz");
    await app.until(`location.hash === "#/bands" || document.body.textContent.includes("This band isn't there any more.")`, "gone band words or redirect", 15000);
    assert.ok((await site.evaluate<string>(`document.body.textContent ?? ""`)).includes("This band isn't there any more."), "gone band words shown");

    // Signed out on #/band/<id>
    await goBand(tides.bandId);
    await signOut();
    await go(`#/band/${tides.bandId}`);
    await app.until(`document.querySelector(".account-sheet[data-step]")?.dataset.step === "start"`, "sign-in wall on #/band/<id>", 15000);
    assert.equal(await site.evaluate<boolean>(`!!document.querySelector(".account-sheet[data-step] .account-close")`), false, "no close button on sign-in wall");
    assert.equal((await site.evaluate<string>(`document.body.innerText ?? ""`)).includes("The Low Tides"), false, "nothing of the band shown signed out");

    // Account switch: Lee signs up on the same phone and opens The Low Tides (Sam's band) -> lands on #/bands with NO false "You're not in this band any more." and no stale band name.
    await app.signUp("Lee Switch");
    await app.until(`!!localStorage.getItem("leadSheetsSignedIn") && !document.querySelector(".account-sheet[data-step]")`, "Lee signed in", 15000);
    await go(`#/band/${tides.bandId}`);
    await app.until(`location.hash === "#/bands"`, "Lee lands on Bands for Sam's band", 15000);
    await settle(300);
    assert.equal((await site.evaluate<string>(`document.querySelector(".bands-notice")?.textContent ?? ""`)).includes("You're not in this band any more."), false, "no false removed words on account switch");
    assert.equal((await site.evaluate<string>(`document.querySelector(".shell-header .shell-title")?.textContent ?? ""`)).includes("The Low Tides"), false, "no stale band name in header after account switch");
  });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} catch (error) {
  failed += 1;
  console.log(`FAIL setup: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`check:band-page-setlists: ${failed} failed`);
  process.exit(1);
}
console.log("check:band-page-setlists passed");
