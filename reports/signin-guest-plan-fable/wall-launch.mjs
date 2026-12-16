// The launch of a phone with no account mark, no guest pass and no guest invite, as a small model, plus the checks that
// hold docs/PLAN-signin-guest.md and its briefs to that model.
//   node reports/signin-guest-plan-fable/wall-launch.mjs                 -> every case, exit 1 on any FAIL
//   node reports/signin-guest-plan-fable/wall-launch.mjs table           -> the launch table of plan section 4.2 (markdown)
//   node reports/signin-guest-plan-fable/wall-launch.mjs --root <tree>   -> the same cases against the docs of another tree
// Read-only: it prints to stdout and changes nothing.
//
// A phone is two facts: whether the library key was on it before this launch (`loadLibrary` in src/storage.ts writes
// it during every launch, measured by probe-first-launch-keys.mjs), and the stored answer in `leadSheetsAccountRequired`.
// A launch gets one of four answers from its probe. Three rules for a missing stored answer are compared:
//   head     missing means required, and only a reply writes the key (the docs at 7f866ce)
//   derived  missing reads "0" when the phone holds a library, read again at every launch, never written
//   written  the first launch on the wall build writes it once, "0" with a library and "1" without
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RULES = {
  head: (phone) => ({ stored: phone.stored, required: phone.stored !== "0" }),
  derived: (phone) => ({ stored: phone.stored, required: (phone.stored ?? (phone.library ? "0" : "1")) === "1" }),
  written: (phone) => {
    const stored = phone.stored ?? (phone.library ? "0" : "1");
    return { stored, required: stored === "1" };
  },
};
const ANSWER = { true: "1", false: "0", "no field": null, none: null };
const QUIET = ["no field", "none"];
const OFF = ["false", ...QUIET];

/** One launch: what the phone shows, in order, and what it holds afterwards. */
function launch(rule, phone, reply) {
  const start = RULES[rule](phone);
  const answer = ANSWER[reply];
  const required = answer === null ? start.required : answer === "1";
  const shows = start.required ? ["hold", required ? "wall" : "app"] : required ? ["app", "wall"] : ["app"];
  return { shows, phone: { library: true, stored: answer ?? start.stored } };
}

/** Sign out from the account sheet, which read `GET /api/auth/config` when it opened. */
function signOut(rule, phone, config) {
  const stored = ANSWER[config] ?? RULES[rule](phone).stored;
  return stored === "0" ? "app" : "wall";
}

const EMPTY = { library: false, stored: null };
const IN_USE = { library: true, stored: null };
const at = (stored) => ({ library: true, stored });
const said = (shows) => shows.join(", then ");
const onlyApp = (shows) => shows.length === 1 && shows[0] === "app";
const walled = (shows) => shows.at(-1) === "wall" && !shows.includes("app");

/** Each invariant returns the scenarios that break it, in words. */
const INVARIANTS = {
  "I1 in use, nothing stored, setting off: the app at once, at the first launch and the next": (rule) =>
    OFF.flatMap((first) => {
      const one = launch(rule, IN_USE, first);
      if (!onlyApp(one.shows)) return [`launch 1, reply ${first}: ${said(one.shows)}`];
      return OFF.map((second) => [second, launch(rule, one.phone, second).shows])
        .filter(([, shows]) => !onlyApp(shows))
        .map(([second, shows]) => `launch 2, replies ${first} then ${second}: ${said(shows)}`);
    }),
  'I2 stored "0", setting off: the app at once': (rule) =>
    OFF.map((reply) => [reply, launch(rule, at("0"), reply).shows])
      .filter(([, shows]) => !onlyApp(shows))
      .map(([reply, shows]) => `reply ${reply}: ${said(shows)}`),
  'I3 empty phone, reply false: the hold, then the app, "0" stored': (rule) => {
    const got = launch(rule, EMPTY, "false");
    return said(got.shows) === "hold, then app" && got.phone.stored === "0" ? [] : [`${said(got.shows)}, stored ${got.phone.stored}`];
  },
  "I4 empty phone, reply true, no field or none: the wall, the app never shown": (rule) =>
    ["true", ...QUIET]
      .map((reply) => [reply, launch(rule, EMPTY, reply).shows])
      .filter(([, shows]) => !walled(shows))
      .map(([reply, shows]) => `reply ${reply}: ${said(shows)}`),
  "I5 empty phone walled with no answer: still walled at its next launch with no answer": (rule) =>
    QUIET.flatMap((first) =>
      QUIET.map((second) => [first, second, launch(rule, launch(rule, EMPTY, first).phone, second).shows])
        .filter(([, , shows]) => !walled(shows))
        .map(([one, two, shows]) => `replies ${one} then ${two}: launch 2 shows ${said(shows)}`),
    ),
  'I6 in use, reply true: the wall at the answer, "1" stored': (rule) =>
    [IN_USE, at("0")]
      .map((phone) => [phone, launch(rule, phone, "true")])
      .filter(([, got]) => got.shows.at(-1) !== "wall" || got.phone.stored !== "1")
      .map(([phone, got]) => `stored ${phone.stored}: ${said(got.shows)}, stored ${got.phone.stored}`),
  'I7 stored "1", reply false: the hold, then the app, "0" stored': (rule) => {
    const got = launch(rule, at("1"), "false");
    return said(got.shows) === "hold, then app" && got.phone.stored === "0" ? [] : [`${said(got.shows)}, stored ${got.phone.stored}`];
  },
  "I8 Sign out after the sheet's config answer: the wall when it said true, the app when it said false": (rule) =>
    [IN_USE, at("0"), at("1")].flatMap((phone) =>
      [
        ["true", "wall"],
        ["false", "app"],
      ]
        .filter(([config, want]) => signOut(rule, phone, config) !== want)
        .map(([config]) => `stored ${phone.stored}, config ${config}: ${signOut(rule, phone, config)}`),
    ),
};

const PHONES = [
  ["Empty: no library key and no stored answer (its first launch ever)", EMPTY],
  ["In use: a library key and no stored answer (its first launch on the wall build)", IN_USE],
  ['Stored "1"', at("1")],
  ['Stored "0"', at("0")],
];
const REPLIES = [
  ["true", "`accountRequired: true`"],
  ["false", "`accountRequired: false`"],
  ["no field", "a reply with no field (an older Worker)"],
  ["none", "no reply (no signal, or slower than 5 seconds)"],
];
const SHOWN = {
  "hold, then wall": "Checking…, then the wall",
  "hold, then app": "Checking…, then the app",
  app: "the app at once, as today",
  "app, then wall": "the app, then the wall when the answer comes",
};

/** The launch table of plan section 4.2, made from the `written` rule. */
function table() {
  const rows = PHONES.flatMap(([name, phone]) =>
    REPLIES.map(([reply, words]) => {
      const start = RULES.written(phone);
      const got = launch("written", phone, reply);
      const first = phone.stored === null ? `none; this launch writes "${start.stored}"` : `"${start.stored}"`;
      return `| ${name} | ${first} | ${words} | ${SHOWN[said(got.shows)]} | "${got.phone.stored}" |`;
    }),
  );
  return [
    "| The phone when the launch starts (no account mark, no guest pass, no guest invite) | Stored answer | The launch probe's answer | The phone shows | Stored afterwards |",
    "|---|---|---|---|---|",
    ...rows,
  ].join("\n");
}

const args = process.argv.slice(2);
if (args[0] === "table") {
  console.log(table());
  process.exit(0);
}

let failed = 0;
const line = (ok, message) => {
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
};
const broken = (rule) =>
  Object.entries(INVARIANTS)
    .filter(([, check]) => check(rule).length > 0)
    .map(([name]) => name.slice(0, 2));

// The model itself: the rule the plan adopts holds every invariant, and each rejected rule breaks the one it is rejected for.
line(broken("written").length === 0, `model: the written rule holds I1 to I8 (breaks: ${broken("written").join(", ") || "none"})`);
line(broken("head").join() === "I1", `model: the head rule breaks I1 and nothing else (breaks: ${broken("head").join(", ") || "none"})`);
line(broken("derived").join() === "I5", `model: the derived rule breaks I5 and nothing else (breaks: ${broken("derived").join(", ") || "none"})`);

// The docs.
const rootAt = args.indexOf("--root");
const root = rootAt >= 0 ? args[rootAt + 1] : fileURLToPath(new URL("../..", import.meta.url));
const read = (path) => readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
const flat = (text) => text.replace(/\s+/g, " ");
const section = (text, title) => {
  const from = text.indexOf(`\n${title}\n`);
  if (from < 0) return "";
  const rest = text.slice(from + title.length + 2);
  const next = rest.search(/\n##+ /);
  return next < 0 ? rest : rest.slice(0, next);
};
const PLAN = "docs/PLAN-signin-guest.md";
const plan = read(PLAN);
const wall = read("docs/cooks/signin-wall.md");
const cleanup = read("docs/cooks/signin-wall-cleanup.md");
const week = read("docs/cooks/signin-guest-week.md");

// P2: which rule do the docs state, and does it hold the invariants?
const stated = plan.includes(table()) ? "written" : /No stored answer means required/.test(flat(wall)) ? "head" : "unknown";
line(
  stated !== "unknown",
  `docs: the plan holds the launch table of the written rule, or the wall brief still states the head rule (found: ${stated})`,
);
if (stated !== "unknown") {
  for (const [name, check] of Object.entries(INVARIANTS)) {
    const bad = check(stated);
    line(bad.length === 0, `docs state the ${stated} rule: ${name}${bad.length ? ` -> ${bad.length} broken, first: ${bad[0]}` : ""}`);
  }
}
line(
  plan.includes(table()),
  `${PLAN} section 4.2 holds the launch table byte for byte (${PHONES.length * REPLIES.length} rows, made by the table mode)`,
);
for (const [file, text, gone] of [
  ["signin-wall.md", wall, "No stored answer means required"],
  ["signin-wall.md", wall, "written only from a reply that carries the field"],
  ["signin-wall.md", wall, "nothing changes for anyone"],
  ["signin-wall.md", wall, "with no stored answer and no reply"],
  ["signin-wall.md", wall, "No stored answer and a reply with no field (an older Worker): walled"],
  ["signin-wall.md", wall, 'treating a missing answer as "not required"'],
  [PLAN, plan, "No stored answer means required"],
  [PLAN, plan, "A static site has no Worker and no stored answer, so it is walled"],
]) {
  line(!flat(text).includes(gone), `${file} no longer says "${gone}"`);
}
const cases = section(wall, "## Required test cases");
for (const [what, pattern] of [
  ["in use and off with no signal: the app", /^- In use, not required, no signal\b.*\bthe app\b/m],
  ["in use and off with a reply slower than 5 seconds: the app", /^- In use, not required, a reply slower than 5 seconds\b.*\bthe app\b/m],
  ["in use and off with an older Worker (no field): the app", /^- In use, not required, a reply with no field \(an older Worker\).*\bthe app\b/m],
  ["empty phone with no reply or no field: walled", /^- Empty phone, no reply or a reply with no field\b.*\bwalled\b/m],
  ["the second launch of a walled empty phone, opened with `showHoldTip: true`", /^- Second launch\b.*`showHoldTip: true`.*\bstill walled\b/m],
  ["Sign out on a phone that was signed in before the wall build", /^- Required, Sign out on a phone signed in before this build\b.*\bthe wall\b/m],
]) {
  line(pattern.test(cases), `signin-wall.md Required test cases: ${what}`);
}
const evidence = section(wall, "## Evidence checklist");
for (const name of ["in use, off", "no answer", "second launch"]) {
  line(evidence.includes(`check:signin-wall "${name}"`), `signin-wall.md Evidence checklist names check:signin-wall "${name}"`);
}
line(
  /reads the library key .*before.*`loadLibrary`/.test(flat(wall)),
  "signin-wall.md says the first-launch read comes before `loadLibrary` writes the library key",
);
line(
  /"in use, off"/.test(cleanup) && /"second launch"/.test(cleanup),
  'signin-wall-cleanup.md lists "in use, off" and "second launch" among the cases that pin the switch and go',
);
const risks = section(plan, "### 8.2 Risks");
line(
  /\| A brand-new phone that cannot reach the server while the setting is off/.test(risks),
  `${PLAN} 8.2 names what a brand-new phone sees with no reply while the setting is off`,
);
line(
  /\| The phone build goes live before the Worker that carries the field/.test(risks),
  `${PLAN} 8.2 names the deploy order (the Worker before or with the phone build)`,
);

// The split table and the questions.
const cells = (row) =>
  row
    .split("|")
    .slice(1, -1)
    .map((cell) => cell.trim());
const numbers = (words) =>
  [...words.matchAll(/#(\d+)(?:-#(\d+))?/g)].flatMap(([, from, to]) =>
    Array.from({ length: Number(to ?? from) - Number(from) + 1 }, (_, i) => Number(from) + i),
  );
const cooks = new Map(
  section(plan, "## 5. Split table")
    .split("\n")
    .filter((row) => /^\| \d+ \|/.test(row))
    .map(cells)
    .map((row) => {
      const [after = "", beside = ""] = row[5].split(/Parallel with/);
      return [Number(row[0]), { id: row[1], after: numbers(after), beside: numbers(beside), held: /Held on Q\d+/.test(row[5]) }];
    }),
);
line(cooks.size === 17, `${PLAN} section 5 split table read: ${cooks.size} cooks`);
// "Parallel with" may not name a cook that is held on a question and also waits on another cook in the same list.
const loose = [...cooks].flatMap(([number, cook]) =>
  cook.beside
    .filter((other) => cooks.get(other)?.held && cooks.get(other).after.some((first) => cook.beside.includes(first)))
    .map((other) => `#${number} names #${other}`),
);
line(
  loose.length === 0,
  `split table: no "Parallel with" list names a held cook that waits on another cook in the list (${loose.join("; ") || "none"})`,
);

const questions = section(plan, "## 9. NEEDS TERRY")
  .split("\n")
  .filter((row) => /^\| Q\d+ \|/.test(row))
  .map(cells);
const holders = questions.filter((row) => !row[3].startsWith("nothing")).map((row) => row[0]);
const WORDS = ["None", "One", "Two", "Three", "Four", "Five", "Six", "Seven"];
const lists = [...plan.matchAll(/\((Q\d+(?:, Q\d+)+)\)/g)].map((found) => found[1]);
line(questions.length === 11, `${PLAN} section 9 read: ${questions.length} questions, ${holders.length} hold a cook (${holders.join(", ")})`);
line(
  lists.length >= 2 && lists.every((list) => list === holders.join(", ")),
  `every list of holding questions in the plan is (${holders.join(", ")}) (found: ${lists.join(" / ")})`,
);
line(
  flat(plan).includes(`${WORDS[holders.length]} hold a cook`) && flat(plan).includes(`${WORDS[holders.length]} of them hold a cook`),
  `the plan counts them as "${WORDS[holders.length]}" in section 0 and section 9`,
);
const q10 = questions.find((row) => row[0] === "Q10") ?? [];
line(
  /`signin-guest-week`/.test(q10[3] ?? "") && /Q1\b/.test(q10[3] ?? ""),
  `Q10 holds \`signin-guest-week\`, to be put to Terry together with Q1 (Holds: ${q10[3]})`,
);
const needs = /^NEEDS TERRY: (.*)$/m.exec(week)?.[1] ?? "";
line(/\bQ1\b/.test(needs) && /\bQ10\b/.test(needs), "signin-guest-week.md NEEDS TERRY names Q1 and Q10");
const legacy = plan.split("\n").find((row) => row.startsWith("| Passes that exist on the day this ships")) ?? "";
line(/Q10/.test(legacy), `${PLAN} 3.5, the row for passes that exist on ship day, cites Q10`);

process.exit(failed === 0 ? 0 : 1);
