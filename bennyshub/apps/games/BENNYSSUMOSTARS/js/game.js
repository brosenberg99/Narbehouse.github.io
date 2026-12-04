/* Benny's Sumo Stars: the flow of play.
   Rules live in js/core; this file asks them what happened and tells the screen and the ring to show it.

   Three ways to play (mode):
     tour       a tournament: DAYS days, each a training game then a match; pays prize money (js/core/career.js)
     free       Free Play: any match or training game, no stakes
     friendly   Free Play's Friendly Match: the player cannot lose

   Match phases:    intro -> choose -> (meter) -> resolve -> choose ... -> over
   Training phases: tchoose -> (meter) -> tresolve -> tchoose ... -> tover, or rim (Chanko Feast's bowl)
   paused sits over choose, tchoose, meter or rim.
     choose, tchoose  CHOICES: nothing moves and nothing times out until the player picks.
     meter            a MECHANIC (Power: Timed Press only): the marker keeps sweeping until a switch is pressed.
     rim              a MECHANIC for everyone: the marker circles the bowl; each press is a bite.
                      Both are frozen on Pause, in Settings and whenever the window is not active. */
window.SUMO = window.SUMO || {};

SUMO.game = (function () {
  'use strict';
  const C = SUMO.career, TR = SUMO.training;
  let mode = 'free';
  let activity = null;           // 'match' | 'train' while one is on screen (Pause returns to it)
  let s = null;                  // the bout state (rules)
  let phase = 'menu';
  let token = 0;                 // bumped whenever play is left, so late animations and speech do nothing
  let oppId = 'mochi', boost = 0;
  let view = null;
  let tg = null, ts = null;      // the training game and its state
  let shownObject = null;        // the Smash It object standing in the ring (round:id)
  let meterDone = null, clock = null, pausedFrom = null, away = false;
  let rimReady = 0;              // when the bowl's marker starts moving (presses before then do nothing)
  let lastFrame = 0;
  let pace = 1;                  // tests set this to 0 to skip the pauses that are only for reading

  const delay = function (ms) { return new Promise(function (r) { setTimeout(r, ms * pace); }); };
  const W = function () { return SUMO.save.wrestler(); };
  const coins = function (n) { return n === 1 ? '1 coin' : n + ' coins'; };
  const timed = function () { return SUMO.settings.get('power') === 'timed'; };

  // ---- matches -----------------------------------------------------------------------------------

  // Free Play: a match against anyone. (setFriendly chooses Friendly Match first.)
  function start(id) {
    if (mode === 'tour') mode = 'free';
    oppId = id || oppId;
    boost = 0;
    bout();
  }

  // Today's tournament match, with today's training boost. A match left part-way carries on where it stopped.
  function tourMatch() {
    const d = C.today(W());
    if (!d) return;
    mode = 'tour';
    oppId = d.opp;
    boost = d.boost;
    bout(d.live && d.live.kind === 'match' ? d.live.bout : null);
  }

  // Start a bout, or carry on a saved one (`saved`: a bout state from the tournament save).
  function bout(saved) {
    token += 1;
    const my = token;
    activity = 'match';
    s = saved || SUMO.bout.create({ opponent: oppId, difficulty: SUMO.settings.get('opponents'), friendly: mode === 'friendly', boost, seed: SUMO.rng.fresh() });
    if (mode === 'tour') { C.live(W(), { kind: 'match', bout: s }); SUMO.save.write(); }
    SUMO.world.reset(oppId, s.pos);
    SUMO.ui.match.setup(s);
    SUMO.ui.match.status(s);
    phase = 'intro';
    const opp = SUMO.opponents.byId(oppId);
    let line = (mode === 'friendly' ? 'Friendly match. ' : '') + 'You against ' + opp.name + '. ' + opp.trait;
    if (saved && s.n > 0) line = 'Back to your match against ' + opp.name + '.';
    else if (boost > 0) line += ' Your training makes you a little stronger today.';
    SUMO.ui.show('match', { say: '' });
    SUMO.ui.match.caption(line);
    // a new bout opens with the stomping ritual; a bout carried on from a save goes straight back in
    const ritual = saved && s.n > 0 ? null : SUMO.world.ritual();
    Promise.all([SUMO.voice.say(line, 6000), delay(900), ritual]).then(function () {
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
    if (timed()) startMeter(SUMO.bout.MOVE_LABELS[move], function (power, said) { resolve(move, power, said); });
    else resolve(move, SUMO.meter.AUTO_POWER, '');
  }

  function resolve(move, power, prefix) {
    const my = token;
    phase = 'resolve';
    const res = SUMO.bout.choose(s, move, power);
    if (mode === 'tour' && !res.over) SUMO.save.write();      // the saved bout is `s` itself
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
    activity = null;
    const won = over.winner === 'you';
    SUMO.save.result(oppId, won);
    if (won) SUMO.sound.win(); else SUMO.sound.lose();
    const title = SUMO.words.result(over, s.opp.name);
    if (mode !== 'tour') { SUMO.ui.show('result', { title }); return; }
    const paid = C.matchDone(W(), won);
    SUMO.save.write();
    const body = 'Prize envelope: ' + coins(paid ? paid.paid : 0) + '. You have ' + coins(W().money) + '.';
    SUMO.ui.show('result', { title, body, say: title + ' ' + body });
  }

  // ---- the power meter (matches and training) ----------------------------------------------------

  // `label` names what was picked; `done(power, saidLine)` runs once the meter is stopped.
  function startMeter(label, done) {
    meterDone = done;
    clock = SUMO.meter.clock();
    phase = 'meter';
    SUMO.ui.match.meter(true);
    const line = label + '! Press to stop the meter.';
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
    if (phase === 'rim') { rimPress(); return; }
    if (phase !== 'meter' || away) return;
    const my = token;
    const at = SUMO.meter.position(clock.elapsed, SUMO.settings.get('meterSpeed'));
    const g = SUMO.meter.grade(at);
    phase = activity === 'train' ? 'tresolve' : 'resolve';
    SUMO.ui.match.meterPos(at);
    SUMO.ui.match.meterStop();
    if (g.grade === 'perfect' || g.grade === 'good') SUMO.sound.good();
    const said = SUMO.words.meter(g.grade);
    SUMO.ui.match.caption(said);
    delay(450).then(function () {
      if (my !== token) return;
      SUMO.ui.match.meter(false);
      meterDone(g.power, said);
    });
  }

  // ---- training -----------------------------------------------------------------------------------

  /* Open a training game's intro card. In a tournament it is today's training and pays; from Free Play it pays
     nothing. `quick` skips the card (Restart Training). */
  function training(id, free, quick, saved) {
    tg = TR.byId(id);
    if (!tg) return;
    mode = free ? 'free' : 'tour';
    token += 1;
    activity = null;
    phase = 'tintro';
    shownObject = null;
    if (saved && tg.fits && !tg.fits(saved)) saved = null;     // a save from an older version of this game
    ts = saved || tg.create({ seed: SUMO.rng.fresh(), hint: SUMO.settings.get('opponents') === 'gentle' });
    if (mode === 'tour') { C.live(W(), { kind: 'train', game: id, state: ts }); SUMO.save.write(); }
    SUMO.world.training(id, ts);
    SUMO.ui.train.bowl(null);
    if (quick) { trainBegin(); return; }
    SUMO.ui.show('trainIntro', { title: tg.name, body: tg.intro, say: tg.name + '. ' + tg.intro });
  }

  function trainBegin() {
    activity = 'train';
    SUMO.ui.show('train', { say: '' });
    trainRound();
  }

  // One round: the prompt, and the choices on the blank. view() is pure, so this also re-shows a round after Pause.
  function trainRound() {
    const v = tg.view(ts);
    if (v.rim) { rimStart(v); return; }
    SUMO.ui.train.bowl(null);
    phase = 'tchoose';
    if (v.object && shownObject !== ts.round + ':' + v.object) {
      SUMO.world.trainObject(v.object);
      shownObject = ts.round + ':' + v.object;
    }
    SUMO.ui.train.status(tg.name + ' · ' + v.status);
    SUMO.ui.match.caption(v.prompt);
    SUMO.ui.train.choices(v.choices);
    SUMO.input.refresh(true);
    SUMO.input.announce(v.prompt);
  }

  function trainPick(id) {
    if (phase !== 'tchoose') return;
    SUMO.ui.train.choices(null);
    SUMO.input.refresh(true);
    const label = (tg.view(ts).choices.find(function (c) { return c.id === id; }) || {}).label || '';
    if (timed() && tg.meter(ts, id)) startMeter(label, function (power, said) { trainResolve(id, power, said); });
    else trainResolve(id, SUMO.meter.AUTO_POWER, '');
  }

  function trainResolve(id, power, prefix) {
    const my = token;
    phase = 'tresolve';
    const res = tg.choose(ts, id, power);
    if (mode === 'tour' && !res.done) SUMO.save.write();      // the saved training state is `ts` itself
    const line = (prefix ? prefix + ' ' : '') + res.line;
    SUMO.ui.match.caption(line);
    if (res.show && res.show.broke && res.show.broke !== 'wobble') SUMO.sound.hit();
    Promise.all([SUMO.world.trainShow(res.show), SUMO.voice.say(line, 8000), delay(1200)]).then(function () {
      if (my !== token) return;
      if (res.done) trainFinish(); else trainRound();
    });
  }

  // ---- Chanko Feast's bowl (the rim mechanic) ---------------------------------------------------------

  // A bowl under way: the marker starts at the top once the prompt has been said, and circles until a press.
  function rimStart(v) {
    const my = token;
    phase = 'rim';
    clock = SUMO.meter.clock();
    rimReady = Infinity;
    SUMO.ui.train.choices(null);
    SUMO.ui.train.bowl(v.rim);
    SUMO.ui.train.bowlMark(0, -1);
    SUMO.ui.train.status(tg.name + ' · ' + v.status);
    SUMO.ui.match.caption(v.prompt);
    SUMO.input.refresh(true);
    SUMO.voice.speak(v.prompt);
    delay(900).then(function () {
      if (my !== token || phase !== 'rim') return;
      rimReady = performance.now();
      runRim();
    });
  }

  function rimAngle() { return tg.angle(clock.elapsed, SUMO.settings.get('meterSpeed')); }

  function runRim() {
    const my = token;
    lastFrame = performance.now();
    const tick = function (now) {
      if (my !== token || phase !== 'rim') return;
      clock.frozen = away;
      SUMO.meter.tick(clock, Math.min(100, now - lastFrame));
      lastFrame = now;
      const a = rimAngle();
      SUMO.ui.train.bowlMark(a, tg.under(ts, a));
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  // Either switch, a click or a tap on the bowl: a bite where the marker is now.
  function rimPress() {
    if (phase !== 'rim' || away || performance.now() < rimReady) return;
    const a = rimAngle();
    const res = tg.bite(ts, a);
    if (!res) return;
    if (mode === 'tour' && !res.done) SUMO.save.write();      // the saved training state is `ts` itself
    SUMO.ui.train.bowlBite(res.hit, a);
    if (res.hit >= 0 && !res.cleared && !res.done) {         // eaten; the marker keeps going round
      SUMO.sound.good();
      SUMO.ui.match.caption(res.line + ' ' + tg.view(ts).prompt);
      return;
    }
    const my = token;
    phase = 'tresolve';
    if (res.hit >= 0) SUMO.sound.good(); else SUMO.sound.lose();
    SUMO.ui.match.caption(res.line);
    Promise.all([SUMO.world.trainShow(res.show), SUMO.voice.say(res.line, 8000), delay(1200)]).then(function () {
      if (my !== token) return;
      if (res.done) trainFinish(); else trainRound();
    });
  }

  function trainFinish() {
    phase = 'tover';
    activity = null;
    SUMO.ui.train.bowl(null);
    const r = tg.result(ts);
    SUMO.sound.win();
    let body;
    if (mode === 'tour') {
      const d = C.trained(W(), { game: tg.id, money: r.money, boost: r.boost });
      SUMO.save.write();
      body = 'Prize envelope: ' + coins(r.money) + '. ' +
        (d && d.boost > 0 ? 'Today’s match: you are ' + Math.round(d.boost * 100) + '% stronger.' : 'No boost today.');
    } else {
      body = 'Free Play: no prizes, just practice.';
    }
    SUMO.ui.show('trainResult', { title: tg.name + ': ' + r.line, body, say: r.line + ' ' + body });
  }

  // ---- the tournament -----------------------------------------------------------------------------

  function tourStart() {
    C.start(W(), SUMO.rng.fresh());
    SUMO.save.write();
    tourDay();
  }

  // The day card: today's opponent, then today's training or (once trained) the match. A match or training game
  // that was left part-way (Main Menu, or the game was closed) carries straight on instead.
  function tourDay() {
    token += 1;
    mode = 'tour';
    activity = null;
    phase = 'menu';
    s = null;
    const d = C.today(W());
    if (!d) { SUMO.ui.show('menu'); return; }
    if (d.live && d.live.kind === 'match') { tourMatch(); return; }
    if (d.live && d.live.kind === 'train' && TR.byId(d.live.game) && !TR.done(d.live.state)) {
      training(d.live.game, false, true, d.live.state);
      return;
    }
    SUMO.world.reset(d.opp);
    SUMO.ui.show('tour');
  }

  // Skip today's training: straight to the match, without the training prize or boost.
  function tourSkip() {
    if (!C.skip(W())) return;
    SUMO.save.write();
    tourMatch();
  }

  // After a tournament match: the next day, or the end of the tournament.
  function tourNext() {
    const w = W();
    if (w.tour && w.tour.days.every(function (d) { return d.won !== null; })) {
      const sum = C.finish(w);
      SUMO.save.write();
      SUMO.sound.win();
      SUMO.ui.show('tourEnd', { summary: sum });
      return;
    }
    tourDay();
  }

  // ---- pause and leaving --------------------------------------------------------------------------

  function pause() {
    if (phase !== 'choose' && phase !== 'meter' && phase !== 'tchoose' && phase !== 'rim') return;
    pausedFrom = phase;
    phase = 'paused';
    SUMO.ui.show('pause');
  }

  function resume() {
    if (phase !== 'paused') return;
    const screen = activity === 'train' ? 'train' : 'match';
    if (pausedFrom === 'meter') {
      phase = 'meter';
      SUMO.ui.show(screen, { say: 'Press to stop the meter.' });
      runMeter();
      return;
    }
    // Back to the same exchange or round: both are re-shown as they were, and the scan opens on the blank.
    // A bowl comes back with what was eaten, the marker starting again from the top.
    SUMO.ui.show(screen, { say: '' });
    if (pausedFrom === 'tchoose' || pausedFrom === 'rim') trainRound(); else exchange();
  }

  // Free Play only. A tournament has no Restart, as in the Hub's football and baseball seasons: what happens counts,
  // and a match left part-way resumes rather than starting again.

  function restart() {
    if (mode === 'tour') return;
    if (activity === 'train') training(tg.id, mode !== 'tour', true);
    else bout();
  }

  // Leave play for a menu: the main menu, or another (`screen`) such as Free Play.
  function toMenu(screen, restoreId) {
    token += 1;
    phase = 'menu';
    activity = null;
    s = null;
    SUMO.world.reset(oppId);
    SUMO.ui.show(screen || 'menu', { restoreId: restoreId });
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
    tourStart, tourDay, tourMatch, tourSkip, tourNext, training, trainBegin, trainPick,
    setFriendly: function (on) { mode = on ? 'friendly' : 'free'; },
    isFriendly: function () { return mode === 'friendly'; },
    mode: function () { return mode; },
    activity: function () { return activity; },
    trainGame: function () { return tg; },
    // a match or a training game is under way (Pause and Settings sit over it)
    inBout: function () { return activity === 'match' && !!s && phase !== 'over'; },
    inPlay: function () { return activity !== null; },
    meterRunning: function () { return phase === 'meter' || phase === 'rim'; },
    // the stomping before a bout: any switch press skips it
    ritualRunning: function () { return phase === 'intro' && SUMO.world.ritualOn(); },
    skipRitual: function () { if (SUMO.world.skipRitual()) SUMO.sound.blip(); },
    phase: function () { return phase; },
    state: function () { return s; },
    trainState: function () { return ts; },
    setPace: function (n) { pace = n; },
  };
})();
