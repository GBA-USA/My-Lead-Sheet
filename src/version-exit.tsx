import { useEffect, useId, useRef, type KeyboardEvent } from "react";
import { useEscape } from "./hooks";
import { SAVE_REFUSED, type SongVersionState } from "./song-version";
import "./version-exit.css";

const WORDS = {
  ask: "Save this as your version?",
  save: "Save",
  drop: "Don't save",
} as const;

/** The question after leaving a changed song, or before a pick of another version: Save, Don't save, or a tap outside to decide later. */
export function VersionExit({ state }: { state: SongVersionState }) {
  const asked = state.question;
  if (!asked) return null;
  return <Question key={`${asked.ref}/${asked.owner}`} title={asked.title} refused={asked.refused} onSave={state.save} onDrop={state.drop} onLater={state.later} />;
}

function Question({ title, refused, onSave, onDrop, onLater }: { title: string; refused: boolean; onSave: () => void; onDrop: () => void; onLater: () => void }) {
  const titleId = useId();
  const sheet = useRef<HTMLDivElement>(null);
  useEscape(onLater);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    return () => {
      if (before?.isConnected) before.focus();
    };
  }, []);
  const keepFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab") return;
    const buttons = [...event.currentTarget.querySelectorAll("button")];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.shiftKey ? -1 : 1;
    const next = at < 0 ? (event.shiftKey ? buttons.length - 1 : 0) : (at + step + buttons.length) % buttons.length;
    event.preventDefault();
    buttons[next]?.focus();
  };

  return (
    <div className="version-exit-backdrop" onClick={(event) => event.target === event.currentTarget && onLater()}>
      <div ref={sheet} className="version-exit" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={keepFocus}>
        <h2 id={titleId}>{WORDS.ask}</h2>
        <p className="version-exit-song">{title}</p>
        {refused ? (
          <p className="version-exit-error" role="alert">
            {SAVE_REFUSED}
          </p>
        ) : null}
        <div className="version-exit-actions">
          <button type="button" onClick={onDrop}>
            {WORDS.drop}
          </button>
          <button type="button" className="is-primary" onClick={onSave}>
            {WORDS.save}
          </button>
        </div>
      </div>
    </div>
  );
}
