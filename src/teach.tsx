import { useEffect, useRef, useState } from "react";
import { finishTake, takeProgress, tempoAt, toggleHold, type ScrollPlan, type Take, type Tempo } from "./scroll-timing";
import { parseBpm } from "./song-data-editor";
import "./teach.css";

/** What a take taught when it ends at `at`: a hold still on ends there, and the rest of the song runs at the take's pace. */
export function taughtPlan(take: Take, at: number): ScrollPlan {
  const moving = take.holding ? toggleHold(take, at) : take;
  return finishTake(moving, at + (1 - takeProgress(moving, at)) / take.slope);
}

/** While a version with a tempo map plays, the metronome follows each change as the clock reaches it, and lets go when it stops. */
export function useFollowTempo(tempo: Tempo[] | undefined, clock: { current: number }, setBpm: (bpm: number | null) => void) {
  const set = useRef(setBpm);
  set.current = setBpm;

  useEffect(() => {
    if (!tempo) return;
    let playing: Tempo | null = null;
    let frame = 0;
    const follow = () => {
      const change = tempoAt(tempo, clock.current);
      if (change !== playing) set.current(change.bpm);
      playing = change;
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => {
      cancelAnimationFrame(frame);
      set.current(null);
    };
  }, [tempo, clock]);
}

export { VersionExit } from "./version-exit";

export function TakeBar({
  holding,
  bpm,
  onHold,
  onBpm,
  onDone,
  onDiscard,
}: {
  holding: boolean;
  bpm: number | null;
  onHold: () => void;
  onBpm: (bpm: number) => void;
  onDone: () => void;
  onDiscard: () => void;
}) {
  const [discarding, setDiscarding] = useState(false);

  return (
    <div className="teach-bar">
      {discarding ? (
        <Confirm question="Discard this take?" action="Discard" onConfirm={onDiscard} onCancel={() => setDiscarding(false)} />
      ) : (
        <>
          <span className="teach-status">Teaching</span>
          <button type="button" className="teach-btn" onClick={() => setDiscarding(true)}>
            Discard
          </button>
          <button type="button" className="teach-btn" onClick={onDone}>
            Done
          </button>
          <button type="button" className={holding ? "teach-btn is-on" : "teach-btn"} onClick={onHold}>
            {holding ? "Continue" : "Hold"}
          </button>
          <label className="teach-tempo">
            <span className="teach-dim">BPM</span>
            <DraftInput
              label="BPM"
              shown={bpm == null ? "" : String(bpm)}
              onDraft={(text) => text.replace(/\D/g, "").slice(0, 3)}
              onCommit={(text) => {
                const next = parseBpm(text);
                if (next != null) onBpm(next);
              }}
            />
          </label>
        </>
      )}
    </div>
  );
}

/** The second tap before throwing work away. Cancel sits where Hold was, so a quick double tap keeps the work. */
export function Confirm({
  question,
  action,
  onConfirm,
  onCancel,
}: {
  question: string;
  action: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <>
      <span className="teach-question">{question}</span>
      <button type="button" className="teach-btn is-danger" onClick={onConfirm}>
        {action}
      </button>
      <button type="button" className="teach-btn" onClick={onCancel}>
        Cancel
      </button>
    </>
  );
}

/** A field that shows `shown` until tapped, then edits a draft that commits on Enter or on leaving the field. */
export function DraftInput({
  label,
  shown,
  invalid = false,
  onDraft,
  onCommit,
}: {
  label: string;
  shown: string;
  invalid?: boolean;
  onDraft: (text: string) => string;
  onCommit: (text: string) => void;
}) {
  const [draft, setDraftState] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const setDraft = (next: string | null) => {
    pending.current = next;
    setDraftState(next);
  };

  return (
    <input
      aria-label={label}
      aria-invalid={invalid}
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      value={draft ?? shown}
      onFocus={(event) => {
        setDraft(shown);
        event.currentTarget.select();
      }}
      onChange={(event) => setDraft(onDraft(event.target.value))}
      onBlur={() => {
        if (pending.current != null) onCommit(pending.current);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

