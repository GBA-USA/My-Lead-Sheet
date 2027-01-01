import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useEscape, useHold, useScrollSpeed } from "./hooks";
import { MetronomeSheet } from "./metronome-sheet";
import { MODE_NAMES, MetronomeIcon, useIconPulse, useSharedMetronome } from "./metronome-view";
import type { Notation } from "./music";
import { lazyPart } from "./lazy-sheet";
import { SPEED_MAX, SPEED_MIN, stepSpeed } from "./scroll-timing";

const SongSpeedPill = lazyPart(() => import("./song-speed-pill").then((mod) => mod.SongSpeedPill));

export function TextSizeButtons({
  index,
  count,
  onChange,
}: {
  index: number;
  count: number;
  onChange: (index: number) => void;
}) {
  return (
    <div className="text-size">
      <button
        type="button"
        onClick={() => onChange(index - 1)}
        disabled={index <= 0}
        aria-label="Smaller text"
      >
        A−
      </button>
      <button
        type="button"
        onClick={() => onChange(index + 1)}
        disabled={index >= count - 1}
        aria-label="Larger text"
      >
        A+
      </button>
    </div>
  );
}

export function StepButton({
  label,
  onClick,
  disabled,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  const minus = label.startsWith("Transpose down") || label.startsWith("Scroll slower");
  return (
    <button type="button" className="step" aria-label={label} onClick={onClick} disabled={disabled}>
      {minus ? <MinusIcon /> : <PlusIcon />}
    </button>
  );
}

export const NOTATION_LABELS: [Notation, string][] = [
  ["notes", "Chords"],
  ["nashville", "Nashville"],
  ["chords", "Chords only"],
];

const PILL_STEPS: Partial<Record<string, 1 | -1>> = { ArrowRight: 1, ArrowLeft: -1 };

/** Rounded segmented radio group with equal parts, roving tabIndex, and Left/Right arrow-key navigation. */
export function SegmentedPill<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: readonly [T, string][];
  value: T;
  onChange: (next: T) => void;
  label: string;
  className?: string;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const activeIndex = Math.max(
    0,
    options.findIndex(([option]) => option === value),
  );

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = PILL_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const nextIndex = (activeIndex + step + options.length) % options.length;
    onChange(options[nextIndex][0]);
    buttons.current[nextIndex]?.focus();
  };

  return (
    <div
      className={className ? `segmented-pill ${className}` : "segmented-pill"}
      role="radiogroup"
      aria-label={label}
      style={{ "--pill-count": options.length } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      {options.map(([option, text], index) => {
        const checked = option === value;
        return (
          <button
            key={option}
            ref={(el) => {
              buttons.current[index] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option)}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

export function NotationSwitch({ value, onChange }: { value: Notation; onChange: (next: Notation) => void }) {
  return <SegmentedPill className="notes-switch" label="Chord view" options={NOTATION_LABELS} value={value} onChange={onChange} />;
}

/** The first item a hold on the key readout opens. */
export const WRITTEN_KEY_ITEM = "Return to original key";
/** The second, there only while Settings' Transpose default is neither the key shown nor the written key. */
export const MY_DEFAULT_ITEM = "Back to my default";

/**
 * Key − and +, and the readout. A tap puts the song back at Settings' Transpose default (`onOriginal`). A hold, the menu
 * key, Shift+F10 or a right-click opens a menu under it: Return to original key, which puts the song in the key it is
 * written in (`onWritten`), then, with `offDefault`, Back to my default, which does what the tap does. Escape or a tap
 * outside closes the menu; a tap on the readout while it is open only closes it.
 */
export function TransposeStrip({
  keyLabel,
  onDown,
  onUp,
  onOriginal,
  onWritten,
  offDefault = false,
}: {
  keyLabel: string;
  onDown: () => void;
  onUp: () => void;
  onOriginal: () => void;
  onWritten: () => void;
  offDefault?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const readout = useRef<HTMLButtonElement>(null);
  const hold = useHold<HTMLButtonElement>(() => setMenu(true));
  const close = useCallback(() => setMenu(false), []);
  const closeToReadout = useCallback(() => {
    setMenu(false);
    readout.current?.focus();
  }, []);
  return (
    <div className="transpose">
      <StepButton label="Transpose down" onClick={onDown} />
      <button
        ref={readout}
        type="button"
        className="key-readout"
        aria-label={`Key ${keyLabel}. Tap for your usual key, hold for the original key.`}
        aria-haspopup="menu"
        aria-expanded={menu}
        {...hold}
        onClick={() => (menu ? closeToReadout() : onOriginal())}
      >
        <span className="key-kicker">KEY</span>
        <span className={keyLabel.length > 18 ? "key-name key-name-long" : "key-name"}>{keyLabel}</span>
      </button>
      <StepButton label="Transpose up" onClick={onUp} />
      {menu ? (
        <KeyMenu
          readout={readout}
          onClose={close}
          onEscape={closeToReadout}
          onWritten={() => {
            closeToReadout();
            onWritten();
          }}
          onDefault={
            offDefault
              ? () => {
                  closeToReadout();
                  onOriginal();
                }
              : undefined
          }
        />
      ) : null}
    </div>
  );
}

const MENU_STEPS: Partial<Record<string, "next" | "back" | "first" | "last">> = { ArrowDown: "next", ArrowUp: "back", Home: "first", End: "last" };

/**
 * The readout's menu, under the strip's left edge. Its first item takes focus as it opens, so the menu key and Enter
 * choose it; Up and Down (round the ends), Home and End move between the items.
 */
function KeyMenu({
  readout,
  onClose,
  onEscape,
  onWritten,
  onDefault,
}: {
  readout: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onEscape: () => void;
  onWritten: () => void;
  onDefault?: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const itemRef = useRef<HTMLButtonElement>(null);
  useEscape(onEscape);
  useEffect(() => itemRef.current?.focus(), []);
  // A press, not a click: the chart takes its own taps and sends no click, and a press anywhere else closes the menu too.
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !readout.current?.contains(target)) onClose();
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [onClose, readout]);
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = MENU_STEPS[event.key];
    const items = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    if (!step || !items.length) return;
    event.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = { next: at + 1, back: at - 1, first: 0, last: items.length - 1 }[step];
    items[(next + items.length) % items.length].focus();
  };
  return (
    <div ref={rootRef} className="menu menu-start key-menu" role="menu" aria-label="Key" onKeyDown={onKeyDown}>
      <button ref={itemRef} type="button" role="menuitem" onClick={onWritten}>
        {WRITTEN_KEY_ITEM}
      </button>
      {onDefault ? (
        <button type="button" role="menuitem" onClick={onDefault}>
          {MY_DEFAULT_ITEM}
        </button>
      ) : null}
    </div>
  );
}

/** A button that opens a menu below it. Escape or a tap outside closes it. */
export function Menu({
  button,
  label,
  className,
  open,
  onToggle,
  onClose,
  align = "end",
  children,
}: {
  button: ReactNode;
  label?: string;
  className: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  align?: "start" | "end";
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    const onClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, [open]);

  return (
    <div className="menu-anchor" ref={rootRef}>
      <button
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
      >
        {button}
      </button>
      {open ? (
        <div className={align === "start" ? "menu menu-start" : "menu"} role="menu">
          {children}
        </div>
      ) : null}
    </div>
  );
}

/** `onEdit` and `onDelete` are there only for a song the player made; without them both items are off, with the reason. */
export function OverflowMenu({
  label,
  size = "compact",
  open,
  onToggle,
  onClose,
  onSongData,
  onEdit,
  onDelete,
  children,
}: {
  label: string;
  size?: "compact" | "shell";
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSongData?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  children?: ReactNode;
}) {
  const noteId = useId();
  const item = (name: string, run: (() => void) | undefined) => (
    <button
      type="button"
      role="menuitem"
      disabled={!run}
      aria-describedby={run ? undefined : noteId}
      onClick={() => {
        onClose();
        run?.();
      }}
    >
      {name}
    </button>
  );

  return (
    <Menu
      button={<DotsIcon />}
      label={label}
      className={size === "shell" ? "icon-btn" : "more-btn"}
      open={open}
      onToggle={onToggle}
      onClose={onClose}
    >
      {children}
      {onSongData ? (
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onSongData();
          }}
        >
          Song timing
        </button>
      ) : null}
      {item("Edit", onEdit)}
      {item("Delete", onDelete)}
      {onEdit && onDelete ? null : (
        <p className="menu-note" id={noteId}>
          Only songs you made can be edited.
        </p>
      )}
    </Menu>
  );
}

/**
 * Live − and + for the scroll while it runs, against the song's own pace. With `readout` the middle shows the speed and a
 * tap puts it back to 100%; without it the percent shows above the pair, and only while it is off 100%.
 * The song-page pill (`readout`) rests as one chip that shows the percent, and a tap opens the same three buttons.
 */
export function SpeedSteps({ className, readout }: { className: string; readout?: boolean }) {
  const [speed, setSpeed] = useScrollSpeed();
  const percent = Math.round(speed * 100);
  if (readout) {
    return (
      <SongSpeedPill
        className={className}
        percent={percent}
        atMin={speed <= SPEED_MIN}
        atMax={speed >= SPEED_MAX}
        onStep={(dir) => setSpeed(stepSpeed(speed, dir))}
        onReset={() => setSpeed(1)}
      />
    );
  }
  return (
    <div className={className} role="group" aria-label="Scroll speed">
      <span className="gig-corner-percent" role="status">
        {percent === 100 ? "" : `${percent}%`}
      </span>
      <StepButton label="Scroll slower" onClick={() => setSpeed(stepSpeed(speed, -1))} disabled={speed <= SPEED_MIN} />
      <StepButton label="Scroll faster" onClick={() => setSpeed(stepSpeed(speed, 1))} disabled={speed >= SPEED_MAX} />
    </div>
  );
}

/**
 * The song's control rows. Key strip and Chords | Nashville | Chords only (on its own row under 430 px), plus the Scroll pill with its caret to the
 * Scroll sheet, the metronome icon, and Send when `onSend` is given. A take puts `take` in row 2's place.
 * While the scroll runs, outside a take, the live speed group shows too.
 */
export function SongControls({
  keyLabel,
  onTransposeDown,
  onTransposeUp,
  onOriginalKey,
  onWrittenKey,
  offDefault,
  notation,
  onNotation,
  scrolling,
  onToggleScroll,
  onScrollSheet,
  onSend,
  take,
}: {
  keyLabel: string;
  onTransposeDown: () => void;
  onTransposeUp: () => void;
  onOriginalKey: () => void;
  onWrittenKey: () => void;
  /** Settings' Transpose default is neither the key shown nor the written key, so the key menu offers Back to my default. */
  offDefault?: boolean;
  notation: Notation;
  onNotation: (next: Notation) => void;
  scrolling: boolean;
  onToggleScroll: () => void;
  onScrollSheet: () => void;
  onSend?: () => void;
  take?: ReactNode;
}) {
  return (
    <div className="controls">
      <div className="control-row">
        <TransposeStrip keyLabel={keyLabel} onDown={onTransposeDown} onUp={onTransposeUp} onOriginal={onOriginalKey} onWritten={onWrittenKey} offDefault={offDefault} />
        <NotationSwitch value={notation} onChange={onNotation} />
      </div>
      {take ?? (
        <div className="control-row">
          <button type="button" className={scrolling ? "scroll-pill is-on" : "scroll-pill"} aria-pressed={scrolling} onClick={onToggleScroll}>
            <PlayIcon />
            Scroll: {scrolling ? "On" : "Off"}
          </button>
          <button type="button" className="scroll-caret" aria-label="Scroll settings" aria-haspopup="dialog" onClick={onScrollSheet}>
            <CaretIcon />
          </button>
          <MetronomeButton />
          {onSend ? (
            <button type="button" className="send-btn" aria-label="Send" onClick={onSend}>
              <SendIcon />
            </button>
          ) : null}
        </div>
      )}
      {scrolling && !take ? <SpeedSteps className="scroll-speed" readout /> : null}
    </div>
  );
}

/**
 * The metronome icon, on or off (COS-112). From off a tap starts it at Settings' Metronome sound and Beat dot pair (the
 * beat dot when both are off); from any running state a tap turns it off. The beat pill in the card's corner steps the
 * four states, and the icon draws whichever is running. On a song with no tempo a tap opens the Tempo sheet at the
 * speed field instead. A hold, or the menu key, opens Settings at its Metronome group and changes nothing. Beside the
 * icon, the speed opens the Tempo sheet's − bpm +. While the beat dot is on, the icon pulses with it on every beat.
 */
export function MetronomeButton() {
  const shared = useSharedMetronome();
  const [sheet, setSheet] = useState<"closed" | "open" | "speed">("closed");
  // Settings imports this file's controls, so it is reached once the app has loaded, not while modules load.
  const hold = useHold<HTMLButtonElement>(() => void import("./settings").then((settings) => settings.openSettings(settings.METRONOME_GROUP)));
  const metronome = shared?.metronome;
  const mode = metronome?.mode ?? "off";
  const speed = metronome?.bpm ?? null;
  const bpm = metronome?.playing ? speed : null;
  const icon = useRef<HTMLButtonElement>(null);
  useIconPulse(icon, metronome);
  return (
    <>
      <button
        ref={icon}
        type="button"
        className="metronome-pill"
        data-stage="metronome"
        data-state={mode}
        aria-pressed={mode !== "off"}
        aria-label={bpm == null ? MODE_NAMES[mode] : `${MODE_NAMES[mode]}, ${bpm} bpm`}
        {...hold}
        onClick={() => {
          if (!metronome) return;
          if (metronome.bpm == null) setSheet("speed");
          else metronome.toggle();
        }}
      >
        <MetronomeIcon mode={mode} />
      </button>
      {speed == null ? null : (
        <button type="button" className="metronome-bpm" aria-label={`Tempo ${speed} bpm`} aria-haspopup="dialog" onClick={() => setSheet("open")}>
          {speed} bpm
        </button>
      )}
      {sheet !== "closed" && shared
        ? createPortal(<MetronomeSheet songTempo={shared.songTempo} metronome={shared.metronome} focusSpeed={sheet === "speed"} onClose={() => setSheet("closed")} />, document.body)
        : null}
    </>
  );
}

function MinusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function PlayIcon() {
  return (
    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
      <path d="M3 1.5v9l8-4.5-8-4.5z" fill="currentColor" />
    </svg>
  );
}

function CaretIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
      <path d="M14.5 1.5 1.5 7l5 2 2 5 6-12.5zM6.5 9l8-7.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function DotsIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.3" fill="currentColor" />
      <circle cx="8" cy="8" r="1.3" fill="currentColor" />
      <circle cx="12.5" cy="8" r="1.3" fill="currentColor" />
    </svg>
  );
}

export function BackIcon() {
  return (
    <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
      <path
        d="M10.5 3.5 5.5 8l5 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
