# Brain Blast

A fast-paced HTML5 trivia game built for YouTube Playables. Everything — markup,
styles, game logic, question bank and sound engine — lives in a single
self-contained `index.html`, plus the icon images in `assets/icons/`. No backend,
no build step, no accounts, no external requests, so it runs offline once loaded.
The launcher icons and the web app manifest are the only other files, and nothing
at runtime reads them.

**Play:** open `index.html` in any modern browser.

It runs in four places from the same file: as an ordinary web page, inside
YouTube as a Playable, on Reddit as a Devvit app (`reddit/`), and on Android
as a Capacitor app with AdMob ads between rounds (`android/`, see
[`android/README.md`](android/README.md)). The YouTube
Playables SDK is loaded first and wrapped in a `Platform` adapter; outside
YouTube that request simply fails and the game runs standalone, saving progress
to `localStorage` instead of the cloud. Another host can replace the adapter
by defining `window.BrainBlastPlatform` before the game's script runs; the
Reddit version does this to add a server-scored Daily Challenge and
leaderboards (see [`reddit/README.md`](reddit/README.md)).

On YouTube only the Daily Challenge score is sent (`sendScore`): it is the one
round that is the same for everyone, once a day, so the "highest score" YouTube
shows means the same thing for every player.

## Modes

The home screen has three tabs, **Quiz**, **Block Blitz** and **Word Crack**
(marked NEW), and one Play button that starts whichever is selected. The last
tab used is remembered. The best-score chip in the corner follows the tab: the
quiz best for the chosen length, the Block Blitz best or the Word Crack best.

### Daily challenge

Opened from the calendar button in the top bar, beside the music and sound
buttons. A red dot on the button shows until today's challenge is played. The
button opens a card with the day streak, the longest run and today's score, and
its own Play button.

The same ten questions for every player on a given day, one from each category.
There's no server: the local date seeds a small PRNG (`buildDailyRound`) that
picks the questions and shuffles them and their answers, so the challenge turns
over at the player's midnight. Each day gets one scored try. Playing on
consecutive days builds a **day streak**, and a missed day resets it to zero,
though the longest run is kept. The daily round doesn't touch the quiz's
rotation history, and the day is fixed when the round starts, so a round that
crosses midnight counts for the day it began.

### Block Blitz

A puzzle mode. The board is a stack of blocks, each one a category, shown by
its colour and icon. Each game uses five random categories.

- Tap a block to pick its whole connected group, then answer a question from
  that category. A right answer blasts the group for size² × 10 points,
  multiplied by the answer streak (up to ×2), and the blocks above fall.
  Block Blitz questions give 10 seconds, against the quiz's 15.
- **Auto-pick:** a player who waits 5 seconds gets a group picked for them.
  After 2 seconds the group starts to wiggle with a gold ring, and a countdown
  shows under the board. It is the group under the keyboard focus if there is
  one, otherwise a random group, never a Lucky Block unless nothing else is
  left. Moving with the arrow keys or arming a bomb restarts the wait.
- While the board waits, the icons bob and a glint sweeps across the blocks,
  both as a wave travelling up the board. The motion stops while a question is
  open, when the game is paused, and for players who ask for reduced motion.
- A wrong answer or a timeout pushes a new row up from the bottom. A row also
  rises every few answers regardless: every 4 at first, one answer sooner for
  every 8 correct, down to every 2. The label and the board's edge warn one
  answer ahead. The game ends when the stack reaches the top.
- **Bombs:** every fifth answer in a streak earns one, up to three. Arm it
  (button or `B`) and tap a block to blast its whole row, with no question.
- **Lucky Block:** a rising row sometimes carries one. Answering its question
  blasts every block of one category on the board.
- Clearing the board scores a 500-point bonus and refills it.

The board picks 8–11 rows to suit the screen. In landscape, the question panel
sits beside the board instead of over it.

### Word Crack

A word-deduction game in our own look: guess a hidden everyday word. A row of
empty tiles shows how many letters it has ("6 letters" above the grid), and
the player has six guesses.

- After each guess the tiles flip: green with a dot for the right letter in the
  right spot, gold with a ring for a letter that is in the word elsewhere, dark
  for a letter that isn't (a repeated letter is marked only as often as the word
  has it). The on-screen keyboard (QWERTY, QWERTZ in German) keeps the best mark
  each letter has had.
- Any letters are accepted (there's no dictionary); a guess must fill every
  tile, and repeating an earlier guess is refused.
- A run is five words that grow: 4, 5, 5, 6 and 7 letters. No clock. A solved
  word scores 100 + 40 per unused guess, +20 per letter over four, +10 for every
  solved word in a row before it (up to +50), −50 per revealed letter, never
  below 50. A missed word scores 0 and breaks the streak.
- **Reveal a letter**: up to two per word, each fills one unknown tile.
- After each word the word is shown as written (accents kept).
- Words come from curated answer lists per language: English in `index.html`
  (`WORDS_EN`), the others in `lang/src/<code>/words.json`, built into the
  language packs. Tiles and keys use the folded letters (accents dropped,
  ß→SS, upper case). A run never repeats a word, and the last 100 words played
  in each language (`progress.wr`) are kept out of new runs.
- The best run is saved (`progress.best.words`); quitting part-way saves
  nothing. Word Crack earns no category stars and has no leaderboard.

Keyboard: letters type, `Backspace` deletes, `Enter` checks the guess (or goes
to the next word), `Esc` quits.

## Quiz

- **Pick your round length** — 5, 10, 20 or 30 questions — from the picker on
  the home screen. The choice is remembered between sessions.
- 15 seconds per question, drawn from a bank of **900 questions** — 90 in each
  of the 10 categories.
- Pick a single category or **Mixed Blast**, which spreads the round evenly over
  the categories: 10 questions means one from each, 20 means two, and a length
  that does not divide evenly gives the remainder to whichever categories come
  up first in the shuffle.
- **Questions rotate.** A round always draws questions you have not been asked
  yet, so playing the same category three times in a row at 10 questions gives
  30 different questions. Only once a category is used up does the cycle restart
  and mix in earlier questions. Progress is stored in `localStorage`, so it survives a
  reload, and category play and Mixed Blast share the same history.
- Category cards show what is left — `90 questions`, then `80 new of 90`, then
  `all 90 seen`.
- Two locked **"???" Coming soon** cards tease new categories. They only fill
  the empty cells at the end of the grid (two on a laptop's four columns,
  none on a phone's two), so they never add a row. They are not buttons. When
  an eleventh category arrives, the count of teasers adjusts by itself.
- Answer choices are reshuffled every round, so the correct answer never sits
  in a predictable position.
- **Best scores are kept per round length**, since a 30-question round scores
  roughly three times a 10-question one. Switching length shows that length's
  own record.
- Scoring: **100 points** per correct answer, up to **+50** for answering
  quickly, and up to **+50** more for a streak (+10 per consecutive correct).
- **Golden questions** score double. A normal round has one for every five
  questions, marked in gold on the progress bar from the start; the last
  question is always golden, the first never is, and no two are in a row. The
  Daily Challenge has none, so its score means the same for everyone.
- **Heat:** a streak of 3, 5, 7 and 10 raises the heat. The screen edges glow,
  the right-answer sound climbs and the music adds layers and speed. Losing a
  streak of 3 or more is heard. Heat changes no points.
- **Countdown:** a bolt sits on the timer while a FAST answer (first 3
  seconds) is still on offer, the last five ticks rise in pitch, and a right
  answer with 3 seconds or less left is tagged CLUTCH.
- **Race your best:** within 300 points of the best for that length, a right
  answer shows "N TO BEST"; passing it plays a NEW BEST moment on the spot.
  A best that was passed is kept even if the round is then left. Not in the
  Daily Challenge.
- **Category stars:** every right answer in a finished round (quiz, daily or
  Block Blitz) counts for its category: 5, 20 and 50 earn that card's three
  stars. The results screen shows one goal line: a star earned, a near miss
  on the best, or a star that is close.
- The countdown ring turns yellow at 5 seconds and red at 3, with a matching
  audio tick. Running out of time reveals the answer and breaks the streak.
- Results show the final score, correct count, accuracy, best streak, a
  performance message and a per-question recap. Best scores are kept in
  `localStorage`.

**Controls:** tap or click a length and a category, then Play; tap or click an
answer; `1`–`4` / `A`–`D` also work, `Enter` or
`Space` advances, `Esc` quits to the home screen (or closes the daily
challenge card). The arrow keys switch the home tabs. In Block Blitz they move between blocks, `Enter` picks a group, `B` arms a
bomb and `Esc` disarms it or quits. Sound can be muted from either
the home or quiz screen, and the preference is remembered.

**Music:** an upbeat looping tune plays from the first tap: bass, chord stabs
and a melody on the home screen, with a drum kit joining in during a round. It
is synthesised live with Web Audio from note lists in the `Music` module, so
there are no audio files and nothing to license. The 8-bar loop is about 16
seconds, and the melody alternates with an arpeggio on alternate passes so it
does not wear thin. It sits about 8 dB under the sound effects. The note
button on the home screen turns the music off on its own, and that choice is
remembered. The speaker button (and YouTube's own audio setting) silences
everything. The music pauses while the tab is hidden or YouTube pauses the
game. On iPhone, the ring/silent switch also silences web audio.

## Languages

The game plays in English, Spanish, Brazilian Portuguese and German: the whole
interface, the category names and all 900 questions with their explanations.

- **Choosing a language.** The game starts in the device's language (YouTube's,
  inside a Playable) and falls back to English. The flag button on the
  home screen opens a picker of flags (drawn as SVG, since flag emoji don't
  render on Windows), and the choice is remembered.
  `?lang=de` in the address forces one, which is handy for testing.
- **Where the text lives.** English is in `index.html`. Each other language is
  one file, `lang/<code>.js`, about 155 KB, downloaded only when that language
  is used. If it can't be loaded the game stays in English.
- **Same questions everywhere.** A translation is tied to its question by
  position, so a question keeps its id in every language. The daily challenge
  is the same ten questions for everyone, and a player's history carries over
  when they switch.
- **Adapted, not just translated.** Film titles use their local names, numbers
  use local formats (1.440, 3,14), and questions about English itself say so
  ("In English, what is a group of crows called?").

To edit or add a language, change the plain-text sources and rebuild:

```bash
npm run lang                          # lang/src/<code>/ -> lang/<code>.js
node tools/make-lang.js --check       # check only
node tools/make-lang.js --english out # the English bank in the same format
```

`lang/src/<code>/` holds `ui.json` (interface text and category names) and one
file per category with a question per line:
`question | correct answer | wrong | wrong | wrong | explanation`. The tool
refuses a file with the wrong number of lines, a missing field, two identical
answers, a number that differs from the English answer, or an interface text
that lost a `{placeholder}`. A new language also needs an entry in `LANGS` and
`LOCALES` in `index.html`. `words.json` holds Word Crack's answer words by
length (`{"4": [...], "5": [...], "6": [...], "7": [...]}`); the tool checks
at least 120 per length, letters only and the listed length once folded, and
no word twice. The translations were machine-written and checked
by these rules and by play-testing, not by native speakers, so a review by one
per language is worth doing before a wide release.

## Tests

```bash
npm ci
npx playwright install chromium
npm test                 # all suites
npm test -- rotation     # one suite by name prefix
```

Nineteen suites in `tests/` drive the real page in a headless browser: gameplay,
question rotation, round length, geography balance, picker layout, an
18-viewport layout sweep, regressions for previously fixed defects, the launcher
icons and manifest, the background music, Block Blitz, the daily challenge (on a
fixed clock), the languages, the YouTube Playables integration (against a mock `ytgame`,
since YouTube is not reachable from a test runner), the pluggable platform
hooks (server-run daily, leaderboard, against a mock host), and performance
against the published Playables limits under CPU throttling. Four more cover
the game-feel upgrades: `feel` (heat, countdown, Block Blitz blast), `golden`,
`record` and `stars`. `words` covers Word Crack: the marking rules, the
word lists, scoring, keyboard, effects and layout. They run in CI on
every push and pull request, alongside the Reddit and Android apps' own tests
(`npm test --prefix reddit`, `npm test --prefix android`); the Android job also
builds a debug APK and keeps it on the run's page.

The privacy policy for every version is `privacy.html`, published with the game.

## Building for submission

```bash
npm run build      # -> dist/brain-blast-playable.zip (728 KB)
npm run art        # -> art/ store key art and listing tiles
npm run icons      # -> icons/ launcher icons and favicons
npm run questions  # -> dist/brain-blast-questions.csv, the whole bank for review
```

The build checks the bundle against every Playables size cap, then launches the
built file and plays a round before declaring it ready. See
[`docs/SUBMISSION.md`](docs/SUBMISSION.md) for the metadata, art inventory and
certification self-check, and [`docs/PLAYABLES_PLAN.md`](docs/PLAYABLES_PLAN.md)
for how the game got here.

## Look and feel

The "Toybox" theme is built to match the icon pack. Every card and button has
the icons' dark navy outline (`#040335`), a solid drop underneath and a light
bevel, and the palette (gold, orange, red, green, blue) is sampled from the
icons themselves. The theme is the last block in the `<style>`, after the base
layout rules, and its colour tokens are on `:root` at the top of that block.

The top of the background is a flat `#2F48C7`, the same value as the
`theme-color` meta tag and the manifest's `theme_color`, so the phone's status
bar (and any app chrome around the page) blends in with no seam. Change all
three together.

Text is set in **Lilita One** (headings, scores, buttons) and **Nunito**
(questions and body), both under the SIL Open Font License; the licence texts
are in `assets/fonts/`. The fonts are embedded in `index.html` as data URIs
rather than linked, because browsers refuse font files over `file://`, and
inline keeps the game a single file with no extra requests.

## In-game icons

The category, HUD, feedback and results icons are from gvesster's Free Icon
Pack, used under its licence. [`assets/icons/CREDITS.md`](assets/icons/CREDITS.md)
lists each file, its source icon and where it is used. Only the icons the game
uses are committed, never the whole pack, because the licence forbids
redistributing it.

## The app icon

Added to a phone's home screen, the game installs as a standalone app. The mark
is a brain with a lightning bolt through it, authored as vector geometry in
[`tools/logo.js`](tools/logo.js) and rasterised by `npm run icons` into
`icons/` — a 180 px `apple-touch-icon` for iOS, 192 and 512 px icons plus a
maskable 512 for the Android manifest, and 16/32 px favicons that drop the brain
and keep only the bolt, which is all that survives at that size.

It is deliberately not the store art in `art/`: that is a listing tile with a
wordmark on it, and at roughly 48 px the words are unreadable and its emoji
renders differently on every platform.

`tests/icons.test.js` reads the pixels back out of each PNG, so an icon that
silently fails to render — or a mark that drifts outside the circle Android may
crop a maskable icon to — fails the build rather than shipping.

## Adding questions

The question bank is a plain array near the top of the `<script>` block. Append
an entry — the **first answer is always the correct one**, and the options are
shuffled at runtime, so authoring order never leaks into the game:

```js
{ c: "science",                                   // category key from CATEGORIES
  q: "Which gas do plants absorb from the air?",  // the question
  a: ["Carbon dioxide", "Oxygen", "Nitrogen", "Hydrogen"],   // correct answer first
  e: "Plants take in carbon dioxide during photosynthesis." } // shown after answering
```

New categories go in the `CATEGORIES` map (key, display name and the file name
of an icon in `assets/icons/`, without `.png`; add it to `ICON_NAMES` too);
the home screen grid and question counts build themselves from it.

Rotation needs no bookkeeping: each question is identified by a short hash of
its text, so adding, removing or reordering questions never disturbs a player's
saved history. Ids belonging to questions that have been edited out are dropped
the next time progress is loaded.

When adding questions, watch the spread of *topics* within a category, not just
the count — a category where a third of the questions ask the same kind of thing
(capital cities, say) feels repetitive long before the pool runs out.

## Layout

The game adapts between portrait and landscape. In portrait the question card,
answers and explanation stack; in landscape the question sits beside a 2×2 answer
grid with the explanation across the bottom, so a phone held sideways never has
to scroll. Layout was verified against 18 viewport sizes from 320×568 up to
1920×1080.
