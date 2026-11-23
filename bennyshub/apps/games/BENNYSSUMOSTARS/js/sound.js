/* Benny's Sumo Stars: sound effects and speech helpers.
   Sound goes through the Hub's SafeAudio only (no AudioContext). The greybox uses SafeAudio's built-in
   synthesised sounds, preloaded with NO url so nothing can 404 and shadow them. */
window.SUMO = window.SUMO || {};

SUMO.sound = (function () {
  'use strict';
  const NAMES = ['hover', 'select', 'score', 'bank', 'win', 'lose'];

  function init() {
    if (!window.SafeAudio) return;
    NAMES.forEach(function (n) { try { SafeAudio.preload(n); } catch (e) { /* no sound */ } });
  }
  function play(name, volume) {
    if (!window.SafeAudio || !SUMO.settings.get('sound')) return;
    try { SafeAudio.play(name, volume == null ? 0.6 : volume); } catch (e) { /* no sound */ }
  }
  return {
    init,
    blip: function () { play('hover', 0.35); },
    choose: function () { play('select', 0.6); },
    hit: function () { play('bank', 0.7); },
    good: function () { play('score', 0.6); },
    win: function () { play('win', 0.8); },
    lose: function () { play('lose', 0.6); },
  };
})();

SUMO.voice = (function () {
  'use strict';
  const done = { started: Promise.resolve(), finished: Promise.resolve(), cancel: function () {} };

  // Returns the Hub's speech ticket: { started, finished, cancel }.
  function speak(text) {
    try {
      if (window.NarbeVoiceManager && text) return window.NarbeVoiceManager.speak(String(text)) || done;
    } catch (e) { /* speech is never allowed to stop the game */ }
    return done;
  }

  // Speak and wait for the line to end, but never longer than `cap` ms. Input is never blocked by this.
  function say(text, cap) {
    const ticket = speak(text);
    const limit = new Promise(function (resolve) { setTimeout(resolve, cap || 6000); });
    return Promise.race([Promise.resolve(ticket.finished).catch(function () {}), limit]);
  }

  function enabled() {
    try { return !!window.NarbeVoiceManager.getSettings().ttsEnabled; } catch (e) { return false; }
  }

  return { speak, say, enabled };
})();
