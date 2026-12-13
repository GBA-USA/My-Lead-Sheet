// Bite proof for check:security-headers: each mutation is applied in place, the check runs, the FAIL lines are kept,
// and the file's original bytes are written back (also on a crash). Run from the repo root:
//   node reports/security-headers/mutate.mjs        (CHROME names the browser)
// Writes reports/security-headers/mutate-results.txt.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const API = "functions/api/[[path]].ts";
const C = "functions/c/[[path]].ts";
const HEADERS = "public/_headers";
const CHECK = "scripts/check-security-headers.ts";

const MUTATIONS = [
  { id: "M1", what: "_headers drops nosniff", edits: [[HEADERS, "  X-Content-Type-Options: nosniff\n", ""]] },
  {
    id: "M2",
    what: "functions/c returns the Worker's answer bare (its import goes too, or tsc -p worker stops the run)",
    edits: [
      [C, `import { withSecurityHeaders } from "../api/[[path]]";\n`, ""],
      [C, "withSecurityHeaders(await env.API.fetch(request))", "env.API.fetch(request)"],
    ],
  },
  {
    id: "M3",
    what: "withSecurityHeaders loses its 101/WebSocket guard",
    edits: [[API, "  if (response.status === 101 || response.webSocket) return response;\n", ""]],
  },
  { id: "M4", what: "_headers makes the CSP blocking", edits: [[HEADERS, "Content-Security-Policy-Report-Only:", "Content-Security-Policy:"]] },
  {
    id: "M4b",
    what: "probe: blocking CSP with the check's header asserts on the page turned off, so only the browser asserts judge",
    edits: [
      [HEADERS, "Content-Security-Policy-Report-Only:", "Content-Security-Policy:"],
      [CHECK, `assertSecured((name) => home.headers[name] ?? null, "the page as served");`, ""],
      [CHECK, `assertSecured((name) => page[name] ?? null, "the page as the browser received it");`, ""],
    ],
  },
  { id: "M5", what: "vite.config.ts precaches _headers again", edits: [["vite.config.ts", `PUBLISHED, "_headers"]`, "PUBLISHED]"]] },
  {
    id: "M6",
    what: "withSecurityHeaders drops the status",
    edits: [[API, "new Response(response.body, response)", "new Response(response.body, { headers: response.headers })"]],
  },
  {
    id: "M7",
    what: "_headers and the Functions disagree on the referrer rule",
    edits: [[HEADERS, "Referrer-Policy: strict-origin-when-cross-origin", "Referrer-Policy: no-referrer"]],
  },
];

const out = [];
for (const mutation of MUTATIONS) {
  const saved = new Map();
  try {
    for (const [file, from, to] of mutation.edits) {
      const path = join(root, file);
      const text = saved.get(path) ?? readFileSync(path, "utf8");
      if (!saved.has(path)) saved.set(path, text);
      const now = readFileSync(path, "utf8").replace(/\r\n/g, "\n");
      if (!now.includes(from)) throw new Error(`${mutation.id}: ${file} has no ${JSON.stringify(from)}`);
      writeFileSync(path, now.replace(from, to));
    }
    const run = spawnSync("npm run check:security-headers", { cwd: root, shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    const fails = run.stdout.split("\n").filter((line) => line.startsWith("FAIL "));
    out.push(`${mutation.id} ${mutation.what}: exit ${run.status}`, ...fails.map((line) => `  ${line.slice(0, 300)}`), "");
  } finally {
    for (const [path, text] of saved) writeFileSync(path, text);
  }
}
writeFileSync(join(root, "reports", "security-headers", "mutate-results.txt"), out.join("\n"));
console.log(out.join("\n"));
