'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const core = path.join(__dirname, '..', 'js', 'core');
const bout = require(path.join(core, 'bout.js'));
const words = require(path.join(core, 'words.js'));
const opponents = require(path.join(core, 'opponents.js'));
const bot = require('./bot.cjs');

// Every line the game can say about a bout, gathered by playing many of them.
function everyLine() {
  const lines = new Set();
  for (const opp of opponents.CAST) {
    for (const difficulty of bout.DIFFICULTY_ORDER) {
      for (let seed = 1; seed <= 120; seed++) {
        const s = bout.create({ opponent: opp.id, difficulty, seed });
        const luck = { seed: seed * 31 };
        for (let view = bout.next(s); view; view = bout.next(s)) {
          lines.add(words.tell(view));
          const res = bout.choose(s, bot.STRATEGIES.random(view, s, luck), 1);
          lines.add(words.outcome(res, s.opp.name));
          if (res.over) lines.add(words.result(res.over, s.opp.name));
        }
      }
    }
  }
  return [...lines];
}

test('every spoken line is a short, complete sentence', () => {
  const lines = everyLine();
  assert.ok(lines.length > 60);
  for (const line of lines) {
    assert.ok(line.length > 0 && line.length <= 110, 'short enough to be read aloud at each step: ' + line);
    assert.match(line, /[.!]$/, line);
    assert.doesNotMatch(line, /undefined|null|NaN|\s{2}/, line);
  }
});

test('the tell names the opponent, and Gentle adds the answer', () => {
  const s = bout.create({ opponent: 'kettle', difficulty: 'gentle', seed: 4 });
  const line = words.tell(bout.next(s));
  assert.match(line, /^Iron Kettle .+\. (Push|Throw|Side-step) would work\.$/);
  const e = bout.create({ opponent: 'kettle', difficulty: 'even', seed: 4 });
  assert.doesNotMatch(words.tell(bout.next(e)), /would work/);
});

test('results name the technique in plain words, then the sumo word', () => {
  assert.equal(words.result({ winner: 'you', name: 'Push Out', sumo: 'oshidashi' }, 'Mochi Mountain'), 'You win! Push Out, oshidashi.');
  assert.equal(words.result({ winner: 'opp', name: 'Throw Down', sumo: 'uwatenage' }, 'Iron Kettle'), 'Iron Kettle wins this one. Throw Down, uwatenage.');
});

test('the ring in words', () => {
  assert.equal(words.ring(0), 'Centre of the ring');
  assert.equal(words.ring(1), 'You are one step ahead');
  assert.equal(words.ring(-3), 'They are 3 steps ahead');
  for (const g of ['perfect', 'good', 'near', 'off']) assert.ok(words.meter(g));
});
