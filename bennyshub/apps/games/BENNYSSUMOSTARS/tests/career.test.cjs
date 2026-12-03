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
  }
});

test('Chanko Feast: stopping keeps every bowl; always eating ends within the budget', () => {
  const g = training.GAMES.chanko;
  const stopNow = run(g, { seed: 1 }, () => 'stop');
  assert.equal(stopNow.result.score, 1);
  for (let seed = 0; seed < 300; seed++) {
    const greedy = run(g, { seed }, () => 'more');
    assert.ok(greedy.picks <= 7);
    assert.ok(greedy.result.boost <= training.BOOST_MAX);
    if (greedy.s.hiccups) assert.equal(greedy.result.score, Math.floor(greedy.s.bowls / 2));
  }
});

test('Chanko Feast: bowls 2 and 3 are always safe, and the risk is said in words', () => {
  const g = training.GAMES.chanko;
  for (let seed = 0; seed < 200; seed++) {
    const s = g.create({ seed });
    g.choose(s, 'more'); assert.equal(s.hiccups, false);
    g.choose(s, 'more'); assert.equal(s.hiccups, false);
  }
  const s = g.create({ seed: 3 });
  assert.match(g.view(s).choices[0].sub, /none/);
  s.bowls = 6;
  assert.match(g.view(s).choices[0].sub, /big/);
});

test('Chanko Feast: stopping at 4 or 5 beats eating until the hiccups, on average', () => {
  const g = training.GAMES.chanko;
  let careful = 0, greedy = 0;
  for (let seed = 0; seed < 2000; seed++) {
    careful += run(g, { seed }, (v, s) => (s.bowls >= 4 ? 'stop' : 'more')).result.money;
    greedy += run(g, { seed }, () => 'more').result.money;
  }
  assert.ok(careful > greedy, 'pushing your luck too far does not pay: ' + careful + ' vs ' + greedy);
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
