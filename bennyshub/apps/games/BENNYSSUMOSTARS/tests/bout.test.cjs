'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const core = path.join(__dirname, '..', 'js', 'core');
const bout = require(path.join(core, 'bout.js'));
const opponents = require(path.join(core, 'opponents.js'));
const meter = require(path.join(core, 'meter.js'));
const rng = require(path.join(core, 'rng.js'));
const bot = require('./bot.cjs');

const N = 400;   // bouts per combination

test('rng: the same seed gives the same rolls', () => {
  const a = { seed: 42 }, b = { seed: 42 };
  for (let i = 0; i < 20; i++) assert.equal(rng.roll(a), rng.roll(b));
  const c = { seed: 43 };
  assert.notEqual(rng.roll({ seed: 42 }), rng.roll(c));
});

test('rng.weighted follows the weights', () => {
  const h = { seed: 5 }, counts = { a: 0, b: 0, c: 0 };
  for (let i = 0; i < 6000; i++) counts[rng.weighted(h, { a: 6, b: 3, c: 1 })] += 1;
  assert.ok(counts.a > counts.b && counts.b > counts.c);
  assert.ok(Math.abs(counts.a / 6000 - 0.6) < 0.04);
});

test('the same seed plays the same bout', () => {
  const a = bot.play({ opponent: 'drum', difficulty: 'even', seed: 99 });
  const b = bot.play({ opponent: 'drum', difficulty: 'even', seed: 99 });
  assert.deepEqual(a.over, b.over);
  assert.equal(a.selections, b.selections);
});

test('a bout state survives JSON (saved mid-bout, it resumes the same)', () => {
  const s1 = bout.create({ opponent: 'crane', difficulty: 'even', seed: 11 });
  bout.next(s1); bout.choose(s1, 'push', 1);
  const view1 = bout.next(s1);
  const s2 = JSON.parse(JSON.stringify(s1));
  assert.deepEqual(bout.next(s2), view1);            // next() while waiting re-shows the same exchange
  assert.deepEqual(bout.choose(s2, 'throw', 1), bout.choose(s1, 'throw', 1));
});

test('press budget: every bout ends, in at most 8 choices', () => {
  for (const difficulty of bout.DIFFICULTY_ORDER) {
    for (const opp of opponents.CAST) {
      for (const strategy of Object.keys(bot.STRATEGIES)) {
        const r = bot.run({ opponent: opp.id, difficulty, strategy }, N);
        assert.ok(r.maxSelections <= bout.MAX_EXCHANGES, `${difficulty}/${opp.id}/${strategy}: ${r.maxSelections} choices`);
        assert.ok(r.minSelections >= 2, 'a bout is never over in one choice');
      }
    }
  }
  assert.equal(bout.MAX_EXCHANGES, 8);
  assert.equal(bout.MOVES.length, 3, 'three moves + Pause = four scan stops');
});

test('Gentle: the hint is the move that beats what is shown, and the tell is always true', () => {
  for (let seed = 1; seed < 200; seed++) {
    const s = bout.create({ opponent: 'tsunami', difficulty: 'gentle', seed });
    const v = bout.next(s);
    assert.equal(v.tell.move, s.intent);
    assert.equal(bout.BEATS[v.hint], v.tell.move);
    assert.ok(v.tell.text.startsWith('Grand Tsunami '));
  }
});

test('Even and Tough give no hint and sometimes feint', () => {
  for (const difficulty of ['even', 'tough']) {
    let feints = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const s = bout.create({ opponent: 'drum', difficulty, seed });
      const v = bout.next(s);
      assert.equal(v.hint, null);
      if (v.tell.move !== s.intent) feints += 1;
    }
    const want = 1 - bout.DIFFICULTY[difficulty].honesty;
    assert.ok(Math.abs(feints / 600 - want) < 0.07, `${difficulty}: feints ${feints}/600`);
  }
});

test('reading the tell beats guessing, at every setting', () => {
  for (const difficulty of bout.DIFFICULTY_ORDER) {
    for (const opp of opponents.CAST) {
      const read = bot.run({ opponent: opp.id, difficulty, strategy: 'read' }, N).winRate;
      const random = bot.run({ opponent: opp.id, difficulty, strategy: 'random' }, N).winRate;
      assert.ok(read > random + 0.1, `${difficulty}/${opp.id}: read ${read} vs random ${random}`);
    }
  }
});

test('the three settings are in order, and none is hopeless or automatic', () => {
  for (const opp of opponents.CAST) {
    const rate = d => bot.run({ opponent: opp.id, difficulty: d, strategy: 'read' }, N).winRate;
    const g = rate('gentle'), e = rate('even'), t = rate('tough');
    assert.ok(g >= 0.97, `${opp.id} gentle ${g}`);
    assert.ok(e < g && e >= 0.75, `${opp.id} even ${e}`);
    assert.ok(t <= e + 0.03 && t >= 0.55, `${opp.id} tough ${t}`);
    // Pressing anything on Gentle still wins more often than not.
    assert.ok(bot.run({ opponent: opp.id, difficulty: 'gentle', strategy: 'random' }, N).winRate > 0.5);
  }
});

test('opponents have habits a player can learn', () => {
  for (const opp of opponents.CAST) {
    const counts = { push: 0, throw: 0, side: 0 };
    const s = bout.create({ opponent: opp.id, difficulty: 'even', seed: 3 });
    for (let i = 0; i < 3000; i++) counts[opponents.intent(s.opp, s, s)] += 1;
    const total = opp.habits.push + opp.habits.throw + opp.habits.side;
    for (const m of bout.MOVES) assert.ok(Math.abs(counts[m] / 3000 - opp.habits[m] / total) < 0.05, `${opp.id} ${m}`);
  }
});

test('Friendly Match cannot be lost, whatever is pressed', () => {
  for (const strategy of ['random', 'push']) {
    const r = bot.run({ opponent: 'tsunami', difficulty: 'tough', strategy, friendly: true }, N);
    assert.equal(r.wins, N);
    assert.ok(r.maxSelections <= bout.MAX_EXCHANGES);
  }
});

test('each wrestler gets one Last Stand before going out', () => {
  let stands = 0, outs = 0;
  for (let seed = 1; seed <= N; seed++) {
    const r = bot.play({ opponent: 'mochi', difficulty: 'even', seed, strategy: 'read' });
    if (r.over.how === 'out') {
      outs += 1;
      const loser = r.over.winner === 'you' ? 'opp' : 'you';
      assert.equal(r.state.stood[loser], true, 'nobody goes out without their Last Stand first');
      assert.equal(Math.abs(r.state.pos), bout.EDGE);
    }
    stands += r.lastStands;
  }
  assert.ok(outs > 0 && stands > 0);
});

test('a weak meter stop is a weaker move, never a lost exchange', () => {
  // Same seed, same picks: only the power differs. The winner of each exchange must not change.
  for (let seed = 1; seed <= 150; seed++) {
    const a = bout.create({ opponent: 'drum', difficulty: 'gentle', seed });
    const b = bout.create({ opponent: 'drum', difficulty: 'gentle', seed });
    const va = bout.next(a); bout.next(b);
    const ra = bout.choose(a, va.hint, meter.POWER.perfect);
    const rb = bout.choose(b, va.hint, meter.POWER.off);
    assert.equal(ra.winner, rb.winner);
    assert.ok(ra.dPos >= rb.dPos);
  }
  const strong = bot.run({ opponent: 'drum', difficulty: 'even', strategy: 'read', power: meter.POWER.perfect }, N);
  const weak = bot.run({ opponent: 'drum', difficulty: 'even', strategy: 'read', power: meter.POWER.off }, N);
  assert.ok(strong.avgSelections < weak.avgSelections, 'better power ends bouts sooner');
  assert.ok(weak.winRate > 0.5, 'always missing the meter still wins more often than not when the tell is read');
});

test('every ending names a technique', () => {
  const seen = new Set();
  for (const opp of opponents.CAST) {
    for (let seed = 1; seed <= N; seed++) {
      const r = bot.play({ opponent: opp.id, difficulty: 'tough', seed, strategy: 'random' });
      assert.ok(r.over.name && r.over.sumo && bout.TECHNIQUES[r.over.technique]);
      seen.add(r.over.how);
    }
  }
  assert.deepEqual([...seen].sort(), ['decision', 'fall', 'out']);
});

test('choose() refuses bad calls', () => {
  const s = bout.create({ opponent: 'mochi', seed: 1 });
  assert.throws(() => bout.choose(s, 'push'), /next\(\) first/);
  bout.next(s);
  assert.throws(() => bout.choose(s, 'headbutt'), /unknown move/);
  assert.throws(() => bout.create({ opponent: 'nobody' }), /unknown opponent/);
});
