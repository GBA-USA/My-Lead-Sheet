import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { LibraryFile } from "../src/types.ts";
import { existingLibrary } from "./app-page.ts";
import { SEEDED_ID } from "./seeded-keys.ts";

const seed = JSON.parse(readFileSync(new URL("../scripts/fixtures/seed-15.json", import.meta.url), "utf8")) as LibraryFile;

let failures = 0;
function check(ok: boolean, message: string) {
  if (!ok) {
    failures += 1;
    console.error(`FAIL ${message}`);
  }
}

const entry = `
  import { createElement } from "react";
  import { renderToStaticMarkup } from "react-dom/server";
  import { App } from "./src/App.tsx";
  import { OverflowMenu } from "./src/controls.tsx";
  const noop = () => {};
  export const renderApp = () => renderToStaticMarkup(createElement(App));
  export const renderOpenMenu = () =>
    renderToStaticMarkup(createElement(OverflowMenu, { label: "More", open: true, onToggle: noop, onClose: noop, onEdit: noop, onDelete: noop }));
  export const renderLockedMenu = () =>
    renderToStaticMarkup(createElement(OverflowMenu, { label: "More", open: true, onToggle: noop, onClose: noop }));
`;
const result = await build({
  stdin: { contents: entry, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "tsx" },
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  jsx: "automatic",
  loader: { ".css": "empty" },
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  logLevel: "silent",
});
const bundle = join(mkdtempSync(join(tmpdir(), "check-screens-")), "ui.mjs");
writeFileSync(bundle, result.outputFiles[0].text);
const ui: { renderApp: () => string; renderOpenMenu: () => string; renderLockedMenu: () => string } = await import(pathToFileURL(bundle).href);

const existing = await existingLibrary();
const store = new Map<string, string>([["leadSheetsSignedIn", SEEDED_ID], [existing.key, existing.text]]);
const page = { hash: "" };
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
  window: { location: page, addEventListener() {}, removeEventListener() {} },
});

function render(hash: string): string {
  page.hash = hash;
  return ui.renderApp();
}

render("#/songs");
const stored = JSON.parse(store.get("leadSheetsLibraryV2")!);
stored.setlists.push({ id: 77, name: "Empty night", songIds: [] });
store.set("leadSheetsLibraryV2", JSON.stringify(stored));
const count = (html: string, pattern: RegExp) => html.match(new RegExp(pattern, "g"))?.length ?? 0;
const attrs = (html: string, tag: RegExp) => [...html.matchAll(tag)].map((match) => match[0]);
const attr = (element: string, name: string) => element.match(new RegExp(`${name}="([^"]*)"`))?.[1];

const firstSetlist = seed.setlists[0];
const routes = ["#/songs", "#/setlists", "#/bands", `#/song/${seed.songs[0].id}`, "#/song/999", `#/live/${firstSetlist.id}/0`, `#/live/${firstSetlist.id}/99`, "#/live/77/0", "#/live/404/0", "#/settings", "#/band/band_x", "#/band/band_x/plan/gig_x?setlist=set_x", "#/gig/band_x/gig_x", "#/gig/band_x/gig_x/0", "#/messages", "#/messages/dm_x"];

for (const hash of routes) {
  const html = render(hash);
  check(count(html, /<h1[ >]/) === 1, `${hash} has exactly one h1 (found ${count(html, /<h1[ >]/)})`);
  // The top tabs and their tabpanel are gone (nav-hamburger): every screen has one shut ☰ whose menu holds the three sections.
  check(attrs(html, /<a [^>]*role="tab"[^>]*>/g).length === 0, `${hash} shows no tab row`);
  const menu = attrs(html, /<button [^>]*class="icon-btn nav-menu-btn"[^>]*>/g);
  check(menu.length === 1 && attr(menu[0], "aria-label") === "Menu" && attr(menu[0], "aria-expanded") === "false", `${hash} has one shut ☰ named Menu`);
  const scroll = html.match(/<div [^>]*id="sheet-scroll"[^>]*>/)?.[0];
  check(!!scroll && attr(scroll, "role") === undefined && !!attr(scroll, "aria-label"), `${hash} #sheet-scroll is no tabpanel and is labelled with its section`);
  const rows = attrs(html, /<button [^>]*data-nav="(?:songs|setlists|bands)"[^>]*>/g);
  const own = rows.filter((row) => attr(row, "aria-current") === "page").length;
  check(rows.length === 3 && own === (hash.startsWith("#/messages") ? 0 : 1), `${hash} the menu holds the three sections, ${hash.startsWith("#/messages") ? "none" : "one"} of them the screen's own (found ${rows.length}, ${own})`);
}

// The existing player's 15 songs, each in My Songs once: a lost, doubled or wrong one shows here.
const listed = [...render("#/songs").matchAll(/<span class="song-title">([^<]*)<\/span>/g)].map((match) => match[1].replaceAll("&#x27;", "'").replaceAll("&amp;", "&")).sort();
check(JSON.stringify(listed) === JSON.stringify(seed.songs.map((song) => song.title).sort()), `My Songs lists the player's ${seed.songs.length} songs, each once (found ${listed.join(", ")})`);

const empty = render("#/live/77/0");
check(empty.includes("This setlist is empty."), "an empty setlist says it is empty");
check(!empty.includes("1/0"), "an empty setlist does not count 1/0");
check(!empty.includes("isn&#x27;t in this library") && !empty.includes("isn't in this library"), "an empty setlist is not called missing");
check(!empty.includes("Next song"), "an empty setlist hides Prev and Next");
check(render("#/live/404/0").includes("That setlist isn&#x27;t in this library."), "a setlist id that does not exist is still called missing");
check(count(render("#/setlists"), /This setlist is empty\./) === 1, "the Setlists tab says the empty setlist is empty");

const componentNames = readdirSync(new URL("../src", import.meta.url))
  .filter((name) => name.endsWith(".tsx"))
  .flatMap((name) => [...readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8").matchAll(/^(?:export )?function ([A-Z]\w+)\(/gm)].map((match) => match[1]));
const INTERNAL_NAMES = [/\bfixture\b/i, /\bscaffold\b/i, /\bcook\b/i, /\b[CL][0-9]+[a-z]?\b/, /\bTODO\b/, new RegExp(`\\b(?:${[...new Set(componentNames)].join("|")})\\b`)];
const visibleText = (html: string) =>
  html
    .replace(/<div class="(?:chords|bars)"[^>]*>[\s\S]*?<\/div>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
for (const hash of routes) {
  const found = INTERNAL_NAMES.flatMap((pattern) => visibleText(render(hash)).match(pattern) ?? []);
  check(found.length === 0, `${hash} no internal names in visible text (found: ${found.join(", ") || "none"})`);
}

for (const hash of ["#/messages", "#/messages/dm_x"]) {
  // Server render runs no effects: with no mark and no stored answer, the launch hold renders instead of Messages.
  store.delete("leadSheetsSignedIn");
  const html = render(hash);
  store.set("leadSheetsSignedIn", SEEDED_ID);
  check(visibleText(html).includes("Checking…"), `${hash} signed out renders the launch hold`);
  check(!/<h1[^>]*>Messages<\/h1>/.test(html) && !visibleText(html).includes("Sign in to see your messages."), `${hash} signed out renders no Messages text`);
}

const pastEnd = render(`#/live/${firstSetlist.id}/99`);
check(pastEnd.includes(`${firstSetlist.songIds.length}/${firstSetlist.songIds.length}`), "a live index past the end counts the last song");

const menuItems = (html: string) => attrs(html, /<button [^>]*role="menuitem"[^>]*>[^<]*/g).filter((item) => /(Edit|Delete)$/.test(item));
const ownMenu = ui.renderOpenMenu();
check(menuItems(ownMenu).length === 2 && menuItems(ownMenu).every((item) => !/\sdisabled=""/.test(item)), "on a song the player made, Edit and Delete are enabled");
check(!ownMenu.includes("Only songs you made can be edited."), "and the menu shows no locked note");
const lockedMenu = ui.renderLockedMenu();
check(menuItems(lockedMenu).length === 2 && menuItems(lockedMenu).every((item) => /\sdisabled=""/.test(item)), "on a built-in song, Edit and Delete are disabled");
check(lockedMenu.includes("Only songs you made can be edited."), "and the menu says only songs you made can be edited");
check(![ownMenu, lockedMenu].some((menu) => menu.includes("Coming in a later version")), "neither menu says Edit and Delete are coming later");
check(!/>Add</.test(render("#/songs")), "there is still no Add button");

if (failures) {
  console.error(`${failures} screen check(s) failed`);
  process.exit(1);
}
console.log(`screens ok: ${routes.length} routes, one h1 each, a shut ☰ menu and no tab row on each, empty setlist, Edit/Delete only on own songs`);
