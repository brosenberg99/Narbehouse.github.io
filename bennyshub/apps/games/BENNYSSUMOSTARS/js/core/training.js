/* Benny's Sumo Stars: the training mini-games.
   Pure rules: no page, no timers, no Math.random. State is plain JSON.

   Every game has the same shape, so one frame on the page (intro card, rounds, result card, payout) runs them all:
     game.name, game.blurb, game.intro  what the cards say
     game.create({ seed, hint })     -> state         hint: name a good answer (Opponents: Gentle)
     game.view(s)                    -> { round, rounds, prompt, status, choices: [{ id, label, sub, good }] }
     game.meter(s, choiceId)         -> true if Power: Timed Press adds the meter after this pick
     game.choose(s, choiceId, power) -> { line, done, show }     power: 1.0 for Automatic, 0.7 .. 1.3 from the meter
     game.result(s)                  -> { score, best, money, boost, line }
   A game never has a deadline and never more than MAX_CHOICES picks. `show` tells the 3D world what to animate.
   Money and boost are what a tournament day pays; Free Play shows the result and pays nothing. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rng.js'));
  else (root.SUMO = root.SUMO || {}).training = factory(root.SUMO.rng);
})(typeof self !== 'undefined' ? self : this, function (rng) {
  'use strict';

  const MAX_CHOICES = 8;          // the same press budget as a bout
  const BOOST_MAX = 0.15;
  const clampBoost = function (b) { return Math.round(Math.max(0, Math.min(BOOST_MAX, b)) * 100) / 100; };

  // ---- Chanko Feast: push your luck ------------------------------------------------------------------------------
  /* The first bowl is eaten for you. After each bowl: One More Bowl, or Stop Here. Each bowl past the third may
     bring the hiccups, and the chance grows; the risk is always said in words, so stopping is a real decision.
     Hiccups end the feast and keep half the bowls. Eight bowls is a full table and ends it. */
  const RISK = [0, 0, 0, 0, 0.15, 0.28, 0.42, 0.58, 0.75];          // chance of hiccups on eating bowl n
  const RISK_WORD = function (p) { return p <= 0 ? 'none' : p < 0.2 ? 'small' : p < 0.4 ? 'some' : p < 0.6 ? 'big' : 'very big'; };
  const FULL_WORD = ['', 'Still hungry', 'Still hungry', 'Getting full', 'Getting full', 'Very full', 'Very full', 'Stuffed', 'Full to the top'];
  const BOWLS = 8, PER_BOWL = 5, BOOST_PER_BOWL = 0.02;
  const bowlWord = function (n) { return n === 1 ? 'one bowl' : n + ' bowls'; };

  const chanko = {
    id: 'chanko', name: 'Chanko Feast', sumo: 'chanko nabe', blurb: 'Push your luck with the stew.',
    intro: 'Eat the wrestlers’ stew to grow strong. After each bowl, choose One More Bowl or Stop Here. ' +
      'Too many bowls can give you the hiccups, and then you keep only half. No timer.',
    create: function (o) {
      return { game: 'chanko', seed: ((o && o.seed) == null ? rng.fresh() : o.seed) | 0, bowls: 1, hiccups: false, stopped: false, picks: 0 };
    },
    view: function (s) {
      const next = s.bowls + 1 < RISK.length ? RISK[s.bowls + 1] : 1;
      return {
        round: s.bowls, rounds: BOWLS,
        prompt: (s.bowls === 1 ? 'Your first bowl. Delicious! ' : bowlWord(s.bowls).replace(/^./, function (c) { return c.toUpperCase(); }) + ' eaten. ') +
          FULL_WORD[s.bowls] + '. One more?',
        status: 'Bowls: ' + s.bowls + ' · ' + FULL_WORD[s.bowls],
        choices: [
          { id: 'more', label: 'One More Bowl', sub: 'Hiccup risk: ' + RISK_WORD(next), say: 'One more bowl. Hiccup risk ' + RISK_WORD(next) + '.' },
          { id: 'stop', label: 'Stop Here', sub: 'Keep ' + bowlWord(s.bowls), say: 'Stop here and keep ' + bowlWord(s.bowls) + '.' },
        ],
      };
    },
    meter: function () { return false; },
    choose: function (s, id) {
      if (done(s)) return null;
      s.picks += 1;
      if (id === 'stop') {
        s.stopped = true;
        return { line: 'You stop at ' + bowlWord(s.bowls) + '. Well judged!', done: true, show: { kind: 'stop', bowls: s.bowls } };
      }
      s.bowls += 1;
      const holder = { seed: s.seed };
      const hic = rng.roll(holder) < RISK[s.bowls];
      s.seed = holder.seed;
      if (hic) {
        s.hiccups = true;
        return { line: 'Hic! Hic! The hiccups! You keep half: ' + bowlWord(kept(s)) + '.', done: true, show: { kind: 'hiccups', bowls: s.bowls } };
      }
      if (s.bowls >= BOWLS) return { line: 'Bowl ' + s.bowls + '. The whole table! What an appetite!', done: true, show: { kind: 'eat', bowls: s.bowls } };
      return { line: 'Bowl ' + s.bowls + '. Yum!', done: false, show: { kind: 'eat', bowls: s.bowls } };
    },
    result: function (s) {
      const n = kept(s);
      return {
        score: n, best: BOWLS, money: n * PER_BOWL, boost: clampBoost(n * BOOST_PER_BOWL),
        line: (s.hiccups ? 'Hiccups, but ' : '') + bowlWord(n) + ' counted.',
      };
    },
  };
  function kept(s) { return s.hiccups ? Math.floor(s.bowls / 2) : s.bowls; }
  function done(s) {
    if (s.game === 'chanko') return s.stopped || s.hiccups || s.bowls >= BOWLS;
    return s.round >= s.objects.length;
  }

  // ---- Smash It: read the object, pick the strike ---------------------------------------------------------------
  /* Three objects, one for each strike, in a shuffled order. The rule is one word in each object's name:
     Chop thin things, Palm heavy things, Headbutt paper things. The right strike smashes it; the wrong one makes it
     wobble and scores a little. With Power: Timed Press the meter follows the pick and sets how hard it lands. */
  const STRIKES = {
    chop: { label: 'Chop',     sub: 'for thin things',  word: 'thin' },
    palm: { label: 'Palm',     sub: 'for heavy things', word: 'heavy' },
    head: { label: 'Headbutt', sub: 'for paper things', word: 'paper' },
  };
  const STRIKE_ORDER = ['chop', 'palm', 'head'];
  const OBJECTS = [
    { id: 'board',   name: 'a thin wooden board',    strike: 'chop' },
    { id: 'pole',    name: 'a thin bamboo pole',     strike: 'chop' },
    { id: 'crackers', name: 'a thin stack of rice crackers', strike: 'chop' },
    { id: 'sandbag', name: 'a heavy sandbag',        strike: 'palm' },
    { id: 'bale',    name: 'a heavy straw bale',     strike: 'palm' },
    { id: 'barrel',  name: 'a heavy wooden barrel',  strike: 'palm' },
    { id: 'screen',  name: 'a paper screen',         strike: 'head' },
    { id: 'drum',    name: 'a big paper drum',       strike: 'head' },
    { id: 'wall',    name: 'a paper wall',           strike: 'head' },
  ];
  const RIGHT = 10, WRONG = 3, BOOST_PER_SMASH = 0.05;

  const smash = {
    id: 'smash', name: 'Smash It', sumo: '', blurb: 'Pick the right strike for each object.',
    intro: 'Pick the strike that suits each object. Chop thin things. Palm heavy things. Headbutt paper things. ' +
      'Three objects. No timer.',
    create: function (o) {
      const holder = { seed: ((o && o.seed) == null ? rng.fresh() : o.seed) | 0 };
      const order = rng.shuffle(holder, STRIKE_ORDER.slice());
      const objects = order.map(function (k) { return rng.pick(holder, OBJECTS.filter(function (b) { return b.strike === k; })).id; });
      return { game: 'smash', seed: holder.seed, hint: !!(o && o.hint), objects, round: 0, score: 0, rights: 0, boost: 0, picks: 0 };
    },
    view: function (s) {
      const obj = objectOf(s.objects[s.round]);
      return {
        round: s.round + 1, rounds: s.objects.length, object: obj.id,
        prompt: 'Object ' + (s.round + 1) + ': ' + obj.name + '.' + (s.hint ? ' ' + STRIKES[obj.strike].label + ' would work.' : ''),
        status: 'Object ' + (s.round + 1) + ' of ' + s.objects.length + ' · Score ' + s.score,
        choices: STRIKE_ORDER.map(function (k) {
          return { id: k, label: STRIKES[k].label, sub: STRIKES[k].sub, good: s.hint && k === obj.strike, say: STRIKES[k].label };
        }),
      };
    },
    meter: function () { return true; },
    choose: function (s, id, power) {
      if (done(s) || !STRIKES[id]) return null;
      const p = power == null ? 1 : power;
      const obj = objectOf(s.objects[s.round]);
      const right = id === obj.strike;
      s.picks += 1;
      s.round += 1;
      let line, broke;
      if (right) {
        const pts = Math.round(RIGHT * p);
        s.score += pts;
        s.rights += 1;
        s.boost += BOOST_PER_SMASH * Math.min(1, p);
        broke = p >= 1.15 ? 'pieces' : p >= 1 ? 'smash' : 'split';
        line = (broke === 'pieces' ? 'Smashed to pieces!' : broke === 'smash' ? 'Smash!' : 'It cracks in two.') + ' ' + pts + ' points.';
      } else {
        s.score += WRONG;
        broke = 'wobble';
        line = 'It wobbles but holds. ' + capital(obj.name.replace(/^an? /, '')) + ' needs a ' + STRIKES[obj.strike].label + '. ' + WRONG + ' points.';
      }
      return { line, done: done(s), show: { kind: 'strike', strike: id, object: obj.id, broke } };
    },
    result: function (s) {
      return {
        score: s.score, best: s.objects.length * Math.round(RIGHT * 1.3), money: s.score, boost: clampBoost(s.boost),
        line: s.rights + ' of ' + s.objects.length + ' smashed. ' + s.score + ' points.',
      };
    },
  };
  function objectOf(id) { return OBJECTS.find(function (o) { return o.id === id; }); }
  function capital(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  const GAMES = { chanko, smash };

  return { GAMES, MAX_CHOICES, BOOST_MAX, STRIKES, OBJECTS, RISK, done, byId: function (id) { return GAMES[id] || null; } };
});
