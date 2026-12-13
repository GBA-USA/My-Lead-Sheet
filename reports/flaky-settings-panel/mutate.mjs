// Builds one scratch mutant of scripts/check-settings-panel.ts for the flaky-settings-panel proof.
// usage: node reports/flaky-settings-panel/mutate.mjs <source.ts> <mutant> <out.ts>
//   source  the check as it is at head, or the base copy (git show origin/mls-int-20261113:scripts/check-settings-panel.ts)
//   mutant  busy2s  Sign out disabled for 2 s after the sheet opens, then enabled (the CI busy window, simulated)
//           stuck   Sign out disabled for good (a button disabled past 15 s)
//           swallow Sign out enabled, clicked, and the click never reaches the app (an app that ignores the tap)
// The line is inserted just before the Sign out click: the scripted .click() at base, the wait-then-click at head.
// Nothing else in the file changes. Delete the out file after the run; it is never committed.
import { readFileSync, writeFileSync } from "node:fs";

const [source, mutant, out] = process.argv.slice(2);
const SIGN_OUT = `__p5.button(document.querySelector(".account-sheet"), "Sign out")`;
const INJECT = {
  busy2s: `await evaluate(\`(() => { const out = ${SIGN_OUT}; out.disabled = true; setTimeout(() => { out.disabled = false; }, 2000); })()\`);`,
  // disabled now, in this turn, and again every 10 ms after (a first try that only set the interval left a 10 ms gap the click got through)
  stuck: `await evaluate(\`(() => { const hold = () => { const out = ${SIGN_OUT}; if (out) out.disabled = true; }; hold(); setInterval(hold, 10); })()\`);`,
  swallow: `await evaluate(\`window.addEventListener("click", (event) => { if (event.target?.textContent?.trim() === "Sign out") event.stopImmediatePropagation(); }, true)\`);`,
}[mutant];
if (!INJECT) throw new Error(`unknown mutant ${mutant}`);

const text = readFileSync(source, "utf8");
const eol = text.includes("\r\n") ? "\r\n" : "\n";
const lines = text.split(/\r?\n/);
const anchors = lines.flatMap((line, at) => (line.includes(`${SIGN_OUT}.click()`) || line.includes(`"Sign out to be enabled", 15000`) ? [at] : []));
if (anchors.length !== 1) throw new Error(`expected one Sign out click line, found ${anchors.length}`);
const at = anchors[0];
lines.splice(at, 0, `${lines[at].match(/^\s*/)[0]}${INJECT}`);
writeFileSync(out, lines.join(eol));
console.log(`${mutant}: inserted before line ${at + 1} of ${source}`);
