/**
 * exec.js — chunky vinyl-toy board executives (chest-up busts, facing +Z).
 *
 * No imports. The caller passes in THREE and RoundedBoxGeometry:
 *
 *   import * as THREE from "three";
 *   import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
 *   const exec = createExec(THREE, RoundedBoxGeometry, "cfo"); // "cfo" | "vp" | "director"
 *   scene.add(exec.group);
 *   exec.setPose({ reaction: "stunned", eyeX: 0.2 });
 *
 * Framing: head centre sits at (0, 1.55, 0). The bust fits a camera at (0, 1.52, 3.35)
 * looking at (0, 1.48, 0) with FOV ~34. Move/scale `group` freely.
 *
 * setPose(opts) is a pure function of `opts` (no state carried between calls):
 *
 *   reaction    "deadpan" | "bored" | "smirk" | "laugh" | "facepalm" | "stunned" | "impressed"   (default "deadpan")
 *   eyeX        -1..+1. 0 = straight at a camera on +Z. +1 = pupils toward world +X
 *               (viewer's right, the character's own left). -1 = viewer's left.
 *   eyeY        -1..+1. +1 = up, -1 = down.
 *   headYaw     radians. + turns the face toward world +X (viewer's right).
 *   headPitch   radians. + tips the chin down, - looks up.
 *   headRoll    radians. + tilts the top of the head toward world -X (viewer's left).
 *   nod         -1..+1. +1 = chin down ~0.2 rad plus a small forward lean, -1 = head back.
 *   laughBounce 0..1 laugh intensity: shoulders shrug up, head tips back. With `time` it shakes at ~3 Hz;
 *               without `time` you get the peak of the shake.
 *   time        seconds, optional. Adds breathing, micro head sway, blinks, the laugh shake and,
 *               for "impressed", a built-in slow approving nod. Omit for a frozen pose.
 *
 * Optional extras:
 *   reactionFrom / reactionMix   blend from another reaction (mix 0 = from, 1 = `reaction`).
 *   gazeBias                     default true. "bored" and "smirk" add a small side glance on top of
 *                                eyeX/eyeY. Pass false for raw eye control.
 *
 * Reactions also move the head a little by themselves (facepalm tips it into the hand, laugh throws
 * it back). headYaw/headPitch/headRoll add on top of that.
 */

export const EXEC_VARIANTS = ["cfo", "vp", "director"];
export const EXEC_REACTIONS = ["deadpan", "bored", "smirk", "laugh", "facepalm", "stunned", "impressed"];

// Head half-extents and face layout, in head-local units (head centre = origin).
const HW = 0.53, HH = 0.5, HD = 0.47, HEAD_R = 0.17;
const HEAD_Y = 1.55, NECK_Y = 1.07;
const EYE_X = 0.235, EYE_Y = 0.05, BROW_Y = 0.285, MOUTH_Y = -0.335;
const MOUTH_W = 0.56, MOUTH_H = 0.28, MOUTH_PX = 512;

const VARIANTS = {
  cfo: {
    skin: 0xecc09f, hair: 0x6c717b, hairAlt: 0xb9bec7, brow: 0x4a4e57, iris: 0x48698a,
    suit: 0x1c2b4d, lapel: 0x27396a, shirt: 0xf4f5f7, tie: 0x7c1f30, lip: "#2b1512",
    torsoW: 0.96, eye: [0.145, 0.158], lash: 0.06,
    browW: 0.2, browH: 0.058, browY: 0, browTilt: 0, browAsym: 0, mouthScale: 1, seed: 0.0,
  },
  vp: {
    skin: 0xb67a50, hair: 0x2a1912, hairAlt: 0x2a1912, brow: 0x23130d, iris: 0x3d2416,
    suit: 0x414851, lapel: 0x525b66, shirt: 0xefe5cf, tie: null, lip: "#5e1a26",
    torsoW: 0.88, eye: [0.15, 0.17], lash: 0.085,
    browW: 0.19, browH: 0.042, browY: 0.004, browTilt: 0.05, browAsym: 0, mouthScale: 1, seed: 1.7,
  },
  director: {
    skin: 0xdca173, hair: 0x3b2416, hairAlt: 0x45291a, brow: 0x2c1a10, iris: 0x4a3a22,
    suit: 0x454b3a, lapel: 0x565d48, shirt: 0xc2d9ef, tie: 0x2c3856, lip: "#2b1512",
    torsoW: 0.98, eye: [0.148, 0.156], lash: 0.065,
    browW: 0.21, browH: 0.068, browY: -0.006, browTilt: -0.05, browAsym: 0.01, mouthScale: 0.92, seed: 3.1,
  },
};

/*
 * Reaction targets. All numeric so reactions can be blended.
 *   lidU / lidL  fraction of the eye covered by the upper / lower lid (0 open .. 1 shut)
 *   browY        brow lift, browTilt: + inner ends up (pained), - inner ends down (stern)
 *   browAsym     extra lift on the viewer's-right brow
 *   eye / pupil / spark  eye, iris and highlight scale
 *   gx / gy      built-in gaze bias
 *   mw mo mc ma mr  mouth half-width, opening, smile curve, corner tilt, roundness
 *   pitch yaw roll lean  built-in head and bust offsets
 *   hand         facepalm hand raise, gDrop/gRoll: glasses slip, autoNod: nod amplitude with `time`
 */
const REACTIONS = {
  deadpan:   { lidU: 0.30, lidL: 0.00, browY: -0.020, browTilt: -0.03, browAsym: 0.000, eye: 1.00, pupil: 1.00, spark: 1.0, gx: 0.00, gy: 0.00, mw: 0.112, mo: 0.000, mc: 0.000, ma: 0.000, mr: 0.0, mx: 0.000, teeth: 0, tongue: 0.0, tick: 0, pitch: 0.00, yaw: 0.00, roll: 0.00, lean: 0.00, hand: 0, gDrop: 0.000, gRoll: 0.00, autoNod: 0.0 },
  bored:     { lidU: 0.50, lidL: 0.06, browY: -0.004, browTilt: 0.10, browAsym: 0.000, eye: 1.00, pupil: 1.00, spark: 0.8, gx: 0.50, gy: -0.10, mw: 0.072, mo: 0.000, mc: -0.010, ma: 0.000, mr: 0.0, mx: 0.022, teeth: 0, tongue: 0.0, tick: 0, pitch: 0.05, yaw: 0.00, roll: 0.08, lean: 0.00, hand: 0, gDrop: 0.000, gRoll: 0.00, autoNod: 0.0 },
  smirk:     { lidU: 0.34, lidL: 0.14, browY: 0.000, browTilt: -0.10, browAsym: 0.050, eye: 1.00, pupil: 1.00, spark: 1.1, gx: 0.18, gy: 0.00, mw: 0.125, mo: 0.000, mc: 0.012, ma: 0.022, mr: 0.0, mx: 0.010, teeth: 0, tongue: 0.0, tick: 1, pitch: 0.00, yaw: 0.05, roll: -0.05, lean: 0.00, hand: 0, gDrop: 0.000, gRoll: 0.00, autoNod: 0.0 },
  laugh:     { lidU: 0.27, lidL: 0.77, browY: 0.040, browTilt: 0.10, browAsym: 0.000, eye: 1.00, pupil: 1.00, spark: 1.0, gx: 0.00, gy: 0.00, mw: 0.185, mo: 0.165, mc: 0.032, ma: 0.000, mr: 0.2, mx: 0.000, teeth: 1, tongue: 1.0, tick: 0, pitch: -0.10, yaw: 0.00, roll: 0.00, lean: 0.00, hand: 0, gDrop: 0.000, gRoll: 0.00, autoNod: 0.0 },
  facepalm:  { lidU: 0.75, lidL: 0.00, browY: -0.012, browTilt: 0.30, browAsym: 0.000, eye: 1.00, pupil: 1.00, spark: 1.0, gx: 0.00, gy: -0.30, mw: 0.105, mo: 0.000, mc: -0.022, ma: 0.000, mr: 0.0, mx: 0.000, teeth: 0, tongue: 0.0, tick: 0, pitch: 0.24, yaw: -0.06, roll: 0.05, lean: 0.03, hand: 1, gDrop: 0.000, gRoll: 0.00, autoNod: 0.0 },
  stunned:   { lidU: 0.00, lidL: 0.00, browY: 0.055, browTilt: 0.10, browAsym: 0.000, eye: 1.14, pupil: 0.68, spark: 1.2, gx: 0.00, gy: 0.00, mw: 0.078, mo: 0.150, mc: 0.000, ma: 0.000, mr: 1.0, mx: 0.000, teeth: 0, tongue: 0.5, tick: 0, pitch: -0.05, yaw: 0.00, roll: 0.00, lean: -0.03, hand: 0, gDrop: 0.045, gRoll: 0.07, autoNod: 0.0 },
  impressed: { lidU: 0.04, lidL: 0.10, browY: 0.050, browTilt: 0.04, browAsym: 0.000, eye: 1.05, pupil: 1.08, spark: 1.6, gx: 0.00, gy: 0.00, mw: 0.135, mo: 0.000, mc: 0.030, ma: 0.004, mr: 0.0, mx: 0.000, teeth: 0, tongue: 0.0, tick: 0, pitch: 0.00, yaw: 0.00, roll: 0.00, lean: 0.00, hand: 0, gDrop: 0.000, gRoll: 0.00, autoNod: 0.35 },
};
const REACTION_KEYS = Object.keys(REACTIONS.deadpan);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const lidAngle = (f) => Math.acos(1 - 2 * clamp(f, 0, 1));
const cssHex = (hex) => "#" + hex.toString(16).padStart(6, "0");

function makeCanvas(w, h) {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

/** Spherical cap of a unit sphere, apex at the origin pointing +Z, rim falling away to -Z. */
function capGeometry(THREE, angle, rings = 8, segs = 40) {
  const pos = [0, 0, 0], nor = [0, 0, 1], idx = [];
  const maxRho = Math.sin(angle);
  for (let r = 1; r <= rings; r++) {
    const rho = (maxRho * r) / rings;
    const z = Math.sqrt(1 - rho * rho);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const x = rho * Math.cos(a), y = rho * Math.sin(a);
      pos.push(x, y, z - 1);
      nor.push(x, y, z);
    }
  }
  for (let s = 0; s < segs; s++) idx.push(0, 1 + s, 1 + ((s + 1) % segs));
  for (let r = 1; r < rings; r++) {
    const a0 = 1 + (r - 1) * segs, b0 = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const s1 = (s + 1) % segs;
      idx.push(a0 + s, b0 + s, b0 + s1, a0 + s, b0 + s1, a0 + s1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Parametric mouth, drawn in head units with +Y up. Closed mouths are a stroke, open ones a filled shape. */
function drawMouth(ctx, p, style) {
  const S = MOUTH_PX / MOUTH_W;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, MOUTH_PX, MOUTH_PX * (MOUTH_H / MOUTH_W));
  ctx.setTransform(S, 0, 0, -S, MOUTH_PX / 2, (MOUTH_PX * (MOUTH_H / MOUTH_W)) / 2);

  if (style.patch) {
    // Skin window in the beard so the mouth keeps its contrast.
    const x0 = -0.215, x1 = 0.215, y0 = -0.108, y1 = 0.098, r = 0.05;
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.lineTo(x1 - r, y0); ctx.quadraticCurveTo(x1, y0, x1, y0 + r);
    ctx.lineTo(x1, y1 - r); ctx.quadraticCurveTo(x1, y1, x1 - r, y1);
    ctx.lineTo(x0 + r, y1); ctx.quadraticCurveTo(x0, y1, x0, y1 - r);
    ctx.lineTo(x0, y0 + r); ctx.quadraticCurveTo(x0, y0, x0 + r, y0);
    ctx.closePath();
    ctx.fillStyle = style.patch;
    ctx.fill();
  }

  const w = p.mw, c = p.mc, o = Math.max(0, p.mo), r = clamp(p.mr, 0, 1);
  const tf = 0.12 + 0.38 * r; // how much of the opening sits above the centre line
  const L = [-w, c - p.ma], R = [w, c + p.ma];
  const T = [0, -c + o * tf], B = [0, -c - o * (1 - tf)];
  const shift = -(Math.max(L[1], R[1], T[1]) + B[1]) / 2;
  for (const q of [L, R, T, B]) { q[0] += p.mx; q[1] += shift; }

  // Corner -> mid control points: parabola when r = 0, ellipse quadrant when r = 1.
  const cm = (C, M) => {
    const dx = M[0] - C[0], dy = M[1] - C[1];
    const a = (1 - r) / 3, b = (2 / 3) * (1 - r) + 0.5523 * r, k = (1 - r) / 3 + 0.5523 * r;
    return [[C[0] + dx * a, C[1] + dy * b], [M[0] - dx * k, M[1]]];
  };
  const top = () => {
    ctx.moveTo(L[0], L[1]);
    let [a, b] = cm(L, T);
    ctx.bezierCurveTo(a[0], a[1], b[0], b[1], T[0], T[1]);
    [a, b] = cm(R, T);
    ctx.bezierCurveTo(b[0], b[1], a[0], a[1], R[0], R[1]);
  };
  const full = () => {
    ctx.beginPath();
    top();
    let [a, b] = cm(R, B);
    ctx.bezierCurveTo(a[0], a[1], b[0], b[1], B[0], B[1]);
    [a, b] = cm(L, B);
    ctx.bezierCurveTo(b[0], b[1], a[0], a[1], L[0], L[1]);
    ctx.closePath();
  };

  if (o > 0.004) {
    full();
    ctx.fillStyle = "#2a0d10";
    ctx.fill();
    ctx.save();
    full();
    ctx.clip();
    if (p.tongue > 0.01) {
      ctx.beginPath();
      ctx.ellipse(T[0], B[1] + o * 0.14, w * 0.58, o * 0.36 * clamp(p.tongue, 0, 1), 0, 0, Math.PI * 2);
      ctx.fillStyle = "#e46a78";
      ctx.fill();
    }
    if (p.teeth > 0.01) {
      ctx.translate(0, -o * 0.3 * clamp(p.teeth, 0, 1));
      ctx.beginPath();
      top();
      ctx.lineTo(R[0] + 0.05, 1);
      ctx.lineTo(L[0] - 0.05, 1);
      ctx.closePath();
      ctx.fillStyle = "#fbfaf6";
      ctx.fill();
    }
    ctx.restore();
  }
  full();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.lineWidth = 0.028 - 0.009 * clamp(o / 0.08, 0, 1);
  ctx.strokeStyle = style.lip;
  ctx.stroke();

  if (p.tick > 0.02) {
    // Cheek crease at the raised corner of a smirk.
    ctx.globalAlpha = clamp(p.tick, 0, 1);
    ctx.beginPath();
    ctx.moveTo(R[0] + 0.024, R[1] - 0.03);
    ctx.quadraticCurveTo(R[0] + 0.05, R[1] + 0.008, R[0] + 0.02, R[1] + 0.042);
    ctx.lineWidth = 0.013;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

function drawLens(ctx, px) {
  const c = px / 2, R = px / 2;
  ctx.clearRect(0, 0, px, px);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, R - 1, 0, Math.PI * 2);
  ctx.clip();
  const g = ctx.createRadialGradient(c, c, R * 0.35, c, c, R);
  g.addColorStop(0, "rgba(235,245,255,0.02)");
  g.addColorStop(1, "rgba(235,245,255,0.20)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, px, px);
  // Two slanted glints, kept in the upper-left so they never sit on the pupil.
  ctx.translate(c - R * 0.44, c - R * 0.5);
  ctx.rotate(-0.72);
  ctx.fillStyle = "rgba(255,255,255,0.78)";
  for (const [x, len, th] of [[-0.02, 0.56, 0.1], [0.2, 0.3, 0.055]]) {
    const w = R * len, h = R * th, y = x * R;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + h / 2, y - h / 2);
    ctx.lineTo(w / 2 - h / 2, y - h / 2);
    ctx.arc(w / 2 - h / 2, y, h / 2, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(-w / 2 + h / 2, y + h / 2);
    ctx.arc(-w / 2 + h / 2, y, h / 2, Math.PI / 2, -Math.PI / 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Salt-and-pepper strands: a dark grey base combed through with silver. Deterministic. */
function drawStrands(ctx, w, h, base, lights, dark) {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = "round";
  for (let i = 0; i < 52; i++) {
    const x = (rnd() * 1.5 - 0.25) * w, lean = (0.42 + rnd() * 0.2) * h;
    const silver = rnd() < 0.72;
    ctx.strokeStyle = silver ? lights[Math.floor(rnd() * lights.length)] : dark;
    ctx.globalAlpha = silver ? 0.4 + rnd() * 0.4 : 0.5;
    ctx.lineWidth = silver ? 3 + rnd() * 9 : 4 + rnd() * 6;
    ctx.beginPath();
    ctx.moveTo(x, -8);
    ctx.quadraticCurveTo(x + lean * 0.35, h * 0.5, x + lean, h + 8);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function createExec(THREE, RoundedBoxGeometry, variant = "cfo") {
  const V = VARIANTS[variant];
  if (!V) throw new Error(`createExec: unknown variant "${variant}" (use ${EXEC_VARIANTS.join(", ")})`);

  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  // ---- materials ---------------------------------------------------------
  const vinyl = (color, roughness = 0.5, extra = {}) =>
    track(new THREE.MeshPhysicalMaterial({ color, roughness, metalness: 0, clearcoat: 0.18, clearcoatRoughness: 0.45, ...extra }));
  const skinColor = new THREE.Color(V.skin);
  const M = {
    skin: vinyl(V.skin, 0.5),
    lid: vinyl(skinColor.clone().multiplyScalar(0.95), 0.5),
    crease: vinyl(skinColor.clone().multiplyScalar(0.62), 0.6),
    hair: vinyl(V.hair, variant === "cfo" ? 0.44 : 0.33, { clearcoat: variant === "cfo" ? 0.25 : 0.55, clearcoatRoughness: 0.3 }),
    hairAlt: vinyl(V.hairAlt, 0.42, { clearcoat: 0.25 }),
    brow: vinyl(V.brow, 0.5),
    suit: vinyl(V.suit, 0.55, { clearcoat: 0.08 }),
    lapel: vinyl(V.lapel, 0.5, { clearcoat: 0.1 }),
    shirt: vinyl(V.shirt, 0.5),
    tie: vinyl(V.tie ?? 0x000000, 0.42, { clearcoat: 0.3 }),
    sclera: vinyl(0xf8f5ef, 0.22, { clearcoat: 0.7, clearcoatRoughness: 0.15 }),
    iris: vinyl(V.iris, 0.25, { clearcoat: 0.8, clearcoatRoughness: 0.1 }),
    pupil: vinyl(0x0d0b0c, 0.12, { clearcoat: 1, clearcoatRoughness: 0.05 }),
    lash: vinyl(0x1a1210, 0.5),
    glint: track(new THREE.MeshBasicMaterial({ color: 0xffffff })),
    // Not fully metallic, with a little emissive, so the gold still reads without an environment map.
    gold: track(new THREE.MeshStandardMaterial({ color: 0xe7b54a, roughness: 0.26, metalness: 0.62, emissive: 0x4a3206, emissiveIntensity: 0.55 })),
  };

  // ---- builders ----------------------------------------------------------
  const box = (parent, mat, w, h, d, r, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 4) => {
    const m = new THREE.Mesh(track(new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2, h / 2, d / 2))), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const mesh = (parent, geo, mat, x = 0, y = 0, z = 0, shadow = true) => {
    const m = new THREE.Mesh(track(geo), mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = shadow;
    parent.add(m);
    return m;
  };
  /** Bevelled flat plate from a 2D outline (XY), front face toward +Z. */
  const plate = (parent, mat, pts, depth, bevel, z, mirror = false) => {
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(mirror ? -x : x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 3 });
    return mesh(parent, g, mat, 0, 0, z);
  };

  // ---- rig ---------------------------------------------------------------
  const group = new THREE.Group();
  group.name = `exec-${variant}`;
  const BUST_PIVOT = 0.3;
  const bust = new THREE.Group(); // leans about a point below the frame
  bust.position.y = BUST_PIVOT;
  group.add(bust);
  const body = new THREE.Group();
  body.position.y = -BUST_PIVOT;
  bust.add(body);
  const headPivot = new THREE.Group();
  headPivot.rotation.order = "YXZ";
  bust.add(headPivot);
  const head = new THREE.Group();
  head.position.y = HEAD_Y - NECK_Y;
  headPivot.add(head);

  // ---- body --------------------------------------------------------------
  const TW = V.torsoW, TZ = 0.29;
  box(body, M.suit, TW, 0.98, 0.58, 0.08, 0, 0.49, 0);
  const armX = TW / 2 + 0.115;
  const arms = [-1, 1].map((s) => box(body, M.suit, 0.25, 0.8, 0.38, 0.11, s * armX, 0.555, 0, 0, 0, -s * 0.04));
  mesh(body, new THREE.CylinderGeometry(0.17, 0.185, 0.22, 28), M.skin, 0, 1.0, 0);

  const turtleneck = variant === "vp";
  const vw = turtleneck ? 0.2 : 0.17, apex = turtleneck ? 0.56 : 0.6;
  plate(body, M.shirt, [[-vw, 0.957], [vw, 0.957], [0, apex]], 0.006, 0.004, TZ - 0.002);
  const lapel = [[vw - 0.006, 0.957], [0.3, 0.957], [0.375, 0.845], [0.3, 0.812], [0.39, 0.772], [0.035, apex - 0.05], [0.003, apex]];
  plate(body, M.lapel, lapel, 0.02, 0.008, TZ);
  plate(body, M.lapel, lapel, 0.02, 0.008, TZ, true);

  if (turtleneck) {
    for (const [r, tube, y] of [[0.2, 0.052, 0.985], [0.188, 0.046, 1.055]]) {
      const t = mesh(body, new THREE.TorusGeometry(r, tube, 14, 40), M.shirt, 0, y, 0);
      t.rotation.x = Math.PI / 2;
    }
  } else {
    mesh(body, new THREE.CylinderGeometry(0.215, 0.22, 0.09, 32), M.shirt, 0, 1.0, 0);
    plate(body, M.tie, [[-0.036, 0.87], [0.036, 0.87], [0.084, 0.5], [0, 0.42], [-0.084, 0.5]], 0.014, 0.006, TZ + 0.004);
    plate(body, M.tie, [[-0.06, 0.957], [0.06, 0.957], [0.041, 0.862], [-0.041, 0.862]], 0.028, 0.007, TZ + 0.004);
    // Collar wings lean back toward the neck so they hug the collar band.
    const collar = new THREE.Group();
    collar.position.set(0, 0.995, 0.25);
    collar.rotation.x = -0.4;
    body.add(collar);
    const wing = [[0.012, -0.005], [0.197, 0.008], [0.128, -0.128]];
    plate(collar, M.shirt, wing, 0.012, 0.007, 0);
    plate(collar, M.shirt, wing, 0.012, 0.007, 0, true);
  }

  // ---- head --------------------------------------------------------------
  box(head, M.skin, HW * 2, HH * 2, HD * 2, HEAD_R, 0, 0, 0, 0, 0, 0, 6);
  // The VP's ears sit forward so they (and the studs) show in front of the bob.
  const earZ = variant === "vp" ? 0.375 : 0.19;
  const earX = variant === "director" ? 0.575 : variant === "vp" ? 0.558 : 0.562;
  for (const s of [-1, 1]) box(head, M.skin, 0.09, 0.17, variant === "vp" ? 0.1 : 0.12, 0.04, s * earX, -0.02, earZ);
  box(head, M.lid, 0.085, 0.072, 0.07, 0.034, 0, variant === "director" ? -0.105 : -0.12, HD + 0.02);

  // Eyes: a flattened ball with real lids that roll over it, so every reaction keeps a clean shape.
  const [ERX, ERY] = V.eye, ERZ = 0.065;
  const scleraGeo = new THREE.SphereGeometry(1, 40, 24);
  const lidGeoU = new THREE.SphereGeometry(1.075, 40, 16, Math.PI, Math.PI);
  const lidGeoL = new THREE.SphereGeometry(1.045, 40, 16, Math.PI, Math.PI);
  const lashGeo = new THREE.TorusGeometry(1.06, V.lash, 8, 40, Math.PI);
  const creaseGeo = new THREE.TorusGeometry(1.035, 0.03, 6, 40, Math.PI);
  const irisGeo = capGeometry(THREE, 0.6), pupilGeo = capGeometry(THREE, 0.4);
  const hlGeo = capGeometry(THREE, 0.17, 4, 24), hl2Geo = capGeometry(THREE, 0.075, 3, 16);
  const eyes = [-1, 1].map((side) => {
    const eye = new THREE.Group();
    eye.position.set(side * EYE_X, EYE_Y, HD + 0.002);
    head.add(eye);
    mesh(eye, scleraGeo, M.sclera, 0, 0, 0, false);
    const gaze = new THREE.Group();
    eye.add(gaze);
    const iris = mesh(gaze, irisGeo, M.iris, 0, 0, 1.012, false);
    const pupil = mesh(gaze, pupilGeo, M.pupil, 0, 0, 1.024, false);
    const hlPivot = new THREE.Group();
    hlPivot.rotation.set(-0.3, -0.3, 0);
    gaze.add(hlPivot);
    const hl = mesh(hlPivot, hlGeo, M.glint, 0, 0, 1.036, false);
    const hl2Pivot = new THREE.Group();
    hl2Pivot.rotation.set(0.3, 0.32, 0);
    gaze.add(hl2Pivot);
    mesh(hl2Pivot, hl2Geo, M.glint, 0, 0, 1.036, false);
    const upper = mesh(eye, lidGeoU, M.lid, 0, 0, 0, false);
    const lash = mesh(upper, lashGeo, M.lash, 0, 0, 0, false);
    if (variant === "vp") {
      // Small lash wing at the outer corner, fixed to the eye so it reads the same open or shut.
      const flick = box(eye, M.lash, 0.3, 0.1, 0.3, 0.04, side * 1.13, 0.2, 0.05, 0, 0, side * 0.6, 2);
      flick.castShadow = flick.receiveShadow = false;
    }
    const lower = mesh(eye, lidGeoL, M.lid, 0, 0, 0, false);
    const crease = mesh(lower, creaseGeo, M.crease, 0, 0, 0, false);
    crease.rotation.z = Math.PI;
    return { eye, gaze, iris, pupil, hl, upper, lower, lash };
  });
  for (const g of [scleraGeo, lidGeoU, lidGeoL, lashGeo, creaseGeo, irisGeo, pupilGeo, hlGeo, hl2Geo]) track(g);

  const brows = [-1, 1].map((side) => box(head, M.brow, V.browW, V.browH, 0.055, V.browH / 2, side * EYE_X, BROW_Y, HD + 0.024));

  // Mouth: parametric canvas decal on the flat front of the face (or on the beard).
  const mouthCanvas = makeCanvas(MOUTH_PX, MOUTH_PX * (MOUTH_H / MOUTH_W));
  const mouthCtx = mouthCanvas.getContext("2d");
  const mouthTex = track(new THREE.CanvasTexture(mouthCanvas));
  mouthTex.colorSpace = THREE.SRGBColorSpace;
  mouthTex.anisotropy = 8;
  const mouthStyle = { lip: V.lip, patch: variant === "director" ? cssHex(V.skin) : null };
  const mouth = mesh(head, new THREE.PlaneGeometry(MOUTH_W, MOUTH_H),
    track(new THREE.MeshStandardMaterial({ map: mouthTex, transparent: true, roughness: 0.55, depthWrite: false })),
    0, MOUTH_Y, variant === "director" ? 0.494 : HD + 0.004, false);
  mouth.receiveShadow = true;
  mouth.renderOrder = 2;
  let mouthKey = "";

  // ---- hair, beard, accessories -------------------------------------------
  let glasses = null;
  if (variant === "cfo") {
    box(head, M.hair, 1.15, 0.66, 0.66, 0.2, 0, 0.215, -0.205);
    const strands = makeCanvas(512, 256);
    drawStrands(strands.getContext("2d"), 512, 256, cssHex(V.hair), ["#c3c8d0", "#dfe3e9", "#eef0f4"], "#4d525b");
    const strandTex = track(new THREE.CanvasTexture(strands));
    strandTex.colorSpace = THREE.SRGBColorSpace;
    strandTex.anisotropy = 8;
    M.hair.map = strandTex; // silver flecks combed through the grey
    M.hair.color.set(0xffffff);
    box(head, M.hair, 0.86, 0.26, 1.03, 0.1, 0.165, 0.5, 0, 0, 0, -0.05); // big sweep
    box(head, M.hair, 0.36, 0.21, 1.02, 0.09, -0.415, 0.47, 0, 0, 0, 0.07); // short side of the part
    for (const s of [-1, 1]) box(head, M.hairAlt, 0.07, 0.3, 0.26, 0.03, s * 0.548, 0.25, 0.22); // lighter temples

    glasses = new THREE.Group();
    glasses.position.set(0, EYE_Y - 0.01, HD + 0.1);
    head.add(glasses);
    const ringGeo = new THREE.TorusGeometry(0.19, 0.0135, 12, 64);
    const lensGeo = new THREE.CircleGeometry(0.178, 48);
    const lensCanvas = makeCanvas(256, 256);
    drawLens(lensCanvas.getContext("2d"), 256);
    const lensTex = track(new THREE.CanvasTexture(lensCanvas));
    lensTex.colorSpace = THREE.SRGBColorSpace;
    const lensMat = track(new THREE.MeshBasicMaterial({ map: lensTex, transparent: true, depthWrite: false }));
    for (const s of [-1, 1]) {
      mesh(glasses, ringGeo, M.gold, s * EYE_X, 0, 0);
      const lens = mesh(glasses, lensGeo, lensMat, s * EYE_X, 0, -0.003, false);
      lens.renderOrder = 5;
      box(glasses, M.gold, 0.14, 0.03, 0.03, 0.012, s * 0.485, 0.03, -0.006, 0, 0, 0, 2);
      box(glasses, M.gold, 0.022, 0.028, 0.5, 0.01, s * 0.549, 0.03, -0.25, 0, 0, 0, 2);
    }
    mesh(glasses, new THREE.TorusGeometry(0.047, 0.0115, 8, 20, Math.PI), M.gold, 0, 0.035, 0);
    track(ringGeo); track(lensGeo);
  } else if (variant === "vp") {
    box(head, M.hair, 1.28, 0.4, 0.94, 0.2, 0, 0.49, -0.05, 0, 0, 0, 6); // crown
    box(head, M.hair, 0.88, 0.2, 0.12, 0.05, 0.13, 0.445, 0.47, 0, 0, -0.13); // side-swept fringe
    box(head, M.hair, 0.36, 0.18, 0.12, 0.05, -0.44, 0.45, 0.47, 0, 0, 0.3);
    for (const s of [-1, 1]) {
      box(head, M.hair, 0.17, 0.83, 0.84, 0.07, s * 0.6, -0.085, -0.09); // one blunt curtain down to the jaw
      mesh(head, new THREE.SphereGeometry(0.034, 20, 14), M.gold, s * 0.602, -0.11, 0.405); // gold stud
    }
    box(head, M.hair, 1.28, 0.9, 0.2, 0.09, 0, -0.05, -0.5);
  } else {
    box(head, M.hair, 1.15, 0.66, 0.66, 0.2, 0, 0.215, -0.205);
    // Slicked back: one glossy mass raked up at the front, with a low side part.
    box(head, M.hair, 0.9, 0.27, 1.03, 0.1, -0.135, 0.475, 0, -0.1, 0, 0.035, 6);
    box(head, M.hair, 0.3, 0.2, 1.02, 0.085, 0.435, 0.44, 0, -0.1, 0, -0.07);
    for (const s of [-1, 1]) {
      box(head, M.hair, 0.07, 0.36, 0.26, 0.03, s * 0.548, 0.27, 0.22);
      box(head, M.hair, 0.05, 0.34, 0.22, 0.025, s * 0.54, 0.0, 0.26); // sideburn into the beard
    }
    box(head, M.hair, 1.1, 0.37, 0.55, 0.17, 0, -0.335, 0.215, 0, 0, 0, 6); // short beard hugging the jaw
    box(head, M.hairAlt, 0.5, 0.085, 0.05, 0.03, 0, -0.2, 0.505); // moustache bar
  }

  // ---- facepalm arm (child of the head so the palm stays glued to the forehead) ----
  const handRest = new THREE.Group();
  head.add(handRest);
  const hand = new THREE.Group();
  hand.position.set(-0.14, 0.27, HD + 0.115);
  hand.rotation.z = -0.96;
  handRest.add(hand);
  box(hand, M.skin, 0.26, 0.26, 0.09, 0.045, 0, 0, 0);
  [[-0.099, 0.19], [-0.033, 0.21], [0.033, 0.19], [0.099, 0.155]].forEach(([x, len]) =>
    box(hand, M.skin, 0.058, len, 0.075, 0.028, x * 1.04, 0.115 + len / 2, -0.004, 0.1, 0, -x * 0.5));
  box(hand, M.skin, 0.07, 0.16, 0.075, 0.03, -0.165, 0.0, -0.004, 0, 0, 0.55);
  const forearm = new THREE.Group();
  forearm.position.set(0, -0.12, 0);
  forearm.rotation.set(0.18, 0, 0.44);
  hand.add(forearm);
  box(forearm, M.skin, 0.2, 0.12, 0.085, 0.04, 0, -0.03, 0);
  box(forearm, M.shirt, 0.228, 0.07, 0.125, 0.025, 0, -0.105, -0.005);
  box(forearm, M.suit, 0.25, 1.25, 0.2, 0.08, 0, -0.75, -0.03);
  handRest.visible = false;

  // ---- pose --------------------------------------------------------------
  const P = {};
  function setPose(opts = {}) {
    const o = opts || {};
    const to = REACTIONS[o.reaction] || REACTIONS.deadpan;
    const from = REACTIONS[o.reactionFrom];
    const mix = from ? clamp(num(o.reactionMix, 1), 0, 1) : 1;
    for (const k of REACTION_KEYS) P[k] = from ? from[k] + (to[k] - from[k]) * mix : to[k];

    const hasT = Number.isFinite(o.time);
    const t = hasT ? o.time : 0;
    const seed = V.seed;
    const bounce = clamp(num(o.laughBounce), 0, 1);
    const shake = hasT ? Math.sin(t * 19 + seed) : 1;
    const breathe = hasT ? Math.sin(t * 1.7 + seed) : 0;
    const nod = clamp(num(o.nod), -1, 1) + (hasT ? P.autoNod * Math.sin(t * 2.6) : 0);

    // Bust and shoulders.
    bust.rotation.x = P.lean + nod * 0.03;
    body.scale.y = 1 + breathe * 0.004;
    const shrug = bounce * (0.03 + 0.022 * shake);
    arms.forEach((a) => { a.position.y = 0.555 + shrug; });

    // Head.
    const sway = hasT ? 1 : 0;
    headPivot.position.set(0, NECK_Y - BUST_PIVOT + bounce * 0.016 * shake + breathe * 0.003, 0);
    headPivot.rotation.set(
      num(o.headPitch) + P.pitch + nod * 0.2 - bounce * (0.05 + 0.03 * shake),
      num(o.headYaw) + P.yaw + sway * 0.012 * Math.sin(t * 0.6 + seed * 2),
      num(o.headRoll) + P.roll + sway * 0.007 * Math.sin(t * 0.47 + seed),
    );

    // Eyes.
    const bias = o.gazeBias === false ? 0 : 1;
    const ex = clamp(num(o.eyeX) + P.gx * bias, -1, 1);
    const ey = clamp(num(o.eyeY) + P.gy * bias, -1, 1);
    let blink = 0;
    if (hasT) {
      const period = 4.3 + seed * 0.3;
      const ph = ((t % period) + period) % period;
      const d = 1 - Math.abs(ph - (period - 0.5)) / 0.09;
      blink = d > 0 ? d * d * (3 - 2 * d) : 0;
    }
    const lidU = P.lidU + Math.max(0, -ey) * 0.12;
    const thetaU = lidAngle(lidU + Math.max(0, 0.76 - lidU) * blink);
    const thetaL = lidAngle(P.lidL);
    // Shut eyes flatten into the face so the lash line carries the read, not a bulging lid.
    const shut = clamp((thetaU + thetaL) / Math.PI - 0.55, 0, 0.45) / 0.45;
    const lashBold = 1 + 0.9 * Math.sin(thetaU) ** 2;
    for (const e of eyes) {
      e.eye.scale.set(ERX * P.eye, ERY * P.eye, ERZ * P.eye * (1 - 0.72 * shut));
      e.lash.scale.z = lashBold;
      e.gaze.rotation.set(-ey * 0.34, ex * 0.4, 0);
      e.iris.scale.set(P.pupil, P.pupil, P.pupil * P.pupil);
      e.pupil.scale.copy(e.iris.scale);
      e.hl.scale.set(P.spark, P.spark, P.spark * P.spark);
      e.upper.rotation.x = thetaU;
      e.lower.rotation.x = -thetaL;
    }

    // Brows.
    brows.forEach((b, i) => {
      const side = i ? 1 : -1;
      b.position.y = BROW_Y + V.browY + P.browY + (side > 0 ? P.browAsym : -P.browAsym * 0.25) + side * V.browAsym;
      b.rotation.z = -side * (P.browTilt + V.browTilt) + (side > 0 ? P.browAsym * 2 : 0);
    });

    // Mouth (texture redraws only when the shape actually changes).
    const ms = V.mouthScale;
    const mp = { mw: P.mw * ms, mo: P.mo * ms, mc: P.mc * ms, ma: P.ma * ms, mr: P.mr, mx: P.mx, teeth: P.teeth, tongue: P.tongue, tick: P.tick };
    const key = Object.values(mp).map((v) => v.toFixed(3)).join(",");
    if (key !== mouthKey) {
      mouthKey = key;
      drawMouth(mouthCtx, mp, mouthStyle);
      mouthTex.needsUpdate = true;
    }

    if (glasses) {
      glasses.position.y = EYE_Y - 0.01 - P.gDrop;
      glasses.rotation.set(P.gDrop * 2.2, 0, P.gRoll);
    }

    // Facepalm arm rises from the lower left.
    const h = clamp(P.hand, 0, 1);
    const k = 1 - h * h * (3 - 2 * h);
    handRest.visible = h > 0.01;
    handRest.position.set(-0.3 * k, -1.2 * k, 0.12 * k);
  }

  function dispose() {
    for (const d of disposables) d.dispose?.();
  }

  setPose();
  return { group, setPose, dispose, variant };
}
