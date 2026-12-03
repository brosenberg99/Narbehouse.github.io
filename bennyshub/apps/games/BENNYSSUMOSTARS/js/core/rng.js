/* Benny's Sumo Stars: seeded random numbers.
   Rules never call Math.random. Anything that needs luck carries a `seed` number and passes itself to roll(),
   which advances the seed in place. Same seed, same bout - so tests and replays are exact. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.SUMO = root.SUMO || {}).rng = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // mulberry32. `holder` is any object with an integer `seed`.
  function roll(holder) {
    let t = (holder.seed = (holder.seed + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  // Pick a key from { key: weight }. Keys are read in their written order.
  function weighted(holder, weights) {
    const keys = Object.keys(weights);
    let total = 0;
    for (const k of keys) total += Math.max(0, weights[k]);
    let r = roll(holder) * total;
    for (const k of keys) {
      r -= Math.max(0, weights[k]);
      if (r < 0) return k;
    }
    return keys[keys.length - 1];
  }

  function pick(holder, list) {
    return list[Math.floor(roll(holder) * list.length)];
  }

  // Shuffle a list in place (Fisher-Yates) and return it.
  function shuffle(holder, list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(roll(holder) * (i + 1));
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  // A seed for a new bout when nobody supplies one (the page does; rules and tests never do).
  function fresh() {
    return (Date.now() ^ (Math.random() * 0x7fffffff)) | 0;
  }

  return { roll, weighted, pick, shuffle, fresh };
});
