// Plan section 6: the Live sheet as leader with text size at its largest step, 360x800 and 1024x768, light and dark.
// Borrows the live fixture of scripts/check-live-bar-slim.ts, so nothing in it is copied here. Run: node reports/persona-stage-polish/leader-text-shots.mjs
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");
let text = readFileSync(join(root, "scripts", "check-live-bar-slim.ts"), "utf8").replaceAll("\r\n", "\n");
const swap = (from, to) => {
  if (text.split(from).length !== 2) throw new Error(`fixture changed, expected once: ${from.slice(0, 60)}`);
  text = text.replace(from, () => to);
};
const cut = (from, until, put) => {
  const a = text.indexOf(from);
  const b = text.indexOf(until, a);
  if (a < 0 || b < 0) throw new Error(`fixture changed: ${from.slice(0, 60)}`);
  text = text.slice(0, a) + put + text.slice(b);
};

cut("  // PART 1: Solo Live", "  // PART 2: Band Live", "");
swap('localStorage.setItem("leadSheetsTextScale", "1")', 'localStorage.setItem("leadSheetsTextScale", "5")');
swap('".woff2": "empty", ".woff": "empty"', '".woff2": "dataurl", ".woff": "dataurl"');
cut("  // ---- Leader across all 6 widths", "async function main() {", `
  const measure = () => page<{ covered: string[]; sideways: number; font: string; at: number; end: number }>(\`(() => {
    const scroll = document.getElementById("sheet-scroll");
    const view = scroll.getBoundingClientRect();
    const words = [];
    const walker = document.createTreeWalker(document.querySelector(".sheet"), NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent.trim() || node.parentElement.closest("button")) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width && r.bottom > view.top && r.top < view.bottom) words.push({ r, t: node.textContent.trim().slice(0, 24) });
    }
    const covered = [];
    for (const b of document.querySelectorAll("button")) {
      const r = b.getBoundingClientRect();
      if (!r.width || b.closest(".sheet") || getComputedStyle(b).visibility === "hidden") continue;
      for (const w of words) {
        const x = Math.min(r.right, w.r.right) - Math.max(r.left, w.r.left), y = Math.min(r.bottom, w.r.bottom) - Math.max(r.top, w.r.top);
        if (x > 1 && y > 1 && Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top) > 1) covered.push((b.getAttribute("aria-label") || b.textContent.trim()) + " over '" + w.t + "' by " + Math.round(x) + "x" + Math.round(y));
      }
    }
    const lyric = document.querySelector(".sheet .lyric, .sheet [class*=lyric]");
    return { covered, sideways: document.documentElement.scrollWidth - innerWidth, font: lyric ? getComputedStyle(lyric).fontSize : "?", at: Math.round(scroll.scrollTop), end: scroll.scrollHeight - scroll.clientHeight };
  })()\`);
  for (const m of [{ width: 360, height: 800, deviceScaleFactor: 2, mobile: true }, { width: 1024, height: 768, deviceScaleFactor: 1, mobile: true }]) {
    await setSize(m);
    await joinAs("terry", "stage");
    for (const theme of THEMES) {
      await setTheme(theme);
      await settle(evaluate, "[data-stage-bar]", { capMs: SETTLE_CAP_MS });
      await scrollToTop();
      await shoot(\`leader-largest-text-\${m.width}-\${theme === "day" ? "light" : "dark"}\`);
      console.log(m.width, theme, js(await measure()));
    }
    const end = (await measure()).end;
    const seen = new Set<string>();
    let stops = 0, hit = 0;
    for (let top = 0; top <= end; top += 40) {
      await page(\`document.getElementById("sheet-scroll").scrollTop = \${top}\`);
      await painted(2);
      const { covered } = await measure();
      stops += 1;
      if (covered.length) hit += 1;
      for (const each of covered) seen.add(each.split(" over ")[0]);
    }
    console.log(m.width, \`scrolled through in \${stops} stops, words covered at \${hit}, by: \${[...seen].join(", ") || "nothing"}\`);
  }
}

`);
cut("  let totalFailed = 0;", "main().catch", "}\n\n");

const temp = join(root, "scripts", ".leader-text-shots.tmp.ts");
writeFileSync(temp, text);
try {
  process.exitCode = spawnSync(process.execPath, ["--experimental-strip-types", temp], { cwd: root, stdio: "inherit", env: { ...process.env, SHOTS: here } }).status ?? 1;
} finally {
  rmSync(temp, { force: true });
}
