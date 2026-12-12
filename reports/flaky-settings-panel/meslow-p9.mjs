// The self-verify judge's meslow probe, anchored on P9 now that P22 has its own Account tap.
// Holds the account sheet's mount-time GET /api/me until 20 ms after the Sign out reply, inserted before P9's Account tap.
// usage: node meslow-p9.mjs <check.ts> <out.ts>
import { readFileSync, writeFileSync } from "node:fs";

const [source, out] = process.argv.slice(2);
const INJECT =
  "await evaluate(`(() => { const real = window.fetch; let held = []; window.fetch = function (input, init) { " +
  "const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname; " +
  "const method = (init && init.method) || 'GET'; const reply = real.apply(this, arguments); " +
  "if (path === '/api/me' && method === 'GET') return reply.then((r) => new Promise((done) => held.push(() => done(r)))); " +
  "if (path === '/api/auth/sign-out') return reply.then((r) => { setTimeout(() => { const go = held; held = []; go.forEach((f) => f()); window.fetch = real; }, 20); return r; }); " +
  "return reply; }; })()`);";
const text = readFileSync(source, "utf8");
const eol = text.includes("\r\n") ? "\r\n" : "\n";
const lines = text.split(/\r?\n/);
const p9 = lines.findIndex((line) => line.includes('await check("P9 shared phone"'));
if (p9 < 0) throw new Error("no P9 case");
const at = lines.findIndex((line, index) => index > p9 && line.includes('aria-label=Account]"), "Account")`, "Account")'));
if (at < 0) throw new Error("no Account tap in P9");
lines.splice(at, 0, `${lines[at].match(/^\s*/)[0]}${INJECT}`);
writeFileSync(out, lines.join(eol));
console.log(`meslow-p9: inserted before line ${at + 1} of ${source}`);
