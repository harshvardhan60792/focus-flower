// Particle flower drawn on a 2D canvas with simple 3D projection.
//   growth 0..1  : stem rises, leaves appear, bud forms and petals open
//   health 0..1  : 1 = focused (full colour), lower = distracted (grey, drooping)
//   words        : recalled points written along the outer petals
//   wilt 0..1    : garden flowers due for revision lean and fade

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

// Respect "reduce motion": no spin, no twinkle.
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// rgba() strings are expensive to build per particle: quantise colour/alpha and cache them.
const styleCache = new Map();
function rgba(r, g, b, a) {
  const key = ((r >> 3) << 15) | ((g >> 3) << 10) | ((b >> 3) << 5) | Math.min(31, (a * 32) | 0);
  let v = styleCache.get(key);
  if (!v) { v = `rgba(${(r >> 3) << 3},${(g >> 3) << 3},${(b >> 3) << 3},${(Math.min(31, (a * 32) | 0)) / 32})`; styleCache.set(key, v); }
  return v;
}

export const PALETTES = [
  { name: 'rose',     outer: [255, 92, 138],  inner: [255, 196, 120], stem: [90, 220, 150] },
  { name: 'violet',   outer: [170, 110, 255], inner: [255, 150, 220], stem: [110, 210, 190] },
  { name: 'ocean',    outer: [80, 170, 255],  inner: [170, 255, 230], stem: [120, 220, 160] },
  { name: 'sunset',   outer: [255, 120, 70],  inner: [255, 220, 120], stem: [140, 210, 110] },
  { name: 'lotus',    outer: [255, 150, 200], inner: [255, 245, 220], stem: [100, 200, 170] },
];

export class Flower {
  constructor({ seed = 1, palette = 0, words = [], petals = 8, density = 1 } = {}) {
    this.seed = seed;
    this.pal = PALETTES[palette % PALETTES.length];
    this.words = words;
    this.nPetals = petals;
    this.build(density);
  }

  build(density) {
    const r = rng(this.seed);
    this.parts = [];
    const add = (o) => this.parts.push(o);
    const n = (k) => Math.max(1, Math.round(k * density));

    // Stem: gentle S-curve from ground (y=0) to head (y=1)
    for (let i = 0; i < n(420); i++) {
      const u = r();
      add({ kind: 'stem', u, a: r() * Math.PI * 2, rad: 0.012 * r(), j: r() });
    }
    // Extra-fine stem dust: only drawn while the plant is young, so a sprout looks soft and dense rather than blocky
    for (let i = 0; i < n(380); i++) {
      add({ kind: 'stemf', u: r(), a: r() * Math.PI * 2, rad: 0.009 * r(), j: r() });
    }
    // Two leaves
    for (const side of [-1, 1]) {
      for (let i = 0; i < n(260); i++) {
        add({ kind: 'leaf', side, u: Math.sqrt(r()), v: r() * 2 - 1, j: r(), at: side < 0 ? 0.32 : 0.5 });
      }
    }
    // Two seed leaves (cotyledons): the cute round pair a seedling shows before its real leaves
    for (const side of [-1, 1]) {
      for (let i = 0; i < n(620); i++) add({ kind: 'cot', side, u: Math.sqrt(r()), v: r() * 2 - 1, j: r() });
    }
    // Petals in three layers (outer opens first)
    const layers = [
      { count: this.nPetals, len: 0.36, width: 0.55, open: [0.35, 0.75], phi: 1.35, tw: 0 },
      { count: Math.max(5, this.nPetals - 2), len: 0.28, width: 0.5, open: [0.5, 0.88], phi: 0.95, tw: 0.4 },
      { count: 5, len: 0.19, width: 0.45, open: [0.65, 1.0], phi: 0.55, tw: 0.9 },
    ];
    this.layers = layers;
    layers.forEach((L, li) => {
      for (let p = 0; p < L.count; p++) {
        const az = (p / L.count) * Math.PI * 2 + L.tw + (r() - 0.5) * 0.15;
        const k = n(li === 0 ? 260 : 200);
        for (let i = 0; i < k; i++) {
          const onEdge = r() < 0.45;
          const u = onEdge ? r() : Math.pow(r(), 0.7);
          let v = r() * 2 - 1;
          if (onEdge) v = v < 0 ? -1 : 1;
          add({ kind: 'petal', li, p, az, u, v, edge: onEdge, j: r() });
        }
      }
    });
    // Glowing centre
    for (let i = 0; i < n(160); i++) add({ kind: 'core', a: r() * Math.PI * 2, rr: Math.sqrt(r()) * 0.05, j: r() });
    // Ambient motes
    this.motes = Array.from({ length: n(70) }, () => ({ x: r() * 2 - 1, y: r(), z: r() * 2 - 1, s: r() }));
  }

  // Stem centre-line point (x, y) at u in 0..1
  stemPt(u, sway) {
    const x = 0.05 * Math.sin(u * 3.0 + 0.5) + sway * u * u;
    return [x, u];
  }

  draw(ctx, W, H, t, { growth = 1, health = 1, bloomWords = 0, wilt = 0, scale = 1, cx = W / 2, baseY = H * 0.92, spin = true, twinkle = true } = {}) {
    const g = clamp(growth);
    const S = Math.min(W, H * 0.9) * 0.85 * scale;
    const droop = (1 - health) * 0.35 + wilt * 0.6;
    const sway = Math.sin(t * 0.6) * 0.02 + droop * 0.12;
    const stemH = lerp(0.2, 0.62, ease(clamp(g / 0.4)));
    const cotG = lerp(0.5, 1, ease(clamp(g / 0.12))) * (1 - ease(clamp((g - 0.2) / 0.25)));   // seed leaves: small, unfold early, fade out as the real leaves appear
    const rot = spin ? t * 0.15 : 0.6;
    const tilt = 0.42 + droop * 0.5;          // camera looks slightly down on the flower
    const sat = clamp(health * (1 - wilt * 0.7));

    const [hx, hy] = this.stemPt(1, sway);
    const head = { x: hx, y: hy * stemH };

    // rotate around the vertical axis, then tilt toward the viewer (writes into `o` to avoid allocating per particle)
    const cr = Math.cos(rot), sr = Math.sin(rot), ct = Math.cos(tilt), st = Math.sin(tilt);
    const projTo = (x, y, z, o) => {
      const x1 = x * cr - z * sr, z1 = x * sr + z * cr;
      const y2 = y * ct - z1 * st, z2 = y * st + z1 * ct;
      const persp = 1 / (1 + z2 * 0.35);
      o[0] = cx + x1 * S * persp; o[1] = baseY - y2 * S * persp; o[2] = z2; o[3] = persp;
      return o;
    };
    const proj = (x, y, z) => projTo(x, y, z, [0, 0, 0, 0]);
    const PO = [0, 0, 0, 0];
    const grey = (c) => {
      const m = (c[0] + c[1] + c[2]) / 3;
      return c.map((v) => Math.round(lerp(m * 0.55, v, sat)));
    };
    const COL = [0, 0, 0];
    const greyTo = (r, g, b, o) => {
      const m = (r + g + b) / 3 * 0.55;
      o[0] = lerp(m, r, sat); o[1] = lerp(m, g, sat); o[2] = lerp(m, b, sat);
      return o;
    };
    const coreC = grey([255, 230, 170]);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Motes
    for (const m of this.motes) {
      const y = (m.y + t * 0.02 * (0.5 + m.s)) % 1;
      const [px, py] = projTo(m.x * 0.7, y * 0.9, m.z * 0.7, PO);
      const a = 0.25 * Math.sin(y * Math.PI) * (0.4 + g);
      ctx.fillStyle = rgba(255, 240, 220, a);
      ctx.fillRect(px, py, 1.6, 1.6);
    }

    const fine = lerp(0.55, 1, ease(clamp(g / 0.45)));      // young plants: finer, softer particles (a sprout is delicate, not chunky)
    const youngK = 1 - ease(clamp(g / 0.4));
    const stemC = grey(this.pal.stem);
    for (const q of this.parts) {
      let x, y, z, col, size = 1.6, alpha = 0.55;
      if (q.kind === 'stem') {
        size = 1.6 * fine;
        const [sx, sy] = this.stemPt(q.u, sway);
        x = sx + Math.cos(q.a) * q.rad; z = Math.sin(q.a) * q.rad; y = sy * stemH;
        col = stemC; alpha = 0.5 * lerp(0.7, 1, 1 - youngK);
      } else if (q.kind === 'stemf') {
        if (youngK <= 0.02) continue;
        size = 1.0 * fine;
        const [sx, sy] = this.stemPt(q.u, sway);
        x = sx + Math.cos(q.a) * q.rad; z = Math.sin(q.a) * q.rad; y = sy * stemH;
        col = stemC; alpha = 0.32 * youngK;
      } else if (q.kind === 'leaf') {
        const lg = ease(clamp((g - 0.15) / 0.25));
        if (lg <= 0 || q.u > lg) continue;
        const [sx, sy] = this.stemPt(q.at, sway);
        const len = 0.2 * lg;
        const a = q.side < 0 ? 0.5 : 0.5 + Math.PI;          // which way the leaf points
        const ox = Math.cos(a), oz = Math.sin(a);              // outward
        const px = -oz * 0.75, py = 0.66, pz = ox * 0.75;      // across the blade (tilted up so it always shows)
        const wv = Math.pow(Math.sin(Math.PI * q.u), 0.8) * 0.16 * len * q.v;
        const rise = q.u * len * (0.55 - droop * 1.2) - q.u * q.u * len * 0.35;
        x = sx + ox * q.u * len + px * wv;
        y = sy * stemH + rise + py * wv;
        z = oz * q.u * len + pz * wv;
        col = stemC; alpha = Math.abs(q.v) > 0.85 ? 0.6 : 0.35; size = 1.6 * fine;
      } else if (q.kind === 'cot') {
        if (cotG <= 0.01 || q.u > cotG + 0.05) continue;
        const [sx, sy] = this.stemPt(clamp(0.085 / stemH, 0.1, 0.8), sway);   // attached low on the stem, at a fixed small height
        const len = 0.07 * cotG;
        const a = q.side < 0 ? 0.35 : 0.35 + Math.PI;
        const ox = Math.cos(a), oz = Math.sin(a);
        const px = -oz * 0.7, py = 0.7, pz = ox * 0.7;                   // blade tilted up so it reads as a small cupped leaf from any angle
        const wv = Math.pow(Math.sin(Math.PI * Math.min(1, q.u * 1.02)), 0.55) * 0.8 * len * q.v;
        const rise = q.u * len * (0.95 - droop * 0.9) - q.u * q.u * len * 0.75;   // gentle arch: up, then curving over
        x = sx + ox * q.u * len + px * wv;
        y = sy * stemH + rise + py * wv;
        z = oz * q.u * len + pz * wv;
        const cc = this.pal.stem; const lite = 0.35 * (1 - q.u);
        col = greyTo(lerp(cc[0], 200, lite), lerp(cc[1], 255, lite * 0.6), lerp(cc[2], 150, lite), COL);
        alpha = (Math.abs(q.v) > 0.88 ? 0.7 : Math.abs(q.v) < 0.08 ? 0.55 : 0.4) * Math.min(1, cotG * 1.4); size = 1.15 * fine;
      } else if (q.kind === 'petal') {
        const L = this.layers[q.li];
        const budG = ease(clamp((g - 0.05) / 0.35));
        if (q.j > 0.2 + 0.8 * budG) continue;                                    // a young bud is a small, softly filled teardrop
        const open = ease(clamp((g - L.open[0]) / (L.open[1] - L.open[0])));
        const phi = lerp(0.12 + q.li * 0.03, L.phi, open) + droop * 0.5;
        const len = L.len * lerp(0.45, 1, open) * lerp(0.3, 1, budG);
        const halfW = Math.pow(Math.sin(Math.PI * Math.min(1, q.u * 1.05)), 0.75) * L.width * len * 0.5 * lerp(0.55, 1, open);
        // petal direction in 3D
        const dx = Math.sin(phi) * Math.cos(q.az), dy = Math.cos(phi), dz = Math.sin(phi) * Math.sin(q.az);
        const sxv = -Math.sin(q.az), szv = Math.cos(q.az);       // sideways
        const cup = q.v * q.v * 0.18 * len * (1 - open * 0.5);    // slight cupping
        const curl = Math.sin(q.u * Math.PI) * 0.06 * len;
        x = head.x + dx * q.u * len + sxv * q.v * halfW - dx * cup;
        y = head.y + dy * q.u * len + cup + curl;
        z = dz * q.u * len + szv * q.v * halfW - dz * cup;
        const c0 = this.pal.inner, c1 = this.pal.outer;
        const k = clamp(q.u * 0.8 + (2 - q.li) * 0.15 + (1 - open) * 0.45);   // closed buds read pink, not white
        col = greyTo(lerp(c0[0], c1[0], k), lerp(c0[1], c1[1], k), lerp(c0[2], c1[2], k), COL);
        alpha = (q.edge ? 0.75 : 0.32) * (0.4 + 0.6 * budG) * lerp(0.55, 1, open);
        size = q.edge ? 1.8 : 1.5;
      } else {
        const cg = ease(clamp((g - 0.6) / 0.3));
        if (cg <= 0) continue;
        x = head.x + Math.cos(q.a + t * 0.4) * q.rr * cg; z = Math.sin(q.a + t * 0.4) * q.rr * cg;
        y = head.y + 0.01 + (0.05 - q.rr) * 0.3;
        col = coreC; alpha = 0.8; size = 2;
      }
      const tw = twinkle ? 0.75 + 0.25 * Math.sin(t * 2 + q.j * 40) : 0.88;
      projTo(x, y, z, PO);
      const px = PO[0], py = PO[1], ps = PO[3];
      // additive blending ('lighter') is order-independent, so no depth sort is needed
      const sz = size * ps * (S / 600 + 0.4);
      ctx.fillStyle = rgba(col[0] | 0, col[1] | 0, col[2] | 0, alpha * tw);
      ctx.fillRect(px - sz / 2, py - sz / 2, sz, sz);
    }

    // Soft glow at the head
    const [gx, gy] = proj(head.x, head.y + 0.03, 0);
    const young = 1 - clamp(g / 0.4);
    const pulse = twinkle ? 0.85 + 0.15 * Math.sin(t * 2.2) : 1;
    const glowR = S * 0.3 * (0.3 + Math.max(g, 0.2)) * (1 + young * 0.35 * pulse);
    const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, glowR);
    const gc = grey(this.pal.outer);
    grd.addColorStop(0, `rgba(${gc[0]},${gc[1]},${gc[2]},${(0.18 * Math.max(g, 0.25) + young * 0.3 * pulse) * sat})`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grd;
    ctx.fillRect(gx - glowR, gy - glowR, glowR * 2, glowR * 2);
    ctx.restore();

    // Words written along the outer petals
    if (bloomWords > 0 && this.words.length) {
      const L = this.layers[0];
      const phi = L.phi + droop * 0.5;
      ctx.save();
      ctx.textBaseline = 'middle';
      const fs = Math.max(9, S * 0.026);
      ctx.font = `600 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
      for (let p = 0; p < L.count; p++) {
        const word = this.words[p % this.words.length];
        const appear = clamp(bloomWords * L.count - p);
        if (appear <= 0) continue;
        const az = (p / L.count) * Math.PI * 2;
        const dx = Math.sin(phi) * Math.cos(az), dy = Math.cos(phi), dz = Math.sin(phi) * Math.sin(az);
        const len = L.len;
        const a0 = proj(head.x + dx * len * 0.18, head.y + dy * len * 0.18, dz * len * 0.18);
        const a1 = proj(head.x + dx * len * 1.05, head.y + dy * len * 1.05, dz * len * 1.05);
        const ang = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]);
        const flip = Math.abs(ang) > Math.PI / 2;
        const maxW = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) * 1.6;
        let txt = word;
        while (txt.length > 3 && ctx.measureText(txt).width > maxW) txt = txt.slice(0, -2);
        if (txt !== word) txt = txt.trimEnd() + '…';
        const front = a0[2] < 0.05;
        ctx.save();
        ctx.globalAlpha = appear * (front ? 0.95 : 0.35) * (0.5 + 0.5 * sat);
        ctx.translate(a0[0], a0[1]);
        ctx.rotate(flip ? ang + Math.PI : ang);
        ctx.fillStyle = '#fff6ee';
        ctx.shadowColor = `rgb(${gc.join(',')})`;
        ctx.shadowBlur = 10;
        ctx.textAlign = flip ? 'right' : 'left';
        ctx.fillText(txt, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }
  }
}
