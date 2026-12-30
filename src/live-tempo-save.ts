import { useEffect } from "react";
import { bandSongRef } from "./band-library-model";
import type { BandMs } from "./band-time";
import { SESSION_ENDED_KEY } from "./data-kinds";
import type { StageLive } from "./gig-live";
import { position, type GigState, type SongKey } from "./gig-state";
import { loadSongDraft, readRaw, saveSongDraft, SIGNED_IN_KEY } from "./storage";
import type { Song, SongRef } from "./types";

const LOOK_MS = 500;
const RETRY_MS = 30_000;
/** A stage that is gone and has had no signal this long belongs to a session this phone has left. */
const ROOM_CLOSED_MS = 10_000;

/**
 * The gig this phone's leader is watched in. It outlives the stage, because the leader may open another screen mid-song.
 * `led` is the song on now, while this phone leads, and the last tempo the band's click ran at in it. `had` is every song
 * seen on stage with a tempo of its own. `say` is null while no stage is up.
 */
type Watch = {
  session: StageLive["session"];
  me: string;
  bandId: string;
  led: { key: SongKey; bpm: number | null } | null;
  had: Set<SongRef>;
  say: ((words: string) => void) | null;
  lostAt: BandMs | null;
};
let watch: Watch | null = null;
let looking: ReturnType<typeof setInterval> | undefined;

/** The last tempo the band's click ran at while this song was on, or null. A click that begins as the next song does is the next song's. */
function tempoPlayed({ current, click }: GigState, key: SongKey, now: BandMs): number | null {
  const on = current.map((step) => step.value === key && step.at <= now).lastIndexOf(true);
  if (on < 0) return null;
  const from = current[on].at;
  const until = current[on + 1]?.at ?? Infinity;
  const played = click.filter((step, i) => step.value && step.at <= now && step.at < until && (click[i + 1]?.at ?? Infinity) > from);
  return played.at(-1)?.value?.bpm ?? null;
}

function look() {
  if (!watch) return;
  const { session, me } = watch;
  const { state, signal } = session.view();
  const now = session.bandNow();
  if (!state || now === null) return;
  watch.lostAt = watch.say || signal ? null : (watch.lostAt ?? now);
  const { song, ended } = position(state, now);
  const over = ended || (watch.lostAt !== null && now - watch.lostAt >= ROOM_CLOSED_MS);
  const leads = state.leader === me && !over;

  const { led } = watch;
  if (led && state.leader === me) led.bpm = tempoPlayed(state, led.key, now) ?? led.bpm;
  if (led && (!leads || led.key !== song.key)) endSong(watch, leads);
  if (leads) watch.led ??= { key: song.key, bpm: null };
  if (over) stopWatching();
}

/** Only the band moving on to another song, `movedOn`, is told on stage, and only when this first try lands. */
function endSong(from: Watch, movedOn: boolean) {
  const { me, bandId, led, had } = from;
  from.led = null;
  if (!led || led.bpm === null) return;
  const { bpm } = led;
  const ref = bandSongRef(bandId, led.key);
  if (had.has(ref) || readRaw(SIGNED_IN_KEY) !== me) return;
  setWaiting(me, { ...waitingFor(me), [ref]: bpm });
  // With the sign-in ended it waits for the next one.
  if (maySend(me)) void send(me, ref, bpm).then((outcome) => outcome === "saved" && movedOn && from.say?.(`Tempo ${bpm} saved to previous song`));
}

function stopWatching() {
  clearInterval(looking);
  watch = null;
}

// ---- tempos the band's copies do not have yet ----

/** The tempos wait as one of the account's unsaved song changes, under a ref no song has, so signing out clears them with the rest. */
const WAITING: SongRef = "live/tempo";
type Waiting = Record<SongRef, number>;

const waitingFor = (owner: string): Waiting => (loadSongDraft(owner, WAITING) as Waiting | undefined) ?? {};
const setWaiting = (owner: string, waiting: Waiting) => saveSongDraft(owner, WAITING, Object.keys(waiting).length ? waiting : null);
const maySend = (owner: string) => readRaw(SIGNED_IN_KEY) === owner && readRaw(SESSION_ENDED_KEY) === null;

const sending = new Set<SongRef>();
let retry: ReturnType<typeof setTimeout> | undefined;

async function send(owner: string, ref: SongRef, bpm: number) {
  if (sending.has(ref)) return "waiting";
  sending.add(ref);
  const [bandId, songId] = ref.split("/");
  // Its own script, so the main one keeps its size. With no signal it may not load.
  const outcome = await import("./band-song-save").then((module) => module.saveBandTempo(owner, bandId, songId, bpm)).catch(() => "waiting" as const);
  sending.delete(ref);
  if (outcome !== "waiting" && maySend(owner)) {
    const { [ref]: held, ...rest } = waitingFor(owner);
    if (held === bpm) setWaiting(owner, rest);
  }
  if (Object.keys(waitingFor(owner)).length) {
    clearTimeout(retry);
    retry = setTimeout(sendWaiting, RETRY_MS);
  }
  return outcome;
}

function sendWaiting() {
  const owner = readRaw(SIGNED_IN_KEY);
  if (owner === null || !maySend(owner)) return;
  for (const [ref, bpm] of Object.entries(waitingFor(owner))) void send(owner, ref as SongRef, bpm);
}

// Checks load the stage in Node, where there is no window.
if (typeof window !== "undefined") {
  window.addEventListener?.("online", sendWaiting);
  document.addEventListener?.("visibilitychange", () => document.visibilityState === "visible" && sendWaiting());
  sendWaiting();
}

/**
 * While this phone leads a live gig, gives a song with no tempo the last one the band played it at, once the band leaves
 * it. Only the band's copy changes, and the server decides whether this player may change it.
 */
export function useLiveTempoSave(live: StageLive | null, song: Pick<Song, "ref" | "tempo"> | null, say: (words: string) => void) {
  useEffect(() => {
    if (!live) return;
    if (watch?.session !== live.session) {
      // Another gig takes this phone, so the song it led in the last one is over.
      if (watch) endSong(watch, false);
      stopWatching();
      watch = { session: live.session, me: live.me, bandId: live.gig.bandId, led: null, had: new Set(), say, lostAt: null };
      looking = setInterval(look, LOOK_MS);
    }
    watch.say = say;
    if (song && song.tempo !== null) watch.had.add(song.ref);
    look();
  });
  useEffect(
    () => () => {
      if (watch) watch.say = null;
    },
    [],
  );
}
