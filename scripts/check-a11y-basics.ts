import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { startApi } from "./api-session.ts";
import { appPage, PASSWORD_PEPPER, passwordPlayer, settle } from "./app-page.ts";
import { openSite } from "./chrome.ts";

/**
 * Screen-reader basics (VET3 V3-21, V3-22, V3-23). Real headless Chrome (`CHROME`) against the built app and a local Worker.
 *
 * - The band page's `.band-tabs[role=tablist]` holds its tabs directly: each `[role=tab]` is the button the player taps,
 *   with `aria-selected`, its label as its first text node and, on Chat, the unread `.chat-badge` after that label.
 *   Nothing interactive sits inside a tab.
 * - The tabs keep their look: weight 700, 15 px, no fill, dim text with a 3 px transparent marker, or full text with a
 *   3 px `--accent-text` marker when selected; the marker is the bottom border under 768 px and the left border from 768 px.
 *   Declared styles only, never pixel heights or widths, since laptop and CI fonts differ. In High contrast the theme
 *   boxes every button (base.css) with a 2 px border on all four sides; the tab keeps that box, and the selected tab's
 *   3 px marker is drawn outside it, where the old inner button and its wrapper drew them.
 * - Every route has exactly one main landmark.
 * - The song editor's Title and Artist take at most 200 characters and its chart at most 12000, typed or pasted, by
 *   any of the paste paths, and after Use it as pasted (worker/room-library.ts MAX_SONG_CHARS and the title limit).
 *
 * `CASE=<regex>` runs only the cases whose name matches. `SHOTS=<dir>` saves the tabs at each width and theme.
 * `A11Y_TAB_RECTS=<file>` writes each tab's box and label box per width and theme, to compare two builds.
 */

const root = fileURLToPath(new URL("..", import.meta.url));
const js = (value: unknown) => JSON.stringify(value);
const newId = () => crypto.randomUUID().replace(/-/g, "");
const shots = process.env.SHOTS;
const rectsFile = process.env.A11Y_TAB_RECTS;
const only = process.env.CASE ? new RegExp(process.env.CASE) : null;
if (shots) mkdirSync(shots, { recursive: true });

const WIDTHS = [360, 390, 768, 1024, 1280];
const THEMES = { light: "day", dark: "stage" } as const;
const TRANSPARENT = "rgba(0, 0, 0, 0)";
const TITLE_MAX = 200;
const CHART_MAX = 12000;
const SECTIONS = ["Songs", "Chat", "Gigs", "Members"];

const GUITAR_TAB = [
  "e|---3---2---0---|",
  "B|---0---3---1---|",
  "G|---0---2---0---|",
  "D|---0---0---2---|",
  "A|---2-------3---|",
  "E|---3-----------|",
];
/** A web copy readPaste cleans (header facts and a tab left out), so Use it as pasted shows, 13000 characters long. */
const LONG_PASTE = (() => {
  const lines = [
    "Long Road Home Chords by The Made Up Band",
    "Difficulty: novice",
    "Tuning: E A D G B E",
    "Key: G",
    "Tempo: 120 bpm",
    "",
    "[Intro]",
    ...GUITAR_TAB,
    "",
  ];
  for (let verse = 1; lines.join("\n").length < 13500; verse += 1) {
    lines.push(
      `[Verse ${verse}]`,
      "G           C",
      `Paper boats on the river, verse ${verse}`,
      "Em          D",
      "Rain on the window pane all night",
      "",
    );
  }
  return lines.join("\n").slice(0, 13000);
})();
assert.equal(LONG_PASTE.length, 13000, "the long paste is 13000 characters");

let failed = 0;
async function check(name: string, run: () => Promise<void>) {
  if (only && !only.test(name)) return;
  try {
    await run();
    console.log(`ok   ${name}`);
  } catch (error) {
    failed += 1;
    console.log(`FAIL ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

let apiBase = "";
const site = await openSite(root, "check-a11y-basics", () => apiBase);
const origin = site.origin.replace("127.0.0.1", "localhost");
const { worker, base } = await startApi({ APP_ORIGIN: origin, RP_ID: "localhost", PASSWORD_PEPPER });
apiBase = base;
const rects: Record<string, unknown> = {};

try {
  const app = await appPage(site);
  /** Lookups the editor makes outside the app answer "nothing found", so no request leaves this machine. */
  await site.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const realFetch = window.fetch.bind(window);
      window.fetch = (input, init = {}) => {
        const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (new URL(href, location.href).origin === location.origin) return realFetch(input, init);
        return Promise.resolve(new Response(JSON.stringify({ created: "2026-12-15T00:00:00.000Z", count: 0, offset: 0, recordings: [], results: [] }), { status: 200, headers: { "content-type": "application/json" } }));
      };
    })();`,
  });
  type Reply = { status: number; body: Record<string, unknown> };
  const appCalls = (path: string, body: object) =>
    site.evaluate<Reply>(
      `fetch(${js(path)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${js(js(body))} }).then(async (r) => ({ status: r.status, body: await r.json() }))`,
    );
  const until = (expression: string, what: string, ms = 10000) => app.until(expression, what, ms);
  const screen = async (width: number) => {
    await site.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 1024 });
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };
  const theme = async (name: string) => {
    await site.evaluate(`document.documentElement.dataset.theme = ${js(name)}`);
    await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
  };

  // --- One main landmark, signed out first. ---
  const mains = () => site.evaluate<number>(`document.querySelectorAll("main, [role=main]").length`);
  const mainCounts: { route: string; count: number }[] = [];
  const visit = async (hash: string, ready: string, what: string) => {
    await site.evaluate(`location.hash = ${js(hash)}`);
    await until(ready, what, 15000);
    await settle(300);
    mainCounts.push({ route: hash, count: await mains() });
  };

  await site.send("Page.navigate", { url: `${origin}/#/songs` });
  // Re-pin (signin-wall-on): signed out, a new phone is on the sign-in wall on every route, so the signed-out landmark count is the wall's.
  const WALL = `document.querySelector(".account-sheet[data-step]")?.dataset.step === "start" && !document.querySelector(".shell-header")`;
  await until(WALL, "the sign-in wall on a new phone", 15000);
  await visit("#/songs", WALL, "My Songs, signed out (the sign-in wall)");
  await visit("#/bands", WALL, "Bands, signed out (the sign-in wall)");

  const terry = await passwordPlayer(base, origin, "Terry Bass", "terrybass");
  const bandId = (await terry.call("/api/bands/create", { name: "The Porch Lights" })).body.bandId as string;
  const code = (await terry.call("/api/codes", { kind: "band", bandId })).body.code as string;

  await app.signUp("Sam Rivera");
  assert.equal((await appCalls("/api/bands/join", { code })).status, 200, "Sam joins The Porch Lights");

  const page = `document.querySelector(${js(`.band-page[data-band="${bandId}"]`)})`;
  const onPage = () =>
    until(
      `${page}?.dataset.view === "band" && !${page}.textContent.includes("Loading") && !!${page}.querySelector(".band-tabs")`,
      "the band page",
      15000,
    );
  const openSection = async (name: string) => {
    const tapped = await site.evaluate<boolean>(
      `(() => { const tab = [...(${page}?.querySelectorAll(".band-tabs [role=tab]") ?? [])].find((t) => t.textContent.trim().startsWith(${js(name)})); const target = tab?.tagName === "BUTTON" ? tab : tab?.querySelector("button"); target?.click(); return !!target; })()`,
    );
    assert.ok(tapped, `a ${name} tab to tap`);
    await until(
      `(${page}?.querySelector(".band-tabs [aria-selected=true]")?.textContent ?? "").trim().startsWith(${js(name)})`,
      `the ${name} section`,
    );
  };
  const openBand = async (section = "songs") => {
    await site.evaluate(`location.hash = ${js(`#/band/${bandId}?s=${section}`)}`);
    await onPage();
  };

  type TabDom = {
    tag: string;
    role: string | null;
    type: string | null;
    selected: string | null;
    label: string | null;
    inner: string[];
    badge: { text: string; last: boolean } | null;
  };
  const tabDom = () =>
    site.evaluate<{ list: boolean; children: { tag: string; role: string | null }[]; tabs: TabDom[] } | null>(`(() => {
      const list = ${page}?.querySelector(".band-tabs");
      if (!list) return null;
      const label = (t) => (t.firstChild && t.firstChild.nodeType === Node.TEXT_NODE ? t.firstChild.textContent.trim() : null);
      return {
        list: list.getAttribute("role") === "tablist",
        children: [...list.children].map((c) => ({ tag: c.tagName, role: c.getAttribute("role") })),
        tabs: [...list.querySelectorAll("[role=tab]")].map((t) => {
          const badge = t.querySelector(".chat-badge");
          return {
            tag: t.tagName,
            role: t.getAttribute("role"),
            type: t.getAttribute("type"),
            selected: t.getAttribute("aria-selected"),
            label: label(t),
            inner: [...t.querySelectorAll("button, a[href], input, select, textarea, [tabindex], [role=button], [role=tab], [role=link], [contenteditable=true]")].map((e) => e.tagName.toLowerCase() + (e.getAttribute("role") ? "[" + e.getAttribute("role") + "]" : "")),
            badge: badge ? { text: badge.textContent.trim(), last: t.lastChild === badge && t.firstChild?.nodeType === Node.TEXT_NODE } : null,
          };
        }),
      };
    })()`);
  const assertTabDom = (dom: Awaited<ReturnType<typeof tabDom>>, selected: string, where: string) => {
    assert.ok(dom, `${where}: the band tabs are on the page`);
    assert.ok(dom.list, `${where}: .band-tabs is the tablist`);
    assert.deepEqual(
      dom.children,
      SECTIONS.map(() => ({ tag: "BUTTON", role: "tab" })),
      `${where}: the tablist holds the tab buttons directly`,
    );
    for (const tab of dom.tabs) {
      assert.equal(tab.tag, "BUTTON", `${where}: [role=tab] ${js(tab.label)} is a button, not a ${tab.tag.toLowerCase()}`);
      assert.equal(tab.type, "button", `${where}: tab ${js(tab.label)} is type=button`);
      assert.deepEqual(tab.inner, [], `${where}: nothing interactive inside tab ${js(tab.label)}`);
      assert.ok(tab.selected === "true" || tab.selected === "false", `${where}: tab ${js(tab.label)} says aria-selected (${js(tab.selected)})`);
    }
    assert.deepEqual(
      dom.tabs.map((tab) => tab.label),
      SECTIONS,
      `${where}: each tab's label is its first text node`,
    );
    const on = dom.tabs.filter((tab) => tab.selected === "true");
    assert.equal(on.length, 1, `${where}: exactly one tab is aria-selected=true (${js(on.map((tab) => tab.label))})`);
    assert.equal(on[0].label, selected, `${where}: the selected tab is ${selected}`);
  };

  await check(
    "band tabs DOM: every [role=tab] is a button the tablist holds directly, nothing interactive inside a tab, exactly one aria-selected=true, in every section",
    async () => {
      await screen(390);
      await openBand();
      assertTabDom(await tabDom(), "Songs", "Songs open");
      for (const name of ["Members", "Gigs", "Chat", "Songs"]) {
        await openSection(name);
        assertTabDom(await tabDom(), name, `${name} open`);
      }
    },
  );

  /** In the page: each tab's computed look, with the theme tokens it should resolve to. */
  type TabStyle = {
    tag: string;
    label: string;
    selected: boolean;
    weight: string;
    size: string;
    background: string;
    color: string;
    bottom: string[];
    left: string[];
    top: string[];
    right: string[];
    shadow: string;
    width: number;
  };
  const tabStyles = () =>
    site.evaluate<{ dim: string; text: string; accent: string; box: string[] | null; tabs: TabStyle[] }>(`(() => {
      const probe = document.createElement("span");
      document.body.append(probe);
      const token = (name) => { probe.style.color = "var(" + name + ")"; return getComputedStyle(probe).color; };
      const out = { dim: token("--text-dim"), text: token("--text"), accent: token("--accent-text") };
      probe.style.border = "var(--control-border)";
      const pb = getComputedStyle(probe);
      out.box = pb.borderTopStyle === "solid" ? [pb.borderTopWidth, pb.borderTopStyle, pb.borderTopColor] : null;
      probe.remove();
      out.tabs = [...${page}.querySelectorAll(".band-tabs [role=tab]")].map((t) => {
        const s = getComputedStyle(t);
        return {
          tag: t.tagName, label: t.textContent.trim(), selected: t.getAttribute("aria-selected") === "true",
          weight: s.fontWeight, size: s.fontSize, background: s.backgroundColor, color: s.color,
          bottom: [s.borderBottomWidth, s.borderBottomStyle, s.borderBottomColor],
          left: [s.borderLeftWidth, s.borderLeftStyle, s.borderLeftColor],
          top: [s.borderTopWidth, s.borderTopStyle, s.borderTopColor], right: [s.borderRightWidth, s.borderRightStyle, s.borderRightColor], shadow: s.boxShadow,
          width: t.getBoundingClientRect().width,
        };
      });
      return out;
    })()`);
  /** In the page: each tab's box and its label's box, to compare two builds on one machine (A11Y_TAB_RECTS). */
  type Box = { x: number; y: number; w: number; h: number };
  const tabBoxes = () =>
    site.evaluate<{ list: Box; tabs: { label: string; box: Box; text: Box; badge: Box | null }[] }>(`(() => {
      const r = (b) => ({ x: Math.round(b.left * 100) / 100, y: Math.round(b.top * 100) / 100, w: Math.round(b.width * 100) / 100, h: Math.round(b.height * 100) / 100 });
      const list = ${page}.querySelector(".band-tabs");
      return { list: r(list.getBoundingClientRect()), tabs: [...list.querySelectorAll("[role=tab]")].map((t) => {
        const walker = document.createTreeWalker(t, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
        const text = walker.nextNode();
        const range = document.createRange();
        range.selectNodeContents(text);
        const badge = t.querySelector(".chat-badge");
        return { label: text.textContent.trim(), box: r(t.getBoundingClientRect()), text: r(range.getBoundingClientRect()), badge: badge ? r(badge.getBoundingClientRect()) : null };
      }) };
    })()`);
  const shoot = async (name: string) => {
    if (!shots) return;
    const box = await site.evaluate<{ x: number; y: number; width: number; height: number }>(
      `(() => { const b = ${page}.querySelector(".band-tabs").getBoundingClientRect(); return { x: Math.max(0, b.left - 8), y: Math.max(0, b.top - 8), width: b.width + 16, height: b.height + 16 }; })()`,
    );
    const shot = await site.send("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } });
    writeFileSync(`${shots}/${name}.png`, Buffer.from(shot.data, "base64"));
  };

  /** Each width and theme pair whose tabs do not keep the band tabs' look; `contrast` wants the theme's 2 px control box on all four sides and the marker drawn outside it. */
  const tabLookProblems = async (themes: Record<string, string>, contrast: boolean) => {
    await openBand();
    await site.evaluate(`document.activeElement?.blur()`);
    const was = await site.evaluate<string | undefined>(`document.documentElement.dataset.theme`);
    const problems: string[] = [];
    try {
      for (const width of WIDTHS) {
        await screen(width);
        for (const [look, name] of Object.entries(themes)) {
          await theme(name);
          const where = `${width} px ${look}`;
          rects[`${width}-${look}`] = await tabBoxes();
          await shoot(`tabs-${width}-${look}`);
          const seen = await tabStyles();
          try {
            if (contrast)
              assert.ok(
                seen.box && parseFloat(seen.box[0]) >= 2,
                `${where}: --control-border draws a 2 px box in this theme, so the box test means something`,
              );
            else assert.notEqual(seen.dim, seen.text, `${where}: --text-dim and --text differ, so the colour test means something`);
            assert.equal(seen.tabs.length, SECTIONS.length, `${where}: four tabs`);
            assert.equal(seen.tabs.filter((tab) => tab.selected).length, 1, `${where}: one tab selected`);
            for (const tab of seen.tabs) {
              const at = `${where}, ${tab.label}${tab.selected ? " (selected)" : ""}`;
              assert.equal(tab.tag, "BUTTON", `${at}: the tab is a button`);
              assert.deepEqual([tab.weight, tab.size, tab.background], ["700", "15px", TRANSPARENT], `${at}: weight 700, 15 px, no fill`);
              assert.equal(tab.color, tab.selected ? seen.text : seen.dim, `${at}: text colour is ${tab.selected ? "--text" : "--text-dim"}`);
              if (contrast) {
                const sides = { top: tab.top, right: tab.right, bottom: tab.bottom, left: tab.left };
                for (const [side, border] of Object.entries(sides))
                  assert.deepEqual(
                    border,
                    seen.box,
                    `${at}: the --control-border box on the ${side}, as every High contrast button has (check:ux-theme-sweep)`,
                  );
                const marker = width < 768 ? "0px 3px 0px 0px" : "-3px 0px 0px 0px";
                assert.equal(
                  tab.shadow,
                  tab.selected ? `${seen.accent} ${marker}` : "none",
                  `${at}: ${tab.selected ? "a 3 px --accent-text marker outside the box" : "no marker"} on the ${width < 768 ? "bottom" : "left"}`,
                );
              } else {
                const [marker, other] = width < 768 ? [tab.bottom, tab.left] : [tab.left, tab.bottom];
                assert.deepEqual(
                  marker,
                  ["3px", "solid", tab.selected ? seen.accent : TRANSPARENT],
                  `${at}: a 3 px ${tab.selected ? "--accent-text" : "transparent"} marker on the ${width < 768 ? "bottom" : "left"}`,
                );
                assert.equal(other[0], "0px", `${at}: no ${width < 768 ? "left" : "bottom"} border`);
              }
            }
            if (width < 768) {
              const widths = seen.tabs.map((tab) => tab.width);
              assert.ok(Math.max(...widths) - Math.min(...widths) < 0.5, `${where}: every tab has the same width (${js(widths)})`);
            }
          } catch (error) {
            problems.push(error instanceof Error ? error.message.split("\n")[0] : String(error));
          }
        }
      }
    } finally {
      await site.evaluate(was ? `document.documentElement.dataset.theme = ${js(was)}` : `delete document.documentElement.dataset.theme`);
      await screen(390);
    }
    return problems;
  };

  await check(
    "tab styles: at 360, 390, 768, 1024 and 1280 px, light and dark, each [role=tab] button is weight 700, 15 px, no fill; dim with a 3 px transparent marker, or full text with a 3 px --accent-text marker when selected, on the bottom under 768 px and the left from 768 px, the other side 0; equal widths on phones",
    async () => {
      const problems = await tabLookProblems(THEMES, false);
      assert.deepEqual(problems, [], `${problems.length} of ${WIDTHS.length * 2} width and theme pairs look wrong`);
    },
  );

  await check(
    "tab styles (high contrast): at 360, 390, 768, 1024 and 1280 px in High contrast, each [role=tab] button has the theme's 2 px --control-border box on all four sides, and the selected tab a 3 px --accent-text marker outside it (bottom under 768 px, left from 768 px), as the old inner button and its wrapper drew them",
    async () => {
      const problems = await tabLookProblems({ contrast: "contrast" }, true);
      assert.deepEqual(problems, [], `${problems.length} of ${WIDTHS.length} widths look wrong`);
    },
  );

  await check(
    "band tabs DOM (unread badge): the Chat badge sits inside the Chat tab button after its label, and nothing interactive is inside any tab",
    async () => {
      await openBand("chat");
      await site.evaluate(`location.hash = "#/songs"`);
      await until(`!!document.querySelector(".song-list")`, "My Songs");
      await settle(500);
      assert.equal(
        (await terry.call("/api/chat/send", { roomId: bandId, msgId: newId(), text: "Soundcheck at six" })).status,
        200,
        "Terry posts in the band chat",
      );
      await openBand();
      await until(`!!${page}.querySelector(".band-tabs .chat-badge")`, "the unread badge", 15000);
      const misplaced: string[] = [];
      for (const width of [360, 768, 1280]) {
        await screen(width);
        const boxes = (rects[`${width}-badge`] = await tabBoxes());
        await shoot(`tabs-${width}-badge`);
        const chat = boxes.tabs.find((tab) => tab.label === "Chat");
        if (!chat?.badge) {
          misplaced.push(`${width} px: no badge on Chat`);
          continue;
        }
        const { box, text, badge } = chat;
        const right = box.x + box.w - (badge.x + badge.w);
        if (Math.abs(right) > 0.5) misplaced.push(`${width} px: the badge ends ${right.toFixed(2)} px short of the tab's right edge`);
        if (width < 768) {
          const widths = boxes.tabs.map((tab) => tab.box.w);
          if (Math.max(...widths) - Math.min(...widths) >= 0.5) misplaced.push(`${width} px: the tabs differ in width (${js(widths)})`);
          const off = text.x + text.w / 2 - (box.x + 4 + badge.x - 8) / 2;
          if (Math.abs(off) > 0.5) misplaced.push(`${width} px: the label is ${off.toFixed(2)} px off the centre of the room left of the badge`);
        } else if (Math.abs(text.x - (box.x + 15)) > 0.5)
          misplaced.push(`${width} px: the label starts at ${(text.x - box.x).toFixed(2)} px, not 15 px, into the tab`);
      }
      assert.deepEqual(misplaced, [], "the Chat badge sits flush at the tab's right edge and the label keeps its place, as the old wrapper put them");
      await screen(390);
      const dom = await tabDom();
      assertTabDom(dom, "Songs", "with a badge");
      const chat = dom!.tabs.find((tab) => tab.label === "Chat");
      assert.deepEqual(chat?.badge, { text: "1", last: true }, "the Chat tab button holds its label, then the badge");
      assert.deepEqual(
        dom!.tabs.filter((tab) => tab.badge).map((tab) => tab.label),
        ["Chat"],
        "only Chat carries a badge",
      );
    },
  );

  await check("one main: exactly one main landmark on every route, signed out and signed in", async () => {
    await visit("#/songs", `!!document.querySelector(".song-list")`, "My Songs");
    await visit("#/setlists", `location.hash === "#/setlists"`, "Setlists");
    await visit("#/bands", `!!document.querySelector(".bands-tab")`, "Bands");
    await visit(`#/band/${bandId}`, `${page}?.dataset.view === "band"`, "the band page");
    for (const section of ["chat", "gigs", "members"])
      await visit(
        `#/band/${bandId}?s=${section}`,
        `(${page}?.querySelector(".band-tabs [aria-selected=true]")?.textContent ?? "").trim().toLowerCase().startsWith(${js(section)})`,
        `the band's ${section}`,
      );
    await visit(`#/band/${bandId}/song/nope`, `location.hash.includes("/song/nope")`, "a band song this phone lacks");
    await visit("#/song/1", `!!document.querySelector(".sheet .sheet-name")`, "a built-in song");
    await visit("#/settings", `!!document.querySelector(".settings")`, "Settings");
    await visit("#/messages", `location.hash === "#/messages"`, "Messages");
    await visit("#/nowhere-at-all", `location.hash === "#/nowhere-at-all"`, "an unknown route");
    await site.evaluate(`location.hash = "#/songs"`);
    const wrong = mainCounts.filter((entry) => entry.count !== 1);
    assert.deepEqual(wrong, [], `every route has one main landmark (${mainCounts.length} routes looked at)`);
    assert.equal(
      await site.evaluate<boolean>(`document.querySelector("[role=main]")?.matches("div.app") ?? false`),
      true,
      "the landmark is the app root, div.app",
    );
  });

  // --- The song editor's limits. ---
  const editor = `document.querySelector(".song-editor[role=dialog]")`;
  const field = (label: string) => `[...(${editor}?.querySelectorAll("label") ?? [])].find((l) => l.textContent.trim() === ${js(label)})?.control`;
  const value = (label: string) => site.evaluate<string>(`${field(label)}?.value ?? ""`);
  const fill = async (label: string, text: string) => {
    const done = await site.evaluate<boolean>(`(() => {
      const el = ${field(label)};
      if (!el) return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, ${js(text)});
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    })()`);
    assert.ok(done, `a ${label} field in the editor`);
    await settle(200);
  };
  const tap = async (scope: string, text: string) => {
    const tapped = await site.evaluate<boolean>(
      `(() => { const el = [...(${scope}?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === ${js(text)} && !b.disabled); el?.click(); return !!el; })()`,
    );
    assert.ok(tapped, `a ${text} button to tap`);
    await settle(300);
  };
  const hasButton = (text: string) =>
    site.evaluate<boolean>(`[...(${editor}?.querySelectorAll("button") ?? [])].some((b) => b.textContent.trim() === ${js(text)})`);
  const clipboard = (text: string) =>
    site.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: { readText: () => Promise.resolve(${js(text)}) } })`);
  /** Closes the editor, throwing its change away, so the next case starts with none. */
  const clean = async () => {
    if (!(await site.evaluate<boolean>(`!!${editor}`))) return;
    await tap(editor, "Cancel");
    const ask = `${editor}?.querySelector(".song-editor-ask")`;
    if (await site.evaluate<boolean>(`!!${ask}`)) {
      const discard = await site.evaluate<string>(
        `[...${ask}.querySelectorAll("button")].map((b) => b.textContent.trim()).find((t) => t.startsWith("Discard")) ?? ""`,
      );
      await tap(ask, discard);
    }
    await until(`!${editor}`, "the editor to close");
  };
  const addButton = `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "+ Add a song")`;
  const openNew = async () => {
    await clean();
    await site.evaluate(`location.hash = "#/songs"`);
    await until(`location.hash === "#/songs" && !!${addButton}`, "+ Add a song on My Songs", 15000);
    await site.evaluate(`${addButton}.click()`);
    await until(`!!${editor}`, "the New song editor");
    await settle(300);
  };
  /** After a paste of LONG_PASTE: the box holds at most 12000, Use it as pasted shows, and after a tap on it the box is still at most 12000. */
  const pastedWithinLimit = async (where: string) => {
    await until(`(${field("Chart")}?.value ?? "").length > 0`, `${where}: the chart in the box`);
    await settle(400);
    const box = await value("Chart");
    assert.ok(box.length <= CHART_MAX, `${where}: the box holds ${box.length} characters, at most ${CHART_MAX}`);
    assert.ok(box.includes("Paper boats on the river"), `${where}: the box holds the pasted chart`);
    assert.ok(await hasButton("Use it as pasted"), `${where}: Use it as pasted shows, so the paste still counts as fresh`);
    await tap(editor, "Use it as pasted");
    await settle(400);
    const raw = await value("Chart");
    assert.ok(raw.length <= CHART_MAX, `${where}, then Use it as pasted: the box holds ${raw.length} characters, at most ${CHART_MAX}`);
    assert.ok(raw.includes("Tuning: E A D G B E"), `${where}, then Use it as pasted: the box holds the paste's own lines`);
  };

  await check("maxLength: Title and Artist keep 200 of 201 typed characters, and the chart box takes at most 12000", async () => {
    await openNew();
    try {
      assert.deepEqual(
        [
          await site.evaluate<number>(`${field("Title")}.maxLength`),
          await site.evaluate<number>(`${field("Artist")}.maxLength`),
          await site.evaluate<number>(`${field("Chart")}.maxLength`),
        ],
        [TITLE_MAX, TITLE_MAX, CHART_MAX],
        "Title, Artist and Chart say maxLength 200, 200 and 12000",
      );
      for (const label of ["Title", "Artist"]) {
        await site.evaluate(`${field(label)}.focus()`);
        assert.ok(await site.evaluate<boolean>(`document.activeElement === ${field(label)}`), `the ${label} field has the caret`);
        await site.send("Input.insertText", { text: "a".repeat(TITLE_MAX + 1) });
        await settle(200);
        assert.equal((await value(label)).length, TITLE_MAX, `typing ${TITLE_MAX + 1} characters into ${label} keeps ${TITLE_MAX}`);
      }
    } finally {
      await clean();
    }
  });

  await check(
    "maxLength: a 13000-character paste into the empty chart box leaves at most 12000, and after Use it as pasted still at most 12000",
    async () => {
      await openNew();
      try {
        await site.evaluate(`${field("Chart")}.focus()`);
        const taken = await site.evaluate<boolean>(
          `(() => { const data = new DataTransfer(); data.setData("text/plain", ${js(LONG_PASTE)}); return !${field("Chart")}.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); })()`,
        );
        assert.ok(taken, "the app takes the paste into the empty box");
        await pastedWithinLimit("box paste");
      } finally {
        await clean();
      }
    },
  );

  await check(
    "maxLength: Paste a sheet with 13000 characters on the clipboard leaves at most 12000, and after Use it as pasted still at most 12000",
    async () => {
      await openNew();
      try {
        await clipboard(LONG_PASTE);
        await tap(editor, "Paste a sheet");
        await pastedWithinLimit("Paste a sheet");
      } finally {
        await clean();
      }
    },
  );

  await check(
    "maxLength: Paste what you copied on a song's page with 13000 characters leaves at most 12000, and after Use it as pasted still at most 12000",
    async () => {
      await openNew();
      await fill("Title", "Chords Only Tune");
      await fill("Chart", "G       C       D");
      await tap(editor, "Save");
      await until(
        `!${editor} && /^#\\/song\\/\\d+/.test(location.hash) && !!document.querySelector("#sheet-scroll .song-search-start")`,
        "the new song's page with its start panel",
        15000,
      );
      try {
        await clipboard(LONG_PASTE);
        await tap(`document.querySelector("#sheet-scroll .song-search-start")`, "Paste what you copied");
        await until(`!!${editor}`, "the editor on the paste");
        await settle(400);
        // The paste opens the short Paste chart layout; Edit text shows the box the chart is in.
        assert.ok(await hasButton("Use it as pasted"), "song page paste: Use it as pasted shows in the short layout");
        await tap(editor, "Edit text");
        await pastedWithinLimit("song page paste");
      } finally {
        await clean();
      }
    },
  );

  const errors = await app.errors();
  if (errors.length) console.log(`note: page errors in the run: ${js(errors.slice(0, 5))}`);
} catch (error) {
  failed += 1;
  console.log(`FAIL the run stopped: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
} finally {
  if (rectsFile) writeFileSync(rectsFile, JSON.stringify(rects, null, 1));
  await site.close();
  await worker.dispose();
}

if (failed) {
  console.log(`check:a11y-basics: ${failed} failed`);
  process.exit(1);
}
console.log("check:a11y-basics: all passed");
