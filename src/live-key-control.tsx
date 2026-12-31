import { useCallback, useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useEscape } from "./hooks";
import { chevron, type KeyStep } from "./stage-bar";
import "./live-key-control.css";

const PANEL_PX = 248;
const EDGE_PX = 12;
const GAP_PX = 8;

/**
 * The leader's key button at the top of a live gig. A tap only opens Down and Up, and each tap on those is one step for
 * the band.
 */
export function LiveKeyControl({ label, step }: { label: string; step: KeyStep }) {
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const pill = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setPlace(null), []);
  const toggle = () => {
    if (place) return close();
    // Under the whole bar, so the key's name and the Chord view switch stay in reach. The panel keeps the place it opened at, since the bar folds while the sheet scrolls.
    const { left, width } = pill.current!.getBoundingClientRect();
    const { bottom } = pill.current!.closest(".song-chrome-bar")!.getBoundingClientRect();
    const rightmost = window.innerWidth - PANEL_PX - EDGE_PX;
    setPlace({ width: PANEL_PX, top: bottom + GAP_PX, left: Math.max(EDGE_PX, Math.min(left + width / 2 - PANEL_PX / 2, rightmost)) });
  };
  return (
    <div ref={pill} className="live-key">
      <button ref={button} type="button" className="live-key-btn" aria-label={`Change key: ${label}`} aria-expanded={place !== null} onClick={toggle}>
        <span className="live-key-long">Change key</span>
        <span className="live-key-short">Key</span>
        <span className="live-key-mark">{chevron("down")}</span>
      </button>
      {place ? <KeyPanel pill={pill} button={button} place={place} step={step} close={close} /> : null}
    </div>
  );
}

function KeyPanel({ pill, button, place, step, close }: { pill: RefObject<HTMLDivElement | null>; button: RefObject<HTMLButtonElement | null>; place: CSSProperties; step: KeyStep; close: () => void }) {
  const escape = useCallback(() => {
    close();
    button.current?.focus({ preventScroll: true });
  }, [close, button]);
  useEscape(escape);
  useEffect(() => {
    // A press, not a click: the chart takes its own taps and sends no click. The press still does what it was for.
    const onPress = (event: PointerEvent) => {
      if (!pill.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("pointerdown", onPress, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("resize", close);
    };
  }, [pill, close]);
  return (
    <div className="live-key-panel" role="group" aria-label="Change key" style={place}>
      <button type="button" className="stage-btn" aria-label="Key down" onClick={() => step(-1)}>
        {chevron("down")} Down
      </button>
      <button type="button" className="stage-btn" aria-label="Key up" onClick={() => step(1)}>
        {chevron("up")} Up
      </button>
      <p>Changes the key for the band</p>
    </div>
  );
}
