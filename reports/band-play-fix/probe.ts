/**
 * Proof for band-play-fix, the paths the three named checks leave open. Not a registered check: package.json is not this
 * cook's file. Run from the repo root: node --experimental-strip-types reports/band-play-fix/probe.ts
 */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { startApi } from "../../scripts/api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "../../scripts/app-page.ts";
import { openSite } from "../../scripts/chrome.ts";
import { bandPageReady } from "../../scripts/nav-band.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const LIBRARY = "/api/bands/library";
let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n").slice(0, 6).join(" ") : String(error)}`);
  }
}

let apiBase = "";
const site = await openSite(root, "band-play-fix-probe", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER, ACCOUNT_REQUIRED: "1" });
apiBase = base;

try {
  const app = await appPage(site);
  await site.send("Network.enable");
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const real = window.fetch.bind(window);
      window.__calls = [];
      window.fetch = async (input, init) => {
        const path = new URL(typeof input === "string" ? input : (input.url ?? String(input)), location.href).pathname;
        window.__calls.push(path);
        const refuse = JSON.parse(sessionStorage.getItem("__refuse") ?? "null");
        if (refuse && path === ${js(LIBRARY)}) return new Response(JSON.stringify({ error: refuse.error }), { status: refuse.status, headers: { "content-type": "application/json" } });
        return real(input, init);
      };
    })()`,
  });
  const olive = await passwordPlayer(base, origin, "Olive Reed", "olivereed");
  const ok = async (path: string, body: object) => {
    const reply = await olive.call(path, body as never, { "X-Song-Shape": "chordpro" });
    assert.equal(reply.status, 200, `${path} (${js(reply.body)})`);
    return reply.body as Record<string, string>;
  };
  const bandId = (await ok("/api/bands/create", { name: "Porch Band" })).bandId;
  const ids: string[] = [];
  for (const title of ["Harbor Lights", "Salt Road"]) {
    const song = { title, artist: "Porch Band", key: "G", tempo: 100, chordpro: `{title: ${title}}\n[G]Down to the [C]water` };
    ids.push((await ok(`${LIBRARY}/share-song`, { bandId, song, choice: "public", localId: null })).songId);
  }
  const share = async (name: string) =>
    (await ok(`${LIBRARY}/share-setlist`, { bandId, name, songIds: ids, tags: [], choice: "public", localId: null })).setlistId;
  const [set, going] = [await share("Harbor Set"), await share("Going Set")];
  const LIVE = (id = set, index = 0) => `#/live/band/${bandId}/${id}/${index}`;
  const SONG = `#/band/${bandId}/song/${ids[0]}`;

  const go = (hash: string) => site.evaluate(`void (location.hash = ${js(hash)})`);
  const open = async (hash: string) => {
    await site.send("Page.navigate", { url: "about:blank" });
    await site.send("Page.navigate", { url: `${origin}/${hash}` });
  };
  const asks = () => site.evaluate<number>(`window.__calls.filter((path) => path === ${js(LIBRARY)}).length`);
  const shows = (title: string) =>
    app.until(`document.querySelector(".sheet .sheet-name")?.textContent.trim() === ${js(title)}`, `${title} on the sheet`, 15000);
  const missing = (words: string) =>
    app.until(`(document.querySelector(".missing p")?.textContent ?? "").trim() === ${js(words)}`, `the words "${words}"`, 15000);
  const refuse = (reply: { status: number; error: string } | null) =>
    site.evaluate(`void ${reply ? `sessionStorage.setItem("__refuse", ${js(js(reply))})` : `sessionStorage.removeItem("__refuse")`}`);
  /** How many rows of this band `store` holds, after deleting the one named. */
  const store = (name: string, drop: string | null = null) =>
    site.evaluate<number>(`new Promise((done, fail) => { const open = indexedDB.open("mls-phone"); open.onerror = () => fail(open.error); open.onsuccess = () => { const db = open.result;
      if (!db.objectStoreNames.contains(${js(name)})) { db.close(); return done(0); }
      const tx = db.transaction(${js(name)}, "readwrite"); const rows = tx.objectStore(${js(name)}); ${drop ? `rows.delete(${js(drop)});` : ""}
      const keys = rows.getAllKeys(); tx.oncomplete = () => { db.close(); done(keys.result.filter((key) => String(key).startsWith(${js(`${bandId}/`)})).length); }; }; })`);
  /** The Setlists tab with its sync done: the band's songs and setlists are on the phone, and nothing is still asking. */
  const setlistsTab = async (setlists = 2) => {
    await open("#/setlists");
    await app.until(`!!document.querySelector(".setlists-mine, .setlists-part-head, .shared-setlists")`, "the Setlists tab", 15000);
    for (const stop = Date.now() + 15000; (await store("sharedSetlists")) !== setlists || (await store("bandSongs")) !== 2; await settle(100))
      assert.ok(Date.now() < stop, "the sync to reach the phone");
    await settle(800);
  };

  const [name, ...value] = olive.cookie.split("=");
  await site.send("Network.setCookie", { name, value: value.join("="), url: origin, httpOnly: true });
  await open("#/songs");
  await app.library();

  await check("list-asks-nothing: a set opened from the Setlists tab plays from the phone, song to song, with no library read", async () => {
    await setlistsTab();
    const before = await asks();
    await go(LIVE());
    await shows("Harbor Lights");
    await app.click("Next");
    await shows("Salt Road");
    await settle(800);
    assert.equal((await asks()) - before, 0);
  });

  await check("list-lacks-song: the phone holds the set but not its second song, so Next asks the server and shows it", async () => {
    await setlistsTab();
    await store("bandSongs", `${bandId}/${ids[1]}`);
    const before = await asks();
    await go(LIVE());
    await shows("Harbor Lights");
    assert.equal((await asks()) - before, 0, "song 1 is on the phone");
    await app.click("Next");
    await shows("Salt Road");
    assert.equal((await asks()) - before, 1, "one read");
  });

  await check("list-lacks-set: the phone lacks the setlist, so opening it from the Setlists tab asks the server and shows it", async () => {
    await setlistsTab();
    await store("sharedSetlists", `${bandId}/${set}`);
    const before = await asks();
    await go(LIVE());
    await shows("Harbor Lights");
    assert.equal((await asks()) - before, 1, "one read");
  });

  await check("address-asks: the same set from its address asks the server, though the phone holds it", async () => {
    await open(LIVE());
    await shows("Harbor Lights");
    await app.until(`window.__calls.includes(${js(LIBRARY)})`, "the read", 5000);
  });

  await check("list-then-gone: a set played from the band page, then taken out of the band, says so at its address", async () => {
    await open(`#/band/${bandId}`);
    await app.until(
      `${bandPageReady(bandId)} && !!document.querySelector('.band-page .band-setlist-row[data-name="Going Set"]')`,
      "the band page",
      15000,
    );
    await settle(800);
    const before = await asks();
    await go(LIVE(going));
    await shows("Harbor Lights");
    assert.equal((await asks()) - before, 0, "nothing asked from the band page");
    await go("#/bands");
    await settle(300);
    await ok(`${LIBRARY}/unshare-setlist`, { bandId, setlistId: going });
    await go(LIVE(going));
    await missing("That setlist isn't in the band any more.");
  });

  await check("list-new-set: a set shared after another was played, once synced, opens from the Setlists tab with no library read", async () => {
    await setlistsTab(1);
    await go(LIVE());
    await shows("Harbor Lights");
    const late = await share("Late Set");
    await go("#/setlists");
    for (const stop = Date.now() + 15000; (await store("sharedSetlists")) !== 2; await settle(100))
      assert.ok(Date.now() < stop, "the new set to reach the phone");
    await settle(800);
    const before = await asks();
    await go(LIVE(late));
    await shows("Harbor Lights");
    await settle(800);
    assert.equal((await asks()) - before, 0);
  });

  for (const reply of [
    { status: 404, error: "not-found" },
    { status: 409, error: "changed" },
    { status: 503, error: "paused" },
  ])
    await check(`cached-stays: ${reply.status} ${reply.error} leaves the cached song and set up, and an unknown song offers Try again`, async () => {
      await refuse(reply);
      try {
        for (const hash of [SONG, LIVE()]) {
          await open(hash);
          await shows("Harbor Lights");
          await app.until(`window.__calls.includes(${js(LIBRARY)})`, "the read", 5000);
          await settle(600);
          await shows("Harbor Lights");
        }
        await go(`#/band/${bandId}/song/song_nobody_has`);
        await missing("That song isn't on this phone.");
        assert.ok(
          await site.evaluate<boolean>(`[...document.querySelectorAll(".missing button")].some((b) => b.textContent.trim() === "Try again")`),
        );
      } finally {
        await refuse(null);
      }
    });

  // Last: not-a-member clears the band off the phone.
  for (const [reply, words] of [
    [{ status: 403, error: "guest" }, "This band isn't there any more."],
    [{ status: 404, error: "no-band" }, "This band isn't there any more."],
    [{ status: 403, error: "not-a-member" }, "You're not in this band any more."],
  ] as const)
    await check(`refused-hides: ${reply.status} ${reply.error} takes the cached song and set down`, async () => {
      await refuse(reply);
      try {
        for (const hash of [SONG, LIVE()]) {
          await open(hash);
          await missing(words);
          assert.equal(await site.evaluate<number>(`document.querySelectorAll(".sheet").length`), 0);
        }
      } finally {
        await refuse(null);
      }
    });

  await check("no page errors", async () => assert.deepEqual(await app.errors(), []));
} finally {
  await site.close();
  await worker.dispose();
}
console.log(failed ? `${failed} case(s) failed` : "probe passed");
process.exit(failed ? 1 : 0);
