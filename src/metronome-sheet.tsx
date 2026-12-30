import { useId } from "react";
import { useBottomBackdrop, useEscape } from "./hooks";
import { MetronomeControl, type MetronomeState } from "./metronome-view";

/** The Tempo sheet: the speed as − bpm +, and the dot's earlier and later nudge when it needs one. With `focusSpeed` the bpm field takes focus. */
export function MetronomeSheet({
  songTempo,
  metronome,
  focusSpeed = false,
  onClose,
}: {
  songTempo: number | null;
  metronome: MetronomeState;
  focusSpeed?: boolean;
  onClose: () => void;
}) {
  const titleId = useId();
  useEscape(onClose);
  const backdrop = useBottomBackdrop();

  return (
    <div
      {...backdrop}
      // Opened from the song chrome, whose bar unfolds on a tap that reaches it.
      onClick={(event) => {
        event.stopPropagation();
        onClose();
      }}
    >
      <section className="bottom-sheet metronome-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(event) => event.stopPropagation()}>
        <header className="bottom-sheet-top">
          <h2 id={titleId}>Tempo</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </header>
        <MetronomeControl songTempo={songTempo} metronome={metronome} focusSpeed={focusSpeed} />
      </section>
    </div>
  );
}
