import { useEffect, useRef, useState } from "react";
import { useEscape } from "./hooks";

type Pill = { open: boolean; lastActionAt: number; focusInside: boolean };

/** Open and close for the song-page speed pill. Pure, so a check can drive it without a clock. */
export function speedPillNext(state: Pill, event: "open" | "step" | "escape" | "focus" | "blur" | "tick", now: number): Pill {
  if (event === "open" || event === "step") return { open: true, lastActionAt: now, focusInside: state.focusInside };
  if (event === "escape") return { ...state, open: false, focusInside: false };
  if (event === "focus" || event === "blur") return { ...state, focusInside: event === "focus" };
  if (event === "tick" && state.open && !state.focusInside && now - state.lastActionAt >= 3000) return { ...state, open: false };
  return state;
}

function Step({ label, onClick, disabled, minus }: { label: string; onClick: () => void; disabled?: boolean; minus?: boolean }) {
  return (
    <button type="button" className="step" aria-label={label} onClick={onClick} disabled={disabled}>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d={minus ? "M3 8h10" : "M8 3v10M3 8h10"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </button>
  );
}

/** The song-page speed control: a 44 px chip at rest, the same minus, percent, plus once opened. */
export function SongSpeedPill({
  className,
  percent,
  atMin,
  atMax,
  onStep,
  onReset,
}: {
  className: string;
  percent: number;
  atMin: boolean;
  atMax: boolean;
  onStep: (dir: 1 | -1) => void;
  onReset: () => void;
}) {
  const [pill, setPill] = useState<Pill>({ open: false, lastActionAt: 0, focusInside: false });
  const box = useRef<HTMLDivElement>(null);
  const back = useRef(false);
  /** Keyboard focus holds the pill open. A tap also focuses the button, and that must not. */
  const keys = useRef(false);
  const mark = (event: "open" | "step" | "escape" | "focus" | "blur" | "tick") => setPill((current) => speedPillNext(current, event, Date.now()));
  useEscape(() => {
    if (!pill.open) return;
    back.current = true;
    mark("escape");
  });
  useEffect(() => {
    if (!pill.open || pill.focusInside) return;
    const id = setTimeout(() => mark("tick"), Math.max(0, 3000 - (Date.now() - pill.lastActionAt)));
    return () => clearTimeout(id);
  }, [pill.open, pill.focusInside, pill.lastActionAt]);
  useEffect(() => {
    if (pill.open) {
      if (keys.current) box.current?.querySelector<HTMLElement>(".step")?.focus();
    } else if (back.current) {
      back.current = false;
      box.current?.querySelector<HTMLElement>(".speed-chip")?.focus();
    }
  }, [pill.open]);
  const step = (dir: 1 | -1) => {
    onStep(dir);
    mark("step");
  };
  return (
    <div
      ref={box}
      className={`${className}${pill.open ? " is-open" : " is-chip"}`}
      role="group"
      aria-label="Scroll speed"
      onPointerDown={() => {
        keys.current = false;
        mark("blur");
      }}
      onKeyDown={() => {
        keys.current = true;
        if (pill.open) mark("focus");
      }}
      onFocus={() => {
        if (keys.current) mark("focus");
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) mark("blur");
      }}
    >
      {pill.open ? (
        <>
          <Step label="Scroll slower" minus onClick={() => step(-1)} disabled={atMin} />
          <button type="button" className="speed-readout" aria-label={`Speed ${percent}%. Tap for 100%.`} onClick={() => { onReset(); mark("step"); }}>{percent}%</button>
          <Step label="Scroll faster" onClick={() => step(1)} disabled={atMax} />
        </>
      ) : (
        <button type="button" className="speed-chip" aria-label={`Scroll speed, ${percent}%`} onClick={() => mark("open")}>{percent}%</button>
      )}
    </div>
  );
}
