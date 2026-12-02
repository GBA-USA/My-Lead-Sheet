import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { backupLine, type Owner } from "./account";
import type { BackupResult } from "./backup";
import { ConnectionEntry } from "./connection-setting";
import { PRIVACY_HREF } from "./data-kinds";
import { parseMetronomePrefs, type MetronomePrefs } from "./metronome";
import type { PersonalDefaults } from "./personal-settings-model";
import { YourSettings } from "./personal-settings";
import { screenHash, settingsOver } from "./route";
import type { Account } from "./sign-in-methods";
import { THEMES, loadMetronomePrefs, loadTheme, saveTheme, type Theme } from "./storage";
import "./settings.css";

const THEME_NAMES: Record<Theme, string> = {
  stage: "Stage",
  day: "Day",
  "cb-rg": "Red-green safe",
  "cb-by": "Blue-yellow safe",
  contrast: "High contrast",
};

const MESSAGES: Record<string, string> = {
  "not-saved": "This phone did not keep that change. It lasts until you close the app.",
};

const DOOR = ".shell-header [aria-label=Settings]";

/** True while the panel on screen was opened by the door, so closing it is the same step back as the phone's Back. */
let pushed = false;
/** The heading of the group the next panel opens at, as the metronome icon's hold asks. */
let openAt: string | null = null;

export const METRONOME_GROUP = "Metronome";

/** Opens Settings over the screen in use, at the group headed `group` when one is given. */
export function openSettings(group: string | null = null) {
  pushed = true;
  openAt = group;
  window.location.hash = settingsOver(window.location.hash);
}

function closeSettings() {
  if (pushed) history.back();
  else window.location.replace(screenHash(window.location.hash));
}

/** The browser bar takes the theme's background, the same color `index.html` gives it at launch. */
function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(root).getPropertyValue("--bg").trim());
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <path d="M3 5.5h14M3 10h14M3 14.5h14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
      <path d="M5 5l10 10M15 5L5 15" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
      <circle cx="10" cy="7" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M4 16.5c.9-3 3.2-4.5 6-4.5s5.1 1.5 6 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The one door to Settings, upper right on every screen. It is also the account indicator: ☰ and Guest, or the initial.
 * A phone that is signed in but has not heard its account yet, as with no signal, shows the circle without a letter.
 */
export function SettingsDoor({ account, owner, unread }: { account: Account | null; owner: Owner; unread: number }) {
  const initial = account ? (Array.from(account.displayName.trim())[0] ?? Array.from(account.handle)[0] ?? "").toUpperCase() : "";
  const member = owner !== null;
  return (
    <button
      type="button"
      className={member ? "icon-btn gear-btn settings-door is-signed-in" : "icon-btn gear-btn settings-door"}
      aria-label="Settings"
      onClick={() => openSettings()}
    >
      {member ? (
        <span className="settings-door-initial">{initial || <PersonIcon />}</span>
      ) : (
        <>
          <MenuIcon />
          <span className="settings-door-word">Guest</span>
        </>
      )}
      {unread > 0 ? <span className="chat-badge" data-count={unread} /> : null}
    </button>
  );
}

const focusable = (panel: HTMLElement) =>
  [...panel.querySelectorAll<HTMLElement>("button, a[href], input, [tabindex]")].filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0);

/** Settings, slid in from the right over the screen in use, which stays as it was under the dimmed part. */
export function SettingsPanel({
  account,
  backup,
  text,
  personal,
  onPersonal,
  metronome,
  onAccount,
  onFriends,
  onMessages,
}: {
  account: Account | null;
  backup: BackupResult | null;
  text: { base: number; setBase: (index: number) => boolean; sized: number; clear: () => boolean };
  personal: PersonalDefaults;
  onPersonal: (next: PersonalDefaults) => boolean;
  metronome: { prefs: MetronomePrefs; setPrefs: (patch: Partial<MetronomePrefs>) => void };
  onAccount: () => void;
  onFriends: () => void;
  onMessages: () => void;
}) {
  const titleId = useId();
  const lookId = useId();
  const accountId = useId();
  const aboutId = useId();
  const panel = useRef<HTMLDialogElement>(null);
  const [theme, setTheme] = useState(loadTheme);
  const [error, setError] = useState("");
  const saved = (ok: boolean) => setError(ok ? "" : MESSAGES["not-saved"]);

  // The screen under the panel stays mounted, and its own useEscape handlers (a note form, a stage panel) listen on the
  // document too. The panel hears Escape first, in the capture phase, and keeps it from them. When a sheet is open over
  // the panel, Escape does what that sheet's Close does, so only the topmost sheet closes.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const sheets = document.querySelectorAll<HTMLElement>("[role=dialog][aria-modal=true]");
      const top = sheets[sheets.length - 1];
      const close = top?.querySelector<HTMLButtonElement>("[aria-label=Close]");
      if (top && !close) return;
      event.stopPropagation();
      if (close) close.click();
      else closeSettings();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    const group = [...(panel.current?.querySelectorAll<HTMLElement>(".settings-group") ?? [])].find((section) => section.querySelector("h2")?.textContent === openAt);
    openAt = null;
    const first = group ? focusable(group)[0] : undefined;
    const scroller = panel.current;
    if (scroller && group && first) {
      const head = scroller.querySelector<HTMLElement>(".settings-panel-head")?.getBoundingClientRect().bottom ?? scroller.getBoundingClientRect().top;
      scroller.scrollTop += group.getBoundingClientRect().top - head - parseFloat(getComputedStyle(group).marginTop);
      first.focus({ preventScroll: true });
    } else panel.current?.focus();
    return () => {
      pushed = false;
      document.querySelector<HTMLElement>(DOOR)?.focus();
    };
  }, []);

  const trapTab = (event: ReactKeyboardEvent) => {
    if (event.key !== "Tab" || !panel.current) return;
    const parts = focusable(panel.current);
    const first = parts[0];
    const last = parts[parts.length - 1];
    const at = document.activeElement;
    if (event.shiftKey && (at === first || at === panel.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && at === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const pickTheme = (next: Theme) => {
    setTheme(next);
    applyTheme(next);
    saved(saveTheme(next));
  };

  const setClick = (patch: Partial<MetronomePrefs>) => {
    metronome.setPrefs(patch);
    const kept = parseMetronomePrefs(loadMetronomePrefs());
    saved((Object.keys(patch) as (keyof MetronomePrefs)[]).every((name) => kept[name] === patch[name]));
  };

  return (
    <div className="settings-layer">
      <div className="settings-dim" onClick={closeSettings} />
      <dialog open ref={panel} className="settings-panel" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={trapTab}>
        <header className="settings-panel-head">
          <h2 id={titleId}>Settings</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={closeSettings}>
            <CloseIcon />
          </button>
        </header>
        <div className="settings">
          {error ? (
            <p className="settings-error" role="alert">
              {error}
            </p>
          ) : null}
          <section className="settings-group" aria-labelledby={lookId}>
            <h2 id={lookId}>Look</h2>
            <div className="settings-chips" role="group" aria-label="Theme">
              {THEMES.map((option) => (
                <button key={option} type="button" aria-pressed={theme === option} onClick={() => pickTheme(option)}>
                  {THEME_NAMES[option]}
                </button>
              ))}
            </div>
            <div className="settings-sample" role="img" aria-label="Theme sample">
              <span className="settings-sample-chords">
                <span className="is-sure">G</span>
                <span className="is-check">D/F♯</span>
                <span className="is-unsure">Em</span>
              </span>
              <span className="settings-sample-words">Harbor lights are burning</span>
            </div>
          </section>

          <YourSettings
            click={metronome.prefs}
            onClick={setClick}
            textSize={{ index: text.base, sized: text.sized, onChange: (index) => saved(text.setBase(index)), onClear: () => saved(text.clear()) }}
            personal={personal}
            onPersonal={(next) => saved(onPersonal(next))}
          />

          <section className="settings-group" aria-labelledby={accountId}>
            <h2 id={accountId}>Account</h2>
            <div className="settings-rows" role="group" aria-label="Account">
              {account ? (
                <>
                  <p className="settings-note settings-who">
                    Signed in as {account.displayName} · @{account.handle}
                  </p>
                  <button type="button" className="settings-row" onClick={onAccount}>
                    Account
                  </button>
                  <button type="button" className="settings-row" onClick={onFriends}>
                    Friends
                  </button>
                  <button type="button" className="settings-row" onClick={onMessages}>
                    Messages
                  </button>
                  <p className="settings-note" role="status">
                    {backupLine(backup)}
                  </p>
                </>
              ) : (
                <>
                  <p className="settings-note">Sign in to back up your songs, add friends and play with your band.</p>
                  <button type="button" className="settings-row" onClick={onAccount}>
                    Sign in
                  </button>
                </>
              )}
            </div>
          </section>

          <ConnectionEntry />

          <section className="settings-group" aria-labelledby={aboutId}>
            <h2 id={aboutId}>About</h2>
            <a className="settings-row" href={PRIVACY_HREF}>
              Privacy: what we keep and why
            </a>
          </section>
        </div>
      </dialog>
    </div>
  );
}
