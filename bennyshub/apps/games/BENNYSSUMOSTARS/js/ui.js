/* Benny's Sumo Stars: screens.
   Menus are cards of large buttons over the 3D ring; the match has its own bar of choices. Every button
   here is a real, clickable element (mouse, touch and platform switch control use that route) and is also
   handed to the scanner as a choice with a stable id.

   Settings follow the Hub's standard order: Text to Speech, Voice, the game's own options, Auto Scan,
   Scan Speed, Sound Effects, Reset Progress, Back. They are reachable from the main menu and from Pause. */
window.SUMO = window.SUMO || {};

SUMO.ui = (function () {
  'use strict';
  const el = {};
  let screen = 'menu';
  let items = [];                 // the current screen's choices
  let settingsFrom = 'menu', howtoFrom = 'menu';
  let resetArmed = false;
  let cardTitle = '', cardBody = '';    // titles and bodies the game supplies (results, training intro)
  let matchChoices = false, matchHint = null;
  let trainList = null;                  // the current training round's choices, or null between rounds
  let trainFree = false;                 // the training pick list is Free Play's (no prizes)
  let tourSummary = null;                // the finished tournament, for its card

  const G = function () { return SUMO.game; };
  const VM = function () { return window.NarbeVoiceManager; };
  const SM = function () { return window.NarbeScanManager; };
  const C = function () { return SUMO.career; };
  const W = function () { return SUMO.save.wrestler(); };
  const coins = function (n) { return n === 1 ? '1 coin' : n + ' coins'; };
  const rankText = function (i) { const r = C().rank(i); return r.name + ' (' + r.sumo + ')'; };

  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function build(root) {
    el.root = root;
    el.hud = h('div', 'sumo-hud');
    el.top = h('div', 'hud-top');
    el.youSide = h('div', 'hud-side hud-you');
    el.oppSide = h('div', 'hud-side hud-opp');
    el.youName = h('div', 'hud-name', 'You');
    el.youBal = h('div', 'hud-bal');
    el.oppName = h('div', 'hud-name', '');
    el.oppBal = h('div', 'hud-bal');
    el.youSide.append(el.youName, el.youBal);
    el.oppSide.append(el.oppName, el.oppBal);
    el.ring = h('div', 'hud-ring');
    el.track = h('div', 'hud-track');
    for (let i = 0; i <= 10; i++) el.track.append(h('span', 'hud-tick' + (i === 5 ? ' mid' : i === 0 || i === 10 ? ' edge' : '')));
    el.marker = h('div', 'hud-marker');
    el.track.append(el.marker);
    el.ringText = h('div', 'hud-ringtext', '');
    el.ring.append(el.track, el.ringText);
    el.top.append(el.youSide, el.ring, el.oppSide);

    el.caption = h('div', 'hud-caption', '');
    el.caption.setAttribute('aria-live', 'polite');

    el.meter = h('button', 'hud-meter');
    el.meter.type = 'button';
    el.meter.setAttribute('aria-label', 'Stop the power meter');
    el.meterGreen = h('div', 'meter-green');
    el.meterGreen.append(h('span', 'meter-word', 'GOOD'));
    el.meterBest = h('div', 'meter-best');
    el.meterMark = h('div', 'meter-mark');
    el.meter.append(el.meterGreen, el.meterBest, el.meterMark);
    el.meter.hidden = true;
    el.meter.addEventListener('click', function () { G().meterPress(); });
    const z = SUMO.meter.ZONE;
    el.meterGreen.style.left = z.green[0] * 100 + '%';
    el.meterGreen.style.width = (z.green[1] - z.green[0]) * 100 + '%';
    el.meterBest.style.left = z.perfect[0] * 100 + '%';
    el.meterBest.style.width = (z.perfect[1] - z.perfect[0]) * 100 + '%';

    el.choices = h('div', 'hud-choices');
    el.moves = {};
    SUMO.bout.MOVES.forEach(function (m) {
      const b = h('button', 'sumo-btn move-btn');
      b.type = 'button';
      b.append(h('span', 'move-name', SUMO.bout.MOVE_LABELS[m]),
        h('span', 'move-sub', 'beats ' + SUMO.bout.MOVE_LABELS[SUMO.bout.BEATS[m]]),
        h('span', 'move-star', '★ Good answer'));
      el.moves[m] = b;
      el.choices.append(b);
    });
    el.pauseBtn = h('button', 'sumo-btn pause-btn', 'Pause');
    el.pauseBtn.type = 'button';
    el.choices.append(el.pauseBtn);

    // Training rounds: one status line on top, and a bar of choices that changes from game to game.
    el.trainTop = h('div', 'train-top');
    el.trainChoices = h('div', 'hud-choices train-choices');
    el.trainPause = h('button', 'sumo-btn pause-btn', 'Pause');
    el.trainPause.type = 'button';

    // Chanko Feast's bowl: a button, so a click or tap is a bite too. Drawn per bowl (train.bowl).
    el.bowl = h('button', 'train-bowl');
    el.bowl.type = 'button';
    el.bowl.setAttribute('aria-label', 'Take a bite');
    el.bowl.hidden = true;
    el.bowl.addEventListener('click', function () { G().meterPress(); });

    el.hud.append(el.top, el.trainTop, el.bowl, el.caption, el.meter, el.choices, el.trainChoices);

    el.card = h('div', 'sumo-card');
    el.title = h('h1', 'card-title');
    el.body = h('p', 'card-body');
    el.list = h('div', 'card-list');
    el.card.append(el.title, el.body, el.list);

    el.status = h('div', 'sumo-status');          // the scanner's Parked badge lives here, outside the choices
    root.append(el.hud, el.card, el.status);
  }

  // ---- screens ----------------------------------------------------------------------------------

  function menuItems() {
    const w = W(), d = C().today(w);
    const opp = d && SUMO.opponents.byId(d.opp);
    return [
      w.tour
        ? { id: 'menu:tour', label: 'Continue Tournament', sub: 'Day ' + (w.tour.day + 1) + ' of ' + C().DAYS + ' \u00b7 ' + opp.name,
            speak: 'Continue Tournament. Day ' + (w.tour.day + 1) + ' of ' + C().DAYS + '.', action: function () { G().tourNext(); } }
        : { id: 'menu:tour', label: 'Start Tournament', sub: C().DAYS + ' days of training and matches, for prizes',
            speak: 'Start Tournament', action: function () { G().tourStart(); } },
      { id: 'menu:free', label: 'Free Play', sub: 'Any match or training game, no prizes', speak: 'Free Play', action: function () { show('free'); } },
      { id: 'menu:howto', label: 'How to Play', speak: 'How to Play', action: function () { howtoFrom = 'menu'; show('howto'); } },
      { id: 'menu:settings', label: 'Settings', speak: 'Settings', action: function () { settingsFrom = 'menu'; show('settings'); } },
      { id: 'menu:exit', label: 'Exit Game', speak: 'Exit Game', action: function () { G().exit(); } },
    ];
  }

  function freeItems() {
    return [
      { id: 'free:match', label: 'Match', sub: 'Pick an opponent', speak: 'Match', action: function () { G().setFriendly(false); show('pick'); } },
      { id: 'free:friendly', label: 'Friendly Match', sub: 'You cannot lose', speak: 'Friendly Match. You cannot lose.',
        action: function () { G().setFriendly(true); show('pick'); } },
      { id: 'free:train', label: 'Training', sub: 'Practise any training game', speak: 'Training', action: function () { trainFree = true; show('trainPick'); } },
      { id: 'free:back', label: '\u2190 Back', speak: 'Back', action: function () { show('menu', { restoreId: 'menu:free' }); } },
    ];
  }

  // Today in the tournament: training first, then the match.
  function tourItems() {
    const d = C().today(W());
    if (!d) return [{ id: 'tour:menu', label: 'Main Menu', speak: 'Main Menu', action: function () { G().toMenu(); } }];
    const opp = SUMO.opponents.byId(d.opp), game = SUMO.training.byId(d.offer);
    const list = d.trained
      ? [{ id: 'tour:match', label: 'Wrestle ' + opp.name, sub: opp.trait, speak: 'Wrestle ' + opp.name, action: function () { G().tourMatch(); } }]
      : [{ id: 'tour:train', label: 'Training: ' + game.name, sub: game.blurb, speak: 'Today\u2019s training: ' + game.name + '. ' + game.blurb,
           action: function () { G().training(d.offer, false); } },
         { id: 'tour:other', label: 'Pick Another Training', speak: 'Pick another training', action: function () { trainFree = false; show('trainPick'); } },
         { id: 'tour:skip', label: 'Skip Training', sub: 'Wrestle ' + opp.name + ' now, without a training boost',
           speak: 'Skip training. Wrestle ' + opp.name + ' now, without a training boost.', action: function () { G().tourSkip(); } }];
    list.push({ id: 'tour:menu', label: 'Main Menu', sub: 'Your tournament is saved', speak: 'Main Menu. Your tournament is saved.', action: function () { G().toMenu(); } });
    return list;
  }
  function tourText() {
    const w = W(), d = C().today(w);
    if (!d) return { title: 'Tournament', body: '' };
    const opp = SUMO.opponents.byId(d.opp);
    const body = 'Rank: ' + rankText(w.rank) + '. ' + coins(w.money) + '. Today you wrestle ' + opp.name + '. ' +
      (d.skipped ? 'Training skipped.' : d.trained ? (d.boost > 0 ? 'Training done: you are ' + Math.round(d.boost * 100) + '% stronger today.' : 'Training done.') : 'Train first, then wrestle.');
    return { title: 'Day ' + (w.tour.day + 1) + ' of ' + C().DAYS, body };
  }

  function trainPickItems() {
    const d = C().today(W());
    const list = C().TRAINING.map(function (id) {
      const g = SUMO.training.byId(id);
      const today = !trainFree && d && d.offer === id;
      return { id: 'tpick:' + id, label: g.name, sub: g.blurb + (today ? ' (today\u2019s offer)' : ''), speak: g.name + '. ' + g.blurb,
        action: function () { G().training(id, trainFree); } };
    });
    list.push({ id: 'tpick:back', label: '\u2190 Back', speak: 'Back',
      action: function () { if (trainFree) show('free', { restoreId: 'free:train' }); else G().tourDay(); } });
    return list;
  }

  function trainIntroItems() {
    return [
      { id: 'tintro:start', label: 'Start', speak: 'Start', action: function () { G().trainBegin(); } },
      { id: 'tintro:back', label: '\u2190 Back', speak: 'Back',
        action: function () { if (G().mode() === 'tour') G().tourDay(); else show('trainPick', { restoreId: 'tpick:' + G().trainGame().id }); } },
    ];
  }

  function trainResultItems() {
    const g = G().trainGame();
    if (G().mode() === 'tour') {
      const d = C().today(W()), opp = d && SUMO.opponents.byId(d.opp);
      return [
        { id: 'tres:match', label: 'Wrestle ' + (opp ? opp.name : ''), speak: 'Wrestle ' + (opp ? opp.name : ''), action: function () { G().tourMatch(); } },
        { id: 'tres:menu', label: 'Main Menu', sub: 'Your tournament is saved', speak: 'Main Menu', action: function () { G().toMenu(); } },
      ];
    }
    return [
      { id: 'tres:again', label: 'Play Again', speak: 'Play Again', action: function () { G().training(g.id, true, true); } },
      { id: 'tres:pick', label: 'Pick Another', speak: 'Pick another training game', action: function () { trainFree = true; show('trainPick', { restoreId: 'tpick:' + g.id }); } },
      { id: 'tres:free', label: 'Free Play Menu', speak: 'Free Play Menu', action: function () { G().toMenu('free', 'free:train'); } },
    ];
  }

  function tourEndItems() {
    return [
      { id: 'tend:again', label: 'Start Next Tournament', speak: 'Start the next tournament', action: function () { G().tourStart(); } },
      { id: 'tend:menu', label: 'Main Menu', speak: 'Main Menu', action: function () { G().toMenu(); } },
    ];
  }
  function tourEndText(sum) {
    if (!sum) return { title: 'Tournament complete!', body: '' };
    const rec = sum.wins + (sum.wins === 1 ? ' win, ' : ' wins, ') + sum.losses + (sum.losses === 1 ? ' loss' : ' losses');
    const rank = sum.promoted ? 'Promoted to ' + rankText(sum.to) + '!' : 'Rank: ' + rankText(sum.to) + '. Win three days to move up.';
    return {
      title: sum.wins === C().DAYS ? 'A perfect tournament!' : 'Tournament complete!',
      body: rec + '. Finishing envelope: ' + coins(sum.bonus) + '. This tournament: ' + coins(sum.earned) + '. ' + rank,
    };
  }

  function pickItems() {
    const list = SUMO.opponents.CAST.map(function (o) {
      const r = SUMO.save.record(o.id);
      const tally = r.wins + r.losses ? r.wins + (r.wins === 1 ? ' win, ' : ' wins, ') + r.losses + (r.losses === 1 ? ' loss' : ' losses') : 'Not met yet';
      return {
        id: 'pick:' + o.id, label: o.name, sub: o.trait + ' ' + tally + '.', speak: o.name + '. ' + o.trait,
        onFocus: function () { SUMO.world.reset(o.id); },
        action: function () { G().start(o.id); },
      };
    });
    list.push({ id: 'pick:back', label: '← Back', speak: 'Back', action: function () { show('free', { restoreId: G().isFriendly() ? 'free:friendly' : 'free:match' }); } });
    return list;
  }

  const POWER_SAY = {
    auto: 'Power: Automatic. Pick a move and the game sets the power.',
    timed: 'Power: Timed Press. After you pick a move, press once to stop the power meter.',
  };
  const OPP_SAY = {
    gentle: 'Opponents: Gentle. They always show their real move, and the game names a good answer.',
    even: 'Opponents: Even. What they show is usually true.',
    tough: 'Opponents: Tough. Stronger, and they bluff more often.',
  };

  function settingsItems() {
    const S = SUMO.settings;
    const scan = (function () { try { return SM().getSettings(); } catch (e) { return { autoScan: false }; } })();
    const tts = SUMO.voice.enabled();
    let voiceName = 'Default';
    try { voiceName = VM().getVoiceDisplayName(VM().getCurrentVoice()) || 'Default'; } catch (e) { /* no voices yet */ }
    const seconds = (function () { try { return Math.round(SM().getScanInterval() / 1000); } catch (e) { return 2; } })();
    const timed = S.get('power') === 'timed';
    const disarm = function () { if (resetArmed) { resetArmed = false; redraw(); } };
    const list = [
      { id: 'set:tts', label: 'Text to Speech: ' + (tts ? 'On' : 'Off'), speak: 'Text to Speech, ' + (tts ? 'on' : 'off'),
        action: function () { try { VM().toggleTTS(); } catch (e) { /* no speech */ } redraw(); SUMO.voice.speak('Text to speech ' + (SUMO.voice.enabled() ? 'on' : 'off')); } },
      { id: 'set:voice', label: 'Voice: ' + voiceName, speak: 'Voice, ' + voiceName,
        action: function () {
          try { VM().cycleVoice(); } catch (e) { /* no voices */ }
          redraw();
          try { SUMO.voice.speak('Voice: ' + VM().getVoiceDisplayName(VM().getCurrentVoice())); } catch (e) { /* silent */ }
        } },
      { id: 'set:power', label: 'Power: ' + (timed ? 'Timed Press' : 'Automatic'), speak: 'Power, ' + (timed ? 'Timed Press' : 'Automatic'),
        action: function () { S.cycle('power'); redraw(); SUMO.voice.speak(POWER_SAY[S.get('power')]); } },
      // Used by Timed Press and by Chanko Feast's bowl, which is timed for everyone, so never disabled
      { id: 'set:meter', label: 'Meter Speed: ' + SUMO.meter.SPEED_LABELS[S.get('meterSpeed')],
        sub: timed ? 'The power meter and the Chanko bowl' : 'The Chanko bowl (and Power: Timed Press)',
        speak: 'Meter Speed, ' + SUMO.meter.SPEED_LABELS[S.get('meterSpeed')],
        action: function () { S.cycle('meterSpeed'); redraw(); SUMO.voice.speak('Meter speed: ' + SUMO.meter.SPEED_LABELS[S.get('meterSpeed')]); } },
      { id: 'set:opp', label: 'Opponents: ' + SUMO.bout.DIFFICULTY[S.get('opponents')].label,
        sub: G().inBout() ? 'Changes from the next match' : '',
        speak: 'Opponents, ' + SUMO.bout.DIFFICULTY[S.get('opponents')].label,
        action: function () { S.cycle('opponents'); redraw(); SUMO.voice.speak(OPP_SAY[S.get('opponents')]); } },
      { id: 'set:auto', label: 'Auto Scan: ' + (scan.autoScan ? 'On — One Switch' : 'Off — Two Switches'),
        speak: 'Auto Scan, ' + (scan.autoScan ? 'on, one switch' : 'off, two switches'),
        action: function () {
          try { SM().toggleAutoScan(); } catch (e) { /* no scanner */ }
          redraw();
          const on = (function () { try { return SM().getSettings().autoScan; } catch (e) { return false; } })();
          SUMO.voice.speak(on ? 'Auto scan on. One switch. Enter chooses.' : 'Auto scan off. Two switches. Space moves, Enter chooses.');
        } },
      { id: 'set:speed', label: 'Scan Speed: ' + seconds + ' s', speak: 'Scan Speed, ' + seconds + (seconds === 1 ? ' second' : ' seconds'),
        action: function () {
          try { SM().cycleScanSpeed(); } catch (e) { /* no scanner */ }
          redraw();
          const s = (function () { try { return Math.round(SM().getScanInterval() / 1000); } catch (e) { return 2; } })();
          SUMO.voice.speak('Scan speed: ' + s + (s === 1 ? ' second' : ' seconds'));
        } },
      { id: 'set:sound', label: 'Sound Effects: ' + (S.get('sound') ? 'On' : 'Off'), speak: 'Sound Effects, ' + (S.get('sound') ? 'on' : 'off'),
        action: function () { S.cycle('sound'); redraw(); SUMO.voice.speak('Sound effects ' + (S.get('sound') ? 'on' : 'off')); } },
      { id: 'set:reset', label: resetArmed ? 'Choose again to erase everything' : 'Reset Progress',
        speak: resetArmed ? 'Choose again to erase all progress' : 'Reset Progress',
        keepArmed: true,
        action: function () {
          if (!resetArmed) { resetArmed = true; redraw(); SUMO.voice.speak('This erases your wins, money, tournament and settings. Choose again to erase, or move on to keep them.'); return; }
          resetArmed = false;
          SUMO.save.reset(); SUMO.settings.reset();
          redraw();
          SUMO.voice.speak('Progress erased.');
        } },
      { id: 'set:back', label: '← Back', speak: 'Back',
        action: function () { resetArmed = false; show(settingsFrom, { restoreId: settingsFrom + ':settings' }); } },
    ];
    // Moving off Reset Progress disarms it, so the second select is always deliberate.
    list.forEach(function (it) { if (!it.keepArmed) it.onFocus = disarm; });
    return list;
  }

  function pauseItems() {
    const tour = G().mode() === 'tour', train = G().activity() === 'train';
    return [
      { id: 'pause:continue', label: 'Continue', speak: 'Continue', action: function () { G().resume(); } },
      // Free Play only: in a tournament every match counts (as in the Hub's football and baseball seasons)
      tour ? null
        : train ? { id: 'pause:restart', label: 'Restart Training', speak: 'Restart Training', action: function () { G().restart(); } }
        : { id: 'pause:restart', label: 'Restart Match', speak: 'Restart Match', action: function () { G().restart(); } },
      { id: 'pause:settings', label: 'Settings', speak: 'Settings', action: function () { settingsFrom = 'pause'; show('settings'); } },
      { id: 'pause:howto', label: 'How to Play', speak: 'How to Play', action: function () { howtoFrom = 'pause'; show('howto'); } },
      { id: 'pause:need', label: 'I Need Help', speak: 'I need help. Choose this to call a helper.',
        action: function () {
          const message = 'I need help, please! I need help, please!';
          const fallback = function () { return SUMO.voice.speak(message); };
          if (window.NarbeCommunicationSpeech && window.NarbeCommunicationSpeech.help) window.NarbeCommunicationSpeech.help(fallback, message);
          else fallback();
        } },
      tour ? { id: 'pause:menu', label: 'Main Menu', sub: 'Saved: carry on from here later', speak: 'Main Menu. Your match is saved.', action: function () { G().toMenu(); } }
        : { id: 'pause:menu', label: 'Main Menu', speak: 'Main Menu', action: function () { G().toMenu(); } },
      { id: 'pause:exit', label: 'Exit Game', speak: 'Exit Game', action: function () { G().exit(); } },
    ].filter(Boolean);
  }

  function resultItems() {
    if (G().mode() === 'tour') {
      const w = W(), last = !!w.tour && w.tour.days.every(function (d) { return d.won !== null; });
      return [
        { id: 'result:next', label: last ? 'Finish Tournament' : 'Next Day', speak: last ? 'Finish Tournament' : 'Next Day', action: function () { G().tourNext(); } },
        { id: 'result:menu', label: 'Main Menu', sub: 'Your tournament is saved', speak: 'Main Menu', action: function () { G().toMenu(); } },
      ];
    }
    return [
      { id: 'result:again', label: 'Play Again', speak: 'Play Again', action: function () { G().restart(); } },
      { id: 'result:pick', label: 'Pick Opponent', speak: 'Pick Opponent', action: function () { show('pick'); } },
      { id: 'result:menu', label: 'Main Menu', speak: 'Main Menu', action: function () { G().toMenu(); } },
    ];
  }

  function matchItems() {
    if (!matchChoices) return [];
    const list = SUMO.bout.MOVES.map(function (m) {
      return { id: 'move:' + m, el: el.moves[m], speak: SUMO.bout.MOVE_LABELS[m], action: function () { G().pick(m); } };
    });
    list.push({ id: 'move:pause', el: el.pauseBtn, speak: 'Pause', action: function () { G().pause(); } });
    return list;
  }

  // A training round's choices: the buttons are built per round, Pause is always last.
  function trainItems() {
    if (!trainList) return [];
    const list = trainList.map(function (c) {
      return { id: 'train:' + c.id, el: c.el, speak: c.say, action: function () { G().trainPick(c.id); } };
    });
    list.push({ id: 'train:pause', el: el.trainPause, speak: 'Pause', action: function () { G().pause(); } });
    return list;
  }

  const HOWTO = 'Push your opponent out of the ring, or knock them off balance. ' +
    'Each turn, your opponent shows what they are about to do. Then you pick your move. ' +
    'Push beats Throw. Throw beats Side-step. Side-step beats Push. ' +
    'There is no timer. Take as long as you like. ' +
    'In a tournament, each day starts with a training game. Training wins prize money and makes you a little stronger for ' +
    'that day\u2019s match. Every match pays a prize envelope, even a loss. Win three days of five to move up a rank.';

  const SCREENS = {
    menu:     { title: "Benny's Sumo Stars", say: "Benny's Sumo Stars.", items: menuItems,
      body: function () { const w = W(); return 'Rank: ' + rankText(w.rank) + ' \u00b7 ' + coins(w.money); } },
    free:     { title: 'Free Play', say: 'Free Play. No prizes, just for fun.', items: freeItems },
    pick:     { title: 'Pick Your Opponent', say: 'Pick your opponent.', items: pickItems },
    tour:     { title: function () { return tourText().title; }, body: function () { return tourText().body; },
      say: function () { const t = tourText(); return t.title + '. ' + t.body; }, items: tourItems },
    trainPick: { title: 'Pick a Training Game', say: 'Pick a training game.', items: trainPickItems },
    trainIntro: { title: function () { return cardTitle; }, body: function () { return cardBody; }, say: '', items: trainIntroItems },
    trainResult: { title: function () { return cardTitle; }, body: function () { return cardBody; }, say: '', items: trainResultItems },
    tourEnd:  { title: function () { return tourEndText(tourSummary).title; }, body: function () { return tourEndText(tourSummary).body; },
      say: function () { const t = tourEndText(tourSummary); return t.title + ' ' + t.body; }, items: tourEndItems },
    settings: { title: 'Settings', say: 'Settings.', items: settingsItems },
    pause:    { title: 'Paused', say: 'Paused.', items: pauseItems },
    howto:    { title: 'How to Play', say: HOWTO, body: HOWTO,
      items: function () { return [{ id: 'howto:back', label: '← Back', speak: 'Back', action: function () { show(howtoFrom, { restoreId: howtoFrom + ':howto' }); } }]; } },
    result:   { title: function () { return cardTitle; }, body: function () { return cardBody; }, say: '', items: resultItems },
    match:    { title: '', say: '', items: matchItems },
    train:    { title: '', say: '', items: trainItems },
  };
  const val = function (v) { return typeof v === 'function' ? v() : v; };
  const HUD_SCREENS = { match: 'match', train: 'train' };

  function renderCard() {
    const def = SCREENS[screen];
    const isCard = !HUD_SCREENS[screen];
    el.card.hidden = !isCard;
    el.hud.classList.toggle('behind', isCard);
    // The match or training bar stays visible, dimmed, behind Pause and the cards opened from it.
    const act = HUD_SCREENS[screen] || G().activity() || (screen === 'result' ? 'match' : null);
    el.hud.hidden = !act;
    if (act) el.hud.dataset.act = act;
    items = def.items();
    if (!isCard) return;
    el.title.textContent = val(def.title);
    const body = val(def.body) || '';
    el.body.textContent = body;
    el.body.hidden = !body;
    el.list.textContent = '';
    el.list.classList.toggle('two-col', items.length > 6);
    items.forEach(function (it) {
      const b = h('button', 'sumo-btn card-btn');
      b.type = 'button';
      b.dataset.id = it.id;
      fill(b, it);
      it.el = b;
      el.list.append(b);
    });
  }

  function fill(b, it) {
    b.textContent = '';
    b.append(h('span', 'btn-label', it.label));
    if (it.sub) b.append(h('span', 'btn-sub', it.sub));
    b.disabled = !!it.disabled;
    b.classList.toggle('is-disabled', !!it.disabled);
  }

  /* A value changed on the current screen. Rewrite the same buttons in place, so each choice keeps its
     id and element and the highlight stays where it was. */
  function redraw() {
    const fresh = SCREENS[screen].items();
    fresh.forEach(function (it) {
      const old = items.find(function (o) { return o.id === it.id; });
      it.el = old ? old.el : null;
      if (it.el && it.el.dataset.id) fill(it.el, it);
    });
    items = fresh;
    SUMO.input.refresh(false);
  }

  function show(name, opts) {
    const o = opts || {};
    screen = name;
    if (name !== 'settings') resetArmed = false;
    if (o.title != null) { cardTitle = o.title; cardBody = o.body || ''; }
    if (o.summary !== undefined) tourSummary = o.summary;
    el.root.dataset.screen = name;
    renderCard();
    SUMO.input.refresh(true, o.restoreId);
    const say = o.say != null ? o.say : val(SCREENS[name].say) || (cardTitle + ' ' + cardBody);
    if (say) SUMO.input.announce(say);
  }

  // ---- the match --------------------------------------------------------------------------------

  function pips(host, n) {
    host.textContent = '';
    host.append(h('span', 'bal-word', 'Balance'));
    for (let i = 0; i < SUMO.bout.BALANCE; i++) host.append(h('span', 'pip' + (i < n ? ' on' : ''), i < n ? '●' : '○'));
    host.setAttribute('aria-label', 'Balance ' + n + ' of ' + SUMO.bout.BALANCE);
  }

  const match = {
    setup: function (s) {
      el.oppName.textContent = s.opp.name;
      match.status({ pos: s.pos, bal: s.bal, n: 0 });
      match.caption('');
      match.meter(false);
      match.choices(false);
    },
    status: function (v) {
      pips(el.youBal, v.bal.you);
      pips(el.oppBal, v.bal.opp);
      const E = SUMO.bout.EDGE;
      el.marker.style.left = ((Math.max(-E, Math.min(E, v.pos)) + E) / (2 * E)) * 100 + '%';
      el.ringText.textContent = SUMO.words.ring(v.pos) + (v.n ? ' · Exchange ' + v.n + ' of ' + SUMO.bout.MAX_EXCHANGES : '');
    },
    caption: function (text) { el.caption.textContent = text || ''; el.caption.hidden = !text; },
    // Show or hide the move choices. `hint` marks the named good answer (Gentle) with a star and words.
    choices: function (on, hint) {
      matchChoices = !!on;
      matchHint = on ? hint || null : null;
      el.choices.classList.toggle('off', !on);
      SUMO.bout.MOVES.forEach(function (m) {
        el.moves[m].disabled = !on;
        el.moves[m].classList.toggle('hinted', matchHint === m);
      });
      el.pauseBtn.disabled = !on;
      if (screen === 'match') items = matchItems();
    },
    meter: function (on) {
      el.meter.hidden = !on;
      el.meter.classList.remove('stopped');
      if (on) match.meterPos(0);
    },
    meterPos: function (p) { el.meterMark.style.left = p * 100 + '%'; },
    meterStop: function () { el.meter.classList.add('stopped'); },
  };

  // ---- training rounds -----------------------------------------------------------------------------

  /* The bowl, seen from above: soup, a thick rim, the sweet spots as raised bands on the rim, and the marker, a ball
     on the rim with a spoon-handle line from the middle. A spot is a band, not just a colour: wide, white-edged and
     striped; an eaten spot is a thin dashed line. The spot under the marker swells, so "now" is plain to see. */
  const SVGNS = 'http://www.w3.org/2000/svg';
  const R = 78;                                             // the rim's radius in the 200 x 200 drawing
  const sv = function (tag, attrs) {
    const n = document.createElementNS(SVGNS, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  };
  const rimPoint = function (deg, r) {
    const t = deg * Math.PI / 180;
    return [100 + r * Math.sin(t), 100 - r * Math.cos(t)];
  };
  const arc = function (centre, width, r) {
    const a = rimPoint(centre - width / 2, r), b = rimPoint(centre + width / 2, r);
    return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 0 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
  };
  let bowlParts = null;

  const train = {
    status: function (text) { el.trainTop.textContent = text || ''; },
    // Show a bowl ({ spots, eaten, size } from the Chanko rules), or hide it (null).
    bowl: function (rim) {
      el.bowl.hidden = !rim;
      el.bowl.classList.remove('missed');
      el.bowl.textContent = '';
      bowlParts = null;
      if (!rim) return;
      const svg = sv('svg', { viewBox: '0 0 200 200', 'aria-hidden': 'true' });
      const defs = sv('defs');
      const pat = sv('pattern', { id: 'spot-stripes', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
      pat.append(sv('rect', { width: 8, height: 8, fill: '#2fbf6b' }), sv('rect', { width: 4, height: 8, fill: '#1f9d55' }));
      defs.append(pat);
      svg.append(defs);
      svg.append(sv('circle', { cx: 100, cy: 100, r: R + 14, fill: '#f3e6b8', stroke: '#14101f', 'stroke-width': 5 }));
      svg.append(sv('circle', { cx: 100, cy: 100, r: R - 12, fill: '#e8a24a', stroke: '#8d5a2b', 'stroke-width': 4 }));
      [[-18, -10, 9], [16, -18, 7], [6, 16, 10], [-20, 18, 6]].forEach(function (b) {   // bits in the stew
        svg.append(sv('circle', { cx: 100 + b[0], cy: 100 + b[1], r: b[2], fill: '#fff3d6', stroke: '#8d5a2b', 'stroke-width': 2 }));
      });
      svg.append(sv('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: '#7a5a36', 'stroke-width': 10 }));
      const spots = rim.spots.map(function (c, i) {
        const g = sv('g', { class: 'bowl-spot' + (rim.eaten[i] ? ' eaten' : '') });
        g.append(sv('path', { d: arc(c, rim.size, R), class: 'spot-edge' }), sv('path', { d: arc(c, rim.size, R), class: 'spot-band' }));
        svg.append(g);
        return g;
      });
      const hand = sv('line', { x1: 100, y1: 100, x2: 100, y2: 100 - R, class: 'bowl-hand' });
      const ball = sv('circle', { cx: 100, cy: 100 - R, r: 11, class: 'bowl-ball' });
      svg.append(hand, ball);
      el.bowl.append(svg);
      bowlParts = { spots, hand, ball };
    },
    // The marker at `deg`; `over`: the uneaten spot under it (-1 for none).
    bowlMark: function (deg, over) {
      if (!bowlParts) return;
      const p = rimPoint(deg, R), q = rimPoint(deg, R - 26);
      bowlParts.ball.setAttribute('cx', p[0].toFixed(2));
      bowlParts.ball.setAttribute('cy', p[1].toFixed(2));
      bowlParts.hand.setAttribute('x2', q[0].toFixed(2));
      bowlParts.hand.setAttribute('y2', q[1].toFixed(2));
      bowlParts.spots.forEach(function (g, i) { g.classList.toggle('under', i === over); });
      el.bowl.classList.toggle('on-spot', over >= 0);
    },
    // A bite: spot `hit` eaten, or (-1) a miss at `deg`.
    bowlBite: function (hit, deg) {
      if (!bowlParts) return;
      if (hit >= 0) { bowlParts.spots[hit].classList.add('eaten'); bowlParts.spots[hit].classList.remove('under'); return; }
      el.bowl.classList.add('missed');
      train.bowlMark(deg, -1);
    },
    // Build this round's buttons (null: none while a pick plays out). `good` marks a named good answer (Gentle).
    choices: function (list) {
      el.trainChoices.textContent = '';
      el.trainChoices.classList.toggle('off', !list);
      trainList = list ? list.map(function (c) {
        const b = h('button', 'sumo-btn move-btn' + (c.good ? ' hinted' : ''));
        b.type = 'button';
        b.dataset.choice = c.id;
        b.append(h('span', 'move-name', c.label));
        if (c.sub) b.append(h('span', 'move-sub', c.sub));
        if (c.good) b.append(h('span', 'move-star', '\u2605 Good answer'));
        el.trainChoices.append(b);
        return Object.assign({}, c, { el: b });
      }) : null;
      el.trainChoices.append(el.trainPause);
      el.trainPause.disabled = !list;
      if (screen === 'train') items = trainItems();
    },
  };

  return {
    build, show, redraw, match, train,
    current: function () { return screen; },
    scannables: function () { return items; },
    scanContext: function () { return { key: 'sumo:' + screen, host: el.status }; },
  };
})();
