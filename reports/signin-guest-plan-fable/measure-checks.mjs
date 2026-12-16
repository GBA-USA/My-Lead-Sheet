// Measures how each scripts/check-*.ts opens the app and whether it signs in (docs/PLAN-signin-guest.md section 2),
// and lists the lines that pin today's signed-out and guest-pass behaviour (the Rule flips of each build brief).
//   node reports/signin-guest-plan-fable/measure-checks.mjs fallout   -> the section 2 table (markdown)
//   node reports/signin-guest-plan-fable/measure-checks.mjs pins      -> every pin line, by check and kind
//   node reports/signin-guest-plan-fable/measure-checks.mjs summary   -> the counts only
// Read-only: it prints to stdout and changes nothing.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const dir = join(root, "scripts");
const files = readdirSync(dir)
  .filter((name) => /^check-.*\.ts$/.test(name))
  .sort();

/** How a check puts the app on a screen. The first match names it. */
const OPENS = [
  ["app-page", /from "\.\/app-page\.ts"/],
  ["chrome", /from "\.\/chrome\.ts"|openSite\(/],
  ["headless", /from "\.\/headless\.ts"|openHeadless\(/],
  ["metronome-page", /from "\.\/metronome-page\.ts"/],
  ["own Chrome", /process\.env\.CHROME[\s\S]*--headless/],
  ["fake-dom", /from "\.\/fake-dom\.ts"/],
  ["server render", /renderToStaticMarkup\(createElement\(App\)\)/],
];

/** A line that signs in, by any road. `sheet` roads go through the app's own sign-in screen, so the check starts signed out. */
const SIGNS = [
  ["sheet", /\bsignUp\(|pick\("Sign in"\)|Create an account|Sign in with /],
  ["api", /passwordPlayer\(|\/api\/auth\/|new Phone\(/],
  ["mark", /leadSheetsSignedIn/],
  ["preview", /preview-enter|PREVIEW_OPEN_ACCESS/],
];

/** Lines that pin today's rules. The build briefs list these as Rule flips. */
const PINS = [
  ["visitor", /Sign in to (see|add|join|test)|SIGN_IN_TO|signed-out (Bands|Messages|screen)|=== "Guest"|form === "guest"|settings-door-word/],
  ["mark", /leadSheetsSignedIn/],
  ["cookie", /clearBrowserCookies|deleteCookies|Network\.setCookie|Max-Age=0/],
  ["close", /closeSheets|account-close|closes? the (sign-in )?sheet|sheet (closes|closed)/],
  ["helper", /\bsignUp\(|pick\("Sign in"\)/],
  ["guest", /api\/guest\/|guests\/create|expiresAt|passEnds|lastPickDay|pass-too-long|latestPassEnd|pass-ended|pass-claimed|claimedBy|PassLength/],
  ["preview", /preview-enter|PREVIEW_OPEN_ACCESS|previewOpen/],
];

/** A table cell: a pipe gets a backslash (character 92) before it, so it does not end the cell. */
const cell = (text) =>
  text
    .trim()
    .slice(0, 110)
    .replaceAll("|", `${String.fromCharCode(92)}|`);

const rows = files.map((name) => {
  const lines = readFileSync(join(dir, name), "utf8").replaceAll("\r\n", "\n").split("\n");
  const text = lines.join("\n");
  const opens = OPENS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
  const first = (pattern) => {
    const at = lines.findIndex((line) => pattern.test(line));
    return at < 0 ? null : { at: at + 1, line: lines[at] };
  };
  const signs = SIGNS.flatMap(([kind, pattern]) => {
    const hit = first(pattern);
    return hit ? [{ kind, ...hit }] : [];
  });
  const pins = PINS.map(([kind, pattern]) => ({ kind, hits: lines.flatMap((line, index) => (pattern.test(line) ? [{ at: index + 1, line }] : [])) }));
  const opened = OPENS.map(([, pattern]) => first(pattern)).find(Boolean) ?? first(/process.env.CHROME/);
  return { name, check: name.replace(/^check-(.*)\.ts$/, "check:$1"), opens, opened, signs, pins };
});

const opening = rows.filter((row) => row.opens);
const never = opening.filter((row) => row.signs.length === 0);
const sheet = opening.filter((row) => row.signs.some((sign) => sign.kind === "sheet"));
const seeded = opening.filter((row) => row.signs.length > 0 && !row.signs.some((sign) => sign.kind === "sheet"));
const start = (row) =>
  never.includes(row)
    ? "never signs in"
    : sheet.includes(row)
      ? "starts signed out, signs in on the sign-in screen"
      : "signs in by API, cookie or mark";

const mode = process.argv[2] ?? "summary";
if (mode === "summary" || mode === "fallout") {
  console.log(
    `checks: ${rows.length}; open the app: ${opening.length}; never sign in: ${never.length}; sign in on the sign-in screen: ${sheet.length}; sign in by API, cookie or mark only: ${seeded.length}; never open the app: ${rows.length - opening.length}`,
  );
  for (const [kind] of OPENS)
    console.log(
      `  opens by ${kind}: ${opening.filter((row) => row.opens === kind).length} (never sign in: ${never.filter((row) => row.opens === kind).length})`,
    );
}
if (mode === "fallout") {
  console.log("\n| Check | Opens the app by | Signs in | Start | The grep line |\n|---|---|---|---|---|");
  for (const row of opening) {
    const sign = row.signs[0];
    const proof = sign
      ? `scripts/${row.name}:${sign.at} \`${cell(sign.line)}\``
      : `0 sign-in lines; opens at scripts/${row.name}:${row.opened.at} \`${cell(row.opened.line)}\``;
    console.log(
      `| ${row.check} | ${row.opens} | ${sign ? `yes (${row.signs.map((each) => each.kind).join(", ")})` : "no"} | ${start(row)} | ${proof} |`,
    );
  }
}
if (mode === "pins") {
  const only = process.argv[3];
  for (const row of rows) {
    for (const pin of row.pins) {
      if (pin.hits.length === 0 || (only && pin.kind !== only)) continue;
      console.log(`${row.check} ${pin.kind} ${pin.hits.length}: ${pin.hits.map((hit) => hit.at).join(",")}`);
    }
  }
}
