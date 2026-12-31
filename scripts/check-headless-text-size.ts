import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import type { ChordProStoredSong } from "../src/storage.ts";
import type { Song } from "../src/types.ts";
import { existingLibrary } from "./app-page.ts";
import { openHeadless, type Headless } from "./headless.ts";

/**
 * Headless-driver port of scripts/check-song-text-size.ts cases P1, P2, P3 and S1 to S4,
 * plus failure twin, at 360 px and 390 px, using the same px arithmetic and zero fixed sleeps.
 * S4 runs on the page alone via a stub `/api/me` (real Worker password sign-in stays in check:song-text-size).
 * Those seven cases now live only here (S4's real sign-in asserts moved into check:song-text-size P5); an assert the
 * port had no twin for came along marked with its old name ("old P1"). docs/check-trim-ledger.md maps them all.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const PX = ["13.6px", "16px", "18.4px", "20.8px", "24px", "27.2px"];
const KEY = "leadSheetsSongTextSize";
const BASE = "leadSheetsTextScale";
const js = (value: unknown) => JSON.stringify(value);

const WIDTHS = [360, 390] as const;
let headless: Headless | null = null;
let failed = 0;
async function check(name: string, run: (width: number) => Promise<void>) {
  try {
    for (const width of WIDTHS) {
      await headless!.setViewport(width, 740, true);
      assert.equal(await headless!.evaluate<number>("innerWidth"), width, `${name}: viewport width is ${width} px`);
      await run(width);
    }
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const storageBundle = await esbuild({
  entryPoints: [join(root, "src", "storage.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "neutral",
  logLevel: "silent",
});
const { songToStored } = (await import(
  `data:text/javascript;base64,${Buffer.from(storageBundle.outputFiles[0].text).toString("base64")}`
)) as { songToStored(song: Omit<Song, "ref">): ChordProStoredSong };

const makeSong = (id: number, title: string, artist: string, lyric: string): Omit<Song, "ref"> => ({
  id,
  title,
  artist,
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 100,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 180,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    { heading: "Verse 1", lines: [{ chords: "G       C", lyrics: lyric }, { chords: "D       G", lyrics: "Humming the tune the porch boards know" }] },
    { heading: "Chorus", lines: [{ chords: "C       G", lyrics: "Round and round the kettle goes" }] },
  ],
});

const SONGS = [
  makeSong(12, "Gravel Road", "Pine Hollow", "Gravel crunching under the wheels"),
  makeSong(801, "Tin Roof Shuffle", "Pine Hollow", "Rain taps out a beat on the tin"),
  makeSong(802, "Molly's Lantern", "O'Leary Band", "Molly hangs her lantern by the door"),
];

const ANA = { userId: "u-ana-headless", handle: "anareed", displayName: "Ana Reed", ways: [] };
const BO = { userId: "u-bo-headless", handle: "bolane", displayName: "Bo Lane", ways: [] };
/** Re-pin (signin-flip-account): accounts are required, so a fresh phone is signed in to this throwaway account. */
const FRESH = { userId: "u-fresh-headless", handle: "freshphone", displayName: "Fresh Phone", ways: [] };
let activeAccount: typeof ANA | null = null;

const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const isMe = path === "/api/me";
  response.writeHead(isMe ? (activeAccount ? 200 : 401) : 404, { "content-type": "application/json" });
  // signin-flip-account: the stub answers as a Worker with accounts required ("accountRequired": true).
  response.end(js(isMe ? (activeAccount ? { account: activeAccount } : { error: "signed-out", accountRequired: true }) : { error: "not-found" }));
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddr = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddr === "object" && apiAddr ? apiAddr.port : 0}`;

/** The 15 songs of a player from before the starter songs, as stored, for the cases that open one by its number. */
const shipped = (JSON.parse((await existingLibrary()).text) as { songs: { id: number }[] }).songs;
const freshPhone = async (page: Headless, opts: { base?: string | null; sizes?: string } = {}) => {
  activeAccount = FRESH;
  const base = opts.base === undefined ? "1" : opts.base;
  await page.evaluate(`(() => {
    localStorage.clear();
    sessionStorage.clear();
    const songs = ${js([...shipped, ...SONGS.map(songToStored)])};
    const ids = new Set(songs.map((s) => s.id));
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify({ exportedFrom: "check", exportedFor: "check", exportedAt: "", songCount: songs.length, songs, setlists: [], seedPrints: { songs: {}, setlists: {} }, lastSongId: Math.max(...ids) }));
    if (${js(base)} !== null) localStorage.setItem(${js(BASE)}, ${js(base ?? "")});
    if (${js(opts.sizes !== undefined)}) localStorage.setItem(${js(KEY)}, ${js(opts.sizes ?? "")});
    localStorage.setItem("leadSheetsSignedIn", ${js(FRESH.userId)});
    return true;
  })()`);
  await page.reload({ hash: "#/songs" });
};

const switchAccount = async (page: Headless, who: typeof ANA | null) => {
  activeAccount = who;
  await page.evaluate(`(() => {
    if (${js(who?.userId ?? null)} === null) localStorage.removeItem("leadSheetsSignedIn");
    else localStorage.setItem("leadSheetsSignedIn", ${js(who?.userId ?? "")});
    return true;
  })()`);
  await page.reload({ hash: "#/songs" });
};

const fontOf = async (page: Headless, id: number) => {
  await page.songs.open(id);
  return page.size.fontSize();
};

try {
  headless = await openHeadless(root, { name: "check-headless-text-size", apiBase: () => apiBase, width: 360, height: 740, animations: "off" });
  const p = headless;

  await check("HT1 (old P1): kept after a reload (A30)", async () => {
    await freshPhone(p, { base: null });
    await p.songs.open(801);
    const opened = await p.size.fontSize();
    assert.equal(opened, PX[2], `with no stored base song A opened at ${opened}, not 18.4px`);
    assert.equal((await p.saved.size(801)).own, null, "no own size stored before any tap");
    assert.equal((await p.saved.dump())[KEY], undefined, "no size key stored at all before any tap (old P1)");
    const tapped = await p.size.tap(2);
    assert.equal(tapped.fontSize, PX[4], `song A two steps up is ${tapped.fontSize}`);
    assert.deepEqual(await p.saved.size(801), { step: 4, own: 4, base: 2, scale: 1.5, px: PX[4] }, "stored size decoded as step 4");
    await p.reload({ hash: "#/song/801" });
    assert.equal(await p.size.fontSize(), PX[4], "after reload song A stays at 24px");
    await p.route.go("#/songs");
    assert.equal(await fontOf(p, 801), PX[4], "after reload and back to My Songs, song A opens at 24px");
  });

  await check("HT2 (old P2): one song's size is not every song's (A30)", async (width) => {
    await freshPhone(p, { base: null });
    await p.songs.open(801);
    await p.size.tap(2);
    assert.equal(await p.size.fontSize(), PX[4], `at ${width} px song A two steps up is 24px`);
    assert.equal(await fontOf(p, 802), PX[2], `at ${width} px unsized song B opens at base 18.4px`);
    assert.equal((await p.saved.size(802)).own, null, `at ${width} px opening song B stores no own size for it`);
    await p.reload({ hash: "#/song/802" });
    assert.equal(await p.size.fontSize(), PX[2], `at ${width} px after reload song B stays at 18.4px`);
    assert.equal(await fontOf(p, 801), PX[4], `at ${width} px after reload song A stays at 24px`);
  });

  await check("HT3 (old P3): two sized songs keep their own", async () => {
    await freshPhone(p);
    await p.songs.open(801);
    await p.size.tap(2);
    await p.songs.open(802);
    assert.equal(await p.size.fontSize(), PX[1], "song B opens at base 16px after song A was sized");
    await p.size.tap(-1);
    assert.equal(await p.size.fontSize(), PX[0], "song B one step down is 13.6px");
    await p.reload({ hash: "#/song/801" });
    assert.equal(await p.size.fontSize(), PX[3], "after reload song A opens at 20.8px");
    await p.reload({ hash: "#/song/802" });
    assert.equal(await p.size.fontSize(), PX[0], "after reload song B opens at 13.6px");
    await p.songs.open(801);
    await p.size.tap(2);
    assert.equal(await p.size.fontSize(), PX[5], "song A two more steps up is 27.2px");
    assert.equal(await fontOf(p, 802), PX[0], "song B stays at 13.6px");
    await p.reload({ hash: "#/song/802" });
    assert.equal(await p.size.fontSize(), PX[0], "after reload song B is 13.6px");
    assert.equal(await fontOf(p, 801), PX[5], "after reload song A is 27.2px");
    // Re-pin (signin-flip-account): the fresh phone is signed in, so the sizes sit under its account, not "" (signed out).
    assert.equal((await p.saved.dump())[KEY], js({ [FRESH.userId]: { 801: 5, 802: 0 } }), "size key stores both songs cleanly");
  });

  await check("HT4 (old S1): remembered", async () => {
    await freshPhone(p);
    await p.songs.open(801);
    assert.equal(await p.size.fontSize(), PX[1], "song A opens at base 16px");
    await p.size.tap(2);
    assert.equal(await p.size.fontSize(), PX[3], "song A two steps up is 20.8px");
    await p.songs.open(802);
    const opened = await p.size.fontSize();
    const at = PX.indexOf(opened ?? "");
    assert.ok(at > 0, `song B opened at ${opened}`);
    await p.size.tap(-1);
    const left = await p.size.fontSize();
    assert.equal(left, PX[at - 1], `song B one step down from ${opened} is ${left}`);
    assert.equal(await fontOf(p, 801), PX[3], "song A returns at 20.8px");
    assert.equal(await fontOf(p, 802), left, `song B returns at ${left}`);

    // Wait event-driven for the service worker to control the page before going offline.
    await p.evaluate<boolean>(`new Promise((resolve, reject) => {
      if (navigator.serviceWorker?.controller) return resolve(true);
      const timer = setTimeout(() => reject(new Error("service worker did not take control within 10000 ms")), 10000);
      navigator.serviceWorker?.addEventListener("controllerchange", () => { clearTimeout(timer); resolve(true); }, { once: true });
      navigator.serviceWorker?.ready.then(() => {
        if (navigator.serviceWorker.controller) { clearTimeout(timer); resolve(true); }
      });
    })`);
    await p.site.send("Network.enable");
    await p.site.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    try {
      const state = await p.evaluate<string>(`fetch("/api/me").then(() => "online", () => "offline")`);
      assert.equal(state, "offline", "the network is offline");
      await p.reload({ hash: "#/song/801" });
      assert.equal(await p.size.fontSize(), PX[3], "offline after reload song A is 20.8px");
      assert.equal(await fontOf(p, 802), left, `offline after reload song B is ${left}`);
    } finally {
      await p.site.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      await p.site.send("Network.disable");
    }
  });

  await check("HT5 (old S2): upgrade (guard)", async () => {
    await freshPhone(p, { base: "3" });
    for (const id of [801, 802, 10]) {
      assert.equal(await fontOf(p, id), PX[3], `with base 3 and no song sized, song ${id} opens at 20.8px`);
      assert.equal((await p.saved.size(id)).own, null, `song ${id} has no own stored size`);
    }
  });

  await check("HT6 (old S3): not an edit (guard)", async () => {
    await freshPhone(p);
    await p.songs.open(801);
    const snapshot = async () => {
      const dump = await p.saved.dump();
      return js([
        Object.entries(dump).filter(([k]) => k.startsWith("leadSheetsSongDraft") || k.startsWith("leadSheetsEditDraft")).sort(),
        dump.leadSheetsLibraryV2 ?? null,
        ["leadSheetsScrollVersions", "leadSheetsSongData", "leadSheetsScrollPercent", "leadSheetsNotation"].map((k) => dump[`${k}.801`] ?? null),
      ]);
    };
    const before = await snapshot();
    const fonts: (string | null)[] = [];
    for (const delta of [1, 1, -1, 1]) {
      const res = await p.size.tap(delta);
      fonts.push(res.fontSize);
      assert.equal(await snapshot(), before, `after size.tap(${delta}) no song draft, library or per-song setting changed`);
      const shown = await p.evaluate<string[]>(
        `[...document.querySelectorAll("button")].filter((b) => b.getClientRects().length > 0).map((b) => b.textContent.trim()).filter((t) => /^(Save|Revert|Save as…)$/.test(t))`,
      );
      assert.deepEqual(shown, [], `after size.tap(${delta}) no Save/Revert button shown`);
    }
    assert.deepEqual(fonts, [PX[2], PX[3], PX[2], PX[3]], "four size taps stepped cleanly");
  });

  await check("HT7 (old S4): accounts", async () => {
    // Re-pin (signin-flip-account): no one sizes a song signed out once accounts are required; the signed-out step 3 for
    // song 11 is one an earlier build left on the phone. The signed-out reads of song 11 and song 10 are retired.
    await freshPhone(p, { sizes: js({ "": { "11": 3 } }) });

    await switchAccount(p, ANA);
    assert.equal(await fontOf(p, 10), PX[1], "Ana's song 10 opens at base 16px");
    await p.size.tap(3);
    assert.equal(await p.size.fontSize(), PX[4], "Ana sized song 10 to 24px");

    await switchAccount(p, BO);
    assert.notEqual(await fontOf(p, 10), PX[4], "Bo does not open song 10 at Ana's 24px");
    assert.equal(await fontOf(p, 11), PX[3], "Bo with no sizes yet inherits signed-out 20.8px for song 11");

    await switchAccount(p, ANA);
    assert.equal(await fontOf(p, 10), PX[4], "Ana signed in again opens song 10 at 24px");
    assert.equal((await p.saved.size(10, null)).own, null, "signed out has no own size for song 10");
    assert.equal((await p.saved.size(11, null)).own, 3, "signed out keeps step 3 for song 11");
    assert.equal((await p.saved.size(10, ANA.userId)).own, 4, "Ana keeps step 4 for song 10");
  });

  await check("HT8 (failure twin): unknown song and size step bounds", async () => {
    await freshPhone(p);
    const before = await p.saved.dump();
    let missingErr: Error | null = null;
    try {
      await p.songs.open(999999);
    } catch (err) {
      missingErr = err instanceof Error ? err : new Error(String(err));
    }
    assert.ok(missingErr && /no such song/i.test(missingErr.message), "unknown song rejects with no such song");
    assert.deepEqual(await p.saved.dump(), before, "unknown song writes nothing");

    await p.songs.open(801);
    await p.size.tap(-1);
    assert.equal(await p.size.fontSize(), PX[0], "at minimum size 13.6px");
    let minErr: Error | null = null;
    try {
      await p.size.tap(-1);
    } catch (err) {
      minErr = err instanceof Error ? err : new Error(String(err));
    }
    assert.ok(minErr, "Smaller text rejects when already at minimum step");

    await p.size.tap(5);
    assert.equal(await p.size.fontSize(), PX[5], "at maximum size 27.2px");
    let maxErr: Error | null = null;
    try {
      await p.size.tap(1);
    } catch (err) {
      maxErr = err instanceof Error ? err : new Error(String(err));
    }
    assert.ok(maxErr, "Larger text rejects when already at maximum step");
    assert.deepEqual(await p.errors(), [], "no uncaught page errors");
  });
} finally {
  if (headless) await headless.close();
  api.close();
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
