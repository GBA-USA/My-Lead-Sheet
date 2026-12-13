import { useRef, useState } from "react";
import { isSavedLink, loadLibrary, saveOwnSetlist } from "./storage";
import type { Setlist, SongRef } from "./types";

const PICKER_WORDS = {
  ask: (title: string) => `Add ${title} to a setlist`,
  already: "Already in it",
  added: (title: string, setlist: string) => `Added ${title} to ${setlist}.`,
  alreadyIn: (title: string, setlist: string) => `${title} is already in ${setlist}.`,
  none: "No setlists you can change yet. Make one under Setlists.",
  saveFailed: "This phone couldn't save the setlist. Free some space and try again.",
  cancel: "Cancel",
};

/**
 * The setlists on this phone the player can change: their own and the built-in ones, never a friend's saved link, which
 * the builder keeps read-only (src/setlist-builder.tsx).
 */
const changeableSetlists = (setlists: readonly Setlist[]): Setlist[] => setlists.filter((setlist) => !isSavedLink(setlist));

/**
 * A hold menu's "Add to a setlist" step (pass it as `HoldMenu`'s `panel`): the player's setlists that can change, each a
 * choice that adds `songRef` at the end by reference, so the setlist follows the song and holds no copy. A setlist that
 * already holds it shows but is off. A refused write says so and keeps the list up; Cancel leaves every setlist as it was.
 * Reused by every row that can add a song to a setlist (Band Songs, My Songs).
 */
export function SetlistPicker({
  songRef,
  title,
  onDone,
  onCancel,
}: {
  songRef: SongRef;
  title: string;
  onDone: (said: string) => void;
  onCancel: () => void;
}) {
  const [setlists] = useState(() => changeableSetlists(loadLibrary().setlists));
  const [problem, setProblem] = useState("");
  const adding = useRef(false);

  /** Reads the setlist as stored now, so an edit made since the picker opened is kept. One add per tap. */
  const add = (id: number) => {
    if (adding.current) return;
    adding.current = true;
    const now = changeableSetlists(loadLibrary().setlists).find((setlist) => setlist.id === id);
    if (now?.songRefs.includes(songRef)) return onDone(PICKER_WORDS.alreadyIn(title, now.name));
    if (!now || !saveOwnSetlist(now.id, now.name, [...now.songRefs, songRef])) {
      adding.current = false;
      return setProblem(PICKER_WORDS.saveFailed);
    }
    onDone(PICKER_WORDS.added(title, now.name));
  };

  return (
    <div className="hold-menu-panel setlist-picker-panel">
      <p className="hold-menu-ask">{PICKER_WORDS.ask(title)}</p>
      {problem ? (
        <p className="account-error" role="alert">
          {problem}
        </p>
      ) : null}
      {setlists.length === 0 ? <p className="hold-menu-ask setlist-picker-none">{PICKER_WORDS.none}</p> : null}
      {setlists.map((setlist) => {
        const holds = setlist.songRefs.includes(songRef);
        return (
          <button
            key={setlist.id}
            type="button"
            className="hold-menu-item setlist-picker-choice"
            data-setlist={setlist.id}
            aria-label={holds ? `${setlist.name}, ${PICKER_WORDS.already}` : setlist.name}
            disabled={holds}
            onClick={() => add(setlist.id)}
          >
            {holds ? `${setlist.name} · ${PICKER_WORDS.already}` : setlist.name}
          </button>
        );
      })}
      <button type="button" className="hold-menu-action" onClick={onCancel}>
        {PICKER_WORDS.cancel}
      </button>
    </div>
  );
}
