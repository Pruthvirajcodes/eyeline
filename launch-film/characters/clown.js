/**
 * clown.js — "the prankster": a chunky vinyl-toy bust (chest-up, facing +Z).
 *
 * Green sculpted hair, chalk-cream blocky head, plum blazer, acid tie, and one prop:
 * a purple mug with a procedural "HA HA" grin label. Original character, no assets,
 * no imports — the host passes in THREE and RoundedBoxGeometry.
 *
 *   import * as THREE from "three";
 *   import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
 *   const clown = createClown(THREE, RoundedBoxGeometry);
 *   scene.add(clown.group);
 *   clown.setPose({ mouthShape: "jawdrop", jawDrop: 1, browAngle: -1 });
 *
 * Framing: head centre sits at about (0, 1.55, 0.04). Built for a camera at
 * (0, 1.52, 3.35) looking at (0, 1.48, 0), FOV ~34.
 *
 * setPose(opts) is absolute, not incremental: every call starts from the defaults
 * below, so the same opts always give the same pose.
 *
 *   eyeX        -1..1   0 = straight at camera. +1 = pupils toward +X world, which is
 *                       SCREEN-RIGHT for a camera on +Z (the character's own left).
 *   eyeY        -1..1   +1 = up, -1 = down.
 *   squint      0..1    0 = wide open, 1 = laughing crescent (lower lid arches up).
 *   browAngle   -1..1   -1 = raised/shocked, 0 = neutral, +1 = lowered V (devious).
 *                       Positive values also weigh the upper lid down, so
 *                       squint + browAngle together give the suspicious glare.
 *   mouthShape  "smirk" | "laugh" | "cackle" | "wait" | "shock" | "jawdrop"
 *   mouthPrev   optional shape to morph FROM (same names).
 *   mouthBlend  0..1    0 = mouthPrev, 1 = mouthShape. Default 1. Every mouth is the
 *                       same parametric rig, so any pair blends cleanly.
 *   jawDrop     0..1    extra continuous drop of the articulated lower jaw (up to
 *                       0.42 units on top of the shape's own opening). Works with
 *                       any mouthShape; with "jawdrop" the tongue also lolls out.
 *   pupilSize   optional 0.4..1.2 override. Default shrinks for shock/jawdrop.
 *   mugRaise    0..1    0 = hand and mug below frame, 0.65 = held at chest,
 *                       1 = rim at the lower lip (mid-sip). Mug hand is at -X
 *                       (screen-left).
 *   pointAtCam  0..1    0 = other hand below frame, 1 = index finger jabbed at the
 *                       lens. Pointing hand is at +X (screen-right), so it can be
 *                       combined with the mug.
 *   laughBounce 0..1    head thrown back + shoulders hiked. With `time` it shakes.
 *   leanIn      -1..1   +1 = bust leans toward camera, -1 = leans away.
 *   headYaw     radians +  = face turns toward +X (screen-right).
 *   headPitch   radians +  = chin down (nod toward camera).
 *   headRoll    radians +  = top of head tips toward -X (screen-left).
 *   time        seconds optional; drives breathing, laugh shake. 0 = no idle motion.
 */

const MOUTHS = {
  // w: half width, y/x: centre, smile: corner rise, tilt: right corner up / left down,
  // up/down: lip opening, n: superellipse power (2 = round, 4+ = blocky), jaw: built-in
  // jaw extension, fill: how much of the gap the upper teeth take, wide: eye-pop amount,
  // cock: one-brow-up asymmetry.
  smirk:   { w: 0.24,  y: -0.185, x: 0.03,  smile: 0.03,   tilt: 0.068, up: 0,     down: 0,     n: 2.2, teethU: 0, teethL: 0, fill: 0,    tongue: 0,   loll: 0, jaw: 0,    lip: 0.034, wide: 0,   cock: 1 },
  laugh:   { w: 0.27,  y: -0.2,   x: 0,     smile: 0.085,  tilt: 0.01,  up: 0.004, down: 0.06,  n: 2.3, teethU: 1, teethL: 0, fill: 0.8,  tongue: 0,   loll: 0, jaw: 0.05, lip: 0.032, wide: 0,   cock: 0 },
  cackle:  { w: 0.285, y: -0.195, x: 0,     smile: 0.07,   tilt: 0,     up: 0.03,  down: 0.06,  n: 2.7, teethU: 1, teethL: 0, fill: 0.34, tongue: 1,   loll: 0, jaw: 0.15, lip: 0.033, wide: 0,   cock: 0 },
  wait:    { w: 0.115, y: -0.2,   x: 0.075, smile: -0.022, tilt: 0.028, up: 0,     down: 0,     n: 2,   teethU: 0, teethL: 0, fill: 0,    tongue: 0,   loll: 0, jaw: 0,    lip: 0.03,  wide: 0,   cock: 0.8 },
  shock:   { w: 0.08,  y: -0.205, x: 0,     smile: 0,      tilt: 0,     up: 0.045, down: 0.055, n: 2,   teethU: 0, teethL: 0, fill: 0,    tongue: 0,   loll: 0, jaw: 0,    lip: 0.028, wide: 0.7, cock: 0 },
  jawdrop: { w: 0.245, y: -0.19,  x: 0,     smile: -0.015, tilt: 0,     up: 0.035, down: 0.06,  n: 4.2, teethU: 1, teethL: 1, fill: 0.22, tongue: 0.7, loll: 1, jaw: 0.08, lip: 0.034, wide: 1,   cock: 0 },
};
const MOUTH_KEYS = Object.keys(MOUTHS.smirk);

export const CLOWN_MOUTH_SHAPES = Object.keys(MOUTHS);

export const CLOWN_POSE_DEFAULTS = Object.freeze({
  eyeX: 0, eyeY: 0, squint: 0.15, browAngle: 0,
  mouthShape: "smirk", mouthPrev: null, mouthBlend: 1, jawDrop: 0, pupilSize: null,
  mugRaise: 0, pointAtCam: 0, laughBounce: 0, leanIn: 0,
  headYaw: 0, headPitch: 0, headRoll: 0, time: 0,
});

export function createClown(THREE, RoundedBoxGeometry) {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

  // ───────────────────────── materials ─────────────────────────
  const vinyl = (color, o = {}) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.48, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.4, ...o,
  });
  const M = {
    skin: vinyl(0xf2ede8, { roughness: 0.5 }),
    hairA: vinyl(0x2ecc40, { roughness: 0.42, clearcoat: 0.5 }),
    hairB: vinyl(0x25a836, { roughness: 0.42, clearcoat: 0.5 }),
    brow: vinyl(0x176b26, { roughness: 0.45 }),
    suit: vinyl(0x5b2c83, { roughness: 0.55, clearcoat: 0.2 }),
    lapel: vinyl(0x6f37a8, { roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3 }),
    shirt: vinyl(0x2a2a31, { roughness: 0.55, clearcoat: 0.15 }),
    collar: vinyl(0x3a3a44, { roughness: 0.52, clearcoat: 0.15 }),
    tie: vinyl(0x84e034, { roughness: 0.42, clearcoat: 0.5 }),
    petal: vinyl(0xffd23f, { roughness: 0.45 }),
    pistil: vinyl(0xf08a1c, { roughness: 0.5 }),
    makeup: vinyl(0x1b1422, { roughness: 0.62, clearcoat: 0.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    lid: vinyl(0x1b1422, { roughness: 0.5, clearcoat: 0.3, side: THREE.DoubleSide }),
    sclera: vinyl(0xfffdf6, { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }),
    limbal: vinyl(0x123d1b, { roughness: 0.3 }),
    iris: vinyl(0xc4f22e, { roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0x4a6a00, emissiveIntensity: 0.35 }),
    pupil: vinyl(0x07050a, { roughness: 0.15, clearcoat: 1, clearcoatRoughness: 0.05 }),
    glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lip: vinyl(0xd62828, { roughness: 0.3, clearcoat: 0.85, clearcoatRoughness: 0.18 }),
    mouthIn: new THREE.MeshBasicMaterial({ color: 0x2b070e }),
    throat: new THREE.MeshBasicMaterial({ color: 0x0b0204 }),
    tooth: vinyl(0xfff8e6, { roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
    tongue: vinyl(0xf0688a, { roughness: 0.38, clearcoat: 0.6 }),
    tongueLine: vinyl(0xc23a5e, { roughness: 0.5 }),
    mugIn: vinyl(0x3d1c66, { roughness: 0.3, side: THREE.BackSide }),
    mugTrim: vinyl(0x6a2fb5, { roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
    coffee: vinyl(0x2a140a, { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 }),
  };

  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const extrude = (pts, depth, bevel = 0) => new THREE.ExtrudeGeometry(
    new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1]))),
    { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 10 },
  );

  // Slice a rounded box at horizontal planes. The planes must sit in the box's straight
  // band, where every vertex below/above just flattens onto the cut as a cap.
  const sliceY = (geo, yMin, yMax) => {
    const g = geo.clone();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, clamp(p.getY(i), yMin, yMax));
    p.needsUpdate = true;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  };

  // Chunky tapered hair lock swept along a quadratic bezier.
  const lockGeometry = (p0, p1, p2, R, flat = 0.82) => {
    const SEG = 16, K = 12;
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const pos = [], idx = [];
    const T = V(), N = V(), B = V(), P = V();
    curve.getTangent(0, T);
    N.crossVectors(T, Math.abs(T.y) < 0.9 ? V(0, 1, 0) : V(1, 0, 0)).normalize();
    for (let i = 0; i <= SEG; i++) {
      const t = i / SEG;
      curve.getPoint(t, P);
      curve.getTangent(t, T);
      N.addScaledVector(T, -N.dot(T)).normalize();
      B.crossVectors(T, N);
      const r = R * (0.82 + 0.42 * Math.sin(Math.PI * Math.pow(t, 0.8))) * Math.pow(Math.max(0.002, 1 - Math.pow(t, 2.4)), 0.55);
      for (let k = 0; k < K; k++) {
        const a = (k / K) * Math.PI * 2;
        const c = Math.cos(a) * r, s = Math.sin(a) * r * flat;
        pos.push(P.x + N.x * c + B.x * s, P.y + N.y * c + B.y * s, P.z + N.z * c + B.z * s);
      }
    }
    for (let i = 0; i < SEG; i++) {
      for (let k = 0; k < K; k++) {
        const a = i * K + k, b = i * K + ((k + 1) % K), c = (i + 1) * K + k, d = (i + 1) * K + ((k + 1) % K);
        idx.push(a, b, c, b, d, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  // Spherical cap (pole on +Z) whose angular size can change without reallocating.
  const makeCap = (R) => {
    const NR = 6, NS = 28;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array((NR + 1) * NS * 3);
    const nor = new Float32Array((NR + 1) * NS * 3);
    const idx = [];
    for (let i = 0; i < NR; i++) {
      for (let k = 0; k < NS; k++) {
        const a = i * NS + k, b = i * NS + ((k + 1) % NS), c = (i + 1) * NS + k, d = (i + 1) * NS + ((k + 1) % NS);
        idx.push(a, c, b, b, c, d);
      }
    }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    let last = -1;
    const setTheta = (theta) => {
      if (Math.abs(theta - last) < 1e-5) return;
      last = theta;
      let o = 0;
      for (let i = 0; i <= NR; i++) {
        const th = (theta * i) / NR, st = Math.sin(th), ct = Math.cos(th);
        for (let k = 0; k < NS; k++) {
          const ph = (k / NS) * Math.PI * 2;
          const x = st * Math.cos(ph), y = st * Math.sin(ph);
          pos[o] = x * R; pos[o + 1] = y * R; pos[o + 2] = ct * R;
          nor[o] = x; nor[o + 1] = y; nor[o + 2] = ct;
          o += 3;
        }
      }
      g.attributes.position.needsUpdate = true;
      g.attributes.normal.needsUpdate = true;
    };
    return { geometry: g, setTheta };
  };

  // ───────────────────────── hierarchy ─────────────────────────
  const LEAN_Y = 0.3;
  const group = new THREE.Group();
  group.name = "clown";
  const SCALE = 0.9, HEAD_Y = 1.55; // shrink about the head centre so it stays at y = 1.55
  const root = new THREE.Group();
  root.scale.setScalar(SCALE);
  root.position.y = HEAD_Y * (1 - SCALE);
  group.add(root);
  const rig = new THREE.Group();
  rig.position.y = LEAN_Y;
  root.add(rig);
  const body = new THREE.Group(); // "torso space": equals world space in the rest pose
  body.position.y = -LEAN_Y;
  rig.add(body);

  // ───────────────────────── torso ─────────────────────────
  add(body, new RoundedBoxGeometry(0.96, 0.96, 0.52, 6, 0.13), M.suit, 0, 0.68, 0);
  add(body, new THREE.CylinderGeometry(0.14, 0.15, 0.16, 24), M.skin, 0, 1.17, 0.01);
  const SHOULDER = [V(-0.535, 0.985, 0), V(0.535, 0.985, 0)];
  for (const s of SHOULDER) add(body, new THREE.SphereGeometry(0.158, 28, 20), M.suit, s.x, s.y, s.z);

  // Shirt wedge, collar wings, tie, then the two lapels on top. All are deep extrusions
  // sunk into the torso so nothing floats over the rounded shoulder edge.
  add(body, extrude([[-0.21, 1.168], [0.21, 1.168], [0, 0.55]], 0.14), M.shirt, 0, 0, 0.268 - 0.14);
  for (const sx of [1, -1]) {
    add(body, extrude([[0.012 * sx, 1.178], [0.17 * sx, 1.186], [0.105 * sx, 1.072]], 0.03, 0.006), M.collar, 0, 0, 0.293 - 0.036);
    const lapelFront = sx > 0 ? 0.307 : 0.3; // wearer's left laps over right
    add(body, extrude([
      [0.165 * sx, 1.172], [0.335 * sx, 1.172], [0.35 * sx, 1.045],
      [0.435 * sx, 1.035], [0.04 * sx, 0.545], [-0.012 * sx, 0.6],
    ], 0.15, 0.012), M.lapel, 0, 0, lapelFront - 0.162);
  }
  add(body, new RoundedBoxGeometry(0.098, 0.078, 0.06, 3, 0.022), M.tie, 0, 1.103, 0.287);
  add(body, extrude([[-0.032, 1.085], [0.032, 1.085], [0.06, 0.7], [0, 0.62], [-0.06, 0.7]], 0.016, 0.007), M.tie, 0, 0, 0.292 - 0.023);

  // Lapel flower: the one small accent.
  const flower = new THREE.Group();
  flower.position.set(0.3, 0.945, 0.318);
  flower.rotation.z = 0.2;
  body.add(flower);
  const petalGeo = new THREE.SphereGeometry(0.03, 16, 12);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(flower, petalGeo, M.petal, Math.cos(a) * 0.037, Math.sin(a) * 0.037, 0).scale.z = 0.5;
  }
  add(flower, new THREE.SphereGeometry(0.024, 16, 12), M.pistil, 0, 0, 0.012).scale.z = 0.7;

  // ───────────────────────── head ─────────────────────────
  const HX = 0.4, HY = 0.39, HZ = 0.35, SEAM = -0.16;
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.17, 0.02);
  headPivot.rotation.order = "YXZ";
  body.add(headPivot);
  const head = new THREE.Group();
  head.position.set(0, 0.38, 0.02);
  headPivot.add(head);

  // One rounded box cut at the jawline: skull + articulated jaw + a telescoping sleeve
  // that is hidden inside the jaw until it drops.
  const headGeo = new RoundedBoxGeometry(HX * 2, HY * 2, HZ * 2, 6, 0.1);
  add(head, sliceY(headGeo, SEAM, 10), M.skin);
  const jaw = add(head, sliceY(headGeo, -10, SEAM), M.skin);
  const sleeveGeo = sliceY(headGeo, SEAM - 0.1, SEAM);
  sleeveGeo.translate(0, -SEAM, 0);
  sleeveGeo.scale(0.94, 10, 0.966);
  const sleeve = add(head, sleeveGeo, M.skin, 0, SEAM, 0);

  for (const sx of [1, -1]) add(head, new RoundedBoxGeometry(0.07, 0.15, 0.11, 3, 0.03), M.skin, 0.42 * sx, 0.02, 0.17);
  add(head, new THREE.SphereGeometry(0.046, 20, 16), M.skin, 0, -0.06, HZ + 0.008).scale.set(1, 0.85, 0.8);

  // Hair: scalp blocks plus sculpted locks, swept up and back with a lean to +X.
  add(head, new RoundedBoxGeometry(0.86, 0.14, 0.76, 4, 0.06), M.hairB, 0, 0.405, -0.005);
  add(head, new RoundedBoxGeometry(0.87, 0.6, 0.5, 4, 0.1), M.hairB, 0, 0.13, -0.135);
  const LOCKS = [
    // front pompadour
    [[-0.3, 0.37, 0.28], [-0.46, 0.6, 0.42], [-0.56, 0.68, 0.02], 0.1],
    [[-0.15, 0.38, 0.3], [-0.22, 0.68, 0.5], [-0.14, 0.75, 0], 0.115],
    [[0.02, 0.38, 0.3], [0.02, 0.73, 0.56], [0.17, 0.8, 0.02], 0.125],
    [[0.17, 0.38, 0.3], [0.26, 0.66, 0.5], [0.44, 0.73, 0], 0.115],
    [[0.31, 0.37, 0.28], [0.5, 0.56, 0.4], [0.68, 0.64, 0], 0.1],
    // crown
    [[-0.24, 0.42, -0.05], [-0.42, 0.72, -0.05], [-0.64, 0.66, -0.28], 0.11],
    [[-0.05, 0.42, -0.08], [-0.1, 0.79, -0.1], [-0.02, 0.76, -0.42], 0.12],
    [[0.18, 0.42, -0.08], [0.36, 0.8, -0.12], [0.58, 0.74, -0.36], 0.115],
    // side flares
    [[-0.38, 0.24, 0.02], [-0.62, 0.3, 0.06], [-0.74, 0.52, -0.04], 0.09],
    [[-0.4, 0.04, -0.04], [-0.6, 0, 0], [-0.7, 0.18, -0.08], 0.08],
    [[-0.38, -0.12, -0.12], [-0.54, -0.22, -0.1], [-0.64, -0.08, -0.16], 0.07],
    [[0.38, 0.26, 0.02], [0.64, 0.36, 0.06], [0.8, 0.56, -0.04], 0.095],
    [[0.4, 0.06, -0.04], [0.62, 0.04, 0], [0.74, 0.24, -0.08], 0.085],
    [[0.38, -0.1, -0.12], [0.56, -0.2, -0.1], [0.66, -0.04, -0.16], 0.07],
    // back fill for the silhouette
    [[-0.2, 0.3, -0.3], [-0.4, 0.5, -0.5], [-0.5, 0.7, -0.5], 0.11],
    [[0.2, 0.3, -0.3], [0.38, 0.55, -0.5], [0.36, 0.76, -0.5], 0.11],
  ];
  LOCKS.forEach(([a, b, c, r], i) => add(head, lockGeometry(V(...a), V(...b), V(...c), r), i % 2 ? M.hairB : M.hairA));

  // Eyes: painted socket, glossy flattened eyeball, gaze pivot, two rotating lids.
  const EYE_Y = 0.075, EYE_X = 0.165, ER = 0.115;
  const socketShape = new THREE.Shape();
  socketShape.absellipse(0, 0, 0.142, 0.136, 0, Math.PI * 2);
  const dripShape = new THREE.Shape();
  dripShape.moveTo(-0.055, -0.105);
  dripShape.quadraticCurveTo(0.0, -0.14, 0.014, -0.188);
  dripShape.quadraticCurveTo(0.03, -0.14, 0.075, -0.095);
  dripShape.closePath();
  const socketGeo = new THREE.ShapeGeometry([socketShape, dripShape], 40);

  const eyeballGeo = new THREE.SphereGeometry(ER, 36, 24);
  const lidUGeo = new THREE.SphereGeometry(ER * 1.085, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const lidLGeo = new THREE.SphereGeometry(ER * 1.085, 32, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  const capRing = makeCap(ER * 1.02), capIris = makeCap(ER * 1.032), capPupil = makeCap(ER * 1.044), capGlint = makeCap(ER * 1.056);
  capGlint.setTheta(0.1);

  const eyes = [-1, 1].map((sx) => {
    const socket = add(head, socketGeo, M.makeup, EYE_X * sx, EYE_Y, HZ + 0.0015);
    socket.scale.x = sx;
    socket.castShadow = false;
    const root = new THREE.Group();
    root.position.set(EYE_X * sx, EYE_Y, HZ - 0.004);
    head.add(root);
    add(root, eyeballGeo, M.sclera);
    const gaze = new THREE.Group();
    gaze.rotation.order = "YXZ";
    root.add(gaze);
    add(gaze, capRing.geometry, M.limbal).castShadow = false;
    add(gaze, capIris.geometry, M.iris).castShadow = false;
    add(gaze, capPupil.geometry, M.pupil).castShadow = false;
    const glint = add(gaze, capGlint.geometry, M.glint);
    glint.castShadow = false;
    glint.rotation.set(-0.2, -0.22, 0);
    const lidU = add(root, lidUGeo, M.lid);
    const lidL = add(root, lidLGeo, M.lid);
    const brow = add(head, new RoundedBoxGeometry(0.2, 0.054, 0.055, 3, 0.024), M.brow, EYE_X * sx, 0, HZ + 0.02);
    return { sx, root, gaze, lidU, lidL, brow };
  });

  // Mouth: one parametric rig drawn on the face plane. Lips are two flattened tubes,
  // the gap is a dark strip, teeth/tongue are real little solids.
  const mouth = new THREE.Group();
  mouth.position.set(0, 0, HZ);
  head.add(mouth);

  const LM = 44, LK = 10, LIP_Z = 0.014;
  const makeLip = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((LM + 1) * LK * 3), 3));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array((LM + 1) * LK * 3), 3));
    const idx = [];
    for (let i = 0; i < LM; i++) {
      for (let k = 0; k < LK; k++) {
        const a = i * LK + k, b = i * LK + ((k + 1) % LK), c = (i + 1) * LK + k, d = (i + 1) * LK + ((k + 1) % LK);
        idx.push(a, b, c, b, d, c);
      }
    }
    g.setIndex(idx);
    const mesh = add(mouth, g, M.lip);
    mesh.frustumCulled = false;
    return { mesh, pts: new Float32Array((LM + 1) * 2) };
  };
  const lipU = makeLip(), lipL = makeLip();

  const writeLip = (lip, r) => {
    const { pts } = lip;
    const pos = lip.mesh.geometry.attributes.position.array;
    const nor = lip.mesh.geometry.attributes.normal.array;
    const rz = r * 0.95;
    let o = 0;
    for (let i = 0; i <= LM; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(LM, i + 1);
      let tx = pts[i1 * 2] - pts[i0 * 2], ty = pts[i1 * 2 + 1] - pts[i0 * 2 + 1];
      const tl = Math.hypot(tx, ty);
      if (tl < 1e-6) { tx = 1; ty = 0; } else { tx /= tl; ty /= tl; }
      const nx = -ty, ny = tx;
      const rw = r * (0.7 + 0.3 * Math.sin((Math.PI * i) / LM));
      for (let k = 0; k < LK; k++) {
        const a = (k / LK) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        pos[o] = pts[i * 2] + nx * ca * rw;
        pos[o + 1] = pts[i * 2 + 1] + ny * ca * rw;
        pos[o + 2] = LIP_Z + sa * rz;
        let ax = nx * ca * rz, ay = ny * ca * rz, az = sa * rw;
        const al = Math.hypot(ax, ay, az) || 1;
        nor[o] = ax / al; nor[o + 1] = ay / al; nor[o + 2] = az / al;
        o += 3;
      }
    }
    lip.mesh.geometry.attributes.position.needsUpdate = true;
    lip.mesh.geometry.attributes.normal.needsUpdate = true;
  };

  const inGeo = new THREE.BufferGeometry();
  inGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array((LM + 1) * 2 * 3), 3));
  {
    const idx = [];
    for (let i = 0; i < LM; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    inGeo.setIndex(idx);
  }
  const mouthIn = new THREE.Mesh(inGeo, M.mouthIn);
  mouthIn.frustumCulled = false;
  mouth.add(mouthIn);
  const throat = new THREE.Mesh(new THREE.CircleGeometry(1, 40), M.throat);
  mouth.add(throat);

  const ballGeo = new THREE.SphereGeometry(1, 20, 14);
  const corners = [add(mouth, ballGeo, M.lip), add(mouth, ballGeo, M.lip)];

  const TOOTH_W = 0.06, TOOTH_H = 0.08;
  const toothGeo = new RoundedBoxGeometry(TOOTH_W, TOOTH_H, 0.03, 3, 0.012);
  const NU = 6, NL = 6;
  const teethU = Array.from({ length: NU }, () => add(mouth, toothGeo, M.tooth));
  const teethL = Array.from({ length: NL }, () => add(mouth, toothGeo, M.tooth));
  const tongueHump = add(mouth, new THREE.SphereGeometry(1, 24, 16), M.tongue);

  const lollShape = new THREE.Shape();
  lollShape.moveTo(-0.085, 0.03);
  lollShape.lineTo(-0.085, -0.13);
  lollShape.absarc(0, -0.13, 0.085, Math.PI, Math.PI * 2, false);
  lollShape.lineTo(0.085, 0.03);
  lollShape.closePath();
  const tongueLoll = add(mouth, new THREE.ExtrudeGeometry(lollShape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.011, bevelSize: 0.011, bevelSegments: 4, curveSegments: 16 }), M.tongue);
  add(tongueLoll, new THREE.BoxGeometry(0.009, 0.15, 0.004), M.tongueLine, 0, -0.07, 0.032).castShadow = false;

  // ───────────────────────── arms, hands, mug ─────────────────────────
  const L1 = 0.46, L2 = 0.44;
  const boneGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false);
  boneGeo.translate(0, 0.5, 0);
  const jointGeo = new THREE.SphereGeometry(1, 24, 16);
  const cuffGeo = new THREE.CylinderGeometry(0.113, 0.113, 0.07, 24);
  const makeArm = () => {
    const upper = add(body, boneGeo, M.suit);
    const fore = add(body, boneGeo, M.suit);
    const elbow = add(body, jointGeo, M.suit);
    elbow.scale.setScalar(0.128);
    const cuff = add(body, cuffGeo, M.collar);
    return { upper, fore, elbow, cuff };
  };
  const arms = [makeArm(), makeArm()];

  const _x = V(), _y = V(), _z = V(), _m = new THREE.Matrix4(), X_AXIS = V(1, 0, 0), Z_AXIS = V(0, 0, 1);
  const placeBone = (mesh, a, b, r) => {
    _y.subVectors(b, a);
    const len = _y.length() || 1e-4;
    _y.multiplyScalar(1 / len);
    _z.crossVectors(X_AXIS, _y);
    if (_z.lengthSq() < 1e-6) _z.copy(Z_AXIS);
    _z.normalize();
    _x.crossVectors(_y, _z);
    mesh.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    mesh.position.copy(a);
    mesh.scale.set(r, len, r);
  };
  const _dir = V(), _perp = V(), _elbow = V();
  const solveArm = (arm, S, W, pole) => {
    _dir.subVectors(W, S);
    const d = clamp(_dir.length(), 0.05, (L1 + L2) * 0.999);
    _dir.normalize();
    const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    _perp.copy(pole).addScaledVector(_dir, -pole.dot(_dir)).normalize();
    _elbow.copy(S).addScaledVector(_dir, a).addScaledVector(_perp, h);
    placeBone(arm.upper, S, _elbow, 0.128);
    arm.elbow.position.copy(_elbow);
    placeBone(arm.fore, _elbow, W, 0.106);
    arm.cuff.quaternion.copy(arm.fore.quaternion);
    arm.cuff.position.copy(W).addScaledVector(_dir.subVectors(W, _elbow).normalize(), -0.015);
  };

  // Mug: the label is one canvas wrapped round the cylinder, artwork centred on +Z.
  const MR = 0.185, MH = 0.35;
  const makeMugTexture = () => {
    if (typeof document === "undefined") return null;
    const W = 2048, H = 616; // matches circumference : height
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const c = cv.getContext("2d");
    const INK = "#170b1d", RED = "#d62828", YEL = "#ffd23f", CREAM = "#fffbea";
    c.fillStyle = "#7a3cc8";
    c.fillRect(0, 0, W, H);
    c.fillStyle = "#5a279c";
    c.fillRect(0, 0, W, 30);
    c.fillRect(0, H - 30, W, 30);
    const cx = W / 2, cy = H / 2;

    // comic burst
    c.beginPath();
    const SP = 18;
    for (let i = 0; i < SP * 2; i++) {
      const a = (i / (SP * 2)) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 256 : 292;
      c[i ? "lineTo" : "moveTo"](cx + Math.cos(a) * r * 1.06, cy + Math.sin(a) * r);
    }
    c.closePath();
    c.lineJoin = "round";
    c.fillStyle = YEL;
    c.fill();
    c.lineWidth = 12;
    c.strokeStyle = INK;
    c.stroke();

    // HA HA
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.font = '900 158px Impact, "Arial Black", "Helvetica Neue", Arial, sans-serif';
    const word = (x, y, rot, scale) => {
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      c.scale(scale, scale);
      c.fillStyle = RED;
      c.fillText("HA", 8, 8);
      c.fillStyle = INK;
      c.fillText("HA", 0, 0);
      c.restore();
    };
    word(cx - 112, cy - 118, -0.13, 1);
    word(cx + 112, cy - 126, 0.1, 1.08);

    // jester grin
    const gy = cy - 6;
    const grin = () => {
      c.beginPath();
      c.moveTo(cx - 190, gy + 30);
      c.quadraticCurveTo(cx, gy + 92, cx + 190, gy + 30);
      c.bezierCurveTo(cx + 150, gy + 262, cx - 150, gy + 262, cx - 190, gy + 30);
      c.closePath();
    };
    grin();
    c.lineWidth = 46;
    c.strokeStyle = INK;
    c.stroke();
    c.lineWidth = 32;
    c.strokeStyle = RED;
    c.stroke();
    c.fillStyle = CREAM;
    c.fill();
    c.save();
    grin();
    c.clip();
    c.strokeStyle = INK;
    c.lineWidth = 8;
    for (let x = -156; x <= 156; x += 52) {
      c.beginPath();
      c.moveTo(cx + x, gy);
      c.lineTo(cx + x, gy + 260);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(cx - 190, gy + 30);
    c.quadraticCurveTo(cx, gy + 236, cx + 190, gy + 30);
    c.stroke();
    c.restore();
    grin();
    c.lineWidth = 8;
    c.strokeStyle = INK;
    c.stroke();
    for (const s of [-1, 1]) { // curled corners + dimples
      c.beginPath();
      c.moveTo(cx + s * 196, gy + 34);
      c.quadraticCurveTo(cx + s * 236, gy + 22, cx + s * 232, gy - 22);
      c.lineCap = "round";
      c.lineWidth = 30;
      c.strokeStyle = INK;
      c.stroke();
      c.lineWidth = 17;
      c.strokeStyle = RED;
      c.stroke();
    }

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.anisotropy = 8;
    return tex;
  };

  const mug = new THREE.Group();
  body.add(mug);
  {
    const tex = makeMugTexture();
    const wallMat = vinyl(tex ? 0xffffff : 0x7a3cc8, { map: tex, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 });
    const wall = new THREE.CylinderGeometry(MR, MR, MH, 72, 1, true);
    wall.rotateY(Math.PI); // put texture u = 0.5 on +Z
    add(mug, wall, wallMat);
    add(mug, new THREE.CylinderGeometry(MR * 0.89, MR * 0.89, MH, 48, 1, true), M.mugIn).castShadow = false;
    const rim = new THREE.TorusGeometry(MR * 0.945, MR * 0.058, 12, 64);
    rim.rotateX(Math.PI / 2);
    add(mug, rim, M.mugTrim, 0, MH / 2, 0);
    add(mug, rim, M.mugTrim, 0, -MH / 2, 0);
    const disc = new THREE.CircleGeometry(MR * 0.9, 48);
    disc.rotateX(-Math.PI / 2);
    add(mug, disc, M.coffee, 0, MH / 2 - 0.035, 0).castShadow = false;
    const base = new THREE.CircleGeometry(MR * 0.95, 48);
    base.rotateX(Math.PI / 2);
    add(mug, base, M.mugTrim, 0, -MH / 2, 0);
    const handle = new THREE.TorusGeometry(0.098, 0.036, 16, 32, Math.PI);
    handle.rotateZ(Math.PI / 2);
    add(mug, handle, M.mugTrim, -MR + 0.012, 0, 0);
    // rounded mitt gripping the handle, thumb resting toward the rim
    add(mug, new RoundedBoxGeometry(0.18, 0.23, 0.2, 4, 0.07), M.skin, -(MR + 0.1), -0.005, 0.005);
    const thumb = add(mug, new THREE.CapsuleGeometry(0.042, 0.075, 6, 14), M.skin, -(MR + 0.035), 0.128, 0.02);
    thumb.rotation.z = Math.PI / 2 - 0.25;
  }
  const MUG_WRIST = V(-(MR + 0.12), -0.07, -0.07);
  const MUG_REST = { p: V(-0.44, 0.16, 0.36), r: [0, 0.1, 0.04] }; // rim stays under frame even at full lean
  const MUG_HOLD = { p: V(-0.57, 0.96, 0.62), r: [-0.05, 0.17, 0.09] };
  const MUG_SIP_ROT = [-0.27, 0.05, 0.05];

  // Pointing hand, built looking down its own +Z.
  const pointHand = new THREE.Group();
  body.add(pointHand);
  {
    add(pointHand, new RoundedBoxGeometry(0.21, 0.2, 0.18, 4, 0.07), M.skin);
    const finger = add(pointHand, new THREE.CapsuleGeometry(0.046, 0.23, 6, 16), M.skin, -0.055, 0.04, 0.195);
    finger.rotation.x = Math.PI / 2;
    add(pointHand, new RoundedBoxGeometry(0.13, 0.15, 0.08, 3, 0.035), M.skin, 0.04, -0.012, 0.085); // curled fingers
    const thumb = add(pointHand, new THREE.CapsuleGeometry(0.043, 0.09, 6, 14), M.skin, -0.035, 0.108, 0.03);
    thumb.rotation.set(Math.PI / 2 - 0.35, 0, 0.5);
  }
  const POINT_REST = { p: V(0.6, 0.16, 0.3), d: V(0.1, -0.45, 0.85).normalize() };
  const POINT_AIM = { p: V(0.6, 1.09, 0.72), d: V(-0.46, 0.42, 0.8).normalize() };
  const POLE = [V(-0.8, -0.6, 0), V(0.75, -0.65, 0)];

  // ───────────────────────── pose ─────────────────────────
  const mp = {}; // blended mouth parameters
  const _mouthPos = V(), _mugPos = V(), _wrist = V(), _hp = V(), _hd = V(), _up = V(0, 1, 0), _euler = new THREE.Euler();

  function setPose(opts = {}) {
    const o = { ...CLOWN_POSE_DEFAULTS, ...opts };
    const t = o.time || 0;
    const squint = clamp(o.squint, 0, 1);
    const brow = clamp(o.browAngle, -1, 1);
    const jawDrop = clamp(o.jawDrop, 0, 1);
    const mugRaise = clamp(o.mugRaise, 0, 1);
    const point = clamp(o.pointAtCam, 0, 1);
    const laugh = clamp(o.laughBounce, 0, 1);
    const lean = clamp(o.leanIn, -1, 1);

    // mouth parameters
    const B = MOUTHS[o.mouthShape] || MOUTHS.smirk;
    const A = MOUTHS[o.mouthPrev] || B;
    const mb = smooth(o.mouthBlend);
    for (const k of MOUTH_KEYS) mp[k] = lerp(A[k], B[k], mb);
    const jawY = mp.jaw + jawDrop * 0.42;

    // body
    const shake = laugh * Math.sin(t * 14);
    rig.rotation.x = lean * 0.2;
    rig.position.z = lean * 0.16;
    body.position.y = -LEAN_Y + laugh * 0.028 + shake * 0.022 + Math.sin(t * 1.6) * 0.004;

    headPivot.rotation.set(
      o.headPitch - lean * 0.14 - laugh * 0.2 + shake * 0.03,
      o.headYaw + Math.sin(t * 0.7) * 0.015,
      o.headRoll + laugh * (0.07 + 0.03 * Math.sin(t * 7)),
    );

    // jaw
    jaw.position.y = -jawY;
    sleeve.visible = jawY > 0.002;
    sleeve.scale.y = jawY + 0.03;

    // eyes
    const wide = clamp(mp.wide + jawDrop * 0.3, 0, 1) * (1 - squint);
    const pupilK = o.pupilSize ?? lerp(1, 0.6, wide);
    capRing.setTheta(0.6 * pupilK);
    capIris.setTheta(0.52 * pupilK);
    capPupil.setTheta(0.27 * pupilK);
    const edgeU = clamp(lerp(0.93, 0.62, squint) - Math.max(0, brow) * 0.26 + wide * 0.05, 0.3, 0.985);
    const edgeL = Math.min(lerp(-0.97, 0.34, squint), edgeU - 0.2);
    const eyeScale = 1 + wide * 0.13;
    for (const e of eyes) {
      e.root.scale.set(eyeScale, eyeScale, 0.5 * eyeScale);
      e.gaze.rotation.set(-clamp(o.eyeY, -1, 1) * 0.42, clamp(o.eyeX, -1, 1) * 0.5, 0);
      e.lidU.rotation.x = -Math.asin(edgeU);
      e.lidL.rotation.x = -Math.asin(edgeL);
      // brows: -1 raised and worried, +1 dropped into a V; `cock` hikes the +X brow
      const cock = mp.cock * e.sx;
      const by = EYE_Y + 0.182 + (brow < 0 ? -brow * 0.058 : -brow * 0.034) + wide * 0.012 + (cock > 0 ? cock * 0.036 : cock * 0.012);
      const rot = (brow > 0 ? brow * 0.4 : brow * 0.16) - (cock > 0 ? cock * 0.14 : cock * 0.08);
      e.brow.position.y = by;
      e.brow.rotation.z = rot * e.sx;
    }

    // mouth curves
    const { w, n } = mp;
    const expo = 2 / n;
    const downT = mp.down + jawY;
    const base = (u) => mp.y + mp.smile * u * u + mp.tilt * u;
    const sup = (u) => Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), n)), 1 / n);
    const yU = (u) => base(u) + mp.up * sup(u);
    const yL = (u) => base(u) - downT * sup(u);
    const inPos = inGeo.attributes.position.array;
    for (let i = 0; i <= LM; i++) {
      const th = Math.PI * (1 - i / LM);
      const c = Math.cos(th), s = Math.pow(Math.max(0, Math.sin(th)), expo);
      const u = Math.sign(c) * Math.pow(Math.abs(c), expo);
      const x = mp.x + w * u, b = base(u);
      lipU.pts[i * 2] = x; lipU.pts[i * 2 + 1] = b + mp.up * s;
      lipL.pts[i * 2] = x; lipL.pts[i * 2 + 1] = b - downT * s;
      inPos.set([x, b + mp.up * s, 0.003, x, b - downT * s, 0.003], i * 6);
    }
    inGeo.attributes.position.needsUpdate = true;
    writeLip(lipU, mp.lip);
    writeLip(lipL, mp.lip);
    corners.forEach((cn, i) => {
      const u = i ? 1 : -1;
      cn.position.set(mp.x + w * u, base(u), LIP_Z);
      cn.scale.set(mp.lip * 1.22, mp.lip * 1.22, mp.lip * 1.1);
    });

    const gap0 = mp.up + downT;
    const mid = (yU(0) + yL(0)) / 2;
    throat.visible = gap0 > 0.16;
    throat.position.set(mp.x, mid - gap0 * 0.04, 0.0045);
    throat.scale.set(w * 0.56, gap0 * 0.27, 1);

    const lipIn = mp.lip * 0.8;
    const slope = (f, u) => (f(Math.min(1, u + 0.02)) - f(Math.max(-1, u - 0.02))) / (0.04 * w);
    teethU.forEach((tooth, i) => {
      const u = -0.8 + (1.6 * (i + 0.5)) / NU;
      const gap = gap0 * sup(u) - 2 * lipIn;
      const vis = Math.min(0.078 * mp.teethU, mp.fill * gap);
      tooth.visible = vis > 0.006;
      if (!tooth.visible) return;
      const h = vis + lipIn;
      tooth.scale.set(((1.6 * w) / NU) * 0.9 / TOOTH_W, h / TOOTH_H, 1);
      tooth.position.set(mp.x + w * u, yU(u) - h / 2, 0.013);
      tooth.rotation.z = Math.atan(slope(yU, u)) * 0.7;
    });
    teethL.forEach((tooth, i) => {
      const u = -0.72 + (1.44 * (i + 0.5)) / NL;
      const gap = gap0 * sup(u) - 2 * lipIn;
      const vis = Math.min(0.062 * mp.teethL, 0.3 * gap);
      tooth.visible = vis > 0.006;
      if (!tooth.visible) return;
      const h = vis + lipIn;
      tooth.scale.set(((1.44 * w) / NL) * 0.88 / TOOTH_W, h / TOOTH_H, 1.1);
      tooth.position.set(mp.x + w * u, yL(u) + h / 2, 0.015);
      tooth.rotation.z = Math.atan(slope(yL, u)) * 0.7;
    });

    const humpR = Math.min(0.06, 0.3 * gap0) * mp.tongue;
    tongueHump.visible = humpR > 0.008;
    tongueHump.position.set(mp.x, yL(0) + mp.lip * 0.5 + humpR * 0.3, 0.008);
    tongueHump.scale.set(w * 0.55, humpR, 0.02);

    const loll = mp.loll * (0.25 + 0.75 * jawDrop) * smooth((gap0 - 0.12) / 0.1);
    tongueLoll.visible = loll > 0.03;
    tongueLoll.position.set(mp.x + 0.018, yL(0) + 0.022, 0.05);
    tongueLoll.scale.set(lerp(0.8, 1, loll), Math.max(0.05, loll), 1);
    tongueLoll.rotation.z = 0.1;

    // mug hand: rest → chest hold → rim at the lower lip
    _mouthPos.set(0, -0.255, HZ).add(head.position).applyEuler(headPivot.rotation).add(headPivot.position);
    const sipP = _mouthPos.add(_hp.set(-0.025, -MH / 2 - 0.03, MR + 0.045));
    let rot;
    if (mugRaise <= 0.65) {
      const k = smooth(mugRaise / 0.65);
      _mugPos.lerpVectors(MUG_REST.p, MUG_HOLD.p, k);
      _mugPos.x -= Math.sin(k * Math.PI) * 0.05; // small outward arc on the way up
      rot = MUG_REST.r.map((v, i) => lerp(v, MUG_HOLD.r[i], k));
    } else {
      const k = smooth((mugRaise - 0.65) / 0.35);
      _mugPos.lerpVectors(MUG_HOLD.p, sipP, k);
      rot = MUG_HOLD.r.map((v, i) => lerp(v, MUG_SIP_ROT[i], k));
    }
    mug.position.copy(_mugPos);
    mug.rotation.set(rot[0], rot[1], rot[2]);
    _wrist.copy(MUG_WRIST).applyEuler(mug.rotation).add(mug.position);
    solveArm(arms[0], SHOULDER[0], _wrist, POLE[0]);

    // pointing hand
    const pk = smooth(point);
    _hp.lerpVectors(POINT_REST.p, POINT_AIM.p, pk);
    _hp.y += Math.sin(pk * Math.PI) * 0.06;
    _hd.lerpVectors(POINT_REST.d, POINT_AIM.d, pk).normalize();
    _x.crossVectors(_up, _hd).normalize();
    _y.crossVectors(_hd, _x);
    pointHand.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _hd));
    pointHand.position.copy(_hp);
    _wrist.copy(_hp).addScaledVector(_hd, -0.1).addScaledVector(_y, -0.02);
    solveArm(arms[1], SHOULDER[1], _wrist, POLE[1]);
  }

  setPose();
  return { group, setPose };
}
