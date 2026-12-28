import { lazy, Suspense, useEffect, useLayoutEffect, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { reloadOntoPublished } from "./app-build";

/** How long a sheet's code may take before `Waiting` shows, so a load from the phone's cache does not flash it. */
const WAITING_SHOWN_MS = 400;

/** One try at a sheet's code: what renders it, what calls off the reload a failed try waits on, and whether the code came. */
type Attempt<P> = { Sheet: LazyExoticComponent<ComponentType<P>>; stop: AbortController; loaded: boolean };

/**
 * A sheet whose code loads on its first open, so the main script keeps its size. `Waiting` stands in while the code is
 * on its way. A load that fails while the site publishes another version means a deploy replaced this page's files, and
 * the new service worker dropped the old ones, so no retry can work: the page reloads onto the published version. Any
 * other failure shows `Unloaded`. The open sheet owns its try: once it leaves, by Close, Back, another tab or another
 * account, a reload not yet started is called off and the next open loads again.
 */
export function lazySheet<P extends { onClose: () => void }>(load: () => Promise<ComponentType<P>>, Unloaded: ComponentType<P>, Waiting: ComponentType<P>): ComponentType<P> {
  const begin = (): Attempt<P> => {
    const next: Attempt<P> = {
      stop: new AbortController(),
      loaded: false,
      Sheet: lazy(() =>
        load().then(
          (Loaded) => {
            next.loaded = true;
            return { default: Loaded };
          },
          async () => {
            if ((await reloadOntoPublished(next.stop.signal)) === "reloading") await new Promise<never>(() => {});
            return { default: Unloaded };
          },
        ),
      ),
    };
    return next;
  };
  let attempt = begin();
  let open = 0;
  return function LazySheet(props: P) {
    useEffect(() => {
      open += 1;
      return () => {
        open -= 1;
        // StrictMode remounts in the same commit, before this runs, so only a sheet that really left ends its try.
        queueMicrotask(() => {
          if (open > 0 || attempt.loaded) return;
          attempt.stop.abort();
          attempt = begin();
        });
      };
    }, []);
    const { Sheet } = attempt;
    return (
      <Suspense
        fallback={
          <Later>
            <Waiting {...props} />
          </Later>
        }
      >
        <Sheet {...props} />
      </Suspense>
    );
  };
}

export function lazyPart<P extends object>(load: () => Promise<ComponentType<P>>): ComponentType<P> {
  const Part = lazy(async () => {
    for (;;) {
      try {
        return { default: await load() };
      } catch {
        if ((await reloadOntoPublished(new AbortController().signal)) === "reloading") await new Promise<never>(() => {});
        await new Promise((done) => setTimeout(done, 5_000));
      }
    }
  });
  return function LazyPart(props: P) {
    return <Suspense fallback={null}><Part {...props} /></Suspense>;
  };
}

/**
 * Counts, in the test build only, a mounted loader still waiting on its script, so the test driver's idle() waits too.
 * Checks that bundle src with esbuild have no import.meta.env, so it is guarded and read only inside the effect.
 * Vite still folds the plain member read, so a normal build drops the effect's body.
 */
export function useChunkWait(waiting: boolean) {
  useLayoutEffect(() => {
    if (!waiting || !import.meta.env || import.meta.env.VITE_GROOVIST_TEST !== "1") return;
    window.__groovistTestLazy = (window.__groovistTestLazy ?? 0) + 1;
    return () => {
      window.__groovistTestLazy = Math.max(0, (window.__groovistTestLazy ?? 0) - 1);
    };
  }, [waiting]);
}

function Later({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState(false);
  useChunkWait(true);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), WAITING_SHOWN_MS);
    return () => clearTimeout(timer);
  }, []);
  return shown ? children : null;
}
