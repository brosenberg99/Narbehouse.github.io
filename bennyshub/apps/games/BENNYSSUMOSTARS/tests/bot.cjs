/* A bot that plays bouts through the rules, the way a player would, and counts presses.
   selections = Enter presses that pick a move (one per exchange).
   steps      = Space presses to reach the move in two-switch play. The scan opens on the blank, then
                Push, Throw, Side-step, Pause - so Push is 1 step, Throw 2, Side-step 3. */
'use strict';
const path = require('node:path');
const core = path.join(__dirname, '..', 'js', 'core');
const bout = require(path.join(core, 'bout.js'));
const opponents = require(path.join(core, 'opponents.js'));
const rng = require(path.join(core, 'rng.js'));

const STRATEGIES = {
  // Believe the tell and answer it. The intended way to play.
  read: (view) => bout.ANSWER[view.tell.move],
  // Ignore the tell; answer what this opponent does most.
  habit: (view, s) => {
    const h = s.opp.habits;
    const most = Object.keys(h).sort((a, b) => h[b] - h[a])[0];
    return bout.ANSWER[most];
  },
  random: (view, s, luck) => rng.pick(luck, bout.MOVES),
  push: () => 'push',
};

function play(opts) {
  const o = Object.assign({ strategy: 'read', power: 1.0 }, opts);
  const s = bout.create(o);
  const luck = { seed: (o.seed | 0) ^ 0x5bd1e995 };      // the bot's own dice, apart from the bout's
  const pickMove = STRATEGIES[o.strategy];
  let selections = 0, steps = 0, lastStands = 0, res = null;
  for (;;) {
    const view = bout.next(s);
    if (!view) break;
    if (view.lastStand) lastStands += 1;
    const move = pickMove(view, s, luck);
    steps += bout.MOVES.indexOf(move) + 1;
    selections += 1;
    res = bout.choose(s, move, typeof o.power === 'function' ? o.power(luck) : o.power);
    if (selections > 100) throw new Error('bout did not end');
  }
  return { won: s.over.winner === 'you', over: s.over, selections, steps, lastStands, state: s };
}

// Play `count` bouts and summarise.
function run(opts, count) {
  const out = { bouts: count, wins: 0, selections: 0, steps: 0, maxSelections: 0, minSelections: Infinity, how: {}, techniques: {} };
  const base = (opts && opts.seed) || 1;
  for (let i = 0; i < count; i++) {
    const r = play(Object.assign({}, opts, { seed: base + i * 7919 }));
    if (r.won) out.wins += 1;
    out.selections += r.selections;
    out.steps += r.steps;
    out.maxSelections = Math.max(out.maxSelections, r.selections);
    out.minSelections = Math.min(out.minSelections, r.selections);
    out.how[r.over.how] = (out.how[r.over.how] || 0) + 1;
    out.techniques[r.over.technique] = (out.techniques[r.over.technique] || 0) + 1;
  }
  out.winRate = out.wins / count;
  out.avgSelections = out.selections / count;
  out.avgSteps = out.steps / count;
  return out;
}

// The table printed by `node tests/bot.cjs` and quoted in DESIGN.md.
function report(count) {
  const rows = [];
  for (const difficulty of bout.DIFFICULTY_ORDER) {
    for (const opp of opponents.CAST) {
      const row = { difficulty, opponent: opp.id };
      for (const strategy of ['read', 'habit', 'random']) {
        const r = run({ opponent: opp.id, difficulty, strategy }, count);
        row[strategy] = Math.round(r.winRate * 100) + '%';
        if (strategy === 'read') {
          row.choices = r.avgSelections.toFixed(1) + ' (' + r.minSelections + '-' + r.maxSelections + ')';
          row.steps = r.avgSteps.toFixed(1);
          row.decision = Math.round(100 * (r.how.decision || 0) / count) + '%';
        }
      }
      rows.push(row);
    }
  }
  return rows;
}

module.exports = { STRATEGIES, play, run, report };

if (require.main === module) console.table(report(Number(process.argv[2]) || 2000));
