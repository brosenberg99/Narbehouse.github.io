/* Benny's Sumo Stars: the power meter (Power: Timed Press).
   Pure maths only. The page owns the clock and calls tick(); the meter never reads the time itself.

   The marker sweeps 0 -> 1 -> 0 by itself. One press of either switch stops it. The press counts from the moment
   the switch goes down, and the clock is frozen for as long as any switch is held, so a slow release costs nothing
   (the same rule as Food Court's Timed cooking). A poor stop is a weaker move, never a lost bout. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.SUMO = root.SUMO || {}).meter = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Milliseconds for one pass from end to end. Default is the slowest.
  const SPEEDS = { verySlow: 6000, slow: 4000, normal: 2500 };
  const SPEED_ORDER = ['verySlow', 'slow', 'normal'];
  const SPEED_LABELS = { verySlow: 'Very Slow', slow: 'Slow', normal: 'Normal' };

  // Marker position 0..1. Green is 40% of the bar; the centre band is the best stop.
  const ZONE = { green: [0.30, 0.70], perfect: [0.44, 0.56], near: 0.12 };

  // What Power: Automatic supplies. Timed Press can do a little better or a little worse than this.
  const AUTO_POWER = 1.0;
  const POWER = { perfect: 1.3, good: 1.15, near: 0.85, off: 0.7 };

  function clock() {
    return { elapsed: 0, frozen: false };
  }

  // Advance by dt ms unless frozen (a switch is down, or Pause / Settings / a card / lost focus).
  function tick(c, dt) {
    if (!c.frozen && dt > 0) c.elapsed += dt;
    return c;
  }

  function position(elapsed, speed) {
    const pass = SPEEDS[speed] || SPEEDS.verySlow;
    const phase = (elapsed % (2 * pass)) / pass;      // 0..2
    return phase <= 1 ? phase : 2 - phase;
  }

  function grade(pos) {
    const [g0, g1] = ZONE.green, [p0, p1] = ZONE.perfect;
    let name;
    if (pos >= p0 && pos <= p1) name = 'perfect';
    else if (pos >= g0 && pos <= g1) name = 'good';
    else if (pos >= g0 - ZONE.near && pos <= g1 + ZONE.near) name = 'near';
    else name = 'off';
    return { grade: name, power: POWER[name] };
  }

  // Seconds the marker spends inside green on each pass, for docs and tests.
  function greenSeconds(speed) {
    return (SPEEDS[speed] * (ZONE.green[1] - ZONE.green[0])) / 1000;
  }

  return { SPEEDS, SPEED_ORDER, SPEED_LABELS, ZONE, POWER, AUTO_POWER, clock, tick, position, grade, greenSeconds };
});
