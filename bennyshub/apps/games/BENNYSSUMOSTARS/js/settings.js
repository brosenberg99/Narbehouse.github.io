/* Benny's Sumo Stars: the game's own settings and saved progress.
   Scan, speech and voice settings are the Hub's and live in the shared managers, never here. */
window.SUMO = window.SUMO || {};

SUMO.settings = (function () {
  'use strict';
  const KEY = 'sumostars:settings:v1';
  const DEFAULTS = { power: 'auto', meterSpeed: 'verySlow', opponents: 'gentle', sound: true };
  const CHOICES = {
    power: ['auto', 'timed'],
    meterSpeed: SUMO.meter.SPEED_ORDER,
    opponents: SUMO.bout.DIFFICULTY_ORDER,
    sound: [true, false],
  };
  let values = load();

  function load() {
    const out = Object.assign({}, DEFAULTS);
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
      for (const k of Object.keys(DEFAULTS)) if (CHOICES[k].indexOf(saved[k]) >= 0) out[k] = saved[k];
    } catch (e) { /* private window or blocked storage: play with the defaults */ }
    return out;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { /* not saved */ } }

  function get(key) { return values[key]; }
  function cycle(key) {
    const list = CHOICES[key];
    values[key] = list[(list.indexOf(values[key]) + 1) % list.length];
    save();
    return values[key];
  }
  function reset() { values = Object.assign({}, DEFAULTS); save(); }

  return { get, cycle, reset, DEFAULTS };
})();

SUMO.save = (function () {
  'use strict';
  const KEY = 'sumostars:v1';
  const C = SUMO.career;
  let data = load();

  // `wrestlers` is a list from the start, so a stable of several is a data change later, not a new format.
  // Each wrestler carries their own money, rank, outfit and running tournament (js/core/career.js).
  function blank() {
    return { v: 1, active: 0, wrestlers: [C.newWrestler('You')], record: {} };
  }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (saved && saved.v === 1 && Array.isArray(saved.wrestlers) && saved.wrestlers.length) {
        const out = Object.assign(blank(), saved);
        out.wrestlers = saved.wrestlers.map(C.upgrade);
        if (!(out.active >= 0 && out.active < out.wrestlers.length)) out.active = 0;
        if (!out.record || typeof out.record !== 'object') out.record = {};
        return out;
      }
    } catch (e) { /* fall through to a blank save */ }
    return blank();
  }
  function write() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* not saved */ } }

  function result(opponentId, won) {
    const r = data.record[opponentId] || (data.record[opponentId] = { wins: 0, losses: 0 });
    if (won) r.wins += 1; else r.losses += 1;
    write();
  }
  function record(opponentId) { return data.record[opponentId] || { wins: 0, losses: 0 }; }
  function reset() { data = blank(); write(); }

  // The active wrestler. Change it through the career rules, then call write().
  function wrestler() { return data.wrestlers[data.active]; }

  return { result, record, reset, wrestler, write };
})();
