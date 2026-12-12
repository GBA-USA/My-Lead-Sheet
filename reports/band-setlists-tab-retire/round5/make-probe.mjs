import { readFileSync, writeFileSync } from "node:fs";
const [, , input, output] = process.argv;
const text = readFileSync(input, "utf8");
const from = "await s.evaluate(`window.__hang = false`);";
const to = "await s.evaluate(`window.__hang = false; (() => { const inner = window.fetch; window.fetch = function (input, init) { const path = new URL(typeof input === \"string\" ? input : input.url ?? String(input), location.href).pathname; if (path === \"/api/bands/library\") return new Promise((done) => setTimeout(done, 1500)).then(() => inner.call(this, input, init)); return inner.call(this, input, init); }; })()`); // PROBE: slow latest()";
if (text.split(from).length !== 2) throw new Error("probe anchor not found exactly once");
writeFileSync(output, text.replace(from, to));
