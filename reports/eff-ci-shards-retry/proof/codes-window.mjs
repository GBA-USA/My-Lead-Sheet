// Reads a check:codes log written with fetch-clock.mjs preloaded and prints the in-person code window:
// from the in-person code the Stop block uses (minted at check-codes.ts:43 today) to the land right after
// Mike's refused stop (:124).
// The code lives 10 x CODE_MINUTE_MS = 10 x 100 = 1000 ms (worker/codes.ts:57, check-codes.ts:12,32).
// Exit 1 when the window is past that life, the condition that turns :124 into "410 !== 302".
import { readFileSync } from "node:fs";

const LIFE_MS = 10 * 100;
const rows = readFileSync(process.argv[2], "utf8")
  .split(/\r?\n/)
  .filter((line) => line.startsWith("FETCH "))
  .map((line) => {
    const [, sent, , method, path, ...rest] = line.split(" ");
    return { sent: Number(sent), method, path, rest: rest.join(" ") };
  });
const stop = rows.findIndex((row) => row.path === "/api/codes/stop");
// The code the Stop block uses is the last in-person code minted (answered 200) before the first stop call.
const mint = rows.slice(0, stop >= 0 ? stop : rows.length).filter((row) => row.method === "POST" && row.path === "/api/codes" && row.rest.startsWith("friend-now") && row.rest.includes("-> 200")).at(-1);
const land = stop >= 0 ? rows.slice(stop + 1).find((row) => row.path.startsWith("/c/friend-now.")) : undefined;
if (!mint || !land) {
  console.log(`window: not measured (mint ${mint ? "seen" : "missing"}, land after stop ${land ? "seen" : "missing"}; the check stopped earlier)`);
  process.exit(2);
}
const between = rows.filter((row) => row.sent > mint.sent && row.sent < land.sent).length;
const window = land.sent - mint.sent;
console.log(`window: ${window} ms from mint to :124 land, ${between} requests between, code life ${LIFE_MS} ms, land answered ${land.rest.split("-> ")[1]}`);
process.exit(window > LIFE_MS ? 1 : 0);
