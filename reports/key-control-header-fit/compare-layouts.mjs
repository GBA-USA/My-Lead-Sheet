// Compares layouts-before.json with layouts-after.json, which check:key-control-findable writes when SHOTS is set.
// Members, guests and a locked leader must match to 0.1 px. The leader's rows go to a table.
import { readFileSync } from "node:fs";
const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
const [before, after] = [read("layouts-before.json"), read("layouts-after.json")];
const others = Object.keys(before).filter((key) => !key.endsWith(" leads"));
const moved = others.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
for (const key of Object.keys(before).filter((each) => each.endsWith(" leads"))) console.log(`${key}: ${before[key].height} px, ${before[key].rows} rows -> ${after[key]?.height} px, ${after[key]?.rows} rows`);
for (const key of moved) console.log(`FAIL ${key} changed\n  ${JSON.stringify(before[key])}\n  ${JSON.stringify(after[key])}`);
console.log(`${moved.length ? "FAIL" : "ok  "} ${others.length - moved.length} of ${others.length} member, guest and locked bars are the same`);
process.exit(moved.length || others.length === 0 ? 1 : 0);
