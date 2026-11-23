'use strict';
/* Benny's Sumo Stars - whole sessions played through the real page, headless, by switch presses.
 * (Harness after NARBE Space Explorer's tests/dom-smoke.cjs.)
 *
 * Loads index.html in jsdom (a Node DOM: no browser, no GPU) with the hub's real shared scanner, voice
 * manager and input guard, and the real three.js scene graph. Only speech, canvas 2D, media and the WebGL
 * renderer are faked. A driver presses Space and Enter (keydown / keyup, like a switch interface).
 *
 * Session 1, two switches:
 *   menu opens with nothing highlighted, Enter there does nothing > Play Match > pick opens blank > Mochi
 *   Mountain > a whole bout following the named answer (every exchange opens on the blank, four stops, at
 *   most 8 choices) > result > Play Again > scan to Pause > I Need Help > Settings from Pause: every row
 *   keeps the highlight, Reset Progress arms first and a scan away disarms it > Back lands on Settings
 *   > How to Play > Back > Main Menu > Settings from the menu > Back > Exit Game.
 * Session 2, one switch (Auto Scan, Enter only) with Power: Timed Press:
 *   a whole bout; each meter stop is a press held for a while, and its late release changes nothing.
 * Any script error fails the run.
 *
 * jsdom is not a hub dependency:  JSDOM=<dir>/node_modules/jsdom node tests/dom-smoke.cjs
 */
const path = require('path'), fs = require('fs'), assert = require('assert');
const jsdom = require(process.env.JSDOM || 'jsdom');
const { JSDOM, VirtualConsole } = jsdom;
const GAME = path.join(__dirname, '..');
const HUB = path.join(GAME, '..', '..', '..');
const ORIGIN = 'http://hub.local/';

/** A WebGLRenderer that draws nothing (jsdom has no WebGL). Appended to three.min.js as served. */
const FAKE_RENDERER = `
;(function () {
  function Fake(opts) { this.domElement = (opts && opts.canvas) || document.createElement('canvas'); this.renders = 0; }
  Fake.prototype.render = function (scene, camera) { this.renders++; scene.updateMatrixWorld(); camera.updateMatrixWorld(); };
  ['setPixelRatio', 'setSize', 'setClearColor', 'clear', 'dispose'].forEach(function (k) { Fake.prototype[k] = function () {}; });
  THREE.WebGLRenderer = Fake;
})();`;

class HubFiles extends jsdom.ResourceLoader {
  fetch(url) {
    if (!url.startsWith(ORIGIN)) return Promise.resolve(Buffer.from(''));
    const rel = decodeURIComponent(url.slice(ORIGIN.length).split('?')[0]);
    const p = new Promise((resolve, reject) => fs.readFile(path.join(HUB, rel), (err, buf) => {
      if (err) return reject(err);
      if (/BENNYSSUMOSTARS\/vendor\/three\.min\.js$/.test(rel)) buf = Buffer.concat([buf, Buffer.from(FAKE_RENDERER)]);
      resolve(buf);
    }));
    p.abort = () => {};
    return p;
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function fakeContext() {
  const target = { fillStyle: '#000' };
  return new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
}

function stub(w, errors) {
  // Node counts timers from its event loop's cached clock; pad longer timers so Auto Scan never stalls.
  const realSetTimeout = w.setTimeout.bind(w);
  w.setTimeout = function (fn, delay) {
    const args = Array.prototype.slice.call(arguments, 2);
    return realSetTimeout.apply(null, [fn, delay >= 200 ? delay + 60 : delay].concat(args));
  };
  w.addEventListener('error', e => errors.push('window error: ' + (e.error && e.error.stack || e.message)));
  w.addEventListener('unhandledrejection', e => errors.push('unhandled rejection: ' + (e.reason && e.reason.stack || e.reason)));
  const voices = [{ name: 'Fake English', lang: 'en-US', default: true }];
  let current = null;
  w.spoken = [];
  w.SpeechSynthesisUtterance = function (text) { this.text = text; };
  w.speechSynthesis = {
    speaking: false, pending: false,
    getVoices: () => voices,
    speak(u) {
      this.speaking = true; current = u; w.spoken.push(u.text);
      setTimeout(() => { if (current !== u) return; u.onstart && u.onstart(); }, 2);
      setTimeout(() => { if (current !== u) return; current = null; this.speaking = false; u.onend && u.onend(); }, 4 + String(u.text).length);
    },
    cancel() { const u = current; current = null; this.speaking = false; if (u && u.onerror) u.onerror({ error: 'interrupted' }); },
    addEventListener() {}, removeEventListener() {},
  };
  w.isSecureContext = false;      // read by the hub's communication speaker; jsdom has no such global
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
  w.HTMLMediaElement.prototype.play = function () { return Promise.resolve(); };
  w.HTMLMediaElement.prototype.pause = function () {};
  w.HTMLMediaElement.prototype.load = function () {};
  w.HTMLCanvasElement.prototype.getContext = function () { const c = fakeContext(); c.canvas = this; return c; };
}

async function open(scan, settings) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented|Could not load link/.test(e.message)) errors.push('jsdom: ' + e.message); });
  vc.on('error', (...a) => errors.push('console.error: ' + a.map(String).join(' ')));
  const dom = new JSDOM(fs.readFileSync(path.join(GAME, 'index.html'), 'utf8'), {
    url: ORIGIN + 'apps/games/BENNYSSUMOSTARS/index.html', runScripts: 'dangerously', resources: new HubFiles(),
    pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.localStorage.setItem('narbe-scan-settings', JSON.stringify(Object.assign({ autoScan: false, scanSpeedIndex: 0, inputSensitivityIndex: 0 }, scan)));
      if (settings) w.localStorage.setItem('sumostars:settings:v1', JSON.stringify(settings));
      stub(w, errors);
    },
  });
  const w = dom.window;
  for (let i = 0; i < 100 && !(w.SUMO && w.SUMO.game && w.SUMO.ui && w.document.querySelector('.card-btn')); i++) await sleep(50);
  assert.ok(w.SUMO && w.SUMO.game, 'the game loaded');
  w.SUMO.game.setPace(0);

  const S = w.SUMO;
  const ev = (type, code) => w.document.dispatchEvent(new w.KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : 'Enter', bubbles: true, cancelable: true }));
  const t = {
    w, S, errors, ev,
    press: async (code, hold) => { ev('keydown', code); await sleep(hold || 15); ev('keyup', code); await sleep(75); },
    space: () => t.press('Space'),
    enter: () => t.press('Enter'),
    id: () => { const s = S.input.state(); return s && s.active && s.index >= 0 ? s.id : null; },
    focusText: () => { const f = w.document.querySelector('.sumo-focus'); return f ? f.textContent : null; },
    // Step (two switches) until the highlight is on `id`. Fails if it is not in this screen's loop.
    to: async (id) => {
      for (let i = 0; i < 30; i++) { if (t.id() === id) return; await t.space(); }
      assert.fail('could not scan to ' + id + ' on ' + S.ui.current());
    },
    until: async (fn, what, ms) => {
      const end = Date.now() + (ms || 8000);
      while (Date.now() < end) { if (fn()) return; await sleep(20); }
      assert.fail('timed out waiting for ' + what + ' (phase ' + S.game.phase() + ', screen ' + S.ui.current() + ', highlight ' + t.id() + ')' +
        (errors.length ? ' | script errors: ' + errors.join(' | ') : '') + ' | last spoken: ' + JSON.stringify(w.spoken.slice(-4)));
    },
    close: () => w.close(),
  };
  return t;
}

// The highlight, when there is one, must be a choice on the screen being shown.
function sane(t) {
  const f = t.w.document.querySelectorAll('.sumo-focus');
  assert.ok(f.length <= 1, 'one highlight at most');
  if (f.length) assert.ok(!f[0].disabled && f[0].offsetParent !== undefined, 'the highlight is on a live choice');
}

async function twoSwitches() {
  const t = await open({ autoScan: false });
  const { S, w } = t;
  const q = sel => w.document.querySelector(sel);

  // Menu: opens blank; Enter there is inert.
  assert.equal(S.ui.current(), 'menu');
  assert.equal(t.id(), null, 'menu opens with nothing highlighted');
  await t.enter();
  assert.equal(S.ui.current(), 'menu', 'Enter on the blank does nothing');
  await t.space();
  assert.equal(t.id(), 'menu:play');
  await t.enter();
  assert.equal(S.ui.current(), 'pick');
  assert.equal(t.id(), null, 'pick opens blank');
  await t.to('pick:mochi');
  await t.enter();

  // A whole bout, answering the named move.
  let choices = 0;
  for (;;) {
    await t.until(() => S.game.phase() === 'choose' || S.game.phase() === 'over', 'the next exchange');
    if (S.game.phase() === 'over') break;
    assert.equal(t.id(), null, 'every exchange opens on the blank');
    assert.equal(S.ui.scannables().length, 4, 'Push, Throw, Side-step, Pause');
    assert.ok(q('.hud-caption').textContent.includes('Mochi Mountain'), 'the tell is on screen');
    const tellLine = q('.hud-caption').textContent;
    await t.until(() => w.spoken.includes(tellLine), 'the tell to be spoken', 3000);   // speech starts 50 ms after it is asked for
    const hinted = q('.move-btn.hinted .move-name').textContent;
    const move = { Push: 'push', Throw: 'throw', 'Side-step': 'side' }[hinted];
    await t.to('move:' + move);
    sane(t);
    await t.enter();
    choices += 1;
    assert.ok(choices <= 8, 'a bout is at most 8 choices');
    assert.notEqual(S.game.phase(), 'choose', 'the pick was taken');
  }
  assert.equal(S.ui.current(), 'result');
  assert.match(q('.card-title').textContent, /^You win! .+, \w+\.$/);
  assert.equal(t.id(), null, 'result opens blank');
  await t.until(() => w.spoken.some(s => /You win!/.test(s)), 'the result to be spoken', 3000);
  assert.ok(w.spoken.some(s => /would work\./.test(s)), 'Gentle names a good answer aloud');

  // Play Again, then Pause by scanning to it.
  await t.to('result:again');
  await t.enter();
  await t.until(() => S.game.phase() === 'choose', 'the rematch');
  const captionBefore = q('.hud-caption').textContent;
  await t.to('move:pause');
  await t.enter();
  assert.equal(S.ui.current(), 'pause');
  assert.equal(t.id(), null);

  await t.to('pause:need');
  await t.enter();
  await t.until(() => w.spoken.some(s => /I need help, please!/.test(s)), 'Help to speak', 3000);
  assert.equal(S.ui.current(), 'pause', 'Help leaves the pause menu open');

  // Settings from Pause: every row acts in place and keeps the highlight.
  await t.to('pause:settings');
  await t.enter();
  assert.equal(S.ui.current(), 'settings');
  assert.equal(t.id(), null);
  assert.ok(q('[data-id="set:meter"]').disabled, 'Meter Speed is shown but off while Power is Automatic');
  const order = ['set:tts', 'set:voice', 'set:power', 'set:opp', 'set:auto', 'set:speed', 'set:sound', 'set:reset', 'set:back'];
  for (const id of order) { await t.space(); assert.equal(t.id(), id, 'settings order, skipping the disabled row'); }
  await t.to('set:power');
  await t.enter();
  assert.equal(t.id(), 'set:power', 'the highlight stays on the row that changed');
  assert.match(t.focusText(), /Timed Press/);
  assert.ok(!q('[data-id="set:meter"]').disabled);
  await t.space();
  assert.equal(t.id(), 'set:meter', 'Meter Speed joins the scan once it applies');
  await t.enter();
  assert.match(t.focusText(), /Meter Speed: Slow/);
  await t.to('set:power');
  await t.enter();                                       // back to Automatic
  for (const id of ['set:tts', 'set:tts', 'set:sound', 'set:sound', 'set:opp', 'set:opp', 'set:opp']) {
    await t.to(id); await t.enter(); assert.equal(t.id(), id);
  }
  assert.match(q('[data-id="set:opp"]').textContent, /Gentle/);

  // Reset Progress: arms first; scanning away disarms.
  await t.to('set:reset');
  await t.enter();
  assert.match(t.focusText(), /Choose again/);
  await t.space();
  assert.match(q('[data-id="set:reset"]').textContent, /^Reset Progress$/, 'moving on disarms Reset');
  assert.equal(S.save.record('mochi').wins, 1, 'nothing was erased');

  await t.to('set:back');
  await t.enter();
  assert.equal(S.ui.current(), 'pause');
  assert.equal(t.id(), 'pause:settings', 'Back lands on Settings');
  await t.to('pause:howto');
  await t.enter();
  assert.equal(S.ui.current(), 'howto');
  await t.to('howto:back');
  await t.enter();
  assert.equal(t.id(), 'pause:howto');

  // Continue returns to the same exchange, on the blank.
  await t.to('pause:continue');
  await t.enter();
  assert.equal(S.game.phase(), 'choose');
  assert.equal(t.id(), null);
  assert.equal(q('.hud-caption').textContent, captionBefore, 'the same exchange is waiting');

  // Hold Space: scan backwards (the hold threshold is 3 s).
  await t.space();
  assert.equal(t.id(), 'move:push');
  await t.press('Space', 3200);
  assert.equal(t.id(), null, 'a held Space stepped backwards, to the blank');

  // Out through Pause > Main Menu > Exit Game.
  await t.to('move:pause'); await t.enter();
  await t.to('pause:menu'); await t.enter();
  assert.equal(S.ui.current(), 'menu');
  assert.equal(S.game.inBout(), false);
  await t.to('menu:settings'); await t.enter();
  await t.to('set:back'); await t.enter();
  assert.equal(t.id(), 'menu:settings');
  await t.to('menu:exit'); await t.enter();
  await t.until(() => w.spoken.includes('Goodbye.'), 'Exit Game to say goodbye', 3000);

  assert.deepEqual(t.errors, [], 'no script errors');
  t.close();
  return { choices };
}

async function oneSwitchTimed() {
  const t = await open({ autoScan: true, scanSpeedIndex: 0 }, { power: 'timed', meterSpeed: 'normal', opponents: 'even', sound: true });
  const { S, w } = t;
  const q = sel => w.document.querySelector(sel);
  S.game.setFriendly(false);

  // Auto Scan walks the menu by itself; Enter chooses.
  assert.equal(t.id(), null);
  await t.until(() => t.id() === 'menu:play', 'Auto Scan to reach Play Match', 4000);
  await t.enter();
  await t.until(() => t.id() === 'pick:crane', 'Auto Scan to reach Windy Crane', 6000);
  await t.enter();

  let choices = 0, stops = 0;
  for (;;) {
    await t.until(() => ['choose', 'over'].includes(S.game.phase()), 'the next exchange', 15000);
    if (S.game.phase() === 'over') break;
    assert.equal(t.id(), null, 'every exchange opens on the blank');
    const want = 'move:' + S.bout.ANSWER[S.game.state().tell.move];        // believe the tell
    await t.until(() => t.id() === want, 'Auto Scan to reach ' + want, 8000);
    await t.enter();
    choices += 1;
    assert.equal(S.game.phase(), 'meter', 'Timed Press: the meter follows the pick');
    assert.equal(S.ui.scannables().length, 0, 'no scan list while the meter sweeps');
    assert.ok(!q('.hud-meter').hidden);
    await sleep(120);
    // Stop it with a press that is held on: it counts at the press, and the late release does nothing.
    t.ev('keydown', 'Enter');
    await sleep(10);
    assert.equal(S.game.phase(), 'resolve', 'the meter stopped on the press itself');
    stops += 1;
    await t.until(() => ['choose', 'over'].includes(S.game.phase()), 'the move to play out', 15000);
    const screen = S.ui.current(), at = t.id();
    t.ev('keyup', 'Enter');
    await sleep(40);
    assert.equal(S.ui.current(), screen, 'the late release chose nothing');
    assert.equal(S.game.phase() === 'over' ? 'over' : 'choose', S.game.phase());
    if (S.game.phase() === 'choose') assert.ok(t.id() === at || t.id() !== null || at === null, 'and did not disturb the scan');
    assert.ok(choices <= 8, 'a bout is at most 8 choices');
  }
  assert.equal(S.ui.current(), 'result');
  assert.match(q('.card-title').textContent, /(You win!|Windy Crane wins this one\.) .+\.$/);
  const r = S.save.record('crane');
  assert.equal(r.wins + r.losses, 1, 'the result was saved');

  assert.deepEqual(t.errors, [], 'no script errors');
  t.close();
  return { choices, stops };
}

(async function () {
  const a = await twoSwitches();
  console.log('ok  two switches: menu > bout (' + a.choices + ' choices) > pause > settings > help > exit');
  const b = await oneSwitchTimed();
  console.log('ok  one switch, Timed Press: bout of ' + b.choices + ' choices, ' + b.stops + ' meter stops');
  process.exit(0);
})().catch(e => { console.error('FAILED', e && e.stack || e); process.exit(1); });
