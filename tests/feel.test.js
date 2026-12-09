/**
 * Game feel: the things a player hears and sees around an answer, beyond the
 * score itself. One section per feature; each opens its own page so that a
 * failure in one cannot leak state into the next.
 *
 *   heat        the streak drives the edge glow, the answer sound and the music
 *   countdown   the bolt badge while FAST is on offer, ticks that climb over
 *               the last five seconds, CLUTCH for a last-second right answer,
 *               and the chips under the floating points (at most two)
 *   blast       Block Blitz: the group pops as a ripple from the tapped block,
 *               with a run of notes that grows with the group, a thud as the
 *               blocks land, a rumble before a penalty row, and the streak
 *               multiplier as a chip on the points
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
    __dbg.noGolden();      // an ordinary round: golden questions have their own sound, banner and suite (golden.test.js)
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
  await page.evaluate(() => { __dbg.startQuiz(); __dbg.noGolden(); __dbg.streak(10); });
  await page.evaluate(() => __dbg.results());
  ck(await heatOn(page, "quiz") === "0" && await musicHeat(page) === 0, "the end of a round clears the heat");
  await page.evaluate(() => { UI.setHeat(3); Game.quitToHome(); UI.setHeat(3); __dbg.startQuiz(); __dbg.noGolden(); });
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
  ck(cold > 0 && hot > cold, `the music books more at heat 3 than at heat 0 (${hot} sources against ${cold})`);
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
  await calm.evaluate(() => { __dbg.startQuiz(); __dbg.noGolden(); __dbg.streak(10); });
  ck(await heatOn(calm, "quiz") === "4", "(reduced motion: the heat level itself still follows the streak)");
  ck((await glow(calm, "quiz")).display === "none", "reduced motion hides the quiz glow");
  await calm.evaluate(() => { Game.quitToHome(); __dbg.startBlocks(); UI.setHeat(4); });
  ck((await glow(calm, "blocks")).display === "none", "reduced motion hides the Block Blitz glow");
  await calm.context().close();
}

/* ------------------------------------------------------------- countdown */
async function countdown(browser) {
  const page = await openPage(browser);
  await page.locator(".len[data-len='20']").click();      // a real tap starts the audio; 20 questions outlast the section
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
  await page.evaluate(() => {
    __dbg.noGolden();      // an ordinary round, so every answer here has only the countdown's own chips and points
    window.__clutch = 0; window.__ticks = [];
    const zip = Sound.clutch, tick = Sound.tick;
    Sound.clutch = function () { window.__clutch++; return zip.apply(this, arguments); };
    Sound.tick = function (left) { window.__ticks.push(left); return tick.apply(this, arguments); };
    // every change to the timer's classes, to show they are not written per frame
    window.__timerWrites = 0;
    new MutationObserver((list) => { window.__timerWrites += list.length; })
      .observe(document.getElementById("timerEl"), { attributes: true, attributeFilter: ["class"] });
  });
  const fastOn = () => page.evaluate(() => document.getElementById("timerEl").classList.contains("fast"));
  const bolt = () => page.evaluate(() => {
    const el = document.querySelector("#timerEl .timer-bolt"), cs = getComputedStyle(el), r = el.getBoundingClientRect();
    return { opacity: Number(cs.opacity), left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width };
  });
  const box = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join(","); }, sel);
  const ringColour = () => page.evaluate(() => getComputedStyle(document.getElementById("timerBar")).stroke);
  const writes = () => page.evaluate(() => { const n = window.__timerWrites; window.__timerWrites = 0; return n; });
  /** The newest floating points: its text and its chips. */
  const float = () => page.evaluate(() => {
    const all = document.querySelectorAll(".float-pts"), n = all[all.length - 1];
    if (!n) return null;
    return { points: n.firstChild.textContent, chips: Array.from(n.querySelectorAll(".float-tag")).map((c) => c.dataset.kind + ":" + c.textContent) };
  });
  const noFloats = () => page.waitForFunction(() => !document.querySelector(".float-pts"));   // each removes itself after 1 s
  const next = async () => {
    await page.evaluate(() => Game.next());
    await page.waitForFunction(() => !state.locked);
  };

  // The bolt: on from the start of a question, off at the 3-second mark.
  ck(await fastOn(), "a question starts with the FAST badge on the timer");
  // Past the screen's own entrance and the badge's 220 ms pop, so boxes can be compared below.
  await page.waitForFunction(() => document.getElementById("quiz").getAnimations().length === 0 &&
    document.querySelector("#timerEl .timer-bolt").getAnimations().length === 0);
  let b = await bolt();
  const vw = page.viewportSize().width;
  ck(b.opacity === 1 && b.width > 12, `the bolt is showing (opacity ${b.opacity}, ${Math.round(b.width)} px wide)`);
  ck(b.left >= 0 && b.right <= vw && b.top >= 0, `and sits inside the screen (${Math.round(b.left)} to ${Math.round(b.right)} of ${vw})`);
  const quit = await page.evaluate(() => { const r = document.getElementById("quitBtn").getBoundingClientRect(); return { bottom: r.bottom }; });
  ck(b.top >= quit.bottom, "clear of the buttons above the timer");
  const blue = await ringColour();
  const timerWith = await box("#timerEl"), areaWith = await box("#qArea"), barWith = await box(".progress");
  await writes();
  await page.waitForTimeout(500);
  ck(await writes() === 0 && await fastOn(), "inside a zone the timer's classes are not written at all");

  await page.evaluate(() => __dbg.clock(12.25));           // a quarter second before the mark
  ck(await fastOn(), "at 12.25 s left the badge is still on");
  await page.waitForFunction(() => !document.getElementById("timerEl").classList.contains("fast"), null, { timeout: 3000 });
  const offAt = await page.evaluate(() => state.timeLeft);
  ck(offAt <= 12 && offAt > 11.6, `it goes at the 3-second mark (${offAt.toFixed(2)} s left)`);
  ck(await writes() === 1, "one class change takes it away");
  await page.waitForTimeout(350);
  b = await bolt();
  ck(b.opacity === 0, "the bolt has faded out");
  ck(await ringColour() === blue, `the ring keeps its colour through the FAST window (${blue})`);
  ck(await box("#timerEl") === timerWith && await box("#qArea") === areaWith && await box(".progress") === barWith,
     "the badge coming and going moves nothing: timer, progress bar and question area stay put");
  ck(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no sideways scroll");

  // The middle of a question: points with no chip.
  await page.evaluate(() => { __dbg.clock(8); __dbg.correct(); });
  let f = await float();
  ck(f && f.chips.length === 0 && /^\+\d+$/.test(f.points), `an answer at 8 s left floats plain points (${f && f.points})`);
  await next();

  // FAST: within 3 s of the start. The badge goes once the question is answered.
  ck(await fastOn(), "the badge is back on the next question");
  await noFloats();
  await page.evaluate(() => __dbg.correct());
  f = await float();
  ck(f && f.chips.join() === "fast:FAST!", `a right answer inside 3 s gets the FAST chip (${f && f.chips.join()})`);
  ck(!(await fastOn()), "once answered, the badge is gone");
  ck(await page.evaluate(() => window.__clutch) === 0, "and it is not a clutch");
  await next();
  await noFloats();
  await page.evaluate(() => __dbg.wrong());
  ck(await float() === null, "a wrong answer floats nothing, however fast");
  await next();

  // CLUTCH: 3 s or less left. A chip, the zip, a gold flash; no points.
  await page.evaluate(() => { __dbg.streak(0); __dbg.clock(2.5); });
  await page.waitForFunction(() => document.getElementById("quiz").classList.contains("urgent"));
  const scoreBefore = await page.evaluate(() => state.score);
  await page.evaluate(() => __dbg.correct());
  f = await float();
  ck(f && f.chips.join() === "clutch:CLUTCH!", `a right answer with under 3 s left gets the CLUTCH chip (${f && f.chips.join()})`);
  ck(await page.evaluate(() => window.__clutch) === 1, "and the clutch zip, once");
  const flash = await page.evaluate(() => UI._flash ? { kind: UI._flash.dataset.kind, state: UI._flash._anim && UI._flash._anim.playState } : null);
  ck(flash && flash.kind === "good" && flash.state === "running", `and a gold flash (${JSON.stringify(flash)})`);
  const gained = await page.evaluate((s) => state.score - s, scoreBefore);
  ck(gained >= 100 && gained <= 108, `the clutch itself is worth nothing: 100 plus the speed bonus for 2.5 s or less (${gained})`);
  ck(!(await page.evaluate(() => document.getElementById("quiz").classList.contains("urgent"))), "the red glow stops with the answer");
  await next();

  // Never both, at every point on the clock.
  const rows = [];
  for (const left of [15, 13.5, 12.01, 12, 11.99, 9, 3.01, 3, 2.99, 0.2]) {
    await noFloats();
    await page.evaluate((s) => { __dbg.clock(s); __dbg.correct(); }, left);
    rows.push({ left, chips: (await float()).chips });
    await next();
  }
  const want = (left) => (left >= 12 ? "fast:FAST!" : left <= 3 ? "clutch:CLUTCH!" : "");
  ck(rows.every((r) => r.chips.join() === want(r.left)),
     "FAST from 15 s down to 12 s left, nothing between, CLUTCH from 3 s down: " + rows.map((r) => r.left + "=" + (r.chips.join() || "none")).join(" "));
  ck(rows.every((r) => r.chips.length <= 1), "FAST and CLUTCH never appear together");

  // The chips: at most two, in a fixed order whatever order they are passed in.
  const kinds = (tags) => page.evaluate((list) => {
    UI.floatPoints(100, { left: 190, top: 400, width: 10, height: 10 }, list);
    const all = document.querySelectorAll(".float-pts"), n = all[all.length - 1];
    return Array.from(n.querySelectorAll(".float-tag")).map((c) => c.dataset.kind).join();
  }, tags);
  const tag = (kind) => ({ kind, text: kind.toUpperCase() });
  ck(await kinds([tag("mult"), tag("best"), tag("fast"), tag("x2")]) === "x2,fast", "four tags: x2 and FAST win the two places");
  ck(await kinds([tag("best"), tag("clutch"), tag("x2")]) === "x2,clutch", "x2 goes above CLUTCH");
  ck(await kinds([tag("mult"), tag("best"), tag("clutch")]) === "clutch,best", "CLUTCH goes above TO BEST, and the multiplier waits");
  ck(await kinds([tag("mult"), false, null, tag("best")]) === "best,mult", "empty slots are skipped");
  ck(await kinds([tag("other"), tag("mult")]) === "mult,other", "a kind it does not know goes last");
  ck(await kinds(undefined) === "" && await kinds([]) === "" && await kinds([false]) === "", "no tags, no chips");

  // The ticks. Music off and the last notes gone, so only effects are counted.
  await page.evaluate(() => Music.setEnabled(false));
  await page.waitForTimeout(700);
  await spyAudio(page);
  await page.evaluate(() => { window.__ticks = []; __dbg.clock(5.4); });
  await page.waitForFunction(() => state.locked, null, { timeout: 8000 });     // the question runs out by itself
  const asked = await page.evaluate(() => window.__ticks);
  ck(asked.join() === "5,4,3,2,1", `the quiz clock ticks once a second over the last five, saying how many are left (${asked.join()})`);
  const heard = (await page.evaluate(() => window.__audio.osc.map((o) => o[0]))).filter((hz) => hz >= 800);
  ck(heard.join() === "880,988,1047,1175,1319", `each tick is higher than the one before (${heard.join(" ")} Hz)`);
  const plain = await oscillatorsFrom(page, "Sound.tick()");
  ck(plain.length === 1 && plain[0][0] === 880, "a tick with no number (Block Blitz's rising row, the auto-pick) is the same 880 Hz as before");
  const zip = await oscillatorsFrom(page, "Sound.clutch()");
  const zipAll = zip.reduce((a, o) => a.concat(o), []);
  ck(zip.length > 0 && zip.every((o) => o[o.length - 1] > o[0]), "the clutch zip rises");
  ck(Math.min(...zipAll) >= 140 && Math.max(...zipAll) <= 2100, `between 140 Hz and the top of the answer sound (${Math.min(...zipAll)} to ${Math.max(...zipAll)} Hz)`);
  await page.evaluate(() => Sound.setMuted(true));
  ck((await oscillatorsFrom(page, "Sound.tick(2); Sound.clutch()")).length === 0, "muted: neither makes a single oscillator");
  await page.evaluate(() => { Sound.setMuted(false); Game.quitToHome(); });

  // Block Blitz: its question clock passes its seconds too.
  await page.locator("#tabBlocks").click();
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active"));
  await page.waitForFunction(() => { const d = Blocks.debug(); return !d.busy && !d.open && !d.over; });
  await page.locator("#bkBoard .bk-block:not(.pop)").first().click();
  await page.waitForFunction(() => Blocks.debug().open);
  // Let the question's clock draw a frame or two first: its first frame only notes the second it is in, without a tick.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 120)))));
  await page.evaluate(() => { window.__ticks = []; window.__audio.osc = []; Blocks.testSetup({ timeLeft: 2.95 }); });   // well inside the third second, so a slow frame cannot skip its tick
  await page.waitForFunction(() => !Blocks.debug().open, null, { timeout: 8000 });   // time runs out and the sheet closes
  const bkAsked = await page.evaluate(() => window.__ticks);
  ck(bkAsked.slice(0, 3).join() === "3,2,1", `Block Blitz's question clock ticks with its seconds left (${bkAsked.join()})`);
  const bkHeard = (await page.evaluate(() => window.__audio.osc.map((o) => o[0]))).filter((hz) => hz >= 800).slice(0, 3);
  ck(bkHeard.join() === "1047,1175,1319", `so its last ticks climb as well (${bkHeard.join(" ")} Hz)`);
  await page.locator("#bkQuit").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));

  // The Daily Challenge: same badge, same chip, and exactly the score it always gave.
  await page.evaluate(() => Game.start(true));
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
  ck(await page.evaluate(() => state.daily) && await fastOn(), "the Daily Challenge shows the badge too");
  await noFloats();
  await page.evaluate(() => { __dbg.clock(2); __dbg.correct(); });
  f = await float();
  const dailyScore = await page.evaluate(() => state.score);
  ck(f && f.chips.join() === "clutch:CLUTCH!" && dailyScore === 107, `a clutch in the Daily scores 100 + 7 for 2 s left, as before (${dailyScore})`);
  await page.evaluate(() => Game.quitToHome());
  await page.context().close();

  // Small screens, in German (the longest words): nothing pokes out.
  for (const [w, h] of [[320, 568], [568, 320]]) {
    const small = await openPage(browser, { viewport: { width: w, height: h } });
    await small.evaluate(() => setLanguage("de"));
    await small.waitForFunction(() => I18n.code() === "de");
    await small.evaluate(() => { __dbg.startQuiz(); __dbg.noGolden(); });
    await small.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
    await small.waitForTimeout(350);
    const at = await small.evaluate(() => {
      const r = document.querySelector("#timerEl .timer-bolt").getBoundingClientRect();
      const q = document.getElementById("quitBtn").getBoundingClientRect();
      return { on: document.getElementById("timerEl").classList.contains("fast"), left: r.left, right: r.right, top: r.top,
               quitBottom: q.bottom, wide: document.documentElement.scrollWidth, tall: document.documentElement.scrollHeight };
    });
    ck(at.on && at.left >= 0 && at.right <= w && at.top >= at.quitBottom, `${w}x${h}: the bolt is on screen and clear of the buttons (right edge ${Math.round(at.right)} of ${w})`);
    ck(at.wide <= w && at.tall <= h, `${w}x${h}: nothing scrolls with the badge showing (${at.wide}x${at.tall})`);
    // A real fast answer and a real clutch, then two chips at each screen edge.
    const inside = () => small.evaluate(() => Array.from(document.querySelectorAll(".float-pts, .float-pts .float-tag")).map((n) => {
      const r = n.getBoundingClientRect();
      return r.left >= 0 && r.right <= window.innerWidth;
    }));
    await small.evaluate(() => __dbg.correct());
    await small.waitForTimeout(250);                       // the float is at full size by a fifth of its 1 s rise
    let ok = await inside();
    ck(ok.length === 2 && ok.every(Boolean) && await small.evaluate(() => document.querySelector(".float-tag").textContent) === "SCHNELL!",
       `${w}x${h}: the German FAST chip fits`);
    await small.evaluate(() => { Game.next(); __dbg.clock(2); __dbg.correct(); });
    await small.waitForTimeout(250);
    ok = await inside();
    ck(ok.length === 4 && ok.every(Boolean), `${w}x${h}: so does the CLUTCH chip`);
    await small.waitForFunction(() => !document.querySelector(".float-pts"));
    await small.evaluate(() => {
      const two = [{ kind: "clutch", text: t("clutch") }, { kind: "best", text: "NOCH 1250 BIS REKORD" }];
      UI.floatPoints(1234, { left: 0, top: 200, width: 8, height: 8 }, two);
      UI.floatPoints(1234, { left: window.innerWidth - 8, top: 260, width: 8, height: 8 }, two);
    });
    await small.waitForTimeout(250);
    ok = await inside();
    ck(ok.length === 6 && ok.every(Boolean) && await small.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
       `${w}x${h}: two chips at either edge of the screen stay on it`);
    await small.context().close();
  }

  // Every language's own two chips at the edge of a 320 px screen.
  const narrow = await openPage(browser, { viewport: { width: 320, height: 568 } });
  for (const code of ["en", "es", "pt", "de"]) {
    await narrow.evaluate((c) => setLanguage(c), code);
    await narrow.waitForFunction((c) => I18n.code() === c, code);
    await narrow.waitForFunction(() => !document.querySelector(".float-pts"));
    const fits = await narrow.evaluate(() => {
      const two = [{ kind: "clutch", text: t("clutch") }, { kind: "fast", text: t("fast") }];
      UI.floatPoints(150, { left: 0, top: 200, width: 8, height: 8 }, two);
      UI.floatPoints(150, { left: window.innerWidth - 8, top: 260, width: 8, height: 8 }, two);
      return new Promise((done) => setTimeout(() => done({
        text: t("clutch"),
        ok: Array.from(document.querySelectorAll(".float-pts, .float-pts .float-tag")).every((n) => {
          const r = n.getBoundingClientRect();
          return r.left >= 0 && r.right <= window.innerWidth;
        })
      }), 250));
    });
    ck(fits.ok && fits.text.length <= 12, `${code}: "${fits.text}" and the FAST chip fit at the edge of a 320 px screen`);
  }
  await narrow.context().close();

  // Reduced motion: the badge is a still picture, and the flash stands down.
  const calm = await openPage(browser, { reducedMotion: "reduce" });
  await calm.evaluate(() => { __dbg.startQuiz(); __dbg.noGolden(); });
  await calm.waitForTimeout(100);
  ck(await calm.evaluate(() => document.getElementById("timerEl").classList.contains("fast") &&
       Number(getComputedStyle(document.querySelector("#timerEl .timer-bolt")).opacity) === 1),
     "reduced motion: the badge is still shown, with no pop");
  await calm.evaluate(() => { __dbg.clock(2); __dbg.correct(); });
  ck(await calm.evaluate(() => !UI._flash && !UI._banner), "reduced motion: a clutch makes no flash");
  await calm.context().close();
}

/* ----------------------------------------------------------------- blast */
async function blast(browser) {
  const page = await openPage(browser);
  await page.locator("#tabBlocks").click();               // a real tap starts the audio
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active"));

  // Count the calls, and watch every block that pops: its delay, and how far
  // it is from the block that was tapped.
  const instrument = (p) => p.evaluate(() => {
    Blocks.testSetup({ autoPick: 0 });                    // nothing is picked for a waiting player here
    window.__calls = { blast: [], land: 0, rumble: 0, hush: 0 };
    const real = { blast: Sound.blast, land: Sound.land, rumble: Sound.rumble, hush: Sound.hush };
    Sound.blast = function (n) { window.__calls.blast.push(n); return real.blast.apply(this, arguments); };
    Sound.land = function () { window.__calls.land++; return real.land.apply(this, arguments); };
    Sound.rumble = function () { window.__calls.rumble++; return real.rumble.apply(this, arguments); };
    Sound.hush = function () { window.__calls.hush++; return real.hush.apply(this, arguments); };
    document.getElementById("bkBoard").addEventListener("click", (e) => {
      const el = e.target.closest(".bk-block");
      if (el && el._block) window.__tapped = { col: el._block.col, row: el._block.row };
    }, true);
    window.__pops = [];
    new MutationObserver((list) => list.forEach((m) => {
      const el = m.target, b = el._block;
      if (!b || !el.classList.contains("pop") || el.__seen) return;
      el.__seen = true;
      const o = window.__tapped || { col: 0, row: 0 };
      const floats = document.querySelectorAll(".float-pts"), newest = floats[floats.length - 1];   // this blast's own points
      window.__pops.push({ delay: parseFloat(el.style.animationDelay) || 0,
        far: Math.abs(b.col - o.col) + Math.abs(b.row - o.row),
        chips: Array.from(newest ? newest.querySelectorAll(".float-tag") : []).map((c) => c.dataset.kind + ":" + c.textContent).join() });
    })).observe(document.getElementById("bkBoard"), { attributes: true, attributeFilter: ["class"], subtree: true });
  });
  await instrument(page);
  const idle = (p) => p.waitForFunction(() => { const d = Blocks.debug(); return !d.busy && !d.open && d.picked === 0 && !d.over; });
  const count = (p) => p.evaluate(() => document.querySelectorAll("#bkBoard .bk-block:not(.pop)").length);
  const pick = async (p, selector) => {
    await idle(p);
    await p.locator(selector || "#bkBoard .bk-block:not(.pop)").first().click();
    await p.waitForFunction(() => Blocks.debug().open);
    return p.evaluate(() => Blocks.debug());
  };
  /** Answer the open question right, and time the turn from the answer to the board being free again. */
  const blastIt = (p) => p.evaluate(() => new Promise((done) => {
    window.__pops = [];
    const d = Blocks.debug(), t0 = performance.now();
    document.querySelector('#bkAnswers .ans[data-idx="' + d.correctIndex + '"]').click();
    const poll = setInterval(() => {
      const now = Blocks.debug();
      if (now.busy || now.open || now.picked) return;
      clearInterval(poll);
      done({ ms: performance.now() - t0, pops: window.__pops, score: now.score, streak: now.streak });
    }, 5);
  }));
  /** True when no block nearer the tapped one pops later than one further away. */
  const outward = (pops) => pops.every((a) => pops.every((b) => a.far >= b.far || a.delay < b.delay));

  // A group of 12 from the bottom-left corner: a ripple, a run of 12 notes, a thump, and the turn is no slower.
  await idle(page);
  await page.evaluate(() => Blocks.testSetup({ group: 12 }));
  let d = await pick(page, "#bkBoard .bk-block");
  ck(d.picked === 12, `(the test hook makes a group of exactly 12: ${d.picked})`);
  let r = await blastIt(page);
  ck(r.ms <= 1500, `a blast of 12 is over within 1500 ms of the answer, no slower than before the ripple (${Math.round(r.ms)} ms)`);
  ck(r.ms > 1100, `(and the turn really ran: ${Math.round(r.ms)} ms)`);
  ck(r.pops.length === 12 && await count(page) === 35 - 12, `all 12 blocks pop and only they go (${r.pops.length} popped)`);
  const delays = r.pops.map((p) => p.delay).sort((a, b) => a - b);
  ck(delays[0] === 0 && new Set(delays).size === 12, `each block pops at its own moment, the tapped one first (${delays.join(" ")} ms)`);
  ck(delays[11] <= 180, `the last block of a big group starts no more than 180 ms late (${delays[11]} ms)`);
  ck(outward(r.pops), "the ripple runs outward from the tapped block: nearer blocks never pop after further ones");
  ck(r.score === 12 * 12 * 10, `the score is still size squared times 10 (${r.score})`);
  ck(r.pops[0].chips === "", "a first right answer has no multiplier, so no chip");
  let calls = await page.evaluate(() => window.__calls);
  ck(calls.blast.join() === "12", `the blast sound is asked for once, with the size of the group (${calls.blast.join()})`);
  ck(calls.land === 1, "the blocks above fall, and land with a thud");
  ck(await page.evaluate(() => !!UI._banner && UI._banner.textContent === t("hugeBlast")), "a group of 8 or more still gets its banner");

  // A small group: the steps are the notes' own 30 ms.
  await idle(page);
  await page.evaluate(() => {
    Blocks.testSetup({ group: 3 });
    for (const el of document.querySelectorAll("#bkBoard .bk-block:not(.pop)")) el.toggleAttribute("data-corner", !!el._block && el._block.col === 0 && el._block.row === 0);
  });
  d = await pick(page, "#bkBoard .bk-block[data-corner]");
  const small = d.picked;
  r = await blastIt(page);
  const want = Array.from({ length: small }, (_, i) => i * 30).join();
  ck(r.pops.map((p) => p.delay).sort((a, b) => a - b).join() === want, `a group of ${small} pops 30 ms apart, in time with its notes (${want})`);
  ck(r.ms <= 1500, `and its turn is over within 1500 ms too (${Math.round(r.ms)} ms)`);
  ck(r.streak === 2 && r.pops[0].chips === "mult:x1.25", `two in a row shows the multiplier it scored with (${r.pops[0].chips})`);

  // The multiplier chip at three in a row.
  await idle(page);
  await page.evaluate(() => Blocks.testSetup({ streak: 2, sinceRise: 0 }));
  d = await pick(page);
  const before = d.score, size = d.picked;
  r = await blastIt(page);
  ck(r.streak === 3 && r.pops[0].chips === "mult:x1.5", `three in a row floats the points with an "x1.5" chip (${r.pops[0].chips})`);
  ck(r.score - before === Math.round(size * size * 10 * 1.5), `and scores what it always did: ${size} squared times 10 times 1.5 (${r.score - before})`);

  // A bomb: the row ripples from the tapped block, with its own explosion and no note run or chip.
  await idle(page);
  await page.evaluate(() => { window.__calls.blast = []; window.__pops = []; Blocks.testSetup({ bombs: 1, sinceRise: 0 }); });
  await page.locator("#bkBomb").click();
  const row = await page.evaluate(() => Blocks.debug().grid.filter((col) => col[0]).length);
  const atBomb = await count(page);
  await page.locator("#bkBoard .bk-block:not(.pop)").first().click();
  await page.waitForFunction(() => window.__pops.length > 0);
  await idle(page);
  const bomb = await page.evaluate(() => ({ pops: window.__pops, calls: window.__calls.blast.length }));
  ck(bomb.pops.length === row && await count(page) === atBomb - row, `a bomb still takes exactly its row (${bomb.pops.length} of ${row})`);
  ck(row < 2 || (outward(bomb.pops) && Math.max(...bomb.pops.map((p) => p.delay)) > 0), "and the row ripples away from the block that was tapped");
  ck(bomb.calls === 0 && bomb.pops.every((p) => p.chips === ""), "a bomb keeps its own explosion: no note run, and no multiplier chip");

  // A Lucky Block: blocks all over the board, rippling from the lucky one.
  await page.evaluate(() => { window.__calls.blast = []; Blocks.testSetup({ luckyAt: [3, 0], sinceRise: 0 }); });
  d = await pick(page, "#bkBoard .bk-block.lucky");
  const luckySize = d.picked;
  r = await blastIt(page);
  calls = await page.evaluate(() => window.__calls);
  ck(d.lucky && r.pops.length === luckySize && calls.blast.join() === String(luckySize), `a Lucky Block blast pops all ${luckySize} of its blocks and plays their run`);
  ck(outward(r.pops) && Math.max(...r.pops.map((p) => p.delay)) <= 180, "it ripples outward from the Lucky Block, inside the same 180 ms");
  ck(r.ms <= 1500, `and takes no longer (${Math.round(r.ms)} ms)`);

  // A wrong answer: the rumble, and the penalty row lands when it always did.
  await page.evaluate(() => Blocks.testSetup({ sinceRise: 0 }));
  d = await pick(page);
  const atWrong = await count(page);
  const rowAt = await page.evaluate(([wrong, had]) => new Promise((done) => {
    const t0 = performance.now();
    document.querySelector('#bkAnswers .ans[data-idx="' + wrong + '"]').click();
    const poll = setInterval(() => {
      if (document.querySelectorAll("#bkBoard .bk-block:not(.pop)").length <= had) return;
      clearInterval(poll);
      done(performance.now() - t0);
    }, 5);
  }), [(d.correctIndex + 1) % 4, atWrong]);
  calls = await page.evaluate(() => window.__calls);
  ck(calls.rumble === 1, "a wrong answer starts the rumble, once");
  ck(rowAt >= 1850 && rowAt <= 2300 && await count(page) === atWrong + 7, `and the penalty row lands 1.9 s after the answer, as before (${Math.round(rowAt)} ms)`);
  ck(calls.blast.join() === String(luckySize) && calls.hush === 0, "nothing else is played for it");
  await idle(page);

  // The sounds themselves. Music off and its last notes gone, so only effects are counted.
  await page.evaluate(() => Music.setEnabled(false));
  await page.waitForTimeout(700);
  await spyAudio(page);
  const flat = (oscs) => oscs.reduce((a, o) => a.concat(o), []);
  const notesOf = (oscs) => oscs.filter((o) => o.length === 1).map((o) => o[0]);   // a note holds one pitch; the thump glides
  let lowest = Infinity, highest = 0;
  const shapes = [];
  for (const n of [1, 2, 3, 7, 8, 12, 13, 30]) {
    const oscs = await oscillatorsFrom(page, `Sound.blast(${n})`);
    const notes = notesOf(oscs), thumps = oscs.filter((o) => o.length > 1);
    lowest = Math.min(lowest, ...flat(oscs)); highest = Math.max(highest, ...flat(oscs));
    shapes.push({ n, notes: notes.length, thumps: thumps.length, total: oscs.length,
      rising: notes.every((hz, i) => i === 0 || hz > notes[i - 1]), falls: thumps.every((o) => o[1] < o[0]) });
  }
  ck(shapes.every((s) => s.notes === Math.min(s.n, 12)), "a blast books one note per block, up to 12: " + shapes.map((s) => s.n + "=" + s.notes).join(" "));
  ck(shapes.every((s) => s.rising), "each note in the run is higher than the one before");
  ck(shapes.every((s) => s.thumps === (s.n >= 8 ? 1 : 0) && s.total === s.notes + s.thumps && s.falls),
     "groups of 8 or more add one thump, smaller ones none: " + shapes.map((s) => s.n + "=" + s.thumps).join(" "));
  ck(lowest >= 140 && highest <= 2093, `everything in a blast is between 140 Hz and the top of the answer sound (${Math.round(lowest)} to ${Math.round(highest)} Hz)`);
  const gaps = await page.evaluate(() => {
    const C = window.AudioContext || window.webkitAudioContext, real = C.prototype.createOscillator, starts = [];
    C.prototype.createOscillator = function () {
      const osc = real.apply(this, arguments), start = osc.start;
      osc.start = function (at) { starts.push(at); return start.apply(this, arguments); };
      return osc;
    };
    Sound.blast(5);
    C.prototype.createOscillator = real;
    return starts.slice(1).map((at, i) => Math.round((at - starts[i]) * 1000));
  });
  ck(gaps.length === 4 && gaps.every((g) => g === 30), `the notes are 30 ms apart (${gaps.join(" ")})`);
  const thud = await oscillatorsFrom(page, "Sound.land()");
  ck(thud.length === 1 && Math.min(...flat(thud)) >= 140 && Math.max(...flat(thud)) <= 300, `the landing thud is one low note a phone can play (${flat(thud).join(" to ")} Hz)`);
  const rumble = await oscillatorsFrom(page, "Sound.rumble()");
  ck(rumble.length === 2 && rumble.every((o) => o[o.length - 1] > o[0]), "the rumble rises");
  ck(Math.min(...flat(rumble)) >= 140 && Math.max(...flat(rumble)) <= 300, `and stays between 140 and 300 Hz (${Math.min(...flat(rumble))} to ${Math.max(...flat(rumble))} Hz)`);
  await page.evaluate(() => { Sound.hush(); Sound.setMuted(true); });
  ck((await oscillatorsFrom(page, "Sound.blast(12); Sound.land(); Sound.rumble(); Sound.hush()")).length === 0, "muted: none of them makes a single oscillator");
  await page.evaluate(() => Sound.setMuted(false));

  // Leaving while the rumble is sounding cuts it short.
  d = await pick(page);
  const hushed = await page.evaluate(() => window.__calls.hush);
  await page.locator(`#bkAnswers .ans[data-idx="${(d.correctIndex + 1) % 4}"]`).click();
  await page.locator("#bkQuit").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck(await page.evaluate(() => window.__calls.hush) === hushed + 1, "quitting Block Blitz hushes a rumble that is still sounding");

  // Another language writes the multiplier its own way, and it fits a small phone.
  await page.context().close();
  const de = await openPage(browser, { viewport: { width: 320, height: 568 } });
  await de.evaluate(() => setLanguage("de"));
  await de.waitForFunction(() => I18n.code() === "de");
  await de.evaluate(() => __dbg.startBlocks());
  await instrument(de);
  await de.evaluate(() => Blocks.testSetup({ streak: 3, group: 3 }));
  await pick(de, "#bkBoard .bk-block");
  const deTurn = de.evaluate(() => new Promise((done) => {
    const watch = setInterval(() => {
      const chip = document.querySelector(".float-pts .float-tag");
      if (!chip) return;
      clearInterval(watch);
      setTimeout(() => {                                   // the float is at full size a fifth of the way up its 1 s rise
        const ok = Array.from(document.querySelectorAll(".float-pts, .float-pts .float-tag")).every((n) => {
          const b = n.getBoundingClientRect();
          return b.left >= 0 && b.right <= window.innerWidth;
        });
        done({ text: chip.textContent, ok });
      }, 250);
    }, 5);
  }));
  await de.evaluate(() => __dbg.blastBlocks());
  const chip = await deTurn;
  ck(chip.text === "x1,75", `German writes four in a row as "x1,75" (${chip.text})`);
  ck(chip.ok, "and the chip stays on a 320 px screen, at the left edge of the board");
  await de.context().close();

  // Reduced motion: the blocks all go at once, and nothing takes longer.
  const calm = await openPage(browser, { reducedMotion: "reduce" });
  await calm.evaluate(() => __dbg.startBlocks());
  await instrument(calm);
  await calm.evaluate(() => Blocks.testSetup({ group: 12 }));
  await pick(calm, "#bkBoard .bk-block");
  r = await blastIt(calm);
  ck(r.pops.length === 12 && r.pops.every((p) => p.delay === 0), "reduced motion: no block waits its turn, the whole group goes at once");
  ck(r.ms <= 1500 && await count(calm) === 35 - 12, `reduced motion: the turn ends as soon as before (${Math.round(r.ms)} ms)`);
  await calm.evaluate(() => { window.__pops = []; Blocks.testSetup({ bombs: 1 }); });
  await idle(calm);
  await calm.locator("#bkBomb").click();
  await calm.locator("#bkBoard .bk-block:not(.pop)").first().click();
  await calm.waitForFunction(() => window.__pops.length > 0);
  await idle(calm);
  ck(await calm.evaluate(() => window.__pops.every((p) => p.delay === 0)), "reduced motion: a bombed row goes at once too");
  await calm.context().close();
}

(async () => {
  const browser = await chromium.launch();
  await heat(browser);
  await countdown(browser);
  await blast(browser);
  await browser.close();
  suite.report();
})();
