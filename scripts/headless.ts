import type { KeptEdit } from "../src/editor-draft.ts";
import type { Route } from "../src/route.ts";
import type {
  EditFields,
  EditSaveResult,
  EditSetResult,
  EditValues,
  IdleResult,
  SavedSetlist,
  SavedSize,
  SizeTapResult,
  SongListItem,
  UiOptions,
} from "../src/test-driver.ts";
import type { Song } from "../src/types.ts";
import { appPage } from "./app-page.ts";
import { openSite, type Site } from "./chrome.ts";
import { loaded } from "./settle.ts";

const js = (value: unknown) => JSON.stringify(value);
const DRIVER_BOOT_CAP_MS = 10_000;

const NO_ANIM_STYLE_ID = "__groovist_no_anim";
const NO_ANIM_CSS =
  "*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition-duration: 0s !important; transition-delay: 0s !important; }";

const EARLY_FETCH_HOOK = `(() => {
  if (window.__groovistTestPre) return;
  const pre = { inflight: 0 };
  window.__groovistTestPre = pre;
  const wrap = (impl) => function () {
    pre.inflight += 1;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      pre.inflight = Math.max(0, pre.inflight - 1);
    };
    try {
      const result = impl.apply(this, arguments);
      return Promise.resolve(result).then(
        (value) => { done(); return value; },
        (error) => { done(); throw error; },
      );
    } catch (error) {
      done();
      throw error;
    }
  };
  let current = wrap(window.fetch);
  Object.defineProperty(window, "fetch", {
    configurable: true,
    enumerable: true,
    get() { return current; },
    set(fn) { if (typeof fn === "function") current = wrap(fn); },
  });
})();`;

const NO_ANIM_SCRIPT = `(() => {
  const apply = () => {
    if (document.getElementById(${js(NO_ANIM_STYLE_ID)})) return;
    const style = document.createElement("style");
    style.id = ${js(NO_ANIM_STYLE_ID)};
    style.textContent = ${js(NO_ANIM_CSS)};
    (document.head || document.documentElement).appendChild(style);
  };
  if (document.documentElement) apply();
  else document.addEventListener("DOMContentLoaded", apply, { once: true });
})();`;

export interface HeadlessOptions {
  name?: string;
  apiBase?: () => string;
  flags?: string[];
  width?: number;
  height?: number;
  mobile?: boolean;
  animations?: "off" | "on";
  reducedMotion?: boolean;
  hash?: string;
  /** Start as a phone that never saw the Hold for more tip (openSite's `showHoldTip`). */
  showHoldTip?: boolean;
}

export interface HeadlessPage {
  idle(): Promise<IdleResult>;
  ui: {
    press(name: string, options?: UiOptions): Promise<{ hash: string }>;
    fill(label: string, value: string, options?: UiOptions): Promise<void>;
    key(name: string, key: string, options?: UiOptions): Promise<void>;
    until(selector: string, text?: string): Promise<IdleResult>;
    text(selector: string): Promise<string>;
    alerts(): Promise<string[]>;
  };
  route: {
    current(): Promise<{ hash: string; route: Route }>;
    go(hash: string): Promise<{ hash: string; route: Route; idle: IdleResult }>;
  };
  songs: {
    list(): Promise<SongListItem[]>;
    open(ref: string | number): Promise<SongListItem>;
  };
  edit: {
    open(): Promise<void>;
    openNew(): Promise<void>;
    keepEditing(): Promise<void>;
    discard(): Promise<void>;
    delete(): Promise<void>;
    set(fields: EditFields): Promise<EditSetResult>;
    values(): Promise<EditValues>;
    note(): Promise<{ visible: boolean; text: string }>;
    status(): Promise<{ open: boolean; status: string; alert: string }>;
    save(): Promise<EditSaveResult>;
    cancel(): Promise<void>;
  };
  size: {
    tap(step: number): Promise<SizeTapResult>;
    fontSize(): Promise<string | null>;
  };
  saved: {
    song(ref: string | number): Promise<Song | null>;
    draft(ref: string | number, owner?: string | null): Promise<KeptEdit | null>;
    size(ref: string | number, owner?: string | null): Promise<SavedSize>;
    dump(): Promise<Record<string, string>>;
    setlists(): Promise<SavedSetlist[]>;
  };
  reload(options?: { hash?: string; waitForIdle?: boolean }): Promise<void>;
  evaluate<T>(expression: string): Promise<T>;
  errors(): Promise<string[]>;
  close(): Promise<void>;
}

export interface Headless extends HeadlessPage {
  site: Site;
  origin: string;
  setViewport(width: number, height?: number, mobile?: boolean): Promise<void>;
  setReducedMotion(reduce: boolean): Promise<void>;
  setAnimations(mode: "off" | "on"): Promise<void>;
  openPage(hash?: string): Promise<HeadlessPage>;
  /** Loads `url` in the main tab, as a player opening a link, and waits for the driver and idle(). */
  goto(url: string): Promise<void>;
}

/**
 * Builds the app with `VITE_GROOVIST_TEST=1`, opens headless Chrome via `openSite` and `appPage`,
 * and returns a typed driver whose calls evaluate `window.__groovistTest.<call>` in the page.
 */
export async function openHeadless(root: string, options: HeadlessOptions = {}): Promise<Headless> {
  const name = options.name ?? "headless";
  const width = options.width ?? 360;
  const height = options.height ?? 780;
  const mobile = options.mobile ?? width <= 768;
  let animationsMode: "off" | "on" = options.animations ?? "off";
  const initialHash = options.hash ?? "#/songs";

  const previousFlag = process.env.VITE_GROOVIST_TEST;
  process.env.VITE_GROOVIST_TEST = "1";
  let site: Site;
  try {
    site = await openSite(root, name, options.apiBase, options.flags ?? [], { showHoldTip: options.showHoldTip });
  } finally {
    if (previousFlag === undefined) delete process.env.VITE_GROOVIST_TEST;
    else process.env.VITE_GROOVIST_TEST = previousFlag;
  }

  let noAnimIdentifier: string | null = null;
  const childPages = new Set<string>();
  let nextPageId = 0;

  try {
    const app = await appPage(site);
    await site.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await site.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: options.reducedMotion ? "reduce" : "no-preference" }],
    });
    await site.send("Page.addScriptToEvaluateOnNewDocument", { source: EARLY_FETCH_HOOK });
    if (animationsMode === "off") {
      const added = (await site.send("Page.addScriptToEvaluateOnNewDocument", { source: NO_ANIM_SCRIPT })) as { identifier?: string };
      noAnimIdentifier = added.identifier ?? null;
    }

    const waitForDriverOn = async (targetExpr: string) => {
      const ok = await site.evaluate<boolean>(`new Promise((resolve, reject) => {
        const start = performance.now();
        const cap = ${DRIVER_BOOT_CAP_MS};
        let done = false;
        const finish = (err, val) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          if (err) reject(err);
          else resolve(val);
        };
        const timer = setTimeout(() => finish(new Error("test driver did not load within " + cap + " ms")), cap + 400);
        const schedule = (fn) => (document.hidden ? setTimeout(fn, 16) : requestAnimationFrame(fn));
        const check = () => {
          if (done) return;
          try {
            const win = ${targetExpr};
            if (win && win.document && win.document.readyState === "complete" && win.__groovistTest && (win.document.getElementById("root")?.childElementCount ?? 0) > 0) {
              return finish(null, true);
            }
          } catch {}
          if (performance.now() - start >= cap) return finish(new Error("test driver did not load within " + cap + " ms"));
          schedule(check);
        };
        schedule(check);
      })`);
      if (!ok) throw new Error("test driver did not load");
    };

    const callOn = <T>(driverExpr: string, member: string, args: unknown[] = []): Promise<T> => {
      const encoded = args.map((arg) => js(arg)).join(", ");
      return site
        .evaluate<T>(`(() => {
        const driver = ${driverExpr};
        if (!driver) throw new Error("window.__groovistTest is not present");
        return driver.${member}(${encoded});
      })()`)
        .catch((error: unknown) => {
          const raw = error instanceof Error ? error.message : String(error);
          const firstLine = raw.split("\n")[0].replace(/^Error:\s*/, "");
          throw new Error(firstLine);
        });
    };

    const navigateAndBoot = async (url: string, waitForIdle = true) => {
      const unloaded = site.evaluate(`new Promise(() => {})`).catch(() => undefined);
      await site.send("Page.navigate", { url });
      await Promise.race([
        unloaded,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`navigation to ${url} did not start within ${DRIVER_BOOT_CAP_MS} ms`)), DRIVER_BOOT_CAP_MS)),
      ]);
      const search = new URL(url).search;
      await loaded(site.evaluate, search, { capMs: DRIVER_BOOT_CAP_MS });
      await waitForDriverOn("window");
      if (waitForIdle) await callOn("window.__groovistTest", "idle");
    };

    await navigateAndBoot(`${site.origin}/${initialHash}`);

    const buildPage = (
      winExpr: string,
      reloadFn: (opts?: { hash?: string; waitForIdle?: boolean }) => Promise<void>,
      evalFn: <T>(expression: string) => Promise<T>,
      errorsFn: () => Promise<string[]>,
      closeFn: () => Promise<void>,
    ): HeadlessPage => {
      const driverExpr = `(${winExpr})?.__groovistTest`;
      return {
        idle: () => callOn<IdleResult>(driverExpr, "idle"),
        ui: {
          press: (name: string, options?: UiOptions) => callOn<{ hash: string }>(driverExpr, "ui.press", [name, options ?? {}]),
          fill: (label: string, value: string, options?: UiOptions) => callOn<void>(driverExpr, "ui.fill", [label, value, options ?? {}]),
          key: (name: string, key: string, options?: UiOptions) => callOn<void>(driverExpr, "ui.key", [name, key, options ?? {}]),
          until: (selector: string, text?: string) => (text === undefined ? callOn<IdleResult>(driverExpr, "ui.until", [selector]) : callOn<IdleResult>(driverExpr, "ui.until", [selector, text])),
          text: (selector: string) => callOn<string>(driverExpr, "ui.text", [selector]),
          alerts: () => callOn<string[]>(driverExpr, "ui.alerts"),
        },
        route: {
          current: () => callOn<{ hash: string; route: Route }>(driverExpr, "route.current"),
          go: (hash: string) => callOn<{ hash: string; route: Route; idle: IdleResult }>(driverExpr, "route.go", [hash]),
        },
        songs: {
          list: () => callOn<SongListItem[]>(driverExpr, "songs.list"),
          open: (ref: string | number) => callOn<SongListItem>(driverExpr, "songs.open", [ref]),
        },
        edit: {
          open: () => callOn<void>(driverExpr, "edit.open"),
          openNew: () => callOn<void>(driverExpr, "edit.openNew"),
          keepEditing: () => callOn<void>(driverExpr, "edit.keepEditing"),
          discard: () => callOn<void>(driverExpr, "edit.discard"),
          delete: () => callOn<void>(driverExpr, "edit.delete"),
          set: (fields: EditFields) => callOn<EditSetResult>(driverExpr, "edit.set", [fields]),
          values: () => callOn<EditValues>(driverExpr, "edit.values"),
          note: () => callOn<{ visible: boolean; text: string }>(driverExpr, "edit.note"),
          status: () => callOn<{ open: boolean; status: string; alert: string }>(driverExpr, "edit.status"),
          save: () => callOn<EditSaveResult>(driverExpr, "edit.save"),
          cancel: () => callOn<void>(driverExpr, "edit.cancel"),
        },
        size: {
          tap: (step: number) => callOn<SizeTapResult>(driverExpr, "size.tap", [step]),
          fontSize: () => callOn<string | null>(driverExpr, "size.fontSize"),
        },
        saved: {
          song: (ref: string | number) => callOn<Song | null>(driverExpr, "saved.song", [ref]),
          draft: (ref: string | number, owner?: string | null) =>
            owner === undefined ? callOn<KeptEdit | null>(driverExpr, "saved.draft", [ref]) : callOn<KeptEdit | null>(driverExpr, "saved.draft", [ref, owner]),
          size: (ref: string | number, owner?: string | null) =>
            owner === undefined ? callOn<SavedSize>(driverExpr, "saved.size", [ref]) : callOn<SavedSize>(driverExpr, "saved.size", [ref, owner]),
          dump: () => callOn<Record<string, string>>(driverExpr, "saved.dump"),
          setlists: () => callOn<SavedSetlist[]>(driverExpr, "saved.setlists"),
        },
        reload: reloadFn,
        evaluate: evalFn,
        errors: errorsFn,
        close: closeFn,
      };
    };

    const reloadMain = async (opts: { hash?: string; waitForIdle?: boolean } = {}) => {
      if (opts.hash !== undefined) {
        await site.evaluate(`location.hash = ${js(opts.hash)}; true`);
      }
      const search = await site.evaluate<string>("location.search");
      const unloaded = site.evaluate(`new Promise(() => {})`).catch(() => undefined);
      await site.send("Page.reload");
      await Promise.race([
        unloaded,
        new Promise<void>((_, reject) => setTimeout(() => reject(new Error(`reload did not start within ${DRIVER_BOOT_CAP_MS} ms`)), DRIVER_BOOT_CAP_MS)),
      ]);
      await loaded(site.evaluate, search, { capMs: DRIVER_BOOT_CAP_MS });
      await waitForDriverOn("window");
      if (opts.waitForIdle !== false) await callOn("window.__groovistTest", "idle");
    };

    const setAnimations = async (mode: "off" | "on") => {
      animationsMode = mode;
      if (mode === "off") {
        if (!noAnimIdentifier) {
          const added = (await site.send("Page.addScriptToEvaluateOnNewDocument", { source: NO_ANIM_SCRIPT })) as { identifier?: string };
          noAnimIdentifier = added.identifier ?? null;
        }
        await site.evaluate(NO_ANIM_SCRIPT);
      } else {
        if (noAnimIdentifier) {
          await site.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: noAnimIdentifier });
          noAnimIdentifier = null;
        }
        await site.evaluate(`document.getElementById(${js(NO_ANIM_STYLE_ID)})?.remove(); true`);
      }
    };

    const setViewport = async (nextWidth: number, nextHeight = height, nextMobile = nextWidth <= 768) => {
      await site.send("Emulation.setDeviceMetricsOverride", {
        width: nextWidth,
        height: nextHeight,
        deviceScaleFactor: nextMobile ? 2 : 1,
        mobile: nextMobile,
      });
      await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };

    const setReducedMotion = async (reduce: boolean) => {
      await site.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }],
      });
      await site.evaluate(`new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))`);
    };

    const closeAll = async () => {
      for (const pageId of [...childPages]) {
        await site
          .send("Runtime.evaluate", {
            expression: `(() => { const w = window.__groovistPages?.[${js(pageId)}] || window.open("", ${js(pageId)}); w?.close(); if (window.__groovistPages) delete window.__groovistPages[${js(pageId)}]; return true; })()`,
            userGesture: true,
          })
          .catch(() => undefined);
        childPages.delete(pageId);
      }
      await site.close();
    };

    const openPage = async (hash = "#/songs"): Promise<HeadlessPage> => {
      const pageId = `groovistPage${(nextPageId += 1)}`;
      childPages.add(pageId);
      const url = `${site.origin}/${hash}`;
      await site.send("Runtime.evaluate", {
        expression: `window.__groovistPages = window.__groovistPages || {}; window.__groovistPages[${js(pageId)}] = window.open(${js(url)}, ${js(pageId)}, "popup=yes,width=${width},height=${height}"); true`,
        userGesture: true,
      });
      const winExpr = `(window.__groovistPages && window.__groovistPages[${js(pageId)}] && !window.__groovistPages[${js(pageId)}].closed ? window.__groovistPages[${js(pageId)}] : (window.__groovistPages = window.__groovistPages || {}, window.__groovistPages[${js(pageId)}] = window.open("", ${js(pageId)})))`;
      await waitForDriverOn(winExpr);
      await site.evaluate(`(() => {
        const win = ${winExpr};
        win.__errors = win.__errors || [];
        if (!win.__groovistErrBound) {
          win.__groovistErrBound = true;
          win.addEventListener("error", (e) => win.__errors.push(String(e.message)));
          win.addEventListener("unhandledrejection", (e) => win.__errors.push(String(e.reason)));
        }
        if (${js(animationsMode === "off")} && !win.document.getElementById(${js(NO_ANIM_STYLE_ID)})) {
          const style = win.document.createElement("style");
          style.id = ${js(NO_ANIM_STYLE_ID)};
          style.textContent = ${js(NO_ANIM_CSS)};
          (win.document.head || win.document.documentElement).appendChild(style);
        }
        return true;
      })()`);
      await callOn(`(${winExpr}).__groovistTest`, "idle");

      const reloadChild = async (opts: { hash?: string; waitForIdle?: boolean } = {}) => {
        await site.evaluate(`(() => {
          const win = ${winExpr};
          if (${js(opts.hash !== undefined)}) win.location.hash = ${js(opts.hash ?? "")};
          win.__groovistChildMark = true;
          win.location.reload();
          return true;
        })()`);
        await site.evaluate<boolean>(`new Promise((resolve, reject) => {
          const start = performance.now();
          const schedule = (fn) => (document.hidden ? setTimeout(fn, 16) : requestAnimationFrame(fn));
          const check = () => {
            try {
              const win = ${winExpr};
              if (win && !win.__groovistChildMark && win.document?.readyState === "complete" && win.__groovistTest && (win.document.getElementById("root")?.childElementCount ?? 0) > 0) {
                return resolve(true);
              }
            } catch {}
            if (performance.now() - start >= ${DRIVER_BOOT_CAP_MS}) return reject(new Error("child page reload timed out"));
            schedule(check);
          };
          schedule(check);
        })`);
        if (opts.waitForIdle !== false) await callOn(`(${winExpr}).__groovistTest`, "idle");
      };

      const evalChild = <T>(expression: string): Promise<T> =>
        site.evaluate<T>(`(${winExpr}).eval(${js(expression)})`);

      const errorsChild = () => site.evaluate<string[]>(`(${winExpr})?.__errors ?? []`);

      const closeChild = async () => {
        childPages.delete(pageId);
        await site
          .send("Runtime.evaluate", {
            expression: `(() => { const w = ${winExpr}; w?.close(); if (window.__groovistPages) delete window.__groovistPages[${js(pageId)}]; return true; })()`,
            userGesture: true,
          })
          .catch(() => undefined);
      };

      return buildPage(winExpr, reloadChild, evalChild, errorsChild, closeChild);
    };

    const mainPage = buildPage("window", reloadMain, site.evaluate, app.errors, closeAll);
    return {
      ...mainPage,
      site,
      origin: site.origin,
      setViewport,
      setReducedMotion,
      setAnimations,
      openPage,
      goto: (url: string) => navigateAndBoot(url),
    };
  } catch (error) {
    await site.close();
    throw error;
  }
}
