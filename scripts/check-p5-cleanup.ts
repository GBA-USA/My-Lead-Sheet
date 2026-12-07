import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));

const PLAN5_FILES = [
  "src/settings.tsx",
  "src/settings.css",
  "src/settings-rows.tsx",
  "src/personal-settings.tsx",
  "src/connection-setting.tsx",
  "src/metronome.ts",
  "src/metronome-view.tsx",
  "src/metronome-sheet.tsx",
  "src/metronome.css",
  "src/controls.tsx",
  "src/styles.css",
] as const;

const PLAN5_CSS = ["src/settings.css", "src/metronome.css"] as const;
const PLAN5_TS = PLAN5_FILES.filter((file) => /\.tsx?$/.test(file));

let failures = 0;
function check(ok: boolean, name: string, reason = "") {
  if (!ok) failures += 1;
  const firstLine = reason.split("\n")[0];
  console.log(ok ? `ok   ${name}` : `FAIL ${name}: ${firstLine}`);
}

function listFiles(dir: string, pattern: RegExp): string[] {
  return readdirSync(join(root, dir), { recursive: true })
    .map((entry) => String(entry).replaceAll("\\", "/"))
    .filter((entry) => pattern.test(entry))
    .map((entry) => `${dir}/${entry}`);
}

function parseSource(file: string, code: string): ts.SourceFile {
  return ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

interface CssRule {
  media: string;
  selector: string;
}

function parseCssRules(css: string): CssRule[] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  function scan(text: string, media: string) {
    let i = 0;
    while (i < text.length) {
      while (i < text.length && /\s/.test(text[i])) i += 1;
      if (i >= text.length) break;
      const brace = text.indexOf("{", i);
      if (brace === -1) break;
      const header = text.slice(i, brace).trim().replace(/\s+/g, " ");
      let depth = 1;
      let j = brace + 1;
      while (j < text.length && depth > 0) {
        if (text[j] === "{") depth += 1;
        else if (text[j] === "}") depth -= 1;
        j += 1;
      }
      const body = text.slice(brace + 1, j - 1);
      if (header.startsWith("@media") || header.startsWith("@supports")) {
        scan(body, media ? `${media} && ${header}` : header);
      } else if (!header.startsWith("@")) {
        rules.push({ media, selector: header });
      }
      i = j;
    }
  }
  scan(clean, "");
  return rules;
}

const srcTsFiles = listFiles("src", /\.tsx?$/);
const scriptTsFiles = listFiles("scripts", /\.tsx?$/);
const srcText = new Map(srcTsFiles.map((file) => [file, readFileSync(join(root, file), "utf8")]));
const scriptText = new Map(scriptTsFiles.map((file) => [file, readFileSync(join(root, file), "utf8")]));
const srcAst = new Map(srcTsFiles.map((file) => [file, parseSource(file, srcText.get(file)!)]));

const DYNAMIC_HOLE = "\0";
const SELECTOR_METHODS = new Set(["querySelector", "querySelectorAll", "closest", "matches"]);
const CLASSLIST_ALL_ARGS = new Set(["add", "remove", "contains", "replace"]);

interface LocalEnv {
  vars: Map<string, ts.Expression[]>;
  fns: Map<string, ts.Expression[]>;
}

function collectReturnExprs(body: ts.ConciseBody): ts.Expression[] {
  if (!ts.isBlock(body)) return [body];
  const out: ts.Expression[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) out.push(node.expression);
    ts.forEachChild(node, walk);
  };
  walk(body);
  return out;
}

function buildLocalEnv(sf: ts.SourceFile): LocalEnv {
  const vars = new Map<string, ts.Expression[]>();
  const fns = new Map<string, ts.Expression[]>();
  const addVar = (name: string, expr: ts.Expression) => {
    let list = vars.get(name);
    if (!list) vars.set(name, (list = []));
    list.push(expr);
  };
  const addFn = (name: string, exprs: ts.Expression[]) => {
    let list = fns.get(name);
    if (!list) fns.set(name, (list = []));
    list.push(...exprs);
  };
  const walk = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      if (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer)) {
        addFn(node.name.text, collectReturnExprs(node.initializer.body));
      } else {
        addVar(node.name.text, node.initializer);
      }
    } else if (ts.isParameter(node) && ts.isIdentifier(node.name) && node.initializer) {
      addVar(node.name.text, node.initializer);
    } else if (ts.isFunctionDeclaration(node) && node.name && node.body) {
      addFn(node.name.text, collectReturnExprs(node.body));
    }
    ts.forEachChild(node, walk);
  };
  walk(sf);
  return { vars, fns };
}

function combineParts(parts: string[][]): string[] {
  let acc = [""];
  for (const choices of parts) {
    const unique = [...new Set(choices)];
    if (acc.length * unique.length > 64) return [...acc, ...unique];
    const next: string[] = [];
    for (const prefix of acc) {
      for (const choice of unique) next.push(prefix + choice);
    }
    acc = next;
  }
  return acc;
}

function evalStrings(expr: ts.Expression, env: LocalEnv, seen = new Set<ts.Node>()): string[] {
  if (seen.has(expr)) return [];
  seen.add(expr);
  try {
    if (
      ts.isParenthesizedExpression(expr) ||
      ts.isAsExpression(expr) ||
      ts.isSatisfiesExpression(expr) ||
      ts.isNonNullExpression(expr) ||
      ts.isTypeAssertionExpression(expr)
    ) {
      return evalStrings(expr.expression, env, seen);
    }
    if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return [expr.text];
    if (ts.isNumericLiteral(expr)) return [expr.text];
    if (expr.kind === ts.SyntaxKind.NullKeyword || expr.kind === ts.SyntaxKind.FalseKeyword) return [""];
    if (ts.isConditionalExpression(expr)) {
      return [...new Set([...evalStrings(expr.whenTrue, env, seen), ...evalStrings(expr.whenFalse, env, seen)])];
    }
    if (ts.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
        return [...new Set(["", ...evalStrings(expr.right, env, seen)])];
      }
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) {
        return [...new Set([...evalStrings(expr.left, env, seen), ...evalStrings(expr.right, env, seen)])];
      }
      if (op === ts.SyntaxKind.PlusToken) {
        const left = evalStrings(expr.left, env, seen);
        const right = evalStrings(expr.right, env, seen);
        return combineParts([left.length > 0 ? left : [DYNAMIC_HOLE], right.length > 0 ? right : [DYNAMIC_HOLE]]);
      }
      return [];
    }
    if (ts.isTemplateExpression(expr)) {
      const parts: string[][] = [[expr.head.text]];
      for (const span of expr.templateSpans) {
        const vals = evalStrings(span.expression, env, seen);
        parts.push(vals.length > 0 ? vals : [DYNAMIC_HOLE]);
        parts.push([span.literal.text]);
      }
      return combineParts(parts);
    }
    if (ts.isArrayLiteralExpression(expr)) {
      const out: string[] = [];
      for (const el of expr.elements) {
        const target = ts.isSpreadElement(el) ? el.expression : el;
        out.push(...evalStrings(target, env, seen));
      }
      return [...new Set(out)];
    }
    if (ts.isObjectLiteralExpression(expr)) {
      const out: string[] = [];
      for (const prop of expr.properties) {
        if (ts.isPropertyAssignment(prop)) out.push(...evalStrings(prop.initializer, env, seen));
        else if (ts.isShorthandPropertyAssignment(prop)) out.push(...evalStrings(prop.name, env, seen));
      }
      return [...new Set(out)];
    }
    if (ts.isIdentifier(expr)) {
      if (expr.text === "undefined") return [""];
      const decls = env.vars.get(expr.text);
      if (!decls) return [];
      const out: string[] = [];
      for (const init of decls) out.push(...evalStrings(init, env, seen));
      return [...new Set(out)];
    }
    if (ts.isElementAccessExpression(expr)) {
      const obj = expr.expression;
      const key = ts.isStringLiteral(expr.argumentExpression) ? expr.argumentExpression.text : null;
      if (ts.isIdentifier(obj)) {
        const decls = env.vars.get(obj.text);
        if (!decls) return [];
        const out: string[] = [];
        for (const init of decls) {
          if (key && ts.isObjectLiteralExpression(init)) {
            for (const prop of init.properties) {
              if (
                ts.isPropertyAssignment(prop) &&
                ((ts.isIdentifier(prop.name) && prop.name.text === key) || (ts.isStringLiteral(prop.name) && prop.name.text === key))
              ) {
                out.push(...evalStrings(prop.initializer, env, seen));
              }
            }
          } else {
            out.push(...evalStrings(init, env, seen));
          }
        }
        return [...new Set(out)];
      }
      return [];
    }
    if (ts.isPropertyAccessExpression(expr)) {
      const obj = expr.expression;
      const key = expr.name.text;
      if (ts.isIdentifier(obj)) {
        const decls = env.vars.get(obj.text);
        if (!decls) return [];
        const out: string[] = [];
        for (const init of decls) {
          if (ts.isObjectLiteralExpression(init)) {
            for (const prop of init.properties) {
              if (
                ts.isPropertyAssignment(prop) &&
                ((ts.isIdentifier(prop.name) && prop.name.text === key) || (ts.isStringLiteral(prop.name) && prop.name.text === key))
              ) {
                out.push(...evalStrings(prop.initializer, env, seen));
              }
            }
          }
        }
        return [...new Set(out)];
      }
      return [];
    }
    if (ts.isCallExpression(expr)) {
      if (ts.isIdentifier(expr.expression)) {
        const returns = env.fns.get(expr.expression.text);
        if (!returns) return [];
        const out: string[] = [];
        for (const ret of returns) out.push(...evalStrings(ret, env, seen));
        return [...new Set(out)];
      }
      if (ts.isPropertyAccessExpression(expr.expression)) {
        const method = expr.expression.name.text;
        const target = expr.expression.expression;
        if (method === "trim" || method === "filter") return evalStrings(target, env, seen);
        if (method === "join") {
          const sep =
            expr.arguments.length === 0
              ? ","
              : ts.isStringLiteral(expr.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(expr.arguments[0])
                ? expr.arguments[0].text
                : null;
          if (sep !== null && /^\s+$/.test(sep)) return evalStrings(target, env, seen);
          if (sep !== null && ts.isArrayLiteralExpression(target)) {
            const parts: string[][] = [];
            target.elements.forEach((el, idx) => {
              if (idx > 0) parts.push([sep]);
              const vals = evalStrings(ts.isSpreadElement(el) ? el.expression : el, env, seen);
              parts.push(vals.length > 0 ? vals : [DYNAMIC_HOLE]);
            });
            return combineParts(parts);
          }
          return evalStrings(target, env, seen);
        }
      }
    }
    return [];
  } finally {
    seen.delete(expr);
  }
}

function addClassTokens(values: string[], out: Set<string>) {
  for (const value of values) {
    for (const token of value.split(/\s+/)) {
      if (!token || token.includes(DYNAMIC_HOLE)) continue;
      if (/^[a-zA-Z_][\w-]*$/.test(token)) out.add(token);
    }
  }
}

function addSelectorClasses(values: string[], out: Set<string>) {
  for (const value of values) {
    const withoutAttrs = value.replace(/\[[^\]]*\]/g, "");
    for (const match of withoutAttrs.matchAll(/\.([a-zA-Z_][\w\0-]*)/g)) {
      if (!match[1].includes(DYNAMIC_HOLE)) out.add(match[1]);
    }
  }
}

function collectUsedClassNames(sources: Map<string, ts.SourceFile>): Set<string> {
  const used = new Set<string>();
  for (const sf of sources.values()) {
    const env = buildLocalEnv(sf);
    const walk = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === "className" && node.initializer) {
        if (ts.isStringLiteral(node.initializer)) {
          addClassTokens([node.initializer.text], used);
        } else if (ts.isJsxExpression(node.initializer) && node.initializer.expression) {
          addClassTokens(evalStrings(node.initializer.expression, env), used);
        }
      } else if (
        ts.isPropertyAssignment(node) &&
        ((ts.isIdentifier(node.name) && node.name.text === "className") ||
          (ts.isStringLiteral(node.name) && node.name.text === "className"))
      ) {
        addClassTokens(evalStrings(node.initializer, env), used);
      } else if (ts.isShorthandPropertyAssignment(node) && node.name.text === "className") {
        addClassTokens(evalStrings(node.name, env), used);
      } else if (
        ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsToken || node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken) &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === "className"
      ) {
        addClassTokens(evalStrings(node.right, env), used);
      } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        const receiver = node.expression.expression;
        if (ts.isPropertyAccessExpression(receiver) && receiver.name.text === "classList") {
          if (CLASSLIST_ALL_ARGS.has(method)) {
            for (const arg of node.arguments) {
              addClassTokens(evalStrings(ts.isSpreadElement(arg) ? arg.expression : arg, env), used);
            }
          } else if (method === "toggle" && node.arguments.length >= 1) {
            addClassTokens(evalStrings(node.arguments[0], env), used);
          }
        } else if (SELECTOR_METHODS.has(method) && node.arguments.length >= 1) {
          addSelectorClasses(evalStrings(node.arguments[0], env), used);
        } else if (method === "getElementsByClassName" && node.arguments.length >= 1) {
          addClassTokens(evalStrings(node.arguments[0], env), used);
        } else if (method === "setAttribute" && node.arguments.length >= 2 && evalStrings(node.arguments[0], env).includes("class")) {
          addClassTokens(evalStrings(node.arguments[1], env), used);
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(sf);
  }
  return used;
}

function findUnusedCssClasses(cssFiles: Map<string, string>, sources: Map<string, ts.SourceFile>): string[] {
  const used = collectUsedClassNames(sources);
  const unused: string[] = [];
  for (const [cssFile, cssText] of cssFiles) {
    const rules = parseCssRules(cssText);
    const classes = new Set<string>();
    for (const rule of rules) {
      for (const match of rule.selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)) classes.add(match[1]);
    }
    for (const name of classes) {
      if (!used.has(name)) unused.push(`${cssFile}:.${name}`);
    }
  }
  return unused;
}

// C1 self-test: C1 only counts names used in className, classList, or selector strings (including templates), never plain string literals.
function c1SelfTest(): string {
  const sampleCode = `
    type Place = "phone" | "server";
    const MODES = ["off", "sound", "dot"] as const;
    const SCREENS = new Set(["songs", "theme", "band"]);
    const invite = { kind: "band", bandId: 1 };
    const label = "phone";
    function onRoute(route: { name: string }, dc: any) {
      dc.addEventListener("close", () => {});
      return route.name === "band" || route.name === "theme";
    }
    const MAP = { a: "used-map" };
    const SEL = ".used-const-sel > :not(.used-not)";
    function makeCls(flag: boolean) {
      return ["used-fn", flag && "used-fn-on"].filter(Boolean).join(" ");
    }
    export function Demo({ cond, mode, extra, k, el }: any) {
      el.className = "used-dom";
      el.classList.add("used-add");
      el.classList.remove("used-rem");
      el.classList.toggle("used-toggle", mode === "sound");
      el.classList.contains("used-has");
      el.classList.replace("used-old", "used-new");
      el.setAttribute("class", "used-setattr");
      document.querySelector(".used-qs");
      document.querySelector('button[data-mode="phone"]');
      document.querySelectorAll(SEL);
      el.closest(".used-closest");
      el.matches(".used-matches");
      document.getElementsByClassName("used-gebc");
      const props = { className: "used-obj" };
      return (
        <div className="used-static used-two" id="theme" data-kind="band" aria-label="close">
          <span className={mode === "sound" ? "used-a" : "used-b"} />
          <span className={\`used-tpl used-pre-\${cond ? "on" : "off"} \${extra}\`} />
          <span className={MAP[k]} />
          <span className={makeCls(cond)} {...props} />
        </div>
      );
    }
  `;
  const sampleAst = new Map([["sample.tsx", parseSource("sample.tsx", sampleCode)]]);
  const sampleCss = new Map([
    [
      "sample.css",
      [
        ".used-static {}",
        ".used-two {}",
        ".used-a {}",
        ".used-b {}",
        ".used-tpl {}",
        ".used-pre-on {}",
        ".used-pre-off {}",
        ".used-map {}",
        ".used-fn {}",
        ".used-fn-on {}",
        ".used-obj {}",
        ".used-dom {}",
        ".used-add {}",
        ".used-rem {}",
        ".used-toggle {}",
        ".used-has {}",
        ".used-old {}",
        ".used-new {}",
        ".used-setattr {}",
        ".used-qs {}",
        ".used-const-sel {}",
        ".used-not {}",
        ".used-closest {}",
        ".used-matches {}",
        ".used-gebc {}",
        ".phone {}",
        ".sound {}",
        ".close {}",
        ".theme {}",
        ".band {}",
        ".button {}",
        ".never-used {}",
      ].join(" "),
    ],
  ]);
  const sampleUnused = findUnusedCssClasses(sampleCss, sampleAst);
  const expectedSampleUnused = [
    "sample.css:.phone",
    "sample.css:.sound",
    "sample.css:.close",
    "sample.css:.theme",
    "sample.css:.band",
    "sample.css:.button",
    "sample.css:.never-used",
  ];

  const sampleOk = JSON.stringify(sampleUnused) === JSON.stringify(expectedSampleUnused);
  return sampleOk ? "" : `sample got [${sampleUnused.join(", ")}]`;
}
{
  const failure = c1SelfTest();
  check(failure === "", "C1 self-test (className, classList, selectors, templates)", failure);
}

// C1 self-test holds whatever src uses: it reads only its own sample, and a later feature's real `close`, `band` or `theme` class counts as used.
{
  const laterFeature = new Map([
    ["src/zz-later-feature.tsx", parseSource("src/zz-later-feature.tsx", `export const B = () => <button className="close band theme">x</button>;`)],
  ]);
  const probe = findUnusedCssClasses(new Map([["probe.css", ".phone {} .sound {} .close {} .theme {} .band {}"]]), laterFeature);
  check(
    JSON.stringify(probe) === JSON.stringify(["probe.css:.phone", "probe.css:.sound"]),
    "C1 self-test holds when src gains a real className close/band/theme",
    `C1 on that src got [${probe.join(", ")}], expected [probe.css:.phone, probe.css:.sound]`,
  );
}

// C1 no dead CSS: every class selector in src/settings.css and src/metronome.css is used as a class name somewhere in src/.
{
  const plan5CssMap = new Map(PLAN5_CSS.map((cssFile) => [cssFile, readFileSync(join(root, cssFile), "utf8")]));
  const unused = findUnusedCssClasses(plan5CssMap, srcAst);
  check(unused.length === 0, "C1 no dead CSS", `unused class selectors: ${unused.join(", ")}`);
}

// C2 no rule twice: no selector has two rule blocks in the same file under the same media query, in those two files.
{
  const duplicates: string[] = [];
  for (const cssFile of PLAN5_CSS) {
    const rules = parseCssRules(readFileSync(join(root, cssFile), "utf8"));
    const seen = new Map<string, number>();
    for (const rule of rules) {
      const key = `${rule.media}\0${rule.selector}`;
      const count = (seen.get(key) ?? 0) + 1;
      seen.set(key, count);
      if (count === 2) {
        duplicates.push(rule.media ? `${cssFile} (${rule.media}): ${rule.selector}` : `${cssFile}: ${rule.selector}`);
      }
    }
  }
  check(duplicates.length === 0, "C2 no rule twice", `duplicate rule blocks: ${duplicates.join("; ")}`);
}

// C3 one copy of each sentence: no sentence the player reads (string >= 20 chars with a space) appears in two plan 5 source files.
{
  const bySentence = new Map<string, Set<string>>();
  for (const file of PLAN5_TS) {
    const sf = srcAst.get(file)!;
    const isIgnoredString = (node: ts.Node): boolean => {
      const parent = node.parent;
      if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent)) return true;
      if (ts.isJsxAttribute(parent)) {
        const attr = parent.name.getText(sf);
        if (attr === "className" || attr === "d" || attr === "viewBox") return true;
      }
      if (ts.isCallExpression(parent)) {
        const callee = parent.expression.getText(sf);
        if (callee.endsWith("querySelector") || callee.endsWith("querySelectorAll")) return true;
      }
      return false;
    };
    const walk = (node: ts.Node) => {
      if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !isIgnoredString(node)) {
        const text = node.text.trim().replace(/\s+/g, " ");
        if (text.length >= 20 && text.includes(" ")) {
          let files = bySentence.get(text);
          if (!files) bySentence.set(text, (files = new Set()));
          files.add(file);
        }
      } else if (ts.isJsxText(node)) {
        const text = node.text.trim().replace(/\s+/g, " ");
        if (text.length >= 20 && text.includes(" ")) {
          let files = bySentence.get(text);
          if (!files) bySentence.set(text, (files = new Set()));
          files.add(file);
        }
      }
      ts.forEachChild(node, walk);
    };
    walk(sf);
  }
  const duplicated = [...bySentence.entries()]
    .filter(([, files]) => files.size > 1)
    .map(([text, files]) => `${JSON.stringify(text)} in ${[...files].join(", ")}`);
  check(duplicated.length === 0, "C3 one copy of each sentence", `duplicated sentences: ${duplicated.join("; ")}`);
}

// C4 no constant inline style: no plan 5 source file declares a CSSProperties constant, or passes style an object made only of literals.
{
  const isLiteralValue = (expr: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) {
      return isLiteralValue(expr.expression);
    }
    if (ts.isStringLiteral(expr) || ts.isNumericLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return true;
    if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword || expr.kind === ts.SyntaxKind.NullKeyword) return true;
    if (ts.isPrefixUnaryExpression(expr)) return isLiteralValue(expr.operand);
    return false;
  };
  const isLiteralObject = (expr: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) {
      return isLiteralObject(expr.expression);
    }
    if (!ts.isObjectLiteralExpression(expr)) return false;
    return expr.properties.every((prop) => ts.isPropertyAssignment(prop) && isLiteralValue(prop.initializer));
  };
  const unwrapBranches = (expr: ts.Expression): ts.Expression[] => {
    if (ts.isParenthesizedExpression(expr) || ts.isAsExpression(expr) || ts.isSatisfiesExpression(expr)) {
      return unwrapBranches(expr.expression);
    }
    if (ts.isConditionalExpression(expr)) return [...unwrapBranches(expr.whenTrue), ...unwrapBranches(expr.whenFalse)];
    return [expr];
  };

  const violations: string[] = [];
  for (const file of PLAN5_TS) {
    const sf = srcAst.get(file)!;
    const literalStyleConsts = new Set<string>();
    const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

    const findConsts = (node: ts.Node) => {
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
        const hasCssType = node.type ? /\bCSSProperties\b/.test(node.type.getText(sf)) : false;
        if (hasCssType) {
          violations.push(`${file}:${lineOf(node)} CSSProperties constant ${node.name.text}`);
          literalStyleConsts.add(node.name.text);
        } else if (node.initializer && isLiteralObject(node.initializer)) {
          literalStyleConsts.add(node.name.text);
        }
      }
      ts.forEachChild(node, findConsts);
    };
    findConsts(sf);

    const findStyles = (node: ts.Node) => {
      if (ts.isJsxAttribute(node) && node.name.getText(sf) === "style" && node.initializer && ts.isJsxExpression(node.initializer) && node.initializer.expression) {
        for (const branch of unwrapBranches(node.initializer.expression)) {
          if (isLiteralObject(branch)) {
            violations.push(`${file}:${lineOf(node)} literal inline style ${branch.getText(sf)}`);
          } else if (ts.isIdentifier(branch) && literalStyleConsts.has(branch.text)) {
            violations.push(`${file}:${lineOf(node)} constant inline style ${branch.text}`);
          }
        }
      }
      ts.forEachChild(node, findStyles);
    };
    findStyles(sf);
  }
  check(violations.length === 0, "C4 no constant inline style", violations.join("; "));
}

// C5 nothing exported for nobody: every name a plan 5 source file exports is imported by a file in src/ or scripts/, or used in its own file.
{
  const allCodeFiles: [string, string][] = [...srcText.entries(), ...scriptText.entries()];
  const parsedImports = new Map<string, { resolved: string; names: Set<string>; namespace: boolean }[]>();
  for (const [file, code] of allCodeFiles) {
    const sf = srcAst.get(file) ?? parseSource(file, code);
    const list: { resolved: string; names: Set<string>; namespace: boolean }[] = [];
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const spec = stmt.moduleSpecifier.text;
        if (!spec.startsWith(".")) continue;
        const resolved = posix.normalize(posix.join(posix.dirname(file), spec)).replace(/\.tsx?$/, "");
        const names = new Set<string>();
        let namespace = false;
        const bindings = stmt.importClause?.namedBindings;
        if (bindings && ts.isNamedImports(bindings)) {
          for (const el of bindings.elements) names.add(el.propertyName ? el.propertyName.text : el.name.text);
        } else if (bindings && ts.isNamespaceImport(bindings)) {
          namespace = true;
        }
        list.push({ resolved, names, namespace });
      }
    }
    parsedImports.set(file, list);
  }

  const unusedExports: string[] = [];
  for (const file of PLAN5_TS) {
    const sf = srcAst.get(file)!;
    const baseNoExt = file.replace(/\.tsx?$/, "");
    const fileStem = basename(baseNoExt);
    const exports: { name: string; declNode: ts.Node }[] = [];

    for (const stmt of sf.statements) {
      const hasExport = ts.canHaveModifiers(stmt) && ts.getModifiers(stmt)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      if (hasExport) {
        if (
          (ts.isFunctionDeclaration(stmt) || ts.isInterfaceDeclaration(stmt) || ts.isTypeAliasDeclaration(stmt) || ts.isClassDeclaration(stmt)) &&
          stmt.name
        ) {
          exports.push({ name: stmt.name.text, declNode: stmt.name });
        } else if (ts.isVariableStatement(stmt)) {
          for (const decl of stmt.declarationList.declarations) {
            if (ts.isIdentifier(decl.name)) exports.push({ name: decl.name.text, declNode: decl.name });
          }
        }
      } else if (ts.isExportDeclaration(stmt) && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          exports.push({ name: el.name.text, declNode: el.name });
        }
      }
    }

    for (const { name, declNode } of exports) {
      // 1. Check if used in its own file (any Identifier reference other than the declaration identifier itself).
      let usedInOwnFile = false;
      const walkSelf = (node: ts.Node) => {
        if (usedInOwnFile) return;
        if (ts.isIdentifier(node) && node.text === name && node !== declNode) {
          // Ignore property names on object literals or property access member names unless it's a shorthand property.
          const p = node.parent;
          const isMemberName =
            (ts.isPropertyAccessExpression(p) && p.name === node) ||
            (ts.isPropertyAssignment(p) && p.name === node) ||
            (ts.isPropertySignature(p) && p.name === node) ||
            (ts.isMethodSignature(p) && p.name === node);
          if (!isMemberName) usedInOwnFile = true;
        }
        ts.forEachChild(node, walkSelf);
      };
      walkSelf(sf);
      if (usedInOwnFile) continue;

      // 2. Check if imported by another file in src/ or scripts/ (static import, dynamic import, or esbuild inline bundle in scripts/).
      let importedElsewhere = false;
      const wordRe = new RegExp(`\\b${name}\\b`);
      const moduleRefRe = new RegExp(`["'\`/]${fileStem}(?:\\.tsx?)?["'\`]`);
      for (const [otherFile, otherCode] of allCodeFiles) {
        if (otherFile === file) continue;
        const imports = parsedImports.get(otherFile) ?? [];
        if (imports.some((imp) => imp.resolved === baseNoExt && (imp.namespace || imp.names.has(name)))) {
          importedElsewhere = true;
          break;
        }
        if (moduleRefRe.test(otherCode) && wordRe.test(otherCode)) {
          importedElsewhere = true;
          break;
        }
      }
      if (!importedElsewhere) unusedExports.push(`${file}:${name}`);
    }
  }
  check(unusedExports.length === 0, "C5 nothing exported for nobody", `unused exports: ${unusedExports.join(", ")}`);
}

// The runner's npm ci writes these logs into the worktree and its agy writer stages with add -A,
// so they must be ignored, not only untracked, or the next fix round commits them again.
// Outside a work-tree top level (a git archive, a scratch copy) git cannot say what is tracked,
// so only the .gitignore line is judged there, and a copy with no .gitignore is not judged.
{
  const NPM_LOGS = [".npm-ci.out", ".npm-ci.out.err"];
  const git = (args: string[]) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const prefix = git(["rev-parse", "--show-prefix"]);
  if (prefix.status !== 0 || (prefix.stdout ?? "").trim() !== "") {
    let gitignore: string | null = null;
    try {
      gitignore = readFileSync(join(root, ".gitignore"), "utf8");
    } catch {
      gitignore = null;
    }
    if (gitignore === null) {
      console.log("note runner npm ci logs not judged: not a git work-tree top level and no .gitignore");
    } else {
      check(
        gitignore.split("\n").some((line) => line.trim() === ".npm-ci.out*"),
        "runner npm ci logs are ignored (.gitignore only, not a git work-tree top level)",
        ".gitignore has no .npm-ci.out* line",
      );
    }
  } else {
    const tracked = git(["ls-files", "--", ...NPM_LOGS]);
    const ignored = git(["check-ignore", "--no-index", ...NPM_LOGS]);
    const gitBroken = tracked.status !== 0 || (ignored.status !== 0 && ignored.status !== 1);
    const lines = (out: string | null) => (out ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
    const trackedNames = lines(tracked.stdout);
    const notIgnored = NPM_LOGS.filter((name) => !lines(ignored.stdout).includes(name));
    check(
      !gitBroken && trackedNames.length === 0 && notIgnored.length === 0,
      "runner npm ci logs are neither tracked nor stageable",
      gitBroken
        ? `git failed: ${tracked.error ?? tracked.stderr} ${ignored.error ?? ignored.stderr}`
        : `tracked [${trackedNames.join(", ")}], not ignored [${notIgnored.join(", ")}]`,
    );
  }
}

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
