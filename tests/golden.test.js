/**
 * Golden questions: a few questions of every quiz round are worth double.
 *
 *   draw      pickGolden(n): one per five questions, the last question always,
 *             never the first, never two in a row
 *   ticks     the gold marks on the progress bar, built once a round
 *   arrival   the gold "<Category> x2" badge, the sheen, the sound and the
 *             double tap, and no banner over the answers
 *   scoring   (base + speed + streak) x 2, the x2 chip, the itemised line, the
 *             gold banner and its place behind a streak banner, the recap mark
 *   daily     the Daily Challenge, played here or run by a server, has none
 *   calm      reduced motion: the badge still says it, nothing moves
 *   layout    320x568 and 568x320 in German, every category on the badge
 *
 * Nothing here can listen, so the sound is checked at the source: which
 * oscillators were created, and at what frequencies.
 */
const { chromium, GAME_URL, createSuite } = require("./harness");
const suite = createSuite("golden");
const ck = (condition, message) => suite.check(condition, message);

const DEBUG_URL = GAME_URL + "?debug";
const PHONE = { width: 390, height: 844 };
const LANGS = ["en", "es", "pt", "de"];

/** Open the game with the debug hook; `init` is a function run before any page script. */
async function openPage(browser, contextOptions, init) {
  const context = await browser.newContext(Object.assign({ viewport: PHONE }, contextOptions || {}));
  const page = suite.watch(await context.newPage());
  if (init) await page.addInitScript(init);
  await page.goto(DEBUG_URL);
  await page.waitForFunction(() => window.__dbg && document.querySelectorAll("#catGrid .cat").length > 0);
  return page;
}

const useLanguage = async (page, code) => {
  await page.evaluate((c) => setLanguage(c), code);
  await page.waitForFunction((c) => I18n.code() === c, code);
};

/** Start a quiz round of `len` questions with real taps, the way a player does (that also starts the audio). */
async function startRound(page, len) {
  await page.locator(`.len[data-len='${len}']`).click();
  await page.locator("#playBtn").click();
  await page.waitForFunction((n) => document.querySelector("#quiz").classList.contains("active") &&
    state.round.length === n && !state.locked, len);
}

/**
 * Record what the game does around a question from now on: every oscillator's
 * frequencies (window.__osc), every banner (window.__banners), every vibration
 * that reaches the phone (window.__buzz) and how often the golden sound is
 * asked for (window.__stings). The effects are only watched, not changed;
 * the music is switched off, so that every oscillator counted is an effect's.
 */
const watchFx = (page) => page.evaluate(() => {
  window.__osc = []; window.__banners = []; window.__buzz = []; window.__stings = 0;
  Music.setEnabled(false);
  const C = window.AudioContext || window.webkitAudioContext;
  const makeOsc = C.prototype.createOscillator;
  C.prototype.createOscillator = function () {
    const osc = makeOsc.apply(this, arguments);
    const freqs = [];
    window.__osc.push(freqs);
    const set = osc.frequency.setValueAtTime;
    osc.frequency.setValueAtTime = function (v) { freqs.push(v); return set.apply(this, arguments); };
    return osc;
  };
  const banner = UI.banner;
  UI.banner = function (text, icon, kind) { window.__banners.push({ text: text, kind: kind || "" }); return banner.apply(UI, arguments); };
  const sting = Sound.golden;
  Sound.golden = function () { window.__stings++; return sting.apply(Sound, arguments); };
  Navigator.prototype.vibrate = function (pattern) { window.__buzz.push(pattern); return true; };
});
const clearFx = (page) => page.evaluate(() => { window.__osc = []; window.__banners = []; window.__buzz = []; window.__stings = 0; });
const fx = (page) => page.evaluate(() => ({
  notes: window.__osc.map((f) => Math.round(f[0])), banners: window.__banners.slice(),
  buzz: window.__buzz.slice(), stings: window.__stings
}));

/** What the open question looks like. */
const look = (page) => page.evaluate(() => {
  const badge = document.getElementById("catBadge");
  const card = document.querySelector("#quiz .q-card");
  const sheen = getComputedStyle(card, "::after");
  return {
    golden: document.getElementById("quiz").classList.contains("golden"),
    text: badge.textContent,
    name: CATEGORIES[state.round[state.index].category].name,
    badgeColor: getComputedStyle(badge).backgroundColor,
    aria: badge.getAttribute("aria-label") || "",
    title: badge.getAttribute("title") || "",
    sheen: sheen.content === "none" || sheen.display === "none" ? "" : sheen.animationName
  };
});

/** Answer the open question (right, or a wrong option) in one step and say what it did. */
const answerNow = (page, right, clock) => page.evaluate(([right, clock]) => {
  const before = state.score;
  if (clock != null) __dbg.clock(clock);
  if (right) __dbg.correct(); else __dbg.wrong();
  const float = Array.from(document.querySelectorAll(".float-pts")).pop();
  return {
    gain: state.score - before,
    chips: float && right ? Array.from(float.querySelectorAll(".float-tag")).map((c) => c.dataset.kind + ":" + c.textContent) : [],
    floatText: float && right ? float.firstChild.textContent : "",
    exp: document.getElementById("fbExp").textContent,
    pts: document.getElementById("fbPts").textContent,
    good: document.getElementById("feedback").classList.contains("good"),
    flash: UI._flash ? UI._flash.dataset.kind : "",
    result: state.results[state.results.length - 1]
  };
}, [right, clock]);

const GOLD = "rgb(254, 196, 28)";

/* ------------------------------------------------------------------ draw */
async function draw(browser) {
  const page = await openPage(browser);
  const want = { 5: 1, 10: 2, 20: 4, 30: 6 };
  for (const n of [5, 10, 20, 30]) {
    const r = await page.evaluate((n) => {
      const out = { sizes: new Set(), first: 0, last: 0, adjacent: 0, outside: 0, notSet: 0, spots: new Set() };
      for (let k = 0; k < 500; k++) {
        const g = pickGolden(n);
        if (!(g instanceof Set)) out.notSet++;
        const list = Array.from(g).sort((a, b) => a - b);
        out.sizes.add(list.length);
        if (g.has(0)) out.first++;
        if (g.has(n - 1)) out.last++;
        list.forEach((v, i) => {
          if (i && v - list[i - 1] < 2) out.adjacent++;
          if (v < 0 || v >= n || v !== Math.floor(v)) out.outside++;
          if (v !== n - 1) out.spots.add(v);
        });
      }
      return { sizes: Array.from(out.sizes), first: out.first, last: out.last, adjacent: out.adjacent,
               outside: out.outside, notSet: out.notSet, spots: out.spots.size };
    }, n);
    ck(r.notSet === 0 && r.sizes.length === 1 && r.sizes[0] === want[n],
       `${n} questions: always ${want[n]} golden over 500 draws (sizes seen: ${r.sizes.join(", ")})`);
    ck(r.last === 500, `${n} questions: the last question is golden every time`);
    ck(r.first === 0, `${n} questions: the first question never is`);
    ck(r.adjacent === 0 && r.outside === 0, `${n} questions: never two in a row, and every index is a question of the round`);
    // Every place from the second question to the third from last can be drawn.
    if (n > 5) ck(r.spots === n - 3, `${n} questions: the others land anywhere from question 2 to ${n - 2} (${r.spots} of ${n - 3} places seen)`);
  }
  // Rounds that a short pool cut down, and the degenerate ones.
  const odd = await page.evaluate(() => [1, 2, 3, 4, 7, 9, 12].map((n) => {
    const g = pickGolden(n), list = Array.from(g).sort((a, b) => a - b);
    return { n: n, size: g.size, last: g.has(n - 1), first: g.has(0), adjacent: list.some((v, i) => i && v - list[i - 1] < 2) };
  }));
  ck(odd[0].size === 0, "a one-question round has no golden question (its last question is its first)");
  ck(odd.slice(1).every((o) => o.last && !o.first && !o.adjacent && o.size === Math.max(1, Math.floor(o.n / 5))),
     "other lengths follow the same rules: " + odd.slice(1).map((o) => o.n + " gives " + o.size).join(", "));
  await page.context().close();
}

/* ----------------------------------------------------------------- ticks */
async function ticks(browser) {
  const page = await openPage(browser);
  for (const n of [5, 10, 20, 30]) {
    await startRound(page, n);
    const r = await page.evaluate(() => {
      const bar = document.getElementById("progBar").getBoundingClientRect();
      const els = Array.from(document.querySelectorAll("#progBar .gold-tick"));
      const cs = els.length ? getComputedStyle(els[0]) : null;
      return {
        golden: Array.from(state.golden).sort((a, b) => a - b),
        marked: els.map((e) => Number(e.dataset.q) - 1),
        inside: els.every((e) => { const b = e.getBoundingClientRect(); return b.left >= bar.left && b.right <= bar.right && b.top >= bar.top && b.bottom <= bar.bottom; }),
        // each tick sits over its own question's stretch of the bar
        placed: els.every((e) => {
          const b = e.getBoundingClientRect(), mid = (b.left + b.right) / 2 - (bar.left + 3), w = bar.width - 6, i = Number(e.dataset.q) - 1;
          return mid >= w * i / state.round.length - 0.5 && mid <= w * (i + 1) / state.round.length + 0.5;
        }),
        outline: cs ? cs.boxShadow : "", color: cs ? cs.backgroundImage : "", anim: cs ? cs.animationName : "", position: cs ? cs.position : "",
        barHeight: bar.height, fillFirst: document.getElementById("progBar").firstElementChild.id
      };
    });
    ck(r.golden.length === Math.floor(n / 5) && r.marked.join() === r.golden.join(),
       `${n} questions: one tick per golden question, ${r.marked.length} ticks for questions ${r.golden.map((i) => i + 1).join(", ")}`);
    ck(r.inside && r.placed, `${n} questions: every tick lies inside the bar, over its own question's stretch`);
    if (n === 10) {
      ck(/rgb\(4, 3, 53\)/.test(r.outline), "a tick has an ink outline, so it still shows once the gold fill is under it");
      ck(/254, 196, 28/.test(r.color), "and it is gold");
      ck(r.anim === "none" && r.position === "absolute", "ticks are still and absolutely placed: nothing animates and the bar is not resized");
      ck(Math.round(r.barHeight) === 14 && r.fillFirst === "progFill", `the bar keeps its height and its fill (${r.barHeight}px)`);
    }
    await page.locator("#quitBtn").click();
    await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  }

  // Built once a round: the same elements are still there after answers and new questions.
  await startRound(page, 10);
  await page.evaluate(() => document.querySelectorAll("#progBar .gold-tick").forEach((e) => { e.dataset.kept = "1"; }));
  for (let i = 0; i < 3; i++) await page.evaluate(() => { __dbg.correct(); __dbg.next(); });
  const kept = await page.evaluate(() => ({ at: state.index, kept: document.querySelectorAll('#progBar .gold-tick[data-kept="1"]').length,
    all: document.querySelectorAll("#progBar .gold-tick").length }));
  ck(kept.at === 3 && kept.kept === 2 && kept.all === 2, "the ticks are built once: three questions on, the same two elements are in the bar");
  // The test hook that makes a round ordinary again (other suites use it).
  await page.evaluate(() => __dbg.noGolden());
  ck(await page.evaluate(() => state.golden.size === 0 && document.querySelectorAll(".gold-tick").length === 0 && !isGolden()),
     "__dbg.noGolden() leaves a round with no golden questions and no ticks");
  await page.context().close();
}

/* --------------------------------------------------------------- arrival */
async function arrival(browser) {
  const page = await openPage(browser);
  await startRound(page, 10);
  await watchFx(page);
  const first = await look(page);
  ck(!first.golden && first.text === first.name && first.aria === "" && first.sheen === "",
     `an ordinary question has a plain badge ("${first.text}")`);

  // Walk to the golden question the draw put in the middle of the round.
  const target = await page.evaluate(() => Math.min.apply(null, Array.from(state.golden)));
  while (await page.evaluate(() => state.index) < target - 1) await page.evaluate(() => { __dbg.correct(); __dbg.next(); });
  await page.evaluate(() => __dbg.wrong());              // answered, so Next is on offer
  await clearFx(page);                                    // from here on, only the arrival is recorded
  await page.locator("#nextBtn").click();
  await page.waitForFunction((i) => state.index === i && !state.locked, target);
  const got = await fx(page);
  const seen = await look(page);
  ck(seen.golden, `question ${target + 1}, a golden one, puts the class "golden" on the quiz screen`);
  ck(seen.text === seen.name + " x2", `its badge reads "${seen.text}"`);
  ck(seen.badgeColor === GOLD, `and is gold (${seen.badgeColor})`);
  ck(seen.aria.includes("Golden question: double points") && seen.aria.includes(seen.name) && seen.title === "Golden question: double points",
     `screen readers and a hover get "${seen.aria}"`);
  ck(seen.sheen === "goldSheen", "a sheen crosses the card (animation goldSheen on the card's ::after)");
  const sheen = await page.evaluate(() => {
    const cs = getComputedStyle(document.querySelector("#quiz .q-card"), "::after");
    return { count: cs.animationIterationCount, position: cs.position, events: cs.pointerEvents };
  });
  ck(sheen.count === "1" && sheen.position === "absolute" && sheen.events === "none",
     "the sheen runs once, is absolutely placed inside the card and cannot be tapped");
  ck(got.stings === 1, "the golden sound plays once as the question arrives");
  // the Next button's click (520 Hz) comes first; the rest is the sting
  const sting = got.notes.filter((f) => f !== 520);
  ck(sting.slice(0, 4).join() === "880,1175,1480,1760" && sting.length === 6,
     `it is a four-note run up from A5 that rings on (${sting.join(", ")} Hz)`);
  ck(sting.every((f) => f >= 140 && f <= 2093), "nothing in it is below 140 Hz or above the answer sound's top note");
  ck(got.buzz.length === 1 && JSON.stringify(got.buzz[0]) === "[10,30,10]", `the phone gives a double tap (${JSON.stringify(got.buzz)})`);
  ck(got.banners.length === 0, "no banner on arrival: nothing covers the answers while the clock runs");
  const clock = await page.evaluate(() => ({ left: state.timeLeft, locked: state.locked, answers: document.querySelectorAll("#answers .ans").length }));
  ck(clock.left > 14 && !clock.locked && clock.answers === 4, "the clock and the answers are those of any question");

  // Drawing the question is silent; only arriving at it makes the sound.
  await clearFx(page);
  await page.evaluate(() => UI.renderQuestion());
  let quiet = await fx(page);
  ck(quiet.stings === 0 && quiet.notes.length === 0 && quiet.buzz.length === 0, "UI.renderQuestion() alone makes no sound and no vibration");

  // The question after a golden one is ordinary again.
  await page.evaluate(() => __dbg.correct());
  await page.waitForTimeout(500);
  await clearFx(page);
  await page.locator("#nextBtn").click();
  await page.waitForFunction((i) => state.index === i + 1 && !state.locked, target);
  const after = await look(page);
  quiet = await fx(page);
  ck(!after.golden && after.text === after.name && after.aria === "" && after.title === "" && after.sheen === "",
     "the next question is ordinary: plain badge, no sheen, no label left behind");
  ck(quiet.stings === 0 && quiet.buzz.length === 0, "and arrives with no golden sound");

  // Muted: no sound and no vibration, but the badge still says it.
  while (await page.evaluate(() => state.index < state.round.length - 2)) await page.evaluate(() => { __dbg.correct(); __dbg.next(); });
  await page.evaluate(() => { __dbg.wrong(); Sound.setMuted(true); });
  await clearFx(page);
  await page.evaluate(() => __dbg.next());
  await page.waitForFunction(() => state.index === state.round.length - 1 && !state.locked);
  const muted = await fx(page), last = await look(page);
  ck(last.golden && last.text.endsWith(" x2"), "the last question of the round is golden");
  ck(muted.notes.length === 0 && muted.buzz.length === 0, "muted, a golden question arrives with no sound and no vibration");
  await page.context().close();
}

/* --------------------------------------------------------------- scoring */
async function scoring(browser) {
  let page = await openPage(browser);
  await startRound(page, 10);
  await watchFx(page);

  // An exact case: 7.5 s left on the clock, no streak yet.
  await page.evaluate(() => __dbg.golden());
  const forced = await look(page);
  ck(forced.golden && forced.text.endsWith(" x2") && await page.locator("#progBar .gold-tick").count() === 3,
     "__dbg.golden() makes the open question golden: class, badge and a third tick");
  await clearFx(page);
  let r = await answerNow(page, true, 7.5);
  ck(r.gain === 250, `a right answer at 7.5 s scores (100 base + 25 speed) x 2 = 250 (got ${r.gain})`);
  ck(r.chips.join() === "x2:x2" && r.floatText === "+250", `the floating points read ${r.floatText} with an x2 chip (${r.chips.join(", ")})`);
  ck(r.exp.startsWith("100 base · 25 speed · x2 golden — "), `the explanation line itemises it: "${r.exp.slice(0, 34)}..."`);
  ck(r.pts === "+250 pts" && r.good, `the feedback shows the doubled points (${r.pts})`);
  ck(r.result.golden === true && r.result.correct === true, "the result is recorded as a golden question answered right");
  let seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === "Golden! x2" && seen.banners[0].kind === "gold",
     `one banner, "Golden! x2", in gold (${JSON.stringify(seen.banners)})`);
  ck(r.flash === "good", "with the gold flash at the screen edges");
  ck(await page.evaluate(() => getComputedStyle(UI._banner).backgroundImage.includes("254, 196, 28") && UI._banner.querySelector("img").src.includes("tier-star")),
     "the banner is drawn gold with the star icon");
  ck(await page.evaluate(() => document.getElementById("scoreVal").textContent === String(state.score)), "the score box shows the new total");

  // A fast answer: doubled, even, between 202 and 400, with both chips.
  await page.evaluate(() => { __dbg.next(); __dbg.golden(); });
  r = await answerNow(page, true);
  ck(r.gain % 2 === 0 && r.gain >= 202 && r.gain <= 400, `a fast golden answer gains an even number between 202 and 400 (${r.gain})`);
  ck(r.chips.join() === "x2:x2,fast:FAST!", `x2 takes the first chip and FAST! the second (${r.chips.join(", ")})`);
  ck(r.exp.includes("x2 golden") && r.exp.includes("streak"), "the line lists the streak bonus and the doubling");

  // The most a golden question can pay: full speed and streak bonuses, doubled.
  await page.evaluate(() => { __dbg.next(); __dbg.golden(); __dbg.streak(8); });
  await clearFx(page);
  r = await answerNow(page, true, 15);
  ck(r.gain === 400, `the ceiling is (100 + 50 + 50) x 2 = 400 (got ${r.gain})`);
  seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === "Golden! x2", "nine in a row is no milestone, so the golden banner shows");

  // A streak milestone on the same answer: the streak banner wins, the points still double.
  await page.evaluate(() => { __dbg.next(); __dbg.golden(); });
  await clearFx(page);
  r = await answerNow(page, true, 15);
  seen = await fx(page);
  ck(seen.banners.length === 1 && seen.banners[0].text === "Legendary!" && seen.banners[0].kind === "",
     `ten in a row on a golden question: the streak banner is the one shown (${JSON.stringify(seen.banners)})`);
  ck(r.gain === 400 && r.chips[0] === "x2:x2" && r.exp.includes("x2 golden"), "and the points, the chip and the itemised line are still golden");
  ck(await page.evaluate(() => UI._banner.dataset.kind === ""), "the streak banner is back to its own colour");

  // Wrong and timed out: ordinary feedback, nothing doubled, nothing golden shown.
  await page.evaluate(() => { __dbg.next(); __dbg.golden(); });
  await clearFx(page);
  r = await answerNow(page, false);
  seen = await fx(page);
  ck(r.gain === 0 && !r.good && r.pts === "" && !r.exp.includes("golden"), "a wrong answer to a golden question scores nothing and gets the ordinary feedback");
  ck(seen.banners.length === 0 && r.flash === "bad", "no banner, and the usual red flash");
  ck(r.result.golden === true && r.result.correct === false, "it is recorded as a golden question missed");
  await page.evaluate(() => { __dbg.next(); __dbg.golden(); });
  const beforeTimeout = await page.evaluate(() => { const s = state.score; __dbg.clock(0.05); return s; });
  await page.waitForFunction(() => state.locked);
  ck(await page.evaluate((s) => state.score === s && state.results[state.results.length - 1].golden === true &&
     !state.results[state.results.length - 1].correct, beforeTimeout), "running out of time on a golden question scores nothing either");

  // An ordinary question next to them is not doubled.
  await page.evaluate(() => { __dbg.next(); state.golden.delete(state.index); UI.renderQuestion(); });
  r = await answerNow(page, true, 7.5);
  ck(r.gain === 125 && r.chips.join() === "" && !r.exp.includes("golden") && r.result.golden === false,
     `an ordinary question at 7.5 s still scores 100 + 25 = 125 (got ${r.gain})`);

  // The recap: gold marks on the golden questions answered right, and only those.
  const rightOnes = await page.evaluate(() => {
    while (state.index < state.round.length - 1) { __dbg.next(); if (!state.locked) __dbg.correct(); }
    __dbg.next();
    return state.results.map((x, i) => (x.golden && x.correct ? i : -1)).filter((i) => i >= 0);
  });
  await page.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
  const recap = await page.evaluate(() => Array.from(document.querySelectorAll("#reviewList .rev-row")).map((row, i) => ({
    i: i, gold: row.classList.contains("gold"), ok: row.classList.contains("ok"),
    chip: row.querySelector(".x2") ? row.querySelector(".x2").textContent : "",
    dot: getComputedStyle(row.querySelector(".dot")).backgroundColor,
    fits: row.scrollWidth <= row.clientWidth
  })));
  const goldRows = recap.filter((x) => x.gold);
  ck(recap.length === 10 && goldRows.map((x) => x.i).join() === rightOnes.join() && rightOnes.length >= 4,
     `the recap marks the golden questions answered right, rows ${rightOnes.map((i) => i + 1).join(", ")}`);
  ck(goldRows.every((x) => x.ok && x.chip === "x2" && x.dot === GOLD) && recap.filter((x) => !x.gold).every((x) => x.chip === "" && x.dot !== GOLD),
     "each has a gold dot and an x2 chip; the missed ones and the ordinary ones do not");
  ck(recap.every((x) => x.fits), "the chip fits in its row");
  ck(await page.evaluate(() => document.getElementById("resScore").textContent === String(state.score)), "the results show the total with the doubled points in it");

  // Saved progress: the best score for the length, nothing new ("cm" is the category stars' counter,
  // "wr" Word Crack's recent words).
  const saved = await page.evaluate(() => ({ keys: Object.keys(progress).sort().join(), best: progress.best[10], score: state.score }));
  ck(saved.best === saved.score && saved.keys === "best,cm,daily,days,lang,length,mode,music,muted,seen,wr",
     `nothing new is saved: the progress fields are unchanged (${saved.keys})`);
  await page.context().close();

  // The banner text fits the banner in every language, and is translated.
  page = await openPage(browser);
  const texts = {};
  for (const code of LANGS) {
    if (code !== "en") await useLanguage(page, code);
    texts[code] = await page.evaluate(() => ({ hit: t("goldenHit"), pts: t("ptsGolden"), aria: t("goldenAria") }));
  }
  ck(LANGS.every((c) => texts[c].hit.length <= 17 && texts[c].hit.includes("x2")),
     "the banner is 17 characters or fewer in every language: " + LANGS.map((c) => `${c} "${texts[c].hit}"`).join(", "));
  ck(LANGS.slice(1).every((c) => texts[c].hit !== texts.en.hit && texts[c].pts !== texts.en.pts && texts[c].aria !== texts.en.aria),
     "the three golden texts are translated in es, pt and de");
  // German, played: the badge, the line and the banner.
  await startRound(page, 10);
  await watchFx(page);
  await page.evaluate(() => __dbg.golden());
  const de = await look(page);
  r = await answerNow(page, true, 7.5);
  seen = await fx(page);
  ck(de.text === de.name + " x2" && de.aria.includes("Goldfrage: doppelte Punkte"), `German badge: "${de.text}"`);
  ck(r.exp.startsWith("100 Basis · 25 Tempo · x2 Goldfrage — ") && seen.banners[0].text === "Goldfrage! x2",
     `German line and banner: "${r.exp.slice(0, 36)}", "${seen.banners[0].text}"`);
  await page.context().close();
}

/* ----------------------------------------------------------------- daily */
async function daily(browser) {
  const page = await openPage(browser);
  // A quiz round first, so there are ticks and a golden set to clear.
  await startRound(page, 10);
  ck(await page.locator("#progBar .gold-tick").count() === 2, "a quiz round of 10 shows two ticks");
  await page.evaluate(() => { while (state.index < state.round.length - 1) { __dbg.correct(); __dbg.next(); } });
  ck((await look(page)).golden, "and is on its golden last question");
  await page.locator("#quitBtn").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));

  await page.locator("#dailyBtn").click();
  await page.locator("#dailyPlay").click();
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.daily && !state.locked);
  const start = await page.evaluate(() => ({ size: state.golden.size, ticks: document.querySelectorAll(".gold-tick").length, n: state.round.length }));
  ck(start.size === 0 && start.ticks === 0 && start.n === 10, "the Daily Challenge has no golden questions and no ticks on its bar");

  // Even with an index put into the set by hand, a daily question is not golden.
  await page.evaluate(() => __dbg.golden());
  const forced = await look(page);
  ck(await page.evaluate(() => state.golden.size === 1 && !isGolden()) && !forced.golden && forced.text === forced.name &&
     await page.locator(".gold-tick").count() === 0,
     "the Daily Challenge ignores the golden set altogether: forcing its first question changes nothing");

  // Play it through as fast as the game allows: the highest-scoring line there is.
  await watchFx(page);
  const gains = [], goldenSeen = [];
  for (let i = 0; i < 10; i++) {
    const q = await look(page);
    if (q.golden || q.text !== q.name || q.sheen) goldenSeen.push(i + 1);
    const r = await answerNow(page, true, 15);
    gains.push(r.gain);
    if (r.chips.some((c) => c.startsWith("x2")) || r.exp.includes("golden")) goldenSeen.push(i + 1);
    await page.evaluate(() => __dbg.next());
  }
  await page.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
  const want = [150, 160, 170, 180, 190, 200, 200, 200, 200, 200];
  ck(Math.max.apply(null, gains) <= 200, `every correct daily answer gains at most 200 (${gains.join(", ")})`);
  ck(gains.join() === want.join(), "the daily's points are exactly what they were: 100 + speed + streak, never doubled");
  ck(goldenSeen.length === 0, "no daily question, the last included, is shown or scored as golden");
  const end = await fx(page);
  ck(end.stings === 0 && !end.banners.some((b) => b.kind === "gold"), "no golden sound and no golden banner in a daily");
  const done = await page.evaluate(() => ({ score: state.score, gold: document.querySelectorAll("#reviewList .rev-row.gold, #reviewList .x2").length,
    limits: [TIME_LIMIT, BASE_POINTS, MAX_SPEED_BONUS, STREAK_STEP, MAX_STREAK_BONUS].join() }));
  ck(done.score === 1850 && done.gold === 0, `a perfect daily still totals 1850, with no gold marks in its recap (${done.score})`);
  ck(done.limits === "15,100,50,10,50", `the scoring constants the server copies are unchanged (${done.limits})`);
  await page.context().close();

  // A Daily Challenge run by a server (the Reddit version): none there either.
  const served = await openPage(browser, null, () => {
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
  await served.locator("#dailyBtn").click();
  await served.locator("#dailyPlay").click();
  await served.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.server && !state.locked);
  let serverGolden = 0;
  for (let i = 0; i < 10; i++) {
    const q = await look(served);
    const size = await served.evaluate(() => state.golden.size + document.querySelectorAll(".gold-tick").length);
    if (q.golden || q.text !== q.name || size) serverGolden++;
    await served.evaluate(() => __dbg.correct());
    if (i < 9) {
      await served.locator("#nextBtn").click();
      await served.waitForFunction((n) => state.index === n && !state.locked, i + 1);
    }
  }
  await served.evaluate(() => state.pending);
  ck(serverGolden === 0, "a server-run daily has no golden questions and no ticks, from the first question to the last");
  ck(await served.evaluate(() => state.score) === 1500, "and its score is the server's total (10 x 150)");
  await served.context().close();
}

/* ------------------------------------------------------------------ calm */
async function calm(browser) {
  const page = await openPage(browser, { reducedMotion: "reduce" });
  await startRound(page, 10);
  await page.evaluate(() => __dbg.golden());
  // The game's reduced-motion rule turns every style change into a 0.01 ms
  // transition, so a colour read at once can still be the old one: wait for
  // the gold (the check below fails if it never comes).
  await page.waitForFunction((gold) => getComputedStyle(document.getElementById("catBadge")).backgroundColor === gold, GOLD, { timeout: 3000 }).catch(() => {});
  const q = await look(page);
  ck(q.golden && q.text === q.name + " x2" && q.badgeColor === GOLD,
     `reduced motion: the badge still reads "${q.text}" in gold, which needs no animation`);
  ck(q.sheen === "", "reduced motion: there is no sheen");
  const r = await answerNow(page, true, 7.5);
  ck(r.gain === 250 && r.exp.includes("x2 golden"), "reduced motion: the points double and the line says why");
  ck(await page.evaluate(() => !UI._banner && !UI._flash), "reduced motion: no banner and no flash are made");
  await page.context().close();
}

/* ---------------------------------------------------------------- layout */
async function layout(browser) {
  for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
    const name = size.width + "x" + size.height;
    const page = await openPage(browser, { viewport: size });
    await useLanguage(page, "de");
    await page.evaluate(() => { state.roundSize = 30; __dbg.startQuiz(); });
    await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
    // Every category's name on the badge, plain and then golden, on the same question.
    const r = await page.evaluate(() => {
      const out = { cats: 0, scroll: [], outside: [], wrapped: [], moved: [], widest: "" };
      const q = state.round[state.index];
      const box = (el) => el.getBoundingClientRect();
      const area = document.getElementById("qArea");
      // Sideways overflow of the page, and of the question area inside it. (A few
      // German answers with one very long word already push the answer grid past
      // the area in landscape, golden or not; what is checked is that a golden
      // question adds nothing to that.)
      const spill = () => Math.max(0, document.documentElement.scrollWidth - window.innerWidth) + "/" + Math.max(0, area.scrollWidth - area.clientWidth);
      let widest = 0;
      Object.keys(CATEGORIES).forEach((key) => {
        q.category = key;
        state.golden.delete(state.index);
        UI.renderQuestion();
        const plain = { card: box(document.querySelector("#quiz .q-card")), text: box(document.getElementById("qText")),
                        answers: box(document.getElementById("answers")), badge: box(document.getElementById("catBadge")), spill: spill() };
        state.golden.add(state.index);
        UI.renderQuestion();
        const badge = document.getElementById("catBadge");
        const b = box(badge), card = box(document.querySelector("#quiz .q-card"));
        const text = box(document.getElementById("qText")), answers = box(document.getElementById("answers"));
        const label = badge.textContent;
        out.cats++;
        if (document.documentElement.scrollWidth > window.innerWidth || spill() !== plain.spill) out.scroll.push(label + " " + plain.spill + " -> " + spill());
        if (b.left < card.left + 3 || b.right > card.right - 3 || b.top < card.top || b.bottom > card.bottom) out.outside.push(label);
        if (Math.abs(b.height - plain.badge.height) > 0.5 || badge.scrollWidth > badge.clientWidth) out.wrapped.push(label);
        if (Math.abs(card.height - plain.card.height) > 0.5 || Math.abs(text.top - plain.text.top) > 0.5 ||
            Math.abs(answers.top - plain.answers.top) > 0.5 || Math.abs(answers.left - plain.answers.left) > 0.5) out.moved.push(label);
        if (b.width > widest) { widest = b.width; out.widest = label + " (" + Math.round(b.width) + " of " + Math.round(card.width) + " px)"; }
      });
      const bar = box(document.getElementById("progBar"));
      out.ticks = document.querySelectorAll("#progBar .gold-tick").length;
      out.ticksInside = Array.from(document.querySelectorAll("#progBar .gold-tick")).every((e) => box(e).left >= bar.left && box(e).right <= bar.right);
      return out;
    });
    ck(r.cats === 10 && r.scroll.length === 0, `${name} German: the page does not scroll sideways with a golden question, and the question area is no wider than without one, for any category` + (r.scroll.length ? " (" + r.scroll.join(", ") + ")" : ""));
    ck(r.outside.length === 0, `${name} German: the gold badge stays inside the card; the widest is ${r.widest}` + (r.outside.length ? " (outside: " + r.outside.join(", ") + ")" : ""));
    ck(r.wrapped.length === 0, `${name} German: the badge stays on one line and is not cut off` + (r.wrapped.length ? " (" + r.wrapped.join(", ") + ")" : ""));
    ck(r.moved.length === 0, `${name} German: going golden moves neither the question nor the answers` + (r.moved.length ? " (" + r.moved.join(", ") + ")" : ""));
    ck(r.ticks === 6 && r.ticksInside, `${name}: a 30-question round's six ticks all lie inside the bar`);

    // The hit: the banner and the floating points stay on screen.
    const hit = await page.evaluate(() => {
      __dbg.correct();
      const edge = (el) => { const b = el.getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth; };
      return { banner: UI._banner.textContent, bannerIn: edge(UI._banner), floatIn: edge(Array.from(document.querySelectorAll(".float-pts")).pop()),
               scroll: document.documentElement.scrollWidth > window.innerWidth };
    });
    ck(hit.banner === "Goldfrage! x2" && hit.floatIn && !hit.scroll, `${name} German: the hit's points and chips are on screen and nothing scrolls sideways`);
    // The banner pops in from a small scale, so measure it once it has settled.
    await page.waitForTimeout(450);
    ck(await page.evaluate(() => { const b = UI._banner.getBoundingClientRect(); return b.left >= 0 && b.right <= window.innerWidth; }),
       `${name} German: the "Goldfrage! x2" banner fits the screen`);
    await page.context().close();
  }
}

(async () => {
  const browser = await chromium.launch();
  await draw(browser);
  await ticks(browser);
  await arrival(browser);
  await scoring(browser);
  await daily(browser);
  await calm(browser);
  await layout(browser);
  await browser.close();
  suite.report();
})();
