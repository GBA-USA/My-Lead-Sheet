import { useEffect, useRef, useState } from "react";
import { LIBRARY_MESSAGES } from "./band-library";
import { songFromSent, type WireBandLibrary, type WireBandSong } from "./band-library-model";
import { holdSetlists, libraries, rowsOnPhone, type BandEdit } from "./band-play";
import { BAND_MESSAGES } from "./bands-model";
import { songToChordPro } from "./chordpro";
import { heldFor, holdBandSongs } from "./phone-db";
import { ApiError, api } from "./sign-in-methods";
import { read, READ_TIMEOUT_MS, within } from "./within";

/** What came back from `edit-song`: the band's row, or a refusal. A 409 brings the row that is there now. Status 0 is no answer. */
export type Reply = { row: WireBandSong } | { status: number; reason: string; current?: WireBandSong };

/** Why the band's row is not this save's, in the words the editor shows. */
export const NOT_SAVED_WORDS = {
  "not-yours": LIBRARY_MESSAGES["not-yours"],
  "private-copy": LIBRARY_MESSAGES.private_copy,
  out: BAND_MESSAGES["not-a-member"],
  gone: "That isn't in the band any more.",
  "signed-out": "Sign in to save. Your changes are still here.",
  "no-answer": "No signal. Not saved yet.",
  refused: "The band couldn't take this change. Try again.",
};
export type NotSaved = keyof typeof NOT_SAVED_WORDS;

/**
 * `changed`: someone else's save is there. `ours`: an earlier save of this editor is, and its reply was lost, so the
 * newer text goes on top of it.
 */
export type Outcome = { kind: "saved" | "changed" | "ours"; row: WireBandSong } | { kind: NotSaved };

const REASONS: Record<string, NotSaved> = {
  "not-yours": "not-yours",
  private_copy: "private-copy",
  private_ancestor: "private-copy",
  "not-a-member": "out",
  "no-band": "out",
  "not-found": "gone",
};

const isChart = (row: WireBandSong, chordpro: string) => JSON.stringify(songFromSent(row.song)) === JSON.stringify(songFromSent({ chordpro }));

/** What a reply means. `sent` is every text of this editor the server has not answered for, the one just sent last. */
export function outcomeOf(reply: Reply, sent: readonly string[]): Outcome {
  if ("row" in reply) return { kind: "saved", row: reply.row };
  const { status, reason, current } = reply;
  if (status === 409 && current) {
    if (isChart(current, sent[sent.length - 1])) return { kind: "saved", row: current };
    return { kind: sent.some((text) => isChart(current, text)) ? "ours" : "changed", row: current };
  }
  if (status === 0 || status >= 500) return { kind: "no-answer" };
  if (status === 401) return { kind: "signed-out" };
  return { kind: REASONS[reason] ?? "refused" };
}

/** Sends the chart for the row at rev `base`. No headers in time, or then no body, is no answer, though the save may still land. */
async function sendChart({ bandId, row: { songId } }: { bandId: string; row: Pick<WireBandSong, "songId"> }, base: number, chordpro: string): Promise<Reply> {
  let current: WireBandSong | undefined;
  const send = async (input: string, init: RequestInit) => {
    const reply = await within(fetch(input, init), READ_TIMEOUT_MS);
    const response = new Response(await within(reply.text(), READ_TIMEOUT_MS), { status: reply.status });
    if (response.status === 409) current = ((await response.clone().json().catch(() => null)) as { current?: WireBandSong } | null)?.current;
    return response;
  };
  try {
    const row = await api<WireBandSong>("/api/bands/library/edit-song", { bandId, songId, base, song: { chordpro } }, send);
    // A network's own sign-in page answers 200 with no row in it.
    return typeof row.rev === "number" ? { row } : { status: 0, reason: "offline" };
  } catch (caught) {
    const { status, reason } = caught instanceof ApiError ? caught : new ApiError("offline");
    return { status, reason, current };
  }
}

/**
 * Puts the row the server answered a save with in place of an older one, for the screen and on the phone. The reread
 * also ends any read asked for before the save, which could bring the older row back. A row kept before rows had a rev is the older.
 */
export async function holdRow({ owner, bandId, reread }: Pick<BandEdit, "owner" | "bandId" | "reread">, row: WireBandSong): Promise<void> {
  const rows = libraries.get(`${owner}/${bandId}`) ?? (await rowsOnPhone(owner, bandId));
  const songs = rows.songs.map((song) => (song.songId === row.songId && !(song.rev >= row.rev) ? { ...song, ...row } : song));
  holdSetlists(owner, bandId, { ...rows, songs });
  reread();
  if (rows.bandName && heldFor(owner)) await holdBandSongs(owner, bandId, rows.bandName, songs, rows.aliases).catch(() => {});
}

const noAnswer = (status: number) => status === 0 || status === 401 || status === 429 || status >= 500;
const hasTempo = (row: WireBandSong) => songFromSent(row.song).tempo !== null;

/**
 * Gives the band's row a tempo, only while it has none and this player may change it. The row is read first, so a save
 * whose reply was lost is found there and not sent again. `waiting`: no answer for now, so ask again later.
 */
export async function saveBandTempo(owner: string, bandId: string, songId: string, tempo: number): Promise<"saved" | "dropped" | "waiting"> {
  let library: WireBandLibrary;
  try {
    library = await read<WireBandLibrary>("/api/bands/library", { bandId });
  } catch (caught) {
    return !(caught instanceof ApiError) || noAnswer(caught.status) ? "waiting" : "dropped";
  }
  // A network's own sign-in page answers 200 with no songs in it.
  if (!Array.isArray(library.songs)) return "waiting";
  const row = library.songs.find((song) => song.songId === songId);
  if (!row?.canEdit || hasTempo(row)) return "dropped";
  const reply = await sendChart({ bandId, row }, row.rev, songToChordPro({ ...songFromSent(row.song), tempo }));
  if ("row" in reply) {
    if (!libraries.has(`${owner}/${bandId}`)) holdSetlists(owner, bandId, { ...library, bandName: (await rowsOnPhone(owner, bandId)).bandName });
    await holdRow({ owner, bandId, reread() {} }, reply.row);
    return "saved";
  }
  // Someone else's change got there first. With still no tempo in it, the next try goes on top of it.
  if (reply.status === 409 && reply.current && !hasTempo(reply.current)) return "waiting";
  return noAnswer(reply.status) ? "waiting" : "dropped";
}

/**
 * Saves the song editor's chart, `text`, as the band's row. One save is out at a time and none is queued: with no answer
 * the text stays in the editor, and the next Save sends it again. `latest` is a row someone else saved first. While it
 * is there `save` sends nothing until it is told to replace it. `behind`: the editor opened on a kept edit of an older row.
 */
export function useBandSave(band: BandEdit | undefined, text: string, behind: boolean) {
  const [sending, setSending] = useState(false);
  const [unanswered, setUnanswered] = useState<string[]>([]);
  const [latest, setLatest] = useState<WireBandSong | null>(band && behind ? band.row : null);
  const base = useRef(band?.row.rev ?? 0);
  const typed = useRef(text);
  typed.current = text;
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  /** The outcome, with `still` for a text nobody typed on since and `open` for an editor still up. Null when nothing was sent. */
  const save = async (replace: boolean): Promise<(Outcome & { still: boolean; open: boolean }) | null> => {
    if (!band || sending || (latest && !replace)) return null;
    if (latest) base.current = latest.rev;
    setLatest(null);
    setSending(true);
    let before = unanswered;
    const send = async () => outcomeOf(await sendChart(band, base.current, text), [...before, text]);
    let outcome = await send();
    if (outcome.kind === "ours") {
      base.current = outcome.row.rev;
      before = [];
      outcome = await send();
    }
    if ("row" in outcome) {
      before = [];
      if (outcome.kind === "changed") setLatest(outcome.row);
      else base.current = outcome.row.rev;
    }
    setUnanswered(outcome.kind === "no-answer" ? [...before, text] : before);
    setSending(false);
    return { ...outcome, still: typed.current === text, open: open.current };
  };

  return { sending, unanswered: unanswered.length > 0, latest, save };
}
