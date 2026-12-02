import { useId } from "react";
import { NOTATION_LABELS, TextSizeButtons } from "./controls";
import type { MetronomePrefs, SyncMode } from "./metronome";
import { TRANSPOSE_LIMIT, type PersonalDefaults } from "./personal-settings-model";
import { ChordsIcon, DotIcon, PillRow, SoundIcon, StepIcon, SwitchRow, SyncIcon } from "./settings-rows";
import { TEXT_SCALES } from "./storage";

const CHORD_DEFAULTS = NOTATION_LABELS.filter(([notation]) => notation !== "chords");
const SYNC_MODES: [SyncMode, string][] = [
  ["auto", "Auto"],
  ["on", "On"],
  ["off", "Off"],
];

/** The metronome glyph, drawn as Settings' other row icons are. */
const StartIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M8.5 20.5h7L13.6 4.5h-3.2z" />
    <path d="M12 17l4.5-9.5" />
  </svg>
);

const signed = (semitones: number) => (semitones > 0 ? `+${semitones}` : semitones < 0 ? `−${-semitones}` : "0");

export function YourSettings({
  click,
  onClick,
  textSize,
  personal,
  onPersonal,
}: {
  click: MetronomePrefs;
  onClick: (patch: Partial<MetronomePrefs>) => void;
  textSize: { index: number; sized: number; onChange: (index: number) => void; onClear: () => void };
  personal: PersonalDefaults;
  onPersonal: (next: PersonalDefaults) => void;
}) {
  const metronomeId = useId();
  const sheetsId = useId();
  return (
    <>
      <section className="settings-group" aria-labelledby={metronomeId}>
        <h2 id={metronomeId}>Metronome</h2>
        <div className="settings-lines">
          <SwitchRow icon={<SoundIcon />} name="Metronome sound" help="You hear the click." checked={click.sound} onChange={(sound) => onClick({ sound })} />
          <SwitchRow icon={<DotIcon />} name="Beat dot" help="A dot flashes on the beat." checked={click.indicator} onChange={(indicator) => onClick({ indicator })} />
          <SwitchRow
            icon={<StartIcon />}
            name="Start with each song"
            help="Each song opens with the metronome on, the way these two switches are set."
            checked={click.startWithSong}
            onChange={(startWithSong) => onClick({ startWithSong })}
          />
          <PillRow icon={<SyncIcon />} name="Dot sync" help="Moves the dot to match a slow speaker, like Bluetooth." value={click.syncMode} options={SYNC_MODES} onChange={(syncMode) => onClick({ syncMode })} />
        </div>
      </section>

      <section className="settings-group" aria-labelledby={sheetsId}>
        <h2 id={sheetsId}>Sheets</h2>
        <div className="settings-lines">
          <PillRow icon={<ChordsIcon />} name="Chords" help="For every song you have not switched yourself." value={personal.chordStyle} options={CHORD_DEFAULTS} onChange={(chordStyle) => onPersonal({ ...personal, chordStyle })} />
        </div>
        <div className="settings-field">
          <h3>Text size</h3>
          <div className="settings-step" role="group" aria-label="Text size">
            <TextSizeButtons index={textSize.index} count={TEXT_SCALES.length} onChange={textSize.onChange} />{" "}
            <span className="settings-value settings-size">{Math.round(TEXT_SCALES[textSize.index] * 100)}%</span>{" "}
            <p className="settings-text-sample" aria-label="Text size sample" style={{ fontSize: `calc(16px * ${TEXT_SCALES[textSize.index]})` }}>
              Harbor lights
            </p>
          </div>
          <p className="settings-line" role="status">
            {textSize.sized === 0 ? "Every song opens at this size until you give it its own." : `${textSize.sized === 1 ? "1 song has its own size." : `${textSize.sized} songs have their own size.`} Other songs open near your usual size.`}
          </p>
          {textSize.sized > 0 ? (
            <button type="button" className="settings-row settings-clear" onClick={textSize.onClear}>
              Clear song sizes
            </button>
          ) : null}
        </div>
        <div className="settings-field">
          <h3>Transpose</h3>
          <div className="settings-step" role="group" aria-label="Transpose">
            <button type="button" className="step" aria-label="Transpose default down" disabled={personal.transpose <= -TRANSPOSE_LIMIT} onClick={() => onPersonal({ ...personal, transpose: personal.transpose - 1 })}>
              <StepIcon minus />
            </button>
            <span className="settings-value">{signed(personal.transpose)}</span>
            <button type="button" className="step" aria-label="Transpose default up" disabled={personal.transpose >= TRANSPOSE_LIMIT} onClick={() => onPersonal({ ...personal, transpose: personal.transpose + 1 })}>
              <StepIcon />
            </button>
          </div>
          <p className="settings-note">For an instrument tuned down. Every song you open starts here, and Original Key comes back here.</p>
        </div>
        <p className="settings-note">Your settings stay yours when you join a gig.</p>
      </section>
    </>
  );
}
