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
  let resultLine = '';
  let matchChoices = false, matchHint = null;

  const G = function () { return SUMO.game; };
  const VM = function () { return window.NarbeVoiceManager; };
  const SM = function () { return window.NarbeScanManager; };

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

    el.hud.append(el.top, el.caption, el.meter, el.choices);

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
    return [
      { id: 'menu:play', label: 'Play Match', speak: 'Play Match', action: function () { G().setFriendly(false); show('pick'); } },
      { id: 'menu:friendly', label: 'Friendly Match', sub: 'You cannot lose', speak: 'Friendly Match. You cannot lose.',
        action: function () { G().setFriendly(true); show('pick'); } },
      { id: 'menu:howto', label: 'How to Play', speak: 'How to Play', action: function () { howtoFrom = 'menu'; show('howto'); } },
      { id: 'menu:settings', label: 'Settings', speak: 'Settings', action: function () { settingsFrom = 'menu'; show('settings'); } },
      { id: 'menu:exit', label: 'Exit Game', speak: 'Exit Game', action: function () { G().exit(); } },
    ];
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
    list.push({ id: 'pick:back', label: '← Back', speak: 'Back', action: function () { show('menu', { restoreId: G().isFriendly() ? 'menu:friendly' : 'menu:play' }); } });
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
      { id: 'set:meter', label: 'Meter Speed: ' + SUMO.meter.SPEED_LABELS[S.get('meterSpeed')], disabled: !timed,
        sub: timed ? '' : 'Used with Power: Timed Press',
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
          if (!resetArmed) { resetArmed = true; redraw(); SUMO.voice.speak('This erases your wins and settings. Choose again to erase, or move on to keep them.'); return; }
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
    return [
      { id: 'pause:continue', label: 'Continue', speak: 'Continue', action: function () { G().resume(); } },
      { id: 'pause:restart', label: 'Restart Match', speak: 'Restart Match', action: function () { G().restart(); } },
      { id: 'pause:settings', label: 'Settings', speak: 'Settings', action: function () { settingsFrom = 'pause'; show('settings'); } },
      { id: 'pause:howto', label: 'How to Play', speak: 'How to Play', action: function () { howtoFrom = 'pause'; show('howto'); } },
      { id: 'pause:need', label: 'I Need Help', speak: 'I need help. Choose this to call a helper.',
        action: function () {
          const message = 'I need help, please! I need help, please!';
          const fallback = function () { return SUMO.voice.speak(message); };
          if (window.NarbeCommunicationSpeech && window.NarbeCommunicationSpeech.help) window.NarbeCommunicationSpeech.help(fallback, message);
          else fallback();
        } },
      { id: 'pause:menu', label: 'Main Menu', speak: 'Main Menu', action: function () { G().toMenu(); } },
      { id: 'pause:exit', label: 'Exit Game', speak: 'Exit Game', action: function () { G().exit(); } },
    ];
  }

  function resultItems() {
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

  const HOWTO = 'Push your opponent out of the ring, or knock them off balance. ' +
    'Each turn, your opponent shows what they are about to do. Then you pick your move. ' +
    'Push beats Throw. Throw beats Side-step. Side-step beats Push. ' +
    'There is no timer. Take as long as you like.';

  const SCREENS = {
    menu:     { title: "Benny's Sumo Stars", say: "Benny's Sumo Stars.", items: menuItems },
    pick:     { title: 'Pick Your Opponent', say: 'Pick your opponent.', items: pickItems },
    settings: { title: 'Settings', say: 'Settings.', items: settingsItems },
    pause:    { title: 'Paused', say: 'Paused.', items: pauseItems },
    howto:    { title: 'How to Play', say: HOWTO, body: HOWTO,
      items: function () { return [{ id: 'howto:back', label: '← Back', speak: 'Back', action: function () { show(howtoFrom, { restoreId: howtoFrom + ':howto' }); } }]; } },
    result:   { title: '', say: '', items: resultItems },
    match:    { title: '', say: '', items: matchItems },
  };

  function renderCard() {
    const def = SCREENS[screen];
    const isCard = screen !== 'match';
    el.card.hidden = !isCard;
    el.hud.classList.toggle('behind', isCard);
    el.hud.hidden = !(screen === 'match' || screen === 'pause' || screen === 'result' || ((screen === 'settings' || screen === 'howto') && G().inBout()));
    items = def.items();
    if (!isCard) return;
    el.title.textContent = screen === 'result' ? resultLine : def.title;
    el.body.textContent = def.body || '';
    el.body.hidden = !def.body;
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
    if (o.title != null) resultLine = o.title;
    el.root.dataset.screen = name;
    renderCard();
    SUMO.input.refresh(true, o.restoreId);
    const say = o.say != null ? o.say : name === 'result' ? resultLine : SCREENS[name].say;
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

  return {
    build, show, redraw, match,
    current: function () { return screen; },
    scannables: function () { return items; },
    scanContext: function () { return { key: 'sumo:' + screen, host: el.status }; },
  };
})();
