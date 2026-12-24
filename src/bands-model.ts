export type Role = "admin" | "member";
/** `handle` is filled by the Directory (worker/room-members.ts `withHandles`); the Room itself keeps none. */
export type Member = { userId: string; name: string; role: Role; handle?: string; creator?: true };

export type BandSummary = { bandId: string; name: string; role: Role; members: number; created?: boolean; setlists?: number };

export type BandView = { bandId: string; name: string; role: Role; members: Member[]; scrollWithLeader: boolean; createdBy?: string; created?: boolean };

export type BandPreview = { name: string; invitedBy: string; member: boolean };

/** The band's part of a gig pack: only what the whole band shares, never anyone's own songs or timing versions (PLAN.md 7.8). */
export type BandPack = { bandId: string; name: string; scrollWithLeader: boolean };

/** What a band screen says when the server can't be reached. */
export const OFFLINE = "Can't reach the server. Check your connection and try again.";

/** The band screens' own words for each refusal reason. src/bands-sheet.tsx `MESSAGES` adds the code, library and setlist-code words. */
export const BAND_MESSAGES: Record<string, string> = {
  offline: OFFLINE,
  "bad-name": "Give the band a name of up to 40 letters.",
  "not-a-band-code": "That isn't a band code.",
  "not-a-member": "You're not in this band any more.",
  "no-band": "This band isn't there any more.",
  "not-admin": "Only a band admin can do that.",
  "not-creator": "Only the person who created this band can do that.",
  "last-admin": "Make someone else admin first.",
  "not-a-gig-code": "That isn't a gig code.",
  "not-on-lineup": "This gig is for tonight's lineup.",
  "not-allowed": "Only the admin or tonight's leader can do that.",
  "not-found": "That isn't in the band any more.",
  "bad-gig-name": "Give the gig a name of up to 60 letters.",
  "bad-date": "Pick the date of the gig.",
  "gig-date-past": "Pick today or a later day.",
  "is-leader": "The backup leader has to be someone other than the leader.",
  "gig-ended": "That gig is over.",
};
