# Devlog

Decisions, measurements and what is deliberately not done yet, so the next
session starts from facts instead of memory. Newest first.

## Word Crack (third mode)

A word-deduction mode in the family of Mastermind and Lingo, in our own look:
guess a hidden everyday word. An earlier draft drew the words from the trivia
answers (with the question on a card); the owner changed the design, so the
mode now has nothing to do with the questions: no question card, no category
badge, no explanation, no category stars.

### Built

- `foldWord`, `markGuess` (two-pass, so a repeated letter is marked only as
  often as the answer has it), `wordPoints(guess, streak, hints, len)`,
  `wordList(len)`, `drawWords`, `rememberWord` and the `Words` module
  (section 6c). Third home tab `#tabWords`, screen `#words`, results `#wcOver`.
- A run is `WORD_LENGTHS` = 4, 5, 5, 6, 7 letters, so each run ramps up.
- Scoring constants `WORD_*` sit next to `CHASE_RANGE` (base 100, +40 a row
  left, +20 a letter over four, +10 streak step to +50, -50 a hint, floor 50).
  Quiz, Daily, Block Blitz and the five server constants are untouched.
- Word lists: English inline (`WORDS_EN`, one string per length), es/pt/de in
  `lang/src/<code>/words.json`, built into `lang/<code>.js` as `w` by
  `tools/make-lang.js`, whose `--check` now checks the lists too. The packs
  load as before; `I18n.words()` hands the current one to `wordList`.
- Save: `progress.best.words` (merged with `Math.max`, old saves load as 0) and
  `progress.wr` = `{ lang: [folded words] }`, the last 100 words opened in each
  language, joined with a cloud save (words already on the device count as
  newer; malformed entries dropped). About 0.6 KB per language at most.
- The grid's box is a flex child that never changes size; the tiles size
  themselves with container query units, so a 4-letter word gets bigger tiles
  than a 7-letter one when the width decides. No script measuring for layout.
- Flips use `el.animate` on `transform` only, 80 ms apart; the one geometry
  read (for the points float and the record moment) happens before any write.
- `Sound.flip(i)`: a quiet triangle blip per tile, 659-1245 Hz.
- Tests: `tests/words.test.js`. measure-fx row "words: guess flip" (4x
  throttle): 58 fps, 3.5% slow frames, worst 33.4 ms, 13 layouts (the
  "correct answer" row in the same run: 59.3 fps, 1.1%, worst 33.3 ms, 22 layouts).
- Tiles are made once and reused from word to word; the keyboard is rebuilt
  only when the language changes.

### Word counts (4 / 5 / 6 / 7 letters)

en 231 / 215 / 177 / 172, es 152 / 191 / 173 / 175, pt 152 / 160 / 171 / 190,
de 175 / 206 / 201 / 158. Written by hand for this commit: everyday nouns,
adjectives and base-form or infinitive verbs; no proper nouns, plurals of
listed words, or words with a common rude second meaning (for pt that ruled
out words like peru and pomba in pt, almeja and pico in es, Sack in de and
beaver in en). No German word uses ß.

### Decisions

- No dictionary: any letters are a valid guess. A 4-language guess dictionary
  would be heavy, and refusing a real word the list lacks is worse than
  allowing a made-up one. A full-length guess is required and repeats are
  refused with a shake and a message.
- The reveal shows the word as written, in capitals with its accents (SOFÁ);
  tiles and keys use the folded letters.
- A word counts as played (remembered) when it opens, so a quit run's words
  are remembered too. Quitting saves no best. No leaderboard, and it never
  calls `Platform.sendScore`.
- The NEW tag moved from Block Blitz to Word Crack. On narrow screens (under
  460 px) the tabs get a tighter font and padding so three fit in German at
  320 px.
- The mode-name brand "Word Crack" is not translated.

### Not done

- The word lists were written without a native-speaker review; worth one per
  language before a wide release.
- No listening test of the flip sound on a phone speaker.
- Not tried on a real low-end Android device; only throttled Chromium.
- Word Crack has no Daily variant.

## Six upgrades for feel and replay

Chosen by a panel (four designers, 23 proposals, two judges); the six both
judges backed were built one at a time, each with its own tests and commit.

- **Heat** (`heatOf`, `UI.setHeat`, `Music.setHeat`): streak levels at 3, 5, 7
  and 10 drive an edge glow, `Sound.correct(streak)` and music layers. One
  setter; nothing else may change the music's intensity.
- **Countdown**: bolt on the timer for the FAST window, rising ticks, CLUTCH.
  `UI.floatPoints(points, at, tags)` takes a tag list and shows two chips at
  most, in the order of `FLOAT_TAG_KINDS`.
- **Block Blitz ripple**: pops spread from the tapped block, `Sound.blast(n)`.
  A turn is at most 1490 ms, as before.
- **Golden questions** (`pickGolden`, `isGolden`): the only scoring change.
  Normal quiz rounds only, never a Daily (local or server-run).
- **Race your best** (`passesBest`, `chaseTag`, `UI.recordMoment`).
- **Category stars** (`Stars`, `progress.cm`): the only change to the save.
  Merged with `Math.max`; old saves load as zeros.

### Decisions

- The Daily Challenge is untouched: its questions, clock, scoring and the
  five constants the Reddit server copies. Golden questions and the record
  chase stay out of it.
- Golden questions raise normal-round scores, so a best set before them is
  easier to beat once. Nothing was reset or migrated.
- A best that was passed in mid-round is saved even if the player then quits,
  because it was already celebrated. A quit Block Blitz game is still not
  sent to the Reddit leaderboard (`Platform.blitzScore` is for finished games).
- A quit round pays no category stars.
- No star line on the Block Blitz game-over card: it has no room in short
  landscape. The home card shows the star and bumps once.
- Sounds stay between 140 Hz and 2093 Hz and no louder than the old ones
  (checked with an offline render). `Sound.hush()` calls off a record fanfare
  that the finish tune or a quit would otherwise overlap.

### Fixed along the way (older faults)

- Block Blitz answers ran off the sheet at 320 px with a long answer, and a
  long German word pushed the quiz's landscape answer grid past its area.
  Both were `1fr` columns that could not shrink; they are `minmax(0,1fr)`
  now, with one answer column in Block Blitz below 360 px.
- A server-run Daily that was quit while its last reply was pending opened
  the results screen over the home screen.

### Not done yet

- Nobody has listened to the new sounds on a phone; they were checked by
  pitch, count and loudness only.
- The edge glow is a full-screen translucent layer; its GPU cost on a low-end
  phone is unmeasured.
- Under reduced motion the floating chips (FAST, CLUTCH, x2) are invisible, as
  the floating points already were.
- Held back for a later pass: XP and levels (the judges split), a Block Blitz
  fever mode and chain reactions, auto-advance, lifelines, a streak shield,
  daily goals, a trophy shelf, a rematch round.
- `npm test` now takes over ten minutes.

## Android version with ads between rounds

`android/` wraps the game in Capacitor 8 (target SDK 36) with
`@capacitor-community/admob` 8.3. The game gained one hook,
`Platform.adBreak(kind)`, called by `leaveFinished()` at every exit from a
finished round (Play again, Home, Escape/back on results, the Block Blitz
game-over buttons and keys); the game waits for it with the music paused.
Platforms without it are unaffected.

- **Pacing**, in `android/src/pacing.js`: first ad after round 3 ever, then
  every second round, at least 150 s apart, persisted across restarts. A
  zero timestamp was first read as "no ad yet" (caught by the tests); the
  pacer now counts ads instead.
- **Ad length** can't be set by the game: AdMob's ad unit settings decide the
  skip delay (5 s default, up to 12 s with high-engagement ads, up to 30 s if
  non-skippable video is allowed).
- **Consent** through Google's UMP form before any ad request; a Privacy
  options link appears in the language dialog where it is required
  (`Platform.privacyOptions`).
- **Test ids** everywhere until the owner's AdMob ids exist;
  `scripts/release.mjs` refuses a release with test ids or without the
  upload key, and was exercised with a throwaway key (8.2 MB signed bundle).
- **Not verified on a device**: no phone or emulator in the build container.
  The APK was inspected (manifest, target SDK, AdMob app id, bundled files)
  and the game was driven in Chromium with a fake ad service.

## Reddit version, server-scored daily, leaderboards

The Reddit app lives in `reddit/` and is built from `index.html` by
`reddit/scripts/sync-client.mjs`, so there is still one game. The game gained
optional platform hooks (`window.BrainBlastPlatform`, documented above the
`Platform` module); with none present nothing changes for the web or YouTube.

- **Daily Challenge on the server.** The server picks the day's ten from a
  secret (HMAC of a per-subreddit random key and the UTC date), hands out each
  question only when it is shown, and scores each answer on its own clock with
  the game's formula. The game shows its own points at once, then takes the
  server's total. 600 ms of the elapsed time is forgiven for the round trip;
  an answer more than 2 s past the 15 s limit is a time-out.
- **Accepted risk.** The question bank, answers included, ships to the
  browser (each player reads questions in their own language from it), so a
  determined cheater can look answers up by id. Server timing limits that to
  "fast lookups"; answers under 1.2 s and averages under 2 s are flagged in
  the moderators' standings, along with accounts under 30 days old.
- **One try a day, strictly.** A round that was started and then reloaded, or
  opened on a second device, ends with what it scored. Resuming mid-round
  would let a player re-roll the clock.
- **Logged-out players** play everything, with the Daily Challenge run on the
  device and unscored; the leaderboard asks them to log in.
- **Board order** packs tie-breaks into the sorted-set score: month = points,
  then days played, then less total answer time; day = points, then time.
- **The Best chip opens the leaderboard** rather than a fifth top-bar button.
  Measuring that showed a pre-existing bug: a five-digit best pushed the mute
  button off phones 390 px wide and under. The chip now yields, and drops its
  label below 400 px.
- **Not verified yet** (needs `devvit playtest` on a real subreddit): whether
  Reddit's content security policy allows the game's `data:` fonts, how the
  scheduler's context names the subreddit, and the review-source settings
  (`additionalSourceRoots`). Inline code was moved into files regardless.

## Laptops and monitors

Reported from a monitor: category names broke inside words ("Knowledg-e",
"Geograph-y", "Technolog-y").

- **Cause.** The language work added `overflow-wrap:anywhere` to category
  names so long German words could not overflow. On desktop the screen is
  620px wide and the grid has four columns of 148px, too narrow for
  "Knowledge" or "Technology", so they broke at any letter.
- **Fix.** Screens are 760px wide on desktop (four columns of 183px). Names
  now use `hyphens:auto` with `overflow-wrap:break-word`, so a word breaks
  only when it cannot fit, and then at a real hyphenation point for the
  page's language.
- **Found while checking.** A laptop browser window is short: a 1366x768
  laptop leaves about 657px. There, the last row of categories was below
  the fold. On desktop windows up to 720px tall, the title now shares the
  top row with the score and buttons, and the round-length pills share a
  row with "Choose a category".
- **Tall monitors.** Screens stop at 900px tall and sit in the middle,
  instead of stretching with an empty band above the Play button.
- **Mouse.** The language flags and Block Blitz blocks gained hover states;
  everything else already had them.
- `tests/regressions.test.js` 3.5 checks all four languages at seven desktop
  sizes for names broken inside words and categories below the fold. It
  fails 36 times on the previous version.
- A walk through every screen (home, both tabs, both dialogs, quiz,
  feedback, results, Block Blitz, its question) at 13 desktop sizes in
  English and German found nothing else.

## Block Blitz: 10-second answers, auto-pick, idle motion

### What changed

- Questions in Block Blitz give 10 seconds (the quiz keeps 15). The bar
  warns at 5 and 3 seconds and ticks from 5, as before.
- **Auto-pick.** After 5 seconds of waiting the game picks a group as if it
  were tapped. At 2 seconds the group starts to wiggle with a gold ring and
  the hint becomes a countdown. The focused block's group is preferred; a
  Lucky Block is skipped unless it is all that is left. Arrow keys and arming
  a bomb restart the wait; it never runs while a question is open, during a
  blast or rise, after game over, or while the game is paused.
  A 100 ms poll decides "waiting" from the game's own flags, rather than
  each code path that ends a turn having to remember to start a timer.
- **Idle motion.** Icons bob and a glint sweeps each block, phased by the
  block's diagonal so both travel up the board. Only the icon and a
  pseudo-element animate, with transform and opacity.

### What it costs, and what was changed because of it

Measured with `tools/measure-fx.js` and CDP metrics at 4x CPU throttling:

- **Positive animation delays restyled the board.** Each block's glint
  starting at its own moment cost a style recalculation per start (11 in
  6 s, 57 ms). Negative delays put every block mid-cycle from the start: 0.
- **Running animations cost nothing on their own, but a lot alongside any
  per-frame loop.** With a requestAnimationFrame loop running (the question
  timer, a blast's effects), Chrome restyled every animated block each frame:
  180 recalculations and 400–530 ms of style work in 3 s. So the motion runs
  only while the board is waiting (`.live`), and starts 0.9 s into a wait,
  after a blast's falling blocks have settled.
- **Switching the motion on or off** restyles the board once: 15–20 ms at
  4x (about 5 ms unthrottled), occasionally more. It happens on a pick, in
  the same frame as the dimming the pick already causes.
- Idle board at 4x: 59–60 fps, one frame over 20 ms in 1.5 s (the switch on).

### Also fixed

- `UI.warmFx()` crashed with reduced motion on: `banner()` and `flash()`
  return before creating their elements, and it then read `_anim` from
  undefined. It now does nothing under reduced motion. Found by the new
  reduced-motion check in `tests/blocks.test.js`.

## Languages: Spanish, Portuguese, German

### Decisions

- **One file per language, loaded on demand.** Putting three more question
  banks in `index.html` would add about 460 KB to every player's first load.
  A language file is a script tag (`lang/<code>.js` calling `BB_LANG`), which
  works from `file://`, GitHub Pages and a Playable bundle alike.
- **Translations are matched by position, not by key.** The language file's
  questions are in the same order as `QUESTIONS`. Question ids still come
  from the English text and are computed before any language is applied, so
  "seen" history, best scores and the daily challenge are language-independent.
- **Switching language rewrites the bank in place** (`q`, `a`, `e` and the
  category names), so the quiz, the daily and Block Blitz needed no changes
  to how they read questions. English originals are kept to switch back.
- **Language order:** `?lang=` in the address, then the saved choice, then
  `ytgame.system.getLanguage()` in a Playable or `navigator.language`.
- **Portuguese is Brazilian** and Spanish is neutral Latin American (film
  titles and words like "computadora"), as the larger audiences.
- **Questions about the English language** (plurals, collective nouns such as
  "a murder of crows") are asked as questions about English, with the English
  answers kept. A few were re-angled where that read badly: the baby swan
  question asks its colour, "fortnight" became "two weeks".

### Layout changes the longer text forced

- Quiz top bar: less padding and letter-spacing on the labels, smaller still
  under 360 px, so "Pregunta" and "Punkte" fit. Portuguese uses "Combo" for
  the streak label because "Sequência" does not fit.
- Category cards: a name with a 12+ letter word ("Allgemeinwissen",
  "Wissenschaft") gets smaller type and may break rather than clip.
- The Play label is built from a template (`PLAY {cat}`, `{cat} SPIELEN`)
  because the word order differs.

`tests/i18n.test.js` checks the fit at 320x568, 390x844 and 667x375 in all
four languages, using the question with the longest answers.

### Not done yet, on purpose

- No native-speaker review. The checks catch structure, not tone or a
  regional word choice.
- The store listing text and key art are English only.
- `<title>` and the manifest name stay "Brain Blast" in every language.

## Game feel and animation costs

Reviewed against the `mobile-game-dev` playbook (`.claude/skills/`).

### How effects are measured

`tools/measure-fx.js` opens the game with `?debug`, sets each effect's state
up first, idles 400 ms, and only then fires the effect inside a 1.5 s
window. It reports requestAnimationFrame fps, the share of frames over 20 ms,
the worst frame, and the layouts and style recalculations the effect caused
(DevTools `Performance.getMetrics`). The `?debug` hook (`window.__dbg`) only
exists with that query string, so players never have it.

```bash
node tools/measure-fx.js            # 4x and 6x CPU throttling
FX=correct REPEAT=5 node tools/measure-fx.js 6
```

This is desktop Chromium with the CPU throttled, not a phone. It slows
script, style and layout, but not the GPU, so it shows the shape of a cost
rather than proving smoothness on a weak phone. Runs at 6x vary by a few fps,
so repeat a measurement before trusting a small difference.

### Before and after, 4x CPU throttling

| Effect | Layouts before → after | Layout ms before → after | Worst frame before → after |
|---|---|---|---|
| Quiz idle, timer running | 91 → 6 | 83.6 → 5.3 | 16.8 → 16.8 |
| Correct answer | 37 → 22 | 50.0 → 22.0 | 50 → 33 |
| Wrong answer | 32 → 20 | 40.6 → 20.2 | 50 → 16.8 |
| Next question | 94 → 8 | 83.1 → 10.1 | 33 → 16.8 |
| Results reveal | 7 → 10 | 19.1 → 16.2 | 50 → 50 |
| Block Blitz: pick a group | 3 → 4 | 5.9 → 4.5 | 33 → 16.8 |
| Block Blitz: blast | 19 → 5 | 27.6 → 7.0 | 50 → 16.8 |

At 6x the results reveal's worst frame went from 100 ms to 33–50 ms, and
picking a Block Blitz group went from 54.6 fps (6.2% slow frames) to 58–60.
The answer frame itself still peaks around 50–80 ms at 6x (about 10 ms
unthrottled), the same as before. It now does more work but no longer forces
extra layouts for the effects.

### What caused the costs, and the fix for each

- **The timer wrote its number and classes every frame**, a layout per frame
  for the whole question. Now it writes the number when the second changes
  and the classes at the 5 s and 3 s marks. The ring still updates each
  frame, which is a paint, not a layout.
- **The progress bar animated `width`.** It now slides with `transform`
  inside its track. Tests read `data-progress` instead of `style.width`.
- **The score counted up by rewriting its text every frame.** It is now
  written once and bumped with a transform.
- **Each correct answer created and removed 16 confetti divs.** Twelve are
  now made once and reused, animated with the Web Animations API, and a
  running burst is cancelled before the next one.
- **Effects read a button's position after its classes had changed**,
  forcing a layout each time. The position is now read once, before any
  writes, and passed to the float and the confetti.
- **Ending a round rebuilt the hidden home grid** while the results screen
  opened. Going home already rebuilds it, so that call is gone.
- **The decorative background kept drifting during play.** It is now its own
  layer and pauses while a quiz or Block Blitz round is on.
- **Block Blitz animated `filter` on the picked group, dimmed every other
  block with `filter`, and animated a `box-shadow` for the danger state.**
  There is now one dimming overlay with the picked group above it, and the
  pulse and danger glow animate `opacity` on overlays.
- **The new edge flashes started as full-screen blurred box-shadows**, which
  cost up to a 117 ms frame on first use. They are radial gradients now, and
  the reused effect elements are created 300 ms after start-up instead of on
  the first combo.

### Game feel added

Everything moves only `transform` and `opacity`, floats over the screen
without resizing the play area, reuses its element, and stands down when the
device asks for reduced motion.

- Each question card slides in.
- Streaks of 3, 5, 7, 10 and every 5 after get a banner ("On fire!",
  "Blazing!", "Unstoppable!", "Legendary!") with a gold edge flash.
- Answers in 3 seconds or less get a FAST! tag on the floating points.
- The score and streak boxes bump when they change.
- The screen edges glow red in the last three seconds. A wrong answer or a
  timeout flashes red, and a timeout also shakes the card.
- The results screen reveals in order: the tier icon pops, the score lands,
  then the stats and the first ten recap rows cascade in.
- In Block Blitz, groups of 8 or more get a "Huge blast!" or "Mega blast!"
  banner and a short board shake. A rising row nudges the board, and the
  game-over card springs in.
- Short vibrations on phones that support them (Android, not iOS), silent
  whenever the game is muted.

### Rules from the playbook that don't apply here

- Store name checks, a package id and signing keys: the game ships as a
  YouTube Playable and a web page, not a Play Store app.
- Measuring on a real low-end phone: none was attached. The device helper is
  in `.claude/skills/mobile-game-dev/tools/device.mjs` for when one is.

### Not done yet, on purpose

- The gameplay changes proposed after this round wait for the owner's
  approval. The playbook asks that each new system ship as its own slice,
  checked for function and frame rate.
- Checking the phone's system text size at 1.15x and 1.3x. Android WebView
  scales CSS text with it, and YouTube's app may too, so test it on a
  device when one is available.
