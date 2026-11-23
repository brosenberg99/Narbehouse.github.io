/* Benny's Sumo Stars: the flow of a match.
   Rules live in js/core; this file asks them what happened and tells the screen and the ring to show it.

   Phases: menu -> intro -> choose -> (meter) -> resolve -> choose ... -> over.   paused sits over choose or meter.
     choose   a CHOICE: nothing moves and nothing times out until the player picks.
     meter    the one MECHANIC (Power: Timed Press only): the marker keeps sweeping until a switch is pressed.
              It is frozen on Pause, in Settings and whenever the window is not active. */
window.SUMO = window.SUMO || {};

SUMO.game = (function () {
  'use strict';
  let s = null;                  // the bout state (rules)
  let phase = 'menu';
  let token = 0;                 // bumped whenever a match is left, so late animations and speech do nothing
  let oppId = 'mochi', friendly = false;
  let view = null;
  let pendingMove = null, clock = null, pausedFrom = null, away = false;
  let lastFrame = 0;
  let pace = 1;                  // tests set this to 0 to skip the pauses that are only for reading

  const delay = function (ms) { return new Promise(function (r) { setTimeout(r, ms * pace); }); };

  function start(id) {
    token += 1;
    const my = token;
    oppId = id || oppId;
    s = SUMO.bout.create({ opponent: oppId, difficulty: SUMO.settings.get('opponents'), friendly, seed: SUMO.rng.fresh() });
    SUMO.world.reset(oppId);
    SUMO.ui.match.setup(s);
    phase = 'intro';
    const opp = SUMO.opponents.byId(oppId);
    const line = (friendly ? 'Friendly match. ' : '') + 'You against ' + opp.name + '. ' + opp.trait;
    SUMO.ui.show('match', { say: '' });
    SUMO.ui.match.caption(line);
    Promise.all([SUMO.voice.say(line, 6000), delay(900)]).then(function () {
      if (my === token && phase === 'intro') exchange();
    });
  }

  // Open the next exchange: the opponent shows their tell and the move choices appear on the blank.
  function exchange() {
    view = SUMO.bout.next(s);
    phase = 'choose';
    const line = SUMO.words.tell(view);
    SUMO.world.showTell(view.tell.move, view.bal);
    SUMO.ui.match.status(view);
    SUMO.ui.match.caption(line);
    SUMO.ui.match.choices(true, view.hint);
    SUMO.input.refresh(true);
    SUMO.input.announce(line);
  }

  function pick(move) {
    if (phase !== 'choose') return;
    SUMO.ui.match.choices(false);
    SUMO.input.refresh(true);                       // no choices while the move plays out
    if (SUMO.settings.get('power') === 'timed') startMeter(move);
    else resolve(move, SUMO.meter.AUTO_POWER, '');
  }

  // ---- the power meter ---------------------------------------------------------------------------

  function startMeter(move) {
    pendingMove = move;
    clock = SUMO.meter.clock();
    phase = 'meter';
    SUMO.ui.match.meter(true);
    const line = SUMO.bout.MOVE_LABELS[move] + '! Press to stop the meter.';
    SUMO.ui.match.caption(line);
    SUMO.voice.speak(line);
    runMeter();
  }

  function runMeter() {
    const my = token;
    lastFrame = performance.now();
    const tick = function (now) {
      if (my !== token || phase !== 'meter') return;
      clock.frozen = away;
      SUMO.meter.tick(clock, Math.min(100, now - lastFrame));
      lastFrame = now;
      SUMO.ui.match.meterPos(SUMO.meter.position(clock.elapsed, SUMO.settings.get('meterSpeed')));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Either switch, a click or a tap. The press counts from the moment it lands.
  function meterPress() {
    if (phase !== 'meter' || away) return;
    const my = token;
    const at = SUMO.meter.position(clock.elapsed, SUMO.settings.get('meterSpeed'));
    const g = SUMO.meter.grade(at);
    phase = 'resolve';
    SUMO.ui.match.meterPos(at);
    SUMO.ui.match.meterStop();
    if (g.grade === 'perfect' || g.grade === 'good') SUMO.sound.good();
    SUMO.ui.match.caption(SUMO.words.meter(g.grade));
    delay(450).then(function () {
      if (my !== token) return;
      SUMO.ui.match.meter(false);
      resolve(pendingMove, g.power, SUMO.words.meter(g.grade));
    });
  }

  // ---- resolving ---------------------------------------------------------------------------------

  function resolve(move, power, prefix) {
    const my = token;
    phase = 'resolve';
    const res = SUMO.bout.choose(s, move, power);
    const line = (prefix ? prefix + ' ' : '') + SUMO.words.outcome(res, s.opp.name);
    SUMO.ui.match.caption(line);
    const shown = SUMO.world.playExchange(res, function () {
      SUMO.sound.hit();
      SUMO.ui.match.status(res);
    });
    // Wait for the animation and the spoken line, and long enough to read the caption with speech off.
    Promise.all([shown, SUMO.voice.say(line, 8000), delay(1500)]).then(function () {
      if (my !== token) return;
      if (res.over) finish(res.over);
      else exchange();
    });
  }

  function finish(over) {
    phase = 'over';
    const won = over.winner === 'you';
    SUMO.save.result(oppId, won);
    if (won) SUMO.sound.win(); else SUMO.sound.lose();
    SUMO.ui.show('result', { title: SUMO.words.result(over, s.opp.name) });
  }

  // ---- pause and leaving --------------------------------------------------------------------------

  function pause() {
    if (phase !== 'choose' && phase !== 'meter') return;
    pausedFrom = phase;
    phase = 'paused';
    SUMO.ui.show('pause');
  }

  function resume() {
    if (phase !== 'paused') return;
    if (pausedFrom === 'meter') {
      phase = 'meter';
      SUMO.ui.show('match', { say: 'Press to stop the meter.' });
      runMeter();
      return;
    }
    // Back to the same exchange: next() re-shows it, and the scan opens on the blank again.
    SUMO.ui.show('match', { say: '' });
    exchange();
  }

  function restart() { start(oppId); }

  function toMenu() {
    token += 1;
    phase = 'menu';
    s = null;
    SUMO.ui.show('menu');
  }

  function exit() {
    token += 1;
    SUMO.voice.speak('Goodbye.');
    try {
      if (window.parent && window.parent !== window) window.parent.postMessage({ action: 'focusBackButton' }, '*');
      else window.location.href = '../../../index.html';
    } catch (e) {
      console.warn('[sumo] Could not message the hub:', e);
    }
  }

  // The window lost or regained focus. The meter never moves while nobody can be watching it.
  function freeze(on) { away = !!on; lastFrame = performance.now(); }

  return {
    start, pick, meterPress, pause, resume, restart, toMenu, exit, freeze,
    setFriendly: function (on) { friendly = !!on; },
    isFriendly: function () { return friendly; },
    inBout: function () { return !!s && phase !== 'menu' && phase !== 'over'; },
    meterRunning: function () { return phase === 'meter'; },
    phase: function () { return phase; },
    state: function () { return s; },
    setPace: function (n) { pace = n; },
  };
})();
