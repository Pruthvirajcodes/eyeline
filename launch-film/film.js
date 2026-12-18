// Swap the product name here. Everything on screen that names the product reads from this.
const BRAND = { name: "Eyeline", url: "eyeline.app", tagline: "Look at the lens. Never miss a word." };

/**
 * 28 s launch film: a Q4 board call where the presenter gets caught reading side notes,
 * then switches to the island under the camera and never looks away again.
 *
 * Everything on screen is a pure function of t. window.__setTime(t) poses the five rigs,
 * lays out the DOM and draws one WebGL pass, so any frame can be rendered in any order.
 *
 *   film.html            first frame
 *   film.html?t=21.2     one frame
 *   film.html?play       real-time preview (preview only; the renderer drives __setTime itself)
 *   film.html?ss=1.5     supersample the 3D pass
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createVigilante } from "./characters/vigilante.js";
import { createClown } from "./characters/clown.js";
import { createExec } from "./characters/exec.js";

const W = 1920, H = 1080, DURATION = 28;

// The shipping island runs its progress rule along the floor (see island-mid.png). "top" moves it under the lens.
const ISLAND = { progressEdge: "bottom", row: 49, markY: 43, x: 736, w: 448, hidden: 200 };

// ------------------------------------------------------------------ maths
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sat = (v) => clamp(v, 0, 1);
const lerp = (a, b, k) => a + (b - a) * k;
const ramp = (t, a, b) => sat((t - a) / (b - a));
const smooth = (k) => { k = sat(k); return k * k * (3 - 2 * k); };
const outCubic = (k) => 1 - Math.pow(1 - sat(k), 3);
const inOutCubic = (k) => { k = sat(k); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
const outBack = (k) => { k = sat(k); const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const spring = (u) => (u <= 0 ? 0 : 1 - Math.exp(-7 * u) * Math.cos(8 * u));
/** 0 → 1 over `fin` from a, back to 0 over `fout` ending at b. */
const env = (t, a, b, fin = 0.2, fout = 0.2) => smooth(ramp(t, a, a + fin)) * (1 - smooth(ramp(t, b - fout, b)));
const bump = (t, a, d) => { const u = (t - a) / d; return u <= 0 || u >= 1 ? 0 : Math.sin(Math.PI * u); };
const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// ----------------------------------------------------------------- script
/** Spread the words of a line across [t0, t1], longer words taking longer. */
function say(text, t0, t1) {
  const words = text.split(" ");
  const weight = words.map((w) => 1 + w.replace(/[^\w%]/g, "").length * 0.35);
  const total = weight.reduce((a, b) => a + b, 0);
  let acc = 0;
  return words.map((w, i) => {
    const a = t0 + ((t1 - t0) * acc) / total;
    acc += weight[i];
    return { w, a, b: t0 + ((t1 - t0) * acc) / total };
  });
}

const SPEECH = {
  open: say("So... Q4 EBITDA was...", 0.35, 1.4),
  freeze: [["uh...", 1.75, 2.1], ["Q4...", 2.5, 2.85], ["margin—", 3.2, 3.6], ["wait,", 3.95, 4.25], ["no...", 4.5, 4.85]].map(([w, a, b]) => ({ w, a, b })),
  notes: say("Revenue grew 38% YoY while OpEx...", 6.35, 8.9),
  hello: say("Hello.", 15.3, 15.58),
  flow: [
    say("Q4 revenue hit 42 million.", 17.0, 18.25),
    say("Gross margin up 640 bps.", 18.4, 19.45),
    say("Operating cash flow doubled.", 19.58, 20.35),
    say("Net retention: 138%.", 20.45, 21.25),
    say("Zero enterprise churn.", 21.4, 22.1),
    say("Guidance raised for FY27.", 22.25, 23.3),
  ],
};
const VIG_UTTERANCES = [SPEECH.open, SPEECH.notes, SPEECH.hello, ...SPEECH.flow];

// What the island shows, broken into phrases the eye takes in without sweeping.
const ISLAND_LINES = [
  "Hello.", "Q4 revenue hit", "42 million.", "Gross margin up", "640 bps.", "Operating cash flow", "doubled.",
  "Net retention:", "138%.", "Zero enterprise", "churn.", "Guidance raised", "for FY27.",
];
const ISLAND_TIMES = [SPEECH.hello, ...SPEECH.flow].flat().map((w) => w.b);

const TAG_LINES = BRAND.tagline.match(/[^.!?]+[.!?]+/g).map((s) => s.trim());
const TAG_TIMES = TAG_LINES.flatMap((line, i) => say(line, 25.0 + i * 1.12, 25.92 + i * 1.12).map((w) => w.b));

const CAPTIONS = [
  { words: SPEECH.open, on: 0.3, off: 1.6 },
  { words: SPEECH.freeze, on: 1.7, off: 5.2, shaky: true },
  { words: SPEECH.notes, on: 6.3, off: 9.05 },
  { words: SPEECH.hello, on: 15.25, off: 15.88 },
  ...SPEECH.flow.map((words, i) => ({ words, on: words[0].a - 0.04, off: i < 5 ? SPEECH.flow[i + 1][0].a - 0.02 : 24.15 })),
];

const CHAT = [
  { at: 3.4, who: "Jester", dot: "#2ECC40", text: "bro forgot his own P&L 💀" },
  { at: 9.0, who: "Jester", dot: "#2ECC40", text: "LOOK AT HIS EYES 😂😂😂" },
  { at: 11.2, who: "P. Rao (DM)", dot: "#B67A50", text: "Try this. Thank me later →", link: BRAND.url },
  { at: 20.3, who: "Jester", dot: "#2ECC40", text: "wait... he's not even looking away?!" },
  { at: 21.9, who: "H. Chen (CFO)", dot: "#48698A", text: "Best board readout all year." },
];

const TILES = {
  vig: { x: 28, y: 48, w: 1040, h: 474, grade: "vig", name: "Vance", role: "VP Finance · Presenting Q4 P&L" },
  clown: { x: 28, y: 536, w: 1040, h: 474, grade: "clown", name: "Jester", role: "Board Observer" },
  cfo: { x: 1084, y: 48, w: 440, h: 312, grade: "exec", name: "H. Chen", role: "CFO" },
  vp: { x: 1084, y: 373, w: 440, h: 312, grade: "exec", name: "P. Rao", role: "VP Strategy" },
  director: { x: 1084, y: 698, w: 440, h: 312, grade: "exec", name: "D. Brooks", role: "Director" },
};

// ------------------------------------------------------------ pose tracks
/**
 * Keys apply in time order. Each one eases its own properties from whatever the pose was to its
 * target over `d` seconds, so the result depends only on t. `shape` is the mouth or reaction;
 * while a key is still easing, `from`/`mix` describe the blend.
 */
function evalKeys(base, keys, t) {
  const p = { ...base };
  let from = null, mix = 1;
  for (const k of keys) {
    if (t < k.t) break;
    const u = k.d > 0 ? sat((t - k.t) / k.d) : 1;
    const e = smooth(u);
    for (const name in k) {
      if (name === "t" || name === "d" || name === "shape") continue;
      p[name] = lerp(p[name] ?? 0, k[name], e);
    }
    if (k.shape && k.shape !== p.shape) {
      if (u >= 1) { from = null; mix = 1; } else { from = p.shape; mix = u; }
      p.shape = k.shape;
    }
  }
  p.from = from;
  p.mix = mix;
  return p;
}

const VIG_BASE = { eyeX: 0, eyeY: 0, browAngle: 0.05, headYaw: 0, headPitch: 0, headRoll: 0, shoulderShrug: 0, leanForward: 0, sweatDrop: 0, shape: "neutral" };
const VIG_KEYS = [
  // beat 1: winging it, then the freeze
  { t: 0.8, d: 0.6, browAngle: -0.4, shoulderShrug: 0.25 },
  { t: 1.5, d: 0.3, browAngle: -0.95, sweatDrop: 1, shoulderShrug: 0.7, leanForward: -0.12 },
  // beat 2: the notes arrive, relief, then the eyes give him away
  { t: 5.25, d: 0.5, eyeX: 0.7, eyeY: 0.12, browAngle: -0.3, sweatDrop: 0, shoulderShrug: 0.2, leanForward: 0 },
  { t: 6.05, d: 0.2, browAngle: 0.15, shoulderShrug: 0, eyeY: 0.02 },
  { t: 6.2, d: 0.12, eyeX: -1 }, { t: 6.4, d: 0.32, eyeX: 1 },
  { t: 7.1, d: 0.18, eyeX: -1 }, { t: 7.5, d: 0.32, eyeX: 1 },
  { t: 8.15, d: 0.18, eyeX: -1 }, { t: 8.5, d: 0.32, eyeX: 1 },
  { t: 9.0, d: 0.28, eyeX: 0, eyeY: -0.3, browAngle: -1, sweatDrop: 1, shoulderShrug: 0.85, leanForward: -0.6 },
  // beat 3: reads the DM in the chat rail, clicks, looks up as the island lands
  { t: 11.5, d: 0.4, eyeX: 0.9, eyeY: -0.05, browAngle: -0.55, shoulderShrug: 0.5, leanForward: -0.2 },
  { t: 12.5, d: 0.5, browAngle: -0.2, sweatDrop: 0.4, shoulderShrug: 0.25, leanForward: 0.1 },
  { t: 13.45, d: 0.3, eyeX: 0, eyeY: 0.08, browAngle: -0.6, sweatDrop: 0, shoulderShrug: 0.1, leanForward: 0 },
  // beat 4: chin up, double-take, flow
  { t: 15.0, d: 0.3, browAngle: -0.1, headPitch: -0.07, shoulderShrug: 0 },
  { t: 15.9, d: 0.14, browAngle: -0.65, leanForward: 0.35 },
  { t: 16.65, d: 0.3, browAngle: 0.38, leanForward: 0.18, headPitch: -0.03, shape: "confident" },
  { t: 17.0, d: 0.5, browAngle: 0.35, leanForward: 0.25 },
];
const VIG_BLINKS = [0.62, 5.0, 5.85, 10.45, 12.2, 14.75, 16.72, 23.9];

const CLOWN_BASE = {
  eyeX: 0, eyeY: 0.3, squint: 0.42, browAngle: 0.35, jawDrop: 0, mugRaise: 0.72, pointAtCam: 0, laughBounce: 0, leanIn: 0,
  headYaw: 0.07, headPitch: 0, headRoll: -0.08, shape: "smirk",
};
const CLOWN_KEYS = [
  // beat 1: smug sip, then cracks up
  { t: 1.65, d: 0.4, mugRaise: 0.97, eyeY: 0.4 },
  { t: 2.3, d: 0.25, mugRaise: 0.78 },
  { t: 2.6, d: 0.25, shape: "laugh", squint: 0.75, laughBounce: 0.6, browAngle: -0.25, headRoll: 0, headYaw: 0 },
  { t: 3.3, d: 0.3, shape: "cackle", squint: 0.8, laughBounce: 0.9 },
  { t: 5.0, d: 0.5, shape: "smirk", squint: 0.42, laughBounce: 0, browAngle: 0.35, mugRaise: 0.72, headRoll: -0.08, headYaw: 0.07 },
  // beat 2: smells it, then calls it out
  { t: 6.7, d: 0.4, shape: "wait", squint: 0.5, browAngle: 0.6, leanIn: 0.3, eyeY: 0.55, headYaw: -0.08, headRoll: 0.05 },
  { t: 7.6, d: 0.35, leanIn: 0.5 },
  { t: 8.2, d: 0.35, shape: "cackle", leanIn: 0.65, pointAtCam: 1, mugRaise: 0, squint: 0.5, browAngle: 0.45, headRoll: -0.05, headYaw: 0, eyeY: 0.3 },
  { t: 8.7, d: 0.3, laughBounce: 0.45 },
  { t: 11.0, d: 0.6, shape: "laugh", pointAtCam: 0, leanIn: 0.2, laughBounce: 0.5, squint: 0.72, browAngle: -0.2 },
  { t: 11.9, d: 0.6, shape: "smirk", laughBounce: 0, mugRaise: 0.72, squint: 0.42, browAngle: 0.35, leanIn: 0, headRoll: -0.08, headYaw: 0.07 },
  // beat 4: suspicious sip, freeze, jaw on the floor
  { t: 17.2, d: 0.4, shape: "wait", squint: 0.55, browAngle: 0.6, leanIn: 0.65, mugRaise: 0.85, eyeY: 0.6, headYaw: -0.1, headRoll: 0.06 },
  { t: 18.4, d: 0.12, shape: "shock", squint: 0, browAngle: -0.9, mugRaise: 0.92, eyeY: 0.2, leanIn: 0.4, headYaw: 0, headRoll: 0 },
  { t: 19.8, d: 0.24, shape: "jawdrop", jawDrop: 1, browAngle: -1, mugRaise: 0.58, leanIn: 0.12, headPitch: -0.05 },
  { t: 20.04, d: 0.11, jawDrop: 0.8, headPitch: 0.02 },
  { t: 20.15, d: 0.16, jawDrop: 1, headPitch: -0.02 },
];

const EXEC_BASE = { eyeX: 0, eyeY: 0, laughBounce: 0, nod: 0, headYaw: 0, shape: "deadpan" };
const EXEC_KEYS = {
  cfo: [
    { t: 2.6, d: 0.5, shape: "bored" },
    { t: 5.4, d: 0.5, shape: "deadpan" },
    { t: 8.7, d: 0.3, shape: "laugh", laughBounce: 0.85 },
    { t: 11.1, d: 0.6, shape: "smirk", laughBounce: 0 },
    { t: 12.8, d: 0.6, shape: "deadpan" },
    { t: 18.5, d: 0.2, shape: "stunned" },
    { t: 20.5, d: 0.5, shape: "impressed" },
  ],
  vp: [
    { t: 0, d: 0, shape: "bored" },
    { t: 3.2, d: 0.3, shape: "smirk" },
    { t: 3.7, d: 0.3, shape: "laugh", laughBounce: 0.6 },
    { t: 5.0, d: 0.5, shape: "smirk", laughBounce: 0 },
    { t: 8.6, d: 0.3, shape: "laugh", laughBounce: 0.85 },
    // she stops laughing first and types the DM
    { t: 10.5, d: 0.4, shape: "smirk", laughBounce: 0, eyeY: -0.55 },
    { t: 11.3, d: 0.3, eyeY: 0 },
    { t: 19.0, d: 0.2, shape: "stunned" },
    { t: 20.5, d: 0.5, shape: "impressed" },
  ],
  director: [
    { t: 1.0, d: 0.6, shape: "bored" },
    { t: 2.8, d: 0.35, shape: "facepalm" },
    { t: 5.5, d: 0.5, shape: "bored" },
    { t: 8.8, d: 0.3, shape: "laugh", laughBounce: 0.85 },
    { t: 11.2, d: 0.6, shape: "smirk", laughBounce: 0 },
    { t: 12.9, d: 0.6, shape: "bored" },
    { t: 18.8, d: 0.2, shape: "stunned" },
    { t: 21.9, d: 0.5, shape: "impressed" },
  ],
};

const VOWEL_SHAPE = { a: "talkA", e: "talkE", i: "talkE", y: "talkE", o: "talkO", u: "talkO", 0: "talkO", 1: "talkA", 2: "talkO", 3: "talkE", 4: "talkO", 6: "talkE", 7: "talkE", 8: "talkA", "%": "talkE" };
function talkShape(word, t) {
  const v = word.w.toLowerCase().match(/[aeiouy0-9%]/g) || ["a"];
  const slots = clamp(Math.round((word.b - word.a) / 0.1), 1, v.length);
  const slot = Math.min(slots - 1, Math.floor(((t - word.a) / (word.b - word.a)) * slots));
  return VOWEL_SHAPE[v[Math.floor((slot * v.length) / slots)]] || "talkA";
}

function vigilantePose(t) {
  const p = evalKeys(VIG_BASE, VIG_KEYS, t);

  // frozen: the eyes twitch around for an exit
  const twitch = env(t, 1.6, 5.2, 0.2, 0.2);
  if (twitch > 0) {
    const slot = Math.floor(t / 0.15);
    p.eyeX += twitch * (hash(slot) - 0.5) * 0.95;
    p.eyeY += twitch * (hash(slot + 71) - 0.5) * 0.4;
  }
  // reading: the head trails the eyes a little
  p.headYaw += 0.075 * p.eyeX * env(t, 6.2, 9.0, 0.1, 0.25);
  // caught: darting between the clown below and the board on the right
  const dart = env(t, 9.4, 11.4, 0.1, 0.2);
  if (dart > 0) {
    const slot = Math.floor(t / 0.34);
    p.eyeX += dart * (hash(slot + 9) * 1.5 - 0.6);
    p.eyeY += dart * (hash(slot + 33) - 0.6) * 0.45;
  }
  // flow: a small nod into every line
  for (const line of SPEECH.flow) p.headPitch += 0.055 * bump(t, line[0].a - 0.05, 0.42);

  let mouth = p.shape;
  if ((t >= 1.5 && t < 5.2) || (t >= 9.0 && t < 11.45)) mouth = "stutter";
  else if (t >= 15.9 && t < 16.65) mouth = "surprised";
  else for (const u of VIG_UTTERANCES) for (const w of u) if (t >= w.a && t < w.b) mouth = talkShape(w, t);

  let blink = 0;
  for (const b of VIG_BLINKS) blink = Math.max(blink, bump(t, b, 0.16));

  return {
    eyeX: p.eyeX, eyeY: p.eyeY, browAngle: p.browAngle, blink, mouthShape: mouth,
    headYaw: p.headYaw, headPitch: p.headPitch, headRoll: p.headRoll,
    shoulderShrug: p.shoulderShrug, leanForward: p.leanForward, sweatDrop: p.sweatDrop, time: t,
  };
}

function clownPose(t) {
  const p = evalKeys(CLOWN_BASE, CLOWN_KEYS, t);
  // idle clock stops dead while he is frozen mid-sip
  const time = t < 18.4 ? t : t < 19.8 ? 18.4 : t - 1.4;
  const pose = {
    eyeX: p.eyeX, eyeY: p.eyeY, squint: p.squint, browAngle: p.browAngle, jawDrop: p.jawDrop,
    mugRaise: p.mugRaise, pointAtCam: p.pointAtCam, laughBounce: p.laughBounce, leanIn: p.leanIn,
    headYaw: p.headYaw, headPitch: p.headPitch, headRoll: p.headRoll,
    mouthShape: p.shape, mouthPrev: p.from, mouthBlend: p.from ? p.mix : 1, time,
  };
  if (t >= 19.8) pose.pupilSize = lerp(0.62, 0.46, smooth(ramp(t, 19.8, 20.05)));
  return pose;
}

function execPose(id, t) {
  const p = evalKeys(EXEC_BASE, EXEC_KEYS[id], t);
  return {
    reaction: p.shape, reactionFrom: p.from ?? undefined, reactionMix: p.mix,
    eyeX: p.eyeX, eyeY: p.eyeY, laughBounce: p.laughBounce, nod: p.nod, headYaw: p.headYaw, time: t,
  };
}

// ---------------------------------------------------------------- cameras
// zoom 1 frames 2.05 world units of height at the rigs' design distance; shiftX slides the subject left in the tile.
function framing(id, t) {
  if (id === "vig") {
    const zoom = 1.32 + 0.1 * env(t, 6.15, 9.0, 0.25, 0.25) - 0.06 * env(t, 9.0, 11.5, 0.25, 0.5) + 0.15 * smooth(ramp(t, 17.0, 23.5));
    return { zoom, lookY: 1.6 - 0.015 * smooth(ramp(t, 17.0, 23.5)), shiftX: 140 };
  }
  if (id === "clown") {
    const freeze = t < 18.4 ? 0 : lerp(0.12, 0.05, smooth(ramp(t, 19.8, 20.1))) * smooth(ramp(t, 18.4, 18.52));
    const punch = 0.08 * env(t, 2.6, 5.4, 0.3, 0.5) + 0.12 * env(t, 8.2, 11.4, 0.25, 0.5) + freeze;
    return { zoom: 1.07 * (1 + punch), lookY: 1.47 - 0.06 * smooth(ramp(t, 19.8, 20.1)), shiftX: 78 };
  }
  // the board sits a touch right of centre so the island's corner never crowds the CFO
  return { zoom: 1.08, lookY: 1.5, shiftX: -14 };
}

// --------------------------------------------------------------- 3D setup
const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
};

const stage = $("#stage");
const renderer = new THREE.WebGLRenderer({ canvas: $("#gl"), antialias: true, alpha: true, powerPreference: "high-performance" });
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.autoClear = false;

const envTex = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;

/** One mini studio per tile: warm key with soft shadows, cool fill, two hard rims, same recipe as the rig previews. */
function makeStudio({ env: envIntensity, exposure, hemi, key, fill, rims }) {
  const scene = new THREE.Scene();
  scene.environment = envTex;
  scene.environmentIntensity = envIntensity;
  const dir = (color, intensity, x, y, z, ty = 1.4) => {
    const l = new THREE.DirectionalLight(color, intensity);
    l.position.set(x, y, z);
    l.target.position.set(0, ty, 0);
    scene.add(l, l.target);
    return l;
  };
  if (hemi) scene.add(new THREE.HemisphereLight(...hemi));
  const k = dir(...key);
  k.castShadow = true;
  k.shadow.mapSize.set(2048, 2048);
  Object.assign(k.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 0.5, far: 12 });
  k.shadow.bias = -0.0004;
  k.shadow.normalBias = 0.013;
  k.shadow.radius = 4.5;
  k.shadow.camera.updateProjectionMatrix();
  dir(...fill);
  for (const r of rims) dir(...r);
  return { scene, exposure, camera: new THREE.PerspectiveCamera(34, 1, 0.5, 30) };
}

const execStudio = () => makeStudio({
  env: 0.4, exposure: 1.22, hemi: [0xffffff, 0x8d93a0, 0.5],
  key: [0xfff0de, 2.7, 2.1, 3.7, 3.6], fill: [0xdbe7ff, 0.8, -3.2, 1.9, 2.6, 0],
  rims: [[0xcfe0ff, 3.6, -2.6, 3.0, -3.0, 0], [0xfff0dc, 2.8, 2.8, 2.6, -2.8, 0]],
});
const studios = {
  vig: makeStudio({
    env: 0.3, exposure: 1.15,
    key: [0xfff0dc, 3.4, 1.7, 3.3, 3.4, 1.35], fill: [0x8ea6d8, 0.9, -3, 1.6, 2.6, 1.35],
    rims: [[0xbfd6ff, 7, -2.7, 2.7, -2.5, 1.35], [0xfff4e6, 5, 2.9, 2.2, -2.3, 1.35], [0xdfe8ff, 2.2, 0, 4.2, -1.2, 1.35]],
  }),
  clown: makeStudio({
    env: 0.42, exposure: 1.0,
    key: [0xfff0de, 2.25, 2.1, 3.7, 3.4, 1.25], fill: [0x9fc6ff, 0.55, -3, 1.4, 2.6, 0],
    rims: [[0xff8fe6, 3.4, -2.6, 2.4, -2.8], [0x8ffcff, 3.0, 2.8, 2.9, -2.6]],
  }),
  cfo: execStudio(), vp: execStudio(), director: execStudio(),
};

const rigs = {
  vig: createVigilante(THREE, RoundedBoxGeometry),
  clown: createClown(THREE, RoundedBoxGeometry),
  cfo: createExec(THREE, RoundedBoxGeometry, "cfo"),
  vp: createExec(THREE, RoundedBoxGeometry, "vp"),
  director: createExec(THREE, RoundedBoxGeometry, "director"),
};
for (const id in rigs) studios[id].scene.add(rigs[id].group);

function aim(id, t) {
  const tile = TILES[id], cam = studios[id].camera, f = framing(id, t);
  cam.aspect = tile.w / tile.h;
  cam.zoom = f.zoom;
  cam.position.set(0, f.lookY + 0.04, 3.35);
  cam.lookAt(0, f.lookY, 0);
  cam.setViewOffset(tile.w, tile.h, f.shiftX, 0, tile.w, tile.h);
  cam.updateMatrixWorld();
}

const _v = new THREE.Vector3();
/** World point in a tile's studio → film pixels. */
function project(id, x, y, z) {
  const tile = TILES[id];
  _v.set(x, y, z).project(studios[id].camera);
  return { x: tile.x + (_v.x * 0.5 + 0.5) * tile.w, y: tile.y + (0.5 - _v.y * 0.5) * tile.h };
}

function renderTiles(alive) {
  renderer.setScissorTest(false);
  renderer.clear();
  if (!alive) return;
  renderer.setScissorTest(true);
  for (const id in TILES) {
    const tile = TILES[id], s = studios[id];
    renderer.setViewport(tile.x, H - tile.y - tile.h, tile.w, tile.h);
    renderer.setScissor(tile.x, H - tile.y - tile.h, tile.w, tile.h);
    renderer.toneMappingExposure = s.exposure;
    renderer.render(s.scene, s.camera);
  }
}

// --------------------------------------------------------------------- DOM
for (const node of document.querySelectorAll("[data-brand]")) node.textContent = BRAND[node.dataset.brand];
document.title = `${BRAND.name} launch film`;

const ui = {};
for (const id in TILES) {
  const tile = TILES[id];
  const box = `left:${tile.x}px;top:${tile.y}px;width:${tile.w}px;height:${tile.h}px`;
  el("div", `tile-bg ${tile.grade}`, $("#tiles-bg")).style.cssText = box;
  const frame = el("div", "tile", $("#tiles-ui"));
  frame.style.cssText = box;
  ui[id] = { frame, ring: el("div", "ring", frame) };
  el("div", "tag", frame, `${tile.name} <span>· ${tile.role}</span>`);
}

const wordSpans = (words) => words.map((w) => `<span>${w.w}</span>`).join(" ");
const captions = CAPTIONS.map((c) => {
  const node = el("div", "bubble", ui.vig.frame, wordSpans(c.words));
  return { ...c, node, spans: [...node.querySelectorAll("span")] };
});
const thought = el("div", "thought", ui.vig.frame, "<i></i><i></i>Wait... it tracks my voice?!");
const shout = el("div", "shout", ui.clown.frame, "HIS EYES ARE MOVING!!<br>HE'S READING NOTES!!");

const ARROW = (dir) => `<svg width="96" height="16" viewBox="0 0 96 16" style="transform:scaleX(${dir})">
  <path d="M94 8H16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="7 6" stroke-linecap="round"/>
  <path d="M15 1.5 2 8l13 6.5z" fill="currentColor"/></svg>`;
const eyecue = el("div", null, $("#tiles-ui"));
eyecue.id = "eyecue";
eyecue.innerHTML = ARROW(1) + ARROW(-1) + '<div class="lbl">eyes off lens</div>';
const [cueL, cueR] = eyecue.querySelectorAll("svg");
const cueLabel = eyecue.querySelector(".lbl");

const msgs = CHAT.map((m) => {
  const node = el("div", m.link ? "msg dm" : "msg", $("#msgs"));
  node.innerHTML = `<div class="who"><i style="background:${m.dot}"></i>${m.who.replace(" (DM)", "")}${m.link ? "<em>DIRECT MESSAGE</em>" : ""}</div>
    <div class="txt">${m.text.replace("&", "&amp;")}</div>` +
    (m.link ? `<div id="link"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/></svg>${m.link}<div id="ripple"></div></div>` : "");
  return { ...m, node };
});

// floating Zoom reactions, each pinned to the exec who sent it
const reactions = [];
{
  const layer = $("#reactions");
  const burst = (emoji, t0, t1, n, seed) => {
    const ids = ["cfo", "vp", "director"];
    for (let i = 0; i < n; i++) {
      const tile = TILES[ids[i % 3]];
      reactions.push({
        node: el("div", "react", layer, emoji[i % emoji.length]),
        t0: lerp(t0, t1, (i + hash(seed + i) * 0.6) / n),
        x: tile.x + tile.w - 84 + (hash(seed + i * 3.1) - 0.5) * 56,
        y: tile.y + tile.h - 66,
        phase: hash(seed + i * 7.7) * 6.28,
      });
    }
  };
  burst(["😂"], 8.9, 10.7, 9, 1);
  burst(["🔥", "👏", "👏", "🔥"], 20.9, 23.5, 8, 40);
}

// island scripts
const islandEl = $("#island");
const track = islandEl.querySelector(".track"), fill = islandEl.querySelector(".fill"), listenDot = islandEl.querySelector(".dot");
track.style.top = ISLAND.progressEdge === "top" ? "43px" : "186px";
function buildScript(lines, times, opts = {}) {
  const host = el("div", "script", islandEl.querySelector(".clip"));
  const scroll = el("div", "scroll", host);
  const words = [];
  lines.forEach((line, li) => {
    const row = el("div", "line", scroll);
    row.style.top = `${li * ISLAND.row}px`;
    line.split(" ").forEach((w, i) => {
      if (i) row.append(" ");
      words.push({ node: el("span", null, row, w), line: li });
    });
  });
  if (words.length !== times.length) throw new Error(`island script has ${words.length} words but ${times.length} spoken times`);
  return { host, scroll, words, times, marker: el("div", "marker", scroll), ...opts };
}
const scripts = {
  pnl: buildScript(ISLAND_LINES, ISLAND_TIMES),
  tag: buildScript(TAG_LINES, TAG_TIMES, { litWhenDone: true, pinned: true }),
};

const rowAlpha = (row) => (row <= 0 ? 1 : row <= 1 ? lerp(1, 0.76, row) : lerp(0.76, 0.52, sat(row - 1)));

/** Draw one script exactly as the app does: spoken words dim, the next word gets the gold rule, rows scroll up. Returns progress 0..1. */
function drawScript(s, t, alpha) {
  s.host.style.opacity = alpha.toFixed(3);
  if (alpha <= 0) return 0;
  const T = s.times, n = s.words.length;
  let active = 0;
  while (active < n && t >= T[active]) active++;

  let line = 0;
  if (!s.pinned) for (let i = 0; i < n - 1; i++) if (s.words[i + 1].line !== s.words[i].line) line += smooth(ramp(t, T[i], T[i] + 0.2));
  s.scroll.style.transform = `translateY(${(-line * ISLAND.row).toFixed(2)}px)`;

  const lit = s.litWhenDone ? smooth(ramp(t, T[n - 1] + 0.12, T[n - 1] + 0.5)) : 0;
  let progress = 0;
  s.words.forEach((w, i) => {
    const row = w.line - line;
    const spoken = smooth(ramp(t, T[i], T[i] + 0.14));
    progress += spoken;
    let a = i === active ? 1 : lerp(rowAlpha(row), 0.36, spoken);
    a = lerp(a, 1, lit) * (row < 0 ? Math.max(0, 1 + row * 1.6) : 1);
    w.node.style.opacity = a.toFixed(3);
  });

  const m = s.marker.style;
  if (active >= n) {
    m.opacity = "0";
  } else {
    const cur = s.words[active], prev = active > 0 ? s.words[active - 1] : null;
    const f = prev ? smooth(ramp(t, T[active - 1], T[active - 1] + 0.16)) : 1;
    let from = cur, opacity = 1, k = 1;
    if (prev && prev.line === cur.line) { from = prev; k = f; }
    else if (prev) { opacity = Math.abs(2 * f - 1); if (f < 0.5) { from = prev; k = 0; } }
    const x = lerp(from.x, cur.x, k), w = lerp(from.w, cur.w, k), ln = k === 0 && from !== cur ? from.line : cur.line;
    m.opacity = opacity.toFixed(3);
    m.width = `${w.toFixed(2)}px`;
    m.transform = `translate(${x.toFixed(2)}px, ${ln * ISLAND.row + ISLAND.markY}px)`;
  }
  return progress / n;
}

// -------------------------------------------------------------- per frame
const zoomEl = $("#zoom"), notes = $("#notes"), badge = $("#badge"), gleam = badge.querySelector(".gleam"), cursor = $("#cursor");
const endcard = $("#endcard"), link = $("#link"), ripple = $("#ripple"), led = $("#led");
const menuBar = $("#menubar .bar"), menuL = $("#menubar .left"), menuR = $("#menubar .right");
const noteLines = [...notes.querySelectorAll(".ln:not(.gag)")].map((node) => ({ node, hl: node.querySelector(".hl"), width: 0 }));
const endParts = [".glow", ".word", ".sub", ".pills", ".url"].map((s) => endcard.querySelector(s));
const NOTE_SWEEPS = [[6.4, 6.72, 7.1], [7.5, 7.82, 8.15], [8.5, 8.82, 9.0]];
let linkAt = { x: 1700, y: 400 };

const pop = (node, t, on, off, { rise = 0, from = 0.86, out = 0.14 } = {}) => {
  const a = ramp(t, on, on + 0.12) * (1 - ramp(t, off - out, off));
  node.style.opacity = a.toFixed(3);
  if (a > 0) node.style.transform = `translateY(${(rise * (1 - outCubic(ramp(t, on, on + 0.3)))).toFixed(2)}px) scale(${lerp(from, 1, outBack(ramp(t, on, on + 0.26))).toFixed(4)})`;
  return a;
};

function layoutDom(t, pose) {
  const ending = smooth(ramp(t, 24.2, 24.8));

  // menu bar: the labels leave with the call, the notch and its LED stay
  menuBar.style.opacity = menuL.style.opacity = menuR.style.opacity = (1 - ending).toFixed(3);
  const glow = 0.55 + 0.25 * Math.sin(t * 2.2);
  led.style.boxShadow = `0 0 ${(7 + 4 * glow).toFixed(1)}px ${(1.5 + glow).toFixed(1)}px rgba(48,209,88,${(0.45 + 0.3 * glow).toFixed(2)})`;

  // the call dims and steps back to black
  zoomEl.style.opacity = (1 - ending).toFixed(3);
  zoomEl.style.transform = `scale(${lerp(1, 0.955, inOutCubic(ramp(t, 24.2, 24.85))).toFixed(4)})`;
  zoomEl.style.visibility = ending >= 1 ? "hidden" : "visible";

  // active speaker
  let talking = 0;
  for (const c of CAPTIONS) talking = Math.max(talking, env(t, c.words[0].a - 0.1, c.words[c.words.length - 1].b + 0.25, 0.12, 0.25));
  ui.vig.ring.style.opacity = talking.toFixed(3);
  ui.clown.ring.style.opacity = env(t, 8.4, 11.1, 0.15, 0.3).toFixed(3);

  // speech
  for (const c of captions) {
    const a = pop(c.node, t, c.on, c.off);
    if (a <= 0) continue;
    if (c.shaky) c.node.style.transform += ` translateX(${(Math.sin(t * 47) * 1.6).toFixed(2)}px) rotate(${(Math.sin(t * 31) * 0.35).toFixed(2)}deg)`;
    c.spans.forEach((span, i) => { span.style.opacity = lerp(0.24, 1, ramp(t, c.words[i].a - 0.02, c.words[i].a + 0.05)).toFixed(2); });
  }
  pop(thought, t, 15.92, 16.68, { rise: 6 });
  const shouting = pop(shout, t, 8.5, 11.15, { from: 0.6 });
  if (shouting > 0) shout.style.transform += ` rotate(${(-2.2 + Math.sin(t * 22) * 0.5 * env(t, 8.5, 9.6, 0.05, 0.6)).toFixed(2)}deg)`;

  // eye-drift cue flanking his eyes
  const cue = env(t, 6.25, 9.35, 0.12, 0.3);
  eyecue.style.opacity = cue.toFixed(3);
  if (cue > 0) {
    const l = project("vig", -0.5, 1.622, 0.3), r = project("vig", 0.5, 1.622, 0.3);
    // white and faint at rest, alert red while the eyes are off to that side
    const lit = (k) => `rgba(255,${Math.round(lerp(255, 107, k))},${Math.round(lerp(255, 94, k))},${lerp(0.3, 1, k).toFixed(2)})`;
    const kl = smooth(ramp(-pose.eyeX, 0.2, 0.8)), kr = smooth(ramp(pose.eyeX, 0.2, 0.8));
    Object.assign(cueL.style, { left: `${(l.x - 112 - 8 * kl).toFixed(1)}px`, top: `${(l.y - 8).toFixed(1)}px`, color: lit(kl) });
    Object.assign(cueR.style, { left: `${(r.x + 16 + 8 * kr).toFixed(1)}px`, top: `${(r.y - 8).toFixed(1)}px`, color: lit(kr) });
    cueLabel.style.left = `${(l.x - 126).toFixed(1)}px`;
    cueLabel.style.top = `${(l.y + 18).toFixed(1)}px`;
    cueLabel.style.opacity = env(t, 6.6, 9.35, 0.2, 0.3).toFixed(3);
  }

  // side notes
  const notesIn = outCubic(ramp(t, 5.2, 5.95)), notesOut = ramp(t, 13.4, 13.56);
  notes.style.opacity = (ramp(t, 5.2, 5.6) * (1 - notesOut)).toFixed(3);
  notes.style.transform = `translateX(${((1 - notesIn) * 84).toFixed(2)}px) scale(${(lerp(0.965, 1, notesIn) * lerp(1, 0.82, notesOut * notesOut)).toFixed(4)})`;
  noteLines.forEach((ln, i) => {
    const [a, b, done] = NOTE_SWEEPS[i];
    const reading = t >= a - 0.25 && t < done;
    ln.hl.style.width = `${(reading ? smooth(ramp(t, a, b)) * ln.width : t >= done ? ln.width : 0).toFixed(1)}px`;
    ln.hl.style.opacity = reading ? "1" : "0.35";
    ln.node.style.color = reading ? "#fff" : "";
  });

  // chat
  for (const m of msgs) {
    const k = outCubic(ramp(t, m.at, m.at + (m.link ? 0.5 : 0.3)));
    m.node.style.opacity = ramp(t, m.at, m.at + 0.16).toFixed(3);
    m.node.style.transform = m.link ? `translateX(${((1 - k) * 70).toFixed(2)}px)` : `translateY(${((1 - k) * 12).toFixed(2)}px) scale(${lerp(0.96, 1, k).toFixed(4)})`;
  }
  const breathe = 0.5 + 0.5 * Math.sin((t - 11.2) * 5.2);
  const flash = t >= 13.2 ? 1 - ramp(t, 13.2, 13.62) : 0;
  link.style.background = `rgba(245,183,49,${lerp(0.12 + 0.07 * breathe, 1, flash).toFixed(3)})`;
  link.style.color = flash > 0.45 ? "#0A0A0C" : "";
  link.style.boxShadow = `0 0 ${(14 + 12 * breathe + 22 * flash).toFixed(1)}px rgba(245,183,49,${(0.22 + 0.2 * breathe + 0.4 * flash).toFixed(2)})`;
  link.style.transform = `scale(${(1 - 0.05 * bump(t, 13.2, 0.2)).toFixed(4)})`;
  const rip = ramp(t, 13.2, 13.7);
  ripple.style.opacity = (t >= 13.2 ? 0.9 * (1 - rip) : 0).toFixed(3);
  ripple.style.transform = `scale(${lerp(0.6, 6.5, outCubic(rip)).toFixed(3)})`;

  // cursor: in from the board, onto the pill, click, out of the way
  const from = { x: 1296, y: 610 }, away = { x: linkAt.x + 96, y: linkAt.y + 132 };
  const go = inOutCubic(ramp(t, 12.4, 13.05)), leave = inOutCubic(ramp(t, 13.55, 14.3));
  const cx = lerp(lerp(from.x, linkAt.x, go), away.x, leave);
  const cy = lerp(lerp(from.y, linkAt.y, go), away.y, leave) - Math.sin(go * Math.PI) * 26;
  cursor.style.opacity = (ramp(t, 12.15, 12.4) * (1 - ramp(t, 14.1, 14.4))).toFixed(3);
  cursor.style.transform = `translate(${(cx - 3).toFixed(2)}px, ${(cy - 3).toFixed(2)}px) scale(${(1 - 0.14 * bump(t, 13.14, 0.2)).toFixed(4)})`;

  // island
  const drop = spring((t - 13.4) / 0.62);
  islandEl.style.transform = `translateY(${(-ISLAND.hidden * (1 - drop)).toFixed(2)}px)`;
  islandEl.style.visibility = t < 13.4 ? "hidden" : "visible";
  const swap = ramp(t, 24.2, 24.5), swapIn = ramp(t, 24.5, 24.8);
  const pPnl = drawScript(scripts.pnl, t, 1 - smooth(swap));
  const pTag = drawScript(scripts.tag, t, smooth(swapIn));
  fill.style.width = `${((t < 24.5 ? pPnl * (1 - smooth(swap)) : pTag) * 100).toFixed(2)}%`;
  listenDot.style.opacity = (0.45 + 0.4 * (0.5 + 0.5 * Math.sin(t * 2.6))).toFixed(3);

  const badgeIn = outBack(ramp(t, 13.85, 14.15));
  badge.style.opacity = (ramp(t, 13.85, 14.0) * (1 - ramp(t, 24.1, 24.4))).toFixed(3);
  badge.style.transform = `translateY(${((1 - badgeIn) * -12).toFixed(2)}px) scale(${lerp(0.9, 1, badgeIn).toFixed(4)})`;
  const g = ramp(t, 14.25, 14.85);
  gleam.style.opacity = (g > 0 && g < 1 ? 1 : 0).toString();
  gleam.style.transform = `translateX(${lerp(-70, badge.offsetWidth + 10, g).toFixed(1)}px)`;

  // floating reactions
  for (const r of reactions) {
    const u = (t - r.t0) / 1.9;
    if (u <= 0 || u >= 1) { r.node.style.opacity = "0"; continue; }
    r.node.style.opacity = (ramp(u, 0, 0.12) * (1 - ramp(u, 0.62, 1))).toFixed(3);
    r.node.style.transform = `translate(${(r.x + Math.sin(u * 5 + r.phase) * 9).toFixed(1)}px, ${(r.y - outCubic(u) * 150).toFixed(1)}px) scale(${lerp(0.5, 1, outBack(ramp(u, 0, 0.2))).toFixed(3)})`;
  }

  // end card
  endcard.style.opacity = ending > 0 ? "1" : "0";
  [24.75, 24.9, 25.35, 25.75, 26.15].forEach((at, i) => {
    const k = outCubic(ramp(t, at, at + 0.7));
    endParts[i].style.opacity = ramp(t, at, at + 0.5).toFixed(3);
    endParts[i].style.transform = i === 0 ? `scale(${lerp(0.9, 1, k).toFixed(4)})` : `translateY(${((1 - k) * (i === 1 ? 22 : 12)).toFixed(2)}px)`;
  });
}

let now = 0;
function setTime(tRaw) {
  const t = clamp(Number(tRaw) || 0, 0, DURATION);
  now = t;
  const vig = vigilantePose(t);
  rigs.vig.setPose(vig);
  rigs.clown.setPose(clownPose(t));
  for (const id of ["cfo", "vp", "director"]) rigs[id].setPose(execPose(id, t));
  for (const id in TILES) aim(id, t);
  layoutDom(t, vig);
  renderTiles(t < 24.82);
}

// ------------------------------------------------------------------- boot
const query = new URLSearchParams(location.search);
function resize() {
  const s = Math.min(window.innerWidth / W, window.innerHeight / H);
  stage.style.transform = `translate(${((window.innerWidth - W * s) / 2).toFixed(2)}px, ${((window.innerHeight - H * s) / 2).toFixed(2)}px) scale(${s})`;
  // The 3D pass never drops below 1920x1080, so a half-size contact sheet is a clean 2x downsample of the final frame.
  const ss = clamp(Number(query.get("ss")) || 1, 1, 2);
  renderer.setPixelRatio(Math.max(1, s * (window.devicePixelRatio || 1)) * ss);
  renderer.setSize(W, H, false);
}

window.__setTime = setTime;
window.addEventListener("resize", () => { resize(); setTime(now); });

await document.fonts.ready;
for (const s of Object.values(scripts)) for (const w of s.words) { w.x = w.node.offsetLeft; w.w = w.node.offsetWidth; }
for (const ln of noteLines) ln.width = ln.node.querySelector("b").offsetWidth + 12;
badge.style.left = `${(W - badge.offsetWidth) / 2}px`;
{
  const a = link.getBoundingClientRect(), b = stage.getBoundingClientRect(), s = b.width / W || 1;
  linkAt = { x: (a.left + a.width * 0.62 - b.left) / s, y: (a.top + a.height * 0.56 - b.top) / s };
}
resize();
// One warm-up pass compiles every shader and uploads every texture before the first captured frame.
setTime(DURATION * 0.5);
setTime(Number(query.get("t")) || 0);
window.__ready = true;

if (query.has("play")) {
  const t0 = performance.now();
  const tick = () => { setTime(((performance.now() - t0) / 1000) % DURATION); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
