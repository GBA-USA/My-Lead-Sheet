import { NotationSwitch } from "./controls";
import type { Notation } from "./music";
import "./live-chord-mode-switch.css";

/** The Chord view switch under a live gig's key row. The choice is this player's alone, the one the song's own page has. */
export function LiveChordModeSwitch({ value, onChange }: { value: Notation; onChange: (next: Notation) => void }) {
  return (
    <div className="live-chord-mode">
      <NotationSwitch value={value} onChange={onChange} />
    </div>
  );
}
