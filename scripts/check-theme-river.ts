import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { returningPhone } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * A3 theme-river-tokens. Midnight River (stage) and Daylight River (day) are a token swap; the three accessibility
 * themes keep every colour they had. One page load, then each theme is set on <html> and read back computed.
 *
 * R1 the River colours: computed `--bg`, `--text`, `--chord`, `--accent` (and the rest of the PLAN 4.1 table) on html
 *    equal the spec in stage and day.
 * R2 the accessibility themes: every token that existed at the base (db6d553) computes to its base value in cb-rg,
 *    cb-by and contrast, and the seven new tokens take the solid or `none` values PLAN 4.1 gives them; the eighth,
 *    `--chord-mark` (R7, Stage only), is `transparent` there.
 * R3 the dark Stage panel: `.chart` takes `color-scheme` from `--panel-scheme` (dark in stage, light elsewhere), and
 *    chord and bar lines take `--chord`.
 * R4 theme-color: index.html's first-paint map and meta equal each theme's `--bg`.
 * R5 switching: stage → day → cb-rg → cb-by → contrast → stage → day gives the same values each time a theme comes back.
 * R6 the colour floors PLAN 4.3 measured: the navy label on every stop of the accent gradient, accent text on the
 *    ground, chords on the panel, all at 4.5:1 or more.
 * R7 the playhead fill: a half-played chord shows its played part at 3:1 or more against the unplayed part (the
 *    non-text state floor), while both parts stay readable at 4.5:1 on the panel. Where the glyph colours alone cannot
 *    meet both, a mark under the played part carries the state: 3:1 on the panel, as wide as the played part, absent
 *    before the chord starts.
 * R8 that mark, wherever it shows, is the played part's colour, never the unplayed chord colour.
 *
 * A4 theme-river-shapes (PLAN 4.2 and 4.3, Terry's cards 1 and 4):
 * R9  gradient labels: in stage and day the four active fills (`.tab.is-selected`, the checked segmented-pill radio,
 *     `.step`, `.scroll-pill.is-on`) carry `--accent-fill` and the page carries `--bg-wash`, each in `background-image`
 *     over an opaque `background-color`; every element that paints a gradient backdrop is one of those five, or the
 *     opaque song chrome bar carrying the page's own wash image (R14 proves its pixels continue the page's), and its
 *     label (text and dim text for the wash) reaches 4.5:1 against every point of the gradient.
 * R10 steppers: every real `.step` on the song page is at least 44 px wide and tall in stage and day.
 * R11 the accessibility themes take no gradient: in cb-rg, cb-by and contrast no element paints a gradient backdrop
 *     (a chord's playhead ink, clipped to its text, is ink, not a backdrop).
 * R12 River's shapes in all five themes: the 24 px panel with its `--panel-border` edge, song rows on My Songs and
 *     Setlists as 18 px tiles on `--surface` inset 12 px from each side of their list with no rule line, the pill
 *     search field, and the page wash only where `--bg-wash` is set. Where a tile's fill equals the ground (contrast:
 *     `--surface` and `--bg` are both black) a full edge at 3:1 or more draws the tile instead.
 * R13 transitions: the gradient follows each fill's state (on, off, double toggle, moved and moved back, hover).
 * R14 what reaches the screen: down a pixel column at x = 3 (outside every control and the panel), the song page and
 *     My Songs show the same pixels as the page's backdrop alone, so no bar paints a hard step over the wash.
 * R15 every song row, wherever it sits (My Songs, search groups, Setlists and a missing-song row, the song-search
 *     results box, the bands tab), reads apart from the backdrop it really sits on in all five themes: a tile's fill
 *     stands off it or a full four-sided edge at 3:1 draws it; a row with no fill sits in a box that reads apart, with a
 *     showing rule under every row but the last.
 * R9 to R12, R14 and R15 run at the REVIEW.md layout widths: 360 and 390 (phones), 768 and 1024 (tablets), 1280 and 1440
 * (desktops).
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const THEMES = ["stage", "day", "cb-rg", "cb-by", "contrast"] as const;
type Theme = (typeof THEMES)[number];
const KEPT: Theme[] = ["cb-rg", "cb-by", "contrast"];
/** REVIEW.md layout widths, each with a usual height: two phones, two tablets, two desktops. */
const VIEWPORTS = [[360, 800], [390, 844], [768, 1024], [1024, 768], [1280, 800], [1440, 900]] as const;
const NEW_TOKENS = ["--bg-wash", "--accent-fill", "--chord", "--panel-border", "--panel-scheme", "--chip", "--chip-text", "--chord-mark"];

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};
/** Chrome keeps a custom property's text as written but drops a leading zero (`0.1` reads `.1`), so both sides drop it. */
const norm = (value: string | undefined) => (value ?? "").trim().replace(/\s+/g, " ").replace(/(^|[^\d.])0\.(\d)/g, "$1.$2").toLowerCase();

/** PLAN 4.1 token table and theme spec, with Terry's cards 1 and 3 (t1381s6568). */
const RIVER: Record<"stage" | "day", Record<string, string>> = {
  stage: {
    "--bg": "#081A38",
    "--text": "#EAF6FF",
    "--chord": "#6FD3E7",
    "--accent": "#2F7BFF",
    "--on-accent": "#06142C",
    "--accent-text": "#14B8A6",
    "--text-dim": "#9FC6E8",
    "--paper": "rgba(255, 255, 255, 0.05)",
    "--bg-wash": "linear-gradient(180deg, #081A38, #07303A 75%, #081A38)",
    "--accent-fill": "linear-gradient(90deg, #2F7BFF, #14B8A6)",
    "--panel-border": "rgba(80, 180, 220, 0.35)",
    "--panel-scheme": "dark",
    "--chip": "rgba(255, 255, 255, 0.09)",
    "--chip-text": "#6FD3E7",
  },
  day: {
    "--bg": "#F4F9FE",
    "--text": "#0C2D4D",
    "--chord": "#0E7490",
    "--accent": "#2F7BFF",
    "--on-accent": "#06142C",
    "--accent-text": "#0A6F64",
    "--text-dim": "#55718E",
    "--paper": "#FFFFFF",
    "--surface-tabs": "#DCECF8",
    "--bg-wash": "linear-gradient(180deg, #F4F9FE, #E9F5F4 80%, #EEF7FB)",
    "--accent-fill": "linear-gradient(90deg, #2F7BFF, #14B8A6)",
    "--panel-border": "rgba(30, 140, 190, 0.35)",
    "--panel-scheme": "light",
    "--chip": "#E3F2F1",
    "--chip-text": "#0B7A6E",
  },
};

/** Every token of the three accessibility themes at the base, db6d553 src/tokens.css (`git show db6d553:src/tokens.css`). */
const BASE: Record<string, Record<string, string>> = {
  "cb-rg": {"--bg":"#101418","--surface":"#242a31","--surface-2":"#2b323a","--surface-tabs":"#262c33","--accent":"#e1a01e","--accent-text":"#e1a01e","--on-accent":"#1a140c","--accent-wash":"rgba(225, 160, 30, 0.1)","--text":"#f3f4f6","--text-strong":"#fff","--text-dim":"#bcc3cc","--text-kicker":"#aeb6c0","--text-tab":"#eef0f3","--danger":"#ffb866","--danger-solid":"#f28c28","--border":"rgba(243, 244, 246, 0.16)","--control-border":"0","--row-rule":"rgba(243, 244, 246, 0.08)","--divider":"rgba(255, 255, 255, 0.12)","--hover":"rgba(255, 255, 255, 0.06)","--scrim":"rgba(0, 0, 0, 0.5)","--shadow":"rgba(0, 0, 0, 0.45)","--shadow-soft":"rgba(0, 0, 0, 0.35)","--video-bg":"#000","--print-ink":"#000","--paper":"#f8f4e9","--paper-2":"#fffdf8","--paper-bright":"#fff","--paper-accent":"#f6e7c4","--paper-rule":"#e4d9c6","--paper-border":"#e0d3bc","--paper-border-strong":"#c4b396","--ink":"#1c140f","--ink-soft":"#5c584c","--on-paper-dim":"#8a8172","--heading":"#876a27","--chord-played":"#1c140f","--chord-sure":"#9ecbff","--chord-sure-bg":"#15304a","--chord-check":"#ffb866","--chord-check-bg":"#4a2e0f","--chord-check-line":"dotted","--chord-unsure":"#ff8c7a","--chord-unsure-bg":"#4d1d14","--chord-unsure-line":"dashed","--chord-unsure-mark":"\"▲\"","--chord-set":"#111","--chord-set-fill":"#fff","--battery-ok":"#4ea3ff","--battery-low":"#f28c28","--battery-low-mark":"\"!\""},
  "cb-by": {"--bg":"#15110f","--surface":"#2b2522","--surface-2":"#332c28","--surface-tabs":"#2d2724","--accent":"#f3e9d8","--accent-text":"#f3e9d8","--on-accent":"#1a140c","--accent-wash":"rgba(243, 233, 216, 0.1)","--text":"#f7f2e8","--text-strong":"#fff","--text-dim":"#c9c0b2","--text-kicker":"#cbbfa8","--text-tab":"#f3ecdf","--danger":"#ff8a8a","--danger-solid":"#e05252","--border":"rgba(247, 242, 232, 0.16)","--control-border":"0","--row-rule":"rgba(247, 242, 232, 0.08)","--divider":"rgba(255, 255, 255, 0.12)","--hover":"rgba(255, 255, 255, 0.06)","--scrim":"rgba(0, 0, 0, 0.5)","--shadow":"rgba(0, 0, 0, 0.45)","--shadow-soft":"rgba(0, 0, 0, 0.35)","--video-bg":"#000","--print-ink":"#000","--paper":"#f8f4e9","--paper-2":"#fffdf8","--paper-bright":"#fff","--paper-accent":"#f6e7c4","--paper-rule":"#e4d9c6","--paper-border":"#e0d3bc","--paper-border-strong":"#c4b396","--ink":"#1c140f","--ink-soft":"#5c584c","--on-paper-dim":"#8a8172","--heading":"#876a27","--chord-played":"#1c140f","--chord-sure":"#5fd3c7","--chord-sure-bg":"#0f3b37","--chord-check":"#ff7ad9","--chord-check-bg":"#4a1040","--chord-check-line":"dotted","--chord-unsure":"#ff6b6b","--chord-unsure-bg":"#4a1212","--chord-unsure-line":"dashed","--chord-unsure-mark":"\"▲\"","--chord-set":"#111","--chord-set-fill":"#fff","--battery-ok":"#5fd3c7","--battery-low":"#ff6b6b","--battery-low-mark":"\"!\""},
  "contrast": {"--bg":"#000","--surface":"#000","--surface-2":"#000","--surface-tabs":"#000","--accent":"#ff0","--accent-text":"#ff0","--on-accent":"#000","--accent-wash":"rgba(255, 255, 0, 0.15)","--text":"#fff","--text-strong":"#fff","--text-dim":"#fff","--text-kicker":"#fff","--text-tab":"#fff","--danger":"#ff8080","--danger-solid":"#ff4040","--border":"#fff","--control-border":"2px solid #fff","--row-rule":"#fff","--divider":"#fff","--hover":"rgba(255, 255, 255, 0.2)","--scrim":"rgba(0, 0, 0, 0.8)","--shadow":"rgba(0, 0, 0, 0)","--shadow-soft":"rgba(0, 0, 0, 0)","--video-bg":"#000","--print-ink":"#000","--paper":"#f8f4e9","--paper-2":"#fff","--paper-bright":"#fff","--paper-accent":"#ff0","--paper-rule":"#000","--paper-border":"#000","--paper-border-strong":"#000","--ink":"#000","--ink-soft":"#000","--on-paper-dim":"#333","--heading":"#000","--chord-played":"#0000b0","--chord-sure":"#fff","--chord-sure-bg":"#000","--chord-check":"#ff0","--chord-check-bg":"#000","--chord-check-line":"dotted","--chord-unsure":"#fff","--chord-unsure-bg":"#000","--chord-unsure-line":"dashed","--chord-unsure-mark":"\"▲\"","--chord-set":"#000","--chord-set-fill":"#ff0","--battery-ok":"#ff0","--battery-low":"#ff4040","--battery-low-mark":"\"!\""},
};

/** PLAN 4.1: the new tokens in the kept themes are `none`, `light`, or today's colour of the role they stand for. */
const keptNew = (theme: Theme): Record<string, string> => ({
  "--bg-wash": "none",
  "--accent-fill": "none",
  "--chord": BASE[theme]["--heading"],
  "--panel-border": BASE[theme]["--paper-border-strong"],
  "--panel-scheme": "light",
  "--chip": BASE[theme]["--surface-2"],
  "--chip-text": BASE[theme]["--text"],
  "--chord-mark": "transparent",
});

// ---------------------------------------------------------------- colour math (WCAG 2)

const rgbOf = (value: string): [number, number, number, number] => {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const fn = /rgba?\(([^)]+)\)/i.exec(value);
  if (!fn) throw new Error(`not a colour: ${value}`);
  const p = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
};
const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
const lum = (c: number[]) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
/** 101 stops along a two-stop linear gradient, as the eye sees every pixel column of a filled control. */
const stops = (gradient: string) => {
  const [from, to] = [...gradient.matchAll(/#[0-9a-f]{6}/gi)].map((m) => rgbOf(m[0]));
  if (!from || !to) return [];
  return Array.from({ length: 101 }, (_, i) => [0, 1, 2].map((k) => from[k] + ((to[k] - from[k]) * i) / 100).concat(1));
};

// ---------------------------------------------------------------- R4, static part: index.html

const html = readFileSync(join(root, "index.html"), "utf8");
const metaColor = /<meta name="theme-color" content="([^"]+)"/.exec(html)?.[1];
const mapText = /var themeColors = (\{[^}]*\});/.exec(html)?.[1];
const firstPaint: Record<string, string> = mapText ? JSON.parse(mapText.replace(/([{,]\s*)([a-z]+)\s*:/g, '$1"$2":')) : {};

// ---------------------------------------------------------------- the page

const site = await openSite(root, "check-theme-river");
await returningPhone(site);
try {
  await site.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await site.send("Page.enable");
  const settle = (ms = 100) => new Promise((done) => setTimeout(done, ms));
  const viewport = (width: number, height: number) => site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 768 });
  const until = async (expression: string, what: string) => {
    for (const end = Date.now() + 15000; Date.now() < end; await settle(50)) if (await site.evaluate<boolean>(expression)) return;
    throw new Error(`timed out waiting for ${what}`);
  };
  const songId = JSON.parse(readFileSync(join(root, "data/library.json"), "utf8")).songs[0].id;
  await site.send("Page.navigate", { url: `${site.origin}/#/song/${songId}` });
  await until(`document.readyState === "complete" && !!document.querySelector(".sheet")`, "the sheet to render");
  // R7 measures a chord's width, which moves when a web font lands, so the probe waits for fonts first.
  await until(`document.fonts.status === "loaded"`, "the fonts to load");
  // A probe of the sheet's own classes, so `.bars` and a chord fill are there whatever the first song holds.
  await site.evaluate(`(() => {
    const probe = document.createElement("div");
    probe.className = "chart";
    probe.id = "river-probe";
    probe.innerHTML = '<div class="pair"><div class="chords"><span class="chord-fill">Am7</span> <span class="chord-fill" id="river-half" style="--playhead: 0.5; --from: 0; --per: 1">Dsus4</span></div><div class="lyrics">la</div></div><div class="bars">| C | G |</div>';
    document.querySelector(".sheet").append(probe);
  })()`);

  const allKeys = [...new Set([...Object.keys(BASE["cb-rg"]), ...NEW_TOKENS, ...Object.keys(RIVER.stage), ...Object.keys(RIVER.day)])];
  type Mark = { width: number; height: number; color: string };
  type Half = { fill: string; width: number; mark: Mark; idle: Mark };
  type Read = { tokens: Record<string, string>; scheme: string; chords: string; bars: string; fill: string; sheet: string; app: string; half: Half };
  const read = async (theme: Theme): Promise<Read> => {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
    await settle();
    return site.evaluate<Read>(`(() => {
      const h = getComputedStyle(document.documentElement);
      const probe = document.getElementById("river-probe");
      const style = (selector) => getComputedStyle(probe.querySelector(selector));
      return {
        tokens: Object.fromEntries(${js(allKeys)}.map((key) => [key, h.getPropertyValue(key).trim()])),
        scheme: getComputedStyle(probe).colorScheme,
        chords: style(".chords").color,
        bars: style(".bars").color,
        fill: style(".chord-fill").backgroundImage,
        sheet: getComputedStyle(document.querySelector(".sheet")).backgroundColor,
        app: getComputedStyle(document.querySelector(".app")).backgroundColor,
        half: (() => {
          const half = document.getElementById("river-half");
          const mark = (el) => {
            const after = getComputedStyle(el, "::after");
            const live = after.content !== "none" && after.position === "absolute";
            return { width: live ? parseFloat(after.width) || 0 : 0, height: live ? parseFloat(after.height) || 0 : 0, color: after.backgroundColor };
          };
          return { fill: getComputedStyle(half).backgroundImage, width: half.getBoundingClientRect().width, mark: mark(half), idle: mark(probe.querySelector(".chord-fill")) };
        })(),
      };
    })()`);
  };
  const order: Theme[] = ["stage", "day", "cb-rg", "cb-by", "contrast", "stage", "day"];
  const seen: { theme: Theme; read: Read }[] = [];
  for (const theme of order) seen.push({ theme, read: await read(theme) });
  const first = (theme: Theme) => seen.find((s) => s.theme === theme)!.read;
  const asRgb = (value: string) => {
    const [r, g, b, a] = rgbOf(value);
    return a === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`;
  };

  // R1
  for (const theme of ["stage", "day"] as const) {
    const got = first(theme).tokens;
    const lead = ["--bg", "--text", "--chord", "--accent"];
    const bad = Object.entries(RIVER[theme]).filter(([key, want]) => norm(got[key]) !== norm(want));
    check(
      bad.length === 0,
      `R1 ${theme}: computed River tokens equal the spec (${lead.map((key) => `${key} ${got[key] || "unset"}`).join(", ")}; ${Object.keys(RIVER[theme]).length} compared${bad.length ? `; wrong: ${bad.map(([key, want]) => `${key} is ${js(got[key] ?? "")}, not ${want}`).join("; ")}` : ""})`,
    );
  }
  check(/^linear-gradient\(/.test(norm(first("stage").tokens["--accent-fill"])) && norm(first("stage").tokens["--accent-fill"]) === norm(first("day").tokens["--accent-fill"]), `R1 the accent gradient is identical in stage and day (${first("stage").tokens["--accent-fill"] || "unset"})`);

  // R2
  for (const theme of KEPT) {
    const got = first(theme).tokens;
    const baseKeys = Object.keys(BASE[theme]);
    const changed = baseKeys.filter((key) => norm(got[key]) !== norm(BASE[theme][key]));
    check(
      baseKeys.length === 51 && changed.length === 0,
      `R2 ${theme}: all ${baseKeys.length} base tokens keep their db6d553 value${changed.length ? `; changed: ${changed.map((key) => `${key} ${js(got[key] ?? "")} was ${BASE[theme][key]}`).join("; ")}` : ""}`,
    );
    const want = keptNew(theme);
    const wrong = NEW_TOKENS.filter((key) => norm(got[key]) !== norm(want[key]));
    check(wrong.length === 0, `R2 ${theme}: the ${NEW_TOKENS.length} new tokens are solid, none or transparent (${NEW_TOKENS.map((key) => `${key} ${got[key] || "unset"}`).join(", ")}${wrong.length ? `; wanted ${wrong.map((key) => `${key} ${want[key]}`).join(", ")}` : ""})`);
  }

  // R3
  const schemes = THEMES.map((theme) => `${theme} ${first(theme).scheme}`).join(", ");
  check(
    first("stage").scheme === "dark" && THEMES.slice(1).every((theme) => first(theme).scheme === "light"),
    `R3 the chart's color-scheme is dark on the Stage panel and light on the other four (${schemes})`,
  );
  const chordsFollow = THEMES.map((theme) => {
    const r = first(theme);
    const want = asRgb(r.tokens["--chord"] || "#000");
    return { theme, ok: r.chords === want && r.bars === want && r.fill.includes(want), line: `${theme} --chord ${want}: chords ${r.chords}, bars ${r.bars}, fill ${r.fill.includes(want) ? "has it" : r.fill}` };
  });
  check(chordsFollow.every((c) => c.ok), `R3 chord and bar lines, and a chord fill's unplayed part, take --chord in every theme (${chordsFollow.map((c) => c.line).join("; ")})`);
  const panels = { stage: "rgba(255, 255, 255, 0.05)", day: "rgb(255, 255, 255)", "cb-rg": "rgb(248, 244, 233)", "cb-by": "rgb(248, 244, 233)", contrast: "rgb(248, 244, 233)" };
  check(THEMES.every((theme) => first(theme).sheet === panels[theme]), `R3 the sheet panel is the dark Stage panel, Day white and today's paper elsewhere (${THEMES.map((theme) => `${theme} ${first(theme).sheet}`).join(", ")})`);

  // R4
  const bgs = Object.fromEntries(THEMES.map((theme) => [theme, first(theme).tokens["--bg"]]));
  check(
    THEMES.every((theme) => norm(firstPaint[theme]) === norm(bgs[theme])) && norm(metaColor) === norm(bgs.stage),
    `R4 index.html theme-color equals --bg in all five themes (meta ${metaColor}; map ${js(firstPaint)}; --bg ${js(bgs)})`,
  );
  check(THEMES.every((theme) => first(theme).app === asRgb(bgs[theme] || "#fff")), `R4 the app shell paints --bg as a solid colour (${THEMES.map((theme) => `${theme} ${first(theme).app}`).join(", ")})`);

  // R5
  const again = seen.slice(5);
  const drift = again.filter((s) => js(s.read) !== js(first(s.theme)));
  check(drift.length === 0 && again.length === 2, `R5 switching through all five themes and back gives stage and day the same values (${drift.length ? `drifted: ${drift.map((s) => s.theme).join(", ")}` : "stage and day identical on return"})`);

  // R6
  const floors: string[] = [];
  let floorsOk = true;
  for (const theme of ["stage", "day"] as const) {
    const t = first(theme).tokens;
    const ground = rgbOf(t["--bg"] || "#fff");
    const panel = over(rgbOf(t["--paper"] || "#fff"), ground);
    const label = rgbOf(t["--on-accent"] || "#fff");
    const gradient = stops(t["--accent-fill"] || "");
    const labelWorst = gradient.length ? Math.min(...gradient.map((stop) => ratio(label, stop))) : 0;
    const solid = ratio(label, rgbOf(t["--accent"] || "#fff"));
    const accentText = ratio(rgbOf(t["--accent-text"] || "#fff"), ground);
    const chord = ratio(rgbOf(t["--chord"] || "#fff"), panel);
    const dim = Math.min(ratio(rgbOf(t["--text-dim"] || "#fff"), ground), ratio(rgbOf(t["--text-dim"] || "#fff"), over(rgbOf(t["--surface"] || "#fff"), ground)));
    const ok = [labelWorst, solid, accentText, chord, dim].every((r) => r >= 4.5) && Math.abs(labelWorst - solid) < 0.01;
    floorsOk &&= ok;
    floors.push(`${theme}: navy label worst stop ${labelWorst.toFixed(2)} (solid --accent ${solid.toFixed(2)}), accent text ${accentText.toFixed(2)}, chord on panel ${chord.toFixed(2)}, dim text ${dim.toFixed(2)}`);
  }
  check(floorsOk, `R6 the navy label reaches 4.5:1 on every stop of the accent gradient, and the solid --accent is that floor; accent text, chords and dim text reach 4.5:1 (${floors.join("; ")})`);

  // R7
  for (const theme of ["stage", "day"] as const) {
    const r = first(theme);
    const panel = over(rgbOf(r.sheet), rgbOf(r.app));
    const [played, unplayed] = [...r.half.fill.matchAll(/rgba?\([^)]+\)/g)].map((m) => over(rgbOf(m[0]), panel));
    const read = (c: number[] | undefined) => (c ? ratio(c, panel) : 0);
    const gap = played && unplayed ? ratio(played, unplayed) : 0;
    const markColor = over(rgbOf(r.half.mark.color), panel);
    const markRatio = ratio(markColor, panel);
    const halfWay = Math.abs(r.half.mark.width - r.half.width / 2) <= 1;
    const markShows = markRatio >= 3 && r.half.mark.height >= 2 && halfWay && r.half.idle.width === 0;
    const readable = read(played) >= 4.5 && read(unplayed) >= 4.5;
    check(
      readable && (gap >= 3 || markShows),
      `R7 ${theme}: a half-played chord tells played from unplayed at 3:1 or more, with both parts readable at 4.5:1 on the panel (played ${read(played).toFixed(2)}, unplayed ${read(unplayed).toFixed(2)} on the panel; played vs unplayed ${gap.toFixed(2)}; mark under the played part ${r.half.mark.width.toFixed(1)} of ${r.half.width.toFixed(1)} px, ${r.half.mark.height} px tall, ${markRatio.toFixed(2)} on the panel, before play ${r.half.idle.width} px)`,
    );
  }

  // R8 (Deep verify, check:ux-chords-only at 0544927): the mark sits inside the played part, so where it shows it is
  // the played colour. In the unplayed colour it read as unplayed ink under every played glyph.
  for (const theme of THEMES) {
    const r = first(theme);
    const [played, unplayed] = [...r.half.fill.matchAll(/rgba?\([^)]+\)/g)].map((m) => asRgb(m[0]));
    const shows = rgbOf(r.half.mark.color)[3] > 0 && r.half.mark.width > 0;
    const mark = asRgb(r.half.mark.color);
    check(
      !shows || (mark === played && mark !== unplayed),
      `R8 ${theme}: the mark under a played part is the played colour, never the unplayed one (mark ${shows ? mark : "not shown"}, played ${played}, unplayed ${unplayed})`,
    );
  }

  // ---------------------------------------------------------------- A4 theme-river-shapes
  // A probe of the four active fills with the app's own classes, so each is on the page whatever the song page holds
  // (the tab bar lives on the list screens, auto-scroll starts off). The real song-page controls are scanned too.
  await site.evaluate(`(() => {
    const probe = document.createElement("div");
    probe.id = "river-controls";
    probe.innerHTML = '<nav class="tabs"><a class="tab is-selected" href="#/songs">My Songs</a><a class="tab" href="#/setlists">Setlists</a></nav>'
      + '<div class="segmented-pill notes-switch" role="radiogroup"><button type="button" role="radio" aria-checked="true">Chords</button><button type="button" role="radio" aria-checked="false">Notes</button></div>'
      + '<div class="transpose"><button type="button" class="step">+</button></div>'
      + '<button type="button" class="scroll-pill is-on" aria-pressed="true">Auto-scroll</button>';
    document.querySelector(".app").append(probe);
  })()`);
  const FILLS = { tab: ".tab.is-selected", radio: ".segmented-pill [role='radio'][aria-checked='true']", step: ".step", scroll: ".scroll-pill.is-on" };
  type Painted = { name: string; image: string; bg: string; color: string; dim: string; wash: boolean; fill: boolean; probe: boolean };
  type Scan = { painted: Painted[]; probes: Record<string, { image: string; bg: string; color: string }>; accentFill: string; bgWash: string; appImage: string };
  const scan = async (theme: Theme) => {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
    await settle();
    return site.evaluate<Scan>(`(() => {
      const fills = ${js(Object.values(FILLS))};
      const h = getComputedStyle(document.documentElement);
      const name = (el) => el.tagName.toLowerCase() + (el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\\s+/).join(".") : "") + (el.getAttribute("role") ? "[role=" + el.getAttribute("role") + "]" : "") + (el.closest("#river-controls") ? " (probe)" : "");
      const painted = [...document.querySelectorAll("body *")].flatMap((el) => {
        const s = getComputedStyle(el);
        if (!/gradient\\(/.test(s.backgroundImage) || s.backgroundClip === "text" || s.webkitBackgroundClip === "text") return [];
        return [{ name: name(el), image: s.backgroundImage, bg: s.backgroundColor, color: s.color, dim: h.getPropertyValue("--text-dim").trim(), wash: el.matches(".app, .song-chrome-bar"), fill: fills.some((f) => el.matches(f)), probe: !!el.closest("#river-controls") }];
      });
      const probe = document.getElementById("river-controls");
      const probes = Object.fromEntries(Object.entries(${js(FILLS)}).map(([key, sel]) => {
        const s = getComputedStyle(probe.querySelector(sel));
        return [key, { image: s.backgroundImage, bg: s.backgroundColor, color: s.color }];
      }));
      return { painted, probes, accentFill: h.getPropertyValue("--accent-fill").trim(), bgWash: h.getPropertyValue("--bg-wash").trim(), appImage: getComputedStyle(document.querySelector(".app")).backgroundImage };
    })()`);
  };
  /** Every colour the eye meets across a computed gradient: each stop composited on the opaque fallback, 101 points between neighbours. */
  const across = (image: string, under: number[]) => {
    const colours = [...image.matchAll(/rgba?\([^)]+\)/g)].map((m) => over(rgbOf(m[0]), under));
    if (colours.length < 2) return colours;
    return colours.slice(1).flatMap((to, n) => Array.from({ length: 101 }, (_, i) => [0, 1, 2].map((k) => colours[n][k] + ((to[k] - colours[n][k]) * i) / 100).concat(1)));
  };
  for (const [width, height] of VIEWPORTS) {
    await viewport(width, height);
    const scans = {} as Record<Theme, Scan>;
    for (const theme of THEMES) scans[theme] = await scan(theme);

    // R9
    for (const theme of ["stage", "day"] as const) {
      const s = scans[theme];
      const missing = Object.entries(s.probes).filter(([, p]) => !/gradient\(/.test(p.image) || rgbOf(p.bg)[3] !== 1 || p.bg !== asRgb(first(theme).tokens["--accent"] || "#000")).map(([key, p]) => `${key} image ${p.image}, colour ${p.bg}`);
      const washed = s.painted.some((p) => p.wash && p.name.startsWith("div.app"));
      const offWash = s.painted.filter((p) => p.wash && p.image !== s.appImage).map((p) => p.name);
      const stray = s.painted.filter((p) => !p.fill && !p.wash).map((p) => p.name);
      const transparent = s.painted.filter((p) => rgbOf(p.bg)[3] !== 1).map((p) => `${p.name} ${p.bg}`);
      const labels = s.painted.map((p) => {
        const points = across(p.image, rgbOf(p.bg));
        const inks = p.wash ? [p.color, p.dim] : [p.color];
        const worst = points.length ? Math.min(...inks.flatMap((ink) => points.map((point) => ratio(rgbOf(ink), point)))) : 0;
        return { name: p.name, wash: p.wash, worst };
      });
      const low = labels.filter((l) => l.worst < 4.5);
      const realFills = [...new Set(s.painted.filter((p) => p.fill && !p.probe).map((p) => p.name))];
      const worstOf = (wash: boolean) => { const some = labels.filter((l) => l.wash === wash); return some.length ? Math.min(...some.map((l) => l.worst)).toFixed(2) : "none"; };
      const washers = [...new Set(s.painted.filter((p) => p.wash).map((p) => p.name))];
      check(
        missing.length === 0 && washed && offWash.length === 0 && stray.length === 0 && transparent.length === 0 && low.length === 0 && realFills.length > 0,
        `R9 ${theme} @${width}px: the four active fills take the accent gradient and the page the wash, in background-image over an opaque colour, and no other element paints a gradient; every label reaches 4.5:1 at each point (fills worst ${worstOf(false)}, wash worst ${worstOf(true)} on ${washers.join(", ") || "nothing"}; real song-page fills: ${realFills.join(", ") || "none"}${missing.length ? `; no gradient fill: ${missing.join("; ")}` : ""}${washed ? "" : "; no page wash"}${offWash.length ? `; a wash that is not the page's: ${offWash.join(", ")}` : ""}${stray.length ? `; stray gradients: ${stray.join(", ")}` : ""}${transparent.length ? `; see-through fallback: ${transparent.join(", ")}` : ""}${low.length ? `; under 4.5: ${low.map((l) => `${l.name} ${l.worst.toFixed(2)}`).join(", ")}` : ""})`,
      );
    }

    // R11
    for (const theme of KEPT) {
      const s = scans[theme];
      const solid = Object.values(s.probes).every((p) => p.image === "none" && p.bg === asRgb(BASE[theme]["--accent"]));
      check(
        s.painted.length === 0 && solid,
        `R11 ${theme} @${width}px: no element paints a gradient and the four active fills are the theme's solid --accent ${BASE[theme]["--accent"]} (${s.painted.length ? `gradients on ${s.painted.map((p) => p.name).join(", ")}` : "no gradients"}; fills ${Object.entries(s.probes).map(([key, p]) => `${key} ${p.bg}${p.image === "none" ? "" : " + " + p.image}`).join(", ")})`,
      );
    }
  }
  await viewport(390, 844);

  // R13 transitions (lesson: state-machine): the gradient follows the state, never sticks. Auto-scroll on → off → on,
  // a double toggle, the checked radio moving and moving back, the selected tab moving, and a hover on the checked
  // radio, which shares the checked rule's specificity and must not wash its gradient out.
  await site.evaluate(`document.documentElement.dataset.theme = "stage"`);
  await settle();
  const imageOf = (sel: string) => site.evaluate<string>(`getComputedStyle(document.querySelector("#river-controls ${sel}")).backgroundImage`);
  const graded = async (sel: string) => /gradient\(/.test(await imageOf(sel));
  const steps13: string[] = [];
  const expect = async (label: string, sel: string, want: boolean) => {
    const got = await graded(sel);
    steps13.push(`${label} ${got ? "gradient" : "plain"}`);
    return got === want;
  };
  const toggle = (js13: string) => site.evaluate(js13).then(() => settle(30));
  let r13 = await expect("scroll on", ".scroll-pill", true);
  await toggle(`document.querySelector("#river-controls .scroll-pill").classList.remove("is-on")`);
  r13 = (await expect("off", ".scroll-pill", false)) && r13;
  await toggle(`(() => { const p = document.querySelector("#river-controls .scroll-pill"); p.classList.add("is-on"); p.classList.remove("is-on"); p.classList.add("is-on"); })()`);
  r13 = (await expect("double toggle on", ".scroll-pill", true)) && r13;
  const swap = `(() => { const [a, b] = document.querySelectorAll("#river-controls [role='radio']"); const was = a.getAttribute("aria-checked"); a.setAttribute("aria-checked", was === "true" ? "false" : "true"); b.setAttribute("aria-checked", was); })()`;
  await toggle(swap);
  r13 = (await expect("radio moved: old", "[role='radio']:first-child", false)) && (await expect("new", "[role='radio']:last-child", true)) && r13;
  await toggle(swap);
  r13 = (await expect("radio back: old", "[role='radio']:first-child", true)) && (await expect("new", "[role='radio']:last-child", false)) && r13;
  await toggle(`document.querySelectorAll("#river-controls .tab").forEach((t) => t.classList.toggle("is-selected"))`);
  r13 = (await expect("tab moved: old", ".tab:first-child", false)) && (await expect("new", ".tab:last-child", true)) && r13;
  await toggle(`document.querySelectorAll("#river-controls .tab").forEach((t) => t.classList.toggle("is-selected"))`);
  const box = await site.evaluate<{ x: number; y: number }>(`(() => { const el = document.querySelector("#river-controls [role='radio'][aria-checked='true']"); el.scrollIntoView({ block: "center" }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
  await settle(30);
  const hovered = await site.evaluate<boolean>(`document.querySelector("#river-controls [role='radio'][aria-checked='true']").matches(":hover")`);
  r13 = hovered && (await expect("checked radio hovered", "[role='radio'][aria-checked='true']", true)) && r13;
  await site.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  check(r13, `R13 the gradient follows each fill's state through on, off, double toggles, moves and hover (${steps13.join(", ")}${hovered ? "" : "; the hover did not land"})`);

  // R10
  const steps: string[] = [];
  let stepsOk = true;
  for (const [width, height] of VIEWPORTS) {
    await viewport(width, height);
    for (const theme of ["stage", "day"] as const) {
      await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
      await settle();
      const boxes = await site.evaluate<{ label: string; w: number; h: number }[]>(`[...document.querySelectorAll(".step")].filter((el) => !el.closest("#river-controls") && el.getClientRects().length).map((el) => { const r = el.getBoundingClientRect(); return { label: el.getAttribute("aria-label") || el.textContent.trim(), w: r.width, h: r.height }; })`);
      const small = boxes.filter((b) => b.w < 44 || b.h < 44);
      stepsOk &&= boxes.length > 0 && small.length === 0;
      steps.push(`${width} ${theme}: ${boxes.length ? boxes.map((b) => `${b.label} ${b.w}x${b.h}`).join(", ") : "no steps"}`);
    }
  }
  await viewport(390, 844);
  check(stepsOk, `R10 every song-page stepper is at least 44 px wide and tall at ${VIEWPORTS.map(([w]) => w).join(", ")} px in stage and day (${steps.join("; ")})`);

  // R12. The probe controls served R9, R11 and R13; R12 and R14 read the app as it ships.
  await site.evaluate(`document.getElementById("river-controls").remove()`);
  const sheetShape: Record<string, { radius: string; edge: string; border: string }> = {};
  for (const [width, height] of VIEWPORTS) {
    await viewport(width, height);
    for (const theme of THEMES) {
      await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
      await settle();
      sheetShape[`${width} ${theme}`] = await site.evaluate(`(() => { const s = getComputedStyle(document.querySelector(".sheet")); return { radius: s.borderTopLeftRadius + " " + s.borderTopRightRadius, edge: s.boxShadow, border: getComputedStyle(document.documentElement).getPropertyValue("--panel-border").trim() }; })()`);
    }
  }
  type Tile = { radius: string; borders: number[]; edge: string; bg: string; ground: string; surface: string; left: number; right: number; overrun: number };
  const tileOf = (selector: string) => site.evaluate<Tile>(`(() => {
    const h = getComputedStyle(document.documentElement);
    const el = document.querySelector(${js(selector)});
    const s = getComputedStyle(el);
    const list = el.parentElement.closest("ul, ol").getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return {
      radius: s.borderTopLeftRadius,
      borders: [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(parseFloat),
      edge: s.borderTopColor,
      bg: s.backgroundColor,
      ground: h.getPropertyValue("--bg").trim(),
      surface: h.getPropertyValue("--surface").trim(),
      left: box.left - list.left,
      right: list.right - box.right,
      overrun: Math.max(0, box.right - document.documentElement.clientWidth),
    };
  })()`);
  /** A tile reads as a tile: its fill stands off the ground with no rule line, or, where the fill blends into the ground, a full edge at 3:1 draws it. */
  const tileVerdict = (t: Tile) => {
    const ground = rgbOf(t.ground || "#000");
    const fill = over(rgbOf(t.bg), ground);
    const blends = [0, 1, 2].every((i) => Math.abs(fill[i] - ground[i]) <= 2);
    const edgeRatio = ratio(over(rgbOf(t.edge), ground), ground);
    const edgeOk = blends ? Math.min(...t.borders) >= 1 && edgeRatio >= 3 : t.borders.every((b) => b === 0);
    const ok = t.radius === "18px" && t.bg === asRgb(t.surface || "#000") && edgeOk && Math.abs(t.left - 12) <= 0.5 && Math.abs(t.right - 12) <= 0.5 && t.overrun === 0;
    const text = `tile radius ${t.radius}, fill ${t.bg} vs --surface ${t.surface} on --bg ${t.ground}${blends ? " (fill blends into the ground)" : ""}, border ${t.borders.join("/")} px ${t.edge} at ${edgeRatio.toFixed(2)}:1, inset ${t.left.toFixed(1)}/${t.right.toFixed(1)} px${t.overrun ? `, ${t.overrun} px past the screen` : ""}`;
    return { ok, text };
  };

  await site.evaluate(`location.hash = "#/songs"`);
  await until(`!!document.querySelector(".song-list a.song-row") && !!document.querySelector(".search-box")`, "My Songs rows and search");
  for (const [width, height] of VIEWPORTS) {
    await viewport(width, height);
    for (const theme of THEMES) {
      await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
      await settle();
      const tile = tileVerdict(await tileOf(".song-list a.song-row"));
      const got = await site.evaluate<{ search: { radius: number; height: number }; app: string; wash: string }>(`(() => {
        const search = document.querySelector(".search-box");
        return {
          search: { radius: parseFloat(getComputedStyle(search).borderTopLeftRadius), height: search.getBoundingClientRect().height },
          app: getComputedStyle(document.querySelector(".app")).backgroundImage,
          wash: getComputedStyle(document.documentElement).getPropertyValue("--bg-wash").trim(),
        };
      })()`);
      const panel = sheetShape[`${width} ${theme}`];
      const edgeColour = asRgb(panel.border || "#000");
      const panelOk = panel.radius === "24px 24px" && panel.edge.includes(edgeColour);
      const pillOk = got.search.radius >= got.search.height / 2 && got.search.height >= 44;
      const washOk = got.wash === "none" ? got.app === "none" : /gradient\(/.test(got.app);
      check(
        panelOk && tile.ok && pillOk && washOk,
        `R12 ${theme} @${width}px: River shapes (panel ${panel.radius}, edge ${panel.edge.includes(edgeColour) ? edgeColour : `missing ${edgeColour} in ${panel.edge}`}; My Songs ${tile.text}; search radius ${got.search.radius} at ${got.search.height} px tall; page ${got.app === "none" ? "solid" : "washed"}, --bg-wash ${got.wash})`,
      );
    }
  }
  await site.evaluate(`location.hash = "#/setlists"`);
  await until(`!!document.querySelector(".setlists a.song-row")`, "Setlists rows");
  for (const [width, height] of VIEWPORTS) {
    await viewport(width, height);
    for (const theme of THEMES) {
      await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
      await settle();
      const tile = tileVerdict(await tileOf(".setlists a.song-row"));
      check(tile.ok, `R12 ${theme} @${width}px: a Setlists song row is a River tile (${tile.text})`);
    }
  }

  // R15 (judge round 3): the tile rule reaches every `.song-row`, not only the first My Songs and Setlists row, and a
  // row can sit on a painted box rather than the page. Every visible row is read against the backdrop it really sits
  // on: the opaque `.app` ground with each painted ancestor composited over it. A row with a fill is a tile: its fill
  // stands off that backdrop, or a full edge on all four sides at 3:1 draws it. A row with no fill is a divided row:
  // it sits in a box that reads apart from what is under it, and every row but the last carries a bottom rule that
  // shows on the box. Contexts the page holds without an account (My Songs, search groups, Setlists) are the app's own
  // rows; the song-search results box, the bands tab and a setlist's missing-song row need an account or a broken
  // setlist, so they are probes copied from the markup in src/song-search.tsx, src/bands.tsx and src/library-lists.tsx.
  type Edge = { borders: number[]; edges: string[] };
  type Row = Edge & { where: string; tag: string; probe: boolean; last: boolean; bg: string; layers: string[]; box: (Edge & { name: string }) | null };
  const rowsOnPage = () => site.evaluate<Row[]>(`(() => {
    const alpha = (c) => { const m = /rgba?\\(([^)]+)\\)/.exec(c); if (!m) return 0; const p = m[1].split(/[\\s,/]+/).filter(Boolean); return p.length > 3 ? Number(p[3]) : 1; };
    const edgeOf = (s) => ({ borders: [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(parseFloat), edges: [s.borderTopColor, s.borderRightColor, s.borderBottomColor, s.borderLeftColor] });
    const name = (el) => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className.trim() ? "." + el.className.trim().split(/\\s+/).join(".") : "");
    return [...document.querySelectorAll(".app .song-row")].filter((el) => el.getClientRects().length).map((el) => {
      const app = el.closest(".app");
      const layers = [];
      let box = null;
      for (let p = el.parentElement; p && p !== app; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (alpha(ps.backgroundColor) === 0) continue;
        layers.unshift(ps.backgroundColor);
        if (!box) box = { name: name(p), ...edgeOf(ps) };
      }
      layers.unshift(getComputedStyle(app).backgroundColor);
      const li = el.closest("li");
      const items = li ? [...li.parentElement.children] : [];
      const where = el.closest(".song-search-results") ? "search results" : el.closest(".bands-tab") ? "bands tab" : el.closest(".search-group") ? "search group" : el.closest(".setlist") ? (el.tagName === "DIV" ? "setlist missing" : "setlist") : el.closest(".song-list") ? "My Songs" : "other";
      return { where, tag: el.tagName.toLowerCase(), probe: !!el.closest("[data-river-probe]"), last: !li || li === items[items.length - 1], bg: getComputedStyle(el).backgroundColor, layers, box, ...edgeOf(getComputedStyle(el)) };
    });
  })()`);
  const fold = (layers: string[]) => layers.reduce((under, layer) => over(rgbOf(layer), under), [0, 0, 0, 1]);
  const standsOff = (a: number[], b: number[]) => [0, 1, 2].some((i) => Math.abs(a[i] - b[i]) > 2);
  const fullEdge = (e: Edge, ground: number[]) => e.borders.every((b) => b >= 1) && e.edges.every((c) => ratio(over(rgbOf(c), ground), ground) >= 3);
  const rowVerdict = (r: Row) => {
    const backdrop = fold(r.layers);
    if (rgbOf(r.bg)[3] > 0) {
      const fill = over(rgbOf(r.bg), backdrop);
      const ok = standsOff(fill, backdrop) || fullEdge(r, backdrop);
      return { ok, text: `${r.where} ${r.tag}${r.last ? " (last)" : ""}: tile ${asRgb(r.bg)} on ${asRgb(`rgb(${backdrop.slice(0, 3).map(Math.round).join(", ")})`)}${r.box ? ` (${r.box.name})` : " (page)"}, border ${r.borders.join("/")}` };
    }
    if (!r.box) return { ok: false, text: `${r.where} ${r.tag}: a bare row with no fill on the page ground` };
    const boxGround = fold(r.layers.slice(0, -1));
    const boxApart = standsOff(backdrop, boxGround) || fullEdge(r.box, boxGround);
    const rule = r.borders[2] >= 1 && standsOff(over(rgbOf(r.edges[2]), backdrop), backdrop);
    return { ok: boxApart && (r.last || rule), text: `${r.where} ${r.tag}${r.last ? " (last)" : ""}: divided row in ${r.box.name} ${boxApart ? "that reads apart" : "that blends into the page"}, bottom rule ${r.borders[2]} px ${r.edges[2]}${r.last || rule ? "" : " that does not show"}` };
  };
  const probeRow = (title: string, artist: string, tag = "button") => `<li><${tag} ${tag === "a" ? 'href="#/songs"' : 'type="button"'} class="song-row"><span class="song-title">${title}</span><span class="song-artist">${artist}</span></${tag}></li>`;
  const sweep = async (page: string, want: string[]) => {
    for (const [width, height] of VIEWPORTS) {
      await viewport(width, height);
      for (const theme of THEMES) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle();
        const verdicts = (await rowsOnPage()).map((r) => ({ ...rowVerdict(r), where: r.where }));
        const bad = verdicts.filter((v) => !v.ok);
        const counts = want.map((where) => `${where} ${verdicts.filter((v) => v.where === where).length}`);
        const missing = want.filter((where) => !verdicts.some((v) => v.where === where));
        check(
          bad.length === 0 && missing.length === 0,
          `R15 ${theme} @${width}px, ${page}: every song row reads apart from its backdrop (${counts.join(", ")} rows${missing.length ? `; no rows for ${missing.join(", ")}` : ""}${bad.length ? `; ${bad.length} run together: ${bad.slice(0, 4).map((v) => v.text).join("; ")}` : `; e.g. ${[...new Set(want)].map((where) => verdicts.find((v) => v.where === where)?.text).filter(Boolean).join("; ")}`})`,
        );
      }
    }
  };
  await site.evaluate(`(() => {
    const setlists = document.querySelector(".setlists");
    const probe = document.createElement("section");
    probe.className = "setlist";
    probe.dataset.riverProbe = "";
    probe.innerHTML = '<ol><li><div class="song-row setlist-row"><span class="setlist-num">1</span><span class="song-artist">Missing from this library</span></div></li></ol>';
    setlists.append(probe);
  })()`);
  await sweep("Setlists with a missing song", ["setlist", "setlist missing"]);
  await site.evaluate(`document.querySelectorAll("[data-river-probe]").forEach((el) => el.remove())`);

  await site.evaluate(`location.hash = "#/songs"`);
  await until(`!!document.querySelector(".song-list a.song-row")`, "My Songs rows");
  await site.evaluate(`(() => {
    const list = document.querySelector(".song-list");
    const results = document.createElement("section");
    results.className = "song-search";
    results.dataset.riverProbe = "";
    results.innerHTML = '<ul class="song-search-results" aria-label="Songs found">' + ${js(["Blue Water", "Night Train", "Open Road"].map((title, i) => `<li><button type="button" class="song-row song-search-row"><span class="song-title">${title}</span><span class="song-artist">Artist ${i + 1}</span><span class="song-meta">199${i} · 3:3${i}</span></button></li>`).join(""))} + '</ul>';
    const bands = document.createElement("div");
    bands.className = "bands-tab";
    bands.dataset.riverProbe = "";
    bands.innerHTML = '<ul class="song-list">' + ${js(probeRow("The Tuesday Band", "Admin · 3 members") + probeRow("Church Team", "5 members"))} + '</ul>';
    list.parentElement.append(results, bands);
  })()`);
  await sweep("My Songs, song-search results and the bands tab", ["My Songs", "search results", "bands tab"]);
  await site.evaluate(`document.querySelectorAll("[data-river-probe]").forEach((el) => el.remove())`);

  const typeSearch = (text: string) => site.evaluate(`(() => {
    const input = document.querySelector('input.search-box[aria-label="Search songs"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${js(text)});
    input.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await typeSearch("a");
  await until(`document.querySelectorAll(".search-group .song-row").length > 1`, "search groups with rows");
  await sweep("My Songs searching", ["search group"]);
  await typeSearch("");
  await until(`!!document.querySelector(".song-list a.song-row") && !document.querySelector(".search-group")`, "My Songs back from search");

  // R14: a column of screen pixels at x = 3 against the same column with everything inside .app hidden, so only the
  // page's own backdrop paints. Chrome writes the shot; the page's canvas decodes it.
  const column = async (height: number) => {
    const shot = await site.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: 8, height, scale: 1 } });
    return site.evaluate<number[][]>(`(async () => {
      const img = new Image();
      img.src = "data:image/png;base64,${shot.data}";
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const g = canvas.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      const d = g.getImageData(3, 0, 1, img.height).data;
      return Array.from({ length: img.height }, (_, y) => [d[y * 4], d[y * 4 + 1], d[y * 4 + 2]]);
    })()`);
  };
  const seam = async (height: number) => {
    await site.evaluate(`(() => { const s = document.createElement("style"); s.id = "river-bare"; s.textContent = ".app * { visibility: hidden !important; }"; document.head.append(s); })()`);
    await settle(50);
    const bare = await column(height);
    await site.evaluate(`document.getElementById("river-bare").remove()`);
    await settle(50);
    const shown = await column(height);
    let worst = { y: -1, gap: 0, bare: [0, 0, 0], shown: [0, 0, 0] };
    shown.forEach((px, y) => {
      const gap = Math.max(...px.map((c, i) => Math.abs(c - bare[y][i])));
      if (gap > worst.gap) worst = { y, gap, bare: bare[y], shown: px };
    });
    return worst;
  };
  for (const [page, hash, ready] of [["My Songs", "#/songs", ".song-list a.song-row"], ["the song page", `#/song/${songId}`, ".sheet"]] as const) {
    await site.evaluate(`location.hash = ${js(hash)}`);
    await until(`!!document.querySelector(${js(ready)})`, page);
    for (const [width, height] of VIEWPORTS) {
      await viewport(width, height);
      for (const theme of THEMES) {
        await site.evaluate(`document.documentElement.dataset.theme = ${js(theme)}`);
        await settle();
        const bar = await site.evaluate<number>(`Math.round(document.querySelector(".song-chrome-bar")?.getBoundingClientRect().bottom ?? -1)`);
        const w = await seam(height);
        check(
          w.gap <= 2,
          `R14 ${theme} @${width}px, ${page}: the screen at x = 3 shows the page's backdrop top to bottom (chrome bar ends at y=${bar}; ${w.gap ? `largest step from the bare backdrop ${w.gap} at y=${w.y}: rgb(${w.shown.join(", ")}) over rgb(${w.bare.join(", ")})` : "every pixel equal"})`,
        );
      }
    }
  }
} finally {
  await site.close();
}

if (failures) {
  console.error(`${failures} River theme check(s) failed`);
  process.exit(1);
}
console.log("check:theme-river passed: River colours in stage and day, the three accessibility themes unchanged, the dark Stage panel, theme-color equals --bg, switching is stable, colour floors hold, gradient labels readable, steppers 44 px or more, no gradient in the accessibility themes, River shapes in all five at six widths, every song row reads apart from its backdrop, no seam over the wash");
