/* Benny's Sumo Stars: switch input.

   CHOICES (every menu, and picking a move in a match) follow the Hub's shared choice-scan contract
   through NarbeChoiceScanAdapter:
     Space, tap       move the highlight forward, on release
     Space, hold      scan backwards, repeating at the player's scan speed
     Enter, release   choose what is highlighted
     Auto Scan        the highlight moves by itself; Enter chooses
   Pause is always a stop in the match scan. There is no hold-to-pause, so nothing here needs a hold.

   THE POWER METER (Power: Timed Press only) is the one mechanic. While it sweeps there is no scan list:
   the first press of EITHER switch stops it, on the press itself. The release of that press is swallowed,
   however late it comes, so a slow release never steps or chooses anything afterwards.
   THE RITUAL before a bout (the stomping) is skipped the same way: either switch, on the press, release swallowed.

   The shared scan manager filters switch bounce and too-quick repeats before any of this sees a key.
   When it swallows a press it sends narbe-input-cancelled, and every half-held state here is cleared.
   This file adds no debounce of its own. */
window.SUMO = window.SUMO || {};

SUMO.input = (function () {
  'use strict';
  const BACK_SCAN_HOLD = 3000;   // hold Space this long to scan backwards (Hub convention)

  let provider = function () { return []; };
  let items = [];
  let focused = null;
  let choice = null;

  let spaceHeld = false, enterHeld = false, braking = false, cancelSpaceRelease = false;
  let backTimer = null, backRepeat = null;
  const swallowUp = { Space: false, Enter: false };   // releases that belong to a meter press
  let previousAuto = false;
  let windowActive = true;

  function SM() { return window.NarbeScanManager; }
  function scanInterval() { try { return SM().getScanInterval() || 2000; } catch (e) { return 2000; } }
  const isEnter = function (code) { return code === 'Enter' || code === 'NumpadEnter'; };
  const isSwitchKey = function (code) { return code === 'Space' || isEnter(code); };
  const keyName = function (code) { return isEnter(code) ? 'Enter' : 'Space'; };

  // ---- the scan list ----------------------------------------------------------------------------

  function ensureChoice() {
    if (choice || !window.NarbeChoiceScanAdapter || !SM()) return choice;
    choice = window.NarbeChoiceScanAdapter.create({
      holdThreshold: BACK_SCAN_HOLD,
      stateHost: document.getElementById('sumo'),
      speak: function (text) { return SUMO.voice.speak(text); },
      onHighlight: function (item) {
        const previous = focused;
        focused = item ? item.source : null;
        paint();
        if (focused && previous !== focused) {
          SUMO.sound.blip();
          if (typeof focused.onFocus === 'function') focused.onFocus();
        }
        if (!item && document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      },
      onSelect: function (item) { if (item && item.source) run(item.source); },
    });
    return choice;
  }

  function toChoice(it) {
    return {
      id: it.id,
      label: function () { return typeof it.speak === 'function' ? it.speak() : it.speak; },
      element: it.el,
      labelElement: it.el,
      source: it,
    };
  }

  function syncChoice(fresh, restoreId) {
    const c = ensureChoice();
    if (!c) return;
    if (!items.length) {
      c.sync(null);
      if (focused) { focused = null; paint(); }
      return;
    }
    const context = SUMO.ui.scanContext();
    c.sync({ key: context.key, statusHost: context.host, items: items.map(toChoice) },
      { fresh: !!fresh, restoreId: restoreId || null });
    c.setInputHeld(spaceHeld || enterHeld);
  }

  function setProvider(fn) { provider = fn; }

  /* Re-read the scan list. A fresh list opens on the blank with nothing highlighted, unless
     `restoreId` names the choice to land on. A redraw (fresh = false) keeps the same choice by id. */
  function refresh(fresh, restoreId) {
    items = (provider() || []).filter(function (it) { return it && it.el && !it.disabled; });
    if (fresh) { focused = null; clearAll(); }
    wireClicks();
    syncChoice(fresh, restoreId);
    paint();
  }

  function wireClicks() {
    items.forEach(function (item) {
      if (item.el.dataset.sumoWired === '1') return;
      item.el.dataset.sumoWired = '1';
      item.el.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const current = items.find(function (it) { return it.el === item.el; });
        if (!current) return;
        if (choice) choice.align(current.id);
        run(current);
      });
    });
  }

  // Colour AND thickness AND a lift: never colour alone.
  function paint() {
    document.querySelectorAll('.sumo-focus').forEach(function (el) { el.classList.remove('sumo-focus'); });
    if (focused && focused.el) focused.el.classList.add('sumo-focus');
  }

  function run(item) {
    if (!item || typeof item.action !== 'function') return;
    SUMO.sound.choose();
    item.action(item);
  }

  function step(delta) { if (choice && choice.active) choice.step(delta); }
  function select() { if (choice && choice.active) choice.select(); }

  /* Speak a screen's arrival line through the scanner's own speech ticket, so Wait for Speech covers
     it. While Auto Scan is passing the blank park step, "park" is added so that label is not lost. */
  function announce(text) {
    if (choice && choice.active) {
      let park = false;
      try {
        const s = SM().getSettings();
        park = choice.getState().index < 0 && s.autoScan && s.parking !== 'off';
      } catch (e) { /* no scan manager */ }
      choice.announce(text + (park ? '. Park' : ''), { parkingLabel: park });
      return;
    }
    SUMO.voice.speak(text);
  }

  // ---- hold Space: scan backwards ---------------------------------------------------------------

  function startBackwardsScan() {
    step(-1);
    if (backRepeat) clearInterval(backRepeat);
    backRepeat = setInterval(function () { step(-1); }, scanInterval());
  }

  function clearSpaceState() {
    if (backTimer) { clearTimeout(backTimer); backTimer = null; }
    if (backRepeat) { clearInterval(backRepeat); backRepeat = null; }
    spaceHeld = false;
    cancelSpaceRelease = false;
  }

  // ---- presses ----------------------------------------------------------------------------------

  function switchDown(code) {
    if (SUMO.game.meterRunning()) {                 // the mechanic: any switch, on the press
      swallowUp[keyName(code)] = true;
      SUMO.game.meterPress();
      return;
    }
    if (SUMO.game.ritualRunning()) {                // the stomping before a bout: any switch skips it, on the press
      swallowUp[keyName(code)] = true;
      SUMO.game.skipRitual();
      return;
    }
    if (isEnter(code)) {
      enterHeld = true;
      if (choice) choice.setInputHeld(true);
      return;
    }
    if (spaceHeld) clearSpaceState();               // a fresh press while "held": the release was lost
    if (choice && choice.brakePress()) { braking = true; return; }
    spaceHeld = true;
    if (choice) choice.setInputHeld(true);
    backTimer = setTimeout(function () {
      backTimer = null;
      if (spaceHeld) startBackwardsScan();
    }, BACK_SCAN_HOLD);
  }

  function switchUp(code) {
    const name = keyName(code);
    if (swallowUp[name]) {                          // the release of a meter press does nothing
      swallowUp[name] = false;
      if (name === 'Enter') enterHeld = false; else clearSpaceState();
      if (choice) choice.setInputHeld(spaceHeld || enterHeld);
      return;
    }
    if (name === 'Enter') {
      const wasHeld = enterHeld;
      enterHeld = false;
      if (choice) choice.setInputHeld(spaceHeld);
      if (wasHeld) select();
      return;
    }
    if (braking) { braking = false; if (choice) choice.brakeRelease(); return; }
    const discard = cancelSpaceRelease, wasBack = backRepeat !== null, wasHeld = spaceHeld;
    clearSpaceState();
    if (choice) choice.setInputHeld(enterHeld);
    if (wasHeld && !wasBack && !discard) step(1);
  }

  function onKeyDown(e) {
    if (!windowActive || document.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && !e.repeat) { SUMO.game.pause(); return; }     // a helper's keyboard shortcut
    if (!isSwitchKey(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    switchDown(e.code);
  }

  function onKeyUp(e) {
    if (!isSwitchKey(e.code)) return;
    e.preventDefault();
    switchUp(e.code);
  }

  function onCancelled(e) {
    const code = e.detail && e.detail.code;
    if (!code) { clearAll(); return; }
    if (choice) choice.cancelInput();
    braking = false;
    swallowUp[keyName(code)] = false;
    if (isEnter(code)) enterHeld = false;
    if (code === 'Space') clearSpaceState();
  }

  // Half-held keys and timers never carry over to another screen, a blur, or a cancelled press.
  // Meter releases stay swallowed: that press really happened and its release may still arrive.
  function clearAll() {
    clearSpaceState();
    enterHeld = false;
    braking = false;
    if (choice) choice.cancelInput();
  }

  function init() {
    try { previousAuto = !!SM().getSettings().autoScan; } catch (e) { previousAuto = false; }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('narbe-input-cancelled', onCancelled);
    window.addEventListener('blur', function () {
      windowActive = false;
      swallowUp.Space = swallowUp.Enter = false;
      clearAll();
      SUMO.game.freeze(true);
    });
    window.addEventListener('focus', function () { windowActive = true; SUMO.game.freeze(false); });
    window.addEventListener('pagehide', clearAll);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { clearAll(); SUMO.game.freeze(true); } else SUMO.game.freeze(false);
    });
    if (SM() && SM().subscribe) {
      SM().subscribe(function (next) {
        if (next.autoScan !== previousAuto && spaceHeld) {
          if (backTimer) { clearTimeout(backTimer); backTimer = null; }
          if (backRepeat) { clearInterval(backRepeat); backRepeat = null; }
          cancelSpaceRelease = true;
        }
        previousAuto = next.autoScan;
        syncChoice(false);
      });
    }
  }

  return {
    init, setProvider, refresh, paint, announce,
    state: function () { return choice ? choice.getState() : null; },
  };
})();
