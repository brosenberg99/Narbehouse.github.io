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
 * Session 3, two switches: a whole tournament (training then a match each day, Pick Another, Pause inside a
 *   training round (no Restart), Skip Training, leaving mid-bout and reloading the page (the bout carries on from
 *   the save), prize money, the end card, promotion).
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

async function open(scan, settings, store) {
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
      for (const k of Object.keys(store || {})) w.localStorage.setItem(k, store[k]);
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
  assert.equal(t.id(), 'menu:tour');
  await t.to('menu:free');
  await t.enter();
  assert.equal(S.ui.current(), 'free');
  await t.to('free:match');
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
  assert.ok(!q('[data-id="set:meter"]').disabled, 'Meter Speed stays on with Power: Automatic (the Chanko bowl uses it)');
  assert.match(q('[data-id="set:meter"]').textContent, /Chanko bowl/);
  const order = ['set:tts', 'set:voice', 'set:power', 'set:meter', 'set:opp', 'set:auto', 'set:speed', 'set:sound', 'set:reset', 'set:back'];
  for (const id of order) { await t.space(); assert.equal(t.id(), id, 'settings order'); }
  await t.to('set:power');
  await t.enter();
  assert.equal(t.id(), 'set:power', 'the highlight stays on the row that changed');
  assert.match(t.focusText(), /Timed Press/);
  assert.ok(!q('[data-id="set:meter"]').disabled);
  await t.space();
  assert.equal(t.id(), 'set:meter', 'Meter Speed follows Power');
  assert.match(t.focusText(), /power meter and the Chanko bowl/);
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
  await t.until(() => t.id() === 'menu:free', 'Auto Scan to reach Free Play', 6000);
  await t.enter();
  await t.until(() => t.id() === 'free:match', 'Auto Scan to reach Match', 4000);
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

  // Free Play Smash It with Timed Press: the meter follows each strike; Free Play pays nothing.
  const money = S.save.wrestler().money;
  await t.until(() => t.id() === 'result:menu', 'Auto Scan to reach Main Menu', 6000);
  await t.enter();
  await t.until(() => t.id() === 'menu:free', 'Auto Scan to reach Free Play', 6000);
  await t.enter();
  await t.until(() => t.id() === 'free:train', 'Auto Scan to reach Training', 6000);
  await t.enter();
  await t.until(() => t.id() === 'tpick:smash', 'Auto Scan to reach Smash It', 6000);
  await t.enter();
  assert.equal(S.ui.current(), 'trainIntro');
  await t.until(() => t.id() === 'tintro:start', 'Auto Scan to reach Start', 6000);
  await t.enter();
  let strikes = 0;
  for (;;) {
    await t.until(() => ['tchoose', 'tover'].includes(S.game.phase()), 'the next object', 15000);
    if (S.game.phase() === 'tover') break;
    assert.equal(t.id(), null, 'every round opens on the blank');
    await t.until(() => t.id() === 'train:palm', 'Auto Scan to reach Palm', 8000);
    await t.enter();
    assert.equal(S.game.phase(), 'meter', 'the meter follows a strike');
    await sleep(100);
    t.ev('keydown', 'Space');
    await sleep(10);
    assert.equal(S.game.phase(), 'tresolve', 'Space stops the meter too');
    t.ev('keyup', 'Space');
    strikes += 1;
    assert.ok(strikes <= 3);
  }
  assert.equal(S.ui.current(), 'trainResult');
  assert.match(q('.card-body').textContent, /no prizes/);
  assert.equal(S.save.wrestler().money, money, 'Free Play pays nothing');

  assert.deepEqual(t.errors, [], 'no script errors');
  t.close();
  return { choices, stops, strikes };
}

// A whole tournament by two switches: training then a match each day, prize money, the end card. Pause works inside a
// training round, the tournament is saved as it goes (a reload continues it), and the rank goes up on a winning record.
async function tournament() {
  let t = await open({ autoScan: false });
  let S = t.S;
  const q = sel => t.w.document.querySelector(sel);
  await t.space();
  assert.equal(t.id(), 'menu:tour');
  assert.match(t.focusText(), /Start Tournament/);
  await t.enter();
  assert.equal(S.ui.current(), 'tour');
  assert.equal(t.id(), null, 'the day card opens blank');

  let trainedPicks = 0;
  for (let day = 1; day <= 5; day++) {
    assert.match(q('.card-title').textContent, new RegExp('Day ' + day + ' of 5'));
    const offer = S.career.today(S.save.wrestler()).offer;
    if (day === 4) {                                         // Skip Training: straight to the match, no boost
      await t.to('tour:skip'); await t.enter();
      assert.ok(S.career.today(S.save.wrestler()).skipped);
      assert.equal(S.game.activity(), 'match');
    } else if (day === 2) {                                         // Pick Another: the other game
      await t.to('tour:other'); await t.enter();
      assert.equal(S.ui.current(), 'trainPick');
      await t.to('tpick:' + (offer === 'chanko' ? 'smash' : 'chanko')); await t.enter();
    } else {
      await t.to('tour:train'); await t.enter();
    }
    if (day !== 4) {
    assert.equal(S.ui.current(), 'trainIntro');
    await t.to('tintro:start'); await t.enter();
    let paused = false;
    for (;;) {
      await t.until(() => ['tchoose', 'rim', 'tover'].includes(S.game.phase()), 'the next training round', 15000);
      if (S.game.phase() === 'tover') break;
      if (S.game.phase() === 'rim') {                        // Chanko Feast's bowl: bite on the spots
        const ts = S.game.trainState();
        assert.ok(!q('.train-bowl').hidden, 'the bowl is shown');
        assert.equal(S.ui.scannables().length, 0, 'nothing to scan while the marker circles');
        const ate = ts.ate;
        if (ts.bowl >= 2) {                                  // bowl 2: one bite, then a miss ends the feast
          if (ate === 1) {
            await t.until(() => q('.train-bowl.on-spot'), 'the marker to reach a sweet spot', 15000);
            await t.space();
            assert.equal(S.game.trainState().ate, 2, 'a bite on a sweet spot eats it');
          }
          await t.until(() => S.game.phase() === 'rim' && !q('.train-bowl.on-spot') && S.game.trainState().ate === 2 &&
            q('.bowl-ball').getAttribute('cy') !== '22.00', 'the marker to be on bare rim', 15000);
          await t.space();
          assert.ok(S.game.trainState().missed, 'a bite on bare rim ends the feast');
          trainedPicks += 1;
          continue;
        }
        await t.until(() => q('.train-bowl.on-spot'), 'the marker to reach a sweet spot', 15000);
        await t.space();
        assert.equal(S.game.trainState().ate, ate + 1, 'a bite on a sweet spot eats it');
        trainedPicks += 1;
        continue;
      }
      assert.equal(t.id(), null, 'every training round opens on the blank');
      const ids = S.ui.scannables().map(i => i.id);
      assert.equal(ids[ids.length - 1], 'train:pause', 'Pause is the last stop');
      assert.ok(ids.length <= 5, 'at most four choices and Pause');
      if (!paused) {                                         // Pause inside a round, then Continue to the same round
        paused = true;
        const before = q('.hud-caption').textContent;
        await t.to('train:pause'); await t.enter();
        assert.equal(S.ui.current(), 'pause');
        assert.equal(q('[data-id="pause:restart"]'), null, 'no Restart in a tournament');
        await t.to('pause:continue'); await t.enter();
        assert.equal(S.game.phase(), 'tchoose');                // (Chanko: the Next Bowl choice)
        assert.equal(q('.hud-caption').textContent, before, 'the same round is waiting');
      }
      let want;
      if (S.game.trainGame().id === 'chanko') want = 'train:next';
      else want = 'train:' + q('.train-choices .hinted').dataset.choice;
      await t.to(want); await t.enter();
      trainedPicks += 1;
    }
    assert.equal(S.ui.current(), 'trainResult');
    assert.match(q('.card-body').textContent, /Prize envelope: \d+ coins?/);
    assert.ok(S.career.today(S.save.wrestler()).trained, 'today is trained');

    await t.to('tres:match'); await t.enter();
    }
    let left = false;
    for (;;) {
      await t.until(() => ['choose', 'over'].includes(S.game.phase()), 'the next exchange', 15000);
      if (S.game.phase() === 'over') break;
      if (day === 3 && !left && S.game.state().n >= 2) {     // leave mid-bout, reload the page, and carry on
        left = true;
        const n = S.game.state().n, pos = S.game.state().pos;
        await t.to('move:pause'); await t.enter();
        assert.equal(q('[data-id="pause:restart"]'), null, 'no Restart Match in a tournament');
        await t.to('pause:menu'); await t.enter();
        const saved = t.w.localStorage.getItem('sumostars:v1');
        t.close();
        t = await open({ autoScan: false }, null, { 'sumostars:v1': saved });
        S = t.S;
        await t.space();
        assert.match(t.focusText(), /Continue Tournament/);
        assert.match(t.focusText(), /Day 3 of 5/);
        await t.enter();
        await t.until(() => S.game.phase() === 'choose', 'the resumed bout', 15000);
        assert.equal(S.game.state().n, n, 'the same exchange, not a new bout');
        assert.equal(S.game.state().pos, pos, 'the same ring position');
        continue;
      }
      const hinted = q('.move-btn.hinted .move-name').textContent;
      await t.to('move:' + { Push: 'push', Throw: 'throw', 'Side-step': 'side' }[hinted]); await t.enter();
    }
    assert.equal(S.ui.current(), 'result');
    assert.match(q('.card-body').textContent, /Prize envelope: 50 coins/, 'a win pays its envelope');
    if (day === 3) assert.ok(left, 'the mid-bout reload was exercised');

    await t.to('result:next');
    assert.match(t.focusText(), day === 5 ? /Finish Tournament/ : /Next Day/);
    await t.enter();
  }
  assert.equal(S.ui.current(), 'tourEnd');
  assert.match(q('.card-title').textContent, /perfect tournament/);
  assert.match(q('.card-body').textContent, /Promoted to Third Division/);
  const wr = S.save.wrestler();
  assert.equal(wr.tour, null);
  assert.equal(wr.rank, 2);
  assert.ok(wr.money >= 5 * 50 + 50 + 5 * 10 + 100, 'five wins, the finishing envelope and the perfect bonus: ' + wr.money);
  await t.to('tend:menu'); await t.enter();
  assert.match(q('.card-body').textContent, /Third Division/);
  assert.deepEqual(t.errors, [], 'no script errors');
  t.close();
  return { money: wr.money, trainedPicks };
}

(async function () {
  const a = await twoSwitches();
  console.log('ok  two switches: menu > bout (' + a.choices + ' choices) > pause > settings > help > exit');
  const b = await oneSwitchTimed();
  console.log('ok  one switch, Timed Press: bout of ' + b.choices + ' choices, ' + b.stops + ' meter stops; Smash It, ' + b.strikes + ' meter strikes');
  const c = await tournament();
  console.log('ok  tournament: 5 days, ' + c.trainedPicks + ' training picks, a skip, a mid-bout reload, ' + c.money + ' coins, promoted');
  process.exit(0);
})().catch(e => { console.error('FAILED', e && e.stack || e); process.exit(1); });
