import { barTime, beatAt, snap, type BandMs, type Grid, type SnapRule } from "./band-time";

export type UserId = string;
export type SongKey = string;
export type RouteChoice = "auto" | "band_wifi" | "direct_cell" | "server";

/** Why the leader holds this epoch, fixed when the epoch began. Two take-overs of one epoch go to the admin, then the backup, then anyone else. */
export type Claim = "admin" | "backup" | "other";

export interface Step<T> {
  at: BandMs;
  value: T;
  /** On the click only, with no grid: it ran into a song with no known tempo, so the song's first tempo starts it again at this many beats a bar. */
  waits?: number;
}

/** Sorted by `at`. A new change replaces only the steps at or after its own `at`, so what phones show before it never moves. */
export type Timeline<T> = Step<T>[];

/** At `startAt` the chart is `fromSec` plan seconds in, then moves `rate` plan seconds per band second, as scroll-timing's clock counts them. */
export interface Scroll {
  version: string | null;
  startAt: BandMs;
  fromSec: number;
  rate: number;
}

interface Shown {
  order: Timeline<SongKey[]>;
  current: Timeline<SongKey>;
  section: Timeline<number | null>;
  click: Timeline<Grid | null>;
  scroll: Timeline<Scroll | null>;
}

/** Semitones from each song as written, for the songs moved from it. */
export type SongKeys = Record<SongKey, number>;

/**
 * A field's last change: its band time, and whose stretch of leading made it. A tempo moves the scroll it finds and an
 * undo puts one back, so each only carries on an earlier change of that field, `from`, or null for how the gig began.
 */
export interface Version {
  at: BandMs;
  epoch: number;
  by: UserId;
  from?: Version | null;
}

export interface GigState extends Shown {
  /** The band's key for each song, from the setlist and then the leader. A state stored before keys were shared has none. */
  keys?: SongKeys;
  gigId: string;
  /** The clock every time in this state is on: the Room's, or with none, the clock of the leader who began it. */
  clock?: "room";
  rev: number;
  epoch: number;
  status: "live" | "ended";
  route: RouteChoice;
  scrollAlong: boolean;
  leader: UserId;
  claim: Claim;
  backup: UserId | null;
  admin: UserId;
  lineup: UserId[];
  handoff: { to: UserId; until: BandMs } | null;
  changedAt: BandMs;
  recentOps: string[];
  last: { opId: string; key: string; at: BandMs; before: Shown & Pick<GigState, "keys" | "changed"> } | null;
  /** The last change of each field, by its name, and of each song's key, by `keyField`. A change of leader is none. A field not changed yet, or changed before versions were kept, has none. */
  changed?: Record<string, Version>;
}

type Move =
  /** With the song's `tempo` a running click carries on into it. An op from an older build has none, and stops the click. */
  | { kind: "goTo"; key: SongKey; tempo?: { bpm: number | null; beatsPerBar: number } }
  | { kind: "section"; index: number }
  | { kind: "countIn"; bpm: number; beatsPerBar: number; bars: number; version: string | null; rate: number }
  | { kind: "tempo"; bpm: number }
  | { kind: "stop" }
  | { kind: "scrollStart"; version: string | null; rate: number; fromSec: number }
  | { kind: "scrollStop" }
  | { kind: "reorder"; order: SongKey[] }
  | { kind: "key"; song: SongKey; semitones: number };

type Control =
  | { kind: "undo"; target: string }
  | { kind: "handOff"; to: UserId }
  | { kind: "accept" }
  | { kind: "takeOver" }
  | { kind: "setBackup"; userId: UserId | null }
  | { kind: "setLineup"; lineup: UserId[] }
  | { kind: "end" };

export type Op = { opId: string; epoch: number } & (Move | Control);

export type Refusal =
  | "ended"
  | "repeat"
  | "stale-epoch"
  | "not-allowed"
  | "same-target"
  | "unknown-song"
  | "changes-songs"
  | "out-of-range"
  | "not-running"
  | "song-pending"
  | "too-late"
  | "not-on-lineup"
  | "offer-expired";

export type Outcome = { ok: true; state: GigState } | { ok: false; refused: Refusal };

/** A key moves a song less than an octave either way. */
const MAX_SEMITONES = 11;
const HANDOFF_WAIT_MS = 30_000;
const IDLE_END_MS = 8 * 3_600_000;
const RECENT_OPS = 64;

function valueAt<T>(steps: Timeline<T>, t: BandMs): T {
  let value = steps[0].value;
  for (const step of steps) if (step.at <= t) value = step.value;
  return value;
}
/** A timeline's last step: the value a change already on its way will land on. */
export const latest = <T>(steps: Timeline<T>): T => steps[steps.length - 1].value;
/** The beats a bar of a click that waits for its song's tempo, or null while it runs or is stopped. */
export const clickWaits = ({ click }: Pick<GigState, "click">): number | null => click[click.length - 1].waits ?? null;
const still = <T>(value: T, at: BandMs): Timeline<T> => [{ at, value }];

const SHOWN = ["order", "current", "section", "click", "scroll"] as const;
/** The leader's own: a new leader starts these afresh. */
const LEADS = ["handoff", "last"] as const;
const FIELDS: readonly string[] = [...SHOWN, "lineup", "backup", "status", ...LEADS];
const KEY = "key:";
const keyField = (song: SongKey) => KEY + song;

type Fields = Partial<GigState>;
/**
 * Each field any of these copies holds. A song put back as written has no key, only the version of that change. Versions
 * come from other phones, so a name there that is no shared field, such as who leads, moves nothing.
 */
const fieldsOf = (...copies: Fields[]) => [
  ...new Set([...FIELDS, ...copies.flatMap((copy) => [...Object.keys(copy.keys ?? {}).map(keyField), ...Object.keys(copy.changed ?? {}).filter((name) => name.startsWith(KEY))])]),
];
/** The fields a move changes, and an undo puts back. */
const shownIn = (...copies: Fields[]) => fieldsOf(...copies).filter((field) => SHOWN.some((shown) => shown === field) || field.startsWith(KEY));
const read = (from: Fields, field: string): unknown => (field.startsWith(KEY) ? from.keys?.[field.slice(KEY.length)] : from[field as keyof GigState]);

/** `to` with this field, and its version, as `from` has them. */
function carry<T extends Fields>(to: T, from: Fields, field: string, version = from.changed?.[field]): T {
  const set = <V>(record: Record<string, V> | undefined, name: string, value: V | undefined) => {
    const { [name]: _was, ...rest } = record ?? {};
    return value === undefined ? rest : { ...rest, [name]: value };
  };
  const value = read(from, field);
  const moved = field.startsWith(KEY) ? { keys: set(to.keys, field.slice(KEY.length), value as number | undefined) } : { [field]: value };
  return { ...to, ...moved, changed: set(to.changed, field, version) };
}
const carryAll = <T extends Fields>(to: T, from: Fields, fields: string[]): T => fields.reduce((out, field) => carry(out, from, field), to);

type Lead = Pick<Version, "epoch" | "by">;
const isBy = (version: Version, lead: Lead) => version.epoch === lead.epoch && version.by === lead.by;
const sameChange = (a?: Version | null, b?: Version | null) => a === b || (!!a && !!b && a.at === b.at && isBy(a, b));
const sameVersion = (a?: Version, b?: Version) => sameChange(a, b) && sameValue(a?.from, b?.from);
/** Whether any change made this, or it is how the gig began, or from before versions. */
const isMade = (version?: Version | null): boolean => !!version && (version.from === undefined || isMade(version.from));

/** One leader's changes go in the order they were made. Between two leaders, carrying on a change does not beat one made after it. */
function later(a?: Version | null, b?: Version | null): boolean {
  if (!a || !b) return !!a;
  if (isBy(a, b) && a.at !== b.at) return a.at > b.at;
  const [ours, theirs] = [a.from === undefined ? a : a.from, b.from === undefined ? b : b.from];
  if ((ours !== a || theirs !== b) && !sameChange(ours, theirs)) return later(ours, theirs);
  return a.at > b.at;
}

type Held = { copy: Fields; version: Version };

/**
 * The copy that holds the last change of a field while `lead` leads, and the version it goes on with. Where the leader
 * only carried on a change and another one was made after that, the leader carries on that one instead. The version stays
 * the leader's, so its changes keep one order on every phone.
 */
function lastChange(field: string, lead: Lead, copies: Fields[]): Held | null {
  const held = copies.flatMap((copy): Held[] => (copy.changed?.[field] ? [{ copy, version: copy.changed[field] }] : []));
  const newest = (some: Held[]) => some.reduce<Held | null>((found, one) => (found && !later(one.version, found.version) ? found : one), null);
  const own = newest(held.filter(({ version }) => isBy(version, lead)));
  if (!own) return newest(held);
  // What the leader carries on elsewhere may be a change this copy of its own had not heard of.
  const others = held.flatMap(({ copy, version }): Held[] => (!isBy(version, lead) ? [{ copy, version }] : version.from ? [{ copy, version: version.from }] : []));
  const { from } = own.version;
  // Two leaders who carry on the same change stand side by side, so there the later one counts.
  const over = (version: Version) => (from !== undefined && version.from !== undefined && sameChange(version.from, from) ? version.at > own.version.at : later(version, from === undefined ? own.version : from));
  const under = newest(others.filter(({ version }) => over(version)));
  if (!under) return own;
  return from === undefined ? under : { copy: under.copy, version: { ...own.version, from: under.version } };
}

/** Marks what `next` changed, later than everything `state` knows of. `carriesOn` is the copy whose change of a field goes on, if one does. */
function stamp(state: GigState, next: GigState, now: BandMs, carriesOn: (field: string) => Fields | null = () => null): GigState {
  const known = Math.max(state.changedAt, ...Object.values(state.changed ?? {}).map((version) => version.at));
  const version: Version = { at: Math.max(now, known + 1) as BandMs, epoch: next.epoch, by: next.leader };
  const moved = fieldsOf(state, next).filter((field) => read(state, field) !== read(next, field));
  return { ...next, changed: { ...next.changed, ...Object.fromEntries(moved.map((field) => {
    const earlier = carriesOn(field);
    const found = earlier?.changed?.[field];
    // The leader's own carried-on change is one with this.
    return [field, earlier ? { ...version, from: found && found.from !== undefined && isBy(found, version) ? found.from : (found ?? null) } : version];
  })) } };
}

/** Keeps the step shown at `now` and everything after it; older steps are history. */
function put<T>(steps: Timeline<T>, value: T, at: BandMs, now: BandMs, waits?: number): Timeline<T> {
  const kept = steps.filter((step) => step.at < at);
  const shownNow = kept.reduce((found, step, i) => (step.at <= now ? i : found), 0);
  return [...kept.slice(shownNow), { at, value, ...(waits === undefined ? {} : { waits }) }];
}

/** The click from a song change on: a click that runs, or waits for a tempo, takes the new song's, and a stopped one stays stopped. */
function clickInto(state: GigState, tempo: (Move & { kind: "goTo" })["tempo"], at: BandMs, now: BandMs): Timeline<Grid | null> {
  if (!tempo || (!latest(state.click) && clickWaits(state) === null)) return put(state.click, null, at, now);
  const { bpm, beatsPerBar } = tempo;
  return bpm === null ? put(state.click, null, at, now, beatsPerBar) : put(state.click, { bpm, beatsPerBar, startAt: at, firstBar: 0 }, at, now);
}

const CLAIM_ORDER: Record<Claim, number> = { admin: 0, backup: 1, other: 2 };
const claimOf = (s: { admin: UserId; backup: UserId | null }, by: UserId): Claim => (by === s.admin ? "admin" : by === s.backup ? "backup" : "other");

export function startGig(plan: {
  gigId: string;
  order: SongKey[];
  leader: UserId;
  admin: UserId;
  backup: UserId | null;
  lineup: UserId[];
  route: RouteChoice;
  scrollAlong: boolean;
  keys?: SongKeys;
  /** Whose clock `now` was read from: the Room's by default. */
  clock?: "room" | "phone";
  now: BandMs;
}): GigState {
  const { now, order, clock = "room", ...rest } = plan;
  return {
    ...rest,
    ...(clock === "room" ? { clock } : {}),
    claim: claimOf(plan, plan.leader),
    backup: plan.backup === plan.leader ? null : plan.backup,
    rev: 0,
    epoch: 0,
    status: "live",
    order: still(order, now),
    current: still(order[0], now),
    section: still(null, now),
    click: still(null, now),
    scroll: still(null, now),
    handoff: null,
    changedAt: now,
    recentOps: [],
    last: null,
  };
}

/** The band's key for `song`, in a session or a gig's pack: semitones from the song as written. */
export const semitonesOf = ({ keys }: Pick<GigState, "keys">, song: SongKey): number => keys?.[song] ?? 0;

export const runningScroll = (state: GigState, t: BandMs) => {
  const scroll = valueAt(state.scroll, t);
  return scroll && t >= scroll.startAt ? scroll : null;
};

function retime(scroll: Scroll, from: Grid, to: Grid): Scroll {
  const rate = (scroll.rate * to.bpm) / from.bpm;
  if (scroll.startAt > to.startAt) return { ...scroll, rate, startAt: barTime(to, beatAt(from, scroll.startAt)!.bar) };
  return { ...scroll, rate, startAt: to.startAt, fromSec: scroll.fromSec + (scroll.rate * (to.startAt - scroll.startAt)) / 1000 };
}

/** The band's latest grid when it starts after `t`: a count-in waiting in a Stop's silence, or behind the grid running at `t` once the lead has shrunk. */
function waitingAfter(click: Timeline<Grid | null>, t: BandMs): BandMs | null {
  const last = click[click.length - 1];
  return last.value && last.at > t ? last.at : null;
}

/** Start scroll waits for the downbeat after the count-in, and tempo changes the grid the band ends on, so both count from a grid still waiting to start. */
const FOLLOWS_WAITING: Record<SnapRule, boolean> = { song: false, section: false, countIn: false, stop: false, scroll: true, tempo: true };

/** A grid starts at its step's `at`. A pending count-in or tempo before the candidate re-snaps on its own grid; a pending Stop does not, so the rule keeps counting the grid it stops. */
export function snapOn(click: Timeline<Grid | null>, rule: SnapRule, earliest: BandMs): BandMs {
  const from = (FOLLOWS_WAITING[rule] ? waitingAfter(click, earliest) : null) ?? earliest;
  let t = snap(rule, from, valueAt(click, from));
  for (const step of click) if (step.at > from && step.at <= t && step.value) t = snap(rule, step.at, step.value);
  return t;
}

type Change = { at: BandMs; fields: Partial<Shown & Pick<GigState, "keys">> } | Refusal;

function move(state: GigState, op: Move, now: BandMs, lead: number): Change {
  const earliest = (now + lead) as BandMs;
  const at = (rule: SnapRule) => snapOn(state.click, rule, earliest);
  const order = latest(state.order);
  switch (op.kind) {
    case "goTo": {
      if (!order.includes(op.key)) return "unknown-song";
      if (latest(state.current) === op.key) return "same-target";
      const t = at("song");
      return {
        at: t,
        fields: {
          current: put(state.current, op.key, t, now),
          section: put(state.section, null, t, now),
          click: clickInto(state, op.tempo, t, now),
          scroll: put(state.scroll, null, t, now),
        },
      };
    }
    case "section": {
      if (latest(state.section) === op.index) return "same-target";
      const t = at("section");
      // The chips name the song on screen, so a section landing after a pending song change would turn the next song mid-chart.
      // With a click running a section lands a beat before a bar line, so landing on the song's bar line means it fell past the stopped click.
      const song = state.current[state.current.length - 1];
      const late = t > song.at || (t === song.at && valueAt(state.click, now) !== null);
      if (song.at > now && late) return "song-pending";
      const section = put(state.section, op.index, t, now);
      // A song change still to land opens its song at the top, after this section has shown.
      return { at: t, fields: { section: song.at > t ? [...section, { at: song.at, value: null }] : section } };
    }
    case "countIn": {
      const t = at("countIn");
      const click: Grid = { bpm: op.bpm, beatsPerBar: op.beatsPerBar, startAt: t, firstBar: -op.bars };
      const fields: Partial<Shown> = { click: put(state.click, click, t, now) };
      // The band's setting: a count-in starts the scroll too. With it off, a scroll already running goes on as it was.
      if (state.scrollAlong) fields.scroll = put(state.scroll, { version: op.version, startAt: barTime(click, 0), fromSec: 0, rate: op.rate }, t, now);
      return { at: t, fields };
    }
    case "tempo": {
      const grid = latest(state.click);
      const waits = clickWaits(state);
      if (waits !== null) {
        const t = Math.max(earliest, state.click[state.click.length - 1].at) as BandMs;
        return { at: t, fields: { click: put(state.click, { bpm: op.bpm, beatsPerBar: waits, startAt: t, firstBar: 0 }, t, now) } };
      }
      if (!grid) return "not-running";
      if (grid.bpm === op.bpm) return "same-target";
      const t = at("tempo");
      const click: Grid = { ...grid, bpm: op.bpm, startAt: t, firstBar: beatAt(grid, t)!.bar };
      const scroll = latest(state.scroll);
      const fields: Partial<Shown> = { click: put(state.click, click, t, now) };
      // With no scroll there is nothing to retime, and this is no change of it.
      if (scroll) fields.scroll = put(state.scroll, retime(scroll, grid, click), t, now);
      return { at: t, fields };
    }
    case "stop": {
      if (!valueAt(state.click, earliest) && !waitingAfter(state.click, earliest) && clickWaits(state) === null && !runningScroll(state, earliest)) return "not-running";
      const t = at("stop");
      return { at: t, fields: { click: put(state.click, null, t, now), scroll: put(state.scroll, null, t, now) } };
    }
    case "scrollStart": {
      const t = at("scroll");
      const scroll = { version: op.version, startAt: t, fromSec: op.fromSec, rate: op.rate };
      return { at: t, fields: { scroll: put(state.scroll, scroll, t, now) } };
    }
    case "scrollStop":
      // It takes back a start still waiting for its bar line too, and leaves the click.
      if (!latest(state.scroll)) return "not-running";
      return { at: earliest, fields: { scroll: put(state.scroll, null, earliest, now) } };
    case "reorder": {
      const same = op.order.length === order.length && new Set(op.order).size === order.length && order.every((key) => op.order.includes(key));
      if (!same) return "changes-songs";
      if (op.order.every((key, i) => key === order[i])) return "same-target";
      return { at: earliest, fields: { order: put(state.order, op.order, earliest, now) } };
    }
    case "key":
      if (!order.includes(op.song)) return "unknown-song";
      if (!Number.isInteger(op.semitones) || Math.abs(op.semitones) > MAX_SEMITONES) return "out-of-range";
      if (semitonesOf(state, op.song) === op.semitones) return "same-target";
      // Each phone shows it as it arrives, so a second step counts from the key on screen.
      return { at: earliest, fields: { keys: { ...state.keys, [op.song]: op.semitones } } };
  }
}

/** `reduce` runs on the leader's phone, the admin's setBackup included; only takeOver and accept run on the taker's. So each (epoch, leader) has one writer. */
const led = (state: GigState, by: UserId) => by === state.leader;
const MAY: Record<Op["kind"], (state: GigState, by: UserId) => boolean> = {
  goTo: led,
  section: led,
  countIn: led,
  tempo: led,
  stop: led,
  scrollStart: led,
  scrollStop: led,
  reorder: led,
  key: led,
  undo: led,
  handOff: led,
  setLineup: led,
  end: led,
  setBackup: (s, by) => by === s.leader || by === s.admin,
  accept: (s, by) => by === s.handoff?.to,
  takeOver: (s, by) => by !== s.leader && (by === s.admin || by === s.backup),
};

const lead = (state: GigState, by: UserId): Partial<GigState> => ({
  leader: by,
  epoch: state.epoch + 1,
  claim: claimOf(state, by),
  backup: state.backup === by ? null : state.backup,
  handoff: null,
  last: null,
});

function control(state: GigState, op: Control, by: UserId, now: BandMs): Partial<GigState> | Refusal {
  switch (op.kind) {
    case "undo": {
      const last = state.last;
      if (!last || last.opId !== op.target) return "not-allowed";
      if (now >= last.at) return "too-late";
      // Only what the undone change itself moved, and only where no other change has landed over it since.
      const moved = shownIn(state, last.before).filter((field) => sameChange(state.changed?.[field], state.changed?.last));
      return { ...carryAll(state, last.before, moved), last: null };
    }
    case "handOff":
      if (!state.lineup.includes(op.to) || op.to === state.leader) return "not-on-lineup";
      return { handoff: { to: op.to, until: (now + HANDOFF_WAIT_MS) as BandMs } };
    case "accept":
      if (now >= state.handoff!.until) return "offer-expired";
      return lead(state, by);
    case "takeOver":
      return lead(state, by);
    case "setBackup":
      if (op.userId !== null && (!state.lineup.includes(op.userId) || op.userId === state.leader)) return "not-on-lineup";
      if (op.userId === state.backup) return "same-target";
      return { backup: op.userId };
    case "setLineup":
      if (!op.lineup.includes(state.leader)) return "not-on-lineup";
      return {
        lineup: op.lineup,
        backup: state.backup && op.lineup.includes(state.backup) ? state.backup : null,
        handoff: state.handoff && op.lineup.includes(state.handoff.to) ? state.handoff : null,
      };
    case "end":
      return { status: "ended" };
  }
}

const MOVES: Record<Move["kind"], true> = { goTo: true, section: true, countIn: true, tempo: true, stop: true, scrollStart: true, scrollStop: true, reorder: true, key: true };
const isMove = (op: Op): op is Op & Move => op.kind in MOVES;

const opKey = ({ opId: _id, epoch: _epoch, ...rest }: Op) => JSON.stringify(rest);

export function reduce(state: GigState, op: Op, ctx: { by: UserId; now: BandMs; lead: number }): Outcome {
  const { by, now, lead } = ctx;
  if (state.status === "ended" || now - state.changedAt >= IDLE_END_MS) return { ok: false, refused: "ended" };
  if (state.recentOps.includes(op.opId)) return { ok: false, refused: "repeat" };
  if (op.epoch !== state.epoch) return { ok: false, refused: "stale-epoch" };
  if (!MAY[op.kind](state, by)) return { ok: false, refused: "not-allowed" };

  let changes: Partial<GigState>;
  if (isMove(op)) {
    const key = opKey(op);
    if (state.last && state.last.key === key && now < state.last.at) return { ok: false, refused: "same-target" };
    const change = move(state, op, now, lead);
    if (typeof change === "string") return { ok: false, refused: change };
    const before = { order: state.order, current: state.current, section: state.section, click: state.click, scroll: state.scroll, keys: state.keys, changed: state.changed };
    changes = { ...change.fields, last: { opId: op.opId, key, at: change.at, before } };
  } else {
    const change = control(state, op, by, now);
    if (typeof change === "string") return { ok: false, refused: change };
    changes = change;
  }
  const next: GigState = {
    ...state,
    ...changes,
    rev: state.rev + 1,
    changedAt: now,
    recentOps: [...state.recentOps, op.opId].slice(-RECENT_OPS),
  };
  const carriesOn = (field: string) => (op.kind === "undo" ? state.last!.before : op.kind === "tempo" && field === "scroll" ? state : null);
  return { ok: true, state: next.epoch === state.epoch ? stamp(state, next, now, carriesOn) : next };
}

/** The room lets a player in, as the leader's own change would. */
export const withPlayer = (state: GigState, userId: UserId): GigState =>
  stamp(state, { ...state, lineup: [...state.lineup, userId], rev: state.rev + 1 }, state.changedAt);

export type Received = "applied" | "duplicate" | "old" | "old-epoch" | "lost-tie" | "other-gig";

const LOSES: Received[] = ["old-epoch", "lost-tie", "lost-tie"];

const endedRank = (s: GigState) => (s.status === "ended" ? 1 : 0);

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const newestOp = (state: GigState) => state.recentOps[state.recentOps.length - 1];

/** The room lets players in with no op, so on a state from before versions only the list itself shows it. */
const lineupMissed = (held: GigState, state: GigState) => held.lineup.some((id) => !state.lineup.includes(id));

/**
 * The fields the versions say nothing about, as on states saved before there were any, that `local` keeps when a new
 * leader's copy arrives. The copies' ops tell: a leader's copies form a chain, so a new leader that has not seen the
 * newest op held here took over from an older copy, and its unmarked fields are the old ones.
 */
function unmarkedKept(local: GigState, incoming: GigState): string[] {
  const newest = newestOp(local);
  const missed = newest !== undefined && !incoming.recentOps.includes(newest);
  return fieldsOf(local, incoming).filter((field) => {
    if (LEADS.some((own) => own === field)) return false;
    const [ours, theirs] = [local.changed?.[field], incoming.changed?.[field]];
    const told = !sameVersion(ours, theirs) && (isMade(ours) || isMade(theirs));
    if (told || sameValue(read(local, field), read(incoming, field))) return false;
    if (field === "status") return local.status === "ended";
    if (field === "lineup") return lineupMissed(local, incoming);
    // Whoever leads is not the backup on that copy. That comes and goes with the lead, so it is no change of the backup.
    if (field === "backup" && [local, incoming].some((one, i) => one.backup === null && [incoming, local][i].backup === one.leader)) return false;
    return missed;
  });
}

/**
 * `state` with each later change that `other` holds, one rev past both, so a phone holding either takes it. With none it
 * is `state` as it is. `unmarked` fields are kept from `other` though no version says so.
 */
function merge(state: GigState, other: GigState, unmarked: string[]): GigState {
  const sameLead = state.epoch === other.epoch && state.leader === other.leader;
  // What an undo went back to is on the copy that holds the undone change, under it.
  const copies = [state, other, state.last?.before, other.last?.before].filter((copy) => !!copy);
  let merged = state;
  for (const field of fieldsOf(...copies)) {
    if (!sameLead && LEADS.some((own) => own === field)) continue;
    const newest = lastChange(field, { epoch: state.epoch, by: state.leader }, copies);
    if (newest && !sameVersion(newest.version, state.changed?.[field])) merged = carry(merged, newest.copy, field, newest.version);
  }
  // A field kept from before versions gets one here, so a phone can tell it from the new leader's own.
  for (const field of unmarked) merged = carry(merged, other, field, other.changed?.[field] ?? { at: other.changedAt, epoch: other.epoch, by: other.leader });
  // A backup who leads is off that copy with no change of the field, so a copy that still names one at that version is right.
  const named = merged.changed?.backup && [state, other].find((copy) => copy.backup && sameVersion(copy.changed?.backup, merged.changed?.backup));
  if (named && merged.backup === null && named.backup !== merged.leader) merged = { ...merged, backup: named.backup };
  const last = merged.last && undoable(merged.last, merged.changed?.last, copies);
  if (merged === state && last === state.last) return state;

  // The newest op stays last, for `unmarkedKept`.
  const [older, newer] = sameLead && !state.recentOps.includes(newestOp(other)) ? [state, other] : [other, state];
  return {
    ...merged,
    backup: merged.backup === merged.leader ? null : merged.backup,
    rev: Math.max(state.rev, other.rev) + 1,
    changedAt: Math.max(state.changedAt, other.changedAt) as BandMs,
    recentOps: [...older.recentOps.filter((id) => !newer.recentOps.includes(id)), ...newer.recentOps].slice(-RECENT_OPS),
    last,
  };
}

/** Undo goes back to what the band had, so a change the leader had not heard of goes under the one it can undo. */
function undoable(last: NonNullable<GigState["last"]>, made: Version | undefined, copies: Fields[]): GigState["last"] {
  let { before } = last;
  for (const copy of copies)
    for (const field of made ? shownIn(copy) : []) {
      const version = copy.changed?.[field];
      if (later(made, version) && later(version, before.changed?.[field])) before = carry(before, copy, field);
    }
  return before === last.before ? last : { ...last, before };
}

/**
 * Who leads is ordered by (higher epoch, earlier claim, lower leader id), so a take-over wins even when the cut-off old
 * leader counted more revs. Under one leader an ended copy comes first, so the room's ends a phone that holds a tap the
 * room never took, and then the higher rev.
 *
 * What is shown is not the new leader's to replace: each field keeps its later change, whichever copy holds it. A copy
 * that wins and holds every later change is taken as it is.
 */
export function receive(local: GigState | null, incoming: GigState): { state: GigState; result: Received } {
  if (!local) return { state: incoming, result: "applied" };
  if (incoming.gigId !== local.gigId) return { state: local, result: "other-gig" };
  const leads = [
    incoming.epoch - local.epoch,
    CLAIM_ORDER[local.claim] - CLAIM_ORDER[incoming.claim],
    incoming.leader < local.leader ? 1 : incoming.leader > local.leader ? -1 : 0,
  ];
  const first = leads.findIndex((gap) => gap !== 0);
  if (first !== -1) {
    if (leads[first] < 0) return { state: local, result: LOSES[first] };
    return { state: incoming.status === "ended" ? incoming : merge(incoming, local, unmarkedKept(local, incoming)), result: "applied" };
  }

  const ended = endedRank(incoming) - endedRank(local);
  if (ended > 0) return { state: incoming, result: "applied" };
  if (ended < 0) return { state: local, result: "old" };
  const ahead = incoming.rev > local.rev;
  const [winner, other] = ahead ? [incoming, local] : [local, incoming];
  const letIn = ahead && sameVersion(winner.changed?.lineup, other.changed?.lineup) && lineupMissed(other, winner);
  const merged = merge(winner, other, letIn ? ["lineup"] : []);
  if (merged !== local) return { state: merged, result: "applied" };
  return { state: local, result: incoming.rev === local.rev ? "duplicate" : "old" };
}

export interface Position {
  song: { key: SongKey; index: number };
  section: number | null;
  beat: { bar: number; beat: number } | null;
  scroll: { version: string | null; planSec: number } | null;
  ended: boolean;
}

export function position(state: GigState, t: BandMs): Position {
  const grid = valueAt(state.click, t);
  const scroll = runningScroll(state, t);
  const key = valueAt(state.current, t);
  return {
    song: { key, index: valueAt(state.order, t).indexOf(key) },
    section: valueAt(state.section, t),
    beat: grid && beatAt(grid, t),
    scroll: scroll && { version: scroll.version, planSec: scroll.fromSec + (scroll.rate * (t - scroll.startAt)) / 1000 },
    ended: state.status === "ended" || t - state.changedAt >= IDLE_END_MS,
  };
}
