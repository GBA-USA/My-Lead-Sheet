import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { startApi, TEST_ORIGIN } from "./api-session.ts";
import { PASSWORD_PEPPER, passwordPlayer } from "./app-page.ts";

/**
 * ChordPro text in the shape `songToChordPro` writes for a one-line chart in C: title, artist, key, and one verse.
 * The phone sends that text as `song`, not the chart object.
 */
export const chartText = (title: string, artist: string, lyric: string) =>
  [`{title: ${title}}`, `{artist: ${artist}}`, `{key: C}`, `{start_of_verse: label="Verse 1"}`, `[G]${lyric}`, `{end_of_verse}`].join("\n");

/**
 * The share-song body `src/band-library.tsx` posted at 5eb3c17: ChordPro text, the phone's song id, and no `shareId`.
 * `copyId` is omitted, as `JSON.stringify` omits it when the song is the player's own.
 */
export function appShareBody(bandId: string, chordpro: string, choice: "private" | "public", localId: number) {
  return { bandId, song: { chordpro }, choice, localId };
}

type Player = Awaited<ReturnType<typeof passwordPlayer>>;

/**
 * Share one chart Private, then Public, then Public again, with the app body that carries no share id.
 * On 5eb3c17 this stores three rows. After the fix the band holds one row, the later replies say
 * `alreadyInBand`, and the Private choice is left as it was.
 */
export async function reproBandDupes(base: string, origin: string) {
  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrydupes");
  const bandId = (await terry.call("/api/bands/create", { name: "Neon Notes" })).body.bandId as string;
  const song = chartText("Neon Moon", "Brooks & Dunn", "When the sun goes down on my side of town");
  const send = (choice: "private" | "public") => terry.call("/api/bands/library/share-song", appShareBody(bandId, song, choice, 11));
  const [first, second, third] = [await send("private"), await send("public"), await send("public")];
  for (const reply of [first, second, third]) assert.equal(reply.status, 200, `share accepted (${JSON.stringify(reply.body)})`);
  assert.equal(first.body.alreadyInBand, undefined, "the first share is a new row");
  assert.equal(second.body.alreadyInBand, true, "sharing it again says it is already in the band");
  assert.equal(third.body.alreadyInBand, true, "and so does a third share");
  assert.deepEqual(
    [first.body.songId, second.body.songId, third.body.songId],
    [first.body.songId, first.body.songId, first.body.songId],
    "three shares of one chart make one row",
  );
  assert.deepEqual(
    [first.body.sharedAs, second.body.sharedAs, third.body.sharedAs],
    ["private", "private", "private"],
    "a later Public share does not change the Private choice",
  );
  assert.deepEqual([second.body.rev, second.body.sharedAt], [first.body.rev, first.body.sharedAt], "the row is returned unchanged");
  const library = await terry.call("/api/bands/library", { bandId });
  const rows = (library.body.songs as { song: { title: string }; songId: string }[]).filter((item) => item.song.title === "Neon Moon");
  assert.equal(rows.length, 1, `the band list shows one Neon Moon (${rows.length})`);
  assert.equal(rows[0].songId, first.body.songId, "and it is the row the first share made");
  return { terry, bandId, song, songId: first.body.songId as string };
}

const ranDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (ranDirectly) {
  const api = await startApi({ PASSWORD_PEPPER });
  try {
    await reproBandDupes(api.base, TEST_ORIGIN);
    console.log("repro-band-dupes passed");
  } finally {
    await api.worker.dispose();
  }
}
