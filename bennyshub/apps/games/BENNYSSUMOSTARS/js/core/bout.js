/* Benny's Sumo Stars: one bout.
   Pure rules: no page, no timers, no Math.random. The state is a plain object that can be saved as JSON.

   The ring is a line. `pos` runs from -5 (the player is out) to +5 (the opponent is out). Each wrestler has
   Balance 3. A bout is a run of exchanges, never more than MAX_EXCHANGES, so a bout is at most 8 choices.

   Each exchange: next() decides what the opponent intends and what they show (the tell); the player picks a move
   with no deadline; choose() resolves it. Push beats Throw, Throw beats Side-step, Side-step beats Push.

   Usage:
     const s = bout.create({ opponent: 'mochi', difficulty: 'even', seed: 7 });
     let view = bout.next(s);                 // { n, tell, hint, lastStand, final }
     let res  = bout.choose(s, 'push', 1.0);  // { winner, dPos, over, ... }   then next(s) again until res.over
*/
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rng.js'), require('./opponents.js'));
  else (root.SUMO = root.SUMO || {}).bout = factory(root.SUMO.rng, root.SUMO.opponents);
})(typeof self !== 'undefined' ? self : this, function (rng, opponents) {
  'use strict';

  const MOVES = ['push', 'throw', 'side'];
  const MOVE_LABELS = { push: 'Push', throw: 'Throw', side: 'Side-step' };
  const BEATS = { push: 'throw', throw: 'side', side: 'push' };     // key beats value
  const ANSWER = { push: 'side', throw: 'push', side: 'throw' };    // value beats key

  const EDGE = 5;            // |pos| at which a wrestler is out
  const BALANCE = 3;
  const MAX_EXCHANGES = 8;   // the press budget: a bout is never more than this many choices
  const TIRED_FROM = 4;      // from this exchange on, every winning move takes one more step of ground
  const WORN_OUT_FROM = 7;   // and from this one, two more

  /* Opponents setting. honesty: how often the tell is the truth. hint: the game names a good answer.
     oppPower: scales the opponent's strength. oppHold / youHold: chance the loser of the matchup holds firm
     and turns it into a clash instead. */
  const DIFFICULTY = {
    gentle: { label: 'Gentle', honesty: 1.00, hint: true,  oppPower: 0.85, oppHold: 0.00, youHold: 0.35 },
    even:   { label: 'Even',   honesty: 0.68, hint: false, oppPower: 1.00, oppHold: 0.20, youHold: 0.15 },
    tough:  { label: 'Tough',  honesty: 0.62, hint: false, oppPower: 1.15, oppHold: 0.22, youHold: 0.05 },
  };
  const DIFFICULTY_ORDER = ['gentle', 'even', 'tough'];

  // What the opponent shows before each move. Two looks per move so it does not sound the same every time.
  const TELLS = {
    push:  ['is leaning in low', 'has both hands up, ready to shove'],
    throw: ['is reaching for your belt', 'has arms open wide'],
    side:  ['is shifting their feet', 'keeps glancing to the side'],
  };

  // Winning techniques: plain name first, the sumo word second.
  const TECHNIQUES = {
    pushOut:   { name: 'Push Out',    sumo: 'oshidashi' },
    throwOut:  { name: 'Throw Out',   sumo: 'yorikiri' },
    slipOut:   { name: 'Slip Past',   sumo: 'okuridashi' },
    pushDown:  { name: 'Push Down',   sumo: 'oshitaoshi' },
    throwDown: { name: 'Throw Down',  sumo: 'uwatenage' },
    slapDown:  { name: 'Slap Down',   sumo: 'hatakikomi' },
    forceOut:  { name: 'Final Drive', sumo: 'yorikiri' },
  };
  const OUT_BY = { push: 'pushOut', throw: 'throwOut', side: 'slipOut' };
  const FALL_BY = { push: 'pushDown', throw: 'throwDown', side: 'slapDown' };

  function create(opts) {
    const o = opts || {};
    const opp = typeof o.opponent === 'string' ? opponents.byId(o.opponent) : o.opponent;
    if (!opp) throw new Error('bout.create: unknown opponent');
    const difficulty = DIFFICULTY[o.difficulty] ? o.difficulty : 'gentle';
    return {
      v: 1,
      seed: (o.seed == null ? rng.fresh() : o.seed) | 0,
      difficulty,
      friendly: !!o.friendly,                         // Friendly Match: the player cannot lose
      opp: { id: opp.id, name: opp.name, power: opp.power, habits: Object.assign({}, opp.habits) },
      you: { power: o.power || 1.0, boost: o.boost || 0 },   // boost: today's training, 0 .. 0.15
      pos: 0,
      bal: { you: BALANCE, opp: BALANCE },
      n: 0,                                           // exchanges started
      stood: { you: false, opp: false },              // each wrestler gets one Last Stand
      lastStand: null,                                // 'you' | 'opp' while that exchange is on
      phase: 'ready',                                 // 'ready' -> 'choose' -> 'ready' ... -> 'over'
      intent: null,
      tell: null,
      over: null,
    };
  }

  // Start the next exchange. Returns what the player is shown, or null when the bout is over.
  function next(s) {
    if (s.over) return null;
    if (s.phase === 'choose') return view(s);         // already waiting (a redraw, or a resumed save)
    const d = DIFFICULTY[s.difficulty];
    s.n += 1;
    s.intent = opponents.intent(s.opp, s, s);
    const move = opponents.shown(s.intent, d.honesty, s);
    s.tell = { move, look: Math.floor(rng.roll(s) * TELLS[move].length) };
    s.phase = 'choose';
    return view(s);
  }

  function view(s) {
    const d = DIFFICULTY[s.difficulty];
    return {
      n: s.n,
      final: s.n >= MAX_EXCHANGES,
      lastStand: s.lastStand,
      tell: { move: s.tell.move, text: s.opp.name + ' ' + TELLS[s.tell.move][s.tell.look] },
      hint: d.hint ? ANSWER[s.tell.move] : null,       // Gentle only: the move that beats what is shown
      pos: s.pos,
      bal: { you: s.bal.you, opp: s.bal.opp },
    };
  }

  // How hard the winning move lands. ratio = winner's strength over loser's.
  function gradeOf(ratio, s) {
    const x = ratio * (0.85 + rng.roll(s) * 0.30);
    return x >= 1.2 ? 'strong' : x < 0.85 ? 'weak' : 'solid';
  }

  /* What a winning move does. Push takes ground. Throw takes Balance and a little ground.
     Side-step takes Balance and turns the bout round: from your own half it carries you past the centre. */
  function effect(move, who, grade, s) {
    const step = { weak: -1, solid: 0, strong: 1 }[grade];
    let ground, balance = 0;
    if (move === 'push') ground = 2 + step;
    else if (move === 'throw') { ground = Math.max(0, 1 + step); balance = 1; }
    else {
      const behind = who === 'you' ? s.pos < 0 : s.pos > 0;
      ground = Math.max(0, (behind ? 2 : 1) + step);
      balance = 1;
    }
    return { ground, balance };
  }

  // Resolve the player's pick. `power` comes from the meter (or meter.AUTO_POWER).
  function choose(s, move, power) {
    if (s.over) throw new Error('bout.choose: the bout is over');
    if (s.phase !== 'choose') throw new Error('bout.choose: call next() first');
    if (MOVES.indexOf(move) < 0) throw new Error('bout.choose: unknown move ' + move);
    const d = DIFFICULTY[s.difficulty];
    const p = power == null ? 1.0 : power;
    const oppMove = s.intent;
    const strength = { you: p * s.you.power * (1 + s.you.boost), opp: s.opp.power * d.oppPower };

    let winner = BEATS[move] === oppMove ? 'you' : BEATS[oppMove] === move ? 'opp' : 'tie';
    let held = false;
    if (winner === 'you' && rng.roll(s) < d.oppHold) { winner = 'tie'; held = true; }
    else if (winner === 'opp' && rng.roll(s) < d.youHold) { winner = 'tie'; held = true; }

    const res = {
      n: s.n, youMove: move, oppMove, winner, held, grade: null, by: null,
      dPos: 0, lost: { you: 0, opp: 0 }, escaped: false, wasLastStand: s.lastStand,
      pos: 0, bal: null, lastStandNext: null, over: null,
    };

    if (winner === 'tie') {
      // A clash. Both side-stepping just circles; otherwise the stronger body usually gains a step.
      if (!(move === 'side' && oppMove === 'side')) {
        const youGain = rng.roll(s) < strength.you / (strength.you + strength.opp);
        res.dPos = youGain ? 1 : -1;
        res.by = youGain ? 'you' : 'opp';
      }
    } else {
      const loser = winner === 'you' ? 'opp' : 'you';
      const usedMove = winner === 'you' ? move : oppMove;
      res.by = winner;
      res.grade = gradeOf(strength[winner] / strength[loser], s);
      const e = effect(usedMove, winner, res.grade, s);
      let ground = e.ground;
      if (s.n >= WORN_OUT_FROM) ground += 2;                               // tired legs give more ground
      else if (s.n >= TIRED_FROM) ground += 1;
      if (s.lastStand === winner) { ground += 2; res.escaped = true; }   // the great escape
      res.dPos = winner === 'you' ? ground : -ground;
      res.lost[loser] = e.balance;
    }

    s.pos += res.dPos;
    s.bal.you -= res.lost.you;
    s.bal.opp -= res.lost.opp;
    s.lastStand = null;
    settle(s, res, move, oppMove);

    res.pos = s.pos;
    res.bal = { you: s.bal.you, opp: s.bal.opp };
    s.phase = s.over ? 'over' : 'ready';
    s.intent = null;
    s.tell = null;
    return res;
  }

  // Falls, ring-outs, Last Stands and the final exchange.
  function settle(s, res, youMove, oppMove) {
    const end = (winner, technique, how) => {
      s.over = res.over = { winner, technique, how, name: TECHNIQUES[technique].name, sumo: TECHNIQUES[technique].sumo, exchanges: s.n };
    };

    if (s.friendly) {                                   // no way to lose: steady yourself instead
      if (s.bal.you < 1) s.bal.you = 1;
      if (s.pos <= -EDGE) s.pos = -(EDGE - 1);
    }

    if (s.bal.opp <= 0) { s.bal.opp = 0; s.pos = Math.min(s.pos, EDGE); return end('you', FALL_BY[youMove], 'fall'); }
    if (s.bal.you <= 0) { s.bal.you = 0; s.pos = Math.max(s.pos, -EDGE); return end('opp', FALL_BY[oppMove], 'fall'); }

    if (s.pos >= EDGE) {
      if (s.stood.opp) { s.pos = EDGE; return end('you', OUT_BY[res.winner === 'you' ? youMove : 'push'], 'out'); }
      s.stood.opp = true; s.pos = EDGE - 1; s.lastStand = res.lastStandNext = 'opp';
    } else if (s.pos <= -EDGE) {
      if (s.stood.you) { s.pos = -EDGE; return end('opp', OUT_BY[res.winner === 'opp' ? oppMove : 'push'], 'out'); }
      s.stood.you = true; s.pos = -(EDGE - 1); s.lastStand = res.lastStandNext = 'you';
    }

    if (s.n >= MAX_EXCHANGES) {
      // The last exchange always ends it: whoever holds more of the ring drives the other out.
      let w;
      if (s.friendly) w = 'you';
      else if (s.pos !== 0) w = s.pos > 0 ? 'you' : 'opp';
      else if (s.bal.you !== s.bal.opp) w = s.bal.you > s.bal.opp ? 'you' : 'opp';
      else if (res.by) w = res.by;
      else w = rng.roll(s) < 0.5 ? 'you' : 'opp';
      s.lastStand = res.lastStandNext = null;
      s.pos = w === 'you' ? EDGE : -EDGE;
      return end(w, 'forceOut', 'decision');
    }
  }

  return {
    MOVES, MOVE_LABELS, BEATS, ANSWER, EDGE, BALANCE, MAX_EXCHANGES, TIRED_FROM, WORN_OUT_FROM,
    DIFFICULTY, DIFFICULTY_ORDER, TELLS, TECHNIQUES,
    create, next, view, choose,
  };
});
