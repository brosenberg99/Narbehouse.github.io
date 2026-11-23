/* Benny's Sumo Stars: the ring and the wrestlers (greybox).
   Everything the player sees in 3D. The game tells the world what happened; the world shows it and
   resolves a promise when the showing is done. If WebGL is missing (a test page, an old device) every
   call still works and resolves at once, so the game is playable from its text and speech alone.

   The wrestlers here are greybox figures. The real characters (M2) replace makeWrestler() and keep
   its interface: { group, setPose(name), tip, out, update(dt) }. */
window.SUMO = window.SUMO || {};

SUMO.world = (function () {
  'use strict';
  const T = window.THREE;
  const STEP = 0.68;          // metres per step of ring position
  const GAP = 0.9;            // each wrestler stands this far from the clash point: leaning in, the bellies meet
  const RING = 4.3;           // rope radius

  // Greybox colours. Skin tones vary; the belt colour is each wrestler's badge.
  const LOOKS = {
    you:     { skin: 0xf2c9a0, belt: 0x1f6fd1 },
    mochi:   { skin: 0xf6dcc0, belt: 0xd9534f },
    crane:   { skin: 0xd8a877, belt: 0x2e9e6b },
    drum:    { skin: 0xb9824f, belt: 0x8e44ad },
    kettle:  { skin: 0xe8b98a, belt: 0x444b57 },
    tsunami: { skin: 0xc9955f, belt: 0xe0a100 },
  };

  let ok = false, renderer, scene, camera, ramp, host;
  let you = null, opp = null;
  let shownPos = 0;                 // ring position as drawn (slides between rule positions)
  let locked = 0, lockWant = 0;     // 0 = apart, 1 = locked in a grapple (eased)
  const tweens = [];
  let last = 0, clockT = 0;

  // ---- building ---------------------------------------------------------------------------------

  function toon(color) {
    return new T.MeshToonMaterial({ color, gradientMap: ramp });
  }

  function makeRamp() {
    const c = document.createElement('canvas');
    c.width = 3; c.height = 1;
    const g = c.getContext('2d');
    ['#8a8a8a', '#cfcfcf', '#ffffff'].forEach(function (col, i) { g.fillStyle = col; g.fillRect(i, 0, 1, 1); });
    const tex = new T.CanvasTexture(c);
    tex.minFilter = tex.magFilter = T.NearestFilter;
    return tex;
  }

  // A greybox wrestler, built facing +x with feet at y = 0.
  function makeWrestler(look) {
    const group = new T.Group();          // placed on the ring by the world
    const body = new T.Group();           // leans, squats and tips over, pivoting at the feet
    group.add(body);
    const skin = toon(look.skin), belt = toon(look.belt), dark = toon(0x1b1b1f);

    const add = function (geo, mat, x, y, z, parent) {
      const m = new T.Mesh(geo, mat);
      m.position.set(x, y, z);
      (parent || body).add(m);
      return m;
    };
    const belly = add(new T.SphereGeometry(0.62, 20, 14), skin, 0, 0.95, 0);
    belly.scale.set(1, 1.05, 1.02);
    add(new T.SphereGeometry(0.5, 18, 12), skin, 0, 1.38, 0);
    add(new T.SphereGeometry(0.3, 18, 12), skin, 0.04, 1.93, 0);
    add(new T.SphereGeometry(0.12, 10, 8), dark, -0.08, 2.2, 0);                     // topknot
    add(new T.SphereGeometry(0.045, 8, 6), dark, 0.3, 1.98, 0.11);                   // eyes
    add(new T.SphereGeometry(0.045, 8, 6), dark, 0.3, 1.98, -0.11);
    const band = add(new T.TorusGeometry(0.6, 0.11, 10, 24), belt, 0, 0.78, 0);
    band.rotation.x = Math.PI / 2;
    add(new T.BoxGeometry(0.16, 0.34, 0.3), belt, 0.62, 0.72, 0);                    // belt front
    add(new T.CapsuleGeometry(0.18, 0.3, 4, 10), skin, 0, 0.32, 0.3);                // legs
    add(new T.CapsuleGeometry(0.18, 0.3, 4, 10), skin, 0, 0.32, -0.3);

    // Arms hang from shoulder pivots so they can reach forward or open wide.
    const arms = [1, -1].map(function (side) {
      const pivot = new T.Group();
      pivot.position.set(0.08, 1.55, 0.5 * side);
      body.add(pivot);
      add(new T.CapsuleGeometry(0.13, 0.46, 4, 10), skin, 0, -0.34, 0.04 * side, pivot);
      return { pivot, side };
    });

    // Pose values ease toward their targets every frame.
    /* lean: forward tilt. armsF: arms raised forward. armsOut: arms opened sideways. squat: lower (negative = taller).
       The last four are movements, so each tell has its own rhythm as well as its own shape:
       pulse = quick surges forward, twist = slow turning of the shoulders, shift = stepping side to side,
       yaw = body turned away. */
    const KEYS = ['lean', 'armsF', 'armsOut', 'squat', 'pulse', 'twist', 'shift', 'yaw'];
    const BASE = { lean: 0, armsF: 0.3, armsOut: 0.1, squat: 0, pulse: 0, twist: 0, shift: 0, yaw: 0 };
    const now = Object.assign({}, BASE);
    const want = Object.assign({}, BASE);
    const POSES = {
      idle:    { lean: 0.06, armsF: 0.35, armsOut: 0.12, squat: 0.06 },             // standing apart
      grapple: { lean: 0.30, armsF: 1.25, armsOut: 0.15, squat: 0.10 },             // locked up, hands on shoulders
      // Tells. Push: low, hands up, surging forward. Throw: tall, arms wide, shoulders turning.
      // Side-step: turned half away, stepping from foot to foot.
      push:    { lean: 0.44, armsF: 1.50, armsOut: 0.00, squat: 0.22, pulse: 0.09 },
      throw:   { lean: 0.20, armsF: 0.85, armsOut: 0.95, squat: -0.05, twist: 0.38 },
      side:    { lean: 0.20, armsF: 1.05, armsOut: 0.30, squat: 0.10, shift: 0.30, yaw: 0.55 },
      reel:    { lean: -0.38, armsF: 0.9, armsOut: 0.6 },                           // knocked back
      cheer:   { lean: -0.05, armsF: 2.7, armsOut: 0.35 },                          // arms up
    };
    const self = {
      group, wobble: 0, tip: 0, out: 0, seed: Math.random() * 10,
      setPose: function (name) { Object.assign(want, BASE, POSES[name] || POSES.idle); self.pose = name; },
      snap: function () { Object.assign(now, want); },
      update: function (dt) {
        const k = Math.min(1, dt * 7);
        for (const key of KEYS) now[key] += (want[key] - now[key]) * k;
        const t = clockT + self.seed;
        const breath = Math.sin(t * 2.1) * 0.012;
        // A wobbling wrestler sways more, so low Balance is visible without reading the pips.
        const sway = Math.sin(t * 3.3) * 0.05 * self.wobble;
        body.rotation.z = -(now.lean + sway) + self.tip * 1.45;   // tipping over goes backwards
        body.rotation.x = self.tip * 0.25;
        body.rotation.y = now.yaw + Math.sin(t * 2.4) * now.twist;
        body.position.x = Math.max(0, Math.sin(t * 6.5)) * now.pulse;   // surges forward, never back
        body.position.z = Math.sin(t * 3.4) * now.shift;
        body.scale.y = 1 - now.squat + breath;
        arms.forEach(function (a) {
          a.pivot.rotation.z = now.armsF;
          a.pivot.rotation.x = -a.side * now.armsOut;
        });
      },
    };
    self.setPose('idle');
    self.snap();
    return self;
  }

  function buildRing() {
    // Clay platform, straw rope, start lines, and a soft backdrop.
    const clay = new T.Mesh(new T.CylinderGeometry(5.6, 6.1, 0.7, 48), toon(0xd9b98a));
    clay.position.y = -0.35;
    scene.add(clay);
    const rope = new T.Mesh(new T.TorusGeometry(RING, 0.11, 10, 64), toon(0xf3e6b8));
    rope.rotation.x = Math.PI / 2;
    rope.position.y = 0.06;
    scene.add(rope);
    [-0.45, 0.45].forEach(function (x) {
      const line = new T.Mesh(new T.BoxGeometry(0.1, 0.02, 0.9), toon(0xffffff));
      line.position.set(x, 0.012, 0);
      scene.add(line);
    });
    const floor = new T.Mesh(new T.CircleGeometry(40, 48), toon(0x5a3d6b));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.7;
    scene.add(floor);
    // A ring of plain crowd blocks in warm colours, far enough back not to compete with the wrestlers.
    const colours = [0xff8a5b, 0xffc857, 0x6bcf9c, 0x62b6ff, 0xd98cff];
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2;
      if (Math.sin(a) > 0.55) continue;                              // leave the camera side open
      const r = 9.5 + (i % 3) * 1.2;
      const m = new T.Mesh(new T.CapsuleGeometry(0.42, 0.5, 3, 8), toon(colours[i % colours.length]));
      m.position.set(Math.cos(a) * r, -0.1 + (i % 3) * 0.55, Math.sin(a) * r);
      scene.add(m);
    }
  }

  function init(container) {
    host = container;
    if (!T) return false;
    try {
      const canvas = document.createElement('canvas');
      canvas.id = 'sumo-canvas';
      renderer = new T.WebGLRenderer({ canvas, antialias: true });
    } catch (e) {
      console.warn('[sumo] No WebGL; playing without the 3D ring.', e && e.message);
      return false;
    }
    host.prepend(renderer.domElement);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    scene = new T.Scene();
    scene.background = new T.Color(0x3b2a52);
    scene.fog = new T.Fog(0x3b2a52, 16, 34);
    camera = new T.PerspectiveCamera(36, 1, 0.1, 80);
    ramp = makeRamp();
    scene.add(new T.HemisphereLight(0xffffff, 0x6a5a80, 1.15));
    const sun = new T.DirectionalLight(0xfff2d6, 1.5);
    sun.position.set(-4, 9, 7);
    scene.add(sun);
    buildRing();
    ok = true;
    resize();
    window.addEventListener('resize', resize);
    setFighters('mochi');
    last = performance.now();
    requestAnimationFrame(frame);
    return true;
  }

  function resize() {
    if (!ok) return;
    const w = host.clientWidth || window.innerWidth, h = host.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    // Fixed three-quarter view from the front. Narrow windows stand further back so both edges stay in view.
    const back = camera.aspect < 1.5 ? 1.5 / Math.max(0.5, camera.aspect) : 1;
    camera.position.set(0, 5.6 * Math.min(back, 1.8), 11.6 * back);
    camera.lookAt(0, 0.9, 0);
    camera.updateProjectionMatrix();
  }

  // ---- showing a bout ---------------------------------------------------------------------------

  function setFighters(oppId) {
    if (!ok) return;
    [you, opp].forEach(function (w) { if (w) scene.remove(w.group); });
    you = makeWrestler(LOOKS.you);
    opp = makeWrestler(LOOKS[oppId] || LOOKS.mochi);
    opp.group.rotation.y = Math.PI;               // faces the player
    scene.add(you.group, opp.group);
    tweens.length = 0;
    shownPos = 0;
    locked = lockWant = 0;
    place();
  }

  function place() {
    // While they wait for the player's pick the two strain against each other: one slow sway, shared, so
    // they move as a pair and stay in contact.
    const x = shownPos * STEP + Math.sin(clockT * 1.25) * 0.07 * locked;
    you.group.position.set(x - GAP - you.out, -you.out * 0.28, 0);
    opp.group.position.set(x + GAP + opp.out, -opp.out * 0.28, 0);
  }

  function tween(ms, fn) {
    return new Promise(function (resolve) {
      if (!ok || ms <= 0) { if (ok) fn(1); resolve(); return; }
      tweens.push({ t: 0, ms, fn, resolve });
    });
  }
  const ease = function (k) { return 1 - Math.pow(1 - k, 3); };
  const wait = function (ms) { return tween(ms, function () {}); };

  // The opponent's tell, and both wrestlers' Balance as sway.
  function showTell(move, bal) {
    if (!ok) return;
    you.setPose('grapple');
    opp.setPose(move);
    lockWant = 1;
    setBalance(bal);
  }
  function setBalance(bal) {
    if (!ok || !bal) return;
    you.wobble = bal.you >= 3 ? 0 : bal.you === 2 ? 0.7 : 1.8;
    opp.wobble = bal.opp >= 3 ? 0 : bal.opp === 2 ? 0.7 : 1.8;
  }

  // Play one resolved exchange: wind up, hit, slide to the new position, settle (or finish the bout).
  function playExchange(res, onHit) {
    if (!ok) { if (onHit) onHit(); return Promise.resolve(); }
    const from = shownPos, to = res.pos;
    const attacker = res.by === 'you' ? you : res.by === 'opp' ? opp : null;
    const defender = res.by === 'you' ? opp : res.by === 'opp' ? you : null;
    lockWant = 0;
    you.setPose(res.youMove);
    opp.setPose(res.oppMove);
    return wait(420).then(function () {
      if (onHit) onHit();
      if (defender && (res.winner !== 'tie')) defender.setPose('reel');
      return tween(620, function (k) { shownPos = from + (to - from) * ease(k); place(); });
    }).then(function () {
      setBalance(res.bal);
      if (!res.over) {
        you.setPose('grapple');                    // straight back into the clinch
        opp.setPose('grapple');
        lockWant = 1;
        return wait(260);
      }
      const winner = res.over.winner === 'you' ? you : opp;
      const loser = res.over.winner === 'you' ? opp : you;
      winner.setPose('cheer');
      loser.setPose('reel');
      loser.wobble = 0;
      const goesOut = res.over.how !== 'fall';
      return tween(850, function (k) {
        const e = ease(k);
        loser.tip = e;
        if (goesOut) loser.out = e * 1.9;
        place();
      });
    });
  }

  function reset(oppId) {
    setFighters(oppId);
  }

  function frame(now) {
    // Tweens run on real time, so a browser that draws slowly (a busy or covered window) still finishes
    // each move on schedule and the game never waits on the drawing. Only the idle sway is smoothed.
    const real = Math.min(1000, Math.max(0, now - last));
    const dt = Math.min(0.05, real / 1000);
    last = now;
    clockT += dt;
    for (let i = tweens.length - 1; i >= 0; i--) {
      const tw = tweens[i];
      tw.t += real;
      const k = Math.min(1, tw.t / tw.ms);
      tw.fn(k);
      if (k >= 1) { tweens.splice(i, 1); tw.resolve(); }
    }
    locked += (lockWant - locked) * Math.min(1, dt * 5);
    if (!tweens.length) place();
    you.update(dt);
    opp.update(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  return { init, reset, showTell, setBalance, playExchange, isOn: function () { return ok; } };
})();
