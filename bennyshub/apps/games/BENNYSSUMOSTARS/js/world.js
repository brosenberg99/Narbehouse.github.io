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
  // how far a loser slides on out of the ring: just past the rope from the edge, so they stay in view
  const OUT_SLIDE = 1.25;
  const CLAY_TOP = 5.6;       // radius of the platform's flat top; its side slopes down 0.7 over the next 0.5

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
  let shuffle = 0, shuffleWant = 0;  // the side-step tell's foot-to-foot shuffle (eased 0..1)
  let orbit = 0;                    // the pair's turn round the clash point (radians), left where a circle ends
  let mode = 'ring';                // 'ring' (a bout) or 'train' (a training mini-game: the player alone with props)
  let lookUp = 0;                   // metres the camera looks above its usual point (Chanko: the scene sits below the bowl)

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
      group, wobble: 0, tip: 0, out: 0, fwd: 0, dz: 0, yaw: 0, seed: Math.random() * 10,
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

  /* Motion clips (trial): models/clips.json, written by Assets/tools/blender/retarget.py from Quaternius' animation
     library. Per clip: fps, frames, bones {name: [[w, x, y, z] per frame]} on top of each bone's rest turn (the same
     form as poses.json, helper bones included) and pelvis [[x, y, z] per frame] in the pelvis' own rest axes.
     Optional: without the file nothing changes. ?clip=<name> plays one in place of the idle pose, to look at it. */
  let CLIPS = null;
  const DEBUG_CLIP = (typeof location !== 'undefined' && /[?&]clip=(\w+)/.exec(location.search || '') || [])[1] || null;

  function loadModel() {
    const Loader = T && T.GLTFLoader, Utils = T && T.SkeletonUtils;
    if (!Loader || !Utils || typeof fetch !== 'function' || location.protocol === 'file:') return Promise.resolve(null);
    getJSON('models/clips.json').then(function (c) { CLIPS = c; }).catch(function () { CLIPS = null; });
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
    const pelvis = bones.pelvis || null, pelvisRest = pelvis ? pelvis.bone.position.clone() : null;
    const _a = new T.Quaternion(), _b = new T.Quaternion(), _v = new T.Vector3(), _w = new T.Vector3();
    let clipT = 0, clipWas = null;
    // Set `want` from a clip at its present time. Returns false when there is no such clip.
    function driveClip(name, dt) {
      const clip = CLIPS && CLIPS[name];
      if (!clip || clip.frames < 2) return false;
      if (clipWas !== name) { clipT = 0; clipWas = name; }
      // clipSeek: the clip's time is set from outside (a ritual runs on real time, like every tween)
      if (self.clipSeek != null) clipT = self.clipSeek; else clipT += dt;
      const last = clip.frames - 1, loop = /_Loop$/.test(name) || self.clipLoop;
      let f = clipT * clip.fps;
      f = loop ? f % last : Math.min(f, last - 0.001);
      const i = Math.floor(f), a = f - i;
      names.forEach(function (n) {
        const tr = clip.bones[n];
        want[n].copy(bones[n].rest);
        if (!tr) return;
        _a.set(tr[i][1], tr[i][2], tr[i][3], tr[i][0]); _b.set(tr[i + 1][1], tr[i + 1][2], tr[i + 1][3], tr[i + 1][0]);
        want[n].multiply(_a.slerp(_b, a));
      });
      if (pelvis && clip.pelvis) {
        _v.fromArray(clip.pelvis[i]); _w.fromArray(clip.pelvis[i + 1]);
        pelvis.bone.position.copy(pelvisRest).add(_v.lerp(_w, a).applyQuaternion(pelvis.rest));
      }
      return true;
    }
    const self = {
      group, wobble: 0, tip: 0, out: 0, fwd: 0, dz: 0, yaw: 0, seed: Math.random() * 10, real: true,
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
      // a motion clip in place of the held pose: playClip('Walk_Loop'), stopClip() goes back to the pose
      clip: null, clipLoop: false, clipSeek: null,
      playClip: function (name, loop) { self.clip = name; self.clipLoop = !!loop; self.clipSeek = null; clipWas = null; },
      stopClip: function () { self.clip = null; self.clipSeek = null; self.setPose(self.pose || 'idle'); },
      update: function (dt) {
        const clipName = self.clip || (DEBUG_CLIP && self.pose === 'idle' ? DEBUG_CLIP : null);
        const moving = clipName ? driveClip(clipName, dt) : false;
        if (!moving && clipWas) { clipWas = null; if (pelvis) pelvis.bone.position.copy(pelvisRest); if (DEBUG_CLIP) self.setPose(self.pose); }
        const k = Math.min(1, dt * (moving ? 20 : 7));     // a clip is followed closely, a pose is eased into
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
    camera.lookAt(0, 0.9 + lookUp, 0);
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
    if (mode === 'train') standAlone(); else place();
  }

  // Two poses that were not authored as a pair (a grapple against a push tell, a push against a throw) can bring
  // the heads together. Measured per build and pose at load (head centre and size), the extra distance that keeps
  // the heads apart is added to the spacing, eased so the wrestlers shuffle apart rather than jump.
  let sepNow = 0, apart = 0;       // apart: both stood back from their lines by this much (the ritual before a bout)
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
    // fwd, dz and yaw take a wrestler off the line for a moment (side-steps and throws); all 0 otherwise
    you.group.position.set(x - gy - apart - you.out + you.fwd, 0, you.dz);
    opp.group.position.set(x + go + apart + opp.out - opp.fwd, 0, opp.dz);
    you.group.rotation.y = you.yaw;
    opp.group.rotation.y = Math.PI + opp.yaw;
    if (shuffle > 0.01) {                              // the side-step tell: stepping side to side, glancing away
      opp.group.position.z += Math.sin(clockT * 3.4) * 0.16 * shuffle;
      opp.group.rotation.y += (0.22 + Math.sin(clockT * 3.4) * 0.12) * shuffle;
    }
    // the pair turned round the clash point (two side-steps circle each other: see circle())
    if (orbit) {
      const c = Math.cos(orbit), sn = Math.sin(orbit);
      [you, opp].forEach(function (w) {
        const p = w.group.position, dx = p.x - x, dz = p.z;
        p.x = x + dx * c + dz * sn;
        p.z = -dx * sn + dz * c;
        w.group.rotation.y += orbit;
      });
    }
    // feet stay on the clay until past its edge, then follow its sloped side down (a ring-out)
    [you, opp].forEach(function (w) {
      const p = w.group.position, r = Math.sqrt(p.x * p.x + p.z * p.z);
      p.y = -Math.min(0.7, Math.max(0, r - CLAY_TOP) * 1.4);
    });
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
  // The side-step tell ("shifting their feet") is NOT the sidestep pose: that pose is the moment after a dodge
  // (turned round, shoving the back of someone who charged past), so held as a tell it read as a turn back with
  // nobody moving. The real models stay in the clinch and shuffle from foot to foot instead, glancing aside (place()).
  function showTell(move, bal) {
    if (!ok) return;
    you.setPose('grapple');
    opp.setPose(opp.real && move === 'side' ? 'grapple' : move);
    shuffleWant = opp.real && move === 'side' ? 1 : 0;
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
    shuffleWant = 0;
    const from = shownPos, to = res.pos;
    const attacker = res.by === 'you' ? you : res.by === 'opp' ? opp : null;
    const defender = res.by === 'you' ? opp : res.by === 'opp' ? you : null;
    const won = res.winner === 'you' ? res.youMove : res.winner === 'opp' ? res.oppMove : null;
    if (won === 'side' && attacker) return playDodge(res, onHit, attacker, defender);
    if (won === 'throw' && attacker) return playThrow(res, onHit, attacker, defender);
    const same = res.youMove === res.oppMove;
    if (same && res.youMove === 'side') return circle(res, onHit);
    lockWant = 0;
    // The authored poses only fit some pairings. Two throws lock up belt to belt; a side-step that did not land
    // (beaten, or held) is a short step aside that gets caught, not the turned-round shove that follows a dodge.
    const shown = function (move, w) {
      if (same && move === 'throw') return 'grapple';
      if (move === 'side') { w.sideTry = true; return 'grapple'; }
      return move;
    };
    you.setPose(shown(res.youMove, you));
    opp.setPose(shown(res.oppMove, opp));
    const tries = [you, opp].filter(function (w) { return w.sideTry; });
    tries.forEach(function (w) { w.sideTry = false; });
    if (tries.length) tween(420, function (k) { tries.forEach(function (w) { w.dz = -0.3 * Math.sin(Math.PI * k); }); place(); });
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
        // the models' own poses: down on the seat for a fall; driven back out of the ring by a push (and the Final
        // Drive). Side-steps and throws that end a bout finish in playDodge and playThrow.
        const t = res.over.technique;
        loser.setPose(!goesOut ? 'fall' : t === 'throwOut' ? 'thrown' : 'reel');
        return tween(850, function (k) {
          loser.out = ease(k) * (goesOut ? OUT_SLIDE : 0.35);
          place();
        });
      }
      loser.setPose('reel');
      return tween(850, function (k) {
        const e = ease(k);
        loser.tip = e;
        if (goesOut) loser.out = e * OUT_SLIDE;
        place();
      });
    });
  }

  /* A side-step that lands. The authored pair (poses.json duos: sidestep with lunge) has the charger 0.92 m BEHIND the
     dodger, facing away: they ran past. So the bodies move, not just the poses:
       1. the dodger steps aside, away from the camera; the charger leans into the push, drifting toward the camera
       2. the charger rushes past in front of them and ends up behind (overreaching: lunge)
       3. the dodger turns and shoves their back (sidestep); the charger stumbles on, off balance
       4. the charger turns, walks back round in front, and they lock up again at the new ring position
     If the side-step ends the bout the charger stumbles on out of the ring, or sits down (a fall).
     Lanes are wide enough that bellies never meet while passing (each about 0.55 m from its centre). */
  const DODGE = { aside: 0.65, lane: 0.5, behind: 0.92 * MODEL_SCALE, lateral: 0.22 * MODEL_SCALE, stumble: 0.3 };
  const yawBack = function (k) {                    // turn round (0 -> pi), walk, turn back (pi -> 2 pi)
    if (k < 0.25) return Math.PI * ease(k / 0.25);
    if (k < 0.75) return Math.PI;
    return Math.PI + Math.PI * ease((k - 0.75) / 0.25);
  };

  function playDodge(res, onHit, dodger, charger) {
    const from = shownPos, to = res.pos;
    // where the charger ends, measured from where it started: through the dodger's place to `behind` beyond it
    const apart = dodger.real && charger.real ? dodger.gap + charger.gap + sepNow : 2 * GAP;
    const past = apart + DODGE.behind;
    // the authored sidestep has the charger on the dodger's left; the opponent is turned round, so its left is mirrored
    const endDz = -0.2, endCharger = endDz + (dodger === you ? 1 : -1) * DODGE.lateral;
    lockWant = 0;
    dodger.setPose('idle');
    charger.setPose('push');
    return tween(480, function (k) {                                  // 1. step aside
      const e = ease(k);
      dodger.dz = -DODGE.aside * e;
      charger.dz = DODGE.lane * e;
      place();
    }).then(function () {                                             // 2. rush past
      charger.setPose('lunge');
      return tween(520, function (k) { charger.fwd = past * ease(k); place(); });
    }).then(function () {                                             // 3. the shove in the back
      dodger.setPose('side');
      if (onHit) onHit();
      const d0 = dodger.dz, c0 = charger.dz;
      return tween(420, function (k) {
        const e = ease(k);
        dodger.dz = d0 + (endDz - d0) * e;
        charger.dz = c0 + (endCharger - c0) * e;
        charger.fwd = past + DODGE.stumble * e;
        charger.wobble = 1.8;
        place();
      });
    }).then(function () {
      if (res.over) {
        dodger.setPose('cheer');
        if (res.over.how === 'fall') {                                // down where they stumbled
          charger.wobble = 0;
          if (charger.real) { charger.setPose('fall'); return wait(850); }
          charger.setPose('reel');
          return tween(850, function (k) { charger.tip = ease(k); place(); });
        }
        const f0 = charger.fwd;                                       // stumbling on, out of the ring
        return tween(850, function (k) { charger.fwd = f0 + OUT_SLIDE * ease(k); place(); });
      }
      // 4. back round in front of the dodger, to its own side, while the ring position slides to the result
      setBalance(res.bal);
      charger.setPose('idle');
      dodger.setPose('idle');
      const f0 = charger.fwd, c0 = charger.dz, d0 = dodger.dz;
      return tween(950, function (k) {
        const e = ease(k);
        charger.yaw = yawBack(k);
        charger.fwd = f0 * (1 - e);
        charger.dz = c0 * (1 - e) + Math.sin(Math.PI * e) * 0.9;     // the arc passes in front of the dodger
        dodger.dz = d0 * (1 - e);
        shownPos = from + (to - from) * e;
        place();
      }).then(function () {
        charger.yaw = charger.fwd = charger.dz = dodger.dz = 0;
        you.setPose('grapple');
        opp.setPose('grapple');
        lockWant = 1;
        return wait(260);
      });
    });
  }

  /* A throw that lands. The authored pair (poses.json duos: throw with thrown) has the thrown wrestler swung round to
     the thrower's side (1.1 m across, 0.65 m out from the thrower's centre), facing back toward them. So:
       1. both show their moves (the thrower reaches for the belt)
       2. on the hit the loser is swung round to that spot, toppling (thrown)
       3. they stagger back onto the line at the new ring position and lock up again
     The pair pivots about 35 degrees while it happens (a thrower turns into a throw): the authored spot is 59 degrees
     off the line, which from ring-side would put the thrown wrestler straight in front of the thrower.
     When the throw ends the bout the loser is tossed on out of the ring from that spot, or sits down there (a fall). */
  const THROWN = { across: 0.85 * MODEL_SCALE, out: 0.5 * MODEL_SCALE };

  function playThrow(res, onHit, thrower, thrown) {
    const from = shownPos, to = res.pos;
    lockWant = 0;
    thrower.setPose('throw');
    thrown.setPose(res.youMove === 'throw' ? res.oppMove : res.youMove);
    const apart = thrower.real && thrown.real ? thrower.gap + thrown.gap + sepNow : 2 * GAP;
    const toward = apart - THROWN.out;                                // the thrown one moves in toward the thrower
    // the authored side, as seen by the thrower; the opponent is turned round, so its side is mirrored
    const across = (thrower === you ? 1 : -1) * THROWN.across;
    const o0 = orbit, o1 = orbit + 0.6;
    return wait(420).then(function () {
      if (onHit) onHit();
      thrown.setPose('thrown');
      thrown.wobble = 1.8;
      return tween(560, function (k) {
        const e = ease(k);
        thrown.fwd = toward * e;
        thrown.dz = across * e;
        orbit = o0 + (o1 - o0) * e;
        place();
      });
    }).then(function () {
      if (res.over) {
        thrower.setPose('cheer');
        thrown.wobble = 0;
        if (res.over.how === 'fall') {
          if (thrown.real) { thrown.setPose('fall'); return wait(850); }
          thrown.setPose('reel');
          return tween(850, function (k) { thrown.tip = ease(k); place(); });
        }
        const f0 = thrown.fwd;                                         // tossed on, out over the edge
        return tween(850, function (k) { thrown.out = ease(k) * OUT_SLIDE; thrown.fwd = f0 * (1 - ease(k)); place(); });
      }
      setBalance(res.bal);
      thrown.setPose('reel');
      const f0 = thrown.fwd, d0 = thrown.dz;
      return tween(700, function (k) {
        const e = ease(k);
        thrown.fwd = f0 * (1 - e);
        thrown.dz = d0 * (1 - e);
        orbit = o1 + (o0 - o1) * e;
        shownPos = from + (to - from) * e;
        place();
      }).then(function () {
        thrown.fwd = thrown.dz = 0;
        orbit = o0;
        you.setPose('grapple');
        opp.setPose('grapple');
        lockWant = 1;
        return wait(260);
      });
    });
  }

  /* Two side-steps: they circle each other, still locked together, about a third of a turn round the clash point.
     The pair stays turned where the circle ends (the next circle swings back), so the ring never drifts far round. */
  function circle(res, onHit) {
    const from = shownPos, to = res.pos, o0 = orbit;
    const o1 = orbit > 0.3 ? orbit - 0.6 : orbit + 0.6;
    you.setPose('grapple');
    opp.setPose('grapple');
    lockWant = 1;
    return tween(1000, function (k) {
      const e = ease(k);
      orbit = o0 + (o1 - o0) * e;
      shownPos = from + (to - from) * e;
      place();
    }).then(function () {
      if (onHit) onHit();
      setBalance(res.bal);
      return wait(260);
    });
  }

  /* The ritual before a bout (M2 clips trial): both wrestlers stand back from their lines, turned to the crowd,
     and stomp (shiko), then turn and walk in. The stomp is a filmed move (models/clips.json "Stomp", made by
     Assets/tools/mocap.py + retarget.py); without the clip or the real models there is no ritual. Resolves when
     they are on their lines. skipRitual() (any switch press, see input.js) ends the stomping where it is and
     brings them in quickly. */
  const RITUAL_BACK = 0.75, RITUAL_LAG = 0.3, RITUAL_WALK = 1200, RITUAL_SKIP_WALK = 450;
  let rite = null;                 // { skip, tw } while a ritual runs
  function skipRitual() {
    if (!rite || rite.skip) return false;
    rite.skip = true;
    if (rite.tw) rite.tw.t = rite.tw.ms;             // the tween under way ends on the next frame
    return true;
  }
  function ritual() {
    const clip = ok && you.real && opp.real && CLIPS && CLIPS.Stomp;
    if (!clip || mode !== 'ring') return Promise.resolve();
    const dur = (clip.frames - 1) / clip.fps;
    const stand = function (k) {                      // k: 1 = back and turned to the crowd, 0 = on the line
      apart = RITUAL_BACK * k;
      you.yaw = -Math.PI / 2 * k;
      opp.yaw = Math.PI / 2 * k;
      place();
    };
    const my = rite = { skip: false, tw: null };
    const step = function (ms, fn) { const p = tween(ms, fn); my.tw = tweens[tweens.length - 1] || null; return p; };
    lockWant = 0;
    you.playClip('Stomp'); opp.playClip('Stomp');
    you.clipSeek = opp.clipSeek = 0;
    stand(1);
    return step((dur + RITUAL_LAG) * 1000, function (k) {
      if (my.skip) return;                            // skipped: leave the pose where it was, they ease out of it
      const t = k * (dur + RITUAL_LAG);
      you.clipSeek = Math.min(dur, t);
      opp.clipSeek = Math.max(0, t - RITUAL_LAG);     // the opponent a beat behind, so they are not one machine
      place();
    }).then(function () {
      const walk = CLIPS.Walk_Loop && !my.skip ? 'Walk_Loop' : null;
      [you, opp].forEach(function (w) { w.stopClip(); if (walk) w.playClip(walk, true); });
      return step(my.skip ? RITUAL_SKIP_WALK : RITUAL_WALK, function (k) { stand(1 - ease(k)); });
    }).then(function () {
      you.stopClip(); opp.stopClip();
      stand(0);
      if (rite === my) rite = null;
    });
  }

  // `pos`: the ring position to stand at (a resumed bout); 0 by default.
  function reset(oppId, pos) {
    sepNow = 0;
    apart = 0;
    rite = null;
    orbit = 0;
    shuffle = shuffleWant = 0;
    mode = 'ring';
    if (lookUp) { lookUp = 0; resize(); }
    clearProps();
    setFighters(oppId);
    if (ok && pos) { shownPos = pos; place(); }
  }

  // ---- training scenes (M3) -----------------------------------------------------------------------
  /* The player alone in the ring with simple props: placeholders until the arena art (M5), but the wrestler and
     its poses are the real ones. The game calls training(kind), then trainObject(id) for each Smash It object, and
     trainShow(show) with the `show` a training rule returned; trainShow resolves when the showing is done. */
  const YOU_X = -0.9, PROP_X = 0.35;
  const CHANKO_LOOK_UP = 1.3;
  let props = null, bowls = null, target = null;

  function clearProps() {
    if (props) scene.remove(props);
    props = bowls = target = null;
  }

  function standAlone() {
    opp.group.visible = false;
    you.group.position.set(YOU_X, 0, 0);
    you.tip = you.out = you.wobble = 0;
  }

  // `state`: a resumed training game (its finished bowls are already stacked on the table).
  function training(kind, state) {
    if (!ok) return;
    tweens.length = 0;
    mode = 'train';
    // Chanko Feast's bowl fills the top of the screen, so the camera tilts up and the table drops below it
    lookUp = kind === 'chanko' ? CHANKO_LOOK_UP : 0;
    resize();
    clearProps();
    props = new T.Group();
    scene.add(props);
    standAlone();
    you.setPose('idle');
    if (kind === 'chanko') {
      const wood = toon(0x8d5a2b);
      const table = new T.Mesh(new T.BoxGeometry(1.1, 0.12, 1.3), wood);
      table.position.set(PROP_X + 0.2, 0.62, 0);
      props.add(table);
      [[-0.45, -0.55], [-0.45, 0.55], [0.45, -0.55], [0.45, 0.55]].forEach(function (p) {
        const leg = new T.Mesh(new T.BoxGeometry(0.1, 0.56, 0.1), wood);
        leg.position.set(PROP_X + 0.2 + p[0], 0.28, p[1]);
        props.add(leg);
      });
      const pot = new T.Mesh(new T.CylinderGeometry(0.34, 0.28, 0.34, 20), toon(0x3a3a40));
      pot.position.set(PROP_X + 0.3, 0.85, -0.3);
      props.add(pot);
      const stew = new T.Mesh(new T.CylinderGeometry(0.31, 0.31, 0.02, 20), toon(0xe8a24a));
      stew.position.set(PROP_X + 0.3, 1.01, -0.3);
      props.add(stew);
      bowls = new T.Group();
      bowls.position.set(PROP_X + 0.15, 0.68, 0.35);
      props.add(bowls);
      const n = state && state.cleared ? state.cleared : 0;
      for (let i = 0; i < n; i++) addBowl();
    }
  }

  // One more empty bowl on the stack.
  function addBowl() {
    const n = bowls.children.length;
    const b = new T.Mesh(new T.CylinderGeometry(0.17, 0.11, 0.1, 16), toon(n % 2 ? 0xd9534f : 0xf3e6b8));
    b.position.y = 0.05 + n * 0.09;
    bowls.add(b);
    return b;
  }

  /* A Smash It object, built as six slices so it can break apart. axis: the direction the slices are cut along.
     Thin things stand on posts at chest height, heavy things on the floor, paper things at head height. */
  const OBJECT_LOOK = {
    board:    { shape: 'box', size: [0.06, 0.7, 0.9], color: 0xd9a066, y: 1.35, axis: 'z', posts: true },
    pole:     { shape: 'cyl', size: [0.07, 1.6],      color: 0x9ccc65, y: 0.8,  axis: 'y' },
    crackers: { shape: 'cyl', size: [0.3, 0.3],       color: 0xe0b25a, y: 1.25, axis: 'y', stand: true },
    sandbag:  { shape: 'cyl', size: [0.32, 0.95],     color: 0xb59a6a, y: 0.48, axis: 'y' },
    bale:     { shape: 'box', size: [0.6, 0.6, 0.95], color: 0xe6c75a, y: 0.3,  axis: 'z' },
    barrel:   { shape: 'cyl', size: [0.36, 0.85],     color: 0x8d5a2b, y: 0.43, axis: 'y' },
    screen:   { shape: 'box', size: [0.04, 1.3, 1.0], color: 0xfaf6ea, y: 1.6,  axis: 'z', posts: true },
    drum:     { shape: 'drum', size: [0.45, 0.5],     color: 0xf5f0e0, y: 1.95, axis: 'x', stand: true },
    wall:     { shape: 'box', size: [0.04, 1.9, 1.6], color: 0xf5f0e0, y: 0.95, axis: 'z' },
  };

  function trainObject(id) {
    if (!ok || !props) return;
    if (target) props.remove(target.group);
    const L = OBJECT_LOOK[id] || OBJECT_LOOK.board;
    const group = new T.Group();
    group.position.set(PROP_X + 0.25, 0, 0);
    // flat things are turned partly toward the camera, or from ring-side they would be seen edge-on
    if (L.shape === 'box' && L.size[0] < 0.1) group.rotation.y = -0.85;
    const mat = toon(L.color), pieces = [];
    const N = 6;
    for (let i = 0; i < N; i++) {
      const f = (i + 0.5) / N - 0.5;                        // -0.5 .. 0.5 along the cut
      const pos = new T.Vector3(0, L.y, 0);
      let geo;
      if (L.shape === 'box') {
        const w = L.size[0], h = L.size[1], d = L.size[2];
        geo = L.axis === 'z' ? new T.BoxGeometry(w, h, d / N * 0.97) : new T.BoxGeometry(w, h / N * 0.97, d);
        if (L.axis === 'z') pos.z = f * d; else pos.y += f * h;
      } else if (L.shape === 'cyl') {
        geo = new T.CylinderGeometry(L.size[0], L.size[0], L.size[1] / N * 0.95, 18);
        pos.y += f * L.size[1];
      } else {                                              // a drum on its side, its round face to the player
        geo = new T.CylinderGeometry(L.size[0], L.size[0], L.size[1] / N * 0.95, 20);
        geo.rotateZ(Math.PI / 2);
        pos.x += f * L.size[1];
      }
      const m = new T.Mesh(geo, mat);
      m.position.copy(pos);
      m.userData.home = pos.clone();
      m.userData.f = f;
      group.add(m);
      pieces.push(m);
    }
    const dark = toon(0x5a3d2b);
    if (L.posts) {
      const top = L.y + L.size[1] / 2;
      [-1, 1].forEach(function (side) {
        const post = new T.Mesh(new T.BoxGeometry(0.08, top, 0.08), dark);
        post.position.set(0, top / 2, side * (L.size[2] / 2 + 0.06));
        group.add(post);
      });
    }
    if (L.stand) {
      const h = L.y - (L.shape === 'drum' ? L.size[0] : L.size[1] / 2);
      const stand = new T.Mesh(new T.CylinderGeometry(0.08, 0.16, h, 10), dark);
      stand.position.y = h / 2;
      group.add(stand);
    }
    props.add(group);
    target = { group, pieces, look: L };
    you.setPose('idle');
  }

  const STRIKE_POSE = { chop: 'throw', palm: 'push', head: 'lunge' };

  function breakTarget(broke) {
    const t = target;
    if (!t) return Promise.resolve();
    if (broke === 'wobble') {
      return tween(900, function (k) { t.group.rotation.z = -Math.sin(k * Math.PI * 4) * 0.22 * (1 - k); });
    }
    // two halves for a crack, every slice for a smash; further and with more spin the harder it landed
    const spread = broke === 'pieces' ? 1.6 : broke === 'smash' ? 0.9 : 0.35;
    const spin = broke === 'pieces' ? 7 : broke === 'smash' ? 3 : 1;
    const along = t.look.axis;
    return tween(950, function (k) {
      t.pieces.forEach(function (m, i) {
        const home = m.userData.home;
        const f = broke === 'split' ? (m.userData.f < 0 ? -0.5 : 0.5) : m.userData.f;
        const fly = k * spread;
        m.position.set(home.x + fly * (0.9 + (i % 3) * 0.25), Math.max(0.05, home.y + fly * 0.8 - k * k * (home.y + 0.6)), home.z);
        m.position[along] += f * fly * 1.6;
        m.rotation.set(f * spin * k, 0, -spin * k * (0.5 + (i % 2) * 0.5));
      });
    });
  }

  function trainShow(show) {
    if (!ok || !show) return Promise.resolve();
    if (show.kind === 'strike') {
      you.setPose(STRIKE_POSE[show.strike] || 'push');
      return wait(380).then(function () { return breakTarget(show.broke); }).then(function () {
        you.setPose(show.broke === 'wobble' ? 'idle' : 'cheer');
        return wait(350);
      });
    }
    if (!bowls) return Promise.resolve();
    if (show.kind === 'eat') {
      you.setPose('grapple');                       // leaning in over the table
      const b = addBowl(), y = b.position.y;
      return tween(450, function (k) { b.position.y = y + (1 - ease(k)) * 0.6; }).then(function () {
        you.setPose('cheer');
        return wait(300);
      }).then(function () { you.setPose('idle'); });
    }
    if (show.kind === 'miss') {                    // a spill: a startled wobble
      you.wobble = 1.8;
      return tween(1300, function (k) {
        you.group.position.y = Math.abs(Math.sin(k * Math.PI * 4)) * 0.18 * (1 - k);
      }).then(function () { you.wobble = 0; you.group.position.y = 0; });
    }
    return Promise.resolve();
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
    shuffle += (shuffleWant - shuffle) * Math.min(1, dt * 6);
    if (mode === 'ring') {
      sepNow += (headShortfall() - sepNow) * Math.min(1, dt * 6);
      if (!tweens.length) place();
    }
    you.update(dt);
    opp.update(dt);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  return { init, reset, ritual, skipRitual, ritualOn: function () { return !!rite; }, showTell, setBalance, playExchange, training, trainObject, trainShow, isOn: function () { return ok; } };
})();
