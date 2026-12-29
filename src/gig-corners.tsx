import { SpeedSteps, TextSizeButtons } from "./controls";
import "./gig-corners.css";

export type TextSteps = { index: number; count: number; onChange: (index: number) => void };

/**
 * The leading phone's corners of the chart, as a zero-height layer that sits on the stage bar's top edge: A− A+ at the
 * left, and while the band's scroll runs, Scroll slower and Scroll faster at the right. The speed is the band's: each tap
 * goes to every phone (`useScrollSpeed`). It goes back to 100% on the next song, and here once this phone stops leading.
 */
export function GigCorners({ text, scrolling }: { text: TextSteps; scrolling: boolean }) {
  return (
    <div className="gig-corners">
      <div className="gig-corner gig-corner-text" role="group" aria-label="Text size">
        <TextSizeButtons index={text.index} count={text.count} onChange={text.onChange} />
      </div>
      {scrolling ? <SpeedSteps className="gig-corner gig-corner-speed" /> : null}
    </div>
  );
}
