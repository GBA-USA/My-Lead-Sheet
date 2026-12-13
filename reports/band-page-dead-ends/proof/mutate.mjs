// Bite proof for check:band-dead-ends: apply one mutation to src/band-page.tsx, run the check, restore the file byte for byte.
// Usage (from the worktree root): node reports/band-page-dead-ends/proof/mutate.mjs <M1|M2|M3|M4|M5|M6|M7|M8>
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const FILE = "src/band-page.tsx";
const MUTANTS = {
  M1: [
    "the 400 bad-request read no longer marks the link dead",
    'if (caught instanceof ApiError && caught.reason === "bad-request") return setDead(true);\n',
    "",
  ],
  M2: ["a page with no band offers no Try again", "{band ? null : tryAgain}", "{null}"],
  M3: [
    "an account that only just arrived gets the not-a-member words again",
    'if (caught instanceof ApiError && caught.reason === "not-a-member" && stranger.current) return void gone("");\n',
    "",
  ],
  M4: [
    "an answer that lands after the page is gone reaches failed() again",
    "  const failed = (caught: unknown) => {\n    if (!alive.current) return;\n",
    "  const failed = (caught: unknown) => {\n",
  ],
  M5: [
    "a read with no answer counts as a dead link",
    'caught.reason === "bad-request") return setDead(true);',
    '(caught.reason === "bad-request" || caught.reason === "timed-out")) return setDead(true);',
  ],
  M6: [
    "the dead-link page has no Back to bands",
    '<p className="account-note">{MESSAGES["no-band"]}</p>\n        {backToBands}\n',
    '<p className="account-note">{MESSAGES["no-band"]}</p>\n',
  ],
  M7: ["an account that reads the band stays a stranger, so its removal says nothing", "      stranger.current = false;\n", ""],
  M8: [
    "a refusal with no band and nothing held shows Loading for good again",
    "        {error ? (\n          <>\n            {tryAgain}\n            {backToBands}\n          </>\n        ) : (\n          loading\n        )}\n",
    "        {loading}\n",
  ],
};

const name = process.argv[2];
const mutant = MUTANTS[name];
if (!mutant) throw new Error(`name one of ${Object.keys(MUTANTS).join(", ")}`);
const [what, from, to] = mutant;
const original = readFileSync(FILE);
const text = original.toString("utf8").replace(/\r\n/g, "\n");
if (text.split(from).length !== 2) throw new Error(`${name}: the text to mutate is not in ${FILE} exactly once`);
console.log(`${name}: ${what}`);
writeFileSync(FILE, text.replace(from, to));
let out;
let code = 0;
try {
  out = execSync("npm run check:band-dead-ends", { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 });
} catch (error) {
  out = String(error.stdout ?? "");
  code = error.status ?? 1;
} finally {
  writeFileSync(FILE, original);
}
const restored = readFileSync(FILE).equals(original);
for (const line of out.split("\n")) if (/^(ok {2}|FAIL)/.test(line)) console.log(line.slice(0, 160));
console.log(`${name}: check exit ${code}; ${FILE} restored byte for byte: ${restored}`);
process.exit(restored ? 0 : 2);
