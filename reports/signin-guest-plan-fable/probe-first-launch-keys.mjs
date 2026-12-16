// Measures what today's app stores on a phone with no account, at its first launch and while only looking.
//   CHROME=<chrome or edge> node --experimental-strip-types reports/signin-guest-plan-fable/probe-first-launch-keys.mjs
// Run it from the repo root (vite reads data/ from the current folder). Read-only: it builds into the build cache,
// opens headless Chrome on a fresh profile, prints the localStorage keys and changes no tracked file.
// The wall build first-launch rule (docs/PLAN-signin-guest.md section 4.2) rests on two of its lines:
//   "empty phone"  a first launch with no tap stores the library key and nothing else (`loadLibrary` in src/storage.ts
//                  writes the built-in songs on its first call), so after one launch "holds a key" no longer tells an
//                  empty phone from one in use. The wall build must read the library key before that first write.
//   "check page"   the check harness seeds the Hold tip key before any page script, so "any leadSheets key" would count
//                  every check page as a phone in use. The library key does not: a check page starts without it.
import { fileURLToPath } from "node:url";
import { openSite } from "../../scripts/chrome.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const ROUTES = ["", "#/songs", "#/bands", "#/messages", "#/no-such-route"];
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function keysAfterLooking(name, options) {
  const site = await openSite(root, name, undefined, [], options);
  try {
    await site.send("Page.enable");
    const seen = [];
    for (const route of ROUTES) {
      await site.send("Page.navigate", { url: `${site.origin}/${route}` });
      await wait(1500);
      seen.push(await site.evaluate(`JSON.stringify(Object.keys(localStorage).sort())`));
    }
    await site.send("Page.reload");
    await wait(1500);
    seen.push(await site.evaluate(`JSON.stringify(Object.keys(localStorage).sort())`));
    const shown = await site.evaluate(`!!document.querySelector(".shell-header")`);
    return { keys: [...new Set(seen)], shown };
  } finally {
    await site.close();
  }
}

const empty = await keysAfterLooking("probe-keys-empty", { showHoldTip: true });
const page = await keysAfterLooking("probe-keys-check", {});
const lines = [
  [empty.shown && page.shown, `the app drew on both pages (${ROUTES.length} routes and a reload each, no tap)`],
  [
    empty.keys.length === 1 && empty.keys[0] === '["leadSheetsLibraryV2"]',
    `empty phone: the first launch stores the library key and nothing else: ${empty.keys.join(" then ")}`,
  ],
  [
    page.keys.length === 1 && page.keys[0] === '["leadSheetsLibraryV2","leadSheetsSeenHoldTip"]',
    `check page: the library key plus the harness tip seed: ${page.keys.join(" then ")}`,
  ],
];
for (const [ok, message] of lines) console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
process.exit(lines.every(([ok]) => ok) ? 0 : 1);
