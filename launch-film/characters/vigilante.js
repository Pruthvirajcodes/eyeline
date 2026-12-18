/**
 * Vigilante — chunky vinyl-toy caped bust (chest-up, faces +Z).
 *
 * No imports: the host passes THREE and RoundedBoxGeometry in.
 *
 *   import * as THREE from "three";
 *   import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
 *   const { group, setPose } = createVigilante(THREE, RoundedBoxGeometry);
 *   scene.add(group);
 *   setPose({ eyeX: -1, mouthShape: "talkE" });
 *
 * Layout: head centre at (0, 1.55, 0). Frames chest-up from a camera at
 * (0, 1.52, 3.35) looking at (0, 1.48, 0), FOV 34.
 *
 * setPose(opts) is stateless: every call starts from the defaults below, so the
 * same opts always give the same frame.
 *
 *   eyeX          -1..1   VIEWER's left (-1, screen left, world -X) to VIEWER's right (+1). 0 = at lens.
 *   eyeY          -1..1   down (-1) to up (+1). 0 = at lens.
 *   browAngle     -1..1   -1 worried (inner ends up, eyes wide), 0 brooding, +1 intense (hard V).
 *   blink          0..1   0 open, 1 closed.
 *   mouthShape            "neutral" | "stutter" | "talkA" | "talkO" | "talkE" | "surprised" | "confident"
 *   headYaw       rad     + turns the face toward the viewer's right (world +X).
 *   headPitch     rad     + nods the chin down.
 *   headRoll      rad     + tips the top of the head toward the viewer's left.
 *   shoulderShrug  0..1   shoulders and collar rise, head sinks a little.
 *   leanForward   -1..1   + leans toward the camera, - leans back.
 *   sweatDrop      0..1   comic sweat drop on the temple (viewer's right). Hidden at 0.
 *   time          sec     idle breathing, and the jitter in "stutter". 0 = rest pose.
 */
export function createVigilante(THREE, RoundedBoxGeometry) {
  const HEAD_Y = 1.55;
  const NECK_Y = 1.22; // head rotation pivot
  const LEAN_Y = 0.2; // lean pivot, below the frame
  const CHEST_Y = 0.625;
  const HEAD_SCALE = 1.1;

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const smax = (a, b, k) => {
    const h = Math.max(k - Math.abs(a - b), 0) / k;
    return Math.max(a, b) + h * h * k * 0.25;
  };

  // ---------------------------------------------------------------- materials
  const mat = {
    cowl: new THREE.MeshPhysicalMaterial({
      color: 0x1b1e26, roughness: 0.46, metalness: 0.12, clearcoat: 0.4, clearcoatRoughness: 0.38,
    }),
    slate: new THREE.MeshStandardMaterial({ color: 0x3a4151, roughness: 0.38, metalness: 0.55 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xe8be9e, roughness: 0.5 }),
    blazer: new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 0.55 }),
    lapel: new THREE.MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.42, metalness: 0.08 }),
    shirt: new THREE.MeshStandardMaterial({ color: 0x4c5466, roughness: 0.55 }),
    tie: new THREE.MeshStandardMaterial({ color: 0xa9832e, roughness: 0.4, metalness: 0.5 }),
    cape: new THREE.MeshPhysicalMaterial({
      color: 0x15171d, roughness: 0.5, metalness: 0.1, clearcoat: 0.25, clearcoatRoughness: 0.45,
    }),
    lining: new THREE.MeshStandardMaterial({ color: 0x343c50, roughness: 0.48, metalness: 0.25 }),
    sweat: new THREE.MeshPhysicalMaterial({
      color: 0xa9e2ff, roughness: 0.08, emissive: 0x2f86bd, emissiveIntensity: 0.45, clearcoat: 1,
    }),
    glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };

  const mesh = (geo, material, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const rbox = (w, h, d, r, seg = 6) => new RoundedBoxGeometry(w, h, d, seg, r);

  // Extrude a list of [x, y] points. Sits from z = 0 to z = depth, outline kept true by bevelOffset.
  const slab = (outline, depth, bevel) => {
    let shape = outline;
    if (Array.isArray(outline)) {
      shape = new THREE.Shape();
      outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
      shape.closePath();
    }
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelOffset: -bevel,
      bevelSegments: 4,
      curveSegments: 16,
    });
    geo.translate(0, 0, bevel);
    return geo;
  };

  // -------------------------------------------------------------------- rig
  const group = new THREE.Group();
  group.name = "vigilante";

  const body = new THREE.Group(); // leans
  body.position.y = LEAN_Y;
  group.add(body);
  const by = (y) => y - LEAN_Y; // world y -> body-local y

  const chest = new THREE.Group(); // breathes
  chest.position.y = by(CHEST_Y);
  body.add(chest);
  const cy = (y) => y - 0.66; // suit parts are authored around a 0.66 torso centre

  const shoulders = new THREE.Group(); // shrug
  body.add(shoulders);

  // ------------------------------------------------------------- torso/suit
  mesh(rbox(1.0, 0.98, 0.52, 0.17), mat.blazer, chest);

  // shirt, tie and lapels are solid slabs that start inside the torso; the shirt's edges hide under the lapels
  mesh(slab([[-0.26, 1.135], [0.26, 1.135], [0.035, 0.58], [-0.035, 0.58]], 0.175, 0.006), mat.shirt, chest, 0, cy(0), 0.1);
  for (const s of [-1, 1]) {
    mesh(
      slab(
        [[0.012, 0.555], [0.205, 1.145], [0.3, 1.135], [0.35, 0.955], [0.272, 0.93], [0.262, 0.83]].map(([x, y]) => [x * s, y]),
        0.19, 0.012,
      ),
      mat.lapel, chest, 0, cy(0), 0.118,
    );
    // shirt collar leaf
    mesh(
      slab([[0.03, 1.118], [0.2, 1.172], [0.222, 1.1], [0.115, 1.01]].map(([x, y]) => [x * s, y]), 0.03, 0.008),
      mat.shirt, chest, 0, cy(0), 0.279,
    );
  }
  // tie: knot + blade (blade tucks under the lapels where they close)
  mesh(slab([[-0.047, 1.108], [0.047, 1.108], [0.032, 1.035], [-0.032, 1.035]], 0.05, 0.012), mat.tie, chest, 0, cy(0), 0.268);
  mesh(slab([[-0.03, 1.045], [0.03, 1.045], [0.064, 0.62], [-0.064, 0.62]], 0.03, 0.008), mat.tie, chest, 0, cy(0), 0.268);

  // neck (cowl continues down it)
  mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.24, 32), mat.cowl, body, 0, by(1.1), -0.01);

  // arms: blazer sleeves with the cape draped over each shoulder
  const arms = [-1, 1].map((s) => {
    const arm = new THREE.Group();
    arm.position.set(s * 0.6, by(0.68), 0);
    shoulders.add(arm);
    mesh(rbox(0.3, 0.82, 0.42, 0.12), mat.blazer, arm);
    mesh(rbox(0.37, 0.3, 0.5, 0.13), mat.cape, arm, s * 0.01, 0.295, -0.01);
    return arm;
  });

  // cape: flared back drape + two sharp collar blades standing on the shoulders
  mesh(slab([[-0.7, 1.07], [0.7, 1.07], [1.04, 0.05], [-1.04, 0.05]], 0.09, 0.03), mat.cape, body, 0, by(0), -0.37);
  const collar = new THREE.Group();
  shoulders.add(collar);
  const bladeShape = (s, k) => {
    const cx = 0.7, cyy = 1.2;
    const P = (x, y) => [s * (cx + (x - cx) * k), cyy + (y - cyy) * k];
    const sh = new THREE.Shape();
    sh.moveTo(...P(0.52, 1.02));
    sh.lineTo(...P(0.8, 0.97));
    sh.quadraticCurveTo(...P(0.83, 1.25), ...P(0.93, 1.58));
    sh.quadraticCurveTo(...P(0.64, 1.27), ...P(0.52, 1.11));
    sh.closePath();
    return sh;
  };
  const fins = [-1, 1].map((s) => {
    const fin = new THREE.Group();
    fin.position.set(0, by(0), -0.3);
    fin.rotation.y = -s * 0.3;
    collar.add(fin);
    mesh(slab(bladeShape(s, 1), 0.08, 0.024), mat.cape, fin);
    mesh(slab(bladeShape(s, 0.8), 0.02, 0.008), mat.lining, fin, 0, 0, 0.066); // inner lining
    return fin;
  });

  // ------------------------------------------------------------------- head
  const neck = new THREE.Group();
  neck.position.y = by(NECK_Y);
  neck.rotation.order = "YXZ";
  body.add(neck);
  const head = new THREE.Group(); // origin = head centre
  head.position.y = HEAD_Y - NECK_Y;
  head.scale.setScalar(HEAD_SCALE);
  neck.add(head);

  // face layout, head-local units
  const COWL = { w: 0.84, h: 0.74, d: 0.72, r: 0.15 };
  const FRONT = COWL.d / 2;
  const EYE = { dx: 0.172, y: 0.065, hw: 0.115, hh: 0.095, r: 0.062 };
  const OPEN = { top: -0.1, notch: 0.055, notchW: 0.085, wTop: 0.205, wBot: 0.285, back: 0.25 };
  const MOUTH_Y = -0.248;

  const rrSdf = (x, y, hw, hh, r) => {
    const qx = Math.abs(x) - (hw - r);
    const qy = Math.abs(y) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };

  // Cowl: a dense rounded box with the face opening and eye sockets pressed into it.
  function buildCowl() {
    const { w, h, d, r } = COWL;
    const geo = new THREE.BoxGeometry(w, h, d, 176, 156, 44);
    const pos = geo.attributes.position;
    const ix = w / 2 - r, iy = h / 2 - r, iz = d / 2 - r;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const cx = clamp(x, -ix, ix), cyy = clamp(y, -iy, iy), cz = clamp(z, -iz, iz);
      const dx = x - cx, dy = y - cyy, dz = z - cz;
      const len = Math.hypot(dx, dy, dz) || 1;
      x = cx + (dx / len) * r;
      y = cyy + (dy / len) * r;
      z = cz + (dz / len) * r;
      if (z > 0.05) {
        // face opening: trapezoid with a nose-guard notch, open at the bottom
        const t = clamp((OPEN.top - y) / (OPEN.top + h / 2), 0, 1);
        const halfW = lerp(OPEN.wTop, OPEN.wBot, t);
        const n = clamp(1 - Math.abs(x) / OPEN.notchW, 0, 1);
        const yTop = OPEN.top - OPEN.notch * n * n * (3 - 2 * n);
        const sdf = smax(Math.abs(x) - halfW, y - yTop, 0.05);
        const m = 1 - smoothstep(-0.016, 0.016, sdf);
        if (m > 0) z = lerp(z, Math.min(z, OPEN.back), m);
        // eye sockets
        if (z > FRONT - 0.06) {
          const sd = rrSdf(Math.abs(x) - EYE.dx, y - EYE.y, EYE.hw + 0.006, EYE.hh + 0.006, EYE.r + 0.006);
          z -= 0.014 * (1 - smoothstep(0, 0.022, sd));
        }
      }
      pos.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    // weld normals across the six box faces so the bevels shade as one surface
    const nrm = geo.attributes.normal;
    const buckets = new Map();
    for (let i = 0; i < pos.count; i++) {
      const key = `${Math.round(pos.getX(i) * 2e4)},${Math.round(pos.getY(i) * 2e4)},${Math.round(pos.getZ(i) * 2e4)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { x: 0, y: 0, z: 0, ids: [] }));
      b.x += nrm.getX(i); b.y += nrm.getY(i); b.z += nrm.getZ(i);
      b.ids.push(i);
    }
    for (const b of buckets.values()) {
      if (b.ids.length < 2) continue;
      const len = Math.hypot(b.x, b.y, b.z) || 1;
      for (const i of b.ids) nrm.setXYZ(i, b.x / len, b.y / len, b.z / len);
    }
    return geo;
  }
  mesh(buildCowl(), mat.cowl, head);

  // pointed ears: lathed cones with a soft tip, flattened front-to-back, leaning out
  const earProfile = new THREE.SplineCurve(
    [[0.142, 0], [0.126, 0.035], [0.094, 0.13], [0.058, 0.24], [0.025, 0.325], [0.009, 0.352], [0, 0.358]].map(
      ([x, y]) => new THREE.Vector2(x, y),
    ),
  ).getPoints(28);
  earProfile[earProfile.length - 1].x = 0;
  const earGeo = new THREE.LatheGeometry(earProfile, 40);
  earGeo.scale(1, 1, 0.62);
  for (const s of [-1, 1]) {
    const ear = mesh(earGeo, mat.cowl, head, s * 0.262, 0.3, -0.03);
    ear.rotation.set(-0.07, 0, -s * 0.15);
  }

  // jaw: the only skin on show. Tapers to the chin and drops when the mouth opens.
  const jaw = new THREE.Group();
  head.add(jaw);
  const jawGeo = rbox(0.54, 0.4, 0.3, 0.09, 8);
  {
    const p = jawGeo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * lerp(0.82, 1, smoothstep(-0.2, 0.02, p.getY(i))));
    jawGeo.computeVertexNormals();
  }
  const JAW_FRONT = 0.328;
  mesh(jawGeo, mat.skin, jaw, 0, -0.175, JAW_FRONT - 0.15);

  // brow ridges: real geometry over the eye whites, so they shade and cast
  const brows = [-1, 1].map((s) => {
    const b = mesh(rbox(0.295, 0.066, 0.064, 0.028, 5), mat.slate, head);
    b.userData.side = s;
    return b;
  });

  // sweat drop
  const dropPts = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI * (1 - i / 24);
    dropPts.push(new THREE.Vector2(Math.max(0, Math.sin(a) * Math.pow(Math.sin(a / 2), 1.7)) * 0.047, Math.cos(a) * 0.06));
  }
  const sweat = new THREE.Group();
  mesh(new THREE.LatheGeometry(dropPts, 24), mat.sweat, sweat).castShadow = false;
  mesh(new THREE.SphereGeometry(0.008, 12, 8), mat.glint, sweat, -0.012, -0.012, 0.03).castShadow = false;
  sweat.visible = false;
  head.add(sweat);

  // ------------------------------------------------------- painted face parts
  const U = 2000; // canvas px per world unit
  const makeDecal = (wUnits, hUnits, emissive) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(wUnits * U);
    canvas.height = Math.round(hUnits * U);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const material = new THREE.MeshLambertMaterial({
      map: tex, transparent: true, depthWrite: false,
      ...(emissive ? { emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: emissive } : {}),
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(wUnits, hUnits), material);
    m.receiveShadow = true;
    return { canvas, ctx: canvas.getContext("2d"), tex, mesh: m, key: "" };
  };

  // The whites carry a little emissive so the eyes never sink into a dark shot.
  const eyes = makeDecal(0.62, 0.23, 0.5);
  eyes.mesh.position.set(0, EYE.y, FRONT - 0.008);
  eyes.mesh.renderOrder = 2;
  head.add(eyes.mesh);

  const mouth = makeDecal(0.44, 0.24, 0);
  mouth.mesh.position.set(0, MOUTH_Y, JAW_FRONT + 0.0015);
  mouth.mesh.renderOrder = 1;
  jaw.add(mouth.mesh);

  const INK = "#040508";
  const PUPIL_R = 0.058 * U;

  function rr(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function drawEyes(e) {
    const c = eyes.ctx, W = eyes.canvas.width, H = eyes.canvas.height;
    const hw = EYE.hw * U, hh = EYE.hh * U, r = EYE.r * U;
    c.clearRect(0, 0, W, H);
    for (const side of [-1, 1]) {
      const cx = W / 2 + side * EYE.dx * U, cyy = H / 2;

      // socket: ink surround with a slate glint along its lower lip
      rr(c, cx - hw - 8, cyy - hh - 8, hw * 2 + 16, hh * 2 + 16, r + 8);
      c.fillStyle = INK;
      c.fill();
      const rim = c.createLinearGradient(0, cyy - hh, 0, cyy + hh + 10);
      rim.addColorStop(0.3, "rgba(132,146,178,0)");
      rim.addColorStop(1, "rgba(150,164,196,0.95)");
      rr(c, cx - hw - 9, cyy - hh - 9, hw * 2 + 18, hh * 2 + 18, r + 9);
      c.strokeStyle = rim;
      c.lineWidth = 4;
      c.stroke();

      c.save();
      rr(c, cx - hw, cyy - hh, hw * 2, hh * 2, r);
      c.clip();
      c.fillStyle = "#1c1f28"; // lid
      c.fillRect(cx - hw, cyy - hh, hw * 2, hh * 2);

      const openTop = cyy - hh + e.cover * U;
      const openBot = cyy + hh - e.lower * U;
      const closeY = cyy + hh * 0.4;
      const top = lerp(openTop, closeY, e.blink);
      const bot = lerp(openBot, closeY, e.blink);
      const slope = -side * Math.tan(e.theta) * (1 - e.blink); // canvas dy/dx of the upper lid
      const x0 = cx - hw - 30, x1 = cx + hw + 30;
      const y0 = top + slope * (x0 - cx), y1 = top + slope * (x1 - cx);

      if (e.blink < 0.97) {
        c.save();
        c.beginPath();
        c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x1, bot); c.lineTo(x0, bot);
        c.closePath();
        c.clip();

        const white = c.createLinearGradient(0, cyy - hh, 0, cyy + hh);
        white.addColorStop(0, "#e3e8f1");
        white.addColorStop(0.45, "#ffffff");
        white.addColorStop(1, "#eef1f6");
        c.fillStyle = white;
        c.fillRect(cx - hw, cyy - hh, hw * 2, hh * 2);

        // pupil
        const R = PUPIL_R;
        const half = (openBot - openTop) / 2;
        const px = cx + e.eyeX * (hw - R + 14);
        const py = (openTop + openBot) / 2 - e.eyeY * Math.max(30, half - R + 30);
        const rx = R * (1 - 0.07 * Math.abs(e.eyeX)), ry = R * (1 - 0.05 * Math.abs(e.eyeY));
        const iris = c.createRadialGradient(px, py + R * 0.3, 0, px, py, R);
        iris.addColorStop(0, "#27324a");
        iris.addColorStop(0.55, "#0e1119");
        iris.addColorStop(1, "#040508");
        c.fillStyle = iris;
        c.beginPath();
        c.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "#ffffff";
        c.beginPath();
        c.arc(px - R * 0.34, py - R * 0.36, R * 0.27, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 0.9;
        c.beginPath();
        c.arc(px + R * 0.37, py + R * 0.4, R * 0.11, 0, Math.PI * 2);
        c.fill();
        c.globalAlpha = 1;

        // shade under the brow
        c.save();
        c.translate(cx, top);
        c.rotate(Math.atan(slope));
        const shade = c.createLinearGradient(0, 0, 0, 56);
        shade.addColorStop(0, "rgba(8,12,24,0.5)");
        shade.addColorStop(1, "rgba(8,12,24,0)");
        c.fillStyle = shade;
        c.fillRect(-hw - 60, 0, hw * 2 + 120, 56);
        c.restore();
        c.restore();

        c.strokeStyle = INK;
        c.lineCap = "round";
        c.lineWidth = 12;
        c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
        if (e.lower > 0.001 || e.blink > 0.001) {
          c.lineWidth = 9;
          c.beginPath(); c.moveTo(x0, bot); c.lineTo(x1, bot); c.stroke();
        }
      } else {
        // shut: one inked crease with a slate highlight under it
        c.lineCap = "round";
        c.strokeStyle = "#5d6884";
        c.lineWidth = 5;
        c.beginPath();
        c.moveTo(cx - hw + 34, closeY + 6); c.quadraticCurveTo(cx, closeY + 30, cx + hw - 34, closeY + 6);
        c.stroke();
        c.strokeStyle = INK;
        c.lineWidth = 14;
        c.beginPath();
        c.moveTo(cx - hw + 30, closeY - 6); c.quadraticCurveTo(cx, closeY + 18, cx + hw - 30, closeY - 6);
        c.stroke();
      }
      c.restore();
    }
    eyes.tex.needsUpdate = true;
  }

  const LIP = "#43231c", INSIDE = "#2a0c10", TOOTH = "#f7f2e9", TONGUE = "#d9635d";
  const MOUTHS = {
    neutral: { jaw: 0 },
    confident: { jaw: 0 },
    stutter: { jaw: 0.2 },
    talkE: { jaw: 0.3 },
    talkO: { jaw: 0.6 },
    talkA: { jaw: 0.9 },
    surprised: { jaw: 1 },
  };

  function drawMouth(shape, time) {
    const c = mouth.ctx, W = mouth.canvas.width, H = mouth.canvas.height;
    c.clearRect(0, 0, W, H);
    c.save();
    c.translate(W / 2, H / 2);
    c.scale(1.3, 1.3);
    c.lineCap = "round";
    c.lineJoin = "round";
    const line = (width, color, draw) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      draw();
      c.stroke();
    };
    const chinShade = (y, w) =>
      line(9, "rgba(176,116,90,0.5)", () => { c.moveTo(-w, y); c.quadraticCurveTo(0, y + 12, w, y); });
    // open mouth: dark inside, `inside()` painted clipped to the lips, then the lip outline
    const open = (lips, inside) => {
      c.fillStyle = INSIDE;
      c.fill(lips);
      c.save();
      c.clip(lips);
      inside();
      c.restore();
      c.strokeStyle = LIP;
      c.lineWidth = 14;
      c.stroke(lips);
    };
    const tongue = (y, rx, ry) => {
      c.fillStyle = TONGUE;
      c.beginPath(); c.ellipse(0, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
    };
    const teeth = (draw) => { c.fillStyle = TOOTH; c.beginPath(); draw(); c.closePath(); c.fill(); };
    const lips = new Path2D();

    if (shape === "neutral") {
      chinShade(52, 46);
      line(18, LIP, () => { c.moveTo(-108, 10); c.quadraticCurveTo(0, -16, 108, 10); });
    } else if (shape === "confident") {
      chinShade(58, 46);
      line(18, LIP, () => { c.moveTo(-112, 4); c.bezierCurveTo(-40, 34, 62, 30, 122, -30); });
      line(11, LIP, () => { c.moveTo(136, -60); c.quadraticCurveTo(160, -30, 140, 0); });
    } else if (shape === "stutter") {
      // clenched teeth with a wobbling lip line, slightly off-centre
      chinShade(84, 50);
      c.rotate(-0.07);
      c.translate(8, 0);
      const ph = time * 19;
      const hwid = 132, n = 32;
      const edge = (sign, phase) => (x) =>
        sign * 44 + 11 * Math.sin(x * 0.062 + phase) * (1 - Math.pow(Math.abs(x) / hwid, 4));
      const topE = edge(-1, ph), botE = edge(1, ph + 1.4);
      for (let i = 0; i <= n; i++) { const x = lerp(-hwid, hwid, i / n); i ? lips.lineTo(x, topE(x)) : lips.moveTo(x, topE(x)); }
      for (let i = n; i >= 0; i--) { const x = lerp(-hwid, hwid, i / n); lips.lineTo(x, botE(x)); }
      lips.closePath();
      open(lips, () => {
        c.fillStyle = TOOTH;
        c.fillRect(-160, -80, 320, 160);
        for (let x = -88; x <= 88; x += 44) line(5, "#b3a999", () => { c.moveTo(x, -70); c.lineTo(x, 70); });
        line(8, LIP, () => {
          for (let i = 0; i <= n; i++) {
            const x = lerp(-hwid, hwid, i / n), y = 8 * Math.sin(x * 0.062 + ph + 0.7);
            i ? c.lineTo(x, y) : c.moveTo(x, y);
          }
        });
      });
    } else if (shape === "talkA") {
      chinShade(126, 44);
      lips.moveTo(-150, -76);
      lips.quadraticCurveTo(0, -104, 150, -76);
      lips.bezierCurveTo(152, 40, 92, 98, 0, 98);
      lips.bezierCurveTo(-92, 98, -152, 40, -150, -76);
      lips.closePath();
      open(lips, () => {
        tongue(86, 82, 48);
        teeth(() => { c.moveTo(-170, -120); c.lineTo(170, -120); c.lineTo(170, -52); c.quadraticCurveTo(0, -34, -170, -52); });
      });
    } else if (shape === "talkO") {
      chinShade(102, 40);
      lips.ellipse(0, 0, 60, 72, 0, 0, Math.PI * 2);
      open(lips, () => tongue(66, 44, 28));
    } else if (shape === "talkE") {
      chinShade(92, 50);
      lips.moveTo(-166, -30);
      lips.quadraticCurveTo(0, -60, 166, -30);
      lips.quadraticCurveTo(180, 2, 150, 36);
      lips.quadraticCurveTo(0, 70, -150, 36);
      lips.quadraticCurveTo(-180, 2, -166, -30);
      lips.closePath();
      open(lips, () => {
        teeth(() => { c.moveTo(-190, -80); c.lineTo(190, -80); c.lineTo(190, -10); c.quadraticCurveTo(0, 0, -190, -10); });
        teeth(() => { c.moveTo(-190, 90); c.lineTo(190, 90); c.lineTo(190, 26); c.quadraticCurveTo(0, 32, -190, 26); });
        for (let x = -92; x <= 92; x += 46) line(4, "#cdc5b6", () => { c.moveTo(x, -70); c.lineTo(x, -8); });
      });
    } else {
      // surprised: tall gasp
      chinShade(122, 40);
      lips.ellipse(0, 4, 68, 94, 0, 0, Math.PI * 2);
      open(lips, () => tongue(94, 54, 34));
    }
    c.restore();
    mouth.tex.needsUpdate = true;
  }

  // ------------------------------------------------------------------- pose
  const DEFAULTS = {
    eyeX: 0, eyeY: 0, browAngle: 0, blink: 0, mouthShape: "neutral",
    headYaw: 0, headPitch: 0, headRoll: 0,
    shoulderShrug: 0, leanForward: 0, sweatDrop: 0, time: 0,
  };
  const num = (v, d) => (Number.isFinite(v) ? v : d);

  function setPose(opts = {}) {
    const eyeX = clamp(num(opts.eyeX, DEFAULTS.eyeX), -1, 1);
    const eyeY = clamp(num(opts.eyeY, DEFAULTS.eyeY), -1, 1);
    const brow = clamp(num(opts.browAngle, DEFAULTS.browAngle), -1, 1);
    const blink = clamp(num(opts.blink, DEFAULTS.blink), 0, 1);
    const shape = MOUTHS[opts.mouthShape] ? opts.mouthShape : DEFAULTS.mouthShape;
    const shrug = clamp(num(opts.shoulderShrug, DEFAULTS.shoulderShrug), 0, 1);
    const lean = clamp(num(opts.leanForward, DEFAULTS.leanForward), -1, 1);
    const sweatAmt = clamp(num(opts.sweatDrop, DEFAULTS.sweatDrop), 0, 1);
    const time = num(opts.time, DEFAULTS.time);
    const breath = Math.sin((time * Math.PI * 2) / 3.6);

    // brows + lids. theta > 0 drops the inner end of each brow.
    const theta = 0.12 + (brow > 0 ? 0.27 : 0.42) * brow;
    const cover = 0.03 + (brow > 0 ? 0.02 : 0.024) * brow - 0.006 * eyeY; // lid depth at eye centre
    const lower = (shape === "confident" ? 0.016 : 0) + 0.008 * Math.max(brow, 0);
    for (const b of brows) {
      const s = b.userData.side;
      const lidY = EYE.y + EYE.hh - cover - blink * 0.014;
      b.rotation.z = s * theta * (1 - 0.6 * blink);
      b.position.set(s * (EYE.dx + 0.004), lidY + 0.027 / Math.cos(theta), FRONT + 0.012);
    }
    const eyeKey = [eyeX, eyeY, theta, cover, lower, blink].map((v) => v.toFixed(4)).join();
    if (eyeKey !== eyes.key) {
      eyes.key = eyeKey;
      drawEyes({ eyeX, eyeY, theta, cover, lower, blink });
    }

    // mouth + jaw
    const mouthKey = shape === "stutter" ? `stutter${time.toFixed(3)}` : shape;
    if (mouthKey !== mouth.key) {
      mouth.key = mouthKey;
      drawMouth(shape, time);
    }
    jaw.position.y = -0.03 * MOUTHS[shape].jaw;

    // head
    neck.rotation.set(
      num(opts.headPitch, DEFAULTS.headPitch) - lean * 0.13,
      num(opts.headYaw, DEFAULTS.headYaw),
      num(opts.headRoll, DEFAULTS.headRoll),
    );
    neck.position.y = by(NECK_Y) - 0.02 * shrug + 0.004 * breath;

    // body
    body.rotation.x = lean * 0.24;
    chest.scale.set(1 + 0.006 * breath, 1 + 0.01 * breath, 1 + 0.022 * breath);
    shoulders.position.y = 0.08 * shrug + 0.006 * breath;
    arms.forEach((a, i) => {
      const s = i ? 1 : -1;
      a.position.x = s * (0.6 + 0.02 * shrug);
      a.rotation.z = s * 0.04 * shrug;
    });
    collar.position.y = -0.03 * shrug;
    fins.forEach((f, i) => { f.rotation.z = (i ? 1 : -1) * 0.03 * shrug; });

    // sweat
    sweat.visible = sweatAmt > 0.001;
    if (sweat.visible) {
      const k = 0.55 + 0.45 * sweatAmt;
      sweat.scale.set(k, k, k);
      sweat.position.set(0.35, 0.29 - 0.05 * sweatAmt, FRONT + 0.012);
      sweat.rotation.z = 0.2;
    }
  }

  setPose();
  return { group, setPose };
}
