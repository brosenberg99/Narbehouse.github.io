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

  // Each wrestler's look. The real models (M2) come in three builds on one skeleton (DESIGN.md "Customization"):
  // standard (the player's body), round (Mochi's), tall (Crane's). Skin, hair and belt are painted by the game
  // from the build's region map; the face is drawn by the game from faces.json. The greybox uses skin and belt.
  const LOOKS = {
    you:     { build: 'standard', face: 'player', skin: 0xd6b07d, hair: 0x141416, belt: 0x1f6fd1 },
    mochi:   { build: 'round',    face: 'mochi',  skin: 0xe3d6c2, hair: 0x141416, belt: 0xd9534f },
    crane:   { build: 'tall',     face: 'crane',  skin: 0xd1b88c, hair: 0x141416, belt: 0xd63d8c },   // pink, not green: concepts are drawn on a green backdrop
    drum:    { build: 'round',    face: 'crane',  skin: 0xb9824f, hair: 0x2a1a12, belt: 0x8e44ad },
    kettle:  { build: 'standard', face: 'mochi',  skin: 0xe8b98a, hair: 0x3a3a40, belt: 0x444b57 },
    tsunami: { build: 'tall',     face: 'player', skin: 0xc9955f, hair: 0x141416, belt: 0xe0a100 },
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
  /* Built in Blender (D:\Projects\Assets\tools\blender: make_body.sh, then export_game.py writes models/):
     models/<build>.glb      the skinned body; two materials, Body and Topknot (its own piece: hidden by Headwear,
                             replaced by Hair items); socket_* bones for attachments (head top, belt front, palms)
     models/<build>-regions.png   R trunks, G hair (soft edges); skin is the rest. The game paints the colours.
     models/builds.json      per build: the face island (a square of the texture the face is drawn into), the
                             anchor (where the nose sits on it), its size in metres, belly size, fit sizes
     models/faces.json       faces as shapes in metres from the nose, so any face goes on any build
     models/poses.json       each pose as a turn per bone on top of the bone's rest turn (authored on the standard
                             build; the three builds share the skeleton). The helper bones (knee, hip, elbow,
                             wrist, shoulder) are in the poses at half their driver's turn.
     If the models cannot load (no GLTFLoader, opened from a file, a test page) the greybox wrestler is used. */
  const MODEL_SCALE = 1.3;     // the Blender body is 1.7 m; the ring was laid out for greybox figures ~2.2 m tall
  // game pose -> Blender pose. idle has none: it is 35% of the way to the starting crouch.
  const POSE_OF = { idle: 'crouch', grapple: 'grapple', push: 'push', throw: 'throw', side: 'sidestep',
                    reel: 'driven', cheer: 'win', fall: 'fall', thrown: 'thrown', lunge: 'lunge' };
  const POSE_AMOUNT = { idle: 0.35 };
  // half the distance between the two wrestlers' centres in each pose, for two standard builds (Blender metres;
  // poses.json duos: grapple 0.82 apart, push 0.98). Apart, a little further. Other builds add the difference in
  // belly size (BELLY0 is the standard build's).
  const HALF_GAP = { idle: 0.55, grapple: 0.41, push: 0.49, throw: 0.46, side: 0.46, reel: 0.49, cheer: 0.6,
                     fall: 0.6, thrown: 0.46, lunge: 0.46 };
  const BELLY0 = 0.41;
  let MODEL = null;            // { builds: {name: {scene, floors, regions, info}}, poses, faces }

  function loadImage(src) {
    return new Promise(function (ok, no) { const im = new Image(); im.onload = function () { ok(im); }; im.onerror = no; im.src = src; });
  }
  function getJSON(src) { return fetch(src).then(function (r) { if (!r.ok) throw new Error(src + ' ' + r.status); return r.json(); }); }

  function loadModel() {
    const Loader = T && T.GLTFLoader, Utils = T && T.SkeletonUtils;
    if (!Loader || !Utils || location.protocol === 'file:') return Promise.resolve(null);
    return Promise.all([getJSON('models/builds.json'), getJSON('models/faces.json'), getJSON('models/poses.json')]).then(function (j) {
      const infos = j[0].builds, P = j[2].poses;
      const names = Object.keys(infos);
      return Promise.all(names.map(function (n) {
        const gltf = new Promise(function (ok, no) { new Loader().load('models/' + infos[n].glb, ok, undefined, no); });
        return Promise.all([gltf, loadImage('models/' + infos[n].regions)]);
      })).then(function (got) {
        const builds = {};
        names.forEach(function (n, k) {
          const scene3 = got[k][0].scene;
          const b = { scene: scene3, regions: got[k][1], info: infos[n], floors: {}, pixels: null };
          // where the feet (or seat) are in every pose: posed once here, so a crouch sits on the ring, not in it
          const probe = Utils.clone(scene3);
          const bones = boneTable(probe);
          // the head's centre (fit.json, Blender z up -> glTF y up, z = -y) as a point riding on the head bone
          const hc = infos[n].fit.head.centre, head = bones.head && bones.head.bone;
          probe.updateMatrixWorld(true);
          const onHead = head ? head.worldToLocal(new T.Vector3(hc[0], hc[2], -hc[1])) : null;
          b.heads = {};
          Object.keys(POSE_OF).forEach(function (g) {
            applyPose(bones, P[POSE_OF[g]].rotations, POSE_AMOUNT[g] || 1);
            probe.updateMatrixWorld(true);
            const box = new T.Box3();
            probe.traverse(function (o) { if (o.isSkinnedMesh) box.expandByObject(o, true); });
            b.floors[g] = box.min.y;
            if (onHead) {                                     // forward (+z), up (+y, from the floor), side (+x)
              const w = head.localToWorld(onHead.clone());
              b.heads[g] = { f: w.z, h: w.y - box.min.y, l: w.x };
            }
          });
          builds[n] = b;
        });
        MODEL = { builds: builds, poses: P, faces: j[1].faces };
        return MODEL;
      });
    }).catch(function (e) {
      console.warn('[sumo] Wrestler models not loaded; using greybox figures.', e && e.message);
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

  // ---- painting a wrestler: colours from the region map, then the face drawn on its island -------------
  const LINE = '#1c1416', WHITE = '#faf8f0';
  function rgb(hex) { return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255]; }   // sRGB, as the canvas wants (T.Color would be linear)
  function css(a) { return 'rgb(' + a.map(function (v) { return Math.round(Math.max(0, Math.min(255, v))); }).join(',') + ')'; }

  // The face, as face_features.py draws it (same shapes, order and colours), in metres from the nose.
  function paintFace(g, b, face, skin) {
    const S = b.info.size, isl = b.info.island;            // uv rect u0, v0, u1, v1 (v up, as in Blender)
    const x0 = isl[0] * S, y0 = (1 - isl[3]) * S, side = (isl[2] - isl[0]) * S;
    const m = side / b.info.island_m;                      // canvas pixels per metre
    const ax = x0 + b.info.anchor[0] * side, ay = y0 + b.info.anchor[1] * side;
    const X = function (p) { return ax + p[0] * m; }, Y = function (p) { return ay + p[1] * m; };
    g.save();
    g.beginPath(); g.rect(x0, y0, side, side); g.clip();
    function ellipse(e, grow, fill) {
      g.fillStyle = fill; g.beginPath();
      g.ellipse(X(e.c), Y(e.c), e.rx * m + grow, e.ry * m + grow, (e.angle || 0) * Math.PI / 180, 0, Math.PI * 2);
      g.fill();
    }
    function stroke(pts, fill) {                            // tapered: discs along the curve, width interpolated
      g.fillStyle = fill;
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k], c = pts[k + 1];
        const L = Math.hypot(X(c) - X(a), Y(c) - Y(a)), n = Math.max(2, Math.ceil(L * 2));
        for (let t = 0; t <= n; t++) {
          const f = t / n;
          g.beginPath();
          g.arc(X(a) + (X(c) - X(a)) * f, Y(a) + (Y(c) - Y(a)) * f, (a[2] + (c[2] - a[2]) * f) * m, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    face.blush.forEach(function (e) { ellipse(e, 0, css([skin[0] * 1.04, skin[1] * 0.74, skin[2] * 0.76])); });
    if (face.mouth) stroke(face.mouth.pts, css(face.mouth.colour.map(function (v) { return v * 255; })));
    face.brows.forEach(function (br) { stroke(br, LINE); });
    const rim = Math.max(1, 0.0025 * m);                    // the outline round an eye white (1.3 concept px)
    face.eyes.forEach(function (e) {
      if (e.white) { ellipse(e.white, rim, LINE); ellipse(e.white, 0, WHITE); }
      ellipse(e, 0, LINE);
      if (e.lid) stroke(e.lid, LINE);
      const h = e.highlight;
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(X(h), Y(h), h[2] * m, 0, Math.PI * 2); g.fill();
    });
    g.restore();
  }

  // One texture per look (cached by key): skin, trunks and hair mixed by the build's region map, face on top.
  const lookTextures = {};
  function textureFor(look, key) {
    if (lookTextures[key]) return lookTextures[key];
    const b = MODEL.builds[look.build] || MODEL.builds.standard;
    const S = b.info.size;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    if (!b.pixels) {                                        // the region map, read once per build
      g.drawImage(b.regions, 0, 0, S, S);
      b.pixels = g.getImageData(0, 0, S, S).data.slice();
    }
    const d = g.createImageData(S, S), px = d.data, rm = b.pixels;
    const skin = rgb(look.skin), belt = rgb(look.belt), hair = rgb(look.hair);
    for (let i = 0; i < px.length; i += 4) {
      const tr = rm[i] / 255, hr = rm[i + 1] / 255;
      for (let ch = 0; ch < 3; ch++) {
        let v = skin[ch];
        v += (belt[ch] - v) * tr;
        v += (hair[ch] - v) * hr;
        px[i + ch] = v;
      }
      px[i + 3] = 255;
    }
    g.putImageData(d, 0, 0);
    const face = MODEL.faces[look.face] || MODEL.faces[b.info.face];
    if (face) paintFace(g, b, face, skin);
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
    const build = MODEL.builds[look.build] || MODEL.builds.standard;
    const root = T.SkeletonUtils.clone(build.scene);
    root.rotation.y = Math.PI / 2;        // the model faces +z; the world wants +x
    root.scale.setScalar(MODEL_SCALE);
    body.add(root);
    const mat = new T.MeshToonMaterial({ map: textureFor(look, key), gradientMap: ramp });
    let topknot = null;
    root.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.material && o.material.name === 'Topknot') topknot = o;
      o.material = mat; o.frustumCulled = false;            // a skinned body moves outside its rest box
    });
    if (topknot && look.topknot === false) topknot.visible = false;
    const belly = build.info.belly - BELLY0;               // a rounder belly stands further off
    const bones = boneTable(root);
    const names = Object.keys(bones);
    const cur = {}, want = {};
    names.forEach(function (n) { cur[n] = bones[n].rest.clone(); want[n] = bones[n].rest.clone(); });
    let floorNow = 0, floorWant = 0, gapNow = HALF_GAP.idle + belly, gapWant = HALF_GAP.idle + belly, poseKey = 'idle';
    const self = {
      group, wobble: 0, tip: 0, out: 0, seed: Math.random() * 10, real: true,
      get gap() { return gapNow * MODEL_SCALE; },
      // where its head is in the pose it is going to (game metres, from its feet, facing the other wrestler)
      get head() {
        const h = build.heads[poseKey] || build.heads.idle;
        return h && { f: h.f * MODEL_SCALE, h: h.h * MODEL_SCALE, l: h.l * MODEL_SCALE, r: build.info.fit.head.radius * MODEL_SCALE };
      },
      build: build.info, topknot: topknot,
      // an attachment point that poses with the body: head_top, belt, hand_l, hand_r (see builds.json fit)
      socket: function (name) { const s = bones['socket_' + name]; return s ? s.bone : null; },
      setPose: function (name) {
        const g = POSE_OF[name] ? name : 'idle';
        const rot = MODEL.poses[POSE_OF[g]].rotations, amount = POSE_AMOUNT[g] || 1;
        names.forEach(function (n) {
          const q = rot[n];
          want[n].copy(bones[n].rest);
          if (q) { _q.set(q[1], q[2], q[3], q[0]); if (amount < 1) _q.copy(_id).slerp(_q, amount); want[n].multiply(_q); }
        });
        floorWant = build.floors[g] || 0;
        poseKey = g;
        gapWant = (HALF_GAP[g] || HALF_GAP.idle) + belly;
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

  // Two poses that were not authored as a pair (a grapple against a push tell, a push against a throw) can bring
  // the heads together. Measured per build and pose at load (head centre and size), the extra distance that keeps
  // the heads apart is added to the spacing, eased so the wrestlers shuffle apart rather than jump.
  let sepNow = 0;
  function headShortfall() {
    if (!you.real || !opp.real) return 0;
    const a = you.head, b = opp.head;
    if (!a || !b) return 0;
    const R = 0.95 * (a.r + b.r);
    const dh = a.h - b.h, dl = a.l + b.l;               // the opponent is turned round: its side is mirrored
    const across = Math.sqrt(Math.max(0, R * R - dh * dh - dl * dl));
    // centres are you.gap + opp.gap apart; the heads are (that - a.f - b.f) apart along the ring
    return Math.max(0, a.f + b.f + across - (you.gap + opp.gap));
  }

  function place() {
    // While they wait for the player's pick the two strain against each other: one slow sway, shared, so
    // they move as a pair and stay in contact.
    const x = shownPos * STEP + Math.sin(clockT * 1.25) * 0.07 * locked;
    // real wrestlers stand as close as their poses were authored (bellies meet); greybox ones at GAP
    const gy = you.real ? you.gap + sepNow / 2 : GAP, go = opp.real ? opp.gap + sepNow / 2 : GAP;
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
      loser.wobble = 0;
      const goesOut = res.over.how !== 'fall';
      if (loser.real) {
        // the models' own poses: down on the seat for a fall; out of the ring stumbling from a throw, overreaching
        // past a side-step, or driven back by a push (and the Final Drive)
        const t = res.over.technique;
        loser.setPose(!goesOut ? 'fall' : t === 'throwOut' ? 'thrown' : t === 'slipOut' ? 'lunge' : 'reel');
        return tween(850, function (k) {
          loser.out = ease(k) * (goesOut ? 1.9 : 0.35);
          place();
        });
      }
      loser.setPose('reel');
      return tween(850, function (k) {
        const e = ease(k);
        loser.tip = e;
        if (goesOut) loser.out = e * 1.9;
        place();
      });
    });
  }

  function reset(oppId) {
    sepNow = 0;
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
    sepNow += (headShortfall() - sepNow) * Math.min(1, dt * 6);
    if (!tweens.length) place();
    you.update(dt);
    opp.update(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  return { init, reset, showTell, setBalance, playExchange, isOn: function () { return ok; } };
})();
