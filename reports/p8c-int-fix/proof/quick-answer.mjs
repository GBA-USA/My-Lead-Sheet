/**
 * Runs the check's own P8c six times (TIMES=<n> for another count) with the server's word reaching the closing page at
 * once, where CI had it win that race by chance. The word is the true one, "ended", and the page asks for it only if it
 * hears the set end, so a phone that is really closed never does. Nothing else in the case changes.
 *   node reports/p8c-int-fix/proof/quick-answer.mjs <scratch tree>   then, there: SETLIST_PHONE_ONLY=P8c npm run check:setlist-guest-phone
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const times = Number(process.env.TIMES ?? 6);
const file = join(process.argv[2], "scripts/check-setlist-guest-phone.ts");
const text = readFileSync(file, "utf8").replaceAll("\r\n", "\n");
const from = text.indexOf('  await check("P8c ');
const to = text.indexOf("\n  });\n", from);
if (from < 0 || to < 0) throw new Error("P8c is not there");
const swap = (body, old, next) => {
  if (body.split(old).length !== 2) throw new Error(`not there exactly once: ${old}`);
  return body.replace(old, () => next);
};
const QUICK = `(() => { const send = window.fetch; window.fetch = (input, init) => String(input).includes("/gig/open") ? Promise.resolve(Response.json({ gig: { status: "ended" } })) : send(input, init); })()`;
let body = text.slice(from, to);
body = swap(body, '  await check("P8c ', '  for (let time = 0; time < ' + times + '; time += 1) await check("P8c ');
body = swap(body, "    await close();\n", `    await site.evaluate(${JSON.stringify(QUICK)});\n    await close();\n`);
writeFileSync(file, text.slice(0, from) + body + text.slice(to));
