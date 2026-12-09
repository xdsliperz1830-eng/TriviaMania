/**
 * Race your best: with a best score already saved, a quiz round (per length)
 * and Block Blitz chase it in mid-game.
 *
 *   moment    the answer that takes the score past the best: the "NEW BEST
 *             SCORE!" banner with the trophy, the gold flash, confetti from
 *             the score box, a long buzz, the fanfare, and a score box that
 *             turns gold and stays gold; once a round; ahead of the streak
 *             and golden banners; the results screen and the save unchanged
 *   chase     the gold "N TO BEST" chip on the floating points while the best
 *             is 300 points or fewer ahead
 *   none      no best saved: neither of them
 *   daily     the Daily Challenge, played here or run by a server: never
 *   blocks    Block Blitz: the same moment on the blast that passes the Best
 *             box, ahead of the Huge blast banner
 *   calm      reduced motion and mute
 *   layout    320x568: the banner and the chip lie inside the screen in every
 *             language, and the gold box moves nothing
 *
 * Nothing here can listen, so the fanfare is checked at the source: which
 * oscillators were created, at what frequencies, and when they start.
 */
const { chromium, GAME_URL, createSuite } = require("./harness");
const suite = createSuite("record");
const ck = (condition, message) => suite.check(condition, message);

const PHONE = { width: 390, height: 844 };
const LANGS = ["en", "es", "pt", "de"];
const GOLD = "rgb(254, 196, 28)";
const FANFARE = "784,784,784,1047,1319,1568";

/** Open the game with the debug hook; `query` is added to the URL, `init` runs before any page script. */
async function openPage(browser, contextOptions, query, init) {
  const context = await browser.newContext(Object.assign({ viewport: PHONE }, contextOptions || {}));
  const page = suite.watch(await context.newPage());
  if (init) await page.addInitScript(init);
  await page.goto(GAME_URL + "?debug" + (query || ""));
  await page.waitForFunction(() => window.__dbg && document.querySelectorAll("#catGrid .cat").length > 0);
  return page;
}

const useLanguage = async (page, code) => {
  await page.evaluate((c) => setLanguage(c), code);
  await page.waitForFunction((c) => I18n.code() === c, code);
};

/** Start a quiz round of `len` questions with real taps, then make it an ordinary one (no golden questions). */
async function startRound(page, len) {
  await page.locator(`.len[data-len='${len}']`).click();
  await page.locator("#playBtn").click();
  await page.waitForFunction((n) => document.querySelector("#quiz").classList.contains("active") &&
    state.round.length === n && !state.locked, len);
  await page.evaluate(() => __dbg.noGolden());
}

/**
 * Record what the game does from now on: every oscillator (its first
 * frequency, and when it starts and stops), every banner, every flash and
 * every vibration that reaches the phone. The effects are only watched, not
 * changed; the music is switched off, so that every oscillator counted is an
 * effect's.
 *
 * Times: `at` is seconds from the call that made the note, `when` and `stop`
 * are on the audio clock. That clock runs on while the page's script does (it
 * is seen to step by 10 to 20 ms), so `at` can read up to that much early:
 * timings are compared within CLOCK_SLACK.
 */
const CLOCK_SLACK = 0.03;
const near = (value, want) => Math.abs(value - want) <= CLOCK_SLACK;
const watchFx = (page) => page.evaluate(() => {
  window.__osc = []; window.__banners = []; window.__buzz = []; window.__flashes = [];
  Music.setEnabled(false);
  const C = window.AudioContext || window.webkitAudioContext;
  const makeOsc = C.prototype.createOscillator;
  C.prototype.createOscillator = function () {
    const osc = makeOsc.apply(this, arguments), ctx = this;
    const note = { f: 0, at: 0, when: 0, stop: 0 };
    window.__osc.push(note);
    const set = osc.frequency.setValueAtTime;
    osc.frequency.setValueAtTime = function (v) { if (!note.f) note.f = Math.round(v); return set.apply(this, arguments); };
    const start = osc.start, stop = osc.stop;
    osc.start = function (when) { note.when = when; note.at = +(when - ctx.currentTime).toFixed(3); return start.apply(this, arguments); };
    osc.stop = function (when) { note.stop = when; return stop.apply(this, arguments); };
    return osc;
  };
  const banner = UI.banner;
  UI.banner = function (text, icon, kind) { window.__banners.push({ text: text, icon: icon || "", kind: kind || "" }); return banner.apply(UI, arguments); };
  const flash = UI.flash;
  UI.flash = function (kind) { window.__flashes.push(kind); return flash.apply(UI, arguments); };
  Navigator.prototype.vibrate = function (pattern) { window.__buzz.push(pattern); return true; };
});
/** The fanfare's mark among other sounds: G5 three times over, each a little later (the answer sound has one G5, early on). */
const heardFanfare = (notes) => notes.filter((n) => n.f === 784 && n.at > 0.4).length >= 3;
const clearFx = (page) => page.evaluate(() => { window.__osc = []; window.__banners = []; window.__buzz = []; window.__flashes = []; });
const fx = (page) => page.evaluate(() => ({
  notes: window.__osc.slice(), banners: window.__banners.slice(), buzz: window.__buzz.slice(), flashes: window.__flashes.slice()
}));

/** Answer the open quiz question (right, or a wrong option) in one step, with `clock` seconds left, and say what it did. */
const answerNow = (page, right, clock) => page.evaluate(([right, clock]) => {
  const before = state.score;
  if (clock != null) __dbg.clock(clock);
  if (right) __dbg.correct(); else __dbg.wrong();
  const float = Array.from(document.querySelectorAll(".float-pts")).pop();
  const box = document.getElementById("scoreBox");
  return {
    gain: state.score - before, score: state.score,
    chips: float && right ? Array.from(float.querySelectorAll(".float-tag")).map((c) => c.dataset.kind + ":" + c.textContent) : [],
    passed: state.passedBest,
    gold: box.classList.contains("record"),
    shown: document.getElementById("scoreVal").textContent
  };
}, [right, clock]);

/** A screen slides in when it opens (the screenIn animation): wait until it is at rest, so positions can be compared. */
const settled = (page, id) => page.waitForFunction((id) => document.getElementById(id).getAnimations().length === 0, id);

/** Does the class "record" on a box change the size or place of anything in `ids`? Compared with and without it, at the same moment. */
const recordClassMoves = (page, boxId, ids) => page.evaluate(([boxId, ids]) => {
  const box = document.getElementById(boxId);
  const rects = () => ids.map((id) => { const b = document.getElementById(id).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => v.toFixed(2)).join(" "); }).join(" | ");
  const had = box.classList.contains("record");
  box.classList.add("record");
  const gold = rects();
  box.classList.remove("record");
  const plain = rects();
  box.classList.toggle("record", had);
  return gold !== plain;
}, [boxId, ids]);

/** Where the confetti running now starts from, against the middle of an element. */
const confettiFrom = (page, id) => page.evaluate((id) => {
  const b = document.getElementById(id).getBoundingClientRect();
  const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
  const live = (UI._particles || []).filter((p) => p._anim && p._anim.playState !== "idle");
  const from = live.map((p) => /translate\(([-\d.]+)px,\s*([-\d.]+)px\)/.exec(p._anim.effect.getKeyframes()[0].transform));
  return { count: live.length, there: live.length > 0 && from.every((m) => m && Math.abs(m[1] - cx) < 1 && Math.abs(m[2] - cy) < 1) };
}, id);

/** Is the banner, held at its resting pose, wholly inside the screen with all of its text showing? */
const bannerFits = (page) => page.evaluate(() => {
  const b = UI._banner;
  b._anim.pause();
  b._anim.currentTime = 500;                       // well inside the hold: full size, tilted
  const r = b.getBoundingClientRect(), span = b.querySelector("span");
  const out = { text: b.textContent, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom),
    inside: r.left >= 0 && r.right <= window.innerWidth && r.top >= 0 && r.bottom <= window.innerHeight,
    whole: span.scrollWidth <= span.clientWidth, opacity: getComputedStyle(b).opacity };
  b._anim.play();
  return out;
});

const idle = (page) => page.waitForFunction(() => { const d = Blocks.debug(); return !d.busy && !d.open && !d.picked && !d.over; });
/** Tap a block of an idle Block Blitz board and wait for its question. */
const pick = async (page, selector) => {
  await idle(page);
  await page.locator(selector || "#bkBoard .bk-block:not(.pop)").first().click();
  await page.waitForFunction(() => Blocks.debug().open);
  return page.evaluate(() => Blocks.debug());
};
/** Answer the open Block Blitz question right; resolves with what the HUD showed just after the answer, and once the board is free again. */
const blastIt = (page) => page.evaluate(() => new Promise((done) => {
  const d = Blocks.debug();
  document.querySelectorAll(".float-pts").forEach((f) => f.remove());      // an earlier blast's points, if they are still fading
  let chips = [];
  document.querySelector('#bkAnswers .ans[data-idx="' + d.correctIndex + '"]').click();
  const atAnswer = { score: Blocks.debug().score, bestShown: document.getElementById("bkBest").textContent,
    banners: window.__banners.length, gold: document.getElementById("bkBestBox").classList.contains("record") };
  const poll = setInterval(() => {
    const now = Blocks.debug();
    const float = document.querySelector(".float-pts");                    // this blast's points: on screen for a second
    if (float) chips = Array.from(float.querySelectorAll(".float-tag")).map((c) => c.dataset.kind + ":" + c.textContent);
    if (now.busy || now.open || now.picked) return;
    clearInterval(poll);
    done({ atAnswer: atAnswer, score: now.score, passed: now.passedBest, bestShown: document.getElementById("bkBest").textContent,
      gold: document.getElementById("bkBestBox").classList.contains("record"), chips: chips });
  }, 5);
}));

/* ---------------------------------------------------------------- moment */
async function moment(browser) {
  const page = await openPage(browser);
  const newBest = await page.evaluate(() => STR_EN.newBest);
  await page.evaluate(() => { progress.best[10] = 120; });
  await startRound(page, 10);
  await watchFx(page);
  const start = await page.evaluate(() => ({ best: state.bestAtStart, passed: state.passedBest,
    gold: document.getElementById("scoreBox").classList.contains("record"),
    color: getComputedStyle(document.getElementById("scoreBox")).backgroundColor }));
  ck(start.best === 120 && !start.passed && !start.gold && start.color !== GOLD,
     `a round of 10 with a best of 120 saved races it, and starts with a plain score box (${start.color})`);
  await settled(page, "quiz");

  // The first right answer (125 points at 7.5 s) passes 120.
  await clearFx(page);
  let r = await answerNow(page, true, 7.5);
  ck(r.gain === 125 && r.passed === true, `the first right answer scores ${r.gain}, past the best of 120: state.passedBest is ${r.passed}`);
  let seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === newBest && newBest === "NEW BEST SCORE!",
     `one banner, and its text is the newBest string (${JSON.stringify(seen.banners.map((b) => b.text))})`);
  ck(seen.banners[0].icon === "trophy" && seen.banners[0].kind === "gold" &&
     await page.evaluate(() => UI._banner.querySelector("img").src.includes("trophy.png") && getComputedStyle(UI._banner).backgroundImage.includes("254, 196, 28")),
     "it carries the trophy icon and is drawn gold");
  ck(r.gold && r.shown === "125", "the score box has the class \"record\" and shows the new score");
  ck(await page.evaluate(() => getComputedStyle(document.getElementById("scoreBox")).backgroundColor) === GOLD &&
     await page.evaluate(() => getComputedStyle(document.getElementById("scoreVal")).color) === "rgb(4, 3, 53)",
     "the box is gold, with the score in ink so it still reads");
  ck(seen.flashes.join() === "good", `the screen edges flash gold, once (${seen.flashes.join()})`);
  const confetti = await confettiFrom(page, "scoreBox");
  ck(confetti.count === 12 && confetti.there, `the confetti flies from the middle of the score box (${confetti.count} pieces)`);
  const buzz = seen.buzz[seen.buzz.length - 1];
  ck(Array.isArray(buzz) && buzz.length === 5 && buzz.reduce((a, b) => a + b, 0) >= 250 && buzz[4] >= 100,
     `the last word to the phone's motor is a long buzz (${JSON.stringify(buzz)})`);
  ck(r.chips.length === 0, `no chase chip on the answer that passes the best (${r.chips.join(", ") || "none"})`);
  // The sound: the answer arpeggio, then the fanfare once that is over.
  const answerNotes = seen.notes.slice(0, 4), fanfare = seen.notes.slice(4);
  ck(answerNotes.map((n) => n.f).join() === "523,659,784,1047" && fanfare.map((n) => n.f).join() === FANFARE,
     `the answer sound is followed by the fanfare: three G5s and a C chord (${fanfare.map((n) => n.f).join(", ")} Hz)`);
  // tone() stops an oscillator 0.03 s after its note has faded to nothing
  const answerOver = Math.max.apply(null, answerNotes.map((n) => n.stop - 0.03));
  ck(fanfare[0].when >= answerOver && near(fanfare[0].at, 0.6),
     `the fanfare starts about 0.6 s in (${fanfare[0].at}), ${(fanfare[0].when - answerOver).toFixed(3)} s after the answer sound has finished`);
  ck([0, 0.09, 0.18, 0.27, 0.27, 0.27].every((gap, i) => near(fanfare[i].when - fanfare[0].when, gap)) &&
     Math.max.apply(null, fanfare.map((n) => n.stop)) - fanfare[0].when < 1.1,
     "three quick notes and a chord, a little over a second from first to last");
  ck(seen.notes.every((n) => n.f >= 140 && n.f <= 2093), "nothing in it is below 140 Hz or above the answer sound's top note");
  ck(!(await recordClassMoves(page, "scoreBox", ["scoreBox", "scoreVal", "qNum", "streakBox", "progBar", "qArea", "answers"])),
     "turning gold neither resizes the score box nor moves its neighbours, the question or the answers");
  let fit = await bannerFits(page);
  ck(fit.inside && fit.whole && fit.opacity === "1", `the banner is on screen, whole (${fit.left} to ${fit.right} of 390 px)`);

  // Once a round: the rest of it is played in a gold box, with the other banners back.
  await clearFx(page);
  const later = [];
  for (let i = 1; i < 10; i++) {
    await page.evaluate(() => __dbg.next());
    r = await answerNow(page, true, 7.5);
    later.push(r);
  }
  seen = await fx(page);
  ck(seen.banners.filter((b) => b.text === newBest).length === 0, "the moment comes once a round: nine more right answers bring no second NEW BEST banner");
  ck(!heardFanfare(seen.notes) && seen.buzz.every((b) => !Array.isArray(b) || b.length < 5),
     "and no second fanfare or long buzz");
  ck(later.every((x) => x.gold && x.passed && x.chips.every((c) => !c.startsWith("best:"))),
     "the score box stays gold to the last question, and no chase chip comes back");
  ck(seen.banners.map((b) => b.text).join() === "On fire!,Blazing!,Unstoppable!,Legendary!" && seen.banners.every((b) => b.kind === ""),
     `the streak banners are their usual selves afterwards (${seen.banners.map((b) => b.text).join(", ")})`);

  // The results screen and the save are what they were.
  const total = later[later.length - 1].score;
  await page.evaluate(() => __dbg.next());
  await page.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
  ck(await page.evaluate(() => document.getElementById("resNewBest").classList.contains("show")) &&
     await page.evaluate(() => progress.best[10]) === total,
     `the results screen still announces the new best and saves it (${total})`);

  // The next round races the new best, from a plain box.
  await page.locator("#againBtn").click();
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.index === 0 && !state.locked);
  await page.evaluate(() => __dbg.noGolden());
  const again = await page.evaluate(() => ({ best: state.bestAtStart, passed: state.passedBest, gold: document.getElementById("scoreBox").classList.contains("record") }));
  ck(again.best === total && !again.passed && !again.gold, `the next round races ${again.best}, and its score box is plain again`);

  // One banner an answer: NEW BEST, then the streak, then the golden hit.
  await page.evaluate(() => { __dbg.best(100); __dbg.streak(2); __dbg.golden(); });
  await clearFx(page);
  r = await answerNow(page, true, 7.5);
  seen = await fx(page);
  ck(r.gain === 290 && r.passed, `a golden third answer in a row that also passes the best scores (100 + 25 + 20) x 2 = ${r.gain}`);
  ck(seen.banners.length === 1 && seen.banners[0].text === newBest,
     `and shows one banner, NEW BEST, ahead of "On fire!" and "Golden! x2" (${JSON.stringify(seen.banners.map((b) => b.text))})`);
  ck(r.chips.join() === "x2:x2" && seen.flashes.join() === "good", `its x2 chip and one gold flash are still there (${r.chips.join(", ")})`);
  // A streak milestone that passes nothing still gets its own banner.
  await page.evaluate(() => { __dbg.next(); __dbg.streak(4); });
  await clearFx(page);
  r = await answerNow(page, true, 7.5);
  seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === "Blazing!", "the next milestone, with the best already passed, shows the streak banner");

  // A tie is not a new best, here or on the results screen: it takes one point more.
  await page.evaluate(() => { __dbg.next(); __dbg.best(state.score + 135); __dbg.streak(0); });
  await clearFx(page);
  r = await answerNow(page, true, 7.5);
  seen = await fx(page);
  ck(r.gain === 125 && !r.passed && !r.gold && seen.banners.length === 0, "a right answer that leaves the score 10 short passes nothing");
  await page.evaluate(() => { __dbg.next(); __dbg.best(state.score + 135); });
  r = await answerNow(page, true, 7.5);
  seen = await fx(page);
  ck(r.gain === 135 && !r.passed && !r.gold && seen.banners.length === 0 && r.chips.every((c) => !c.startsWith("best:")),
     "a score that only equals the best is not a new best: no banner, no gold box, and no \"0 TO BEST\" chip");
  await page.evaluate(() => __dbg.next());
  await clearFx(page);
  r = await answerNow(page, false);
  seen = await fx(page);
  ck(!r.passed && seen.banners.length === 0, "a wrong answer does nothing to it");
  await page.evaluate(() => __dbg.next());
  await clearFx(page);
  r = await answerNow(page, true, 7.5);
  seen = await fx(page);
  ck(r.passed && r.gold && seen.banners.length === 1 && seen.banners[0].text === newBest, "the next right answer goes past it, and that is the moment");

  // Leaving a round and starting another clears the gold box.
  await page.locator("#quitBtn").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  await startRound(page, 5);
  const five = await page.evaluate(() => ({ best: state.bestAtStart, gold: document.getElementById("scoreBox").classList.contains("record") }));
  ck(five.best === 0 && !five.gold, "bests are kept per round length: a first round of 5 has nothing to race, and a plain box");
  await page.context().close();
}

/* ----------------------------------------------------------------- chase */
async function chase(browser) {
  const page = await openPage(browser);
  await page.evaluate(() => { progress.best[10] = 400; });
  await startRound(page, 10);
  await watchFx(page);
  let r = await answerNow(page, true, 7.5);
  const want = await page.evaluate(() => STR_EN.toBest.replace("{n}", 275));
  ck(r.gain === 125 && r.chips.join() === "best:" + want && want === "275 TO BEST",
     `best 400, first answer worth 125: the floating points carry the chip "${r.chips.join(", ")}"`);
  ck(!r.passed && !r.gold, "and nothing is passed yet: no gold box");
  let seen = await fx(page);
  ck(seen.banners.length === 0 && seen.notes.length === 4 && seen.flashes.length === 0, "no banner, no flash and no fanfare for a chase");
  const chip = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('.float-tag[data-kind="best"]')).pop(), cs = getComputedStyle(el);
    return { image: cs.backgroundImage, color: cs.color };
  });
  ck(chip.image.includes("254, 196, 28") && chip.color === "rgb(4, 3, 53)", "the chip is gold with ink text");

  // A fast second answer: FAST! first, the chase chip second.
  await page.evaluate(() => __dbg.next());
  r = await answerNow(page, true, 15);
  ck(r.gain === 160 && r.chips.join() === "fast:FAST!,best:115 TO BEST", `the gap closes: ${r.chips.join(", ")}`);
  // Only two chips fit: on a fast golden answer x2 and FAST! take them.
  await page.evaluate(() => { __dbg.next(); __dbg.best(state.score + 600); __dbg.golden(); });
  r = await answerNow(page, true, 15);
  ck(r.gain === 340 && r.chips.join() === "x2:x2,fast:FAST!" && !r.passed, `the chase chip has the lowest priority of a quiz round's chips (${r.chips.join(", ")})`);
  // A slower golden answer has room for it.
  await page.evaluate(() => { __dbg.next(); __dbg.best(state.score + 500); __dbg.golden(); });
  r = await answerNow(page, true, 7.5);
  ck(r.gain === 310 && r.chips.join() === "x2:x2,best:190 TO BEST", `x2 and the chase chip together (${r.chips.join(", ")})`);
  // A last-second answer: CLUTCH! and the chase chip.
  await page.evaluate(() => { __dbg.next(); __dbg.best(state.score + 400); __dbg.streak(0); });
  r = await answerNow(page, true, 1.5);
  ck(r.gain === 105 && r.chips.join() === "clutch:CLUTCH!,best:295 TO BEST", `with CLUTCH! (${r.chips.join(", ")})`);

  // The range: 300 points or fewer to go, and at least one.
  const edge = async (ahead) => {
    await page.evaluate((a) => { __dbg.next(); __dbg.streak(0); __dbg.best(state.score + 125 + a); }, ahead);
    return answerNow(page, true, 7.5);
  };
  r = await edge(301);
  ck(r.chips.length === 0, "301 points short after the answer: no chip yet");
  r = await edge(300);
  ck(r.chips.join() === "best:300 TO BEST", `300 short: the chip appears (${r.chips.join()})`);
  r = await edge(1);
  ck(r.chips.join() === "best:1 TO BEST" && !r.passed, `1 short: "${r.chips.join()}"`);
  // A wrong answer has no floating points, so no chip.
  await page.evaluate(() => __dbg.next());
  r = await answerNow(page, false);
  ck(r.chips.length === 0 && !r.passed, "a wrong answer shows no chip");
  await page.context().close();

  // Every language: the chip is that language's string, and stays on a 320 px screen.
  const small = await openPage(browser, { viewport: { width: 320, height: 568 } });
  for (const code of LANGS) {
    await useLanguage(small, code);
    await small.evaluate(() => { if (state.roundActive) Game.quitToHome(); state.roundSize = 10; __dbg.startQuiz(); __dbg.noGolden(); __dbg.best(425); });
    const out = await small.evaluate(() => {
      __dbg.clock(7.5); __dbg.correct();
      const float = Array.from(document.querySelectorAll(".float-pts")).pop(), chip = float.querySelector(".float-tag");
      const f = float.getBoundingClientRect(), c = chip.getBoundingClientRect();
      return { text: chip.textContent, want: t("toBest", { n: 300 }), kind: chip.dataset.kind,
        inside: f.left >= 0 && f.right <= window.innerWidth && c.left >= 0 && c.right <= window.innerWidth,
        whole: chip.scrollWidth <= chip.clientWidth, width: Math.round(c.width),
        scroll: document.documentElement.scrollWidth > window.innerWidth };
    });
    ck(out.kind === "best" && out.text === out.want && out.text.includes("300") && (code === "en" || !/TO BEST/.test(out.text)),
       `${code}: the chip reads "${out.text}"`);
    ck(out.inside && out.whole && !out.scroll, `${code}: at 320 px it is on screen and not cut off (${out.width} px wide)`);
  }
  await small.context().close();
}

/* ------------------------------------------------------------------ none */
async function none(browser) {
  const page = await openPage(browser);
  await startRound(page, 10);
  await watchFx(page);
  ck(await page.evaluate(() => state.bestAtStart === 0 && !state.passedBest), "with no best saved for this length there is nothing to race");
  const seenChips = [];
  let last;
  for (let i = 0; i < 10; i++) {
    last = await answerNow(page, true, 7.5);
    seenChips.push.apply(seenChips, last.chips);
    if (i < 9) await page.evaluate(() => __dbg.next());
  }
  const seen = await fx(page);
  ck(seenChips.every((c) => !c.startsWith("best:")), "a first round shows no chase chip on any answer");
  ck(seen.banners.every((b) => b.icon !== "trophy") && !last.passed && !last.gold,
     `and no NEW BEST moment: the score box stays plain at ${last.score} points`);
  ck(!heardFanfare(seen.notes), "and no fanfare");
  await page.evaluate(() => __dbg.next());
  await page.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
  ck(await page.evaluate(() => document.getElementById("resNewBest").classList.contains("show") && progress.best[10] === state.score),
     "the results screen is where a first best is announced, as before");
  await page.context().close();
}

/* ----------------------------------------------------------------- daily */
async function daily(browser) {
  const page = await openPage(browser);
  // Bests that a daily score passes at once, were it ever to race them.
  await page.evaluate(() => { progress.best[10] = 50; progress.best.daily = 50; });
  await page.locator("#dailyBtn").click();
  await page.locator("#dailyPlay").click();
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.daily && !state.locked);
  await watchFx(page);
  ck(await page.evaluate(() => state.bestAtStart === 0 && !state.passedBest), "a Daily Challenge races nothing (state.bestAtStart is 0)");
  // Even with a best forced in by hand, a daily ignores it.
  await page.evaluate(() => { state.bestAtStart = 50; });
  const gains = [], chips = [];
  let last;
  for (let i = 0; i < 10; i++) {
    last = await answerNow(page, true, 15);
    gains.push(last.gain);
    chips.push.apply(chips, last.chips.filter((c) => c.startsWith("best:")));
    if (i < 9) await page.evaluate(() => __dbg.next());
  }
  const seen = await fx(page);
  ck(!last.passed && !last.gold, "state.passedBest stays false through a whole daily, and the score box stays plain");
  ck(seen.banners.every((b) => b.icon !== "trophy") && chips.length === 0 && !heardFanfare(seen.notes),
     "no NEW BEST banner, no chase chip and no fanfare in a daily");
  ck(gains.join() === "150,160,170,180,190,200,200,200,200,200" && last.score === 1850, `its points are what they always were (${last.score})`);
  ck(await page.evaluate(() => [TIME_LIMIT, BASE_POINTS, MAX_SPEED_BONUS, STREAK_STEP, MAX_STREAK_BONUS].join()) === "15,100,50,10,50",
     "the scoring constants the server copies are unchanged");
  await page.context().close();

  // A Daily Challenge run by a server (the Reddit version), which corrects the score after each answer.
  const served = await openPage(browser, null, "", () => {
    const later = (v) => new Promise((res) => setTimeout(() => res(v), 20));
    const item = (i) => ({ id: BY_CATEGORY[Object.keys(BY_CATEGORY)[i]][0].id, order: [0, 1, 2, 3] });
    let total = 0;
    window.BrainBlastPlatform = {
      inPlayables: false, version: "mock-server",
      firstFrameReady() {}, gameReady() {}, isReady() { return true; }, onPause() {}, onResume() {},
      audioEnabled() { return true; }, onAudioEnabledChange() {}, sendScore() {}, logError() {},
      language() { return Promise.resolve("en"); }, load() { return Promise.resolve(null); }, save() { return Promise.resolve(true); },
      dailyDate() { return "2031-03-14"; },
      daily: {
        start() { return later({ count: 10, item: item(0) }); },
        next(key, i) { return later(item(i)); },
        answer(key, i, pick) { if (pick === 0) total += 150; return later({ correct: pick === 0, total: total }); }
      }
    };
  });
  await served.evaluate(() => { progress.best[10] = 50; progress.best.daily = 50; });
  await served.locator("#dailyBtn").click();
  await served.locator("#dailyPlay").click();
  await served.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.server && !state.locked);
  await watchFx(served);
  let marked = 0;
  for (let i = 0; i < 10; i++) {
    const r = await answerNow(served, true);
    if (r.passed || r.gold || r.chips.some((c) => c.startsWith("best:"))) marked++;
    if (i < 9) {
      await served.locator("#nextBtn").click();
      await served.waitForFunction((n) => state.index === n && !state.locked, i + 1);
    }
  }
  await served.evaluate(() => state.pending);
  const end = await fx(served);
  ck(marked === 0 && end.banners.every((b) => b.icon !== "trophy") && await served.evaluate(() => state.bestAtStart === 0 && !state.passedBest),
     "a server-run daily never has the moment or the chip, from the first question to the last");
  ck(await served.evaluate(() => state.score) === 1500, "and its score is the server's total (10 x 150)");
  await served.context().close();
}

/* ---------------------------------------------------------------- blocks */
async function blocks(browser) {
  const page = await openPage(browser);
  const newBest = await page.evaluate(() => STR_EN.newBest);
  await page.evaluate(() => { progress.best.blocks = 10; });
  await page.locator("#tabBlocks").click();
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active") && !Blocks.debug().over);
  // the first group is one of three blocks: 90 points
  await page.evaluate(() => Blocks.testSetup({ autoPick: 0, group: 3 }));
  await watchFx(page);
  const start = await page.evaluate(() => ({ best: Blocks.debug().best, passed: Blocks.debug().passedBest, shown: document.getElementById("bkBest").textContent,
    gold: document.getElementById("bkBestBox").classList.contains("record") }));
  ck(start.best === 10 && start.shown === "10" && !start.passed && !start.gold, "Block Blitz with a best of 10 saved: the Best box reads 10 and is plain");

  // The first blast passes it.
  let d = await pick(page, "#bkBoard .bk-block");
  const size = d.picked;
  await clearFx(page);
  let r = await blastIt(page);
  ck(size === 3 && r.atAnswer.score === 90 && r.atAnswer.bestShown === "10" && r.atAnswer.banners === 0 && !r.atAnswer.gold,
     `at the answer the score is already ${r.atAnswer.score}, but the Best box holds 10 until the blast`);
  let seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === newBest && seen.banners[0].icon === "trophy",
     `the first blast brings the banner, and its text is the newBest string (${JSON.stringify(seen.banners.map((b) => b.text))})`);
  ck(r.passed && r.gold && r.bestShown === String(r.score), `the Best box turns gold and now follows the score (${r.bestShown})`);
  ck(await page.evaluate(() => getComputedStyle(document.getElementById("bkBestBox")).backgroundColor) === GOLD, "it is drawn gold");
  ck(seen.flashes.join() === "good", "with the gold flash");
  const buzz = seen.buzz[seen.buzz.length - 1];
  ck(Array.isArray(buzz) && buzz.length === 5, `and the long buzz (${JSON.stringify(buzz)})`);
  ck(r.chips.every((c) => !c.startsWith("best:")), "no chase chip on the blast that passes the best");
  // The fanfare waits for the blast's notes and the landing thud.
  // three blocks pop 30 ms apart; the blocks above fall 260 ms after the last and land with a thud that is over 0.25 s later
  const fanfare = seen.notes.filter((n) => n.at > 0.4 && [784, 1047, 1319, 1568].indexOf(n.f) !== -1);
  const thud = seen.notes.filter((n) => n.f === 233)[0];
  ck(fanfare.map((n) => n.f).join() === FANFARE && near(fanfare[0].at, 0.58),
     `the fanfare starts about 0.58 s after a blast of three (${fanfare[0] ? fanfare[0].at : "?"})`);
  ck(!!thud && !!fanfare[0] && fanfare[0].when >= thud.stop - 0.03 - CLOCK_SLACK,
     "which is once the blocks above have landed: the thud is over");
  ck(seen.notes.every((n) => n.f >= 140 && n.f <= 2093), "nothing heard on that turn is below 140 Hz or above 2093 Hz");
  await settled(page, "blocks");
  ck(!(await recordClassMoves(page, "bkBestBox", ["bkBestBox", "bkBest", "bkScore", "bkStreakBox", "bkWrap", "bkBoard"])),
     "turning gold neither resizes the Best box nor moves its neighbours or the board");

  // Once a game.
  d = await pick(page);
  await clearFx(page);
  r = await blastIt(page);
  seen = await fx(page);
  ck(seen.banners.every((b) => b.text !== newBest) && r.gold && r.bestShown === String(r.score) && r.atAnswer.bestShown === String(r.atAnswer.score),
     "the next blast brings no second NEW BEST; the box stays gold and keeps up with the score, as it did before");
  ck(!heardFanfare(seen.notes), "and no second fanfare");

  // The chase chip, beside the multiplier.
  await idle(page);
  await page.evaluate(() => Blocks.testSetup({ best: Blocks.debug().score + 2000, streak: 2, sinceRise: 0 }));
  ck(await page.evaluate(() => !document.getElementById("bkBestBox").classList.contains("record") &&
     document.getElementById("bkBest").textContent === String(Blocks.debug().best)), "(the test hook sets a new best to race, and a plain box)");
  d = await pick(page);
  // put the best exactly 100 points past what this blast will leave the score at
  const gain = Math.round(d.picked * d.picked * 10 * 1.5);
  await page.evaluate((b) => Blocks.testSetup({ best: b }), d.score + gain + 100);
  r = await blastIt(page);
  ck(r.score === d.score + gain && r.chips.join() === "best:100 TO BEST,mult:x1.5" && !r.passed && !r.gold,
     `a blast that leaves the score 100 short floats its points with the chase chip and the multiplier (${r.chips.join(", ")})`);

  // A bomb's points count too.
  await idle(page);
  await page.evaluate(() => Blocks.testSetup({ best: Blocks.debug().score + 10, bombs: 1, sinceRise: 0 }));
  await clearFx(page);
  await page.locator("#bkBomb").click();
  await page.locator("#bkBoard .bk-block:not(.pop)").first().click();
  await page.waitForFunction(() => Blocks.debug().passedBest);
  seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === newBest && await page.evaluate(() => document.getElementById("bkBestBox").classList.contains("record")),
     "a bombed row that takes the score past the best is the moment as well");
  await idle(page);

  // Ahead of the Huge blast banner; the shake stays.
  await page.locator("#bkQuit").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  await page.locator("#tabBlocks").click();
  await page.locator("#playBtn").click();
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active") && !Blocks.debug().over);
  const fresh = await page.evaluate(() => ({ best: Blocks.debug().best, passed: Blocks.debug().passedBest, gold: document.getElementById("bkBestBox").classList.contains("record"),
    shown: document.getElementById("bkBest").textContent }));
  ck(fresh.best > 10 && !fresh.passed && !fresh.gold && fresh.shown === String(fresh.best), `a best that was passed is kept when the game is quit, and the next game starts with a plain Best box (${fresh.best})`);
  await page.evaluate(() => Blocks.testSetup({ best: 10 }));
  await page.evaluate(() => Blocks.testSetup({ autoPick: 0, group: 12 }));
  d = await pick(page, "#bkBoard .bk-block");
  await clearFx(page);
  r = await blastIt(page);
  seen = await fx(page);
  ck(d.picked === 12 && seen.banners.length === 1 && seen.banners[0].text === newBest,
     `a blast of 12 that passes the best shows NEW BEST, not "Huge blast!" (${JSON.stringify(seen.banners.map((b) => b.text))})`);
  const far = seen.notes.filter((n) => n.f === 784 && n.at > 0.4);
  ck(far.length === 3 && near(far[0].at, 0.7), `its fanfare waits about 0.7 s for the bigger blast (${far[0] ? far[0].at : "?"})`);
  await page.context().close();

  // No best saved: the Best box follows the score quietly, as it always has, and a big blast keeps its banner.
  const first = await openPage(browser);
  await first.locator("#tabBlocks").click();
  await first.locator("#playBtn").click();
  await first.waitForFunction(() => document.querySelector("#blocks").classList.contains("active") && !Blocks.debug().over);
  await first.evaluate(() => Blocks.testSetup({ autoPick: 0, group: 12 }));
  await watchFx(first);
  await pick(first, "#bkBoard .bk-block");
  r = await blastIt(first);
  seen = await fx(first);
  ck(r.atAnswer.bestShown === "1440" && r.bestShown === "1440" && !r.passed && !r.gold,
     "a first game of Block Blitz: the Best box follows the score from the answer on, and stays plain");
  ck(seen.banners.length === 1 && seen.banners[0].text === "Huge blast!" && r.chips.length === 0,
     "with no best to race, a blast of 12 has its Huge blast banner and no chase chip");
  await first.context().close();
}

/* ------------------------------------------------------------------ calm */
async function calm(browser) {
  // Reduced motion: the gold box, the buzz and the fanfare are left.
  const page = await openPage(browser, { reducedMotion: "reduce" });
  await page.evaluate(() => { progress.best[10] = 120; });
  await startRound(page, 10);
  await watchFx(page);
  let r = await answerNow(page, true, 7.5);
  // The game's reduced-motion rule turns every style change into a 0.01 ms
  // transition, so a colour read at once can still be the old one: wait for
  // the gold (the check below fails if it never comes).
  await page.waitForFunction((gold) => getComputedStyle(document.getElementById("scoreBox")).backgroundColor === gold, GOLD, { timeout: 3000 }).catch(() => {});
  ck(r.passed && r.gold && await page.evaluate(() => getComputedStyle(document.getElementById("scoreBox")).backgroundColor) === GOLD,
     "reduced motion: the score box still turns gold, which needs no animation");
  ck(await page.evaluate(() => !UI._banner && !UI._flash && !UI._particles), "reduced motion: no banner, flash or confetti is made");
  let seen = await fx(page);
  ck(seen.notes.slice(4).map((n) => n.f).join() === FANFARE && seen.buzz.some((b) => Array.isArray(b) && b.length === 5),
     "reduced motion: the fanfare and the long buzz still mark it");
  await page.context().close();

  // Muted: the picture, with no sound and no vibration.
  const quiet = await openPage(browser);
  await quiet.evaluate(() => { progress.best[10] = 120; });
  await startRound(quiet, 10);
  await watchFx(quiet);
  await quiet.evaluate(() => Sound.setMuted(true));
  r = await answerNow(quiet, true, 7.5);
  seen = await fx(quiet);
  ck(r.passed && r.gold && seen.banners.length === 1, "muted: the banner and the gold box are still there");
  ck(seen.notes.length === 0 && seen.buzz.length === 0, "muted: no fanfare and no vibration");
  await quiet.context().close();
}

/* ---------------------------------------------------------------- layout */
async function layout(browser) {
  // A 320x568 phone opened in German, played the way a player would.
  const page = await openPage(browser, { viewport: { width: 320, height: 568 } }, "&lang=de");
  await page.waitForFunction(() => I18n.code() === "de");
  await page.evaluate(() => { progress.best[10] = 120; });
  await startRound(page, 10);
  const r = await answerNow(page, true, 7.5);
  let fit = await bannerFits(page);
  ck(r.passed && fit.text === "NEUER REKORD!", `320x568 with ?lang=de: the moment shows "${fit.text}"`);
  ck(fit.inside && fit.whole, `and the banner lies inside the viewport, all of its text showing (${fit.left} to ${fit.right} of 320 px, ${fit.top} to ${fit.bottom} of 568)`);
  ck(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "nothing scrolls sideways");
  const box = await page.evaluate(() => { const b = document.getElementById("scoreBox").getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth && b.top >= 0; });
  ck(box, "the gold score box is on screen");

  // Every banner the game has, in every language, at this width.
  const keys = ["newBest", "combo3", "combo5", "combo7", "combo10", "goldenHit", "megaBlast", "hugeBlast"];
  for (const code of LANGS) {
    await useLanguage(page, code);
    const out = await page.evaluate((keys) => {
      const texts = keys.map((k) => [k, t(k)]).concat([["inARow", t("inARow", { n: 15 })]]);
      return texts.map(([key, text]) => {
        UI.banner(text, "trophy", "gold");
        UI._banner._anim.pause();
        UI._banner._anim.currentTime = 500;
        const b = UI._banner.getBoundingClientRect(), span = UI._banner.querySelector("span");
        const res = { key: key, text: text, left: Math.round(b.left), right: Math.round(b.right),
          ok: b.left >= 0 && b.right <= window.innerWidth && span.scrollWidth <= span.clientWidth };
        UI._banner._anim.cancel();
        return res;
      });
    }, keys);
    const best = out[0];
    ck(best.ok && best.text.length <= 17, `${code}: "${best.text}" fits a 320 px screen (${best.left} to ${best.right} px, ${best.text.length} characters)`);
    const bad = out.filter((o) => !o.ok);
    ck(bad.length === 0, `${code}: so does every other banner (${out.length} checked)` + (bad.length ? ": " + bad.map((o) => o.text).join(", ") : ""));
  }
  await page.context().close();

  // A common phone: the banner is the size it always was.
  const phone = await openPage(browser);
  ck(await phone.evaluate(() => { UI.banner("x"); const s = getComputedStyle(UI._banner).fontSize; UI._banner._anim.cancel(); return s; }) === "32px",
     "at 390 px wide the banner keeps its 32 px type");
  await phone.context().close();

  // Block Blitz at 320 px in German.
  const bk = await openPage(browser, { viewport: { width: 320, height: 568 } }, "&lang=de");
  await bk.waitForFunction(() => I18n.code() === "de");
  await bk.evaluate(() => { progress.best.blocks = 10; });
  await bk.locator("#tabBlocks").click();
  await bk.locator("#playBtn").click();
  await bk.waitForFunction(() => document.querySelector("#blocks").classList.contains("active") && !Blocks.debug().over);
  await bk.evaluate(() => Blocks.testSetup({ autoPick: 0, group: 3 }));
  await watchFx(bk);
  await pick(bk, "#bkBoard .bk-block");
  const b = await blastIt(bk);
  fit = await bk.evaluate(() => {
    const el = document.getElementById("bkBestBox").getBoundingClientRect(), val = document.getElementById("bkBest");
    return { inside: el.left >= 0 && el.right <= window.innerWidth, whole: val.scrollWidth <= val.clientWidth,
      banner: window.__banners.map((x) => x.text).join() };
  });
  // (Sideways scrolling is not checked here: at this width a long German answer
  // already pushes the question sheet's buttons past the edge, record or not.)
  ck(b.passed && fit.banner === "NEUER REKORD!" && fit.inside && fit.whole,
     "Block Blitz at 320 px in German: the moment fires and the gold Best box is on screen, its number whole");
  const bkFit = await bannerFits(bk);
  ck(bkFit.inside && bkFit.whole, `and its banner lies inside the viewport (${bkFit.left} to ${bkFit.right} of 320 px)`);
  await bk.context().close();
}

(async () => {
  const browser = await chromium.launch();
  await moment(browser);
  await chase(browser);
  await none(browser);
  await daily(browser);
  await blocks(browser);
  await calm(browser);
  await layout(browser);
  await browser.close();
  suite.report();
})();
