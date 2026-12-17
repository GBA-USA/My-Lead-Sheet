import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import type { LibraryFile } from "../src/types.ts";
import { SEEDED_ID } from "./seeded-keys.ts";

const seed = JSON.parse(readFileSync(new URL("../data/library.json", import.meta.url), "utf8")) as LibraryFile;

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
// signin-wall setup flip: src/account.tsx reads leadSheetsAccountRequired as it loads, before the fake store below exists. For that one
// import, a stand-in answers "0" for that key and throws for every other key, as the missing localStorage did, so nothing else changes.
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => {
      if (key === "leadSheetsAccountRequired") return "0";
      throw new ReferenceError("localStorage is not defined");
    },
    setItem: () => {
      throw new ReferenceError("localStorage is not defined");
    },
  },
});
const ui: { renderApp: () => string; renderOpenMenu: () => string; renderLockedMenu: () => string } = await import(pathToFileURL(bundle).href);

// signin-wall setup flip: "0" keeps the signed-out #/messages screen as it is before signin-flip-links.
const store = new Map<string, string>([["leadSheetsSignedIn", SEEDED_ID], ["leadSheetsAccountRequired", "0"]]);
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
  const tabs = attrs(html, /<a [^>]*role="tab"[^>]*>/g);
  if (hash.startsWith("#/live") || hash.startsWith("#/gig") || hash.startsWith("#/messages")) {
    check(tabs.length === 0, `${hash} shows no tabs`);
    continue;
  }
  check(tabs.length === 3, `${hash} shows three tabs`);
  for (const tab of tabs) {
    const panel = attr(tab, "aria-controls");
    const panelTag = panel ? html.match(new RegExp(`<[^>]* id="${panel}"[^>]*>`))?.[0] : undefined;
    check(!!panelTag && attr(panelTag, "role") === "tabpanel", `${hash} tab ${attr(tab, "href")} controls a tabpanel`);
    check(!!panelTag && attr(panelTag, "aria-labelledby") !== undefined && html.includes(`id="${attr(panelTag, "aria-labelledby")}"`), `${hash} tabpanel is labelled by its tab`);
    check(attr(tab, "id") !== undefined, `${hash} tab ${attr(tab, "href")} has an id`);
  }
  const focusable = tabs.filter((tab) => attr(tab, "tabindex") === "0");
  check(focusable.length === 1 && attr(focusable[0], "aria-selected") === "true", `${hash} only the selected tab is in the tab order`);
  check(tabs.filter((tab) => attr(tab, "tabindex") === "-1").length === 2, `${hash} the other tabs are out of the tab order`);
}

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
  // The signed-out line is cook signin-flip-links's: this one case renders signed out.
  store.delete("leadSheetsSignedIn");
  const html = render(hash);
  store.set("leadSheetsSignedIn", SEEDED_ID);
  check(/<h1[^>]*>Messages<\/h1>/.test(html), `${hash} is titled Messages`);
  check(visibleText(html).includes("Sign in to see your messages."), `${hash} signed out asks the player to sign in`);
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
console.log(`screens ok: ${routes.length} routes, one h1 each, tabs point at their panel, empty setlist, Edit/Delete only on own songs`);
