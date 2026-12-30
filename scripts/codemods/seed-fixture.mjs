// Moves every script that reads the app's bundled song list (data/library.json) to the test copy, scripts/fixtures/seed-15.json.
// Only the path changes, and a second run changes nothing. It edits syntax, not text, so comments, labels, web addresses
// and a built site's own data/library.json stay as they are. check:seed-fixture runs it on every form below.
//
//   node scripts/codemods/seed-fixture.mjs [--dry-run] [--exclude scripts/a.ts,scripts/b.ts] [--root <folder>]
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import ts from "typescript";

const { values } = parseArgs({
  options: { "dry-run": { type: "boolean", default: false }, exclude: { type: "string", multiple: true, default: [] }, root: { type: "string", default: fileURLToPath(new URL("../..", import.meta.url)) } },
});
const root = resolve(values.root);
const excluded = new Set(values.exclude.flatMap((list) => list.split(",")).map((name) => name.trim().replaceAll("\\", "/")));
/** The three files that name data/library.json on purpose: the check on the bundled list, the byte comparison, and this one. */
const KEEP = new Set(["scripts/check-library.mjs", "scripts/check-seed-fixture.ts", "scripts/codemods/seed-fixture.mjs"]);

const PATH = "data/library.json";
const COPY = "scripts/fixtures/seed-15.json";
if (!existsSync(join(root, COPY))) throw new Error(`${COPY} is missing: copy ${PATH} there first`);

const isText = (node) => node !== undefined && ts.isStringLiteralLike(node);
const isPath = (text) => /^(?:\.{1,2}\/)*data\/library\.json$/.test(text);
/** A web address or a built site's folder: what follows is not the repo's file. */
const elsewhere = (expression) => /(?:origin|\.dir)$/.test(expression.getText());
const READERS = /(?:^|\.)(?:URL|require|read\w*|createReadStream|copyFile(?:Sync)?)$/;

/** The text to swap at each place `source` reads the bundled list, as [start, end, replacement]. */
function edits(source) {
  const found = [];
  const swapPath = (node) => {
    const start = node.getStart() + node.getText().lastIndexOf(PATH);
    found.push([start, start + PATH.length, COPY]);
  };
  const visit = (node) => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      const args = node.arguments ?? [];
      const callee = node.expression.getText();
      if (/(?:^|\.)(?:join|resolve)$/.test(callee) && args.length > 0 && !elsewhere(args[0])) {
        args.forEach((arg, i) => {
          if (!isText(arg)) return;
          if (isPath(arg.text)) swapPath(arg);
          else if (arg.text === "library.json" && isText(args[i - 1]) && args[i - 1].text === "data") {
            const folder = args[i - 1];
            const quote = folder.getText()[0];
            const between = source.text.slice(folder.getEnd(), arg.getStart());
            found.push([folder.getStart(), arg.getEnd(), ["scripts", "fixtures", "seed-15.json"].map((part) => quote + part + quote).join(between)]);
          }
        });
      } else if ((READERS.test(callee) || node.expression.kind === ts.SyntaxKind.ImportKeyword) && isText(args[0]) && isPath(args[0].text)) swapPath(args[0]);
    } else if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && isText(node.moduleSpecifier) && isPath(node.moduleSpecifier.text)) swapPath(node.moduleSpecifier);
    else if (ts.isVariableDeclaration(node) && isText(node.initializer) && isPath(node.initializer.text)) swapPath(node.initializer);
    else if (ts.isBinaryExpression(node) && isText(node.right) && /^\/?data\/library\.json$/.test(node.right.text) && !elsewhere(node.left)) swapPath(node.right);
    else if (ts.isTemplateExpression(node)) {
      const last = node.templateSpans.at(-1);
      if (/^\/?data\/library\.json$/.test(last.literal.text) && !elsewhere(last.expression)) swapPath(last.literal);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found.sort((a, b) => b[0] - a[0]);
}

let changed = 0;
const names = readdirSync(join(root, "scripts"), { recursive: true }).map((name) => `scripts/${name.replaceAll("\\", "/")}`);
for (const name of names.filter((each) => /\.[mc]?[jt]sx?$/.test(each) && !KEEP.has(each)).sort()) {
  // latin1 keeps every byte, whatever the file's line endings or encoding.
  const text = readFileSync(join(root, name), "latin1");
  if (!text.includes("library.json")) continue;
  const swaps = edits(ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true));
  if (swaps.length === 0) continue;
  if (excluded.has(name)) {
    console.log(`excluded ${name}, ${swaps.length} reads left`);
    continue;
  }
  changed += 1;
  console.log(`${name}: ${swaps.length}`);
  if (values["dry-run"]) continue;
  const next = swaps.reduce((out, [start, end, replacement]) => out.slice(0, start) + replacement + out.slice(end), text);
  writeFileSync(join(root, `${name}.partial`), next, "latin1");
  renameSync(join(root, `${name}.partial`), join(root, name));
}
console.log(`${changed} files ${values["dry-run"] ? "would change" : "changed"}`);
