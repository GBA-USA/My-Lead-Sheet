// Fix pass 3 mutant: drop `accountSet.current` from the opening /api/me reply's error path only
// (the 2nd and 3rd `if (!live || accountSet.current) return;`). The 1st, the success gate, stays.
// usage: node mut-error-gate.mjs <path to src/account.tsx>
import fs from "node:fs";
const file = process.argv[2];
const gate = "if (!live || accountSet.current) return;";
const text = fs.readFileSync(file, "utf8");
const parts = text.split(gate);
if (parts.length !== 4) throw new Error(`expected 3 gates, found ${parts.length - 1}`);
const out = parts[0] + gate + parts[1] + "if (!live) return;" + parts[2] + "if (!live) return;" + parts[3];
fs.writeFileSync(file, out);
console.log("replaced 2 error-path gates; accountSet.current reads left: " + (out.split("accountSet.current").length - 1));
