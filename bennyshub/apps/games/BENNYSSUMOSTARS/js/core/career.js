/* Benny's Sumo Stars: the tournament career.
   Pure rules: no page, no timers, no Math.random. A tournament is a plain object kept on the wrestler in the save,
   so it survives a reload and a stable of several wrestlers is only more entries in the save's list.

   A tournament is DAYS days. Each day: one training mini-game (the offered one, or Pick Another), then one match.
   Money comes as prize envelopes: a win, a loss (smaller), a training game, and finishing the tournament.
   Ranks only ever go up ("nothing is ever lost"): a winning record moves you up one rank, a perfect one two.

   Usage:
     const w = career.newWrestler('You');
     const tour = career.start(w, seed);           // w.tour, day 1
     career.trained(w, { money: 25, boost: 0.08 });  // today's training is done
     career.matchDone(w, true);                    // today's match: pays an envelope and moves to the next day
     career.finish(w)                              // after the last day: bonus, rank change; w.tour = null
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rng.js'), require('./opponents.js'));
  else (root.SUMO = root.SUMO || {}).career = factory(root.SUMO.rng, root.SUMO.opponents);
})(typeof self !== 'undefined' ? self : this, function (rng, opponents) {
  'use strict';

  const DAYS = 5;

  // Plain name first (spoken and shown), the sumo word second. DRAFT names: DESIGN.md open question 3.
  const RANKS = [
    { id: 'jonokuchi',  name: 'Beginner',          sumo: 'jonokuchi' },
    { id: 'jonidan',    name: 'Learner',           sumo: 'jonidan' },
    { id: 'sandanme',   name: 'Third Division',    sumo: 'sandanme' },
    { id: 'makushita',  name: 'Rising Star',       sumo: 'makushita' },
    { id: 'juryo',      name: 'Pro',               sumo: 'juryo' },
    { id: 'maegashira', name: 'Top Division',      sumo: 'maegashira' },
    { id: 'komusubi',   name: 'Junior Champion',   sumo: 'komusubi' },
    { id: 'sekiwake',   name: 'Champion in Waiting', sumo: 'sekiwake' },
    { id: 'ozeki',      name: 'Champion',          sumo: 'ozeki' },
    { id: 'yokozuna',   name: 'Grand Champion',    sumo: 'yokozuna' },
  ];

  // Prize envelopes, in coins. Tuned after play; shop prices (M4) are set against these.
  const PAY = { win: 50, loss: 20, finish: 50, perWin: 10, perfect: 100 };
  const BOOST_MAX = 0.15;          // the bout clamps nothing itself; training never gives more than this

  // Training games built so far, in the order they are offered. M4 adds Big Lift, Salt Toss, Stomp Along.
  const TRAINING = ['chanko', 'smash'];

  function newWrestler(name) {
    return { name: name || 'You', money: 0, rank: 0, outfit: {}, owned: [], tour: null, tours: 0, best: 0 };
  }

  // Fill in anything an older save lacks, so a v1 save from M1 keeps its record and gains a career.
  function upgrade(w) {
    const blank = newWrestler(w && w.name);
    const out = Object.assign(blank, w || {});
    if (!Array.isArray(out.owned)) out.owned = [];
    if (typeof out.money !== 'number' || !(out.money >= 0)) out.money = 0;
    out.rank = Math.max(0, Math.min(RANKS.length - 1, out.rank | 0));
    return out;
  }

  /* Who you meet on each day. For now the whole cast, weakest to strongest, so the champion is on the last day.
     The full cast (M5) picks five by rank; the schedule is stored, so changing this never changes a running tour. */
  function schedule(rank) {
    return opponents.CAST.slice().sort(function (a, b) { return a.power - b.power; }).slice(0, DAYS).map(function (o) { return o.id; });
  }

  function start(w, seed) {
    const holder = { seed: (seed == null ? rng.fresh() : seed) | 0 };
    const first = Math.floor(rng.roll(holder) * TRAINING.length);
    const days = schedule(w.rank).map(function (opp, i) {
      // live: the match or training game under way today, saved as it goes so leaving and coming back resumes it
      return { opp, offer: TRAINING[(first + i) % TRAINING.length], trained: false, skipped: false, training: null, boost: 0,
               won: null, paid: 0, live: null };
    });
    w.tour = { v: 1, day: 0, days, rankAtStart: w.rank, earned: 0 };
    return w.tour;
  }

  function today(w) {
    return w.tour ? w.tour.days[w.tour.day] : null;
  }

  // Today's training is done. `got` is a training result: { game, money, boost }.
  function trained(w, got) {
    const d = today(w);
    if (!d || d.trained) return null;
    d.trained = true;
    d.live = null;
    d.training = got.game || null;
    d.boost = Math.max(0, Math.min(BOOST_MAX, got.boost || 0));
    pay(w, got.money || 0);
    return d;
  }

  // Skip today's training (the player's choice): straight to the match, with no training money and no boost.
  function skip(w) {
    const d = today(w);
    if (!d || d.trained) return null;
    d.trained = true;
    d.skipped = true;
    d.live = null;
    return d;
  }

  // Keep the match or training game under way today: { kind: 'match', bout } or { kind: 'train', game, state }.
  function live(w, what) {
    const d = today(w);
    if (d) d.live = what || null;
    return d;
  }

  // Today's match is over. Pays the envelope and moves on a day. Returns { paid, last }.
  function matchDone(w, won) {
    const d = today(w);
    if (!d || d.won !== null) return null;
    d.won = !!won;
    d.live = null;
    d.paid = won ? PAY.win : PAY.loss;
    pay(w, d.paid);
    const last = w.tour.day >= DAYS - 1;
    if (!last) w.tour.day += 1;
    return { paid: d.paid, last };
  }

  function wins(tour) { return tour.days.filter(function (d) { return d.won; }).length; }

  // The tournament is over: finishing bonus, rank change, and the tour is cleared. Returns the summary to show.
  function finish(w) {
    const t = w.tour;
    if (!t || t.days.some(function (d) { return d.won === null; })) return null;
    const n = wins(t);
    const bonus = PAY.finish + PAY.perWin * n + (n === DAYS ? PAY.perfect : 0);
    pay(w, bonus);
    const up = n === DAYS ? 2 : n * 2 > DAYS ? 1 : 0;
    const from = w.rank;
    w.rank = Math.min(RANKS.length - 1, w.rank + up);
    w.tours = (w.tours || 0) + 1;
    w.best = Math.max(w.best || 0, n);
    const out = { wins: n, losses: DAYS - n, bonus, earned: t.earned + bonus, from, to: w.rank, promoted: w.rank > from };
    w.tour = null;
    return out;
  }

  function pay(w, coins) {
    const c = Math.max(0, Math.round(coins));
    w.money += c;
    if (w.tour) w.tour.earned += c;
    return c;
  }

  function rank(i) { return RANKS[Math.max(0, Math.min(RANKS.length - 1, i | 0))]; }

  return {
    DAYS, RANKS, PAY, BOOST_MAX,
    TRAINING,
    newWrestler, upgrade, schedule, start, today, trained, skip, live, matchDone, finish, wins, rank,
  };
});
