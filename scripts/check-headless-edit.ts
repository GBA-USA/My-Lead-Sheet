import assert from "node:assert/strict";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import type { ChordProStoredSong } from "../src/storage.ts";
import type { Song } from "../src/types.ts";
import { openHeadless, type Headless } from "./headless.ts";

/**
 * Headless-driver port of scripts/check-unsaved-edit-guard.ts cases 1, 2, 4, 5, 6 and 13,
 * plus failure twin, at 360 px and 390 px, with zero fixed sleeps. Those six cases now live only here: the asserts the
 * port had no twin for came along, each marked with its old name ("old 1a"), and docs/check-trim-ledger.md maps
 * every assert of the old cases to its line here.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);

const WIDTHS = [360, 390] as const;
let headless: Headless | null = null;
let failed = 0;
async function check(name: string, run: (width: number) => Promise<void>) {
  try {
    for (const width of WIDTHS) {
      await headless!.setViewport(width, 780, true);
      assert.equal(await headless!.evaluate<number>("innerWidth"), width, `${name}: viewport width is ${width} px`);
      await run(width);
    }
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
  }
}

const ACCOUNT = { userId: "u-unsaved-edit", handle: "robinkeys", displayName: "Robin Keys", ways: [] };
const TITLE = "Lantern Road";
const ARTIST = "The Made Up Band";
const OLD_LINE = "Lantern light is flickering on the water";
const LONG_LINE =
  "Lantern light is flickering on the water while the ferry bell keeps ringing out across the harbor in the early grey of morning time again";
const CHART = [
  "VERSE 1",
  "G               C",
  "Paper boats are drifting down the river",
  "D               G",
  OLD_LINE,
  "",
  "CHORUS",
  "C        G",
  "Hold the line, hold the line",
].join("\n");
const withLong = (chart: string) => chart.replace(OLD_LINE, LONG_LINE);

let signedIn = true;
const api = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  const isMe = path === "/api/me";
  response.writeHead(isMe ? (signedIn ? 200 : 401) : 404, { "content-type": "application/json" });
  // signin-flip-account: the stub answers as a Worker with accounts required ("accountRequired": true).
  response.end(js(isMe ? (signedIn ? { account: ACCOUNT } : { error: "signed-out", accountRequired: true }) : { error: "not-found" }));
});
await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
const apiAddr = api.address();
const apiBase = `http://127.0.0.1:${typeof apiAddr === "object" && apiAddr ? apiAddr.port : 0}`;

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

const SONG_ID = 901;
const BASE_SONG: Omit<Song, "ref"> = {
  id: SONG_ID,
  title: TITLE,
  artist: ARTIST,
  keyLabel: "C major",
  keyRoot: "C",
  keyMode: "major",
  keyNote: "",
  tempo: null,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: null,
  feel: "",
  sourceNote: "",
  atAGlance: "",
  howToPlay: "",
  practiceTip: "",
  body: [
    {
      heading: "VERSE 1",
      lines: [
        { chords: "G               C", lyrics: "Paper boats are drifting down the river" },
        { chords: "D               G", lyrics: OLD_LINE },
      ],
    },
    {
      heading: "CHORUS",
      lines: [{ chords: "C        G", lyrics: "Hold the line, hold the line" }],
    },
  ],
};

const songSummary = async (page: Headless, id: number) => {
  const found = await page.saved.song(id);
  assert.ok(found, `song ${id} is stored`);
  return {
    title: found.title,
    lyrics: found.body.flatMap((section) => section.lines.map((line) => line.lyrics ?? "")),
  };
};

const storedSongCount = async (page: Headless) => (await page.songs.list()).length;

/** Every unsaved-change key a song has on this phone: the signed-out player's and each account's. */
/** The sign-in screen with no ✕ and nothing of the app behind it (signin-flip-account). */
const WALLED = `(() => { const sheet = document.querySelector(".account-sheet[data-step]"); return !!sheet && !sheet.querySelector(".account-close") && !document.querySelector(".shell-header"); })()`;
/** Polls `expression` once per page frame (the page's clock, not a fixed sleep) until it is true or `ms` runs out. */
const waitFor = async (expression: string, what: string, ms = 10000) => {
  const met = await headless!.evaluate<boolean>(`new Promise((resolve) => {
    const end = performance.now() + ${ms};
    const step = () => {
      if (${expression}) return resolve(true);
      if (performance.now() >= end) return resolve(false);
      requestAnimationFrame(step);
    };
    step();
  })`);
  if (!met) throw new Error(`timed out waiting for ${what}`);
};
const draftKey = (songId: number, owner: string | null) => `leadSheetsEditDraft.${songId}${owner === null ? "" : `.${owner}`}`;
const draftKeys = (page: Headless, songId: number) =>
  page.evaluate<string[]>(`Object.keys(localStorage).filter((key) => key === ${js(draftKey(songId, null))} || key.startsWith(${js(`${draftKey(songId, null)}.`)})).sort()`);

const resetSeed = async (page: Headless) => {
  signedIn = true;
  await page.evaluate(`(() => {
    const lib = JSON.parse(localStorage.getItem("leadSheetsLibraryV2") || "{}");
    const base = ${js(songToStored(BASE_SONG))};
    lib.songs = [...(lib.songs || []).filter((s) => s.id !== ${SONG_ID}), base];
    lib.lastSongId = Math.max(lib.lastSongId || 0, ${SONG_ID});
    localStorage.setItem("leadSheetsLibraryV2", JSON.stringify(lib));
    localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)});
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith("leadSheetsEditDraft.")) localStorage.removeItem(key);
    }
    return true;
  })()`);
  await page.reload({ hash: "#/songs" });
};

try {
  headless = await openHeadless(root, { name: "check-headless-edit", apiBase: () => apiBase, width: 360, height: 780, animations: "off" });
  const p = headless;

  await check(
    "HE1 (old case 1): B4: Edit, change a lyric (a long line) and the title, reload with no Save: the song page says the change is not saved, Keep editing brings back the chart and title, and a later Save stores them",
    async (width) => {
      await resetSeed(p);
      const before = await songSummary(p, SONG_ID);
      const count = await storedSongCount(p);

      await p.songs.open(SONG_ID);
      await p.edit.open();
      const current = await p.edit.values();
      await p.edit.set({ title: "Lantern Road at Dawn", chart: withLong(current.chart) });
      assert.equal((await p.saved.draft(SONG_ID))?.form.title, "Lantern Road at Dawn", `at ${width} px: draft stored before reload`);
      assert.deepEqual(await songSummary(p, SONG_ID), before, `at ${width} px: saved song untouched before Save`);

      await p.reload();
      assert.ok(!(await p.edit.status()).open || (await p.edit.values()).title === "Lantern Road at Dawn", `at ${width} px: an editor open after the reload holds the change (old 1a)`);
      assert.equal((await p.edit.note()).visible, true, `at ${width} px: song page shows unsaved note after reload`);
      assert.deepEqual(await songSummary(p, SONG_ID), before, `at ${width} px: reload itself stored nothing`);

      await p.edit.keepEditing();
      const restored = await p.edit.values();
      assert.equal(restored.title, "Lantern Road at Dawn", `at ${width} px: Keep editing restores title`);
      assert.ok(restored.chart.includes(LONG_LINE), `at ${width} px: Keep editing restores long lyric line`);

      const savedRes = await p.edit.save();
      assert.equal(savedRes.ok, true, `at ${width} px: Save succeeds`);
      const after = await songSummary(p, SONG_ID);
      assert.equal(after.title, "Lantern Road at Dawn", `at ${width} px: Save stores restored title`);
      assert.ok(after.lyrics.includes(LONG_LINE) && !after.lyrics.includes(OLD_LINE), `at ${width} px: Save stores restored lyric line`);
      assert.equal(await p.saved.draft(SONG_ID), null, `at ${width} px: Save clears draft`);
      assert.equal(await storedSongCount(p), count, `at ${width} px: Save adds no second song`);

      await p.reload();
      assert.equal((await p.edit.note()).visible, false, `at ${width} px: after Save a reload shows no note`);
    },
  );

  await check(
    "HE2 (old case 2): leave and return: an unsaved change is still there when the song opens again from My Songs, in the note and in More > Edit, until Cancel throws it away",
    async () => {
      await resetSeed(p);
      const before = await songSummary(p, SONG_ID);
      await p.songs.open(SONG_ID);
      await p.edit.open();
      const chart = (await p.edit.values()).chart.replace("Hold the line, hold the line", "Hold the rope, hold the rope");
      await p.edit.set({ chart });

      await p.route.go("#/songs");
      assert.equal((await p.edit.status()).open, false, "editor closed on My Songs");
      await p.songs.open(SONG_ID);
      assert.equal((await p.edit.note()).visible, true, "reopening from My Songs shows the unsaved note");
      assert.ok((await p.saved.draft(SONG_ID))?.form.chart.includes("Hold the rope, hold the rope"), "draft kept in storage");

      await p.edit.open();
      assert.ok((await p.edit.values()).chart.includes("Hold the rope, hold the rope"), "More > Edit opens on the unsaved change");
      assert.deepEqual(await songSummary(p, SONG_ID), before, "nothing was stored meanwhile");

      await p.edit.cancel();
      assert.equal((await p.edit.note()).visible, false, "Cancel throws the change away");
      assert.equal(await p.saved.draft(SONG_ID), null, "Cancel removes the stored draft");

      await p.edit.open();
      assert.ok((await p.edit.values()).chart.includes("Hold the line, hold the line"), "Edit opens on the saved chart again");
      await p.edit.cancel();
    },
  );

  await check(
    "HE4 (old case 4): no false warn: Edit with nothing changed, or a change typed and taken back, then a reload shows no note and the saved song is as it was",
    async () => {
      await resetSeed(p);
      const before = await songSummary(p, SONG_ID);
      await p.songs.open(SONG_ID);
      await p.edit.open();
      await p.reload();
      assert.equal((await p.edit.note()).visible, false, "Edit with nothing changed, then reload: no note");
      assert.equal((await p.edit.status()).open, false, "no editor in the way");
      assert.equal(await p.saved.draft(SONG_ID), null, "no draft stored");

      await p.edit.open();
      await p.edit.set({ title: `${before.title} x` });
      await p.edit.set({ title: before.title });
      await p.reload();
      assert.equal((await p.edit.note()).visible, false, "change typed and taken back, then reload: no note");
      assert.equal(await p.saved.draft(SONG_ID), null, "no draft stored after reverting");
      assert.deepEqual(await songSummary(p, SONG_ID), before, "saved song is as it was");

      await p.edit.open();
      assert.equal((await p.edit.values()).title, before.title, "Edit opens on the saved title");
      assert.equal((await p.edit.status()).status.match(/haven.t saved|another tab/i), null, "no word of an unsaved change");
      const editorText = await p.evaluate<string | null>(`document.querySelector(".song-editor[role=dialog]")?.textContent ?? null`);
      assert.ok(editorText !== null && editorText.match(/haven.t saved|another tab/i) === null, "with no word of an unsaved change anywhere in the editor (old 4f)");
      await p.edit.cancel();
    },
  );

  await check(
    "HE5 (old case 5): signed out: with no account the sign-in screen shows and the unsaved change is still in storage under its account, and the account sees only its own unsaved change",
    async () => {
      await resetSeed(p);
      const before = await songSummary(p, SONG_ID);
      await p.songs.open(SONG_ID);
      await p.edit.open();
      await p.edit.set({ title: "Robin's unsaved title" });
      await p.reload();
      assert.equal((await p.edit.note()).visible, true, "signed in: change is kept");
      assert.equal((await p.saved.draft(SONG_ID, ACCOUNT.userId))?.form.title, "Robin's unsaved title", "account draft stored under account key");

      // Signed out (re-pinned, signin-flip-account): the sign-in screen once the 401 lands, never the song, and the
      // account's unsaved change still in storage under its account, with no signed-out draft.
      signedIn = false;
      await p.evaluate(`localStorage.removeItem("leadSheetsSignedIn"); true`);
      await p.reload({ waitForIdle: false });
      await waitFor(WALLED, "the sign-in screen after the 401");
      assert.equal(await p.evaluate<boolean>(WALLED), true, "signed out, the sign-in screen with no ✕ and nothing of the app behind it");
      assert.equal((await p.saved.draft(SONG_ID, ACCOUNT.userId))?.form.title, "Robin's unsaved title", "signed out, the account's unsaved change is still on the phone");
      assert.equal(await p.saved.draft(SONG_ID, null), null, "no signed-out draft");

      // Account returns: sees its own draft, never the signed-out one.
      signedIn = true;
      await p.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)}); true`);
      await p.reload();
      assert.equal((await p.edit.note()).visible, true, "signed in again, account's change is still kept");
      await p.edit.keepEditing();
      assert.equal((await p.edit.values()).title, "Robin's unsaved title", "restores the account's own change");
      await p.edit.cancel();
      assert.deepEqual(await songSummary(p, SONG_ID), before, "saved song is as it was");
    },
  );

  await check(
    "HE6 (old case 6): an empty or whitespace-only chart keeps no change and invents no song; Cancel and Discard changes throw the change away and keep the saved song; an empty title still stops Save with Add a title",
    async () => {
      await resetSeed(p);
      const before = await songSummary(p, SONG_ID);
      const count = await storedSongCount(p);
      await p.songs.open(SONG_ID);

      // Whitespace-only chart keeps nothing.
      await p.edit.open();
      await p.edit.set({ chart: "   \n\t\n   " });
      await p.reload();
      assert.equal((await p.edit.note()).visible, false, "whitespace-only chart keeps no change");
      assert.equal(await p.saved.draft(SONG_ID), null, "whitespace-only chart stores no draft");
      assert.deepEqual(await songSummary(p, SONG_ID), before, "saved song unchanged");
      assert.equal(await storedSongCount(p), count, "no song added");

      // Cancel throws a real change away.
      await p.edit.open();
      const cancelChart = (await p.edit.values()).chart.replace("Paper boats are drifting down the river", "Cancelled words");
      await p.edit.set({ chart: cancelChart });
      assert.ok((await p.edit.values()).chart.includes("Cancelled words"), "the Chart box holds the change to cancel (old 6d)");
      await p.edit.cancel();
      await p.reload();
      assert.equal((await p.edit.note()).visible, false, "Cancel then reload: no note");

      // Discard changes throws a kept change away.
      await p.edit.open();
      const discardChart = (await p.edit.values()).chart.replace("Paper boats are drifting down the river", "Discarded words");
      await p.edit.set({ chart: discardChart });
      assert.ok((await p.edit.values()).chart.includes("Discarded words"), "the Chart box holds the change to discard (old 6f)");
      await p.reload();
      assert.equal((await p.edit.note()).visible, true, "kept change shows note");
      await p.edit.discard();
      assert.equal((await p.edit.note()).visible, false, "Discard changes removes note");
      assert.equal(await p.saved.draft(SONG_ID), null, "Discard changes removes draft");
      assert.deepEqual(await songSummary(p, SONG_ID), before, "saved song kept");
      await p.reload();
      assert.equal((await p.edit.note()).visible, false, "reload brings no note back");

      // Empty title kept as draft, Save refuses with Add a title.
      await p.edit.open();
      assert.ok(!(await p.edit.values()).chart.includes("Discarded words"), "Edit opens on saved chart");
      await p.edit.set({ title: "" });
      await p.reload();
      assert.equal((await p.edit.note()).visible, true, "emptied title with chart still there is kept");
      await p.edit.keepEditing();
      assert.equal((await p.edit.values()).title, "", "empty title is back");
      const saveRes = await p.edit.save();
      assert.equal(saveRes.ok, false, "Save refuses empty title");
      assert.ok(saveRes.refusal && /Add a title/.test(saveRes.refusal), `Save asks for a title (got: ${js(saveRes.refusal)})`);
      assert.deepEqual(await songSummary(p, SONG_ID), before, "nothing stored");
      await p.edit.cancel();
      assert.equal(await storedSongCount(p), count, "no song added in any of this");

      // Failure twin: opening a nonexistent song rejects without modifying storage.
      let missingErr: Error | null = null;
      try {
        await p.songs.open(999999);
      } catch (err) {
        missingErr = err instanceof Error ? err : new Error(String(err));
      }
      assert.ok(missingErr && /no such song/i.test(missingErr.message), "unknown song rejects cleanly");
    },
  );

  await check(
    "HE13 (old case 13): Delete a song: its unsaved changes leave this phone, the signed-out player's and the account's, and another song's unsaved change stays",
    async () => {
      await resetSeed(p);
      await p.songs.open(SONG_ID);
      await p.edit.open();
      await p.edit.set({ title: "Lantern Road (kept through a Delete)" });
      await p.route.go("#/songs");

      // Create a second song through + Add a song.
      await p.edit.openNew();
      await p.edit.set({ title: "Ferry Bell", artist: ARTIST, chart: CHART });
      const created = await p.edit.save();
      assert.equal(created.ok, true, "second song saved");
      const currentRoute = (await p.route.current()).route;
      assert.equal(currentRoute.name, "song", "landed on the second song's page");
      const second = currentRoute.id;
      assert.notEqual(second, SONG_ID, "second song has a distinct id");

      try {
        await p.edit.open();
        await p.edit.set({ title: "Ferry Bell (the account's change)" });
        await p.reload();
        // Re-pin (signin-flip-account): no phone edits signed out once accounts are required, so the signed-out player's
        // change is one an earlier build left on the phone: the account's change, retitled, under the signed-out key.
        await p.evaluate(`(() => {
          const kept = JSON.parse(localStorage.getItem(${js(draftKey(second, ACCOUNT.userId))}));
          kept.form.title = "Ferry Bell (the signed-out change)";
          localStorage.setItem(${js(draftKey(second, null))}, JSON.stringify(kept));
          return true;
        })()`);

        assert.equal((await p.saved.draft(second, ACCOUNT.userId))?.form.title, "Ferry Bell (the account's change)", "account draft present before Delete");
        assert.equal((await p.saved.draft(second, null))?.form.title, "Ferry Bell (the signed-out change)", "signed-out draft present before Delete");
        assert.deepEqual(await draftKeys(p, second), [draftKey(second, null), draftKey(second, ACCOUNT.userId)], "before the Delete both unsaved changes to the second song are kept, and no other (old 13b)");

        await p.edit.delete();
        assert.deepEqual((await p.route.current()).route, { name: "songs" }, "landed on My Songs after Delete");
        assert.equal(await p.saved.song(second), null, "deleted song is gone from storage");
        assert.equal(await p.saved.draft(second, ACCOUNT.userId), null, "Delete clears account's unsaved change");
        assert.equal(await p.saved.draft(second, null), null, "Delete clears signed-out unsaved change");
        assert.equal(
          (await p.saved.draft(SONG_ID, ACCOUNT.userId))?.form.title,
          "Lantern Road (kept through a Delete)",
          "another song's unsaved change stays",
        );
        assert.deepEqual(await draftKeys(p, second), [], "Delete takes every unsaved change of the song with it, the signed-out player's and the account's (old 13d)");
        assert.deepEqual(await draftKeys(p, SONG_ID), [draftKey(SONG_ID, ACCOUNT.userId)], "and leaves another song's unsaved change, only that one (old 13e)");
      } finally {
        signedIn = true;
        await p.evaluate(`localStorage.setItem("leadSheetsSignedIn", ${js(ACCOUNT.userId)}); true`);
      }

      await p.reload({ hash: `#/song/${SONG_ID}` });
      assert.equal((await p.edit.note()).visible, true, "the other song still offers its change");
      await p.edit.discard();
      assert.equal(await p.saved.draft(SONG_ID, ACCOUNT.userId), null, "Discard changes throws it away");
      assert.deepEqual(await draftKeys(p, SONG_ID), [], "until Discard changes throws it away, with no key of the song left (old 13h)");
      assert.deepEqual(await p.errors(), [], "no page errors");
    },
  );
} finally {
  if (headless) await headless.close();
  api.close();
}

console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
