import { useId, type ComponentProps } from "react";
import { useEscape } from "./hooks";
import { lazySheet } from "./lazy-sheet";
import type { LearnSong as Learn } from "./learn-song";

type LearnProps = ComponentProps<typeof Learn>;

/** Learn this song and its listening code load on the first tap of Learn by listen, so the main script keeps its size. The service worker holds every built file, so it opens offline too. */
export const LearnSong = lazySheet<LearnProps>(
  () => import("./learn-song").then((module) => module.LearnSong),
  (props) => <LearnNote {...props} failed />,
  (props) => <LearnNote {...props} failed={false} />,
);

const MESSAGES = {
  notLoaded: "Learn this song couldn't load. Check your connection and try again.",
  opening: "Opening Learn this song…",
};

/** Stands where Learn this song will be: while its code is on its way, or `failed` once it cannot load. */
function LearnNote({ onClose, failed }: LearnProps & { failed: boolean }) {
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
        <h2 id={titleId}>Learn this song</h2>
        <p className={failed ? "song-editor-problem" : undefined} role={failed ? "alert" : "status"}>
          {failed ? MESSAGES.notLoaded : MESSAGES.opening}
        </p>
        <div className="song-data-actions">
          {/* `.song-data-actions button` is 40 px high; min-height wins over it, so Close keeps the 44 px hit box. */}
          <button type="button" style={{ minHeight: 44 }} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
