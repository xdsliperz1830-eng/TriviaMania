/**
 * Game feel: the things a player hears and sees around an answer, beyond the
 * score itself. One section per feature; each opens its own page so that a
 * failure in one cannot leak state into the next.
 *
 *   heat   the streak drives the edge glow, the answer sound and the music
 *
 * Nothing here can listen, so sound is checked at the source: which
 * oscillators were created, and at what frequencies.
 */
const { chromium, GAME_URL, createSuite } = require("./harness");
const suite = createSuite("feel");
const ck = (condition, message) => suite.check(condition, message);

const DEBUG_URL = GAME_URL + "?debug";
const PHONE = { width: 390, height: 844 };

/** Open the game with the debug hook on a phone-sized page. */
async function openPage(browser, contextOptions) {
  const context = await browser.newContext(Object.assign({ viewport: PHONE }, contextOptions || {}));
  const page = suite.watch(await context.newPage());
  await page.goto(DEBUG_URL);
  await page.waitForFunction(() => window.__dbg && document.querySelectorAll("#catGrid .cat").length > 0);
  return page;
}

/**
 * Record every audio source made from now on: window.__audio.osc holds, per
 * oscillator, every frequency it was told to play or glide to; .noise counts
 * the noise hits (the drum kit's hats and snare).
 */
const spyAudio = (page) => page.evaluate(() => {
  window.__audio = { osc: [], noise: 0 };
  if (window.__spying) return;
  window.__spying = true;
  const C = window.AudioContext || window.webkitAudioContext;
  const makeOsc = C.prototype.createOscillator;
  C.prototype.createOscillator = function () {
    const osc = makeOsc.apply(this, arguments);
    const freqs = [];
    window.__audio.osc.push(freqs);
    for (const fn of ["setValueAtTime", "exponentialRampToValueAtTime", "linearRampToValueAtTime"]) {
      const orig = osc.frequency[fn];
      osc.frequency[fn] = function (v) { freqs.push(v); return orig.apply(this, arguments); };
    }
    return osc;
  };
  const makeNoise = C.prototype.createBufferSource;
  C.prototype.createBufferSource = function () { window.__audio.noise++; return makeNoise.apply(this, arguments); };
});

/** Run some page code and return the oscillators it created, as lists of frequencies. */
const oscillatorsFrom = (page, code) => page.evaluate((src) => {
  window.__audio.osc = [];
  (0, eval)(src);
  return window.__audio.osc.map((f) => f.slice());
}, code);

/** How many sources (notes and drum hits) the music books in a stretch of time. */
async function sourcesOver(page, ms) {
  await page.evaluate(() => { window.__audio.osc = []; window.__audio.noise = 0; });
  await page.waitForTimeout(ms);
  return page.evaluate(() => window.__audio.osc.length + window.__audio.noise);
}

const heatOn = (page, id) => page.evaluate((i) => document.getElementById(i).dataset.heat, id);
const musicHeat = (page) => page.evaluate(() => Music.getHeat());
const glow = (page, id) => page.evaluate((i) => {
  const cs = getComputedStyle(document.getElementById(i), "::before");
  return { display: cs.display, opacity: Number(cs.opacity), animation: cs.animationName };
}, id);

/* ------------------------------------------------------------------ heat */
async function heat(browser) {
  const page = await openPage(browser);

  // The ladder itself.
  const ladder = await page.evaluate(() => [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 40].map(heatOf));
  ck(ladder.join("") === "000112233444", `heat is 0 below 3 in a row, then 1, 2, 3, 4 at 3, 5, 7, 10 (${ladder.join(" ")})`);

  // A real tap first: it starts the audio the way a player does. Twenty
  // questions, so the round outlasts everything asked of it below.
  await page.locator(".len[data-len='20']").click();
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
  // Count how often the power-down is asked for, without changing what it does.
  await page.evaluate(() => {
    window.__lost = 0;
    const real = Sound.streakLost;
    Sound.streakLost = function () { window.__lost++; return real.apply(this, arguments); };
  });
  const lost = () => page.evaluate(() => window.__lost);
  const answer = async (right) => {
    await page.waitForFunction(() => !state.locked);
    const correct = await page.evaluate(() => state.round[state.index].correctIndex);
    await page.locator(`#answers .ans[data-idx="${right ? correct : (correct + 1) % 4}"]`).click();
    await page.waitForFunction(() => state.locked);
  };
  const next = async () => {
    await page.locator("#nextBtn").click();
    await page.waitForFunction(() => !state.locked);
  };

  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "a round starts cold: no glow, base music");

  // Two right answers: still cold. A miss from there costs nothing extra.
  await answer(true); await next();
  await answer(true); await next();
  ck(await heatOn(page, "quiz") === "0", "two in a row is not yet heat");
  await answer(false); await next();
  ck(await lost() === 0, "breaking a streak of 2 plays no power-down");

  // Three in a row lights it; the fifth steps it up.
  await answer(true); await next();
  await answer(true); await next();
  await answer(true);
  ck(await heatOn(page, "quiz") === "1" && await musicHeat(page) === 1, "three in a row is heat 1, on the screen and in the music");
  await page.waitForTimeout(450);   // past the glow's 350 ms fade
  let g = await glow(page, "quiz");
  ck(g.opacity > 0.2 && g.opacity < 0.5 && g.animation === "none", `heat 1 is a steady, faint glow (opacity ${g.opacity}, animation ${g.animation})`);
  const flame = () => page.evaluate(() => new DOMMatrix(getComputedStyle(document.querySelector("#streakBox .ico")).transform).a);
  const flame1 = await flame();
  ck(flame1 > 1.05, `the flame in the streak box has grown (scale ${flame1.toFixed(2)})`);
  await next();
  await page.evaluate(() => __dbg.streak(4));
  await answer(true);
  ck(await heatOn(page, "quiz") === "2" && await musicHeat(page) === 2, "five in a row is heat 2");
  await page.waitForTimeout(450);
  g = await glow(page, "quiz");
  ck(g.opacity > 0.5 && g.animation === "none", `heat 2 glows brighter and still does not animate (opacity ${g.opacity})`);
  ck(await flame() > flame1, "the flame grows again at heat 2");

  // A miss at heat: everything drops at once, and the power-down plays.
  await next();
  await answer(false);
  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "a wrong answer drops the heat to 0");
  ck(await lost() === 1, "breaking a streak of 3 or more plays the power-down once");
  await next();

  // Only the top level pulses.
  await page.evaluate(() => __dbg.streak(9));
  ck(await heatOn(page, "quiz") === "3", "seven to nine in a row is heat 3");
  g = await glow(page, "quiz");
  ck(g.animation === "none", "heat 3 is still a steady glow");
  await answer(true);
  ck(await heatOn(page, "quiz") === "4" && await musicHeat(page) === 4, "ten in a row is heat 4");
  g = await glow(page, "quiz");
  ck(g.animation === "heatPulse", `only heat 4 pulses (animation ${g.animation})`);
  ck(await page.evaluate(() => Music.getMode()) === "quiz", "heat does not change the music mode");

  // Running out of time breaks the streak the same way.
  await next();
  await page.evaluate(() => Game.timeUp());
  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "a timeout drops the heat to 0");
  ck(await lost() === 2, "a timeout that breaks a streak plays the power-down");
  await next();
  await page.evaluate(() => Game.timeUp());
  ck(await lost() === 2, "a timeout with no streak to lose plays no power-down");

  // Quit, round end and round start all clear it.
  await next();
  await page.evaluate(() => __dbg.streak(7));
  ck(await heatOn(page, "quiz") === "3", "(heat is up before quitting)");
  await page.locator("#quitBtn").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "quitting clears the heat");
  await page.evaluate(() => { __dbg.startQuiz(); __dbg.streak(10); });
  await page.evaluate(() => __dbg.results());
  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "the end of a round clears the heat");
  await page.evaluate(() => { UI.setHeat(3); Game.quitToHome(); UI.setHeat(3); __dbg.startQuiz(); });
  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "a new round starts cold whatever came before");
  ck(await page.evaluate(() => { Music.setHeat(9); const hi = Music.getHeat(); Music.setHeat(-2); return hi === 4 && Music.getHeat() === 0; }),
     "Music.setHeat keeps to 0-4");

  // The answer sound: climbs with the streak, stops one octave up, adds a shimmer.
  // The question is answered first, so its clock is stopped and cannot tick
  // into the counts below.
  await page.evaluate(() => __dbg.wrong());
  await page.evaluate(() => Music.setEnabled(false));      // only the effects are counted below
  await page.waitForTimeout(700);                          // let the buzzer and any booked music notes pass
  await spyAudio(page);
  const TOP = 1046.5;                                      // the top note of the base arpeggio
  const peak = (oscs) => Math.max(...oscs.map((f) => Math.max(...f)));
  const first = await oscillatorsFrom(page, "Sound.correct(1)");
  const tenth = await oscillatorsFrom(page, "Sound.correct(10)");
  ck(first.length === 4 && Math.abs(peak(first) - TOP) < 0.5, `the first right answer is the plain arpeggio (${first.length} notes, top ${peak(first).toFixed(0)} Hz)`);
  ck(tenth.length > first.length, `ten in a row plays more notes than one (${tenth.length} against ${first.length})`);
  ck(peak(tenth) > peak(first), `and plays them higher (${peak(tenth).toFixed(0)} Hz against ${peak(first).toFixed(0)} Hz)`);
  const peaks = [];
  for (let n = 1; n <= 12; n++) peaks.push(peak(await oscillatorsFrom(page, `Sound.correct(${n})`)));
  ck(peaks.slice(0, 8).every((p, i) => i === 0 || p > peaks[i - 1]), "each of the first eight answers in a row sounds higher than the last");
  ck(peaks.every((p) => p <= TOP * 2 + 0.5), `nothing goes more than one octave over the base (highest ${Math.max(...peaks).toFixed(0)} Hz)`);
  ck(peaks.slice(8).every((p) => Math.abs(p - TOP * 2) < 0.5) && peak(await oscillatorsFrom(page, "Sound.correct(40)")) <= TOP * 2 + 0.5,
     "past the octave it stays there");
  const four = await oscillatorsFrom(page, "Sound.correct(4)");
  const five = await oscillatorsFrom(page, "Sound.correct(5)");
  ck(four.length === 4 && five.length > 4, `the shimmer starts at five in a row (${four.length} notes, then ${five.length})`);
  const down = await oscillatorsFrom(page, "Sound.streakLost()");
  const all = down.reduce((a, f) => a.concat(f), []);
  ck(down.length > 0 && Math.min(...all) >= 140, `the power-down stays above 140 Hz, where a phone speaker can play it (lowest ${Math.min(...all).toFixed(0)} Hz)`);
  ck(down.every((f) => f[0] >= f[f.length - 1]) && all[0] > all[all.length - 1], "and it falls");
  await page.evaluate(() => Sound.setMuted(true));
  const muted = await oscillatorsFrom(page, "Sound.correct(10); Sound.streakLost()");
  ck(muted.length === 0, "muted: neither sound makes a single oscillator");
  await page.evaluate(() => Sound.setMuted(false));

  // The music: more going on at heat 3 than at heat 0, a full bar of each.
  await page.evaluate(() => { Music.setEnabled(true); Music.setHeat(0); });
  await page.waitForTimeout(250);
  const cold = await sourcesOver(page, 2100);
  await page.evaluate(() => Music.setHeat(3));
  await page.waitForTimeout(250);
  const hot = await sourcesOver(page, 2100);
  ck(cold > 0 && hot > cold * 1.2, `the music books more at heat 3 than at heat 0 (${hot} sources against ${cold})`);
  await page.evaluate(() => { Music.setHeat(0); Game.quitToHome(); });

  // Block Blitz: the same ladder on its own screen.
  await page.locator("#tabBlocks").click();
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active"));
  const board = () => page.evaluate(() => Blocks.debug());
  const idle = () => page.waitForFunction(() => { const d = Blocks.debug(); return !d.busy && !d.open && d.picked === 0 && !d.over; });
  ck(await heatOn(page, "blocks") === "0", "Block Blitz starts cold");
  for (let i = 0; i < 3; i++) {
    await idle();
    await page.locator("#bkBoard .bk-block:not(.pop)").first().click();
    await page.waitForFunction(() => Blocks.debug().open);
    const d = await board();
    await page.locator(`#bkAnswers .ans[data-idx="${d.correctIndex}"]`).click();
    await page.waitForFunction((n) => Blocks.debug().streak === n, i + 1);
    if (i === 1) ck(await heatOn(page, "blocks") === "0", "two in a row in Block Blitz is not yet heat");
  }
  ck(await heatOn(page, "blocks") === "1" && await musicHeat(page) === 1, "three in a row in Block Blitz is heat 1");
  await page.waitForTimeout(450);
  g = await glow(page, "blocks");
  ck(g.opacity > 0.2 && g.animation === "none", `Block Blitz has the same steady glow (opacity ${g.opacity})`);
  const before = await lost();
  await idle();
  await page.locator("#bkBoard .bk-block:not(.pop)").first().click();
  await page.waitForFunction(() => Blocks.debug().open);
  const d = await board();
  await page.locator(`#bkAnswers .ans[data-idx="${(d.correctIndex + 1) % 4}"]`).click();
  await page.waitForFunction(() => Blocks.debug().streak === 0);
  ck(await heatOn(page, "blocks") === "0" && await musicHeat(page) === 0, "a wrong answer in Block Blitz drops the heat to 0");
  ck(await lost() === before + 1, "and plays the power-down");
  await page.evaluate(() => UI.setHeat(2));
  await page.locator("#bkQuit").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck(await heatOn(page, "blocks") === "0" && await musicHeat(page) === 0, "quitting Block Blitz clears the heat");
  await page.context().close();

  // Reduced motion: no glow at any level, on either screen.
  const calm = await openPage(browser, { reducedMotion: "reduce" });
  await calm.evaluate(() => { __dbg.startQuiz(); __dbg.streak(10); });
  ck(await heatOn(calm, "quiz") === "4", "(reduced motion: the heat level itself still follows the streak)");
  ck((await glow(calm, "quiz")).display === "none", "reduced motion hides the quiz glow");
  await calm.evaluate(() => { Game.quitToHome(); __dbg.startBlocks(); UI.setHeat(4); });
  ck((await glow(calm, "blocks")).display === "none", "reduced motion hides the Block Blitz glow");
  await calm.context().close();
}

(async () => {
  const browser = await chromium.launch();
  await heat(browser);
  await browser.close();
  suite.report();
})();
