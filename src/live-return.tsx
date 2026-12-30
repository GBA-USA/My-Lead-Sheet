import { requestLive, type OpenSession } from "./gig-live";
import type { GigPlan } from "./gig-plan-model";
import { openNavMenu } from "./nav-menu";
import type { Route } from "./route";
import "./live-return.css";

/**
 * The live sessions the ☰ menu and the Live button lead to from this screen. A phone that is in one is offered that one
 * alone: entering another while leading ends the first for the whole band. The session whose sheet is on screen is left out.
 */
export function liveOffers(sessions: OpenSession[], route: Route): GigPlan[] {
  const mine = sessions.filter((session) => session.joined);
  const onSheet = route.name === "gig" && route.index !== null ? route.gigId : null;
  return (mine.length > 0 ? mine : sessions).map((session) => session.gig).filter((gig) => gig.gigId !== onSheet);
}

/** The way back to the live session, beside the Settings door on every screen but its stage. With several to choose from it opens the menu, which names each. */
export function LiveButton({ offers }: { offers: GigPlan[] }) {
  if (offers.length === 0) return null;
  const only = offers.length === 1 ? offers[0] : null;
  return (
    <button type="button" className="live-pill" aria-label={only ? `Live, ${only.name}` : `Live, ${offers.length} gigs`} onClick={() => (only ? requestLive(only) : openNavMenu())}>
      <span className="live-pill-dot" aria-hidden="true" />
      <span className="live-pill-word">Live</span>
    </button>
  );
}
