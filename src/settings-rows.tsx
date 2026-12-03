import { useId, type ReactNode } from "react";
import { SegmentedPill } from "./controls";

export const SETTINGS_MESSAGES: Record<string, string> = {
  "not-saved": "This phone did not keep that change. It lasts until you close the app.",
};

type RowText = { icon: ReactNode; name: string; help: string };

/** An on/off setting: the whole row is the switch's label, so a tap anywhere on it flips it. */
export function SwitchRow({ icon, name, help, checked, onChange }: RowText & { checked: boolean; onChange: (next: boolean) => void }) {
  const id = useId();
  return (
    <label className="settings-line-row">
      <span className="settings-row-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="settings-row-words">
        <span id={`${id}name`} className="settings-row-name">
          {name}
        </span>
        <span id={`${id}help`} className="settings-row-help">
          {help}
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="settings-switch"
        checked={checked}
        aria-checked={checked}
        aria-labelledby={`${id}name`}
        aria-describedby={`${id}help`}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** A setting with a few named choices, drawn with the pill the song's chord view uses. */
export function PillRow<T extends string>({ icon, name, help, value, options, onChange }: RowText & { value: T; options: readonly [T, string][]; onChange: (next: T) => void }) {
  return (
    <div className="settings-line-row settings-pill-row" role="group" aria-label={name}>
      <span className="settings-row-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="settings-row-words">
        <span className="settings-row-name">{name}</span>
        {help ? <span className="settings-row-help">{help}</span> : null}
      </span>
      <SegmentedPill className="settings-pill" label={name} options={options} value={value} onChange={onChange} />
    </div>
  );
}

const svg = (children: ReactNode) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {children}
  </svg>
);

export const SoundIcon = () => svg(<><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" /></>);
export const DotIcon = () => svg(<><circle cx="12" cy="12" r="3.5" fill="currentColor" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21" /></>);
export const SyncIcon = () => svg(<><circle cx="7" cy="12" r="2.5" fill="currentColor" /><path d="M13 8.5a5 5 0 0 1 0 7M16 6a8.5 8.5 0 0 1 0 12" /></>);
export const METRONOME_BODY = "M8.5 20.5h7L13.6 4.5h-3.2z";
export const METRONOME_ARM = "M12 17l4.5-9.5";
export const StartIcon = () => svg(<><path d={METRONOME_BODY} /><path d={METRONOME_ARM} /></>);
export const ChordsIcon = () => svg(<><path d="M6 4v16M10 4v16M14 4v16M18 4v16M4 8h16" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="16" cy="15.5" r="1.6" fill="currentColor" /></>);

/** The − and + of the song's steppers, so every stepper in the app looks the same. */
export const StepIcon = ({ minus = false }: { minus?: boolean }) => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d={minus ? "M3 8h10" : "M3 8h10M8 3v10"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);
