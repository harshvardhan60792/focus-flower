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
    // Two leaves
    for (const side of [-1, 1]) {
      for (let i = 0; i < n(260); i++) {
        add({ kind: 'leaf', side, u: Math.sqrt(r()), v: r() * 2 - 1, j: r(), at: side < 0 ? 0.32 : 0.5 });
      }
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

  draw(ctx, W, H, t, { growth = 1, health = 1, bloomWords = 0, wilt = 0, scale = 1, cx = W / 2, baseY = H * 0.92, spin = true } = {}) {
    const g = clamp(growth);
    const S = Math.min(W, H * 0.9) * 0.85 * scale;
    const droop = (1 - health) * 0.35 + wilt * 0.6;
    const sway = Math.sin(t * 0.6) * 0.02 + droop * 0.12;
    const stemH = lerp(0.12, 0.62, ease(clamp(g / 0.35)));
    const rot = spin ? t * 0.15 : 0.6;
    const tilt = 0.42 + droop * 0.5;          // camera looks slightly down on the flower
    const sat = clamp(health * (1 - wilt * 0.7));

    const [hx, hy] = this.stemPt(1, sway);
    const head = { x: hx, y: hy * stemH };

    const proj = (x, y, z) => {
      // rotate around vertical axis, then tilt toward viewer
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const x1 = x * cr - z * sr, z1 = x * sr + z * cr;
      const ct = Math.cos(tilt), st = Math.sin(tilt);
      const y2 = y * ct - z1 * st, z2 = y * st + z1 * ct;
      const persp = 1 / (1 + z2 * 0.35);
      return [cx + x1 * S * persp, baseY - y2 * S * persp, z2, persp];
    };
    const grey = (c) => {
      const m = (c[0] + c[1] + c[2]) / 3;
      return c.map((v) => Math.round(lerp(m * 0.55, v, sat)));
    };

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Motes
    for (const m of this.motes) {
      const y = (m.y + t * 0.02 * (0.5 + m.s)) % 1;
      const [px, py] = proj(m.x * 0.7, y * 0.9, m.z * 0.7);
      const a = 0.25 * Math.sin(y * Math.PI) * (0.4 + g);
      ctx.fillStyle = `rgba(255,240,220,${a})`;
      ctx.fillRect(px, py, 1.6, 1.6);
    }

    const pts = [];
    const stemC = grey(this.pal.stem);
    for (const q of this.parts) {
      let x, y, z, col, size = 1.6, alpha = 0.55;
      if (q.kind === 'stem') {
        if (q.u > clamp(g / 0.3) + 0.02) continue;
        const [sx, sy] = this.stemPt(q.u, sway);
        x = sx + Math.cos(q.a) * q.rad; z = Math.sin(q.a) * q.rad; y = sy * stemH;
        col = stemC; alpha = 0.5;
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
        col = stemC; alpha = Math.abs(q.v) > 0.85 ? 0.6 : 0.35;
      } else if (q.kind === 'petal') {
        const L = this.layers[q.li];
        const budG = ease(clamp((g - 0.28) / 0.12));
        if (budG <= 0) continue;
        const open = ease(clamp((g - L.open[0]) / (L.open[1] - L.open[0])));
        const phi = lerp(0.12 + q.li * 0.03, L.phi, open) + droop * 0.5;
        const len = L.len * lerp(0.45, 1, open) * budG;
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
        const k = clamp(q.u * 0.8 + (2 - q.li) * 0.15);
        col = grey([lerp(c0[0], c1[0], k), lerp(c0[1], c1[1], k), lerp(c0[2], c1[2], k)]);
        alpha = q.edge ? 0.75 : 0.32;
        size = q.edge ? 1.8 : 1.5;
      } else {
        const cg = ease(clamp((g - 0.6) / 0.3));
        if (cg <= 0) continue;
        x = head.x + Math.cos(q.a + t * 0.4) * q.rr * cg; z = Math.sin(q.a + t * 0.4) * q.rr * cg;
        y = head.y + 0.01 + (0.05 - q.rr) * 0.3;
        col = grey([255, 230, 170]); alpha = 0.8; size = 2;
      }
      const tw = 0.75 + 0.25 * Math.sin(t * 2 + q.j * 40);
      const [px, py, pz, ps] = proj(x, y, z);
      pts.push([pz, px, py, col, alpha * tw, size * ps * (S / 600 + 0.4)]);
    }
    pts.sort((a, b) => b[0] - a[0]);
    for (const [, px, py, col, a, s] of pts) {
      ctx.fillStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${a})`;
      ctx.fillRect(px - s / 2, py - s / 2, s, s);
    }

    // Soft glow at the head
    const [gx, gy] = proj(head.x, head.y + 0.03, 0);
    const glowR = S * 0.3 * (0.3 + g);
    const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, glowR);
    const gc = grey(this.pal.outer);
    grd.addColorStop(0, `rgba(${gc[0]},${gc[1]},${gc[2]},${0.18 * g * sat})`);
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
