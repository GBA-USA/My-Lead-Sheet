// Generates docs/FEATURE-MAP.md from a static AST read of src/.
// Run: node --experimental-strip-types scripts/feature-map.ts
// Off switch: FEATURE_MAP=0 exits 0 and writes nothing.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

if (process.env.FEATURE_MAP === "0") process.exit(0);

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT_FILE = join(ROOT, "docs/FEATURE-MAP.md");

type Ref = { file: string; name: string };
type ConstObj = { [key: string]: ConstVal };
type ConstVal = string | ConstObj | string[] | string[][];
type FnNode = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;
type Mod = { file: string; sf: ts.SourceFile; imports: Map<string, Ref>; reexports: Map<string, Ref>; lazy: Map<string, Ref>; consts: Map<string, ConstVal>; fns: Map<string, FnNode> };
type Control = { name: string; file: string };
type Env = Map<string, ConstVal>;
type Filter = (cond: ts.Expression) => boolean | null;

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const isDyn = (s: string) => s.startsWith("(dynamic:");
const isObj = (v: ConstVal | null): v is ConstObj => v !== null && typeof v === "object" && !Array.isArray(v);
const codeList = (items: string[]) => items.map((s) => `\`${s.replaceAll("`", "'")}\``).join(", ");

function unwrap(e: ts.Expression): ts.Expression {
  while (ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e)) e = e.expression;
  return e;
}

// --- 1. Index every .ts/.tsx module under src/ ---

const listSrc = (dir: string, prefix = "src"): string[] =>
  readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => cmp(a.name, b.name))
    .flatMap((e) => (e.isDirectory() ? listSrc(join(dir, e.name), `${prefix}/${e.name}`) : /\.(ts|tsx)$/.test(e.name) ? [`${prefix}/${e.name}`] : []));

const srcFiles = listSrc(join(ROOT, "src"));
const srcSet = new Set(srcFiles);

function resolveSpec(fromFile: string, spec: string): string | null {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(fromFile), spec));
  return [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((c) => srcSet.has(c)) ?? null;
}

function evalConst(expr: ts.Expression): ConstVal | null {
  const e = unwrap(expr);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text;
  if (ts.isObjectLiteralExpression(e)) {
    const obj: ConstObj = {};
    for (const p of e.properties) {
      if (!ts.isPropertyAssignment(p)) continue;
      const k = ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : null;
      const v = evalConst(p.initializer);
      if (k !== null && v !== null) obj[k] = v;
    }
    return Object.keys(obj).length ? obj : null;
  }
  if (ts.isArrayLiteralExpression(e)) {
    const items = e.elements.map((el) => (ts.isExpression(el) ? evalConst(el) : null));
    if (items.length && items.every((v) => typeof v === "string")) return items as string[];
    if (items.length && items.every((v) => Array.isArray(v) && v.every((x) => typeof x === "string"))) return items as string[][];
  }
  return null;
}

function parseModule(file: string): Mod {
  const sf = ts.createSourceFile(file, readFileSync(join(ROOT, file), "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const mod: Mod = { file, sf, imports: new Map(), reexports: new Map(), lazy: new Map(), consts: new Map(), fns: new Map() };
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const target = resolveSpec(file, stmt.moduleSpecifier.text);
      const nb = stmt.importClause?.namedBindings;
      if (target && nb && ts.isNamedImports(nb)) for (const el of nb.elements) mod.imports.set(el.name.text, { file: target, name: (el.propertyName ?? el.name).text });
    } else if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
      const target = resolveSpec(file, stmt.moduleSpecifier.text);
      if (target && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) for (const el of stmt.exportClause.elements) mod.reexports.set(el.name.text, { file: target, name: (el.propertyName ?? el.name).text });
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      mod.fns.set(stmt.name.text, stmt);
    } else if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(d.name) || !d.initializer) continue;
        const init = unwrap(d.initializer);
        if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) mod.fns.set(d.name.text, init);
        const cv = evalConst(init);
        if (cv !== null) mod.consts.set(d.name.text, cv);
        if (ts.isCallExpression(init) && init.expression.getText(sf).startsWith("lazySheet") && init.arguments.length >= 1) {
          const m = /import\(\s*["']([^"']+)["']\s*\)\.then\([\s\S]*?=>\s*[\w$]+\.([\w$]+)/.exec(init.arguments[0].getText(sf));
          const target = m ? resolveSpec(file, m[1]) : null;
          if (m && target) mod.lazy.set(d.name.text, { file: target, name: m[2] });
        }
      }
    }
  }
  return mod;
}

const modules = new Map(srcFiles.map((f) => [f, parseModule(f)]));

function resolveRef(file: string, name: string, seen = new Set<string>()): Ref | null {
  const key = `${file}#${name}`;
  if (seen.has(key)) return null;
  seen.add(key);
  const mod = modules.get(file);
  if (!mod) return null;
  if (mod.fns.has(name) || mod.consts.has(name)) return { file, name };
  const next = mod.lazy.get(name) ?? mod.reexports.get(name) ?? mod.imports.get(name);
  return next ? resolveRef(next.file, next.name, seen) : null;
}

function lookupPath(file: string, expr: ts.Expression, env: Env): ConstVal | null {
  const e = unwrap(expr);
  if (ts.isIdentifier(e)) {
    if (env.has(e.text)) return env.get(e.text)!;
    const ref = resolveRef(file, e.text);
    return ref ? (modules.get(ref.file)?.consts.get(ref.name) ?? null) : null;
  }
  if (ts.isPropertyAccessExpression(e)) {
    const base = lookupPath(file, e.expression, env);
    if (isObj(base) && e.name.text in base) return base[e.name.text];
  }
  return null;
}

// --- 2. Extract routes and addresses from src/route.ts ---

type RouteEntry = { name: string; address: string };

function extractRoutes(): RouteEntry[] {
  const mod = modules.get("src/route.ts");
  if (!mod) throw new Error("src/route.ts not found");
  const { sf } = mod;

  const names: string[] = [];
  for (const stmt of sf.statements) {
    if (!ts.isTypeAliasDeclaration(stmt) || stmt.name.text !== "Route") continue;
    for (const m of ts.isUnionTypeNode(stmt.type) ? stmt.type.types : [stmt.type]) {
      if (!ts.isTypeLiteralNode(m)) continue;
      for (const p of m.members) {
        if (ts.isPropertySignature(p) && p.name.getText(sf) === "name" && p.type && ts.isLiteralTypeNode(p.type) && ts.isStringLiteral(p.type.literal)) names.push(p.type.literal.text);
      }
    }
  }

  const layer = typeof mod.consts.get("LAYER") === "string" ? (mod.consts.get("LAYER") as string) : "/settings";
  const tabChoice = Array.isArray(mod.consts.get("TABS")) ? (mod.consts.get("TABS") as string[]).join("|") : "tab";
  const secChoice = Array.isArray(mod.consts.get("BAND_SECTIONS")) ? (mod.consts.get("BAND_SECTIONS") as string[]).join("|") : "section";
  const addresses = new Map<string, string>();
  const parseFn = mod.fns.get("parseHash");

  if (parseFn?.body && ts.isBlock(parseFn.body)) {
    const matches = new Map<string, string>();
    const record = (ret: ts.ReturnStatement, cond: string | null) => {
      if (!ret.expression || !ts.isObjectLiteralExpression(ret.expression)) return;
      const fields = new Map<string, string>();
      for (const p of ret.expression.properties) if (ts.isPropertyAssignment(p) && ts.isIdentifier(p.name)) fields.set(p.name.text, p.initializer.getText(sf));
      const routeName = fields.get("name")?.replace(/^"|"$/g, "");
      if (!routeName) return;
      if (cond === null) return void addresses.set(routeName, `(any unmatched hash${fields.get("link")?.includes('"/c/"') ? "; #/c/..." : ""})`);
      const eq = /^path === "([^"]+)"$/.exec(cond);
      if (eq) {
        let addr = `#${eq[1]}`;
        if (fields.get("from")?.includes('query.get("from")')) addr += `[?from=${tabChoice}]`;
        if (routeName === "settings") addr += ` | #${layer}/<address>`;
        return void addresses.set(routeName, addr);
      }
      const raw = matches.get(cond);
      if (!raw) return;
      const groups = new Map<number, string>();
      for (const [f, v] of fields) {
        const g = new RegExp(`\\b${cond}\\[(\\d+)\\]`).exec(v);
        if (g) groups.set(Number(g[1]), f);
      }
      const lit = /path\.match\(\s*(?:new RegExp\(`([^`]+)`\)|\/(.+)\/)\s*\)/.exec(raw);
      const pat = (lit?.[1] ?? lit?.[2] ?? "").replace(/^\^|\$$/g, "").replaceAll("\\/", "/");
      let gi = 0;
      let addr = `#${pat.replace(/\(\?:\/\(\\{1,2}d\+\)\)\?|\$\{ID\}|\(\\{1,2}d\+\)/g, (t) => (t.startsWith("(?:") ? `[/:${groups.get(++gi) ?? "id"}]` : `:${groups.get(++gi) ?? "id"}`))}`;
      if (fields.get("from")?.includes('query.get("from")')) addr += "[?from=setlists]";
      if (fields.get("setlistId")?.includes('query.get("setlist")')) addr += "[?setlist=:setlistId]";
      if (fields.get("section")?.includes('query.get("s")')) addr += `[?s=${secChoice}]`;
      addresses.set(routeName, addr);
    };
    for (const stmt of parseFn.body.statements) {
      if (ts.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer?.getText(sf).includes("path.match(")) matches.set(d.name.text, d.initializer.getText(sf));
      } else if (ts.isIfStatement(stmt) && ts.isReturnStatement(stmt.thenStatement)) record(stmt.thenStatement, stmt.expression.getText(sf));
      else if (ts.isReturnStatement(stmt)) record(stmt, null);
    }
  }
  return [...new Set(names)].sort(cmp).map((name) => ({ name, address: addresses.get(name) ?? "(unknown)" }));
}

// --- 3. Expression & JSX accessible-name extraction ---

function evalStrings(file: string, sf: ts.SourceFile, expr: ts.Expression, env: Env): string[] {
  const e = unwrap(expr);
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isNumericLiteral(e)) return [e.text];
  if (e.kind === ts.SyntaxKind.NullKeyword || e.kind === ts.SyntaxKind.UndefinedKeyword || e.kind === ts.SyntaxKind.FalseKeyword) return [];
  const dyn = () => [`(dynamic: ${flat(e.getText(sf))})`];

  if (ts.isIdentifier(e) || ts.isPropertyAccessExpression(e)) {
    const v = lookupPath(file, e, env);
    return typeof v === "string" ? [v] : dyn();
  }
  if (ts.isElementAccessExpression(e) && e.argumentExpression) {
    const obj = lookupPath(file, e.expression, env);
    const keys = evalStrings(file, sf, e.argumentExpression, env);
    return isObj(obj) && keys.length && keys.every((k) => typeof obj[k] === "string") ? keys.map((k) => obj[k] as string) : dyn();
  }
  if (ts.isTemplateExpression(e)) {
    let out = e.head.text;
    for (const span of e.templateSpans) {
      const v = evalStrings(file, sf, span.expression, env);
      if (v.length !== 1 || isDyn(v[0])) return dyn();
      out += v[0] + span.literal.text;
    }
    return [out];
  }
  if (ts.isConditionalExpression(e)) {
    const both = [...evalStrings(file, sf, e.whenTrue, env), ...evalStrings(file, sf, e.whenFalse, env)];
    return both.every((s) => !isDyn(s)) ? both : dyn();
  }
  if (ts.isBinaryExpression(e)) {
    const k = e.operatorToken.kind;
    if (k === ts.SyntaxKind.AmpersandAmpersandToken) return evalStrings(file, sf, e.right, env);
    if (k === ts.SyntaxKind.QuestionQuestionToken || k === ts.SyntaxKind.BarBarToken) {
      const both = [...evalStrings(file, sf, e.left, env), ...evalStrings(file, sf, e.right, env)];
      return both.every((s) => !isDyn(s)) ? both : dyn();
    }
  }
  return dyn();
}

const jsxAttr = (attrs: ts.JsxAttributes, sf: ts.SourceFile, name: string) =>
  attrs.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText(sf) === name);

const evalAttr = (file: string, sf: ts.SourceFile, attr: ts.JsxAttribute, env: Env): string[] =>
  !attr.initializer ? [] : ts.isStringLiteral(attr.initializer) ? [attr.initializer.text] : ts.isJsxExpression(attr.initializer) && attr.initializer.expression ? evalStrings(file, sf, attr.initializer.expression, env) : [];

function jsxChildNames(file: string, sf: ts.SourceFile, children: readonly ts.JsxChild[], env: Env): string[] {
  const tokens: { text: string; dyn: boolean }[] = [];
  const collect = (nodes: readonly ts.JsxChild[]) => {
    for (const ch of nodes) {
      if (ts.isJsxText(ch)) {
        const t = flat(ch.getText(sf));
        if (t) tokens.push({ text: t, dyn: false });
      } else if (ts.isJsxExpression(ch) && ch.expression) {
        const vals = evalStrings(file, sf, ch.expression, env);
        if (vals.length === 1 && !isDyn(vals[0])) { const t = flat(vals[0]); if (t) tokens.push({ text: t, dyn: false }); }
        else if (vals.length > 1 && vals.every((v) => !isDyn(v))) tokens.push({ text: `\0B:${vals.join("\0")}`, dyn: false });
        else if (vals.length) tokens.push({ text: flat(ch.expression.getText(sf).replace(/<[^>]+>/g, " ")), dyn: true });
      } else if (ts.isJsxElement(ch)) {
        const tag = ch.openingElement.tagName.getText(sf);
        const hidden = jsxAttr(ch.openingElement.attributes, sf, "aria-hidden");
        if (tag !== "svg" && (!hidden || evalAttr(file, sf, hidden, env)[0] !== "true")) collect(ch.children);
      } else if (ts.isJsxSelfClosingElement(ch)) {
        const tag = ch.tagName.getText(sf);
        const hidden = jsxAttr(ch.attributes, sf, "aria-hidden");
        if (/^[A-Z]/.test(tag) && !/Icon$|Mark$/.test(tag) && (!hidden || evalAttr(file, sf, hidden, env)[0] !== "true")) tokens.push({ text: flat(ch.getText(sf)), dyn: true });
      } else if (ts.isJsxFragment(ch)) collect(ch.children);
    }
  };
  collect(children);
  if (!tokens.length) return [];
  if (tokens.some((t) => t.dyn)) return [`(dynamic: ${tokens.map((t) => (t.dyn ? `\${${t.text}}` : t.text.replace(/^\0B:/, "").replaceAll("\0", "|"))).join(" ")})`];
  let out = [""];
  for (const t of tokens) out = out.flatMap((p) => (t.text.startsWith("\0B:") ? t.text.slice(3).split("\0") : [t.text]).map((c) => flat(`${p} ${c}`)));
  return out.filter(Boolean);
}

// --- 4. Component & JSX tree walker ---

function stepFiltered(node: ts.Node, filter: Filter | undefined, visit: (n: ts.Node) => void): boolean {
  if (!filter) return false;
  if (ts.isConditionalExpression(node)) {
    const r = filter(node.condition);
    if (r === true) { visit(node.whenTrue); return true; }
    if (r === false) { visit(node.whenFalse); return true; }
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    const r = filter(node.left);
    if (r === false) return true;
    if (r === true) { visit(node.right); return true; }
  }
  return false;
}

function walkNode(file: string, node: ts.Node, env: Env, localFns: Map<string, FnNode>, controls: Control[], visited: Set<string>, filter?: Filter) {
  const mod = modules.get(file);
  if (!mod) return;
  const { sf } = mod;

  if ((ts.isFunctionDeclaration(node) && node.name && localFns.get(node.name.text) === node) || (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && localFns.has(node.name.text))) return;
  if (stepFiltered(node, filter, (n) => walkNode(file, n, env, localFns, controls, visited, filter))) return;

  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "map" && node.arguments.length >= 1) {
    const cb = unwrap(node.arguments[0]);
    if (ts.isIdentifier(cb) && localFns.has(cb.text)) {
      const fn = localFns.get(cb.text)!;
      if (fn.body) walkNode(file, fn.body, env, localFns, controls, visited);
      return;
    }
    const arrExpr = unwrap(node.expression.expression);
    const arr = ts.isIdentifier(arrExpr) || ts.isPropertyAccessExpression(arrExpr) ? lookupPath(file, arrExpr, env) : evalConst(arrExpr);
    if (Array.isArray(arr) && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && cb.parameters.length >= 1) {
      const param = cb.parameters[0].name;
      for (const item of arr) {
        const nextEnv = new Map(env);
        if (ts.isIdentifier(param) && typeof item === "string") nextEnv.set(param.text, item);
        else if (ts.isArrayBindingPattern(param) && Array.isArray(item)) param.elements.forEach((el, i) => ts.isBindingElement(el) && ts.isIdentifier(el.name) && i < item.length && nextEnv.set(el.name.text, item[i]));
        walkNode(file, cb.body, nextEnv, localFns, controls, visited);
      }
      return;
    }
  }

  if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
    const fnName = node.expression.text;
    const local = localFns.get(fnName);
    if (local?.body) {
      const nextEnv = new Map(env);
      local.parameters.forEach((p, i) => {
        if (!ts.isIdentifier(p.name) || i >= node.arguments.length) return;
        const v = evalStrings(file, sf, node.arguments[i], env);
        if (v.length === 1 && !isDyn(v[0])) nextEnv.set(p.name.text, v[0]);
      });
      return walkNode(file, local.body, nextEnv, localFns, controls, visited);
    }
    if ((fnName === "h" || fnName === "createElement") && node.arguments.length >= 1) {
      const tagArg = unwrap(node.arguments[0]);
      if (ts.isStringLiteral(tagArg)) {
        const tag = tagArg.text;
        if (/^(button|a|input|select|textarea)$/.test(tag)) {
          const props = node.arguments[1] ? unwrap(node.arguments[1]) : null;
          let names: string[] = [];
          if (props && ts.isObjectLiteralExpression(props)) {
            const aria = props.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && ts.isStringLiteral(p.name) && p.name.text === "aria-label");
            if (aria) names = evalStrings(file, sf, aria.initializer, env);
          }
          if (!names.length && (tag === "button" || tag === "a")) names = node.arguments.slice(2).flatMap((a) => evalStrings(file, sf, a, env));
          for (const n of names) controls.push({ name: n, file });
        }
        for (const a of node.arguments.slice(2)) walkNode(file, a, env, localFns, controls, visited);
        return;
      }
      if (ts.isIdentifier(tagArg)) return walkComponent(file, tagArg.text, new Map(), controls, visited);
    }
  }

  if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
    const open = ts.isJsxElement(node) ? node.openingElement : node;
    const tag = open.tagName.getText(sf);
    const children = ts.isJsxElement(node) ? node.children : [];

    if (/^[a-z]/.test(tag)) {
      const aria = jsxAttr(open.attributes, sf, "aria-label");
      const names = tag === "button" || tag === "a" ? (aria ? evalAttr(file, sf, aria, env) : jsxChildNames(file, sf, children, env)) : /^(input|select|textarea)$/.test(tag) && aria ? evalAttr(file, sf, aria, env) : [];
      for (const n of names) controls.push({ name: n, file });
      for (const ch of children) walkNode(file, ch, env, localFns, controls, visited, filter);
      return;
    }

    const childEnv: Env = new Map();
    for (const p of open.attributes.properties) {
      if (!ts.isJsxAttribute(p) || !p.initializer) continue;
      const pname = p.name.getText(sf);
      if (ts.isStringLiteral(p.initializer)) childEnv.set(pname, p.initializer.text);
      else if (ts.isJsxExpression(p.initializer) && p.initializer.expression) {
        const ex = unwrap(p.initializer.expression);
        const cv = ts.isIdentifier(ex) || ts.isPropertyAccessExpression(ex) ? lookupPath(file, ex, env) : evalConst(ex);
        if (cv !== null) childEnv.set(pname, cv);
        walkNode(file, p.initializer.expression, env, localFns, controls, visited, filter);
      }
    }
    const chNames = jsxChildNames(file, sf, children, env);
    if (chNames.length === 1 && !isDyn(chNames[0])) childEnv.set("children", chNames[0]);
    for (const ch of children) walkNode(file, ch, env, localFns, controls, visited, filter);

    if (tag === "Sheets" && file === "src/song-editor-loader.tsx") return walkComponent("src/song-editor.tsx", "SongEditors", childEnv, controls, visited);
    return walkComponent(file, tag, childEnv, controls, visited);
  }

  ts.forEachChild(node, (ch) => walkNode(file, ch, env, localFns, controls, visited, filter));
}

function walkComponent(fromFile: string, name: string, propsEnv: Env, controls: Control[], visited: Set<string>) {
  const ref = resolveRef(fromFile, name);
  const fn = ref ? modules.get(ref.file)?.fns.get(ref.name) : undefined;
  if (!ref || !fn?.body) return;
  const envKey = [...propsEnv.entries()].sort(([a], [b]) => cmp(a, b)).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("&");
  const visitKey = `${ref.file}#${ref.name}?${envKey}`;
  if (visited.has(visitKey)) return;
  visited.add(visitKey);

  const localFns = new Map<string, FnNode>();
  const bodyEnv = new Map(propsEnv);
  if (ts.isBlock(fn.body)) {
    for (const stmt of fn.body.statements) {
      if (ts.isFunctionDeclaration(stmt) && stmt.name) localFns.set(stmt.name.text, stmt);
      else if (ts.isVariableStatement(stmt)) {
        for (const d of stmt.declarationList.declarations) {
          if (!ts.isIdentifier(d.name) || !d.initializer) continue;
          const init = unwrap(d.initializer);
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) localFns.set(d.name.text, init);
          const cv = evalConst(init);
          if (cv !== null) bodyEnv.set(d.name.text, cv);
        }
      }
    }
  }
  walkNode(ref.file, fn.body, bodyEnv, localFns, controls, visited);
}

// --- 5. Trace each Route through src/App.tsx ---

function analyzeApp(routes: RouteEntry[]): Map<string, Control[]> {
  const appMod = modules.get("src/App.tsx");
  const appFn = appMod?.fns.get("App");
  if (!appMod || !appFn?.body || !ts.isBlock(appFn.body)) throw new Error("App() not found in src/App.tsx");
  const { sf } = appMod;

  const stateToSetter = new Map<string, string>();
  const setterToState = new Map<string, string>();
  const noTabRoutes = new Set<string>();
  for (const stmt of appFn.body.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const d of stmt.declarationList.declarations) {
      if (ts.isArrayBindingPattern(d.name) && d.name.elements.length >= 2 && d.initializer?.getText(sf).startsWith("useState")) {
        const [s0, s1] = d.name.elements;
        if (ts.isBindingElement(s0) && ts.isIdentifier(s0.name) && ts.isBindingElement(s1) && ts.isIdentifier(s1.name)) {
          stateToSetter.set(s0.name.text, s1.name.text);
          setterToState.set(s1.name.text, s0.name.text);
        }
      } else if (ts.isIdentifier(d.name) && d.name.text === "showTabs" && d.initializer) {
        const m = /\[([^\]]+)\]\.includes\(route\.name\)/.exec(d.initializer.getText(sf));
        if (m) for (const [, r] of m[1].matchAll(/"([^"]+)"/g)) noTabRoutes.add(r);
      }
    }
  }

  const ret = appFn.body.statements.find((s): s is ts.ReturnStatement => ts.isReturnStatement(s));
  if (!ret?.expression) throw new Error("App() return JSX not found");
  const rootJsx = unwrap(ret.expression);

  const makeFilter = (routeName: string, activeStates: Set<string>): Filter => {
    const bandRoute = routeName === "band-song" || routeName === "band-live";
    const gigRoute = routeName === "gig";
    const liveRoute = routeName === "live" || routeName === "band-live";
    const activeSong = routeName === "song" || bandRoute || liveRoute || gigRoute;
    const vars: Record<string, boolean> = { bandRoute, gigRoute, onStage: gigRoute, liveRoute, showTabs: !noTabRoutes.has(routeName), stage: gigRoute || liveRoute, activeSong, draft: activeSong };

    const evalBool: Filter = (expr) => {
      const e = unwrap(expr);
      const txt = flat(e.getText(sf));
      if (txt === "under !== hash") return routeName === "settings";
      if (txt === '"learning" in teaching') return routeName === "song";
      if (ts.isIdentifier(e)) return e.text in vars ? vars[e.text] : e.text === "shownSong" ? (activeSong ? null : false) : stateToSetter.has(e.text) ? activeStates.has(e.text) : null;
      if (ts.isPrefixUnaryExpression(e) && e.operator === ts.SyntaxKind.ExclamationToken) { const v = evalBool(e.operand); return v === null ? null : !v; }
      if (ts.isBinaryExpression(e)) {
        const op = e.operatorToken.kind;
        if (op === ts.SyntaxKind.EqualsEqualsEqualsToken || op === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
          const [l, r] = [flat(e.left.getText(sf)), flat(e.right.getText(sf))];
          if (l === "route.name" && /^"[^"]+"$/.test(r)) return op === ts.SyntaxKind.EqualsEqualsEqualsToken ? routeName === r.slice(1, -1) : routeName !== r.slice(1, -1);
        }
        if (op === ts.SyntaxKind.AmpersandAmpersandToken) { const [l, r] = [evalBool(e.left), evalBool(e.right)]; return l === false || r === false ? false : l === true && r === true ? true : null; }
        if (op === ts.SyntaxKind.BarBarToken) { const [l, r] = [evalBool(e.left), evalBool(e.right)]; return l === true || r === true ? true : l === false && r === false ? false : null; }
      }
      return null;
    };
    return evalBool;
  };

  const result = new Map<string, Control[]>();
  for (const { name } of routes) {
    const activeStates = new Set<string>();
    const refIds = new Set<string>();
    const scanIds = (node: ts.Node, filter: Filter) => {
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
        const tag = (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText(sf);
        if ((tag === "SongEditors" && !activeStates.has("editing")) || tag === "LiveGigStrip" || tag === "VersionExit") return;
      }
      if (ts.isJsxExpression(node) && node.expression && flat(node.expression.getText(sf)) === "sendSong.sheet") return;
      if (stepFiltered(node, filter, (n) => scanIds(n, filter))) return;
      if (ts.isIdentifier(node)) refIds.add(node.text);
      ts.forEachChild(node, (ch) => scanIds(ch, filter));
    };
    for (let pass = 0; pass < 4; pass++) {
      refIds.clear();
      scanIds(rootJsx, makeFilter(name, activeStates));
      let added = false;
      for (const id of refIds) { const st = setterToState.get(id); if (st && !activeStates.has(st)) { activeStates.add(st); added = true; } }
      if (!added) break;
    }

    const controls: Control[] = [];
    const visited = new Set<string>();
    const filter = makeFilter(name, activeStates);
    const walkApp = (node: ts.Node) => {
      if (ts.isJsxExpression(node) && node.expression) {
        const txt = flat(node.expression.getText(sf));
        if (txt === "sendSong.sheet" || txt.startsWith("sendSong.item(")) {
          if (refIds.has("sendSong")) walkComponent("src/send-song.tsx", "useSendSong", new Map(), controls, visited);
          return;
        }
      }
      if (stepFiltered(node, filter, walkApp)) return;
      if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = (ts.isJsxElement(node) ? node.openingElement : node).tagName.getText(sf);
        if ((tag === "SongEditors" && !activeStates.has("editing")) || tag === "LiveGigStrip") return;
        if (tag === "VersionExit" && !["song", "live", "band-song", "band-live", "gig"].includes(name)) return;
        if (tag === "div" || tag === "header" || tag === "SongChromeSlot" || tag === "SongScales") {
          if (ts.isJsxElement(node)) for (const ch of node.children) walkApp(ch);
          return;
        }
        return walkNode("src/App.tsx", node, new Map(), new Map(), controls, visited, filter);
      }
      ts.forEachChild(node, walkApp);
    };
    walkApp(rootJsx);
    result.set(name, controls);
  }
  return result;
}

// --- 6. Format and write docs/FEATURE-MAP.md ---

function formatMap(routes: RouteEntry[], byRoute: Map<string, Control[]>): string {
  const uniqueNames = new Set<string>();
  let totalEntries = 0;
  const rows: string[] = [];
  const sections: string[] = [];

  for (const route of routes) {
    const raw = byRoute.get(route.name) ?? [];
    const sources = [...new Set(raw.map((c) => c.file.replaceAll("\\", "/")))].sort(cmp);
    const names = [...new Set(raw.map((c) => c.name))].sort(cmp);
    for (const n of names) uniqueNames.add(n);
    totalEntries += names.length;
    rows.push(`| \`${route.name}\` | \`${route.address}\` | ${names.length} |`);
    sections.push([`## \`${route.name}\``, `- Address: \`${route.address}\``, `- Sources: ${codeList(sources)}`, `- Controls (${names.length}): ${codeList(names)}`].join("\n"));
  }

  const globalControls: Control[] = [];
  walkComponent("src/gig-live.tsx", "LiveGigStrip", new Map(), globalControls, new Set());
  const globalNames = [...new Set(globalControls.map((c) => c.name))].sort(cmp);
  for (const n of globalNames) uniqueNames.add(n);
  totalEntries += globalNames.length;

  return [
    "Generated by scripts/feature-map.ts. Do not edit by hand.",
    "",
    "# Feature Map",
    "",
    `Screens: ${routes.length} | Controls listed: ${totalEntries} (${uniqueNames.size} unique accessible names)`,
    "",
    "| Route | Address | Controls |",
    "|---|---|---|",
    ...rows,
    "",
    `Global banner (\`src/gig-live.tsx\`, any screen during a live gig): ${codeList(globalNames)}`,
    "",
    ...sections.flatMap((s, i) => (i === 0 ? [s] : ["", s])),
    "",
  ].join("\n");
}

const routes = extractRoutes();
const output = formatMap(routes, analyzeApp(routes));
mkdirSync(dirname(OUT_FILE), { recursive: true });
writeFileSync(OUT_FILE, output, "utf8");
console.log(`feature-map: wrote docs/FEATURE-MAP.md (${routes.length} routes, ${output.split("\n").length - 1} lines)`);
