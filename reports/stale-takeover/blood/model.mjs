/**
 * The rule for a take-over from an old copy, as a model that visits every reachable state. It shares no code with src/.
 *
 *   node reports/stale-takeover/blood/model.mjs            the rule, then every mutant (each must break a property)
 *   node reports/stale-takeover/blood/model.mjs <mutant>   one mutant, with the shortest way to break it
 *
 * Lee leads. Ana takes over, or Lee takes it back as by a hand-off, up to `leads` times. Sam follows. A copy that was sent may
 * arrive at any time, in any order, twice or never, at the room or straight at a phone. Two shared fields, `scroll` and
 * `key`. A field is [version, change]: `version` is what the rule may compare, and `change` is the number of the change
 * that really set it, which only the properties read.
 *
 * P1 the room ends each take-over with the last real change either copy holds, field by field
 * P2 a direct copy never takes a phone back to an earlier change
 * P3 a joined copy that kept something has a rev past both copies
 * P4 once every line is back, every phone shows the room's copy
 * P5 an ended gig stays ended
 */
const FIELDS = ["scroll", "key"];
/** Both at once is millions of states. */
const BOUNDS = [{ changes: 3, leads: 1 }, { changes: 2, leads: 2 }];

const later = (held, sent) => (held[0] > sent[0] ? held : sent);

/** What a mutant replaces. */
const RULE = {
  /** What a field is when a higher lead's copy arrives. */
  field: (_name, held, sent) => later(held, sent),
  /** The rev of a joined copy that kept something. */
  revOf: (held, sent) => Math.max(held, sent) + 1,
  /** Whether phones join too, or only the room. */
  phonesJoin: true,
  /** Whether the room's copy ends what a phone kept from before a direct copy. */
  roomSettles: true,
  /** Whether taking the lead marks the fields as changed. */
  leadStamps: false,
  /** Whether an ended room can be started again by a take-over. */
  endedHolds: true,
};
const MUTANTS = {
  "whole-copy": { field: (_name, _held, sent) => sent },
  "scroll-only": { field: (name, held, sent) => (name === "scroll" ? later(held, sent) : sent) },
  "room-always-wins": { field: (_name, held) => held },
  "no-new-rev": { revOf: (_held, sent) => sent },
  "room-only": { phonesJoin: false },
  "room-never-settles": { roomSettles: false },
  "lead-stamps": { leadStamps: true },
  "ended-reopens": { endedHolds: false },
};

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** `receive`: the higher epoch leads, then a tie goes by name, and each field keeps its later change. */
function receive(rule, held, sent) {
  if (!held) return sent;
  if (held.ended !== sent.ended) return sent.ended || (!rule.endedHolds && sent.epoch > held.epoch) ? sent : held;
  if (sent.epoch < held.epoch || (sent.epoch === held.epoch && sent.leader > held.leader)) return held;
  const newLead = sent.epoch !== held.epoch || sent.leader !== held.leader;
  // Under one leader the copy with the higher rev is the base, and the other can still add to it.
  const [base, other] = newLead || sent.rev > held.rev ? [sent, held] : [held, sent];
  const joined = { ...base };
  for (const name of FIELDS) joined[name] = newLead ? rule.field(name, other[name], base[name]) : later(other[name], base[name]);
  return same(joined, base) ? base : { ...joined, rev: rule.revOf(other.rev, base.rev) };
}

/** A phone keeps what the leader and the room said (`line`) apart from what it showed before a direct copy (`kept`). */
const shown = (rule, phone) => (phone.kept && rule.phonesJoin ? receive(rule, phone.kept, phone.line) : phone.line);
function hear(rule, phone, copy, fromRoom) {
  const line = receive(rule, phone.line, copy);
  const newLead = copy.epoch !== phone.line.epoch || copy.leader !== phone.line.leader;
  const taken = newLead && line !== phone.line;
  if (fromRoom && rule.roomSettles) return taken ? { line: copy, kept: null } : { line, kept: newLead ? phone.kept : null };
  return taken ? { line: copy, kept: shown(rule, phone) } : { line, kept: phone.kept };
}

const START = { epoch: 0, leader: "lee", rev: 0, scroll: [0, 0], key: [0, 0], ended: false };
const NAMES = ["lee", "ana", "sam"];
const first = () => ({ room: START, phones: Object.fromEntries(NAMES.map((me) => [me, { line: START, kept: null }])), sent: [], changes: 0, leads: 0, clock: 0 });

/** Every state one step on, with the words for the step and the property the step itself breaks. */
function* steps(rule, limit, s) {
  const put = (me, phone, more = {}) => ({ ...s, ...more, phones: { ...s.phones, [me]: phone } });
  const send = (copy) => (s.sent.some((one) => same(one, copy)) ? s.sent : [...s.sent, copy].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1)));
  for (const me of NAMES) {
    const mine = shown(rule, s.phones[me]);
    if (mine.leader === me && !mine.ended && s.changes < limit.changes)
      for (const name of FIELDS) {
        const next = { ...mine, [name]: [s.clock + 1, s.changes + 1], rev: mine.rev + 1 };
        yield { words: `${me} changes ${name}`, to: put(me, { line: next, kept: null }, { changes: s.changes + 1, clock: s.clock + 1, sent: send(next) }) };
      }
    // Ana is the admin. Lee is offered it back, which raises the epoch in the same way.
    if (me !== "sam" && mine.leader !== me && !mine.ended && s.leads < limit.leads) {
      const next = { ...mine, leader: me, epoch: mine.epoch + 1, rev: mine.rev + 1 };
      const clock = rule.leadStamps ? s.clock + 1 : s.clock;
      if (rule.leadStamps) for (const name of FIELDS) next[name] = [clock, next[name][1]];
      yield { words: `${me} takes the lead`, to: put(me, { line: next, kept: null }, { clock, leads: s.leads + 1, sent: send(next) }) };
    }
    // The room's copy, straight after the room stored it or much later.
    const phone = hear(rule, s.phones[me], s.room, true);
    if (!same(phone, s.phones[me])) yield { words: `${me} hears the room`, to: put(me, phone) };
    for (const copy of s.sent) {
      if (copy.leader === me) continue;
      const next = hear(rule, s.phones[me], copy, false);
      if (same(next, s.phones[me])) continue;
      const after = shown(rule, next);
      const lost = !mine.ended && FIELDS.find((name) => after[name][1] < mine[name][1]);
      yield { words: `${me} hears ${copy.leader}'s copy at epoch ${copy.epoch} directly`, to: put(me, next), broken: lost && `P2 ${me}'s phone went back on ${lost}` };
    }
  }
  for (const copy of s.sent) {
    const room = receive(rule, s.room, copy);
    if (same(room, s.room)) continue;
    // A take-over changes who leads. The fields are the latest of the two copies, no more and no less.
    const wrong = !s.room.ended && FIELDS.find((name) => room[name][1] !== Math.max(s.room[name][1], copy[name][1]));
    const kept = FIELDS.some((name) => s.room[name][1] > copy[name][1]);
    const broken = s.room.ended ? "P5 an ended gig came back" : wrong ? `P1 the room holds the wrong ${wrong}` : kept && room.rev <= Math.max(s.room.rev, copy.rev) ? "P3 a joined copy is no newer than the ones it joined" : null;
    yield { words: `the room reads ${copy.leader}'s copy at epoch ${copy.epoch}`, to: { ...s, room }, broken };
  }
  if (!s.room.ended) yield { words: "the gig ends", to: { ...s, room: { ...s.room, ended: true } } };
}

/** P4: once every line is back and quiet, every phone shows the room's copy. */
function settles(rule, s) {
  let { room } = s;
  const phones = { ...s.phones };
  for (let round = 0; round < 6; round += 1) {
    for (const me of NAMES) {
      const mine = shown(rule, phones[me]);
      if (mine.leader === me) room = receive(rule, room, mine);
    }
    for (const me of NAMES) phones[me] = hear(rule, phones[me], room, true);
  }
  const apart = NAMES.find((me) => [...FIELDS, "leader", "epoch", "ended"].some((name) => !same(shown(rule, phones[me])[name], room[name])));
  return apart ? `P4 ${apart}'s phone never agrees with the room` : null;
}

function explore(rule, limit) {
  const start = first();
  const seen = new Map([[JSON.stringify(start), null]]);
  let level = [start];
  while (level.length) {
    const next = [];
    for (const s of level) {
      const from = JSON.stringify(s);
      const way = (last) => {
        const words = last ? [last] : [];
        for (let at = from; seen.get(at); at = seen.get(at).from) words.unshift(seen.get(at).words);
        return words;
      };
      const apart = settles(rule, s);
      if (apart) return { broken: apart, way: way(), states: seen.size };
      for (const { words, to, broken } of steps(rule, limit, s)) {
        if (broken) return { broken, way: way(words), states: seen.size };
        const id = JSON.stringify(to);
        if (seen.has(id)) continue;
        seen.set(id, { from, words });
        next.push(to);
      }
    }
    level = next;
  }
  return { broken: null, way: [], states: seen.size };
}

const [asked] = process.argv.slice(2);
if (asked && !MUTANTS[asked]) throw new Error(`no mutant ${asked}: ${Object.keys(MUTANTS).join(", ")}`);
let bad = 0;
if (!asked) {
  for (const limit of BOUNDS) {
    const { broken, way, states } = explore(RULE, limit);
    bad += broken ? 1 : 0;
    console.log(broken ? `FAIL the rule: ${broken}\n     ${way.join("\n     ")}` : `ok   the rule holds P1 to P5 in all ${states} states (at most ${limit.changes} changes and ${limit.leads} lead change${limit.leads > 1 ? "s" : ""})`);
  }
}
for (const name of asked ? [asked] : Object.keys(MUTANTS)) {
  const { broken, way, states } = explore({ ...RULE, ...MUTANTS[name] }, BOUNDS[1]);
  bad += broken ? 0 : 1;
  console.log(broken ? `ok   mutant ${name} breaks ${broken}\n     ${way.join("\n     ")}` : `FAIL mutant ${name} breaks nothing in ${states} states`);
}
process.exit(bad ? 1 : 0);
