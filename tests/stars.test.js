/**
 * Category stars: every correct answer in a round that is played to its end
 * counts for the question's category, and each category card on the home
 * screen shows three stars to earn (at 5, 20 and 50 correct answers).
 *
 *   quiz      a perfect Space round: the count, the results line with its pop
 *             and chime, the star on the Space card and its one bump
 *   mixed     a perfect Mixed round adds exactly one per question asked
 *   quit      a round the player leaves pays nothing
 *   goal      the results line: a star nearly earned (3 or fewer to go, with
 *             the singular), then earned; near the best score (85-99%); the
 *             order when two apply; nothing moves when it is empty
 *   daily     the Daily Challenge, played here or run by a server
 *   blocks    Block Blitz: a finished game counts, a quit one does not
 *   saves     old saves, the larger count wins, junk is ignored
 *   calm      reduced motion and mute
 *   layout    320x568 and 568x320 in German: pips inside their cards, cards
 *             the same size as without them, the results line inside its
 *             card in every language, Play Again on screen
 *
 * Nothing here can listen, so the chime is checked at the source: which
 * oscillators were created, at what frequencies, and when they start.
 */
const { chromium, GAME_URL, createSuite } = require("./harness");
const suite = createSuite("stars");
const ck = (condition, message) => suite.check(condition, message);

const PHONE = { width: 390, height: 844 };
const LANGS = ["en", "es", "pt", "de"];
const SAVE_KEY = "brainblitz.save";
const CHIME_AT = 1.05;          // STAR_CHIME_AT in index.html
const CLOCK_SLACK = 0.03;       // the audio clock runs on while script does

/** Open the game with the debug hook; `init` (with `arg`) runs before any page script. */
async function openPage(browser, contextOptions, init, arg) {
  const context = await browser.newContext(Object.assign({ viewport: PHONE }, contextOptions || {}));
  const page = suite.watch(await context.newPage());
  if (init) await page.addInitScript(init, arg);
  await page.goto(GAME_URL + "?debug");
  await page.waitForFunction(() => window.__dbg && document.querySelectorAll("#catGrid .cat").length > 0);
  return page;
}

const useLanguage = async (page, code) => {
  await page.evaluate((c) => setLanguage(c), code);
  await page.waitForFunction((c) => I18n.code() === c, code);
};

/** Start a quiz round with real taps: category `cat` ("mixed" for all), `len` questions, no golden ones. */
async function startRound(page, cat, len) {
  await page.locator(`#catGrid .cat[data-cat="${cat}"]`).click();
  await page.locator(`.len[data-len='${len}']`).click();
  await page.locator("#playBtn").click();
  await page.waitForFunction((n) => document.querySelector("#quiz").classList.contains("active") &&
    state.round.length === n && !state.locked, len);
  await page.evaluate(() => __dbg.noGolden());
}

/** Answer the open question with a real tap, right or wrong, and wait until it is locked in. */
async function answer(page, right) {
  const idx = await page.evaluate((r) => {
    const c = state.round[state.index].correctIndex;
    return r ? c : (c + 1) % 4;
  }, right);
  await page.locator(`#answers .ans[data-idx="${idx}"]`).click();
  await page.waitForFunction(() => state.locked);
}

/** Tap Next: on to the next question, or to the results after the last one. */
async function next(page) {
  const last = await page.evaluate(() => state.index >= state.round.length - 1);
  const was = await page.evaluate(() => state.index);
  await page.locator("#nextBtn").click();
  if (last) await page.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
  else await page.waitForFunction((i) => state.index === i + 1 && !state.locked, was);
}

/** Play the open round to the results: the first `right` questions answered right, the rest wrong. */
async function playOut(page, right) {
  const n = await page.evaluate(() => state.round.length);
  for (let i = 0; i < n; i++) {
    await answer(page, right == null || i < right);
    await next(page);
  }
}

const goHome = async (page) => {
  await page.locator("#homeBtn").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
};

const playAgain = async (page) => {
  await page.locator("#againBtn").click();
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
  await page.evaluate(() => __dbg.noGolden());
};

/** What the goal line shows. */
const goal = (page) => page.evaluate(() => {
  const el = document.getElementById("resGoal");
  return { text: el.textContent, won: el.classList.contains("won"), h: el.offsetHeight,
           pops: el.getAnimations ? el.getAnimations().length : 0 };
});

/** The counter, as the save has it: only the categories above zero. */
const counts = (page) => page.evaluate(() => {
  const out = {};
  Object.keys(progress.cm).forEach((k) => { if (progress.cm[k]) out[k] = progress.cm[k]; });
  return out;
});

/** data-stars of every category card, by key ("mixed" has none). */
const cardStars = (page) => page.evaluate(() => {
  const out = {};
  document.querySelectorAll("#catGrid .cat").forEach((c) => { out[c.dataset.cat] = c.dataset.stars == null ? null : c.dataset.stars; });
  return out;
});

/**
 * From now on, record every oscillator (first frequency, seconds from the
 * call that made it) and every animation started on a category card. Music
 * off, so that every oscillator counted is an effect's.
 */
const watchFx = (page) => page.evaluate(() => {
  window.__osc = []; window.__bumps = [];
  Music.setEnabled(false);
  const C = window.AudioContext || window.webkitAudioContext;
  const makeOsc = C.prototype.createOscillator;
  C.prototype.createOscillator = function () {
    const osc = makeOsc.apply(this, arguments), ctx = this;
    const note = { f: 0, at: 0 };
    window.__osc.push(note);
    const set = osc.frequency.setValueAtTime;
    osc.frequency.setValueAtTime = function (v) { if (!note.f) note.f = Math.round(v); return set.apply(this, arguments); };
    const start = osc.start;
    osc.start = function (when) { note.at = +(when - ctx.currentTime).toFixed(3); return start.apply(this, arguments); };
    return osc;
  };
  const animate = Element.prototype.animate;
  Element.prototype.animate = function () {
    if (this.classList && this.classList.contains("cat")) window.__bumps.push(this.dataset.cat);
    return animate.apply(this, arguments);
  };
});

/** The chime's two notes among the oscillators recorded: B5 then E6, from CHIME_AT. */
const chime = (page) => page.evaluate(([at, slack]) => {
  const late = window.__osc.filter((n) => n.at >= at - slack);
  return { notes: late.map((n) => n.f).join(), first: late.length ? late[0].at : -1, second: late.length > 1 ? late[1].at : -1 };
}, [CHIME_AT, CLOCK_SLACK]);
const near = (value, want) => Math.abs(value - want) <= CLOCK_SLACK;

const sum = (o) => Object.keys(o).reduce((n, k) => n + o[k], 0);

(async () => {
  const browser = await chromium.launch();

  /* ---------------- quiz: a perfect Space round ---------------- */
  let page = await openPage(browser);
  const fresh = await cardStars(page);
  ck(Object.keys(fresh).length === 11 && fresh.mixed === null &&
     Object.keys(fresh).filter((k) => k !== "mixed").every((k) => fresh[k] === "0"),
     "a new player: eleven cards, the ten category cards with no stars and the Mixed card with no pips");
  const pips = await page.evaluate(() => Array.from(document.querySelectorAll("#catGrid .cat")).map((c) => ({
    key: c.dataset.cat, n: c.querySelectorAll(".stars i").length,
    text: c.querySelector(".stars") ? c.querySelector(".stars").textContent : "",
    imgs: c.querySelectorAll(".stars img").length, label: c.getAttribute("aria-label") || ""
  })));
  ck(pips.filter((p) => p.key !== "mixed").every((p) => p.n === 3 && p.text === "" && p.imgs === 0) && pips.find((p) => p.key === "mixed").n === 0,
     "each category card has three pips: shapes only, no text and no image");
  ck(pips.find((p) => p.key === "space").label === "Space, 90 questions, 0 of 3 stars",
     `the card's name says how many stars it has (${pips.find((p) => p.key === "space").label})`);

  await startRound(page, "space", 10);
  await watchFx(page);
  for (let i = 0; i < 10; i++) {
    await answer(page, true);
    if (i === 9) {
      ck(Object.keys(await counts(page)).length === 0, "nothing is counted in the save while the round is still running");
      await page.evaluate(() => { window.__osc.length = 0; });
    }
    await next(page);
  }
  ck((await counts(page)).space === 10 && sum(await counts(page)) === 10, "a perfect 10-question Space round: 10 correct answers counted for Space, none elsewhere");
  let g = await goal(page);
  ck(g.text === "Space: first star!" && g.won, `the results line names the category and its first star (${g.text})`);
  ck(g.pops === 1, "the line pops once");
  const c1 = await chime(page);
  ck(c1.notes === "988,1319" && near(c1.first, CHIME_AT) && near(c1.second, CHIME_AT + 0.08),
     `a two-note chime, B5 then E6, after the finish tune (${c1.notes} at ${c1.first}, ${c1.second})`);
  const tune = await page.evaluate(() => window.__osc.map((n) => n.f));
  ck(tune.every((f) => f >= 140 && f <= 2093), "every note of the results screen is between 140 and 2093 Hz");
  const savedNow = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "{}"), SAVE_KEY);
  ck(savedNow.cm && savedNow.cm.space === 10, "the count is in the save as soon as the round ends");

  await goHome(page);
  const after = await cardStars(page);
  ck(after.space === "1" && Object.keys(after).filter((k) => k !== "space" && k !== "mixed").every((k) => after[k] === "0"),
     "back home the Space card has one star and the other nine have none");
  ck(Object.keys(after).length === 11, "there are still eleven cards");
  const gold = await page.evaluate(() => {
    const colour = (i) => getComputedStyle(document.querySelectorAll('#catGrid .cat[data-cat="space"] .stars i')[i], "::after").backgroundColor;
    return [colour(0), colour(1), colour(2)];
  });
  // The Space card is still the selected one, and a selected card is gold itself:
  // there the earned star is solid ink and the others are hollow.
  ck(gold[0] === "rgb(4, 3, 53)" && gold[1] === "rgb(254, 196, 28)" && gold[2] === "rgb(254, 196, 28)",
     `on the selected (gold) card the first pip is solid ink and the other two are hollow (${gold.join(" / ")})`);
  await page.locator('#catGrid .cat[data-cat="history"]').click();
  const plain = await page.evaluate(() => {
    const colour = (i) => getComputedStyle(document.querySelectorAll('#catGrid .cat[data-cat="space"] .stars i')[i], "::after").backgroundColor;
    return [colour(0), colour(1), colour(2)];
  });
  ck(plain[0] === "rgb(254, 196, 28)" && plain[1] === "rgb(255, 255, 255)" && plain[2] === "rgb(255, 255, 255)",
     `on a white card the first pip is gold and the other two are white (${plain.join(" / ")})`);
  await page.locator('#catGrid .cat[data-cat="space"]').click();
  ck((await page.locator('#catGrid .cat[data-cat="space"]').getAttribute("aria-label")).endsWith("1 of 3 stars"), "the card's name now says 1 of 3 stars");
  ck((await page.evaluate(() => window.__bumps.join())) === "space", "the Space card bumps once, and no other card does");
  await page.evaluate(() => { window.__bumps.length = 0; UI.refreshHome(); });
  ck((await page.evaluate(() => window.__bumps.length)) === 0, "the bump is not repeated the next time the home screen is drawn");

  /* ---------------- quit: a round that is left pays nothing ---------------- */
  await startRound(page, "space", 5);
  for (let i = 0; i < 3; i++) { await answer(page, true); await next(page); }
  await page.locator("#quitBtn").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck((await counts(page)).space === 10 && sum(await counts(page)) === 10, "a round quit after three right answers adds nothing");
  await startRound(page, "space", 5);
  await playOut(page, 2);
  ck((await counts(page)).space === 12, "the next finished round counts only its own two right answers (12)");
  g = await goal(page);
  ck(g.text === "" && !g.won && g.pops === 0, "with no star earned or close and no best in reach, the line is empty");
  await page.context().close();

  /* ---------------- mixed: one per question asked ---------------- */
  page = await openPage(browser);
  await startRound(page, "mixed", 10);
  const asked = await page.evaluate(() => {
    const out = {};
    state.round.forEach((q) => { out[q.category] = (out[q.category] || 0) + 1; });
    return out;
  });
  await playOut(page);
  const mixed = await counts(page);
  ck(sum(mixed) === 10 && Object.keys(asked).every((k) => mixed[k] === asked[k]) && Object.keys(mixed).length === Object.keys(asked).length,
     `a perfect Mixed round adds exactly one per question to the category it came from (${JSON.stringify(mixed)})`);
  const emptyH = (await goal(page)).h;
  // With nothing to say the line takes no room; it is written before the screen opens.
  const shift = await page.evaluate(() => {
    const box = () => document.querySelector("#results .stat-grid").getBoundingClientRect().top;
    const hero = () => document.querySelector(".res-hero").offsetHeight;
    const a = [box(), hero()];
    UI.renderGoal({ earned: null, near: { cat: "space", left: 2 } }, 0);
    const b = [box(), hero(), document.getElementById("resGoal").offsetHeight];
    UI.renderGoal({ earned: null, near: null }, 0);
    return { a, b };
  });
  ck(emptyH === 0 && shift.b[2] > 0 && shift.b[2] <= 20,
     `an empty line takes no room (${emptyH} px), a filled one is a single line (${shift.b[2]} px)`);
  await page.context().close();

  /* ---------------- goal: nearly a star, then the star ---------------- */
  page = await openPage(browser);
  await page.evaluate(() => { progress.cm.space = 12; UI.refreshHome(); });
  await startRound(page, "space", 5);
  await playOut(page);                               // 17: three to go
  g = await goal(page);
  ck(g.text === "Space: 3 more for a star" && !g.won && g.pops === 0, `three short of the next star: the line says so, without a pop (${g.text})`);
  await playAgain(page);
  await watchFx(page);
  await playOut(page, 2);                            // 19: one to go
  g = await goal(page);
  ck(g.text === "Space: 1 more for a star", `one short: the singular wording (${g.text})`);
  ck((await chime(page)).notes === "", "no chime without a star");
  await playAgain(page);
  await playOut(page, 1);                            // 20: the second star
  g = await goal(page);
  ck(g.text === "Space: 2 stars!" && g.won && (await counts(page)).space === 20, `the twentieth correct answer earns the second star (${g.text})`);
  await playAgain(page);
  await playOut(page, 0);
  g = await goal(page);
  ck(g.text === "" && (await counts(page)).space === 20, "a round with no right answer adds nothing and says nothing");
  await goHome(page);
  ck((await cardStars(page)).space === "2", "the Space card shows two stars");
  // Thresholds, and a category with all three: no fourth star to chase.
  const steps = await page.evaluate(() => [0, 4, 5, 19, 20, 49, 50, 500].map(starsFor).join());
  ck(steps === "0,0,1,1,2,2,3,3", `stars at 5, 20 and 50 correct answers (${steps})`);
  await page.evaluate(() => { progress.cm.space = 49; });
  await startRound(page, "space", 5);
  await playOut(page);
  g = await goal(page);
  ck(g.text === "Space: 3 stars!" && g.won, "the fiftieth earns the third star");
  await playAgain(page);
  await playOut(page);
  g = await goal(page);
  ck(g.text === "" && (await counts(page)).space === 59, "with all three stars the count goes on but the line has nothing more to offer");
  await page.context().close();

  /* ---------------- goal: near the best ---------------- */
  page = await openPage(browser);
  await page.evaluate(() => { progress.cm.space = 6; });        // 11 after the round: no star, none close
  await startRound(page, "space", 5);
  for (let i = 0; i < 5; i++) {
    await answer(page, true);
    if (i === 4) {
      // A best the finished round will have reached 90% of.
      await page.evaluate(() => { const b = Math.round(state.score / 0.9); progress.best[5] = b; __dbg.best(b); });
    }
    await next(page);
  }
  const nb = await page.evaluate(() => ({ gap: progress.best[5] - state.score, share: state.score / progress.best[5],
    newBest: document.getElementById("resNewBest").classList.contains("show") }));
  g = await goal(page);
  ck(nb.share >= 0.85 && nb.share < 1 && !nb.newBest && g.text === `Only ${nb.gap} pts from your best!` && !g.won && g.pops === 0,
     `a round at ${Math.round(nb.share * 100)}% of the best: "${g.text}"`);
  const edges = await page.evaluate(() => [nearBestGap(1000, 850), nearBestGap(1000, 849), nearBestGap(1000, 999),
    nearBestGap(1000, 1000), nearBestGap(1000, 1200), nearBestGap(0, 50)].join());
  ck(edges === "150,0,1,0,0,0", `from 85% up to one point short, and never without a best or when it is matched or beaten (${edges})`);

  // A star earned comes first when both apply; near the best comes before a star that is only close.
  await goHome(page);
  await page.evaluate(() => { progress.cm.space = 15; });
  await startRound(page, "space", 5);
  for (let i = 0; i < 5; i++) {
    await answer(page, true);
    if (i === 4) await page.evaluate(() => { const b = Math.round(state.score / 0.9); progress.best[5] = b; __dbg.best(b); });
    await next(page);
  }
  g = await goal(page);
  ck(g.text === "Space: 2 stars!" && g.won, "a star earned comes before near-best");
  await goHome(page);
  await page.evaluate(() => { progress.cm.space = 42; });
  await startRound(page, "space", 5);
  for (let i = 0; i < 5; i++) {
    await answer(page, true);
    if (i === 4) await page.evaluate(() => { const b = Math.round(state.score / 0.9); progress.best[5] = b; __dbg.best(b); });
    await next(page);
  }
  g = await goal(page);
  ck(/^Only \d+ pts from your best!$/.test(g.text) && (await counts(page)).space === 47, `near-best comes before a star that is 3 away (${g.text})`);
  await page.context().close();

  /* ---------------- daily: played on this device ---------------- */
  page = await openPage(browser);
  await page.evaluate(() => { progress.best.daily = 100000; Game.start(true); });
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
  const dailyCats = await page.evaluate(() => state.round.map((q) => q.category).sort().join());
  let expected = 0;
  for (let i = 0; i < 10; i++) {
    await answer(page, i !== 3);                     // one wrong, the fourth
    if (i === 9) expected = await page.evaluate(() => state.score);
    await next(page);
  }
  const daily = await counts(page);
  const missed = await page.evaluate(() => state.round[3].category);
  ck(sum(daily) === 9 && !daily[missed] && dailyCats.split(",").filter((k) => k !== missed).every((k) => daily[k] === 1),
     `the Daily Challenge counts its nine right answers, one per category (${JSON.stringify(daily)})`);
  const dr = await page.evaluate(() => ({ score: state.score, shown: document.getElementById("resScore").textContent,
    saved: progress.daily && progress.daily.score, golden: state.golden.size }));
  ck(dr.score === expected && dr.shown === String(expected) && dr.saved === expected && dr.golden === 0,
     "its score is what the answers earned: the stars change nothing in it");
  g = await goal(page);
  ck(g.text === "", `the daily has no near-best line (${g.text || "empty"})`);
  await page.context().close();

  /* ---------------- daily: run by a server ---------------- */
  const mock = function () {
    const srv = { answers: [], total: 0, sent: 0 };
    window.__srv = srv;
    const later = (v, ms) => new Promise((res) => setTimeout(() => res(v), ms || 20));
    const items = () => Object.keys(BY_CATEGORY).map((c) => ({ id: BY_CATEGORY[c][0].id, order: [3, 2, 1, 0] }));
    window.BrainBlastPlatform = {
      inPlayables: false, version: "mock",
      firstFrameReady() {}, gameReady() {}, isReady() { return true; },
      onPause() {}, onResume() {}, audioEnabled() { return true; }, onAudioEnabledChange() {},
      sendScore() { srv.sent++; }, logError() {},
      language() { return Promise.resolve("en"); },
      load() { return Promise.resolve(null); },
      save() { return Promise.resolve(true); },
      dailyDate() { return "2031-03-14"; },
      daily: {
        start() { return later({ count: 10, item: items()[0] }); },
        next(key, i) { return later(items()[i]); },
        answer(key, i, pick) { srv.answers.push(pick); if (pick === 0) srv.total += 150; return later({ correct: pick === 0, total: srv.total }, 40); }
      }
    };
  };
  const serverNext = async (p) => {
    const was = await p.evaluate(() => state.index);
    const last = await p.evaluate(() => state.index >= state.round.length - 1);
    await p.locator("#nextBtn").click();
    if (last) await p.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
    else await p.waitForFunction((i) => state.index === i + 1 && !state.locked, was);
  };
  page = await openPage(browser, null, mock);
  await page.evaluate(() => Game.start(true));
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.server && !state.locked);
  for (let i = 0; i < 4; i++) { await answer(page, true); await serverNext(page); }
  await page.locator("#quitBtn").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck(sum(await counts(page)) === 0, "a server-run daily that is left early pays no stars");
  await page.context().close();

  page = await openPage(browser, null, mock);
  await page.evaluate(() => Game.start(true));
  await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && state.server && !state.locked);
  for (let i = 0; i < 10; i++) { await answer(page, i !== 0); await serverNext(page); }
  const served = await counts(page);
  const srv = await page.evaluate(() => ({ answers: window.__srv.answers.slice(), total: window.__srv.total, sent: window.__srv.sent,
    score: state.score, first: state.round[0].category }));
  ck(sum(served) === 9 && !served[srv.first] && Object.keys(served).every((k) => served[k] === 1),
     `a finished server-run daily counts its nine right answers (${JSON.stringify(served)})`);
  ck(srv.answers.length === 10 && srv.answers.filter((a) => a === 0).length === 9 && srv.score === srv.total && srv.total === 1350 && srv.sent === 1,
     "the server still gets every answer, its total is the score and the score is reported once");
  await page.context().close();

  /* ---------------- Block Blitz ---------------- */
  page = await openPage(browser);
  const blast = async (right) => {
    await page.evaluate(() => { Blocks.testSetup({ group: 3 }); document.querySelector("#bkBoard .bk-block").click(); });
    await page.waitForFunction(() => Blocks.debug().open);
    const d = await page.evaluate(() => Blocks.debug());
    const before = d.streak;
    await page.keyboard.press(String((right ? d.correctIndex : (d.correctIndex + 1) % 4) + 1));
    // The turn is over once the sheet has closed and the board has settled.
    await page.waitForFunction((s) => { const x = Blocks.debug(); return !x.open && !x.busy && x.picked === 0 && x.streak !== s; }, right ? before : -1);
    return d.pickedCat;
  };
  await page.evaluate(() => { Blocks.start(); });
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active"));
  const quitCat = await blast(true);
  ck(sum(await counts(page)) === 0, "Block Blitz: nothing is counted while the game is still running");
  await page.locator("#bkQuit").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck(sum(await counts(page)) === 0, `a Block Blitz game that is quit pays nothing (it had a right answer in ${quitCat})`);

  await page.evaluate(() => { Blocks.start(); });
  await page.waitForFunction(() => document.querySelector("#blocks").classList.contains("active"));
  const catA = await blast(true);
  await page.evaluate((c) => { progress.cm[c] = 4; }, catA);       // as if four were already saved
  const cardBefore = await page.evaluate(() => document.querySelector(".bk-over-card").children.length);
  await watchFx(page);
  await page.evaluate(() => Blocks.testSetup({ over: true }));
  await page.waitForFunction(() => document.getElementById("bkOver").classList.contains("show"));
  const bk = await counts(page);
  ck(bk[catA] === 5 && sum(bk) === 5, `a finished Block Blitz game counts its right answer for its category (${catA}: 4 + 1)`);
  ck((await page.evaluate(() => document.querySelector(".bk-over-card").children.length)) === cardBefore &&
     (await chime(page)).notes === "", "the game-over card has no star line and no chime (no room in landscape)");
  await page.waitForFunction((k) => { const s = JSON.parse(localStorage.getItem(k) || "{}"); return !!(s.cm && Object.keys(s.cm).length); }, SAVE_KEY);
  ck((await page.evaluate(([k, c]) => JSON.parse(localStorage.getItem(k)).cm[c], [SAVE_KEY, catA])) === 5, "and it reaches the save");
  await page.locator("#bkHome").click();
  await page.waitForFunction(() => document.querySelector("#home").classList.contains("active"));
  ck((await cardStars(page))[catA] === "1" && (await page.evaluate(() => window.__bumps.join())) === catA,
     "back home that category's card has its star and bumps once");
  await page.context().close();

  /* ---------------- saves ---------------- */
  const seed = function (blob) { try { localStorage.setItem("brainblitz.save", JSON.stringify(blob)); } catch (e) {} };
  page = await openPage(browser, null, seed, { seen: [], best: { 10: 500 }, muted: false, length: 10 });
  const old = await page.evaluate(() => ({ cm: JSON.stringify(progress.cm), best: progress.best[10],
    stars: Array.from(document.querySelectorAll("#catGrid .cat[data-stars]")).map((c) => c.dataset.stars).join("") }));
  ck(old.cm === "{}" && old.best === 500 && old.stars === "0000000000", "an old save without the counter loads: its best score kept, every category at zero");
  const merged = await page.evaluate(() => {
    progress.cm.space = 40;
    applyProgress({ cm: { space: 12, geo: 7 } });
    return { space: progress.cm.space, geo: progress.cm.geo };
  });
  ck(merged.space === 40 && merged.geo === 7, "40 here and 12 in the cloud keeps 40; a count only the cloud has is taken");
  const junk = await page.evaluate(() => {
    const before = JSON.stringify(progress.cm);
    [{ cm: { space: -5, science: "30", history: 2.5, geo: NaN, tech: Infinity, food: null, bogus: 9, __proto__: 3 } },
     { cm: "lots" }, { cm: [9, 9, 9] }, { cm: null }, { cm: 7 }].forEach((d) => applyProgress(d));
    return { same: JSON.stringify(progress.cm) === before, keys: Object.keys(progress.cm).sort().join() };
  });
  ck(junk.same && junk.keys === "geo,space", "negative, fractional, text, endless and unknown-category values are ignored");
  const snap = await page.evaluate(() => { const s = snapshotProgress(); return { cm: JSON.stringify(s.cm), size: JSON.stringify(s).length }; });
  ck(snap.cm === '{"space":40,"geo":7}' && snap.size < 100000, `the save carries the counter (${snap.cm}), far under the 100 KB cap`);
  await page.context().close();

  page = await openPage(browser, null, seed, { seen: [], best: {}, cm: { space: 20, science: 50, geo: 4, bogus: 3, tech: -1 } });
  const loaded = await cardStars(page);
  ck(loaded.space === "2" && loaded.science === "3" && loaded.geo === "0" && loaded.tech === "0",
     "a save with the counter shows its stars on the cards from the start");
  ck((await page.evaluate(() => Object.keys(progress.cm).sort().join())) === "geo,science,space", "and its junk is left out");
  await page.context().close();

  /* ---------------- calm: reduced motion and mute ---------------- */
  page = await openPage(browser, { reducedMotion: "reduce" });
  await page.evaluate(() => { progress.cm.space = 4; });
  await startRound(page, "space", 5);
  await watchFx(page);
  await playOut(page, 1);
  g = await goal(page);
  ck(g.text === "Space: first star!" && g.won && g.pops === 0, "reduced motion: the line is there, without the pop");
  await goHome(page);
  ck((await cardStars(page)).space === "1" && (await page.evaluate(() => window.__bumps.length)) === 0, "and the card has its star, without the bump");
  await page.context().close();

  page = await openPage(browser);
  await page.locator("#muteBtn").click();
  await page.evaluate(() => { progress.cm.space = 4; });
  await startRound(page, "space", 5);
  await watchFx(page);
  await playOut(page, 1);
  g = await goal(page);
  ck(g.text === "Space: first star!" && (await page.evaluate(() => window.__osc.length)) === 0, "muted: the line shows and nothing sounds");
  await page.context().close();

  /* ---------------- layout: small phones, in German ---------------- */
  for (const size of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
    const tag = size.width + "x" + size.height;
    page = await openPage(browser, { viewport: size });
    await useLanguage(page, "de");
    await page.evaluate(() => { progress.cm = { general: 4, science: 5, history: 20, geo: 50, space: 49 }; UI.refreshHome(); });
    const home = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("#catGrid .cat"));
      const rect = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
      const sizes = () => cards.map((c) => rect(c).map((v) => v.toFixed(2)).join()).join(";");
      const withPips = sizes();
      const out = [];
      cards.forEach((c) => {
        const s = c.querySelector(".stars");
        if (!s) return;
        const a = rect(c), b = rect(s);
        if (b[0] < a[0] - 0.5 || b[1] < a[1] - 0.5 || b[2] > a[2] + 0.5 || b[3] > a[3] + 0.5 || b[2] - b[0] < 30) out.push(c.dataset.cat);
      });
      const overflow = cards.filter((c) => c.scrollWidth > c.clientWidth).map((c) => c.dataset.cat);
      document.querySelectorAll("#catGrid .stars").forEach((s) => { s.style.display = "none"; });
      const without = sizes();
      document.querySelectorAll("#catGrid .stars").forEach((s) => { s.style.display = ""; });
      return { n: cards.length, pips: document.querySelectorAll("#catGrid .stars").length, out, overflow, same: withPips === without,
               wide: document.documentElement.scrollWidth > window.innerWidth };
    });
    ck(home.n === 11 && home.pips === 10, `${tag} de: eleven cards, ten with pips`);
    ck(home.out.length === 0 && home.overflow.length === 0, `${tag} de: every pip box lies inside its card${home.out.length ? " (not: " + home.out.join() + ")" : ""}`);
    ck(home.same, `${tag} de: the cards are exactly the size they are without pips`);
    ck(!home.wide, `${tag} de: no horizontal scroll on the home screen`);

    // A finished round that earns a star. Answered through the debug hook: the
    // taps are not what is under test here, the results screen is.
    await page.locator('#catGrid .cat[data-cat="general"]').click();
    await page.locator(".len[data-len='5']").click();
    await page.locator("#playBtn").click();
    await page.waitForFunction(() => document.querySelector("#quiz").classList.contains("active") && !state.locked);
    await page.evaluate(() => { __dbg.noGolden(); __dbg.correct(); __dbg.results(); });
    await page.waitForFunction(() => document.querySelector("#results").classList.contains("active"));
    // The reveal runs for about a second and the pop ends 1.47 s in.
    await page.waitForFunction(() => document.getElementById("resGoal").getAnimations().length === 0 &&
      document.getElementById("againBtn").getAnimations().length === 0 && document.querySelector(".res-hero").getAnimations().length === 0);
    const res = await page.evaluate(() => {
      const el = document.getElementById("resGoal");
      const r = el.getBoundingClientRect(), hero = document.querySelector(".res-hero").getBoundingClientRect();
      const again = document.getElementById("againBtn").getBoundingClientRect();
      return { text: el.textContent, fits: el.scrollWidth <= el.clientWidth && r.left >= hero.left && r.right <= hero.right,
               again: again.top >= 0 && again.left >= 0 && again.bottom <= window.innerHeight + 0.5 && again.right <= window.innerWidth + 0.5 && again.height > 30,
               wide: document.documentElement.scrollWidth > window.innerWidth };
    });
    ck(res.text === "Allgemeinwissen: erster Stern!" && res.fits, `${tag} de: the star line fits inside the results card (${res.text})`);
    ck(res.again, `${tag} de: Play Again is on screen on the results`);
    ck(!res.wide, `${tag} de: no horizontal scroll on the results`);

    // Every wording, for every category, in every language: one line, inside the card.
    const bad = [];
    for (const code of LANGS) {
      await useLanguage(page, code);
      const worst = await page.evaluate(() => {
        const el = document.getElementById("resGoal"), fails = [];
        UI.renderGoal({ earned: null, near: { cat: "space", left: 2 } }, 0);
        const base = el.offsetHeight;       // the height of a filled line
        const tryIt = (stars, gap) => {
          UI.renderGoal(stars, gap);
          if (el._pop) { el._pop.cancel(); el._pop = null; }
          if (!el.textContent) { if (el.offsetHeight !== 0) fails.push("(an empty line takes room)"); return; }
          if (el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight || el.offsetHeight !== base) fails.push(el.textContent);
        };
        Object.keys(CATEGORIES).forEach((cat) => {
          [1, 2, 3].forEach((n) => tryIt({ earned: { cat, stars: n }, near: null }, 0));
          [1, 2, 3].forEach((n) => tryIt({ earned: null, near: { cat, left: n } }, 0));
        });
        tryIt({ earned: null, near: null }, 99999);
        tryIt({ earned: null, near: null }, 0);
        return fails;
      });
      worst.forEach((w) => bad.push(code + ": " + w));
    }
    ck(bad.length === 0, `${tag}: every wording of the line fits on its one line in en, es, pt and de${bad.length ? " (not: " + bad.slice(0, 3).join(" | ") + ")" : ""}`);
    await page.context().close();
  }

  await browser.close();
  suite.report();
})();
