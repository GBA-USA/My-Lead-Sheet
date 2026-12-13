import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { CloseMark } from "./close-mark";
import { HOLD_TIP_KEY } from "./data-kinds";
import { useEscape, useHold } from "./hooks";
import { readRaw, writeRaw } from "./storage";
import "./hold-menu.css";

const TIP = { words: "Hold for more", close: "Close tip" };

/**
 * Whether the Hold for more tip is gone: read from the phone once per visit, then kept here. A write the browser
 * refuses still puts it away until the page loads again, with no second write and no reread (EC-29).
 */
let tipGone: boolean | null = null;
const tipWatchers = new Set<() => void>();
const tipShown = () => {
  tipGone ??= readRaw(HOLD_TIP_KEY) !== null;
  return !tipGone;
};
const watchTip = (watcher: () => void) => {
  tipWatchers.add(watcher);
  return () => {
    tipWatchers.delete(watcher);
  };
};
/** The tip goes for good on this phone, for every account: one write, on its close button or the first hold menu. */
function putTipAway() {
  if (!tipShown()) return;
  tipGone = true;
  writeRaw(HOLD_TIP_KEY, "1");
  for (const watcher of tipWatchers) watcher();
}

const TIP_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  margin: "8px 16px 0",
  padding: "0 0 0 14px",
  background: "var(--surface)",
  border: "1px solid var(--panel-border)",
  borderRadius: 12,
  color: "var(--text)",
  fontSize: 15,
};
const TIP_CLOSE_STYLE: CSSProperties = {
  display: "grid",
  placeItems: "center",
  width: 44,
  height: 44,
  flex: "none",
  padding: 0,
  border: "var(--control-border)",
  borderRadius: 999,
  background: "transparent",
  color: "var(--text-dim)",
};

/**
 * One plain line above My Songs or Setlists on a phone that has never opened a hold menu: "Hold for more", and a
 * 44 px close button. Shown once for the whole app; nothing on a server render, which has no phone. `rows` is how many
 * rows the list under it shows: with none there is nothing to hold, so no tip.
 */
export function HoldTip({ rows }: { rows: number }) {
  const shown = useSyncExternalStore(watchTip, tipShown, () => false);
  if (!shown || rows === 0) return null;
  return (
    <div className="hold-tip" role="note" style={TIP_STYLE}>
      {TIP.words}
      <button type="button" className="hold-tip-close" aria-label={TIP.close} style={TIP_CLOSE_STYLE} onClick={putTipAway}>
        <CloseMark />
      </button>
    </div>
  );
}

/** One choice in a hold menu. `danger` colours a choice that removes something. */
export type HoldItem = { label: string; onPick: () => void; danger?: boolean; disabled?: boolean };

/**
 * A row's hold menu. A half-second hold (`useHold`), the menu key, Shift+F10 or a right-click on the row opens it; a
 * tap keeps the row's own action, and a swipe or a lift after the hold opens nothing. Spread `row` on the row's button,
 * give it `setRow` as its ref, and wrap its onClick in `tap`, so a tap on the row while the menu is open only closes it.
 * `rowNode()` is the row (for focus, outside events only). `close()` puts focus back on the row; `dismiss()` closes
 * without moving focus, for a choice that opens something else.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the hook and the menu it drives are one piece
export function useHoldMenu<T extends HTMLElement>() {
  const [open, setOpen] = useState(false);
  const node = useRef<T | null>(null);
  const hold = useHold<T>(() => setOpen(true));
  // The first hold menu anywhere in the app puts the Hold for more tip away.
  useEffect(() => {
    if (open) putTipAway();
  }, [open]);
  const setRow = useCallback((row: T | null) => {
    node.current = row;
  }, []);
  const rowNode = useCallback(() => node.current, []);
  const dismiss = useCallback(() => setOpen(false), []);
  const close = useCallback(() => {
    setOpen(false);
    node.current?.focus({ preventScroll: true });
  }, []);
  const tap = (action: (event: MouseEvent<T>) => void) => (event: MouseEvent<T>) => (open ? close() : action(event));
  return { open, close, dismiss, setRow, rowNode, tap, row: { ...hold, "aria-haspopup": "menu" as const, "aria-expanded": open } };
}

/**
 * The menu under a held row, on a solid surface. It takes focus as it opens; the arrow keys move between its choices.
 * Escape or a press outside it closes it and focus goes back to the row (a press, not a click: a sheet takes its own
 * taps and sends no click). `panel`, when given, stands in for the choices: a confirm step with its own buttons.
 */
export function HoldMenu({
  label,
  items,
  panel,
  row,
  onClose,
}: {
  label: string;
  items: HoldItem[];
  panel?: ReactNode;
  row: () => HTMLElement | null;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  // On open and on each step (the choices, then a confirm), the first control takes focus and the menu comes into view.
  const step = panel ? "panel" : "items";
  useEffect(() => {
    const root = rootRef.current;
    root?.scrollIntoView?.({ block: "nearest" });
    root?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [step]);
  useEffect(() => {
    const onPress = (event: PointerEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || row()?.contains(target)) return;
      onClose();
      // The press's own mousedown, later (after the lift for a finger), moves focus to the page when it lands on
      // nothing focusable. Bring it back to the row then, unless the press focused something of its own.
      const back = () => {
        if (!document.activeElement || document.activeElement === document.body) row()?.focus({ preventScroll: true });
      };
      const later = () => window.setTimeout(back, 0);
      document.addEventListener("pointerup", later, { capture: true, once: true });
      document.addEventListener("click", back, { capture: true, once: true });
      window.setTimeout(() => {
        document.removeEventListener("pointerup", later, true);
        document.removeEventListener("click", back, true);
      }, 1000);
    };
    document.addEventListener("pointerdown", onPress, true);
    return () => document.removeEventListener("pointerdown", onPress, true);
  }, [onClose, row]);

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (panel || !keys.includes(event.key)) return;
    event.preventDefault();
    const choices = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? choices.length - 1
          : (at + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
    choices[next]?.focus();
  };

  return (
    <div ref={rootRef} className="hold-menu" role={panel ? "group" : "menu"} aria-label={label} onKeyDown={onKey}>
      {panel ??
        items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            className={item.danger ? "hold-menu-item danger" : "hold-menu-item"}
            disabled={item.disabled}
            onClick={item.onPick}
          >
            {item.label}
          </button>
        ))}
    </div>
  );
}

/**
 * A hold menu's confirm step: the question, then the choice and Cancel. While `busy` both wait; once it settles the
 * choice takes focus again, so a refusal's `problem` and its retry are one key away.
 */
export function HoldConfirm({
  ask,
  yes,
  busy = false,
  problem,
  onYes,
  onCancel,
}: {
  ask: string;
  yes: string;
  busy?: boolean;
  problem?: string;
  onYes: () => void;
  onCancel: () => void;
}) {
  const yesRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!busy && problem) yesRef.current?.focus({ preventScroll: true });
  }, [busy, problem]);
  return (
    <div className="hold-menu-panel">
      <p className="hold-menu-ask">{ask}</p>
      {problem ? (
        <p className="account-error" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="hold-menu-actions">
        <button ref={yesRef} type="button" className="hold-menu-action danger" disabled={busy} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="hold-menu-action" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
