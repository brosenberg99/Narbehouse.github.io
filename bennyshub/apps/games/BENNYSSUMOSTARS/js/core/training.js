/* Benny's Sumo Stars: the training mini-games.
   Pure rules: no page, no timers, no Math.random. State is plain JSON.

   Every game has the same shape, so one frame on the page (intro card, rounds, result card, payout) runs them all:
     game.name, game.blurb, game.intro  what the cards say
     game.create({ seed, hint })     -> state         hint: name a good answer (Opponents: Gentle)
     game.view(s)                    -> { round, rounds, prompt, status, choices: [{ id, label, sub, good }], rim? }
                                        rim: a Chanko bowl under way; the page runs its marker and calls game.bite
     game.meter(s, choiceId)         -> true if Power: Timed Press adds the meter after this pick
     game.choose(s, choiceId, power) -> { line, done, show }     power: 1.0 for Automatic, 0.7 .. 1.3 from the meter
     game.result(s)                  -> { score, best, money, boost, line }
   A game never has a deadline. Smash It is a CHOICE game (the meter only with Power: Timed Press); Chanko Feast's
   bowl is a MECHANIC for everyone, at the gentle speeds above. `show` tells the 3D world what to animate.
   Money and boost are what a tournament day pays; Free Play shows the result and pays nothing. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rng.js'));
  else (root.SUMO = root.SUMO || {}).training = factory(root.SUMO.rng);
})(typeof self !== 'undefined' ? self : this, function (rng) {
  'use strict';

  const MAX_CHOICES = 8;          // the same press budget as a bout
  const BOOST_MAX = 0.15;
  const clampBoost = function (b) { return Math.round(Math.max(0, Math.min(BOOST_MAX, b)) * 100) / 100; };

  // ---- Chanko Feast: the bowl -------------------------------------------------------------------------------
  /* A round bowl with sweet spots on its rim, and a marker that circles the rim at a steady speed and never stops.
     Press when the marker is on a sweet spot to eat it. Eat every spot to clear the bowl; the next bowl has one more
     spot (1 to 5). A press on bare rim, or on a spot already eaten, is a miss and ends the feast, keeping everything
     eaten. No deadline: the marker just keeps circling. The one training game that is timed for everyone (Bryan,
     2026-12-03); its lap follows Meter Speed, Very Slow is 6 s, and the spots are wide.

     Between bowls, a CHOICE: Next Bowl (or Pause, on the page). While a bowl is under way the page runs the marker
     (stage 'eat') and calls bite(s, angle) on a press; angles are degrees clockwise from the top of the bowl, where
     the marker starts. */
  const BOWLS = 5;
  const SPOT = 36;                 // a sweet spot's width on the rim, in degrees (0.6 s at Very Slow)
  const GRACE = 4;                 // a press this far past a spot's drawn edge still counts
  const GAP = 60;                  // the least distance between two spots' centres
  const CLEAR = 40;                // no spot within this of the top, so a bowl never starts on one
  const PER_SPOT = 2, PER_BOWL = 3, BOOST_PER_SPOT = 0.01;
  const LAP = { verySlow: 6000, slow: 4000, normal: 2500 };   // ms per lap, by Meter Speed
  const spotWord = function (n) { return n === 1 ? 'one sweet spot' : n + ' sweet spots'; };
  const bowlWord = function (n) { return n === 1 ? 'one bowl' : n + ' bowls'; };

  // n spot centres, GAP apart or more, all at least CLEAR from the top. The spare arc is shared out at random.
  function spotsFor(holder, n) {
    const span = 360 - 2 * CLEAR, spare = span - (n - 1) * GAP;
    const cuts = [];
    for (let i = 0; i < n; i++) cuts.push(rng.roll(holder) * spare);
    cuts.sort(function (a, b) { return a - b; });
    return cuts.map(function (c, i) { return Math.round(CLEAR + c + i * GAP); });
  }
  const dist = function (a, b) { const d = Math.abs(((a - b) % 360 + 360) % 360); return Math.min(d, 360 - d); };

  const chanko = {
    id: 'chanko', name: 'Chanko Feast', sumo: 'chanko nabe', blurb: 'Eat the sweet spots round the bowl.',
    intro: 'A marker goes round the rim of the bowl. Press when it is on a sweet spot to eat it. ' +
      'Eat them all to finish the bowl; each bowl has one more. A press off the spots ends the feast, ' +
      'and you keep what you ate. No timer: the marker just keeps going round.',
    create: function (o) {
      const holder = { seed: ((o && o.seed) == null ? rng.fresh() : o.seed) | 0 };
      const spots = spotsFor(holder, 1);
      return { game: 'chanko', seed: holder.seed, bowl: 1, stage: 'eat', spots, eaten: spots.map(function () { return false; }),
        ate: 0, cleared: 0, missed: false, picks: 0 };
    },
    view: function (s) {
      if (s.stage === 'next') {
        return {
          round: s.bowl, rounds: BOWLS,
          prompt: 'Bowl ' + s.bowl + ' finished! The next bowl has ' + spotWord(s.bowl + 1) + '.',
          status: 'Bowl ' + s.bowl + ' of ' + BOWLS + ' · Eaten ' + s.ate,
          choices: [{ id: 'next', label: 'Next Bowl', sub: spotWord(s.bowl + 1), say: 'Next bowl. ' + spotWord(s.bowl + 1) + '.' }],
        };
      }
      const left = s.eaten.filter(function (e) { return !e; }).length;
      return {
        round: s.bowl, rounds: BOWLS,
        prompt: left === s.spots.length
          ? 'Bowl ' + s.bowl + ': ' + spotWord(left) + '. Press when the marker is on ' + (left === 1 ? 'it.' : 'one.')
          : left + ' left.',
        status: 'Bowl ' + s.bowl + ' of ' + BOWLS + ' · Eaten ' + s.ate,
        choices: [],
        rim: { spots: s.spots.slice(), eaten: s.eaten.slice(), size: SPOT },
      };
    },
    meter: function () { return false; },
    // Next Bowl, between bowls.
    choose: function (s, id) {
      if (done(s) || s.stage !== 'next' || id !== 'next') return null;
      s.picks += 1;
      s.bowl += 1;
      const holder = { seed: s.seed };
      s.spots = spotsFor(holder, s.bowl);
      s.seed = holder.seed;
      s.eaten = s.spots.map(function () { return false; });
      s.stage = 'eat';
      return { line: 'Bowl ' + s.bowl + '. ' + spotWord(s.bowl) + '.', done: false, show: { kind: 'serve', bowl: s.bowl } };
    },
    // A press with the marker at `angle`. hit: the spot eaten (index), or -1 for a miss.
    bite: function (s, angle) {
      if (done(s) || s.stage !== 'eat') return null;
      const at = chanko.under(s, angle);
      if (at < 0) {
        s.missed = true;
        return { hit: -1, line: 'Missed! The feast is over.' + (s.ate ? ' You keep everything you ate.' : ''),
          done: true, cleared: false, show: { kind: 'miss', bowls: s.cleared } };
      }
      s.eaten[at] = true;
      s.ate += 1;
      if (s.eaten.every(Boolean)) {
        s.cleared += 1;
        if (s.bowl >= BOWLS) {
          return { hit: at, line: 'All ' + BOWLS + ' bowls! What an appetite!', done: true, cleared: true, show: { kind: 'eat', bowls: s.cleared } };
        }
        s.stage = 'next';
        return { hit: at, line: 'Bowl ' + s.bowl + ' finished. Yum!', done: false, cleared: true, show: { kind: 'eat', bowls: s.cleared } };
      }
      return { hit: at, line: 'Yum!', done: false, cleared: false, show: null };
    },
    result: function (s) {
      return {
        score: s.ate, best: BOWLS * (BOWLS + 1) / 2,
        money: s.ate * PER_SPOT + s.cleared * PER_BOWL, boost: clampBoost(s.ate * BOOST_PER_SPOT),
        line: bowlWord(s.cleared).replace(/^./, function (c) { return c.toUpperCase(); }) + ' finished, ' + s.ate + ' sweet ' + (s.ate === 1 ? 'spot' : 'spots') + ' eaten.',
      };
    },
    // The uneaten spot under the marker at `angle` (its index), or -1: the page lights it up as the marker passes.
    under: function (s, angle) {
      if (s.stage !== 'eat') return -1;
      let at = -1;
      s.spots.forEach(function (c, i) { if (!s.eaten[i] && dist(angle, c) <= SPOT / 2 + GRACE) at = i; });
      return at;
    },
    fits: function (s) { return !!s && Array.isArray(s.spots) && Array.isArray(s.eaten); },
    // Milliseconds for one lap of the marker, and where it is after `ms`.
    lap: function (speed) { return LAP[speed] || LAP.verySlow; },
    angle: function (ms, speed) { return ((ms / (LAP[speed] || LAP.verySlow)) * 360) % 360; },
  };
  function done(s) {
    if (s.game === 'chanko') return s.missed || (s.cleared >= BOWLS);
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

  const CHANKO = { BOWLS, SPOT, GRACE, GAP, CLEAR, PER_SPOT, PER_BOWL, BOOST_PER_SPOT, LAP };
  return { GAMES, MAX_CHOICES, BOOST_MAX, STRIKES, OBJECTS, CHANKO, done, byId: function (id) { return GAMES[id] || null; } };
});
