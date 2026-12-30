// Writes data/starter-songs.json. Each sung line is typed once with its chords in brackets in front of the
// syllable they land on, so the chord columns are worked out here and never typed by hand.
// Run from the repo root: node reports/starter-charts/proof/write-charts.mjs
import { writeFileSync } from "node:fs";

function sung(line) {
  let chords = "";
  let lyrics = "";
  for (const [, chord, words] of line.matchAll(/(?:\[([^\]]+)\])?([^[]*)/g)) {
    if (chord) {
      if (chords.length >= lyrics.length && chords) throw new Error(`chords collide in "${line}"`);
      chords = chords.padEnd(lyrics.length) + chord;
    }
    lyrics += words;
  }
  return { chords, lyrics };
}
const part = (heading, ...lines) => ({ heading, lines: lines.map((line) => (line.startsWith("|") ? { bars: line } : sung(line))) });

const amazingGrace = {
  starterKey: "amazing-grace",
  title: "Amazing Grace",
  artist: "John Newton",
  keyLabel: "G major",
  keyRoot: "G",
  keyMode: "major",
  keyNote: "",
  tempo: 80,
  tempoNote: "",
  timeSignature: "3/4",
  officialRuntimeSec: 162,
  feel: "Slow, warm waltz. Let every chord ring for the whole bar.",
  sourceNote:
    "Words by John Newton, 1779 (Olney Hymns). Tune: New Britain, writer unknown, in print with these words by 1835 (The Southern Harmony). Public domain. Chart by Groovist.",
  atAGlance: "Intro (G C D D) → Verses 1 to 4, all on the same chords (G C G, G Em D, G C G, Em D G) → Ending (G C G G).",
  howToPlay:
    "Count 1-2-3 and start singing on beat 3, so the first chord lands on the second syllable. On guitar, pick the bass note on 1 and brush the strings on 2 and 3. On piano, play the root in the left hand on 1 and the chord in the right hand on 2 and 3. Every chord lasts one or two bars. The last line of each verse moves fastest: one bar of Em, one bar of D, then home to G.",
  practiceTip: "Loop the last line of verse 1 until Em to D to G feels smooth. Then sing one verse with a single strum on beat 1 of each bar.",
  body: [
    part("INTRO", "| G | C | D | D |"),
    part(
      "VERSE 1",
      "A[G]mazing grace! How [C]sweet the [G]sound",
      "That [G]saved a [Em]wretch like [D]me!",
      "I [G]once was lost, but [C]now am [G]found,",
      "Was [Em]blind, but [D]now I [G]see.",
    ),
    part(
      "VERSE 2",
      "'Twas [G]grace that taught my [C]heart to [G]fear,",
      "And [G]grace my [Em]fears re[D]lieved;",
      "How [G]precious did that [C]grace ap[G]pear,",
      "The [Em]hour I [D]first be[G]lieved!",
    ),
    part(
      "VERSE 3",
      "Through [G]many dangers, [C]toils, and [G]snares,",
      "I [G]have al[Em]ready [D]come;",
      "'Tis [G]grace has brought me [C]safe thus [G]far,",
      "And [Em]grace will [D]lead me [G]home.",
    ),
    part(
      "VERSE 4",
      "The [G]Lord has promised [C]good to [G]me,",
      "His [G]word my [Em]hope se[D]cures;",
      "He [G]will my shield and [C]portion [G]be,",
      "As [Em]long as [D]life en[G]dures.",
    ),
    part("ENDING", "| G | C | G | G |"),
  ],
};

const wayfaringStranger = {
  starterKey: "wayfaring-stranger",
  title: "Wayfaring Stranger",
  artist: "Traditional",
  keyLabel: "A minor",
  keyRoot: "A",
  keyMode: "minor",
  keyNote: "",
  tempo: 75,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 128,
  feel: "Slow and lonesome. Leave plenty of space between the lines.",
  sourceNote:
    "Words and tune traditional, writer unknown. In print by 1858 (The Christian Songster, Joseph Bever). Public domain. Chart by Groovist.",
  atAGlance: "Intro (Am Dm Em Am) → Verse 1 (Am Dm Am, twice) → Chorus 1 (F Am F Em, Am Dm Em Am) → Verse 2 → Chorus 2 → Ending (Dm Em Am).",
  howToPlay:
    "The first few words of each line come before beat 1, and the chord lands with the strong word: poor, through, woe. When a line shows one chord, hold it for two bars. When it shows two, give each one bar. The last line of the chorus is different: Dm and Em get two beats each, then Am. On guitar, play the bass note on 1 and brush lightly on 2, 3 and 4. On piano, hold the chord and play the root again on beat 3.",
  practiceTip:
    "Practice F to Am first, since that change opens the chorus. If the full F is hard on guitar, play the small four-string F. Then loop the last chorus line, counting Dm for 1-2 and Em for 3-4.",
  body: [
    part("INTRO", "| Am | Dm | Em | Am |"),
    part(
      "VERSE 1",
      "I am a [Am]poor wayfaring stranger,",
      "While trav'ling [Dm]through this world of [Am]woe;",
      "Yet there's no [Am]sickness, toil, nor danger",
      "In that bright [Dm]world to which I [Am]go.",
    ),
    part(
      "CHORUS 1",
      "I'm going [F]there to see my [Am]father,",
      "I'm going [F]there no more to [Em]roam;",
      "I'm just a-[Am]going over Jordan,",
      "I'm just a-[Dm]going [Em]over [Am]home.",
    ),
    part(
      "VERSE 2",
      "I know dark [Am]clouds will gather round me,",
      "I know my [Dm]way is rough and [Am]steep;",
      "Yet beauteous [Am]fields lie just before me,",
      "Where God's re[Dm]deemed their vigils [Am]keep.",
    ),
    part(
      "CHORUS 2",
      "I'm going [F]there to see my [Am]mother,",
      "She said she'd [F]meet me when I [Em]come;",
      "I'm just a-[Am]going over Jordan,",
      "I'm just a-[Dm]going [Em]over [Am]home.",
    ),
    part("ENDING", "I'm just a-[Dm]going [Em]over [Am]home.", "| Am | Am |"),
  ],
};

const saintsVerse = [
  "Oh, when the [D]saints go marching in,",
  "Oh, when the [D]saints go marching [A]in,",
  "Lord, I [D]want to be in that [G]number,",
  "When the [D]saints go [A]marching [D]in.",
];
const whenTheSaints = {
  starterKey: "when-the-saints",
  title: "When the Saints Go Marching In",
  artist: "Traditional",
  keyLabel: "D major",
  keyRoot: "D",
  keyMode: "major",
  keyNote: "",
  tempo: 120,
  tempoNote: "",
  timeSignature: "4/4",
  officialRuntimeSec: 144,
  feel: "Bright march. Keep it bouncing and build a little each time around.",
  sourceNote:
    "Words and tune traditional, writer unknown. In print by 1927 (Spirituals Triumphant, Old and New, Edward Boatner). Public domain. Chart by Groovist.",
  atAGlance: "Intro (D G A A) → Verse (D, D A, D G, D A D) → Verse again → Instrumental on the verse chords → Verse, biggest → Ending (D A D).",
  howToPlay:
    'Sing "Oh, when the" on beats 2, 3 and 4, then land on D with "saints". On guitar, play the bass note on 1 and 3 and strum on 2 and 4. On piano, do the same with the left hand on 1 and 3 and the right hand on 2 and 4. D lasts six bars before the first A, so keep counting. A lasts two bars, and so does G.',
  practiceTip:
    'Clap on 2 and 4 while you sing one verse. Then add the chords, and watch for G on "number". That is the change players miss most when they are singing.',
  body: [
    part("INTRO", "| D | G | A | A |"),
    part("VERSE", ...saintsVerse),
    part("VERSE (same words, a little louder)", ...saintsVerse),
    part("INSTRUMENTAL (verse chords)", "| D | D | D | D |", "| D | D | A | A |", "| D | D | G | G |", "| D | A | D | D |"),
    part("VERSE (biggest one)", ...saintsVerse),
    part("ENDING", "When the [D]saints go [A]marching [D]in!"),
  ],
};

writeFileSync("data/starter-songs.json", `${JSON.stringify({ songs: [amazingGrace, wayfaringStranger, whenTheSaints] }, null, 2)}\n`);
