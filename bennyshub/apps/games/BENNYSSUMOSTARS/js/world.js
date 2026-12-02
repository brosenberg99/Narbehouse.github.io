/* Benny's Sumo Stars: the ring and the wrestlers (greybox).
   Everything the player sees in 3D. The game tells the world what happened; the world shows it and
   resolves a promise when the showing is done. If WebGL is missing (a test page, an old device) every
   call still works and resolves at once, so the game is playable from its text and speech alone.

   The real wrestlers (M2, makeRealWrestler) load from models/; the greybox figures (makeWrestler) stand in
   until they arrive or when they cannot. Both keep one interface: { group, setPose(name), snap, tip, out, update(dt) }. */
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

  // ---- the real wrestler (M2) ---------------------------------------------------------------------
  /* Built in Blender (D:\Projects\Assets\tools\blender\make_body.sh -> body H-10) and posed there:
     models/wrestler.glb is the skinned body, models/poses.json each pose as a turn per bone, applied on top of the
     bone's rest turn. The helper bones (knee, hip, elbow, wrist, shoulder) are in the poses at half their driver's
     turn, so playing a pose drives them too. If the model cannot load (no GLTFLoader, opened from a file, a test
     page) the greybox wrestler is used instead. */
  const MODEL_SCALE = 1.3;     // the Blender body is 1.7 m; the ring was laid out for greybox figures ~2.2 m tall
  // game pose -> Blender pose. idle has none: it is 35% of the way to the starting crouch.
  const POSE_OF = { idle: 'crouch', grapple: 'grapple', push: 'push', throw: 'throw', side: 'sidestep',
                    reel: 'driven', cheer: 'win' };
  const POSE_AMOUNT = { idle: 0.35 };
  // half the distance between the two wrestlers' centres in each pose (Blender metres; poses.json duos: grapple
  // 0.82 apart, push 0.98). Apart, a little further.
  const HALF_GAP = { idle: 0.55, grapple: 0.41, push: 0.49, throw: 0.46, side: 0.46, reel: 0.49, cheer: 0.6 };
  let MODEL = null;            // { scene, poses, floors, baseSkin, baseBelt }

  function loadModel() {
    const Loader = T && T.GLTFLoader, Utils = T && T.SkeletonUtils;
    if (!Loader || !Utils || location.protocol === 'file:') return Promise.resolve(null);
    const gltf = new Promise(function (ok, no) { new Loader().load('models/wrestler.glb', ok, undefined, no); });
    const poses = fetch('models/poses.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    return Promise.all([gltf, poses]).then(function (got) {
      const scene3 = got[0].scene, P = got[1].poses;
      MODEL = { scene: scene3, poses: P, floors: {} };
      // where the feet (or seat) are in every pose: posed once here, so a crouch sits on the ring, not in it
      const probe = Utils.clone(scene3);
      const bones = boneTable(probe);
      Object.keys(POSE_OF).forEach(function (g) {
        applyPose(bones, P[POSE_OF[g]].rotations, POSE_AMOUNT[g] || 1);
        probe.updateMatrixWorld(true);
        const box = new T.Box3();
        probe.traverse(function (o) { if (o.isSkinnedMesh) box.expandByObject(o, true); });
        MODEL.floors[g] = box.min.y;
      });
      // the painted skin and trunks colours, to recolour opponents
      let img = null;
      scene3.traverse(function (o) { if (o.isMesh && o.material && o.material.map && !img) img = o.material.map.image; });
      MODEL.image = img;
      return MODEL;
    }).catch(function (e) {
      console.warn('[sumo] Wrestler model not loaded; using greybox figures.', e && e.message);
      MODEL = null;
      return null;
    });
  }

  function boneTable(root) {
    const out = {};
    root.traverse(function (o) { if (o.isBone) out[o.name] = { bone: o, rest: o.quaternion.clone() }; });
    return out;
  }
  // set every bone to rest x (pose turn, `amount` of the way from no turn)
  const _q = T ? new T.Quaternion() : null, _id = T ? new T.Quaternion() : null;
  function applyPose(bones, rot, amount) {
    Object.keys(bones).forEach(function (n) {
      const b = bones[n], q = rot && rot[n];
      b.bone.quaternion.copy(b.rest);
      if (q) { _q.set(q[1], q[2], q[3], q[0]); if (amount < 1) _q.copy(_id).slerp(_q, amount); b.bone.quaternion.multiply(_q); }
    });
  }

  // One texture per look: the painted body with this wrestler's skin tone and belt colour.
  const lookTextures = {};
  function textureFor(look, key) {
    if (lookTextures[key]) return lookTextures[key];
    const img = MODEL.image;
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    if (key !== 'you') {
      const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      const skin = new T.Color(look.skin), belt = new T.Color(look.belt);
      const SKIN0 = [214, 176, 125], BELT0 = 0.30;          // the painted skin (sRGB) and trunks brightness
      const sk = [skin.r * 255 / SKIN0[0], skin.g * 255 / SKIN0[1], skin.b * 255 / SKIN0[2]];
      for (let i = 0; i < px.length; i += 4) {
        const r = px[i], gg = px[i + 1], b = px[i + 2];
        if (b > r + 40) {                                   // trunks: this wrestler's belt colour, same shading
          const k = ((r + gg + b) / 765) / BELT0;
          px[i] = Math.min(255, belt.r * 255 * k); px[i + 1] = Math.min(255, belt.g * 255 * k); px[i + 2] = Math.min(255, belt.b * 255 * k);
        } else if (r > b + 25 && r + gg + b > 200) {        // skin (not hair, eyes or brows): this wrestler's tone
          px[i] = Math.min(255, r * sk[0]); px[i + 1] = Math.min(255, gg * sk[1]); px[i + 2] = Math.min(255, b * sk[2]);
        }
      }
      g.putImageData(d, 0, 0);
    }
    const tex = new T.CanvasTexture(c);
    tex.flipY = false;                                      // glTF textures are not flipped
    if ('colorSpace' in tex) tex.colorSpace = T.SRGBColorSpace;
    lookTextures[key] = tex;
    return tex;
  }

  // The real wrestler: same interface as the greybox one. Faces +x with its feet at y = 0.
  function makeRealWrestler(look, key) {
    const group = new T.Group();
    const body = new T.Group();           // sways and tips over, pivoting at the feet, as the greybox does
    group.add(body);
    const root = T.SkeletonUtils.clone(MODEL.scene);
    root.rotation.y = Math.PI / 2;        // the model faces +z; the world wants +x
    root.scale.setScalar(MODEL_SCALE);
    body.add(root);
    const mat = new T.MeshToonMaterial({ map: textureFor(look, key), gradientMap: ramp });
    root.traverse(function (o) {
      if (o.isMesh) { o.material = mat; o.frustumCulled = false; }   // a skinned body moves outside its rest box
    });
    const bones = boneTable(root);
    const names = Object.keys(bones);
    const cur = {}, want = {};
    names.forEach(function (n) { cur[n] = bones[n].rest.clone(); want[n] = bones[n].rest.clone(); });
    let floorNow = 0, floorWant = 0, gapNow = HALF_GAP.idle, gapWant = HALF_GAP.idle;
    const self = {
      group, wobble: 0, tip: 0, out: 0, seed: Math.random() * 10, real: true,
      get gap() { return gapNow * MODEL_SCALE; },
      setPose: function (name) {
        const g = POSE_OF[name] ? name : 'idle';
        const rot = MODEL.poses[POSE_OF[g]].rotations, amount = POSE_AMOUNT[g] || 1;
        names.forEach(function (n) {
          const q = rot[n];
          want[n].copy(bones[n].rest);
          if (q) { _q.set(q[1], q[2], q[3], q[0]); if (amount < 1) _q.copy(_id).slerp(_q, amount); want[n].multiply(_q); }
        });
        floorWant = MODEL.floors[g] || 0;
        gapWant = HALF_GAP[g] || HALF_GAP.idle;
        self.pose = name;
      },
      snap: function () {
        names.forEach(function (n) { cur[n].copy(want[n]); });
        floorNow = floorWant; gapNow = gapWant;
      },
      update: function (dt) {
        const k = Math.min(1, dt * 7);
        names.forEach(function (n) { cur[n].slerp(want[n], k); bones[n].bone.quaternion.copy(cur[n]); });
        floorNow += (floorWant - floorNow) * k;
        gapNow += (gapWant - gapNow) * k;
        root.position.y = -floorNow * MODEL_SCALE;
        const t = clockT + self.seed;
        const breath = Math.sin(t * 2.1) * 0.008;
        const sway = Math.sin(t * 3.3) * 0.05 * self.wobble;
        body.rotation.z = -sway + self.tip * 1.45;          // tipping over goes backwards
        body.rotation.x = self.tip * 0.25;
        body.scale.y = 1 + breath;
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
    // the real wrestlers arrive when the model has loaded; until then (or if it never does) the greybox plays
    loadModel().then(function (m) { if (m && !tweens.length) setFighters(oppNow); });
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

  let oppNow = 'mochi';
  function setFighters(oppId) {
    if (!ok) return;
    oppNow = LOOKS[oppId] ? oppId : 'mochi';
    [you, opp].forEach(function (w) { if (w) scene.remove(w.group); });
    you = MODEL ? makeRealWrestler(LOOKS.you, 'you') : makeWrestler(LOOKS.you);
    opp = MODEL ? makeRealWrestler(LOOKS[oppNow], oppNow) : makeWrestler(LOOKS[oppNow]);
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
    // real wrestlers stand as close as their poses were authored (bellies meet); greybox ones at GAP
    const gy = you.real ? you.gap : GAP, go = opp.real ? opp.gap : GAP;
    you.group.position.set(x - gy - you.out, -you.out * 0.28, 0);
    opp.group.position.set(x + go + opp.out, -opp.out * 0.28, 0);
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
