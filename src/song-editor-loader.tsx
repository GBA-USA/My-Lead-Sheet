import { useEffect, useId, useState, type ComponentProps } from "react";
import { reloadOntoPublished } from "./app-build";
import { useEscape } from "./hooks";
import { useChunkWait } from "./lazy-sheet";
import type { SongEditors as Loaded, SongEdit } from "./song-editor";
// The "+ Add a song" button on My Songs takes its look from here, so the stylesheet comes with the main script.
import "./song-editor.css";

export type { SongEdit };

type Editors = typeof Loaded;

const EDITOR_NOTE = {
  notLoaded: "The song editor couldn't load. Check your connection and try again.",
  opening: "Opening the song editor…",
};

/** The song sheets' script, asked for once with the main script, and again only after a try that failed. */
let loading: Promise<Editors> | null = null;
let loaded: Editors | null = null;
const load = () =>
  (loading ??= import("./song-editor").then(
    (module) => (loaded = module.SongEditors),
    (error: unknown) => {
      loading = null;
      throw error;
    },
  ));
// A try that fails here is taken up by the first SongEditors that mounts.
load().catch(() => undefined);

/**
 * The song sheets load as their own script, so the main script keeps its size, and that script is asked for with the
 * page, so a sheet, or the song page's note of an unsaved change, shows as soon as it comes. The service worker holds
 * every built file, so they open offline too. No Suspense boundary stands in between: its reveal waits out a throttle,
 * and the note would come late. A sheet asked for before the script comes says it is opening, and if the script cannot
 * come it says so, after a deploy that replaced this page's files reloads onto the published version as `lazySheet`
 * does. A page with no sheet asked for shows nothing meanwhile.
 */
export function SongEditors(props: ComponentProps<Editors>) {
  const [Sheets, setSheets] = useState<Editors | null>(() => loaded);
  const [failed, setFailed] = useState(false);
  const asked = props.editing !== null;
  // Counted while it shows nothing too: the song page's note of an unsaved change comes with this script.
  useChunkWait(!Sheets && !failed);
  useEffect(() => {
    if (Sheets) return;
    const stop = new AbortController();
    setFailed(false);
    load().then(
      (next) => !stop.signal.aborted && setSheets(() => next),
      async () => {
        if ((await reloadOntoPublished(stop.signal)) !== "reloading" && !stop.signal.aborted) setFailed(true);
      },
    );
    return () => stop.abort();
  }, [Sheets, asked]);
  if (Sheets) return <Sheets {...props} />;
  return asked ? <LoadNote title="Song editor" words={EDITOR_NOTE} failed={failed} onClose={props.onClose} /> : null;
}

/** Stands where a sheet will be: while its code is on its way, or `failed` once it cannot load. */
export function LoadNote({ title, words, failed, onClose }: { title: string; words: { notLoaded: string; opening: string }; failed: boolean; onClose: () => void }) {
  const titleId = useId();
  useEscape(onClose);
  return (
    <div className="song-data-backdrop" onClick={onClose}>
      <div
        className="song-data"
        role={failed ? "alertdialog" : undefined}
        aria-modal={failed || undefined}
        aria-labelledby={titleId}
        onClick={(event) => event.stopPropagation()}
      >
        <h2 id={titleId}>{title}</h2>
        <p className={failed ? "song-editor-problem" : undefined} role={failed ? "alert" : "status"}>
          {failed ? words.notLoaded : words.opening}
        </p>
        <div className="song-data-actions">
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
