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

// C1 no dead CSS: every class selector in src/settings.css and src/metronome.css is used as a class name somewhere in src/.
{
  const literals: string[] = [];
  for (const sf of srcAst.values()) {
    const walk = (node: ts.Node) => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node)
      ) {
        literals.push(node.text);
      }
      ts.forEachChild(node, walk);
    };
    walk(sf);
  }
  const haystack = literals.join("\n");
  const unused: string[] = [];
  for (const cssFile of PLAN5_CSS) {
    const rules = parseCssRules(readFileSync(join(root, cssFile), "utf8"));
    const classes = new Set<string>();
    for (const rule of rules) {
      for (const match of rule.selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)) classes.add(match[1]);
    }
    for (const name of classes) {
      if (!new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`).test(haystack)) unused.push(`${cssFile}:.${name}`);
    }
  }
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

if (failures > 0) {
  console.log(`${failures} failed`);
  process.exit(1);
}
console.log("all passed");
