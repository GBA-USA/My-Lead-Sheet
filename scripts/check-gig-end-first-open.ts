import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import type { GigPlan } from "../src/gig-pack.ts";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Who may end a gig, and the plain pages of the gig view (VET2 D13, D8, D43, D41).
 *
 * - A planned gig is ended by an admin only. The leader, the backup and a plain member hear 403 not-allowed, by a raw
 *   request with the app's headers, and without them the request is refused before the Room; the gig stays planned.
 * - A live gig is ended by its leader, its backup or an admin, as before. Ending again changes nothing and answers the same.
 * - The gig view shows End to the backup and the leader only once the gig is live; an admin sees it on a planned gig.
 *   Before gig/open answers, the pack on the phone says the gig is planned, so the leader sees no End then either, and
 *   an End ask left from before the read goes once the read says planned.
 * - An open view shows the backup End the moment the gig goes live, not at the next gig/open poll. The band is read again
 *   when the signal returns, so an admin made a member while away loses End, and an End ask with it.
 * - A gig link whose gig is gone, or whose gig id is no gig id at all, says "This gig isn't there any more." with no Get ready.
 * - A first open with no pack on this phone says "Getting this gig ready" with Get ready, not that a song is missing.
 * - A guest whose pass the band ended reads the pass words and no Back to the band; a member on an ended gig keeps it.
 * The plain pages are read at 360, 390, 768, 1024 (Fold unfolded) and 1280 px, in stage and day.
 */

type Reply = { status: number; body: Record<string, unknown> };
type GigView = { gig: GigPlan; songIds: string[] };

const root = fileURLToPath(new URL("..", import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const js = (value: unknown) => JSON.stringify(value);
const refusal = (reply: Reply) => [reply.status, reply.body.error];
const newGigId = () => `gig_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const newPassId = () => `pass_${Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url")}`;
const dayFromNow = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

const GONE = "This gig isn't there any more.";
const GETTING_READY = "Getting this gig ready";
const NOT_ON_PHONE = "This song isn't on this phone.";
const PASS_REVOKED = "This pass was ended by the band.";
const GIG_OVER = "That gig is over.";
const BACK = "Back to the band";
const ASK = "End the gig for everyone?";
const NOT_ALLOWED = "Until the gig starts, only an admin can end it.";
const SCREENS = [360, 390, 768, 1024, 1280];
const THEMES = ["stage", "day"];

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

const ok = (reply: Reply, what: string) => {
  assert.equal(reply.status, 200, `${what} (${reply.status} ${js(reply.body)})`);
  return reply.body;
};

const bundled = await build({
  stdin: { contents: 'export { startGig } from "./src/gig-state.ts";', resolveDir: root, loader: "ts" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const pure = (await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString("base64")}`
)) as typeof import("../src/gig-state.ts");

let apiBase = "";
const site = await openSite(root, "check-gig-end-first-open", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
const sockets: WebSocket[] = [];

try {
  const app = await appPage(site);
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const lee = await passwordPlayer(base, origin, "Lee Lead", "leelead");
  const bo = await passwordPlayer(base, origin, "Bo Backup", "bobackup");
  const mike = await passwordPlayer(base, origin, "Mike Keys", "mikekeys");
  const vic = await passwordPlayer(base, origin, "Vic Guest", "vicguest");
  type Player = typeof terry;

  const bandId = ok(await terry.call("/api/bands/create", { name: "The Blue Notes" }), "Terry makes The Blue Notes").bandId as string;
  const invite = ok(await terry.call("/api/codes", { kind: "band", bandId }), "a band invite").code as string;
  for (const member of [lee, bo, mike]) ok(await member.call("/api/bands/join", { code: invite }), `${member.name} joins`);
  const songIds: string[] = [];
  for (const [index, title] of ["Opener", "Closer"].entries()) {
    const song = { title, artist: "The Blue Notes", key: "G", tempo: 100 + index, chordpro: `{title: ${title}}\n[G]Play it ${index + 1}` };
    songIds.push(
      ok(await terry.call("/api/bands/library/share-song", { bandId, song, choice: "public", localId: null }), `Terry shares ${title}`)
        .songId as string,
    );
  }
  const setlistId = ok(
    await terry.call("/api/bands/library/share-setlist", { bandId, name: "Set", songIds, tags: [], choice: "public", localId: null }),
    "Terry shares the set",
  ).setlistId as string;
  const lineup = [terry.userId, lee.userId, bo.userId, mike.userId];
  const plan = async (name: string, days: number) =>
    ok(
      await terry.call("/api/bands/gig/plan", {
        bandId,
        setlistId,
        gigId: newGigId(),
        name,
        date: dayFromNow(days),
        lineup,
        leader: lee.userId,
        backup: bo.userId,
      }),
      `Terry plans ${name}`,
    ).gig.gigId as string;
  const open = (who: Player, gigId: string) => who.call("/api/bands/gig/open", { bandId, gigId });
  const end = (who: Player, gigId: string) => who.call("/api/bands/gig/end", { bandId, gigId });
  const statusOf = async (gigId: string) => (ok(await open(terry, gigId), "Terry reads the gig") as GigView).gig.status;
  const raw = (headers: Record<string, string>, body: object) =>
    fetch(new URL("/api/bands/gig/end", base), { method: "POST", headers, body: js(body) }).then(async (r): Promise<Reply> => ({
      status: r.status,
      body: await r.json(),
    }));

  /** Lee's socket starts the gig the way the leader's phone does. */
  const goLive = async (gigId: string) => {
    const view = ok(await open(terry, gigId), "Terry reads the gig before it starts") as GigView;
    const heard: Record<string, unknown>[] = [];
    const ws = new WebSocket(lee.socketUrl(bandId), { headers: { origin, cookie: lee.cookie } } as unknown as string[]);
    sockets.push(ws);
    ws.addEventListener("message", (event) => {
      if (typeof event.data === "string") heard.push(JSON.parse(event.data));
    });
    const hear = async (good: (m: Record<string, unknown>) => boolean, what: string) => {
      for (const until = Date.now() + 5000; !heard.some(good); await settle(50))
        if (Date.now() > until) throw new Error(`timed out waiting for ${what}`);
    };
    await hear((m) => m.kind === "hello", "the Room's hello");
    ws.send(js({ kind: "join-gig", gigId }));
    await hear((m) => m.kind === "gig" && m.gigId === gigId, "the join answered");
    const now = Date.now();
    const state = pure.startGig({
      gigId,
      order: view.songIds,
      leader: lee.userId,
      admin: terry.userId,
      backup: bo.userId,
      lineup: view.gig.lineup,
      route: view.gig.route,
      scrollAlong: true,
      now: now as never,
    });
    ws.send(js({ kind: "gig-start", state, at: now }));
    for (const until = Date.now() + 5000; (await statusOf(gigId)) !== "live"; await settle(100))
      if (Date.now() > until) throw new Error("timed out waiting for the gig to go live");
  };

  // The phone: this tab becomes `who`'s phone with their session cookie, on a clean phone.
  let loads = 0;
  const signedInAs = async (who: Player) => {
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
    await site.send("Network.clearBrowserCookies");
    const [name, value] = who.cookie.split("=");
    await site.send("Network.setCookie", { name, value, url: origin, path: "/", secure: true, httpOnly: true });
    await site.send("Page.navigate", { url: `${origin}/?as=${(loads += 1)}#/songs` });
    await app.until(`!!document.querySelector(".shell-header")`, "the app", 15000);
    await site.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(who.userId)})`);
  };
  const atScreen = async (width: number, theme: string, hash: string) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height: width >= 768 ? 1000 : 844, deviceScaleFactor: 2, mobile: width < 1024 });
    await site.evaluate(`localStorage.setItem("leadSheetsTheme", ${js(theme)})`);
    await site.send("Page.navigate", { url: `${origin}/?as=${(loads += 1)}${hash}` });
    await app.until(
      `!!document.querySelector(".shell-header") && document.documentElement.dataset.theme === ${js(theme)}`,
      `the app at ${width} px in ${theme}`,
      15000,
    );
  };
  const gigView = (gigId: string) => `document.querySelector(${js(`.gig-view[data-gig="${gigId}"]`)})`;
  const endShown = (gigId: string) => `[...(${gigView(gigId)}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "End")`;
  const offline = (on: boolean) =>
    site.send("Network.emulateNetworkConditions", { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  const viewText = (gigId: string) => site.evaluate<string>(`${gigView(gigId)}?.textContent ?? ""`);
  const viewButtons = (gigId: string) =>
    site.evaluate<string[]>(`[...(${gigView(gigId)}?.querySelectorAll("button") ?? [])].map((b) => b.textContent.trim())`);
  const viewLinks = (gigId: string) =>
    site.evaluate<string[]>(`[...(${gigView(gigId)}?.querySelectorAll("a") ?? [])].map((a) => a.textContent.trim())`);
  /** The page fits the screen: nothing runs past the right edge and the view's words are inside it. */
  const fits = (gigId: string) =>
    site.evaluate<{ page: number; screen: number; right: number }>(
      `(() => ({ page: document.documentElement.scrollWidth, screen: innerWidth, right: Math.max(0, ...[...(${gigView(gigId)}?.querySelectorAll("p, a, button") ?? [])].map((el) => el.getBoundingClientRect().right)) }))()`,
    );
  const fitsAt = async (gigId: string, where: string) => {
    const seen = await fits(gigId);
    assert.ok(seen.page <= seen.screen && seen.right <= seen.screen, `${where}: the page fits (${js(seen)})`);
  };
  const eachScreen = async (gigId: string, hash: string, words: string, read: (where: string) => Promise<void>, shot: string) => {
    for (const theme of THEMES) {
      for (const width of SCREENS) {
        const where = `${width} px ${theme}`;
        await atScreen(width, theme, hash);
        await app.until(`(${gigView(gigId)}?.textContent ?? "").includes(${js(words)})`, `${where}: ${js(words)}`, 15000);
        await read(where);
        await fitsAt(gigId, where);
        await app.shot(shots && `${shots}/${shot}-${width}-${theme}.png`);
      }
    }
  };

  let vicPassId = "";
  const plannedA = await plan("Planned A", 3);
  const plannedB = await plan("Planned B", 4);
  const tonight = await plan("Tonight", 0);
  const lateSet = await plan("Late set", 0);

  await check(
    "raw end by backup 403: the backup, the leader and a plain member are refused not-allowed on a planned gig, with and without headers, and the gig stays planned",
    async () => {
      for (const who of [bo, lee, mike])
        assert.deepEqual(refusal(await end(who, plannedA)), [403, "not-allowed"], `${who.name} may not end a planned gig`);
      const body = { bandId, gigId: plannedA };
      assert.deepEqual(
        refusal(await raw({ "content-type": "application/json", origin, cookie: bo.cookie }, body)),
        [403, "not-allowed"],
        "Bo's raw request with the app's headers",
      );
      assert.deepEqual(
        refusal(await raw({ cookie: bo.cookie }, body)),
        [403, "wrong-origin"],
        "Bo's raw request with no Origin is stopped before the Room",
      );
      assert.deepEqual(
        refusal(await raw({ "content-type": "application/json", origin }, body)),
        [401, "signed-out"],
        "a raw request with no session header ends nothing",
      );
      assert.deepEqual(
        refusal(await raw({ "content-type": "application/json", origin, cookie: mike.cookie }, body)),
        [403, "not-allowed"],
        "Mike's raw request",
      );
      assert.equal(await statusOf(plannedA), "planned", "Planned A is still planned");
    },
  );

  await check("admin ends a planned gig: Terry the admin ends Planned A for everyone", async () => {
    assert.equal((ok(await end(terry, plannedA), "Terry ends Planned A") as GigView).gig.status, "ended", "the reply says ended");
    assert.equal((ok(await open(mike, plannedA), "Mike reads Planned A") as GigView).gig.status, "ended", "Mike's read says ended too");
  });

  await check("ending twice changes nothing and answers the same", async () => {
    const first = ok(await end(terry, plannedA), "Terry ends Planned A again");
    const second = ok(await end(terry, plannedA), "and once more");
    assert.deepEqual(second, first, "the same answer each time");
    assert.deepEqual(ok(await open(terry, plannedA), "Terry reads it"), first, "and the gig is as it was");
  });

  await check("long gig id: an end or an open with a gig id far past the shape is bad-request, and nothing ends", async () => {
    const long = `gig_${"a".repeat(600)}`;
    assert.deepEqual(refusal(await end(terry, long)), [400, "bad-request"], "the end");
    assert.deepEqual(refusal(await open(mike, long)), [400, "bad-request"], "the open");
    assert.equal(await statusOf(plannedB), "planned", "Planned B is untouched");
  });

  await check("End on a planned gig: the backup and the leader see no End, the admin does", async () => {
    for (const who of [bo, lee]) {
      await signedInAs(who);
      await atScreen(390, "stage", `#/gig/${bandId}/${plannedB}`);
      await app.until(
        `(${gigView(plannedB)}?.querySelector("h2")?.textContent ?? "") === "Planned B" && !!${gigView(plannedB)}.querySelector(".band-status-slot")?.children.length`,
        `${who.name}'s gig view read`,
        15000,
      );
      await settle(500);
      assert.ok(!(await viewButtons(plannedB)).includes("End"), `no End for ${who.name} (${js(await viewButtons(plannedB))})`);
    }
    await signedInAs(terry);
    await atScreen(390, "stage", `#/gig/${bandId}/${plannedB}`);
    await app.until(
      `[...(${gigView(plannedB)}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "End")`,
      "End for Terry the admin",
      15000,
    );
    await app.shot(shots && `${shots}/planned-end-admin.png`);
  });

  // The leader's phone holds the pack and gig/open is held back, so the pack's planned gig stays on screen with no read for as long as
  // the case needs. A held read fails as offline, which leaves the view as it was before any read. Only gig/open is held, so an end still
  // reaches the Room. The read is let through on purpose and asked for again the way a phone coming back to the app asks.
  await site.send("Network.enable");
  const OPEN_URL = "*/api/bands/gig/open*";
  const readLanded = `!!${gigView(plannedB)}?.querySelector(".band-status-slot")?.children.length`;
  const heldOpen = async () => {
    await site.evaluate(`location.hash = "#/songs"`);
    await app.until(`!${gigView(plannedB)}`, "off the gig view");
    await site.send("Network.setBlockedURLs", { urls: [OPEN_URL] });
    await site.evaluate(`location.hash = ${js(`#/gig/${bandId}/${plannedB}`)}`);
    await app.until(`(${gigView(plannedB)}?.querySelector("h2")?.textContent ?? "") === "Planned B"`, "the pack's gig on screen", 15000);
    await settle(1000);
    assert.ok(!(await site.evaluate<boolean>(readLanded)), "gig/open is still held");
  };
  const letReadThrough = async () => {
    await site.send("Network.setBlockedURLs", { urls: [] });
    await site.evaluate(`document.dispatchEvent(new Event("visibilitychange"))`);
    await app.until(readLanded, "gig/open answers", 15000);
    await settle(500);
  };

  await check(
    "pre-read End: with the pack on the phone and gig/open held back, the leader sees no End on a planned gig before or after the read",
    async () => {
      await signedInAs(lee);
      await atScreen(390, "stage", `#/gig/${bandId}/${plannedB}`);
      await app.until(`(${gigView(plannedB)}?.textContent ?? "").includes(${js(GETTING_READY)})`, "Lee's first open", 15000);
      await app.click("Get ready", gigView(plannedB));
      await app.until(`document.querySelector(".gig-count")?.textContent === "2 songs on this phone"`, "Lee's pack on the phone", 15000);
      try {
        await heldOpen();
        assert.ok(!(await viewButtons(plannedB)).includes("End"), `no End before the read (${js(await viewButtons(plannedB))})`);
        await letReadThrough();
        assert.ok(!(await viewButtons(plannedB)).includes("End"), `no End after the read (${js(await viewButtons(plannedB))})`);
      } finally {
        await site.send("Network.setBlockedURLs", { urls: [] });
      }
    },
  );

  await check(
    "stale ask: an End ask made before the read is gone once the read says planned, the words say who may end it, and the gig stays planned",
    async () => {
      try {
        await heldOpen();
        if ((await viewButtons(plannedB)).includes("End")) {
          await app.click("End", gigView(plannedB));
          await app.click("Yes, end", gigView(plannedB));
          await app.until(`!!${gigView(plannedB)}.querySelector(".account-note.gig-line")?.textContent`, "the end's refusal on screen", 15000);
        }
        await letReadThrough();
        const text = await viewText(plannedB);
        assert.ok(!text.includes(ASK), `no End ask left on screen (${js(await viewButtons(plannedB))})`);
        for (const line of await site.evaluate<string[]>(
          `[...${gigView(plannedB)}.querySelectorAll(".account-note.gig-line")].map((p) => p.textContent)`,
        ))
          assert.equal(line, NOT_ALLOWED, "a refused end says only an admin ends a gig before it starts");
      } finally {
        await site.send("Network.setBlockedURLs", { urls: [] });
      }
      assert.equal(await statusOf(plannedB), "planned", "Planned B is still planned");
    },
  );

  await check(
    "ask goes with End: an admin's End ask goes, with End, once the phone reads on reconnect that they are an admin no more, and the gig stays planned",
    async () => {
      ok(await terry.call("/api/bands/make-admin", { bandId, userId: mike.userId }), "Terry makes Mike an admin");
      let member = false;
      try {
        await signedInAs(mike);
        await atScreen(390, "stage", `#/gig/${bandId}/${plannedB}`);
        await app.until(endShown(plannedB), "End for Mike the admin", 15000);
        await app.click("End", gigView(plannedB));
        await app.until(`(${gigView(plannedB)}?.textContent ?? "").includes(${js(ASK)})`, "Mike's End ask");
        ok(await terry.call("/api/bands/remove-admin", { bandId, userId: mike.userId }), "Terry makes Mike a member again");
        member = true;
        await offline(true);
        await settle(500);
        await offline(false);
        await app.until(
          `!(${gigView(plannedB)}?.textContent ?? "").includes(${js(ASK)}) && !${endShown(plannedB)}`,
          "the ask and End gone once the signal is back",
          10000,
        );
      } finally {
        await offline(false);
        if (!member) await terry.call("/api/bands/remove-admin", { bandId, userId: mike.userId });
      }
      assert.equal(await statusOf(plannedB), "planned", "Planned B is still planned");
    },
  );

  await check(
    "leader ends live: on a live gig the leader's phone shows End, and the leader's end is taken; the backup's end after it answers the same",
    async () => {
      await goLive(tonight);
      await signedInAs(lee);
      await atScreen(390, "stage", `#/gig/${bandId}/${tonight}`);
      await app.until(
        `[...(${gigView(tonight)}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === "End")`,
        "End for Lee on the live gig",
        15000,
      );
      const ended = ok(await end(lee, tonight), "Lee ends the live gig") as GigView;
      assert.equal(ended.gig.status, "ended", "the reply says ended");
      assert.deepEqual(ok(await end(bo, tonight), "Bo ends it again"), ended, "the backup's end after it changes nothing");
      assert.equal(await statusOf(tonight), "ended", "Tonight is over for everyone");
    },
  );

  await check(
    "backup at go-live: on the backup's open view of a planned gig, End comes when the leader starts it, before the next gig/open poll, and the backup's End ends it",
    async () => {
      await signedInAs(bo);
      // Bo has played a gig on this phone, so the click question is answered and the phone follows the gig the moment it is live.
      await site.evaluate(
        `localStorage.setItem("leadSheetsPersonal", ${js(js({ [bo.userId]: { chordStyle: "notes", transpose: 0, clickAsked: true } }))})`,
      );
      const opened = Date.now();
      await atScreen(390, "stage", `#/gig/${bandId}/${lateSet}`);
      await app.until(`!!${gigView(lateSet)}?.querySelector(".band-status-slot")?.children.length`, "Bo's gig view read", 15000);
      // With the pack already on the phone, following the gig changes no "is there a pack" answer, so only the gig going live can bring End.
      await app.click("Get ready", gigView(lateSet));
      await app.until(`document.querySelector(".gig-count")?.textContent === "2 songs on this phone"`, "Bo's pack on the phone", 15000);
      assert.ok(!(await viewButtons(lateSet)).includes("End"), `no End before the gig starts (${js(await viewButtons(lateSet))})`);
      await goLive(lateSet);
      // gig/open is read again 15 s after the view opens, so End inside 9 s comes from the gig going live, not from that poll.
      await app.until(endShown(lateSet), "End on Bo's open view once the gig is live", Math.max(500, opened + 9000 - Date.now()));
      await app.click("End", gigView(lateSet));
      await app.click("Yes, end", gigView(lateSet));
      await app.until(`location.hash.startsWith(${js(`#/band/${bandId}`)})`, "Bo lands on the band page", 15000);
      assert.equal(await statusOf(lateSet), "ended", "the backup's End ended the gig for everyone");
    },
  );

  await check(
    "missing gig: a gone gig and a gig id that is no gig id say This gig isn't there any more, with no Get ready, at every screen",
    async () => {
      await signedInAs(mike);
      const gone = newGigId();
      const read = (gigId: string) => async (where: string) => {
        const text = await viewText(gigId);
        assert.ok(!text.includes(NOT_ON_PHONE) && !text.includes(GETTING_READY), `${where}: no first-open line (${text})`);
        assert.ok(!(await viewButtons(gigId)).includes("Get ready"), `${where}: no Get ready`);
        assert.deepEqual(await viewLinks(gigId), [BACK], `${where}: a member has Back to the band`);
      };
      await eachScreen(gone, `#/gig/${bandId}/${gone}`, GONE, read(gone), "missing-gig");
      const long = `gig_${"b".repeat(600)}`;
      await atScreen(390, "stage", `#/gig/${bandId}/${long}`);
      await app.until(`(${gigView(long)}?.textContent ?? "").includes(${js(GONE)})`, "the long gig id's words", 15000);
      await read(long)("a long gig id");
      await fitsAt(long, "a long gig id");
    },
  );

  await check(
    "first open: a guest with no pack on the phone reads Getting this gig ready with Get ready at every screen, and Get ready brings the set",
    async () => {
      const pass = ok(
        await terry.call("/api/bands/guests/create", {
          bandId,
          gigId: plannedB,
          passId: newPassId(),
          name: "Vic",
          expiresAt: Date.now() + 86_400_000,
          canSeeChat: false,
          canSeeSetlists: false,
        }),
        "Terry makes Vic a pass",
      );
      ok(await vic.call("/api/guest/claim", { code: pass.code }), "Vic claims the pass");
      vicPassId = pass.pass.passId;
      await signedInAs(vic);
      await eachScreen(
        plannedB,
        `#/gig/${bandId}/${plannedB}`,
        GETTING_READY,
        async (where) => {
          assert.ok(!(await viewText(plannedB)).includes(NOT_ON_PHONE), `${where}: no missing-song words`);
          assert.ok((await viewButtons(plannedB)).includes("Get ready"), `${where}: Get ready`);
        },
        "first-open",
      );
      await app.click("Get ready", gigView(plannedB));
      await app.until(`document.querySelector(".gig-count")?.textContent === "2 songs on this phone"`, "the set on the phone", 15000);
      assert.ok(!(await viewText(plannedB)).includes(GETTING_READY), "the first-open line goes once the pack is here");
    },
  );

  await check(
    "revoked guest: the pass words and no Back to the band at every screen; a member on an ended gig still has Back to the band",
    async () => {
      assert.ok(vicPassId, "Vic's pass from the first-open case");
      ok(await terry.call("/api/bands/guests/revoke", { bandId, passId: vicPassId }), "Terry revokes Vic's pass");
      await signedInAs(vic);
      await eachScreen(
        plannedB,
        `#/gig/${bandId}/${plannedB}`,
        PASS_REVOKED,
        async (where) => {
          assert.deepEqual(await viewLinks(plannedB), [], `${where}: no link, so no Back to the band`);
          assert.ok(!(await site.evaluate<string>("document.body.textContent")).includes(BACK), `${where}: no Back to the band anywhere`);
        },
        "revoked-guest",
      );
      await signedInAs(mike);
      await atScreen(390, "stage", `#/gig/${bandId}/${plannedA}`);
      await app.until(`(${gigView(plannedA)}?.textContent ?? "").includes(${js(GIG_OVER)})`, "That gig is over for Mike", 15000);
      assert.deepEqual(await viewLinks(plannedA), [BACK], "Mike has Back to the band");
      assert.equal(await site.evaluate<string>(`${gigView(plannedA)}.querySelector("a").getAttribute("href")`), `#/band/${bandId}`, "to this band");
    },
  );

  await check("no page errors", async () => assert.deepEqual(await app.errors(), [], "the page logged no errors"));
} finally {
  for (const ws of sockets) ws.close();
  await site.close();
  await worker.dispose();
}

if (failed > 0) {
  console.log(`${failed} failed`);
  process.exit(1);
}
console.log("check:gig-end-first-open passed");
