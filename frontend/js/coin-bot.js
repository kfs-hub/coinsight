/**
 * Coinsight — CoinBot procedural eye-tracking SVG avatar engine.
 *
 * Adapted from Bloub (https://github.com/jeremy-prt/bloub) by Jérémy Perret
 * under the MIT License — zero-dependency vanilla JS port with dark-theme
 * obsidian glass palettes, lazy eye-fit caching, and a single shared RAF loop.
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const RAYON = 100;
  const DEMI_VIEWBOX = 158;
  const PROFILE_SAMPLES = 64;

  const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const r2 = v => Math.round(v * 100) / 100;
  const deg = d => (d * Math.PI) / 180;

  const easings = {
    easeOutCubic: t => 1 - Math.pow(1 - t, 3),
    easeInOutCubic: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    easeOutQuint: t => 1 - Math.pow(1 - t, 5)
  };

  function loopNoise(t, period, seed = 0) {
    const p = (t / period) * TAU;
    return (
      0.55 * Math.sin(p + seed) +
      0.3 * Math.sin(2 * p + seed * 1.7 + 1.1) +
      0.15 * Math.sin(3 * p + seed * 2.3 + 2.4)
    );
  }

  function createRng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mixHex(from, to, t) {
    const parse = h => {
      const clean = String(h || '#000000').replace('#', '');
      const v = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16) || 0;
      return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
    };
    const a = parse(from);
    const b = parse(to);
    const c = a.map((x, i) => Math.round(x + (b[i] - x) * clamp(t)));
    return '#' + c.map(x => x.toString(16).padStart(2, '0')).join('');
  }

  function wheel(hue, s = 0.62, l = 0.66) {
    const h = ((hue % 360) + 360) % 360;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
      h < 60 ? [c, x, 0] :
      h < 120 ? [x, c, 0] :
      h < 180 ? [0, c, x] :
      h < 240 ? [0, x, c] :
      h < 300 ? [x, 0, c] : [c, 0, x];
    const hex = v => Math.round((v + m) * 255).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  }

  // ── Radial profiles (extracted from reference motion) ──────────────────────
  const PROFILES = {
    egg: [0.8369,0.8424,0.8497,0.8585,0.8674,0.8775,0.8878,0.8983,0.9089,0.9185,0.9288,0.9374,0.9445,0.9504,0.9543,0.9559,0.9555,0.9519,0.9466,0.9389,0.9302,0.9193,0.9085,0.8969,0.8852,0.8734,0.8625,0.8513,0.8411,0.8325,0.8243,0.8179,0.8137,0.8112,0.8102,0.8128,0.8178,0.8262,0.8374,0.8518,0.8702,0.8922,0.9169,0.9446,0.9741,1.0023,1.0267,1.0433,1.0481,1.0393,1.0216,0.9970,0.9697,0.9418,0.9169,0.8949,0.8760,0.8604,0.8490,0.8394,0.8337,0.8314,0.8305,0.8326],
    hexagon: [0.9210,0.9282,0.9441,0.9706,0.9984,1.0059,0.9896,0.9562,0.9290,0.9124,0.9047,0.9058,0.9157,0.9349,0.9642,0.9873,0.9882,0.9665,0.9336,0.9105,0.8968,0.8918,0.8955,0.9080,0.9293,0.9611,0.9820,0.9812,0.9590,0.9282,0.9089,0.8978,0.8964,0.9026,0.9189,0.9439,0.9778,0.9990,0.9964,0.9713,0.9439,0.9274,0.9196,0.9206,0.9308,0.9502,0.9799,1.0121,1.0226,1.0071,0.9752,0.9510,0.9366,0.9316,0.9351,0.9485,0.9711,1.0026,1.0213,1.0155,0.9863,0.9547,0.9347,0.9232],
    triangle: [0.7819,0.8211,0.8747,0.9440,1.0223,1.0960,1.1401,1.1340,1.0808,1.0047,0.9265,0.8603,0.8104,0.7730,0.7450,0.7273,0.7151,0.7118,0.7148,0.7245,0.7427,0.7680,0.8037,0.8518,0.9148,0.9876,1.0583,1.1073,1.1109,1.0667,0.9940,0.9164,0.8482,0.7948,0.7555,0.7261,0.7056,0.6925,0.6859,0.6869,0.6938,0.7084,0.7305,0.7615,0.8040,0.8595,0.9311,1.0092,1.0791,1.1171,1.1054,1.0501,0.9779,0.9050,0.8450,0.7990,0.7656,0.7413,0.7258,0.7160,0.7146,0.7204,0.7330,0.7528]
  };

  const ANGLES = Array.from({ length: PROFILE_SAMPLES }, (_, i) => (i / PROFILE_SAMPLES) * TAU);
  const COS = ANGLES.map(Math.cos);
  const SIN = ANGLES.map(Math.sin);

  // ── Silhouette geometry ────────────────────────────────────────────────────
  function silhouette(name, pose = {}) {
    return { radii: [...PROFILES[name]], rot: 0, cx: 0, cy: 0, sx: 1, sy: 1, ...pose };
  }

  function circle(radius, pose = {}) {
    return { radii: new Array(PROFILE_SAMPLES).fill(radius), rot: 0, cx: 0, cy: 0, sx: 1, sy: 1, ...pose };
  }

  function blendSilhouette(a, b, t, out) {
    const dst = out || { radii: new Array(PROFILE_SAMPLES), rot: 0, cx: 0, cy: 0, sx: 1, sy: 1 };
    for (let i = 0; i < PROFILE_SAMPLES; i++) {
      dst.radii[i] = lerp(a.radii[i] ?? 1, b.radii[i] ?? 1, t);
    }
    let dRot = b.rot - a.rot;
    while (dRot > Math.PI) dRot -= TAU;
    while (dRot < -Math.PI) dRot += TAU;
    dst.rot = a.rot + dRot * t;
    dst.cx = lerp(a.cx, b.cx, t);
    dst.cy = lerp(a.cy, b.cy, t);
    dst.sx = lerp(a.sx, b.sx, t);
    dst.sy = lerp(a.sy, b.sy, t);
    return dst;
  }

  function toPoints(s, scale, out = []) {
    const cr = Math.cos(s.rot);
    const sr = Math.sin(s.rot);
    for (let i = 0; i < PROFILE_SAMPLES; i++) {
      const r = s.radii[i] ?? 1;
      const x = r * COS[i];
      const y = r * SIN[i];
      const rx = x * cr - y * sr;
      const ry = x * sr + y * cr;
      const p = out[i] || { x: 0, y: 0 };
      p.x = (rx * s.sx + s.cx) * scale;
      p.y = (ry * s.sy + s.cy) * scale;
      out[i] = p;
    }
    out.length = PROFILE_SAMPLES;
    return out;
  }

  function closedPath(pts, tension = 1 / 6) {
    const n = pts.length;
    if (n < 3) return '';
    let d = `M${r2(pts[0].x)} ${r2(pts[0].y)}`;
    for (let i = 0; i < n; i++) {
      const p0 = pts[(i - 1 + n) % n];
      const p1 = pts[i];
      const p2 = pts[(i + 1) % n];
      const p3 = pts[(i + 2) % n];
      const c1x = p1.x + (p2.x - p0.x) * tension;
      const c1y = p1.y + (p2.y - p0.y) * tension;
      const c2x = p2.x - (p3.x - p1.x) * tension;
      const c2y = p2.y - (p3.y - p1.y) * tension;
      d += `C${r2(c1x)} ${r2(c1y)} ${r2(c2x)} ${r2(c2y)} ${r2(p2.x)} ${r2(p2.y)}`;
    }
    return `${d}Z`;
  }

  function profileFromPolygon(poly, cx, cy) {
    const radii = new Array(PROFILE_SAMPLES).fill(0);
    const n = poly.length;
    for (let k = 0; k < PROFILE_SAMPLES; k++) {
      const dx = COS[k];
      const dy = SIN[k];
      let best = 0;
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-9) continue;
        const px = a.x - cx;
        const py = a.y - cy;
        const t = (px * ey - py * ex) / den;
        const u = (px * dy - py * dx) / den;
        if (t > best && u >= 0 && u <= 1) best = t;
      }
      radii[k] = best;
    }
    return radii;
  }

  function hullOfCircles(x1, y1, r1, x2, y2, r2v, steps = 96) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy) || 1e-6;
    const base = Math.atan2(dy, dx);
    const spread = Math.acos(Math.max(-1, Math.min(1, (r1 - r2v) / dist)));
    const pts = [];
    for (let i = 0; i <= steps / 2; i++) {
      const a = base + spread + ((TAU - 2 * spread) * i) / (steps / 2);
      pts.push({ x: x1 + Math.cos(a) * r1, y: y1 + Math.sin(a) * r1 });
    }
    for (let i = 0; i <= steps / 2; i++) {
      const a = base - spread + ((2 * spread) * i) / (steps / 2);
      pts.push({ x: x2 + Math.cos(a) * r2v, y: y2 + Math.sin(a) * r2v });
    }
    return pts;
  }

  function radiusAtAngle(radii, angle) {
    const n = radii.length;
    const t = ((((angle / TAU) % 1) + 1) % 1) * n;
    const i = Math.floor(t);
    return lerp(radii[i % n] ?? 1, radii[(i + 1) % n] ?? 1, t - i);
  }

  function superellipseProfile(n, sx = 1, sy = 1) {
    return ANGLES.map((_, i) => {
      const c = Math.pow(Math.abs(COS[i] / sx), n);
      const s = Math.pow(Math.abs(SIN[i] / sy), n);
      return Math.pow(c + s, -1 / n);
    });
  }

  function unionOfCirclesProfile(circles) {
    const out = new Array(PROFILE_SAMPLES).fill(0);
    for (let i = 0; i < PROFILE_SAMPLES; i++) {
      const dx = COS[i];
      const dy = SIN[i];
      let best = 0;
      for (const c of circles) {
        const b = dx * c.x + dy * c.y;
        const disc = b * b - (c.x * c.x + c.y * c.y - c.r * c.r);
        if (disc < 0) continue;
        const t = b + Math.sqrt(disc);
        if (t > best) best = t;
      }
      out[i] = best;
    }
    return out;
  }

  function roundedPolygon(verts, rc, arcSteps = 10) {
    const n = verts.length;
    const out = [];
    const normal = (a, b) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      return Math.atan2(-dx / len, dy / len);
    };
    for (let i = 0; i < n; i++) {
      const prev = verts[(i - 1 + n) % n];
      const cur = verts[i];
      const next = verts[(i + 1) % n];
      const a0 = normal(prev, cur);
      const a1 = normal(cur, next);
      let d = a1 - a0;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      for (let k = 0; k <= arcSteps; k++) {
        const a = a0 + (d * k) / arcSteps;
        out.push({ x: cur.x + Math.cos(a) * rc, y: cur.y + Math.sin(a) * rc });
      }
    }
    return out;
  }

  function regularPolygonProfile(sides, radius, rc, rotationDeg = 0) {
    const rot = deg(rotationDeg);
    const verts = Array.from({ length: sides }, (_, i) => {
      const a = rot + (i / sides) * TAU;
      return { x: Math.cos(a) * (radius - rc), y: Math.sin(a) * (radius - rc) };
    });
    return profileFromPolygon(roundedPolygon(verts, rc), 0, 0);
  }

  function polyPath(pts, scale = 1) {
    if (pts.length < 3) return '';
    let d = '';
    for (let i = 0; i < pts.length; i++) {
      d += `${i === 0 ? 'M' : 'L'}${r2(pts[i].x * scale)} ${r2(pts[i].y * scale)}`;
    }
    return `${d}Z`;
  }

  function capsulePath(w, h) {
    const hw = Math.max(w, 0.01) / 2;
    const hh = Math.max(h, 0.01) / 2;
    const r = Math.min(hw, hh);
    return (
      `M${r2(-hw)} ${r2(-hh + r)}` +
      `A${r2(r)} ${r2(r)} 0 0 1 ${r2(-hw + r)} ${r2(-hh)}` +
      `L${r2(hw - r)} ${r2(-hh)}` +
      `A${r2(r)} ${r2(r)} 0 0 1 ${r2(hw)} ${r2(-hh + r)}` +
      `L${r2(hw)} ${r2(hh - r)}` +
      `A${r2(r)} ${r2(r)} 0 0 1 ${r2(hw - r)} ${r2(hh)}` +
      `L${r2(-hw + r)} ${r2(hh)}` +
      `A${r2(r)} ${r2(r)} 0 0 1 ${r2(-hw)} ${r2(hh - r)}Z`
    );
  }

  // ── 3D spherical eye projection & liveliness ──────────────────────────────
  const EYE_SPLIT = 15.46;
  const EYE_W = 0.186;
  const EYE_H = 0.412;
  const REST_GAZE = { yaw: 14, pitch: 12, roll: -8 };

  function spinVec(u, v, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [
      [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s],
      [v[0] * c - u[0] * s, v[1] * c - u[1] * s, v[2] * c - u[2] * s]
    ];
  }

  function eyePoses(gaze, scale, split = EYE_SPLIT) {
    let f = [0, 0, 1];
    let right = [1, 0, 0];
    let down = [0, 1, 0];

    [f, right] = spinVec(f, right, deg(gaze.yaw));
    [down, f] = spinVec(down, f, deg(gaze.pitch));
    [right, down] = spinVec(right, down, deg(gaze.roll));

    const build = side => {
      const [ef, er] = spinVec(f, right, deg(split * side));
      return {
        x: ef[0] * scale,
        y: ef[1] * scale,
        a: er[0],
        b: er[1],
        c: down[0],
        d: down[1],
        depth: ef[2]
      };
    };
    return [build(-1), build(1)];
  }

  const BLINK_RNG = createRng(0x5eed);
  const BLINKS = (() => {
    const out = [];
    let t = 1.4;
    while (t < 1200) {
      out.push(t);
      t += 1.9 + BLINK_RNG() * 2.7;
      if (BLINK_RNG() < 0.18) {
        out.push(t);
        t += 0.24;
      }
    }
    return out;
  })();
  const BLINK_DUR = 0.18;

  function blinkLid(t) {
    const tm = t % 1180;
    for (let i = 0; i < BLINKS.length; i++) {
      const start = BLINKS[i];
      if (tm < start) break;
      const k = (tm - start) / BLINK_DUR;
      if (k >= 0 && k <= 1) {
        return k < 0.45 ? 1 - k / 0.45 : (k - 0.45) / 0.55;
      }
    }
    return 1;
  }

  function liveliness(t, opt = {}) {
    const { wander = 1, blink = true, float = true } = opt;
    return {
      dYaw: (loopNoise(t, 11.3, 0.4) * 5.5 + loopNoise(t, 3.7, 2.1) * 1.6) * wander,
      dPitch: (loopNoise(t, 9.1, 1.3) * 4.2 + loopNoise(t, 4.3, 0.7) * 1.3) * wander,
      dRoll: loopNoise(t, 13.7, 3.2) * 2.2 * wander,
      lid: blink ? blinkLid(t) : 1,
      driftX: float ? loopNoise(t, 7.9, 1.9) * 0.006 : 0,
      driftY: float ? loopNoise(t, 5.3, 0.3) * 0.007 : 0,
      breath: float ? 1 + Math.sin((t / 3.4) * TAU) * 0.005 : 1
    };
  }

  function blinkScale(lid) {
    return 0.06 + 0.94 * clamp(lid);
  }

  // ── 3D orbital rings & particles ──────────────────────────────────────────
  function arcRender(seed, t, scale, id, opacity = 1) {
    const spin = seed.phase + t * seed.speed * TAU;
    const cu = Math.cos(seed.tilt);
    const su = Math.sin(seed.tilt);
    const kz = Math.sqrt(Math.max(0, 1 - seed.k * seed.k));

    const N = 48;
    const span = seed.sweep * TAU;
    let front = '';
    let back = '';
    let prev = null;

    for (let i = 0; i <= N; i++) {
      const th = spin + (i / N) * span;
      const ct = Math.cos(th);
      const st = Math.sin(th);
      const x = seed.a * (ct * cu + st * -su * seed.k) + seed.cx;
      const y = seed.a * (ct * su + st * cu * seed.k) + seed.cy;
      const z = seed.a * st * kz;

      const behind = z < 0;
      const sx = r2(x * scale);
      const sy = r2(y * scale);
      const cmd = behind !== prev ? 'M' : 'L';
      if (behind) back += `${cmd}${sx} ${sy}`;
      else front += `${cmd}${sx} ${sy}`;
      prev = behind;
    }

    const gx = Math.cos(seed.tilt) * seed.a * scale;
    const gy = Math.sin(seed.tilt) * seed.a * scale;
    return {
      id,
      front,
      back,
      width: seed.width * scale,
      opacity,
      grad: {
        x1: r2(seed.cx * scale - gx),
        y1: r2(seed.cy * scale - gy),
        x2: r2(seed.cx * scale + gx),
        y2: r2(seed.cy * scale + gy),
        stops: [wheel(seed.hue), wheel(seed.hue + seed.hueSpan * 0.5), wheel(seed.hue + seed.hueSpan)]
      }
    };
  }

  const RING_RNG = createRng(0xa11ce);
  const RINGS = Array.from({ length: 6 }, (_, i) => ({
    a: 1.28 + RING_RNG() * 0.1,
    k: 0.08 + RING_RNG() * 0.38,
    tilt: (i / 6) * Math.PI + RING_RNG() * 0.5,
    speed: 2.2 + RING_RNG() * 0.6,
    phase: RING_RNG() * TAU,
    sweep: 0.6 + RING_RNG() * 0.25,
    hue: 215 + i * 32 + RING_RNG() * 18,
    hueSpan: 75 + RING_RNG() * 45,
    width: 0.055 + RING_RNG() * 0.012,
    cx: 0,
    cy: 0.04
  }));

  const COMET_RNG = createRng(0xc0e7);
  const COMET_RIBBONS = Array.from({ length: 4 }, (_, i) => {
    const d = i - 1.5;
    return {
      a: 0.88 * (1 + d * 0.03),
      k: (0.16 / 0.88) * (1 + d * 0.16),
      tilt: deg(34) + d * 0.035,
      speed: 210 / 360,
      phase: -i * 0.045 + COMET_RNG() * 0.012,
      sweep: 0.34,
      hue: 205 + i * 52 + COMET_RNG() * 15,
      hueSpan: 85,
      width: 0.095,
      cx: 0,
      cy: 0
    };
  });

  const DOT_X = [-0.557, -0.013, 0.532];
  const DOT_R = 0.17;
  const DOT_PEAK = 1.26;
  const COMET_DOT = 0.135;

  const P_RNG = createRng(0xbeef);
  const PARTICLES = Array.from({ length: 5 }, (_, i) => ({
    birth: i * 0.2,
    angle: P_RNG() * TAU,
    rho: 0.58 + P_RNG() * 0.18
  }));

  function particles(t, scale) {
    const out = [];
    for (const p of PARTICLES) {
      const u = t - p.birth;
      if (u < 0 || u > 0.62) continue;
      const rho = p.rho * Math.pow(0.75, u * 10);
      const a = p.angle + deg(u * 100);
      out.push({
        x: Math.cos(a) * rho * scale,
        y: Math.sin(a) * rho * scale,
        r: (0.042 + 0.028 * clamp(u / 0.55)) * scale,
        depth: clamp(1 - rho / 0.8),
        opacity: clamp(u / 0.06) * clamp((0.62 - u) / 0.08)
      });
    }
    return out;
  }

  const NOTIF_ANGLE = -42;
  const NOTIF_DIST = 1.003;
  const NOTIF_R = 0.175;
  const NOTIF_POP = 1.16;
  const NOTIF_MARGIN = 0.062;

  // ── Non-radial shapes for states ──────────────────────────────────────────
  const BAR_UPRIGHT_CY = -0.1875;
  const BAR_UPRIGHT = profileFromPolygon(hullOfCircles(0, -0.505, 0.132, 0, 0.13, 0.075), 0, BAR_UPRIGHT_CY);
  const BAR_ITALIC = profileFromPolygon(hullOfCircles(0, -0.2535, 0.1345, 0, 0.2535, 0.1345), 0, 0);
  const TEAR = polyPath(hullOfCircles(0, 0, 0.118, 0, 0.172, 0.012));

  const barUpright = (pose = {}) => ({ radii: [...BAR_UPRIGHT], rot: 0, cx: 0, cy: BAR_UPRIGHT_CY, sx: 1, sy: 1, ...pose });
  const barItalic = (pose = {}) => ({ radii: [...BAR_ITALIC], rot: 0, cx: 0, cy: 0, sx: 1, sy: 1, ...pose });

  const TRI_ORBIT = 0.213;
  const spinningTriangle = rot => silhouette('triangle', {
    rot,
    cx: -TRI_ORBIT * Math.sin(rot),
    cy: TRI_ORBIT * Math.cos(rot)
  });

  // ── Expressions ────────────────────────────────────────────────────────────
  const eyeCfg = (w, h, tilt = 0, open = 1) => ({ w, h, tilt, open });
  const eyePair = (w, h, tilt = 0, open = 1) => [eyeCfg(w, h, tilt, open), eyeCfg(w, h, -tilt, open)];

  const EXPRESSIONS = [
    { id: 'neutre', gaze: { ...REST_GAZE }, split: EYE_SPLIT, eyes: [eyeCfg(EYE_W, EYE_H), eyeCfg(EYE_W, EYE_H)] },
    { id: 'attentif', gaze: { yaw: 2, pitch: 4, roll: -3 }, split: 16, eyes: eyePair(0.21, 0.45) },
    { id: 'surpris', gaze: { yaw: 2, pitch: -2, roll: 0 }, split: 19, eyes: eyePair(0.42, 0.45) },
    { id: 'excite', gaze: { yaw: 4, pitch: -8, roll: 0 }, split: 19, eyes: eyePair(0.36, 0.52, -10) },
    { id: 'heureux', gaze: { yaw: 3, pitch: 8, roll: 0 }, split: 17, eyes: eyePair(0.28, 0.17, 14) },
    { id: 'hilare', gaze: { yaw: 2, pitch: 12, roll: 0 }, split: 18, eyes: eyePair(0.34, 0.13, 20) },
    { id: 'curieux', gaze: { yaw: 14, pitch: -6, roll: -13 }, split: 16.5, eyes: [eyeCfg(0.24, 0.47, -8), eyeCfg(0.2, 0.38, -8)] },
    { id: 'confus', gaze: { yaw: -12, pitch: 3, roll: 8 }, split: 16.5, eyes: [eyeCfg(0.2, 0.44, -16), eyeCfg(0.28, 0.17, 14)] },
    { id: 'fier', gaze: { yaw: 4, pitch: 14, roll: 0 }, split: 17, eyes: eyePair(0.3, 0.15, 18) },
    { id: 'timide', gaze: { yaw: -16, pitch: -12, roll: -6 }, split: 14, eyes: eyePair(0.17, 0.3) },
    { id: 'somnolent', gaze: { yaw: 5, pitch: -8, roll: -3 }, split: 16, eyes: eyePair(0.2, 0.42, 0, 0.45) }
  ];
  const EXPRESSION_BY_ID = new Map(EXPRESSIONS.map(e => [e.id, e]));

  function lerpEyeCfg(a, b, t) {
    return {
      w: lerp(a.w, b.w, t),
      h: lerp(a.h, b.h, t),
      tilt: lerp(a.tilt ?? 0, b.tilt ?? 0, t),
      open: lerp(a.open, b.open, t)
    };
  }

  function blendExpression(a, b, t) {
    return {
      id: b.id,
      gaze: {
        yaw: lerp(a.gaze.yaw, b.gaze.yaw, t),
        pitch: lerp(a.gaze.pitch, b.gaze.pitch, t),
        roll: lerp(a.gaze.roll, b.gaze.roll, t)
      },
      split: lerp(a.split, b.split, t),
      eyes: [lerpEyeCfg(a.eyes[0], b.eyes[0], t), lerpEyeCfg(a.eyes[1], b.eyes[1], t)]
    };
  }

  // ── Curated Shapes & Dark-Mode Themes ──────────────────────────────────────
  function normalizeRadii(radii, max = 1) {
    const peak = Math.max(...radii);
    if (peak <= 0) return radii;
    const k = max / peak;
    return radii.map(r => r * k);
  }

  const SHAPES = [
    { id: 'cercle', label: 'Orb', radii: new Array(PROFILE_SAMPLES).fill(1) },
    { id: 'squircle', label: 'Squircle', radii: normalizeRadii(superellipseProfile(4.2), 1.13) },
    {
      id: 'galet',
      label: 'Pebble',
      radii: normalizeRadii(
        ANGLES.map(a => 1 + 0.075 * Math.cos(2 * a + 0.5) + 0.035 * Math.cos(3 * a + 2.1)),
        1.02
      )
    },
    { id: 'hexagone', label: 'Hex', radii: regularPolygonProfile(6, 1.04, 0.26, 0) },
    {
      id: 'nuage',
      label: 'Cloud',
      radii: normalizeRadii(
        unionOfCirclesProfile([
          { x: -0.44, y: 0.2, r: 0.54 },
          { x: 0.46, y: 0.2, r: 0.5 },
          { x: 0.02, y: 0.3, r: 0.6 },
          { x: -0.24, y: -0.3, r: 0.48 },
          { x: 0.3, y: -0.24, r: 0.44 }
        ]),
        1.02
      )
    }
  ];
  const SHAPE_BY_ID = new Map(SHAPES.map(s => [s.id, s]));

  const THEMES = [
    { id: 'pearl', label: 'Pearl', body: '#f4f3f7', eye: '#0d0b14', notif: '#f43f5e', glow: 'rgba(165, 180, 252, 0.35)' },
    { id: 'indigo', label: 'Indigo', body: '#a5b4fc', eye: '#0f0c24', notif: '#f43f5e', glow: 'rgba(99, 102, 241, 0.45)' },
    { id: 'violet', label: 'Violet', body: '#c4b5fd', eye: '#140b29', notif: '#38bdf8', glow: 'rgba(139, 92, 246, 0.45)' },
    { id: 'cyan', label: 'Cyan', body: '#67e8f9', eye: '#071b24', notif: '#f43f5e', glow: 'rgba(6, 182, 212, 0.42)' },
    { id: 'emerald', label: 'Mint', body: '#6ee7b7', eye: '#071f17', notif: '#f43f5e', glow: 'rgba(16, 185, 129, 0.42)' },
    { id: 'obsidian', label: 'Noir', body: '#141122', eye: '#f4f3f7', rim: 'rgba(255, 255, 255, 0.26)', notif: '#38bdf8', glow: 'rgba(139, 92, 246, 0.42)' }
  ];
  const THEME_BY_ID = new Map(THEMES.map(t => [t.id, t]));

  // ── Animation States ───────────────────────────────────────────────────────
  function basePose(over = {}) {
    return {
      sil: circle(1),
      offX: 0,
      offY: 0,
      gaze: { ...REST_GAZE },
      split: EYE_SPLIT,
      eyes: [eyeCfg(EYE_W, EYE_H), eyeCfg(EYE_W, EYE_H)],
      eyeAlpha: 1,
      bodyAlpha: 1,
      dots: [],
      arcs: [],
      notif: null,
      dotsBehind: false,
      ...over
    };
  }

  function dotPulse(t, index) {
    const p = ((((t - index * 0.45) / 1.35) % 1) + 1) % 1;
    const k = p < 0.5 ? 0.5 - 0.5 * Math.cos(p * TAU) : 0;
    return clamp(k * 2);
  }

  const STATES = [
    {
      id: 'idle',
      duration: 2.4,
      morph: 0.42,
      blinkIn: false,
      baseFace: true,
      baseBody: true,
      pose: () => basePose()
    },
    {
      id: 'thinking',
      duration: 2.6,
      morph: 0.36,
      blinkIn: true,
      baseFace: false,
      baseBody: false,
      pose: t => {
        const mid = dotPulse(t, 1);
        const emerge = 0.3 + 0.7 * easings.easeOutCubic(clamp(t / 0.28));
        return basePose({
          sil: circle(DOT_R * (1 + (DOT_PEAK - 1) * mid), { cx: DOT_X[1] }),
          eyeAlpha: 0,
          dots: [0, 2].map(i => {
            const k = dotPulse(t, i);
            return {
              x: DOT_X[i] * emerge,
              y: 0,
              r: DOT_R * (1 + (DOT_PEAK - 1) * k),
              opacity: 0.5 + 0.5 * k
            };
          })
        });
      }
    },
    {
      id: 'wink',
      duration: 1.4,
      morph: 0.26,
      blinkIn: true,
      baseFace: false,
      baseBody: true,
      pose: () => basePose({
        gaze: { yaw: -4, pitch: 5, roll: 6 },
        split: 16.25,
        eyes: [
          { w: 0.236, h: 0.464, open: 1 },
          { w: 0.447, h: 0.089, open: 1 }
        ]
      })
    },
    {
      id: 'wide',
      duration: 1.6,
      morph: 0.42,
      blinkIn: true,
      baseFace: false,
      baseBody: true,
      pose: () => basePose({
        gaze: { yaw: 5, pitch: -14, roll: 8 },
        split: 18.4,
        eyes: eyePair(0.34, 0.78)
      })
    },
    {
      id: 'notify',
      duration: 2.2,
      morph: 0.42,
      blinkIn: true,
      baseFace: false,
      baseBody: true,
      pose: t => {
        const p = clamp(t / 0.45);
        const pop = 1 + (NOTIF_POP - 1) * Math.sin(p * Math.PI) * (1 - p * 0.35);
        const r = NOTIF_R * (p < 1 ? pop : 1);
        const a = deg(NOTIF_ANGLE);
        return basePose({
          gaze: { yaw: -20, pitch: -4, roll: -10 },
          split: 18.5,
          eyes: eyePair(0.46, 0.46),
          notif: {
            x: Math.cos(a) * NOTIF_DIST,
            y: Math.sin(a) * NOTIF_DIST,
            r,
            notch: r + NOTIF_MARGIN
          }
        });
      }
    },
    {
      id: 'alert',
      duration: 2.0,
      morph: 0.38,
      blinkIn: false,
      baseFace: false,
      baseBody: false,
      pose: t => {
        const buzz = Math.sin(t * 2.5 * TAU) * 0.008;
        const tilt = deg(14);
        return basePose({
          sil: barItalic({ rot: tilt, cx: 0.05, cy: -0.26 - buzz }),
          eyeAlpha: 0,
          dots: [{
            x: 0.05 - Math.sin(tilt) * 0.56,
            y: -0.26 + Math.cos(tilt) * 0.56 + buzz * 2.2,
            r: 0.118,
            d: TEAR,
            rot: 14,
            opacity: 1
          }]
        });
      }
    },
    {
      id: 'exclaim',
      duration: 1.8,
      morph: 0.38,
      blinkIn: false,
      baseFace: false,
      baseBody: false,
      pose: () => basePose({
        sil: barUpright(),
        eyeAlpha: 0,
        dots: [{ x: -0.012, y: 0.526, r: 0.113, opacity: 1 }]
      })
    },
    {
      id: 'swirl',
      duration: 1.5,
      morph: 0.3,
      blinkIn: true,
      baseFace: true,
      baseBody: true,
      pose: t => basePose({
        arcs: RINGS.slice(0, 3).map((s, i) => ({
          id: `sw${i}`,
          seed: s,
          t,
          opacity: clamp((t - i * 0.06) / 0.14) * clamp((1.42 - t) / 0.32)
        }))
      })
    },
    {
      id: 'orbit',
      duration: 3.4,
      morph: 0.45,
      blinkIn: false,
      baseFace: false,
      baseBody: false,
      pose: t => {
        const ramp = easings.easeInOutCubic(clamp(t / 0.35));
        const rot = -TAU * 0.85 * t * ramp;
        const fade = clamp(t / 0.45);
        return basePose({
          sil: spinningTriangle(rot),
          gaze: {
            yaw: REST_GAZE.yaw + Math.sin(t * 4.5) * 42,
            pitch: 2,
            roll: -10
          },
          eyes: eyePair(0.18, 0.36),
          arcs: RINGS.slice(0, 4).map((s, i) => ({
            id: `rg${i}`,
            seed: s,
            t,
            opacity: fade * clamp((t - i * 0.1) / 0.25)
          }))
        });
      }
    },
    {
      id: 'burst',
      duration: 2.3,
      morph: 0.36,
      blinkIn: false,
      baseFace: false,
      baseBody: false,
      pose: t => {
        const collapse = 1 - 0.82 * easings.easeOutQuint(clamp(t / 0.65));
        const regrow = easings.easeOutQuint(clamp((t - 1.5) / 0.65));
        return basePose({
          sil: circle(collapse + (1 - collapse) * regrow),
          eyeAlpha: clamp((t - 1.65) / 0.4),
          dots: particles(t, 1),
          dotsBehind: true
        });
      }
    },
    {
      id: 'comet',
      duration: 2.2,
      morph: 0.4,
      blinkIn: false,
      baseFace: false,
      baseBody: false,
      pose: t => {
        const collapse = 1 - (1 - COMET_DOT) * easings.easeOutQuint(clamp(t / 0.5));
        const regrow = easings.easeOutQuint(clamp((t - 1.65) / 0.55));
        const fade = clamp((t - 0.1) / 0.22) * clamp((1.8 - t) / 0.28);
        return basePose({
          sil: circle(collapse + (1 - collapse) * regrow, {
            cy: Math.sin(clamp(t / 1.6) * Math.PI) * 0.035
          }),
          eyeAlpha: clamp((t - 1.8) / 0.35),
          arcs: COMET_RIBBONS.map((s, i) => ({ id: `cm${i}`, seed: s, t, opacity: fade }))
        });
      }
    }
  ];
  const STATE_BY_ID = new Map(STATES.map(s => [s.id, s]));

  // ── Gaze helpers ──────────────────────────────────────────────────────────
  const NO_LOOK = { yaw: 0, pitch: 0, mix: 0, spin: 0, wander: 1 };
  const lerpLook = (a, b, t) => ({
    yaw: lerp(a.yaw, b.yaw, t),
    pitch: lerp(a.pitch, b.pitch, t),
    mix: lerp(a.mix, b.mix, t),
    spin: lerp(a.spin, b.spin, t),
    wander: lerp(a.wander, b.wander, t)
  });

  function lookTarget({ nx, ny, baseYaw = 0, basePitch = 4, yawMax = 26, pitchMax = 19, wander = 0 }) {
    return {
      yaw: baseYaw + clamp(nx, -1, 1) * yawMax,
      pitch: basePitch - clamp(ny, -1, 1) * pitchMax,
      mix: 1,
      spin: 0,
      wander
    };
  }

  function tourLook(t, duration = 1.25) {
    return {
      yaw: 0,
      pitch: 0,
      mix: 0,
      spin: 360 * (1 - easings.easeInOutCubic(clamp(t / duration))),
      wander: 1
    };
  }

  // ── Pose blending & BotEngine ─────────────────────────────────────────────
  function blendPose(a, b, t) {
    const out = 1 - t;
    return {
      sil: blendSilhouette(a.sil, b.sil, t),
      offX: lerp(a.offX, b.offX, t),
      offY: lerp(a.offY, b.offY, t),
      gaze: {
        yaw: lerp(a.gaze.yaw, b.gaze.yaw, t),
        pitch: lerp(a.gaze.pitch, b.gaze.pitch, t),
        roll: lerp(a.gaze.roll, b.gaze.roll, t)
      },
      split: lerp(a.split, b.split, t),
      eyes: [lerpEyeCfg(a.eyes[0], b.eyes[0], t), lerpEyeCfg(a.eyes[1], b.eyes[1], t)],
      eyeAlpha: lerp(a.eyeAlpha, b.eyeAlpha, t),
      bodyAlpha: lerp(a.bodyAlpha, b.bodyAlpha, t),
      dots: [
        ...a.dots.map(d => ({ ...d, opacity: d.opacity * out })),
        ...b.dots.map(d => ({ ...d, opacity: d.opacity * t }))
      ],
      arcs: [
        ...a.arcs.map(r => ({ ...r, id: `a${r.id}`, opacity: r.opacity * out })),
        ...b.arcs.map(r => ({ ...r, id: `b${r.id}`, opacity: r.opacity * t }))
      ],
      notif: t < 0.5 ? a.notif : b.notif,
      dotsBehind: t < 0.5 ? a.dotsBehind : b.dotsBehind
    };
  }

  class BotEngine {
    constructor(scale = RAYON, initial = 'idle', shape = null, expression = null) {
      this.scale = scale;
      this.cur = STATE_BY_ID.has(initial) ? initial : 'idle';
      this.prev = null;
      this.departFige = null;
      this.tCur = 0;
      this.tPrev = 0;
      this.blinkAt = -10;
      this.pts = [];
      this.shape = shape;
      this.shapePrev = null;
      this.shapeAt = -10;
      this.expr = expression;
      this.exprPrev = null;
      this.exprAt = -10;
      this.look = NO_LOOK;
      this.lookPrev = NO_LOOK;
      this.lookAt = -10;
      this.lookMorph = 0.22;
    }

    get state() {
      return this.cur;
    }

    setExpression(expression, now = 0) {
      if (expression === this.expr) return;
      this.exprPrev = this.expr;
      this.expr = expression;
      this.exprAt = now;
    }

    exprAtTime(now) {
      const to = this.expr;
      const from = this.exprPrev;
      if (!to || !from) return to;
      const k = (now - this.exprAt) / 0.38;
      if (k >= 1) return to;
      return blendExpression(from, to, easings.easeOutQuint(clamp(k)));
    }

    setShape(radii, now = 0) {
      if (radii === this.shape) return;
      this.shapePrev = this.shape;
      this.shape = radii;
      this.shapeAt = now;
    }

    shapeAtTime(now) {
      const to = this.shape;
      const from = this.shapePrev;
      if (!to || !from) return to;
      const k = (now - this.shapeAt) / 0.45;
      if (k >= 1) return to;
      const t = easings.easeOutQuint(clamp(k));
      return to.map((r, i) => lerp(from[i] ?? r, r, t));
    }

    setLook(look, now, morph = 0.22) {
      if (look && !Number.isFinite(look.yaw + look.pitch + look.mix + look.spin + look.wander)) return;
      this.lookPrev = this.lookAtTime(now);
      this.look = look || NO_LOOK;
      this.lookAt = now;
      this.lookMorph = Math.max(morph, 1 / 60);
    }

    lookAtTime(now) {
      const k = (now - this.lookAt) / this.lookMorph;
      if (k >= 1) return this.look;
      return lerpLook(this.lookPrev, this.look, easings.easeOutQuint(clamp(k)));
    }

    posed(def, t, shape, expr) {
      let pose = def.pose(t);
      if (def.baseBody && shape) {
        pose = { ...pose, sil: { ...pose.sil, radii: shape } };
      }
      if (def.baseFace && expr) {
        pose = { ...pose, gaze: expr.gaze, split: expr.split, eyes: expr.eyes };
      }
      return pose;
    }

    origine(now, shape, expr) {
      if (this.departFige) return this.departFige;
      if (!this.prev) return null;
      const prevDef = STATE_BY_ID.get(this.prev);
      return this.posed(prevDef, Math.max(0, now - this.tPrev), shape, expr);
    }

    poseComposee(now) {
      const def = STATE_BY_ID.get(this.cur);
      const shape = this.shapeAtTime(now);
      const expr = this.exprAtTime(now);
      const pose = this.posed(def, Math.max(0, now - this.tCur), shape, expr);
      const since = now - this.tCur;
      if (since >= def.morph) return pose;
      const origine = this.origine(now, shape, expr);
      if (!origine) return pose;
      return blendPose(origine, pose, easings.easeOutQuint(clamp(since / def.morph)));
    }

    setState(id, now) {
      if (!STATE_BY_ID.has(id) || id === this.cur) return;
      const morph = STATE_BY_ID.get(this.cur).morph;
      const midMorph = this.prev !== null && now - this.tCur < morph;
      this.departFige = midMorph ? this.poseComposee(now) : null;
      this.prev = this.cur;
      this.tPrev = this.tCur;
      this.cur = id;
      this.tCur = now;
      if (STATE_BY_ID.get(id).blinkIn) this.blinkAt = now;
    }

    sample(now, { reducedMotion = false } = {}) {
      const R = this.scale;
      const def = STATE_BY_ID.get(this.cur);
      const shape = this.shapeAtTime(now);
      const expr = this.exprAtTime(now);
      let pose = this.posed(def, Math.max(0, now - this.tCur), shape, expr);

      const since = now - this.tCur;
      const origine = since < def.morph ? this.origine(now, shape, expr) : null;
      if (origine) {
        const ratio = easings.easeOutQuint(clamp(since / def.morph));
        pose = blendPose(origine, pose, ratio);
      }

      const alive = pose.eyeAlpha > 0.01;
      const look = this.lookAtTime(now);
      const life = liveliness(now, {
        wander: alive ? (reducedMotion ? 0.25 : look.wander) : 0,
        blink: alive,
        float: !reducedMotion
      });

      const gaze = {
        yaw: lerp(pose.gaze.yaw, look.yaw, look.mix) + life.dYaw - (reducedMotion ? 0 : look.spin),
        pitch: lerp(pose.gaze.pitch, look.pitch, look.mix) + life.dPitch,
        roll: pose.gaze.roll + life.dRoll
      };

      const forced = clamp((now - this.blinkAt) / 0.2);
      const forcedLid = forced < 1 ? Math.abs(forced * 2 - 1) : 1;
      const lid = Math.min(life.lid, forcedLid);

      const offX = pose.offX + life.driftX;
      const offY = pose.offY + life.driftY;

      const sil = {
        ...pose.sil,
        cx: pose.sil.cx + offX,
        cy: pose.sil.cy + offY,
        sy: pose.sil.sy * life.breath
      };
      const bodyPath = closedPath(toPoints(sil, R, this.pts));
      const bodyRadius = (x, y) => radiusAtAngle(pose.sil.radii, Math.atan2(y, x) - pose.sil.rot);

      const eyes = [];
      if (pose.eyeAlpha > 0.01) {
        const poses = eyePoses(gaze, R, pose.split);
        for (let i = 0; i < 2; i++) {
          const e = poses[i];
          if (e.depth <= 0.02) continue;
          const cfg = pose.eyes[i];
          // Pull eyes gently inward on non-circular custom silhouettes so capsules never clip edge
          const fit = Math.min(bodyRadius(e.x, e.y), 1) * 0.96;
          const phi = deg(cfg.tilt ?? 0);
          const cp = Math.cos(phi);
          const sp = Math.sin(phi);
          const ax = e.a * cp + e.c * sp;
          const ay = e.b * cp + e.d * sp;
          const cx2 = -e.a * sp + e.c * cp;
          const cy2 = -e.b * sp + e.d * cp;
          const k = blinkScale(Math.min(lid, cfg.open));
          eyes.push({
            d: capsulePath(cfg.w * R, cfg.h * R),
            matrix: `matrix(${r2(ax)},${r2(ay * k)},${r2(cx2)},${r2(cy2 * k)},${r2(e.x * fit + offX * R)},${r2(e.y * fit + offY * R)})`,
            alpha: pose.eyeAlpha * clamp(e.depth / 0.12)
          });
        }
      }

      const dots = pose.dots
        .filter(p => p.opacity > 0.01 && p.r > 0.0005)
        .map(p => ({ ...p, x: (p.x + offX) * R, y: (p.y + offY) * R, r: p.r * R }));

      const nFit = pose.notif ? bodyRadius(pose.notif.x, pose.notif.y) : 1;
      const nx = pose.notif ? (pose.notif.x * nFit + offX) * R : 0;
      const ny = pose.notif ? (pose.notif.y * nFit + offY) * R : 0;
      const notif = pose.notif ? { x: nx, y: ny, r: pose.notif.r * R } : null;
      const notch = pose.notif ? { x: nx, y: ny, r: pose.notif.notch * R } : null;

      return {
        bodyPath,
        bodyAlpha: pose.bodyAlpha,
        eyes,
        dots,
        dotsBehind: pose.dotsBehind,
        arcs: pose.arcs
          .filter(a => a.opacity > 0.01)
          .map(a => arcRender(a.seed, a.t, R, a.id, a.opacity)),
        notif,
        notch
      };
    }
  }

  // ── Browser SVG controller & shared animation loop ─────────────────────────
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const instances = new Set();
  let pointer = null;
  let pointerMovedAt = 0;
  let globalListenersAttached = false;
  let rafId = 0;
  let lastMs = 0;
  let uidCounter = 1;
  let reducedMotion = false;

  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = mq.matches;
    mq.addEventListener?.('change', e => { reducedMotion = e.matches; });
  }

  function svgEl(tag, attrs = {}) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    return el;
  }

  function onGlobalPointerMove(e) {
    if (e.pointerType === 'touch') return;
    pointer = { x: e.clientX, y: e.clientY };
    pointerMovedAt = performance.now();
  }

  function onGlobalPointerLeave() {
    pointer = null;
  }

  function attachGlobalListeners() {
    if (globalListenersAttached || typeof window === 'undefined') return;
    globalListenersAttached = true;
    window.addEventListener('pointermove', onGlobalPointerMove, { passive: true });
    document.addEventListener('pointerleave', onGlobalPointerLeave, { passive: true });
    window.addEventListener('blur', onGlobalPointerLeave);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        lastMs = 0;
        ensureLoop();
      }
    });
  }

  function ensureLoop() {
    if (rafId || !instances.size || typeof requestAnimationFrame !== 'function') return;
    rafId = requestAnimationFrame(tickAll);
  }

  function tickAll(ms) {
    if (!instances.size) {
      rafId = 0;
      lastMs = 0;
      return;
    }
    if (document.hidden) {
      rafId = 0;
      lastMs = 0;
      return;
    }
    rafId = requestAnimationFrame(tickAll);
    const dt = lastMs ? Math.min((ms - lastMs) / 1000, 0.064) : 0;
    lastMs = ms;

    for (const bot of instances) {
      bot._tick(dt, ms);
    }
  }

  class CoinBotView {
    constructor(options = {}) {
      this.size = options.size || 64;
      this.vb = options.viewBoxHalf || DEMI_VIEWBOX;
      this.follow = options.follow !== false;
      this.yawMax = options.yawMax ?? 26;
      this.pitchMax = options.pitchMax ?? 19;
      this.theme = THEME_BY_ID.get(options.theme) || THEMES[0];
      this.shapeDef = SHAPE_BY_ID.get(options.shape) || SHAPES[0];
      this.exprDef = EXPRESSION_BY_ID.get(options.expression) || EXPRESSIONS[0];

      this.engine = new BotEngine(
        RAYON,
        options.state || 'idle',
        this.shapeDef.radii,
        this.exprDef
      );
      this.clock = 0;
      this.paused = Boolean(options.paused);
      this.aiming = false;
      this.spinStart = -1;
      this.spinDur = 1.25;
      this.pulseTimer = null;
      this.exprTimer = null;
      this.destroyed = false;

      this.uid = `vb${uidCounter++}`;
      this._buildSvg(options.ariaLabel || 'Coinsight AI assistant');
      this._paint(this.engine.sample(0, { reducedMotion }));

      attachGlobalListeners();
      instances.add(this);
      ensureLoop();
    }

    _buildSvg(ariaLabel) {
      const vb = this.vb;
      const maskId = `${this.uid}-m`;
      const svg = svgEl('svg', {
        class: 'vw-bot-svg',
        width: this.size,
        height: this.size,
        viewBox: `${-vb} ${-vb} ${vb * 2} ${vb * 2}`,
        role: 'img',
        'aria-label': ariaLabel
      });

      const defs = svgEl('defs');
      const mask = svgEl('mask', {
        id: maskId,
        maskUnits: 'userSpaceOnUse',
        x: -vb,
        y: -vb,
        width: vb * 2,
        height: vb * 2
      });
      this._maskBody = svgEl('path', { fill: '#fff' });
      this._maskEyes = [
        svgEl('path', { fill: '#000' }),
        svgEl('path', { fill: '#000' })
      ];
      this._maskNotch = svgEl('circle', { fill: '#000', r: 0 });
      mask.append(this._maskBody, this._maskEyes[0], this._maskEyes[1], this._maskNotch);

      this._gradGroup = svgEl('g');
      defs.append(mask, this._gradGroup);

      this._arcsBack = svgEl('g', { fill: 'none', 'stroke-linecap': 'round' });
      this._dotsBehind = svgEl('g');

      this._bodyGroup = svgEl('g');
      this._bodyPaper = svgEl('path', { fill: this.theme.eye });
      const maskedWrap = svgEl('g', { mask: `url(#${maskId})` });
      this._bodyInk = svgEl('rect', {
        x: -vb,
        y: -vb,
        width: vb * 2,
        height: vb * 2,
        fill: this.theme.body
      });
      maskedWrap.append(this._bodyInk);
      this._bodyRim = svgEl('path', {
        fill: 'none',
        stroke: this.theme.rim || 'none',
        'stroke-width': 3.5
      });
      this._bodyGroup.append(this._bodyPaper, maskedWrap, this._bodyRim);

      this._dotsFront = svgEl('g');
      this._notif = svgEl('circle', { fill: this.theme.notif || '#f43f5e', r: 0 });
      this._arcsFront = svgEl('g', { fill: 'none', 'stroke-linecap': 'round' });

      svg.append(
        defs,
        this._arcsBack,
        this._dotsBehind,
        this._bodyGroup,
        this._dotsFront,
        this._notif,
        this._arcsFront
      );
      this.el = svg;
    }

    setTheme(themeId) {
      const next = THEME_BY_ID.get(themeId);
      if (!next) return;
      this.theme = next;
      this._bodyPaper.setAttribute('fill', next.eye);
      this._bodyInk.setAttribute('fill', next.body);
      this._bodyRim.setAttribute('stroke', next.rim || 'none');
      if (next.rim) this._bodyRim.setAttribute('d', this._maskBody.getAttribute('d') || '');
      this._notif.setAttribute('fill', next.notif || '#f43f5e');
    }

    setPaused(v) {
      this.paused = Boolean(v);
      if (!this.paused && !this.destroyed) {
        this._paint(this.engine.sample(this.clock, { reducedMotion }));
        ensureLoop();
      }
    }

    setShape(shapeId) {
      const next = SHAPE_BY_ID.get(shapeId);
      if (!next) return;
      this.shapeDef = next;
      this.engine.setShape(next.radii, this.clock);
    }

    setState(stateId) {
      clearTimeout(this.pulseTimer);
      this.pulseTimer = null;
      this.engine.setState(stateId, this.clock);
    }

    setExpression(exprId) {
      clearTimeout(this.exprTimer);
      this.exprTimer = null;
      const next = EXPRESSION_BY_ID.get(exprId) || EXPRESSIONS[0];
      this.exprDef = next;
      this.engine.setExpression(next, this.clock);
    }

    /** Temporarily enters a state (e.g. wink, alert, burst) then returns to `fallbackState`. */
    pulse(stateId, durationMs = 1350, fallbackState = 'idle') {
      clearTimeout(this.pulseTimer);
      this.engine.setState(stateId, this.clock);
      this.pulseTimer = setTimeout(() => {
        if (this.destroyed) return;
        this.engine.setState(fallbackState, this.clock);
      }, durationMs);
    }

    /** Temporarily flashes an expression then returns to `fallbackExpr`. */
    flashExpression(exprId, durationMs = 1500, fallbackExpr = 'neutre') {
      clearTimeout(this.exprTimer);
      const next = EXPRESSION_BY_ID.get(exprId);
      if (!next) return;
      this.engine.setExpression(next, this.clock);
      this.exprTimer = setTimeout(() => {
        if (this.destroyed) return;
        this.engine.setExpression(EXPRESSION_BY_ID.get(fallbackExpr) || EXPRESSIONS[0], this.clock);
      }, durationMs);
    }

    /** Triggers a playful 360-degree spherical spin of the eyes around the orb. */
    spin(durationSec = 1.2) {
      if (reducedMotion) return;
      this.spinStart = this.clock;
      this.spinDur = durationSec;
    }

    _tick(dt, ms) {
      if (this.destroyed || this.paused || !this.el.isConnected) return;
      const box = this.el.getBoundingClientRect();
      // Skip invisible/collapsed instances
      if (box.width === 0 || box.height === 0) return;

      this.clock += dt;

      const stateDef = STATE_BY_ID.get(this.engine.state);
      if (this.spinStart >= 0 && stateDef?.baseFace) {
        const elapsed = this.clock - this.spinStart;
        if (elapsed >= this.spinDur) {
          this.spinStart = -1;
          this.engine.setLook(null, this.clock, 0.25);
        } else {
          this.engine.setLook(tourLook(elapsed, this.spinDur), this.clock, 1 / 60);
        }
      } else if (this.follow && stateDef?.baseFace) {
        if (pointer) {
          const cx = box.left + box.width / 2;
          const cy = box.top + box.height / 2;
          const scaleX = Math.max(220, window.innerWidth * 0.42);
          const scaleY = Math.max(200, window.innerHeight * 0.42);
          const nx = Math.tanh((pointer.x - cx) / scaleX);
          const ny = Math.tanh((pointer.y - cy) / scaleY);
          const idlePointer = ms - pointerMovedAt > 2400;
          this.engine.setLook(
            lookTarget({
              nx,
              ny,
              yawMax: this.yawMax,
              pitchMax: this.pitchMax,
              wander: idlePointer ? 0.16 : 0
            }),
            this.clock,
            0.22
          );
          this.aiming = true;
        } else if (this.aiming) {
          this.engine.setLook(null, this.clock, 0.5);
          this.aiming = false;
        }
      } else if (this.aiming) {
        this.engine.setLook(null, this.clock, 0.35);
        this.aiming = false;
      }

      const frame = this.engine.sample(this.clock, { reducedMotion });
      this._paint(frame);
    }

    _paint(frame) {
      this._maskBody.setAttribute('d', frame.bodyPath);
      this._bodyPaper.setAttribute('d', frame.bodyPath);
      if (this.theme.rim) this._bodyRim.setAttribute('d', frame.bodyPath);
      this._bodyGroup.setAttribute('opacity', String(r2(frame.bodyAlpha)));

      for (let i = 0; i < 2; i++) {
        const e = frame.eyes[i];
        const node = this._maskEyes[i];
        if (e) {
          node.setAttribute('d', e.d);
          node.setAttribute('transform', e.matrix);
          node.setAttribute('opacity', String(r2(e.alpha)));
        } else {
          node.setAttribute('d', '');
          node.setAttribute('opacity', '0');
        }
      }

      if (frame.notch) {
        this._maskNotch.setAttribute('cx', String(r2(frame.notch.x)));
        this._maskNotch.setAttribute('cy', String(r2(frame.notch.y)));
        this._maskNotch.setAttribute('r', String(r2(frame.notch.r)));
      } else {
        this._maskNotch.setAttribute('r', '0');
      }

      if (frame.notif) {
        this._notif.setAttribute('cx', String(r2(frame.notif.x)));
        this._notif.setAttribute('cy', String(r2(frame.notif.y)));
        this._notif.setAttribute('r', String(r2(frame.notif.r)));
      } else {
        this._notif.setAttribute('r', '0');
      }

      this._paintDots(frame.dotsBehind ? this._dotsBehind : this._dotsFront, frame.dots);
      this._paintDots(frame.dotsBehind ? this._dotsFront : this._dotsBehind, []);
      this._paintArcs(frame.arcs);
    }

    _paintDots(container, dots) {
      if (!dots.length) {
        if (container.childNodes.length) container.textContent = '';
        return;
      }
      container.textContent = '';
      for (const dot of dots) {
        const fill = dot.color || (dot.depth === undefined ? this.theme.body : mixHex(this.theme.eye, this.theme.body, dot.depth));
        if (dot.d) {
          container.appendChild(svgEl('path', {
            d: dot.d,
            fill,
            opacity: r2(dot.opacity),
            transform: `translate(${r2(dot.x)} ${r2(dot.y)}) rotate(${r2(dot.rot ?? 0)}) scale(${RAYON})`
          }));
        } else {
          container.appendChild(svgEl('circle', {
            cx: r2(dot.x),
            cy: r2(dot.y),
            r: r2(dot.r),
            fill,
            opacity: r2(dot.opacity)
          }));
        }
      }
    }

    _paintArcs(arcs) {
      if (!arcs.length) {
        if (this._arcsBack.childNodes.length) {
          this._arcsBack.textContent = '';
          this._arcsFront.textContent = '';
          this._gradGroup.textContent = '';
        }
        return;
      }
      this._arcsBack.textContent = '';
      this._arcsFront.textContent = '';
      this._gradGroup.textContent = '';

      for (const arc of arcs) {
        const gid = `${this.uid}-${arc.id}`;
        const grad = svgEl('linearGradient', {
          id: gid,
          gradientUnits: 'userSpaceOnUse',
          x1: arc.grad.x1,
          y1: arc.grad.y1,
          x2: arc.grad.x2,
          y2: arc.grad.y2
        });
        arc.grad.stops.forEach((c, idx) => {
          grad.appendChild(svgEl('stop', {
            offset: idx / (arc.grad.stops.length - 1),
            'stop-color': c
          }));
        });
        this._gradGroup.appendChild(grad);

        if (arc.back) {
          this._arcsBack.appendChild(svgEl('path', {
            d: arc.back,
            stroke: `url(#${gid})`,
            'stroke-width': r2(arc.width),
            opacity: r2(arc.opacity)
          }));
        }
        if (arc.front) {
          this._arcsFront.appendChild(svgEl('path', {
            d: arc.front,
            stroke: `url(#${gid})`,
            'stroke-width': r2(arc.width),
            opacity: r2(arc.opacity)
          }));
        }
      }
    }

    destroy() {
      this.destroyed = true;
      clearTimeout(this.pulseTimer);
      clearTimeout(this.exprTimer);
      instances.delete(this);
      this.el.remove();
    }
  }

  const api = {
    create(options) {
      return new CoinBotView(options);
    },
    BotEngine,
    eyePoses,
    lookTarget,
    tourLook,
    liveliness,
    STATES,
    EXPRESSIONS,
    SHAPES,
    THEMES,
    RAYON,
    DEMI_VIEWBOX
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.CoinBot = api;
    root.VaultBot = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
