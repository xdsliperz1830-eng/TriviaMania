/**
 * Word Crack: the word-deduction mode. Marking (repeated letters included),
 * the answer lists in all four languages, folding, a run's rising lengths,
 * the memory of recent words, scoring, typing on both keyboards, the end of
 * a run (best score, no category stars, the ad break, nothing sent to a
 * leaderboard), the layout on phones held either way and reduced motion.
 */
const { chromium, GAME_URL, createSuite, resetProgress } = require("./harness");
const suite = createSuite("words");
const ck = (condition, message) => suite.check(condition, message);

/** A platform with no server: it logs scores sent, asks for ad breaks and loads `saved` as the cloud save. */
function mockPlatform() {
  return function (opts) {
    const log = [];
    window.__plat = { log, breaks: [] };
    window.BrainBlastPlatform = {
      inPlayables: false, version: "mock",
      firstFrameReady() {}, gameReady() {}, isReady() { return true; }, onPause() {}, onResume() {},
      audioEnabled() { return true; }, onAudioEnabledChange() {},
      sendScore(v) { log.push("sendScore " + v); },
      logError() {},
      language() { return Promise.resolve("en"); },
      load() { return Promise.resolve(opts.saved || null); },
      save() { return Promise.resolve(true); },
      adBreak(kind) { window.__plat.breaks.push(kind); return new Promise((r) => setTimeout(r, 120)); }
    };
    if (opts.local) { try { localStorage.setItem("brainblitz.save", JSON.stringify(opts.local)); } catch (e) {} }
  };
}

async function open(browser, opts = {}) {
  const ctx = await browser.newContext({
    viewport: opts.viewport || { width: 390, height: 844 }, hasTouch: true, locale: "en-US",
    reducedMotion: opts.reducedMotion || "no-preference"
  });
  const page = suite.watch(await ctx.newPage());
  if (opts.platform) await page.addInitScript(mockPlatform(), opts.platform);
  await page.goto(GAME_URL + "?debug" + (opts.lang ? "&lang=" + opts.lang : ""));
  await page.waitForFunction(() => window.__dbg && document.querySelectorAll("#catGrid .cat").length > 0);
  await page.waitForTimeout(150);
  return { ctx, page };
}

const dbg = (page) => page.evaluate(() => Words.debug());
const settle = (page) => page.waitForFunction(() => !Words.debug().busy, null, { timeout: 4000 });
/** Type letters on the physical keyboard and press Enter, then wait for the row to land. */
async function guess(page, letters) {
  await page.keyboard.type(letters.toLowerCase());
  await page.keyboard.press("Enter");
  await settle(page);
}
/** Start a run with the given word first (letters). */
async function runWith(page, word) {
  await page.evaluate((w) => { __dbg.startWords(); __dbg.word(w); }, word);
}
/** English words of `len` letters (4 by default) with all-different letters and none of the letters the misses below use. */
const plainWords = (page, len) => page.evaluate((n) => wordList(n).map(foldWord)
  .filter((w) => new Set(w).size === w.length && !/[QXZJKVWY]/.test(w))
  .map((w) => ({ i: w, word: w })), len || 4);

(async () => {
  const browser = await chromium.launch();

  /* ---------------- marking ---------------- */
  {
    const { ctx, page } = await open(browser);
    const TABLE = [
      ["LLAMA", "ALLAY", "near hit near near miss"],
      ["OXYGEN", "OOOOOO", "hit miss miss miss miss miss"],
      ["CHINA", "CHAIN", "hit hit near near near"],
      ["ABBEY", "BBBBB", "miss hit hit miss miss"],
      ["SPEED", "EERIE", "near near miss miss miss"],
      ["ROBOT", "ORBIT", "near near hit miss hit"],
      ["APPLE", "APPLE", "hit hit hit hit hit"],
      ["MOON", "NOON", "miss hit hit hit"],
      ["GEESE", "EEEEE", "miss hit hit miss hit"],
      ["BANANA", "AAAAAB", "near hit miss hit miss near"]
    ];
    for (const [answer, g, want] of TABLE) {
      const got = await page.evaluate(([a, b]) => markGuess(a, b).join(" "), [answer, g]);
      ck(got === want, `marks: ${answer} / ${g} -> ${got}`);
    }
    const folds = await page.evaluate(() => [foldWord("café"), foldWord("Niño"), foldWord("Müller"), foldWord("Straße"), foldWord("Ação"), foldWord("Gemälde")]);
    ck(folds.join(",") === "CAFE,NINO,MULLER,STRASSE,ACAO,GEMALDE", `folding: é, ñ, ü, ß, ç, ã and ä (${folds.join(", ")})`);
    ck(await page.evaluate(() => [wordPoints(1, 0, 0, 4), wordPoints(6, 0, 0, 4), wordPoints(1, 1, 0, 4), wordPoints(1, 9, 0, 4),
                                  wordPoints(1, 0, 1, 4), wordPoints(6, 0, 1, 4), wordPoints(6, 0, 2, 4), wordPoints(3, 2, 2, 4)].join()) === "300,100,310,350,250,50,50,140",
       "scoring a four-letter word: 300 in one, 100 on the last row, +10 a word in a row up to +50, -50 a hint, never under 50");
    ck(await page.evaluate(() => [wordPoints(1, 0, 0, 5), wordPoints(1, 0, 0, 7), wordPoints(6, 0, 0, 6), wordPoints(6, 5, 2, 7)].join()) === "320,360,140,110",
       "a longer word is worth +20 a letter over four");
    ck(await page.evaluate(() => [TIME_LIMIT, BASE_POINTS, MAX_SPEED_BONUS, STREAK_STEP, MAX_STREAK_BONUS].join()) === "15,100,50,10,50",
       "the five constants the Reddit server copies are unchanged");
    await ctx.close();
  }

  /* ---------------- the word lists, in every language ---------------- */
  {
    const { ctx, page } = await open(browser);
    const counts = [];
    for (const code of ["en", "es", "pt", "de"]) {
      const r = await page.evaluate(async (c) => {
        await setLanguage(c);
        progress.wr = {};
        const lists = {}, bad = [], seen = {}, dupes = [];
        [4, 5, 6, 7].forEach((len) => {
          lists[len] = wordList(len).length;
          wordList(len).forEach((w) => {
            const f = foldWord(w);
            if (!/^[A-Z]+$/.test(f) || f.length !== len) bad.push(w);
            if (seen[f]) dupes.push(w);
            seen[f] = true;
          });
        });
        const runs = [];
        for (let k = 0; k < 12; k++) { Words.start(); runs.push(Words.debug().run); Words.quit(); }
        return { lists, bad, dupes, own: I18n.code() === "en" || I18n.words() !== null,
                 runsOk: runs.every((r) => r.map((w) => w.length).join() === WORD_LENGTHS.join() && r.join() === WORD_LENGTHS.map((x, i) => r[i]).join() &&
                                          new Set(r).size === r.length && r.every((w, i) => seen[w])),
                 lengths: WORD_LENGTHS.join(),
                 layout: (Words.start(), Words.debug().layout), oneShot: t("wcOneShot"), letters: document.getElementById("wcLen").textContent };
      }, code);
      counts.push(`${code} ${[4, 5, 6, 7].map((n) => r.lists[n]).join("/")}`);
      ck(r.own && [4, 5, 6, 7].every((n) => r.lists[n] >= 120), `${code}: its own answer list, at least 120 words of each length (${[4, 5, 6, 7].map((n) => n + ": " + r.lists[n]).join(", ")})`);
      ck(r.bad.length === 0 && r.dupes.length === 0, `${code}: every word is letters only and its listed length once folded, none twice${r.bad.length ? " BAD: " + r.bad.join(",") : ""}${r.dupes.length ? " DUPES: " + r.dupes.join(",") : ""}`);
      ck(r.lengths === "4,5,5,6,7" && r.runsOk, `${code}: a run is five different words from the list, ${r.lengths} letters long, every time`);
      ck(r.layout.indexOf(code === "de" ? "QWERTZUIOP" : "QWERTYUIOP") === 0 && r.layout.length === 26,
         `${code}: the on-screen keyboard is ${code === "de" ? "QWERTZ" : "QWERTY"}, A-Z only`);
      ck(r.oneShot.length <= 17, `${code}: the first-try banner fits ("${r.oneShot}", ${r.oneShot.length} characters)`);
      ck(/^4 \S+$/.test(r.letters), `${code}: the line over the grid says how long the word is ("${r.letters}")`);
      await page.evaluate(() => Words.quit());
    }
    console.log("  answer words (4/5/6/7 letters): " + counts.join("; "));

    // The accents stay for the reveal; tiles and keys use the folded letters.
    const shown = await page.evaluate(async () => {
      await setLanguage("es");
      __dbg.startWords(); __dbg.word("sofa");
      const d = Words.debug();
      __dbg.failWord();
      const ans = document.querySelector("#wcRevAns b").textContent;
      Words.quit();
      await setLanguage("en");
      return { word: d.word, answer: d.answer, ans };
    });
    ck(shown.word === "SOFA" && shown.ans === "SOFÁ", `the reveal keeps the accent (${shown.ans}); the tiles use ${shown.word}`);

    // The memory of recent words: a word played lately stays out of the next run, and only the last 100 are kept.
    const mem = await page.evaluate(() => {
      const four = wordList(4).map(foldWord);
      const blocked = four.slice(-WORD_MEMORY);                // the most the memory holds
      const firsts = [];
      for (let k = 0; k < 8; k++) {
        progress.wr = { en: blocked.slice() };
        Words.start(); firsts.push(Words.debug().run[0]); Words.quit();
      }
      const all = four.slice();
      progress.wr = {};
      Words.start();
      const run1 = Words.debug().run.slice();
      const remembered = progress.wr.en.slice();
      Words.quit();
      for (let k = 0; k < 130; k++) { Words.start(); Words.quit(); }
      return { firsts, blockedHit: firsts.some((w) => blocked.indexOf(w) !== -1), run1, remembered, cap: progress.wr.en.length,
               save: JSON.stringify(snapshotProgress().wr).length, n: all.length };
    });
    ck(!mem.blockedHit && mem.firsts.every((w) => w.length === 4),
       `a word played lately is kept out of the next run (first words with 100 of ${mem.n} remembered: ${mem.firsts.join(" ")})`);
    ck(mem.remembered.join() === mem.run1[0], `the word just opened is remembered (${mem.remembered.join()})`);
    ck(mem.cap === 100 && mem.save < 2000, `the memory keeps the last 100 words of a language (${mem.cap}, ${mem.save} bytes in the save)`);
    await ctx.close();
  }

  /* ---------------- the memory and the best merge with a cloud save ---------------- */
  {
    const local = { best: { 10: 1234, words: 700 }, wr: { en: ["BEAR", "CAKE", "BIKE"], de: ["HAUS"] } };
    const saved = { best: { words: 500 }, wr: { en: ["CAKE", "LION"], es: ["CASA"], xx: ["NOPE"], pt: ["bad", 7, "MESA"] } };
    const { ctx, page } = await open(browser, { platform: { local, saved } });
    const r = await page.evaluate(() => ({ wr: Object.fromEntries(Object.keys(progress.wr).sort().map((k) => [k, progress.wr[k]])), best: progress.best.words }));
    ck(r.best === 700, `best.words: this device 700, cloud 500 -> ${r.best}`);
    ck(JSON.stringify(r.wr) === JSON.stringify({ de: ["HAUS"], en: ["LION", "BEAR", "CAKE", "BIKE"], es: ["CASA"], pt: ["MESA"] }),
       `recent words from both saves are joined per language, malformed ones dropped (${JSON.stringify(r.wr)})`);
    await ctx.close();
  }

  /* ---------------- play: scoring, refusals, a miss ---------------- */
  {
    const { ctx, page } = await open(browser);
    await resetProgress(page);
    const words = await plainWords(page);
    const [w1, w2, w3, w4, w5] = words;
    await page.evaluate(() => Music.setEnabled(false));

    // Solved on guess 1, then again: the second one carries the streak bonus.
    await runWith(page, w1.i);
    ck((await dbg(page)).word === w1.word && await page.locator("#words").isVisible(), "a run starts on the Word Crack screen with the forced word");
    ck(await page.evaluate(() => Music.getMode()) === "quiz", "the music plays its round mode during a run");
    ck(await page.locator("#wcGrid .wc-tile").count() === w1.word.length * 6, `six rows of ${w1.word.length} tiles`);
    await guess(page, w1.word);
    let d = await dbg(page);
    ck(d.wordOver && d.score === 300 && d.results[0].points === 300 && d.streak === 1, `a word cracked in one scores 300 (${d.score})`);
    ck(await page.locator("#wcReveal").isVisible() && (await page.locator("#wcRevAns b").textContent()) === d.answer,
       "the reveal shows the word as written");
    ck(await page.evaluate(() => !document.querySelector("#words .q-card, #words .cat-badge, #wcRevExp")),
       "no question, no category badge and no explanation line: just the word");
    await page.evaluate((q) => __dbg.word(q), w2.i);
    await page.keyboard.press("Enter");                   // Enter moves on once the word is over
    ck((await dbg(page)).index === 1 && (await dbg(page)).word === w2.word, "Enter after a word opens the next one");
    await guess(page, w2.word);
    d = await dbg(page);
    ck(d.results[1].points === 310 && d.score === 610, `the next one in a row scores 310 (+10 streak bonus): ${d.results[1].points}`);

    // A short guess and a repeated guess are refused, and nothing on the board moves.
    await page.evaluate((q) => __dbg.word(q), w3.i);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(500);                        // the new grid's entrance has settled
    const before = await page.evaluate(() => JSON.stringify([document.getElementById("wcGrid").getBoundingClientRect(), document.getElementById("wcKb").getBoundingClientRect()]));
    await page.keyboard.type("ab");
    await page.keyboard.press("Enter");
    d = await dbg(page);
    ck(d.guesses.length === 0 && (await page.locator("#wcToast").textContent()) === "Not enough letters" &&
       await page.evaluate(() => document.getElementById("wcToast").classList.contains("show")), "a short guess is refused with a message");
    ck(await page.evaluate(() => document.getAnimations().some((a) => a.effect && a.effect.target && a.effect.target.classList.contains("wc-tile") &&
                                                              a.effect.getKeyframes().some((k) => /translateX/.test(k.transform || "")))),
       "and the row shakes");
    for (let k = 0; k < 2; k++) await page.keyboard.press("Backspace");
    const miss = "QXZQXZQ".slice(0, w3.word.length);
    await guess(page, miss);
    await page.keyboard.type(miss.toLowerCase());
    await page.keyboard.press("Enter");
    d = await dbg(page);
    ck(d.guesses.length === 1 && (await page.locator("#wcToast").textContent()) === "You already tried that", "a guess already made is refused");
    const after = await page.evaluate(() => JSON.stringify([document.getElementById("wcGrid").getBoundingClientRect(), document.getElementById("wcKb").getBoundingClientRect()]));
    ck(before === after, "the message floats: the grid and the keyboard do not move");
    for (let k = 0; k < w3.word.length; k++) await page.keyboard.press("Backspace");
    ck((await dbg(page)).cur.join("") === "", "Backspace clears the row");

    // Five more misses: the word ends with 0, the streak breaks, the answer shows.
    const fills = ["JJJJJJJ", "KKKKKKK", "VVVVVVV", "WWWWWWW", "YYYYYYY"].map((f) => f.slice(0, w3.word.length)).filter((f) => f !== w3.word);
    for (let k = 0; k < 5; k++) await guess(page, fills[k]);
    d = await dbg(page);
    ck(d.wordOver && d.results[2].points === 0 && !d.results[2].solved && d.streak === 0 && d.score === 610,
       "six misses end the word with 0 points and break the streak");
    ck(await page.locator("#wcReveal.bad").isVisible() && (await page.locator("#wcRevAns").textContent()) === "The word was " + d.answer + ".",
       `and the reveal shows the answer (${await page.locator("#wcRevAns").textContent()})`);
    ck(await page.evaluate(() => document.getElementById("words").dataset.heat) === "0", "the heat is back to 0");

    // Solved on the last row, with no streak.
    await page.evaluate((q) => __dbg.word(q), w4.i);
    await page.keyboard.press("Enter");
    const f4 = ["JJJJJJJ", "KKKKKKK", "VVVVVVV", "WWWWWWW", "YYYYYYY"].map((f) => f.slice(0, w4.word.length));
    for (const f of f4) await guess(page, f);
    await guess(page, w4.word);
    d = await dbg(page);
    ck(d.results[3].points === 100 && d.results[3].guesses === 6, `a word cracked on the last row scores 100 (${d.results[3].points})`);

    // Two hints on the last row: 100 - 100, but never under 50.
    await page.evaluate((q) => __dbg.word(q), w5.i);
    await page.keyboard.press("Enter");
    const f5 = ["JJJJJJJ", "KKKKKKK", "VVVVVVV", "WWWWWWW", "YYYYYYY"].map((f) => f.slice(0, w5.word.length));
    for (const f of f5) await guess(page, f);
    await page.locator("#wcHint").click();
    d = await dbg(page);
    ck(d.hints === 1 && d.fixed.length === 1 && d.cur[d.fixed[0]] === d.word[d.fixed[0]] &&
       await page.evaluate((p) => document.querySelectorAll("#wcGrid .wc-tile")[5 * Words.debug().word.length + p].classList.contains("hit"), d.fixed[0]),
       "Reveal a letter puts a right letter in its place on the current row, marked");
    await page.locator("#wcHint").click();
    d = await dbg(page);
    ck(d.hints === 2 && await page.locator("#wcHint").isDisabled(), "two letters a word at most: the button turns off");
    await page.keyboard.type(w5.word.toLowerCase());
    ck((await dbg(page)).cur.join("") === w5.word, "typing fills round the revealed letters");
    await page.keyboard.press("Enter");
    await settle(page);
    d = await dbg(page);
    ck(d.results[4].points === 50 && d.results[4].hints === 2, `two hints on the last row still score 50 (${d.results[4].points})`);
    ck(d.score === 610 + 100 + 50, "the run's score adds up");
    await ctx.close();
  }

  /* ---------------- a hint on the first row ---------------- */
  {
    const { ctx, page } = await open(browser);
    const [w] = await plainWords(page);
    await runWith(page, w.i);
    await page.locator("#wcHint").click();
    await guess(page, w.word);
    ck((await dbg(page)).results[0].points === 250, "a hint costs 50: cracked in one with a hint scores 250");
    await ctx.close();
  }

  /* ---------------- keyboards ---------------- */
  {
    const { ctx, page } = await open(browser);
    const w = (await plainWords(page, 5))[0];
    await runWith(page, w.i);
    await page.keyboard.type("ab");
    ck((await dbg(page)).cur.join("") === "AB", "physical keys type letters");
    await page.keyboard.press("Backspace");
    ck((await dbg(page)).cur.join("") === "A", "Backspace deletes the last one");
    await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "é", bubbles: true })));
    await page.keyboard.press("1");
    ck((await dbg(page)).cur.join("") === "AE", "an accented key types its plain letter; a digit types nothing");
    await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace");
    for (const l of w.word.slice(0, 2)) await page.locator(`#wcKb .wc-key[data-key="${l}"]`).click();
    ck((await dbg(page)).cur.join("") === w.word.slice(0, 2), "on-screen keys type letters");
    await page.locator('#wcKb .wc-key[data-key="Backspace"]').click();
    ck((await dbg(page)).cur.join("") === w.word.slice(0, 1), "the on-screen Backspace deletes");
    await page.locator('#wcKb .wc-key[data-key="Backspace"]').click();
    ck(await page.evaluate(() => document.activeElement === document.body || !document.activeElement.classList.contains("wc-key")),
       "on-screen keys do not take focus, so Enter always checks");

    // Key colours take the best mark seen for their letter: near, then hit, and a later near doesn't undo it.
    const W = w.word, n = W.length;
    const g1 = W[1] + W[0] + W.slice(2);                         // first two swapped: both near
    const g2 = W[0] + "Q".repeat(n - 1);                         // W[0] in place: hit; Q: miss
    const g3 = "Z" + W[0] + "Z".repeat(n - 2);                   // W[0] elsewhere again
    const keyClass = (l) => page.evaluate((k) => document.querySelector(`#wcKb .wc-key[data-key="${k}"]`).className, l);
    for (const l of g1) await page.locator(`#wcKb .wc-key[data-key="${l}"]`).click();
    await page.locator('#wcKb .wc-key[data-key="Enter"]').click();
    await settle(page);
    ck(/\bnear\b/.test(await keyClass(W[0])) && /\bhit\b/.test(await keyClass(W[2])), "the on-screen Enter checks; keys take their marks");
    await guess(page, g2);
    ck(/\bhit\b/.test(await keyClass(W[0])) && /\bmiss\b/.test(await keyClass("Q")), "a letter seen in place turns its key green");
    await guess(page, g3);
    ck(/\bhit\b/.test(await keyClass(W[0])) && !/\bnear\b/.test(await keyClass(W[0])), "and a later wrong-place mark does not take it back");
    const marks = await dbg(page);
    ck(marks.keyMarks[W[0]] === "hit" && marks.keyMarks.Q === "miss" && marks.keyMarks.Z === "miss", "key marks: hit beats near beats miss");

    // The three marks have a cue that is not colour: a dot, a ring, nothing.
    const cue = await page.evaluate(() => {
      const one = (sel) => { const el = document.querySelector(sel); const s = getComputedStyle(el, "::after");
        return { display: s.display, bg: s.backgroundColor, border: s.borderTopWidth, radius: s.borderRadius }; };
      return { hit: one("#wcGrid .wc-tile.hit"), near: one("#wcGrid .wc-tile.near"), miss: one("#wcGrid .wc-tile.miss"),
               keyHit: one("#wcKb .wc-key.hit"), keyNear: one("#wcKb .wc-key.near") };
    });
    ck(cue.hit.display === "block" && cue.hit.bg !== "rgba(0, 0, 0, 0)" && cue.near.display === "block" && cue.near.bg === "rgba(0, 0, 0, 0)" &&
       parseFloat(cue.near.border) >= 2 && cue.miss.display === "none", "tiles: a solid dot for the right spot, a ring for a wrong spot, nothing for a miss");
    ck(cue.keyHit.display === "block" && cue.keyNear.display === "block" && cue.keyHit.bg !== cue.keyNear.bg, "keys carry the same dot and ring");
    ck((await page.locator("#wcLive").textContent()).indexOf("Guess 3:") === 0 && /Right spot|Wrong spot|Not in word/.test(await page.locator("#wcLive").textContent()),
       `each row's result is read out (${(await page.locator("#wcLive").textContent()).slice(0, 60)}…)`);

    // The flip: one animation a tile, 80 ms apart, transform only; the marks land after.
    await page.keyboard.type(("V".repeat(n)).toLowerCase());
    await page.keyboard.press("Enter");
    const flip = await page.evaluate(() => {
      const anims = document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest("#wcGrid"));
      const props = new Set();
      anims.forEach((a) => a.effect.getKeyframes().forEach((k) => Object.keys(k).forEach((p) => { if (!/^(offset|easing|composite|computedOffset)$/.test(p)) props.add(p); })));
      return { delays: anims.map((a) => a.effect.getTiming().delay).filter((x) => x > 0 || x === 0), props: Array.from(props),
               marked: document.querySelectorAll("#wcGrid .wc-tile.miss").length };
    });
    ck(flip.delays.slice(-n).join() === Array.from({ length: n }, (x, i) => i * 80).join() && flip.props.join() === "transform",
       `the tiles flip in turn, 80 ms apart, on transform only (${flip.delays.slice(-n).join(" ")}; ${flip.props.join()})`);
    await settle(page);

    // Escape quits.
    await page.keyboard.press("Escape");
    ck(await page.locator("#home").isVisible() && await page.evaluate(() => Music.getMode()) === "home", "Escape quits to the home screen, and the music goes home too");
    await ctx.close();
  }

  /* ---------------- sound ---------------- */
  {
    const { ctx, page } = await open(browser);
    const r = await page.evaluate(() => {
      Music.setEnabled(false);
      Sound.init();
      const C = window.AudioContext || window.webkitAudioContext;
      const log = { f: [], g: [] };
      const mo = C.prototype.createOscillator, mg = C.prototype.createGain;
      C.prototype.createOscillator = function () { const o = mo.apply(this, arguments); const s = o.frequency.setValueAtTime;
        o.frequency.setValueAtTime = function (v) { log.f.push(v); return s.apply(this, arguments); }; return o; };
      C.prototype.createGain = function () { const g = mg.apply(this, arguments); const s = g.gain.exponentialRampToValueAtTime;
        g.gain.exponentialRampToValueAtTime = function (v) { log.g.push(v); return s.apply(this, arguments); }; return g; };
      for (let i = 0; i < 7; i++) Sound.flip(i);
      const flip = { f: log.f.slice(), g: Math.max(...log.g) };
      log.f = []; log.g = [];
      Sound.tick(5);
      const tick = Math.max(...log.g);
      log.f = [];
      Sound.setMuted(true);
      Sound.flip(3);
      const muted = log.f.length;
      Sound.setMuted(false);
      C.prototype.createOscillator = mo; C.prototype.createGain = mg;
      return { flip, tick, muted };
    });
    ck(r.flip.f.length === 7 && r.flip.f.every((f) => f >= 140 && f <= 2093) && r.flip.f.every((f, i) => i === 0 || f > r.flip.f[i - 1]),
       `Sound.flip climbs one note a tile, inside 140-2093 Hz (${r.flip.f.map(Math.round).join(" ")})`);
    ck(r.flip.g <= r.tick, `and is no louder than the countdown tick (${r.flip.g} <= ${r.tick})`);
    ck(r.muted === 0, "and is silent when muted");
    await ctx.close();
  }

  /* ---------------- effects: streak, heat, race your best ---------------- */
  {
    const { ctx, page } = await open(browser);
    const words = await plainWords(page);
    await page.evaluate(() => {
      Music.setEnabled(false);
      window.__fx = { banners: [], records: 0, floats: [], lost: 0 };
      const b = UI.banner; UI.banner = function (text) { window.__fx.banners.push(text); return b.apply(UI, arguments); };
      const r = UI.recordMoment; UI.recordMoment = function () { window.__fx.records++; return r.apply(UI, arguments); };
      const f = UI.floatPoints; UI.floatPoints = function (p, at, tags) { window.__fx.floats.push((tags || []).filter(Boolean).map((x) => x.text).join("|")); return f.apply(UI, arguments); };
      const l = Sound.streakLost; Sound.streakLost = function () { window.__fx.lost++; return l.apply(Sound, arguments); };
    });
    await runWith(page, words[0].i);
    await page.evaluate(() => Words.testSetup({ best: 500 }));
    await guess(page, words[0].word);
    let fx = await page.evaluate(() => window.__fx);
    ck(fx.floats[0] === "200 TO BEST" && fx.banners.indexOf("First try!") !== -1 && fx.records === 0,
       `a first-try solve: the chase chip (${fx.floats[0]}) and the First try! banner`);
    for (let k = 1; k < 3; k++) {
      await page.evaluate((q) => __dbg.word(q), words[k].i);
      await page.keyboard.press("Enter");
      await guess(page, words[k].word);
    }
    fx = await page.evaluate(() => window.__fx);
    const d = await dbg(page);
    ck(fx.records === 1 && await page.evaluate(() => document.getElementById("wcScoreBox").classList.contains("record")) && d.passedBest,
       "passing the best marks the moment once, and the score box turns gold");
    ck(d.streak === 3 && fx.banners.indexOf("On fire!") !== -1 && await page.evaluate(() => document.getElementById("words").dataset.heat) === "1",
       "three in a row: the streak banner and heat 1");
    await page.evaluate(() => { Words.next(); __dbg.failWord(); });
    fx = await page.evaluate(() => window.__fx);
    ck(fx.lost === 1 && await page.evaluate(() => document.getElementById("words").dataset.heat) === "0", "a miss after three breaks the streak with its sound, and the heat drops");
    await ctx.close();
  }

  /* ---------------- the end of a run: best, no stars, ad break, no score sent ---------------- */
  {
    const { ctx, page } = await open(browser, { platform: { local: { best: { 10: 1234 } } } });
    ck(await page.evaluate(() => progress.best.words === undefined && progress.best[10] === 1234), "an old save with no Word Crack best loads");
    await page.locator("#tabWords").click();
    ck((await page.locator("#bestScore").textContent()) === "0" && (await page.locator("#playBtn").textContent()).indexOf("PLAY WORD CRACK") !== -1,
       "the Word Crack tab shows a best of 0 and its own Play button");
    await page.evaluate(() => { progress.cm = {}; Music.setEnabled(false); });
    await page.locator("#playBtn").click();
    for (let k = 0; k < 5; k++) {
      await page.evaluate(() => __dbg.solveWord());
      if (k < 4) await page.keyboard.press("Enter");
    }
    ck(!(await page.locator("#wcOver").isVisible()), "after the fifth word the reveal waits for the player");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(150);
    const d = await dbg(page);
    ck(d.over && await page.locator("#wcOver").isVisible(), "five words, then the results");
    ck((await page.locator("#wcOverScore").textContent()) === String(d.score) && (await page.locator("#wcOverSolved").textContent()) === "5/5" &&
       await page.locator("#wcRecap .rev-row").count() === 5 && (await page.locator("#wcRecap .rev-row .q").first().textContent()) === d.results[0].answer,
       "the results show the score, the words solved and a recap row with each word");
    ck((await page.locator("#wcRecap .rev-row .wc-row").first().textContent()) === "1/6" && (await page.locator("#wcOverBestVal").textContent()) === String(d.score),
       "each recap row says the row it was cracked on, and the best shows");
    ck(await page.evaluate(() => progress.best.words) === d.score && await page.locator("#wcOverBest").isVisible(), `the best is saved (${d.score}) and called a new best`);
    ck(await page.evaluate(() => Object.keys(progress.cm).length === 0 && Stars.fresh.length === 0), "no category stars are credited by this mode");
    ck(await page.evaluate(() => Music.getMode()) === "home", "the music goes back to home mode");
    ck(await page.evaluate(() => snapshotProgress().best.words) === d.score, "the save carries best.words");
    await page.locator("#wcHome").click();
    await page.waitForFunction(() => document.getElementById("home").classList.contains("active"), null, { timeout: 3000 });
    const plat = await page.evaluate(() => window.__plat);
    ck(plat.breaks.join() === "words", `leaving a finished run asks the platform for its ad break (${plat.breaks.join()})`);
    ck(!plat.log.some((x) => x.indexOf("sendScore") === 0), "no score is sent to the platform");
    ck((await page.locator("#bestScore").textContent()) === String(d.score), "the Best chip on the tab shows it");

    // A run that is quit saves no best and pays no stars.
    await page.evaluate(() => { progress.best.words = 0; progress.cm = {}; });
    await page.locator("#playBtn").click();
    await page.evaluate(() => { __dbg.solveWord(); Words.next(); __dbg.solveWord(); });
    await page.locator("#wcQuit").click();
    ck(await page.evaluate(() => progress.best.words === 0 && Object.keys(progress.cm).length === 0), "a quit run saves no best (and no stars)");
    ck(!(await page.evaluate(() => window.__plat.breaks.length > 1)), "and quitting mid-run asks for no ad");

    // Play Again from the results, by key.
    await page.locator("#playBtn").click();
    for (let k = 0; k < 5; k++) { await page.evaluate(() => { __dbg.failWord(); Words.next(); }); }
    ck(await page.locator("#wcOver").isVisible(), "a run of five misses still ends on the results");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => !Words.debug().over, null, { timeout: 3000 });
    ck((await dbg(page)).index === 0 && (await dbg(page)).score === 0 && !(await page.locator("#wcOver").isVisible()), "Enter on the results plays again");
    await ctx.close();
  }

  /* ---------------- best merges with Math.max ---------------- */
  for (const [local, cloud, want] of [[500, 999, 999], [500, 100, 500], [null, 300, 300]]) {
    const { ctx, page } = await open(browser, { platform: { local: local == null ? null : { best: { words: local } }, saved: { best: { words: cloud } } } });
    ck(await page.evaluate(() => progress.best.words) === want, `best.words: this device ${local}, cloud ${cloud} -> ${want}`);
    await ctx.close();
  }

  /* ---------------- layout ---------------- */
  for (const [w, h, lang] of [[320, 568, "en"], [320, 568, "de"], [390, 844, "en"], [568, 320, "de"], [844, 390, "de"], [1280, 800, "en"]]) {
    const tag = `${lang} ${w}x${h}`;
    const { ctx, page } = await open(browser, { viewport: { width: w, height: h }, lang });
    const home = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const tabs = Array.from(document.querySelectorAll(".mode-tab"));
      const bar = document.querySelector(".mode-tabs").getBoundingClientRect();
      const tagEl = document.querySelector("#tabWords .new-tag").getBoundingClientRect();
      return { fit: tabs.every((tb) => tb.scrollWidth <= tb.clientWidth + 1 && tb.getBoundingClientRect().right <= bar.right + 0.5),
               inside: bar.left >= 0 && bar.right <= vw + 0.5 && tagEl.right <= vw + 0.5, n: tabs.length,
               hScroll: document.documentElement.scrollWidth > vw + 1 };
    });
    ck(home.n === 3 && home.fit && home.inside && !home.hScroll, `${tag}: the three mode tabs fit the bar, with no sideways scroll`);
    await page.locator("#tabWords").click();
    const play = await page.evaluate(() => { const b = document.getElementById("playBtn"); const r = b.getBoundingClientRect();
      return b.scrollWidth <= b.clientWidth + 1 && r.bottom <= innerHeight + 1; });
    ck(play, `${tag}: PLAY WORD CRACK fits and is on screen`);
    // A four-letter word, then the widest case: a seven-letter one, with a row marked and a letter revealed.
    await page.evaluate(() => { __dbg.startWords(); __dbg.word(wordList(4)[0]); });
    await page.waitForTimeout(600);                        // the screen's and the grid's entrance have settled
    const four = await page.evaluate(() => ({ board: JSON.stringify(document.getElementById("wcBoard").getBoundingClientRect()),
                                              tile: document.querySelector("#wcGrid .wc-tile").getBoundingClientRect().width }));
    await page.evaluate(() => {
      __dbg.word(wordList(7)[0]);
      __dbg.typeWord("ABCDEFG"); __dbg.checkWord();
    });
    await settle(page);
    await page.evaluate(() => { __dbg.typeWord("XY"); Words.hint(); });
    await page.waitForTimeout(350);
    const geo = await page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight;
      const on = (el) => { const r = el.getBoundingClientRect(); return r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5 && r.width > 0; };
      const tiles = Array.from(document.querySelectorAll("#wcGrid .wc-tile"));
      const keys = Array.from(document.querySelectorAll("#wcKb .wc-key"));
      const len = document.getElementById("wcLen");
      const t0 = tiles[0].getBoundingClientRect();
      const keyR = keys.map((k) => k.getBoundingClientRect());
      return { tiles: tiles.every(on), keys: keys.every(on), hint: on(document.getElementById("wcHint")),
               len: on(len) && len.scrollWidth <= len.clientWidth + 1 && len.textContent === "7 " + len.textContent.split(" ")[1],
               board: JSON.stringify(document.getElementById("wcBoard").getBoundingClientRect()), tileW: t0.width,
               noScroll: document.documentElement.scrollHeight <= vh + 1 && document.documentElement.scrollWidth <= vw + 1,
               tile: Math.round(t0.width), key: Math.round(Math.min(...keyR.map((r) => r.width))) + "x" + Math.round(Math.min(...keyR.map((r) => r.height))),
               overlap: keyR.some((r) => r.top < tiles[tiles.length - 1].getBoundingClientRect().bottom && r.left < tiles[tiles.length - 1].getBoundingClientRect().right && r.right > t0.left) };
    });
    ck(geo.tiles && geo.keys && geo.hint && geo.noScroll, `${tag}: the grid (${geo.tile}px tiles), the keyboard (keys ${geo.key}) and the hint button are all on screen, no page scroll`);
    ck(geo.len && !geo.overlap, `${tag}: the "7 letters" line fits, and the keyboard does not cover the grid`);
    // Held upright the width decides, so a four-letter row gets bigger tiles; sideways the height can cap both alike.
    ck(geo.board === four.board && four.tile >= geo.tileW && (w > h || four.tile > geo.tileW),
       `${tag}: the grid's box stays put between words; four-letter tiles are ${four.tile > geo.tileW ? "bigger" : "as big"} (${Math.round(four.tile)}px vs ${Math.round(geo.tileW)}px)`);
    await page.evaluate(() => __dbg.solveWord());
    await page.waitForTimeout(400);
    const rev = await page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight;
      const on = (el) => { const r = el.getBoundingClientRect(); return r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5; };
      const ans = document.getElementById("wcRevAns"), nx = document.getElementById("wcNext");
      return { on: on(ans) && on(nx), nextFits: nx.scrollWidth <= nx.clientWidth + 1,
               expAbove: ans.getBoundingClientRect().bottom <= nx.getBoundingClientRect().top + 1,
               noScroll: document.documentElement.scrollHeight <= vh + 1 && document.documentElement.scrollWidth <= vw + 1 };
    });
    ck(rev.on && rev.nextFits && rev.expAbove && rev.noScroll, `${tag}: the reveal's word and Next button are on screen and clear of each other`);
    for (let k = 0; k < 4; k++) await page.evaluate(() => { Words.next(); __dbg.failWord(); });
    await page.evaluate(() => Words.next());
    await page.waitForTimeout(450);
    const over = await page.evaluate(() => {
      const vh = innerHeight, vw = innerWidth;
      const card = document.querySelector(".wc-over-card").getBoundingClientRect();
      const btn = document.getElementById("wcAgain").getBoundingClientRect(), home = document.getElementById("wcHome").getBoundingClientRect();
      const c = document.querySelector(".wc-over-card");
      return { inside: card.top >= -0.5 && card.bottom <= vh + 0.5 && card.right <= vw + 0.5, buttons: btn.bottom <= vh + 0.5 && home.bottom <= vh + 0.5,
               noScroll: c.scrollHeight <= c.clientHeight + 1 };
    });
    ck(over.inside && over.buttons && over.noScroll, `${tag}: the results card and its buttons fit the screen`);
    await ctx.close();
  }

  /* ---------------- reduced motion ---------------- */
  {
    const { ctx, page } = await open(browser, { reducedMotion: "reduce" });
    const [w] = await plainWords(page);
    await runWith(page, w.i);
    await page.keyboard.type("q".repeat(w.word.length));
    await page.keyboard.press("Enter");
    await page.evaluate(() => {
      // Animations started by the game's script on the grid; the 0.01 ms CSS transitions the reduced-motion rule leaves are not motion.
      window.scripted = () => document.getAnimations().filter((a) => !(a instanceof CSSTransition) && a.effect && a.effect.target &&
                                                                  a.effect.target.closest && a.effect.target.closest("#wcGrid")).length;
    });
    const r = await page.evaluate(() => ({
      anims: scripted(),
      marked: document.querySelectorAll("#wcGrid .wc-tile.miss").length, busy: Words.debug().busy, rows: Words.debug().guesses.length
    }));
    ck(r.anims === 0 && r.marked === w.word.length && !r.busy && r.rows === 1, "reduced motion: no flip, no pop; the row is marked at once");
    await page.keyboard.type(w.word.toLowerCase());
    await page.keyboard.press("Enter");
    const s = await page.evaluate(() => ({
      anims: scripted(),
      over: Words.debug().wordOver, banner: !!(UI._banner && UI._banner._anim && UI._banner._anim.playState === "running")
    }));
    ck(s.over && s.anims === 0 && !s.banner, "and a solve has no bounce and no banner");
    await ctx.close();
  }

  // ---- Monitors: the board grows with the window ----
  // At 1920x1080 the tiles stopped at 72px and the keys at 44px, a phone-sized
  // board in the middle of a monitor. Windows 800px tall or more scale up;
  // shorter laptop windows keep their tuned layout.
  const sizeAt = async (w, h, word) => {
    const { ctx, page } = await open(browser, { viewport: { width: w, height: h } });
    await runWith(page, word);
    await page.waitForTimeout(450);
    const m = await page.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const ls = [...document.querySelectorAll("#words .hud, #wcLen, #wcGrid, #wcHint, #wcKb")].map((e) => e.getBoundingClientRect());
      return { tile: box("#wcGrid .wc-tile").width, key: box(".wc-key").height, kb: box("#wcKb").width,
               bottom: Math.max(...ls.map((r) => r.bottom)), right: Math.max(...ls.map((r) => r.right)),
               sx: document.documentElement.scrollWidth > innerWidth, sy: document.scrollingElement.scrollHeight > innerHeight + 1 };
    });
    await ctx.close();
    return m;
  };
  const fhd = await sizeAt(1920, 1080, "PLANET");
  ck(fhd.tile >= 96 && fhd.key >= 56 && fhd.kb >= 740, "1920x1080: big tiles and keys (" + Math.round(fhd.tile) + "px tiles, " + Math.round(fhd.key) + "px keys)");
  ck(fhd.bottom <= 1080 && fhd.right <= 1920 && !fhd.sx && !fhd.sy, "1920x1080: all of it on screen, no scrolling");
  const qhd = await sizeAt(2560, 1440, "KITCHEN");
  ck(qhd.tile >= 100 && qhd.tile <= 112.5 && !qhd.sx && !qhd.sy && qhd.bottom <= 1440, "2560x1440: seven tiles at most 112px, on screen");
  const lap = await sizeAt(1366, 657, "PLANET");
  ck(lap.tile >= 56 && lap.key <= 44 && lap.bottom <= 657 && !lap.sy, "1366x657 laptop window: tuned layout kept, nothing pushed off screen");
  const phone = await sizeAt(390, 844, "PLANET");
  ck(phone.key === 44 && phone.kb <= 390 && !phone.sx, "phones are unchanged");

  await browser.close();
  suite.report();
})().catch((e) => { console.error(e); process.exit(1); });
