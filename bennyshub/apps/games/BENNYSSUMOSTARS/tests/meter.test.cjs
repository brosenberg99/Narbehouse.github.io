'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const meter = require(path.join(__dirname, '..', 'js', 'core', 'meter.js'));

test('the marker sweeps there and back', () => {
  const pass = meter.SPEEDS.verySlow;
  assert.equal(meter.position(0, 'verySlow'), 0);
  assert.equal(meter.position(pass / 2, 'verySlow'), 0.5);
  assert.equal(meter.position(pass, 'verySlow'), 1);
  assert.equal(meter.position(pass * 1.5, 'verySlow'), 0.5);
  assert.equal(meter.position(pass * 2, 'verySlow'), 0);
  assert.equal(meter.position(100, 'nonsense'), meter.position(100, 'verySlow'), 'unknown speed falls back to the slowest');
});

test('the default speed is the slowest, and green is a wide window', () => {
  assert.equal(meter.SPEED_ORDER[0], 'verySlow');
  assert.ok(meter.greenSeconds('verySlow') >= 2.4, 'at least 2.4 s in green per pass at Very Slow');
  assert.ok(meter.greenSeconds('normal') > 0.999, 'and a full second even at Normal');
  assert.ok(meter.ZONE.green[1] - meter.ZONE.green[0] > 0.399);
});

test('grades: centre is best, green is good, outside is weaker but still a move', () => {
  assert.equal(meter.grade(0.5).grade, 'perfect');
  assert.equal(meter.grade(0.35).grade, 'good');
  assert.equal(meter.grade(0.65).grade, 'good');
  assert.equal(meter.grade(0.22).grade, 'near');
  assert.equal(meter.grade(0.05).grade, 'off');
  assert.equal(meter.grade(1).grade, 'off');
  assert.ok(meter.POWER.perfect > meter.POWER.good && meter.POWER.good > meter.AUTO_POWER);
  assert.ok(meter.POWER.near < meter.AUTO_POWER && meter.POWER.off >= 0.7, 'the worst stop still has 70% power');
});

test('the clock stands still while a switch is held', () => {
  const c = meter.clock();
  meter.tick(c, 500);
  c.frozen = true;                 // switch goes down: the press counts from here
  const at = meter.position(c.elapsed, 'verySlow');
  meter.tick(c, 4000);             // a four second hold
  assert.equal(meter.position(c.elapsed, 'verySlow'), at);
  c.frozen = false;
  meter.tick(c, 100);
  assert.equal(c.elapsed, 600);
});
