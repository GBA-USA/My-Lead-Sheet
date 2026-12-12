// Mutation proof for check:setlist-band-refs. Each mutation undoes one line of the fix in place, runs the check once and
// restores the file from memory (also on a crash), so run it only with the fix committed and nothing else editing src/.
// Usage, from the worktree root: node reports/setlist-band-refs/mutate.mjs [M1 M2 ...]
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const MUTATIONS = [
  { id: "M1", file: "src/stage-bar.tsx", from: "setlistSong(library.songs, held, setlist.songRefs[index])", to: "setlistSong(library.songs, [], setlist.songRefs[index])", want: "Live opens the band song" },
  { id: "M2", file: "src/library-lists.tsx", from: 'href={songByRef(songs, ref) ? songHref(song.id, "setlists") : heldSongHref(ref)}', to: 'href={songHref(song.id, "setlists")}', want: "tapping a band row opens the band song" },
  { id: "M3", file: "src/App.tsx", from: "notOwn = notOwnSong(route, library.songs, activeSong)", to: "notOwn = bandRoute || !!gigRoute", want: "Live band song has no Edit or Delete" },
  { id: "M4", file: "src/setlist-builder.tsx", from: "songs={[...songs, ...held]}", to: "songs={songs}", want: "builder shows the band song" },
  { id: "M5", file: "src/setlist-builder.tsx", from: "setlistSong(songs, held, item.ref)", to: "setlistSong(songs, [], item.ref)", want: "builder shows the band song" },
  { id: "M6", file: "src/library-lists.tsx", from: "songs={[...songs, ...held]}", to: "songs={songs}", want: "list shows the band song" },
  { id: "M7", file: "src/library-lists.tsx", from: "const song = setlistSong(songs, held, ref);", to: "const song = setlistSong(songs, [], ref);", want: "list shows the band song" },
  { id: "M8", file: "src/setlist-band-songs.ts", from: "? `${userId}/${generation}` : null", to: "? userId : null", want: "clearing the band updates the list" },
];

const only = process.argv.slice(2);
const results = [];
for (const m of MUTATIONS.filter((each) => only.length === 0 || only.includes(each.id))) {
  const original = readFileSync(m.file, "utf8");
  const parts = original.split(m.from);
  if (parts.length !== 2) throw new Error(`${m.id}: ${parts.length - 1} matches in ${m.file}`);
  let out = "";
  try {
    writeFileSync(m.file, parts.join(m.to));
    try {
      out = execFileSync(process.execPath, ["--experimental-strip-types", "scripts/check-setlist-band-refs.ts"], { encoding: "utf8", maxBuffer: 1 << 26 });
    } catch (error) {
      out = String(error.stdout ?? "") + String(error.stderr ?? "");
    }
  } finally {
    writeFileSync(m.file, original);
  }
  const fails = out.split(/\r?\n/).filter((line) => line.startsWith("FAIL "));
  const killed = fails.some((line) => line.startsWith(`FAIL ${m.want}:`));
  results.push(`${m.id} ${killed ? "KILLED" : "SURVIVED"} ${m.file}: ${JSON.stringify(m.from)} -> ${JSON.stringify(m.to)}\n   wanted red: ${m.want}\n   ${fails.join("\n   ") || "(no FAIL lines)"}`);
  console.log(results.at(-1));
}
const survived = results.filter((line) => line.includes(" SURVIVED ")).length;
console.log(`${results.length - survived} of ${results.length} killed`);
process.exit(survived ? 1 : 0);
