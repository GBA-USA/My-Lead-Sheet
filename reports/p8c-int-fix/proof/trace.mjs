/**
 * Puts a traced case, T1, into the check in a scratch tree: P8c's own steps up to the held answer, run several times at
 * three CPU speeds. It prints when the close came back, when the closing page heard the end and dropped its pass, and what
 * the next page found on the phone at its first line.
 *   node reports/p8c-int-fix/proof/trace.mjs <scratch tree>   then, there: SETLIST_PHONE_ONLY=T1 npm run check:setlist-guest-phone
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const file = join(process.argv[2], "scripts/check-setlist-guest-phone.ts");
const text = readFileSync(file, "utf8");
const mark = '  await check("P8c ';
if (text.split(mark).length !== 2) throw new Error("P8c is not there exactly once");
const PAGE = `(() => {
  const at = () => Math.round(performance.timeOrigin + performance.now());
  const set = Storage.prototype.setItem;
  const log = (what) => { try { set.call(localStorage, "__trace", (localStorage.getItem("__trace") ?? "") + at() + " " + what + "\\n"); } catch {} };
  try { log("open " + location.search + " finds " + (localStorage.getItem("leadSheetsGuest") ?? "nothing").replace(/.*"passes"/, "passes")); } catch { return; }
  Storage.prototype.setItem = function (key, value) { set.call(this, key, value); if (key === "leadSheetsGuest" && value.includes("setOver")) log("writes setOver on " + location.search); };
  const Plain = window.WebSocket;
  window.WebSocket = class extends Plain { constructor(...args) { super(...args); this.addEventListener("message", (event) => { if (String(event.data).includes('"ended"')) log("socket says ended"); }); } };
  addEventListener("pagehide", () => log("pagehide " + location.search));
  const send = window.fetch;
  window.fetch = (input, init) => { if (String(input).includes("/gig/open")) log("asks gig/open"); return send(input, init); };
})();`;
const CASE = `  await check("T1 trace of P8c's close and end", async () => {
    await onEveryPage(${JSON.stringify(PAGE)});
    for (const [rate, wait] of [[1, false], [1, true], ...Array.from({ length: 16 }, (_, i) => [20, i % 2 === 1])] as [number, boolean][]) {
      const set = await makeSet("Trace set");
      const { gigId } = await goLive(set);
      await joinAs(set, "Wren", gigId);
      await site.evaluate('localStorage.removeItem("__trace")');
      await site.send("Emulation.setCPUThrottlingRate", { rate });
      const t0 = Date.now();
      await close();
      if (wait) await until('location.href === "about:blank"', "the old page gone");
      const closed = Date.now();
      await end(gigId);
      const ended = Date.now();
      await site.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await go(origin + "/?next#/songs");
      await until(says(WORDS.over), "over");
      const lines = (await site.evaluate<string>('localStorage.getItem("__trace")')).trim().split("\\n").map((line) => { const [at, ...rest] = line.split(" "); return (Number(at) - t0) + " " + rest.join(" ").slice(0, 150); });
      console.log("TRACE rate=" + rate + (wait ? " waited" : " as-is") + " close returned " + (closed - t0) + ", end answered " + (ended - t0) + " | " + lines.join(" | "));
    }
  });

`;
writeFileSync(file, text.replace(mark, () => CASE + mark));
