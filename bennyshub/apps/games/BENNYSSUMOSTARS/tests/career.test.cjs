'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const core = path.join(__dirname, '..', 'js', 'core');
const career = require(path.join(core, 'career.js'));
const training = require(path.join(core, 'training.js'));
const bout = require(path.join(core, 'bout.js'));

function playTour(w, results) {
  career.start(w, 5);
  let summary = null;
  results.forEach(function (won) {
    career.trained(w, { game: career.today(w).offer, money: 10, boost: 0.05 });
    const r = career.matchDone(w, won);
    if (r.last) summary = career.finish(w);
  });
  return summary;
}

test('a tournament is five days, weakest opponent first, champion last', () => {
  const w = career.newWrestler();
  const t = career.start(w, 1);
  assert.equal(t.days.length, career.DAYS);
  assert.equal(t.days[0].opp, 'mochi');
  assert.equal(t.days[career.DAYS - 1].opp, 'tsunami');
  t.days.forEach(d => assert.ok(career.TRAINING.includes(d.offer), 'each day offers a built game'));
  assert.notEqual(t.days[0].offer, t.days[1].offer, 'the offer changes day to day');
});

test('training pays once a day and its boost is capped', () => {
  const w = career.newWrestler();
  career.start(w, 2);
  career.trained(w, { game: 'chanko', money: 30, boost: 0.9 });
  assert.equal(career.today(w).boost, career.BOOST_MAX);
  assert.equal(career.trained(w, { money: 30 }), null, 'a second training the same day pays nothing');
  assert.equal(w.money, 30);
});

test('skipping training: straight to the match, no money, no boost', () => {
  const w = career.newWrestler();
  career.start(w, 6);
  const d = career.skip(w);
  assert.ok(d.trained && d.skipped);
  assert.equal(d.boost, 0);
  assert.equal(w.money, 0);
  assert.equal(career.skip(w), null, 'only before training');
  assert.equal(career.trained(w, { money: 30 }), null, 'and no training after a skip');
});

test('the activity under way is kept with the day and cleared when it ends', () => {
  const w = career.newWrestler();
  career.start(w, 8);
  const s = bout.create({ opponent: 'mochi', seed: 1 });
  career.live(w, { kind: 'match', bout: s });
  const back = JSON.parse(JSON.stringify(w));
  assert.equal(career.today(back).live.bout.opp.id, 'mochi', 'it survives the save');
  career.skip(w);
  career.live(w, { kind: 'match', bout: s });
  career.matchDone(w, true);
  assert.equal(w.tour.days[0].live, null);
});

test('every match pays; a loss pays less; the day moves on', () => {
  const w = career.newWrestler();
  career.start(w, 3);
  assert.equal(career.matchDone(w, false).paid, career.PAY.loss);
  assert.equal(w.tour.day, 1);
  assert.equal(career.matchDone(w, true).paid, career.PAY.win);
  assert.ok(career.PAY.loss > 0 && career.PAY.loss < career.PAY.win);
});

test('finishing: bonus, promotion on a winning record, never a demotion', () => {
  const w = career.newWrestler();
  let s = playTour(w, [false, false, false, false, false]);
  assert.equal(s.to, 0, 'a losing tournament keeps the rank');
  assert.equal(w.tour, null);
  assert.ok(s.bonus >= career.PAY.finish, 'and still pays the finishing envelope');
  s = playTour(w, [true, true, true, false, false]);
  assert.equal(s.to, 1, 'three wins of five: up one');
  s = playTour(w, [true, true, true, true, true]);
  assert.equal(s.to, 3, 'five of five: up two');
  assert.equal(w.tours, 3);
  w.rank = career.RANKS.length - 1;
  s = playTour(w, [true, true, true, true, true]);
  assert.equal(s.to, career.RANKS.length - 1, 'the top rank is the ceiling');
});

test('money only ever goes up through a tournament', () => {
  const w = career.newWrestler();
  let before = 0;
  career.start(w, 9);
  for (let i = 0; i < career.DAYS; i++) {
    career.trained(w, { money: 7 });
    assert.ok(w.money >= before); before = w.money;
    const r = career.matchDone(w, i % 2 === 0);
    assert.ok(w.money >= before); before = w.money;
    if (r.last) career.finish(w);
  }
  assert.ok(w.money > before - 1);
});

test('an M1 save gains a career without losing anything', () => {
  const w = career.upgrade({ name: 'You', money: 12, outfit: { belt: 'red' } });
  assert.equal(w.money, 12);
  assert.deepEqual(w.outfit, { belt: 'red' });
  assert.equal(w.rank, 0);
  assert.equal(w.tour, null);
  assert.deepEqual(career.upgrade({ money: -5, rank: 99 }).rank, career.RANKS.length - 1);
  assert.equal(career.upgrade({ money: -5 }).money, 0);
});

test('a tournament survives JSON mid-way', () => {
  const w = career.newWrestler();
  career.start(w, 4);
  career.trained(w, { money: 5, boost: 0.1 });
  career.matchDone(w, true);
  const w2 = JSON.parse(JSON.stringify(w));
  assert.deepEqual(career.today(w2), career.today(w));
  assert.equal(w2.tour.day, 1);
});

// ---- training games -----------------------------------------------------------------------------------------------

function run(game, opts, pickFn) {
  const s = game.create(opts);
  let picks = 0, res = null;
  while (!training.done(s)) {
    const v = game.view(s);
    assert.ok(v.choices.length >= 2 && v.choices.length <= 4, 'two to four stops besides Pause');
    v.choices.forEach(c => assert.ok(c.id && c.label && c.say));
    res = game.choose(s, pickFn(v, s), 1);
    picks += 1;
    assert.ok(res && res.line, 'every pick says what happened');
    assert.ok(picks <= training.MAX_CHOICES, 'within the press budget');
  }
  assert.ok(res.done);
  return { s, picks, result: game.result(s) };
}

test('every game has the shared shape', () => {
  for (const id of Object.keys(training.GAMES)) {
    const g = training.GAMES[id];
    ['create', 'view', 'meter', 'choose', 'result'].forEach(k => assert.equal(typeof g[k], 'function', id + '.' + k));
    assert.ok(g.name && g.intro && /no timer/i.test(g.intro), id + ' says there is no timer');
    assert.ok(g.blurb, id + ' has a blurb');
  }
});

const CH = training.CHANKO;
const chanko = training.GAMES.chanko;
// Eat every bowl; `aim(s, i)` says where to press for spot i (its centre by default).
function feast(seed, aim, stopAfter) {
  const s = chanko.create({ seed });
  let presses = 0;
  while (!training.done(s) && presses < 40) {
    if (s.stage === 'next') { assert.equal(chanko.view(s).choices[0].id, 'next'); chanko.choose(s, 'next'); continue; }
    if (stopAfter != null && s.ate >= stopAfter) { chanko.bite(s, 0); presses += 1; continue; }     // the top is always bare
    const i = s.eaten.indexOf(false);
    chanko.bite(s, aim ? aim(s, i) : s.spots[i]);
    presses += 1;
  }
  return { s, result: chanko.result(s) };
}

test('Chanko Feast: bowl n has n sweet spots, wide apart and clear of the top', () => {
  for (let seed = 0; seed < 300; seed++) {
    const s = chanko.create({ seed });
    for (let n = 1; n <= CH.BOWLS; n++) {
      assert.equal(s.spots.length, n);
      const sorted = s.spots.slice().sort((x, y) => x - y);
      sorted.forEach((c, i) => {
        assert.ok(c >= CH.CLEAR && c <= 360 - CH.CLEAR, 'clear of the top: ' + c);
        if (i) assert.ok(c - sorted[i - 1] >= CH.GAP, 'spots ' + CH.GAP + ' degrees apart or more');
      });
      assert.ok(chanko.view(s).rim, 'a bowl under way is the rim');
      s.spots.forEach((c) => chanko.bite(s, c));
      if (n < CH.BOWLS) { assert.equal(s.stage, 'next'); chanko.choose(s, 'next'); }
    }
    assert.ok(training.done(s));
  }
});

test('Chanko Feast: every spot in 5 bowls is a full feast; a miss ends it and keeps what was eaten', () => {
  const full = feast(4);
  assert.equal(full.result.score, 15);
  assert.equal(full.result.money, 15 * CH.PER_SPOT + 5 * CH.PER_BOWL);
  assert.equal(full.result.boost, training.BOOST_MAX);
  const early = feast(4, null, 4);                       // bowls 1 and 2, one bite of bowl 3, then a miss
  assert.ok(early.s.missed);
  assert.equal(early.result.score, 4);
  assert.equal(early.s.cleared, 2);
  assert.equal(early.result.money, 4 * CH.PER_SPOT + 2 * CH.PER_BOWL);
  assert.ok(early.result.money < full.result.money);
  const none = feast(4, null, 0);
  assert.equal(none.result.score, 0);
  assert.equal(none.result.money, 0);
});

test('Chanko Feast: the spot is forgiving at its edges; an eaten spot is bare rim', () => {
  const s = chanko.create({ seed: 9 });
  const c = s.spots[0], edge = CH.SPOT / 2 + CH.GRACE;
  assert.equal(chanko.under(s, c + edge - 0.5), 0);
  assert.equal(chanko.under(s, c - edge + 0.5), 0);
  assert.equal(chanko.under(s, c + edge + 1), -1);
  chanko.bite(s, c + edge - 0.5);                        // bowl 1 cleared
  chanko.choose(s, 'next');
  const d = s.spots[0];
  chanko.bite(s, d);
  assert.equal(chanko.bite(s, d).hit, -1, 'a second bite on the same spot is a miss');
  assert.ok(s.missed && training.done(s));
});

test('Chanko Feast: the marker laps at the Meter Speed, Very Slow by default', () => {
  assert.equal(chanko.lap('verySlow'), 6000);
  assert.equal(chanko.lap('nonsense'), 6000);
  assert.equal(chanko.angle(1500, 'verySlow'), 90);
  assert.equal(chanko.angle(6000 + 3000, 'verySlow'), 180);
  // at Very Slow a spot is under the marker for more than half a second; at Normal, a quarter
  assert.ok((CH.SPOT / 360) * chanko.lap('verySlow') >= 600);
  assert.ok((CH.SPOT / 360) * chanko.lap('normal') >= 250);
  assert.ok((CH.GAP / 360) * chanko.lap('verySlow') >= 1000, 'a calm second between neighbouring spots');
});

test('Chanko Feast: an old save from the push-your-luck version does not fit', () => {
  assert.equal(chanko.fits({ game: 'chanko', bowls: 3, hiccups: false }), false);
  assert.equal(chanko.fits(chanko.create({ seed: 1 })), true);
});

test('Smash It: one object for each strike; the right strike smashes, the wrong one still scores', () => {
  const g = training.GAMES.smash;
  for (let seed = 0; seed < 100; seed++) {
    const s = g.create({ seed });
    const strikes = s.objects.map(id => training.OBJECTS.find(o => o.id === id).strike).sort();
    assert.deepEqual(strikes, ['chop', 'head', 'palm']);
  }
  const right = run(g, { seed: 7 }, (v) => training.OBJECTS.find(o => o.id === v.object).strike);
  assert.equal(right.result.score, 30);
  assert.equal(right.result.boost, 0.15);
  const wrong = run(g, { seed: 7 }, (v) => (training.OBJECTS.find(o => o.id === v.object).strike === 'chop' ? 'palm' : 'chop'));
  assert.equal(wrong.result.score, 9);
  assert.ok(wrong.result.money > 0, 'never nothing');
});

test('Smash It: the clue word is in every object name, and Gentle names the strike', () => {
  for (const o of training.OBJECTS) assert.ok(o.name.includes(training.STRIKES[o.strike].word), o.name);
  const g = training.GAMES.smash;
  const s = g.create({ seed: 2, hint: true });
  const v = g.view(s);
  assert.equal(v.choices.filter(c => c.good).length, 1);
  assert.match(v.prompt, /would work/);
  assert.equal(g.view(g.create({ seed: 2 })).choices.filter(c => c.good).length, 0);
});

test('Smash It: meter power sets how hard it lands, within the boost cap', () => {
  const g = training.GAMES.smash;
  const s = g.create({ seed: 4 });
  const obj = training.OBJECTS.find(o => o.id === s.objects[0]);
  const r = g.choose(s, obj.strike, 1.3);
  assert.equal(r.show.broke, 'pieces');
  assert.equal(s.score, 13);
  const s2 = g.create({ seed: 4 });
  assert.equal(g.choose(s2, obj.strike, 0.7).show.broke, 'split');
});

test('a training boost reaches the bout', () => {
  const plain = bout.create({ opponent: 'drum', difficulty: 'even', seed: 1 });
  const boosted = bout.create({ opponent: 'drum', difficulty: 'even', seed: 1, boost: 0.15 });
  assert.equal(plain.you.boost, 0);
  assert.equal(boosted.you.boost, 0.15);
});
