import type { Member } from "./bands-model";
import type { GigPlan, GigView } from "./gig-plan-model";

/** The band as the server has it now: who can play, and the session already live on this setlist. */
export type LiveBand = { members: Member[]; running: GigPlan | null };

/** Why the band was read again, in the words each next step shows. A step with no words here has nothing to explain. */
export type Note = Partial<Record<"picking" | "running", string>>;

/**
 * Where the Live sheet is. `lineup[0]` is the starter, always ticked. A lineup travels with the `gigId` it is sent under:
 * a retry of the same lineup is the same session to the server, and a changed lineup is a new ask.
 */
export type Choice =
  | { step: "choice" }
  | { step: "reading"; note: Note }
  | { step: "unread"; problem: string }
  | { step: "picking"; band: LiveBand; lineup: string[]; gigId: string; busy: boolean; problem: string }
  | { step: "running"; band: LiveBand; gig: GigPlan; asked: boolean; busy: boolean; problem: string };

export type ChoiceAction =
  | { type: "back" }
  | { type: "read"; note: Note }
  | { type: "band"; band: LiveBand; me: string; gigId: string }
  | { type: "fresh"; me: string; gigId: string }
  | { type: "toggle"; userId: string; gigId: string }
  | { type: "send" }
  | { type: "asked" }
  | { type: "failed"; problem: string };

const picking = (band: LiveBand, me: string, gigId: string, problem = ""): Choice => ({ step: "picking", band, lineup: [me], gigId, busy: false, problem });

export function choiceReducer(state: Choice, action: ChoiceAction): Choice {
  switch (action.type) {
    case "back":
      return { step: "choice" };
    case "read":
      return { step: "reading", note: action.note };
    case "band": {
      if (state.step !== "reading") return state;
      const { band, me, gigId } = action;
      return band.running
        ? { step: "running", band, gig: band.running, asked: false, busy: false, problem: state.note.running ?? "" }
        : picking(band, me, gigId, state.note.picking);
    }
    case "fresh":
      return state.step === "running" ? picking(state.band, action.me, action.gigId) : state;
    case "toggle": {
      if (state.step !== "picking" || state.busy || action.userId === state.lineup[0]) return state;
      const { userId, gigId } = action;
      const lineup = state.lineup.includes(userId) ? state.lineup.filter((id) => id !== userId) : [...state.lineup, userId];
      return { ...state, lineup, gigId, problem: "" };
    }
    case "send":
      return state.step === "picking" || state.step === "running" ? { ...state, busy: true, problem: "" } : state;
    case "asked":
      return state.step === "running" ? { ...state, asked: true, busy: false } : state;
    case "failed":
      if (state.step === "reading") return { step: "unread", problem: action.problem };
      return state.step === "picking" || state.step === "running" ? { ...state, busy: false, problem: action.problem } : state;
  }
}

/** The session live on this setlist, if the band has one. */
export const runningOn = (gigs: GigView[], setlistId: string): GigPlan | null => gigs.find(({ gig }) => gig.setlistId === setlistId && gig.status === "live")?.gig ?? null;
