import { useState } from "react";
import { useStageLive } from "./gig-live";
import { NO_MENU, useLiveParts } from "./stage-bar";

/** The way out of a live gig, by the word on its button. `exitQuestion` in live-session-menu.tsx has the question each one asks. */
export type Exit = "Leave" | "End";
/** `leads` is undefined until the band's state reaches this phone, which reads Leave: nobody ends a gig before they are known to lead it (EC-170). */
export const exitOf = (leads: boolean | null | undefined, ended: boolean): Exit | null => (ended ? null : leads ? "End" : "Leave");

/**
 * The exit on a live gig's top bar, in the place of a song's ⋯. The question it asks, and what follows the answer, load
 * with the ••• panels, so the main script keeps its size. `ended` is the strip saying the gig is over.
 */
export function LiveExit({ ended }: { ended: boolean }) {
  const live = useStageLive();
  const state = live?.session.view().state;
  const [asked, ask] = useState<Exit | null>(null);
  /** The lead the server said this phone no longer has. The band's next change of leader brings the news here too. */
  const [lost, lose] = useState(-1);
  const [parts, load] = useLiveParts();
  const leads = state && state.leader === live!.me && state.epoch !== lost;
  const exit = live && exitOf(leads, ended);
  return (
    <>
      {exit && (
        <div className="menu-anchor">
          <button
            type="button"
            className="live-exit"
            data-stage="exit"
            aria-haspopup="dialog"
            onClick={() => {
              ask(exit);
              if (!parts) load();
            }}
          >
            {exit}
          </button>
          {asked && !parts && (
            <p className="menu menu-note" role="status">
              {NO_MENU}
            </p>
          )}
        </div>
      )}
      {parts && <parts.ExitAnswer live={live} exit={exit} asked={asked} ask={ask} ended={ended} lose={lose} />}
    </>
  );
}
