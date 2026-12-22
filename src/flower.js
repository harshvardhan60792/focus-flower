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
const stemX = (u, sway) => 0.05 * Math.sin(u * 3.0 + 0.5) + sway * u * u;

// Respect "reduce motion": no spin, no twinkle.
export const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Soft glowing dot sprites, one per quantised colour (radial gradient, white-hot centre). Drawing a cached sprite with
// 'lighter' compositing is what makes the particles glow instead of reading as thin square specks.
const SPR = new Map();
function sprite(r, g, b) {
  const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);     // coarse colours: far fewer sprites to create on the first draw
  let c = SPR.get(key);
  if (c) return c;
  if (SPR.size > 700) SPR.clear();
  c = document.createElement('canvas'); c.width = c.height = 16;
  const x = c.getContext('2d');
  const R = (r >> 4) * 17, G = (g >> 4) * 17, B = (b >> 4) * 17;
  const gr = x.createRadialGradient(8, 8, 0, 8, 8, 8);
  gr.addColorStop(0, `rgba(${(R + 255 * 0.5) / 1.5 | 0},${(G + 255 * 0.5) / 1.5 | 0},${(B + 255 * 0.5) / 1.5 | 0},1)`);
  gr.addColorStop(0.3, `rgba(${R},${G},${B},0.8)`);
  gr.addColorStop(0.65, `rgba(${R},${G},${B},0.22)`);
  gr.addColorStop(1, `rgba(${R},${G},${B},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 16, 16);
  SPR.set(key, c);
  return c;
}
// Offscreen layers for the particle pass + a cheap bloom (two bilinear downscales, then an additive upscale): no CSS or canvas filter.
const LAYERS = new Map();
function layerFor(w, h) {
  const k = w + 'x' + h;
  let L = LAYERS.get(k);
  if (!L) {
    if (LAYERS.size > 4) LAYERS.clear();
    const mk = (ww, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, ww); c.height = Math.max(1, hh); const x = c.getContext('2d'); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'low'; return [c, x]; };
    const [c0, x0] = mk(w, h), [c1, x1] = mk(w >> 1, h >> 1), [c2, x2] = mk(w >> 2, h >> 2);
    L = { c0, x0, c1, x1, c2, x2 }; LAYERS.set(k, L);
  }
  return L;
}
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const advCache = new Map();
function advance(ctx, ch) {
  const k = ctx.font + '|' + ch;
  let v = advCache.get(k);
  if (v === undefined) { if (advCache.size > 3000) advCache.clear(); v = ctx.measureText(ch).width; advCache.set(k, v); }
  return v;
}

// rgba() strings are expensive to build per particle: quantise colour/alpha and cache them.
const styleCache = new Map();
function rgba(r, g, b, a) {
  const key = ((r >> 3) << 15) | ((g >> 3) << 10) | ((b >> 3) << 5) | Math.min(31, (a * 32) | 0);
  let v = styleCache.get(key);
  if (!v) { v = `rgba(${(r >> 3) << 3},${(g >> 3) << 3},${(b >> 3) << 3},${(Math.min(31, (a * 32) | 0)) / 32})`; styleCache.set(key, v); }
  return v;
}

export const BLOOM_MIN = 0.65;                                   // a finished flower is always open enough to carry its words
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
    this.base = this.density = density;
    this.build(density);
  }

  // Scale the particle count (quality tier); cheap rebuild, only when it actually changes.
  useQuality(mul) {
    const d = this.base * mul;
    if (Math.abs(d - this.density) < 0.001) return;
    this.density = d; this.build(d);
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
    this.az0 = [];
    layers.forEach((L, li) => {
      for (let p = 0; p < L.count; p++) {
        const az = (p / L.count) * Math.PI * 2 + L.tw + (r() - 0.5) * 0.15;
        if (li === 0) this.az0[p] = az;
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
  stemPt(u, sway) { return [stemX(u, sway), u]; }

  draw(ctx, W, H, t, { growth = 1, health = 1, bloomWords = 0, wilt = 0, scale = 1, cx = W / 2, baseY = H * 0.92, spin = true, twinkle = true,
    tilt: tiltOpt = 0.42, wordTilt = 0.3, bloom = false, textCtx = null, bounds = null, wordSize = 0, wordSway = true, front = false, quality = null, labels = true } = {}) {
    if (quality) this.useQuality(quality.density);
    const sizeMul = quality?.size || 1, halos = quality ? quality.halo : true;
    const g = clamp(growth);
    const S = Math.min(W, H * 0.9) * 0.85 * scale;
    const droop = (1 - health) * 0.35 + wilt * 0.6;
    const sway = Math.sin(t * 0.6) * 0.02 + droop * 0.12;
    const stemH = lerp(0.2, 0.62, ease(clamp(g / 0.4)));
    const cotG = lerp(0.5, 1, ease(clamp(g / 0.12))) * (1 - ease(clamp((g - 0.2) / 0.25)));   // seed leaves: small, unfold early, fade out as the real leaves appear
    const wordsOn = this.words.length > 0 && bloomWords > 0 && g >= 0.6;                 // words on petals only once the flower is open enough
    const wk = wordsOn ? clamp(bloomWords) : 0;
    // with words showing, the camera lifts a little to look into the flower (petals fan out, labels have room) and the spin settles to a slow sway
    const rot = front ? 0.6 : wk > 0 && wordSway ? lerp(spin ? t * 0.15 : 0.6, 0.6 + (spin ? 0.3 * Math.sin(t * 0.22) : 0), wk) : spin ? t * 0.15 : 0.6;
    const tilt = tiltOpt + droop * 0.5 + wk * wordTilt;
    const sat = clamp(health * (1 - wilt * 0.7));

    const [hx, hy] = this.stemPt(1, sway);
    const head = { x: hx, y: hy * stemH };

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
    // petal geometry per layer, once per frame (not per particle)
    const budG = ease(clamp((g - 0.05) / 0.35));
    const LG = this.layers.map((L, li) => {
      const open = ease(clamp((g - L.open[0]) / (L.open[1] - L.open[0])));
      return { open, phi: lerp(0.12 + li * 0.03, L.phi, open) + droop * 0.5, len: L.len * lerp(0.45, 1, open) * lerp(0.3, 1, budG) };
    });

    // ---- particle pass: soft sprites, additive, on an offscreen layer so a cheap bloom can be added ----
    const base = ctx.getTransform();
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    const useLayer = bloom && cw >= 64 && ch >= 64 && typeof ctx.getTransform === 'function';
    let P = ctx, LY = null;
    if (useLayer) {
      LY = layerFor(cw, ch); P = LY.x0;
      P.setTransform(1, 0, 0, 1, 0, 0); P.clearRect(0, 0, cw, ch); P.setTransform(base);
    } else { ctx.save(); }
    P.globalCompositeOperation = 'lighter';
    P.globalAlpha = 1;

    // Motes
    if (quality?.motes !== false) for (const m of this.motes) {
      const y = (m.y + t * 0.02 * (0.5 + m.s)) % 1;
      projTo(m.x * 0.7, y * 0.9, m.z * 0.7, PO);
      P.fillStyle = rgba(255, 240, 220, 0.3 * Math.sin(y * Math.PI) * (0.4 + g));
      P.fillRect(PO[0], PO[1], 1.8, 1.8);
    }

    const fine = lerp(0.55, 1, ease(clamp(g / 0.45)));      // young plants: finer, softer particles (a sprout is delicate, not chunky)
    const youngK = 1 - ease(clamp(g / 0.4));
    const stemC = grey(this.pal.stem);
    const pk = S / 600 + 0.4;
    const dk = 1.1 / Math.pow(Math.max(0.4, this.density), 0.85);   // denser flowers (share image) need dimmer particles or they white out
    for (const q of this.parts) {
      let x, y, z, col, size = 1.6, alpha = 0.55, halo = false;
      if (q.kind === 'stem') {
        size = 1.6 * fine;
        x = stemX(q.u, sway) + Math.cos(q.a) * q.rad; z = Math.sin(q.a) * q.rad; y = q.u * stemH;
        col = stemC; alpha = 0.5 * lerp(0.7, 1, 1 - youngK);
      } else if (q.kind === 'stemf') {
        if (youngK <= 0.02) continue;
        size = 1.0 * fine;
        x = stemX(q.u, sway) + Math.cos(q.a) * q.rad; z = Math.sin(q.a) * q.rad; y = q.u * stemH;
        col = stemC; alpha = 0.32 * youngK;
      } else if (q.kind === 'leaf') {
        const lg = ease(clamp((g - 0.15) / 0.25));
        if (lg <= 0 || q.u > lg) continue;
        const sx = stemX(q.at, sway), sy = q.at;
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
        const sy = clamp(0.085 / stemH, 0.1, 0.8), sx = stemX(sy, sway);      // attached low on the stem, at a fixed small height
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
        const L = this.layers[q.li], G = LG[q.li];
        if (q.j > 0.2 + 0.8 * budG) continue;                                    // a young bud is a small, softly filled teardrop
        const open = G.open, phi = G.phi, len = G.len;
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
        alpha = (q.edge ? 0.9 : 0.3) * (0.4 + 0.6 * budG) * lerp(0.55, 1, open);
        size = q.edge ? 2.0 : 1.7; halo = q.edge && q.j < 0.6;
      } else {
        const cg = ease(clamp((g - 0.6) / 0.3));
        if (cg <= 0) continue;
        x = head.x + Math.cos(q.a + t * 0.4) * q.rr * cg; z = Math.sin(q.a + t * 0.4) * q.rr * cg;
        y = head.y + 0.01 + (0.05 - q.rr) * 0.3;
        col = coreC; alpha = 0.55; size = 2.0; halo = true;
      }
      const tw = twinkle ? 0.75 + 0.25 * Math.sin(t * 2 + q.j * 40) : 0.88;
      projTo(x, y, z, PO);
      // additive blending ('lighter') is order-independent, so no depth sort is needed
      const sz = size * PO[3] * pk * 1.25 * sizeMul;
      P.fillStyle = rgba(col[0] | 0, col[1] | 0, col[2] | 0, Math.min(1, alpha * tw * dk));
      P.fillRect(PO[0] - sz / 2, PO[1] - sz / 2, sz, sz);
      if (halo && halos) {                                   // petal edges and the core get a round soft sprite under them: the glow
        const hs = sz * 3;
        P.globalAlpha = Math.min(1, alpha * tw * dk * 0.45);
        P.drawImage(sprite(col[0] | 0, col[1] | 0, col[2] | 0), PO[0] - hs / 2, PO[1] - hs / 2, hs, hs);
        P.globalAlpha = 1;
      }
    }

    // Soft glow at the head
    const [gx, gy] = proj(head.x, head.y + 0.03, 0);
    const young = 1 - clamp(g / 0.4);
    const pulse = twinkle ? 0.85 + 0.15 * Math.sin(t * 2.2) : 1;
    const glowR = S * 0.3 * (0.3 + Math.max(g, 0.2)) * (1 + young * 0.35 * pulse);
    const grd = P.createRadialGradient(gx, gy, 0, gx, gy, glowR);
    const gc = grey(this.pal.outer);
    grd.addColorStop(0, `rgba(${gc[0]},${gc[1]},${gc[2]},${(0.18 * Math.max(g, 0.25) + young * 0.3 * pulse) * sat})`);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    P.fillStyle = grd;
    P.fillRect(gx - glowR, gy - glowR, glowR * 2, glowR * 2);

    if (LY) {
      // composite: sharp layer + two soft, upscaled copies of it (bloom)
      const A = ctx.globalAlpha;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(LY.c0, 0, 0);
      LY.x1.clearRect(0, 0, LY.c1.width, LY.c1.height); LY.x1.drawImage(LY.c0, 0, 0, LY.c1.width, LY.c1.height);
      LY.x2.clearRect(0, 0, LY.c2.width, LY.c2.height); LY.x2.drawImage(LY.c1, 0, 0, LY.c2.width, LY.c2.height);
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'low';
      ctx.globalAlpha = A * 0.7; ctx.drawImage(LY.c2, 0, 0, cw, ch);
      ctx.globalAlpha = A * 0.35; ctx.drawImage(LY.c1, 0, 0, cw, ch);
      ctx.restore();
      ctx.setTransform(base);
    } else ctx.restore();

    if (!labels) return;                                   // the words layer is redrawn less often than the particles
    this.hidden = [];
    if (this.words.length) {
      if (wordsOn) this.layoutWords(textCtx || ctx, textCtx ? textCtx.getTransform() : base, { head, LG, droop, proj, S, wk, bounds: bounds || { x0: 6, y0: 6, x1: W - 6, y1: H - 6 }, fs: wordSize || Math.max(11, S * 0.03), col: gc, sat, stemH, sway });
      else this.hidden = this.words.slice();
    }
  }

  // One phrase per outer petal, written along the petal's centre line (continued past the tip so the text sits clear of the petals).
  // No overlaps: every glyph is a circle, a label that collides is shortened, pushed further out, or moved to `this.hidden` (the legend).
  layoutWords(ctx, base, o) {
    const { head, LG, proj, S, wk, bounds: B, fs } = o;
    const L = this.layers[0], G = LG[0], n = L.count, words = this.words;
    const nw = Math.min(words.length, n);
    const hid = words.slice(nw);                                  // more points than petals: the rest go to the legend
    const A0 = ctx.globalAlpha;
    ctx.save();
    ctx.font = `600 ${fs}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    const rad = fs * 0.5;
    const placed = [];                                            // [x, y] circle centres already taken
    // keep the labels clear of the stem just under the head
    for (let i = 1; i <= 6; i++) { const s = proj(head.x, head.y * (1 - i * 0.09), 0); placed.push(s[0], s[1], fs * 0.35); }
    const [hx, hy, hz] = proj(head.x, head.y, 0);
    placed.push(hx, hy, S * 0.09);                                // nor on the bright centre of the flower
    const jobs = [];
    for (let i = 0; i < nw; i++) {
      const p = nw >= n ? i : Math.round((i * n) / nw) % n;
      const az = this.az0[p];
      const dx = Math.sin(G.phi) * Math.cos(az), dy = Math.cos(G.phi), dz = Math.sin(G.phi) * Math.sin(az);
      const pt = (u) => proj(head.x + dx * u * G.len, head.y + dy * u * G.len + (u <= 1 ? Math.sin(u * Math.PI) * 0.06 * G.len : 0), dz * u * G.len);
      const tip = pt(1);
      jobs.push({ i, p, pt, front: clamp(0.5 + (tip[2] - hz) * 3) });
    }
    jobs.sort((a, b) => b.front - a.front);
    const margin = fs * 0.2;
    for (const jb of jobs) {
      const word = String(words[jb.i]).trim();
      // path along the centre line from u=1 outwards, with a cumulative length table
      const pts = [], cum = [0];
      for (let k = 0; k <= 24; k++) { const q = jb.pt(1 + k * 0.1); pts.push(q); if (k) cum.push(cum[k - 1] + Math.hypot(q[0] - pts[k - 1][0], q[1] - pts[k - 1][1])); }
      const at = (s) => {                                         // point + tangent angle at arc length s
        let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
        const a = pts[k - 1], b = pts[k], f = Math.max(0, (s - cum[k - 1]) / Math.max(1e-6, cum[k] - cum[k - 1]));   // past the end: carry straight on
        return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, Math.atan2(b[1] - a[1], b[0] - a[0])];
      };
      const dir = Math.atan2(pts[24][1] - pts[0][1], pts[24][0] - pts[0][0]);
      const flip = Math.cos(dir) < 0;
      // text variants: full, then shorter with an ellipsis
      const variants = [word];
      for (const m of [22, 17, 13, 10, 8, 6, 4]) if (word.length > m + 1) { const v = word.slice(0, m).trimEnd() + '…'; if (v !== variants[variants.length - 1]) variants.push(v); }
      let best = null;
      search: for (const txt of variants) {
        const chars = [...txt], adv = chars.map((c) => advance(ctx, c)), tw = adv.reduce((a, b) => a + b, 0);
        for (const gap of [fs * 0.5, fs * 1.4, fs * 2.4]) {        // start distance beyond the tip: pushed outwards on collision
          const glyphs = []; let ok = true, off = 0;
          for (let c = 0; c < adv.length; c++) {
            const cen = off + adv[c] / 2; off += adv[c];
            const [x, y, a] = at(gap + (flip ? tw - cen : cen));
            if (x - rad < B.x0 || x + rad > B.x1 || y - rad < B.y0 || y + rad > B.y1) { ok = false; break; }
            for (let k = 0; k < placed.length; k += 3) { const d = (rad + placed[k + 2]) * 0.82 - margin * 0.3; if ((x - placed[k]) ** 2 + (y - placed[k + 1]) ** 2 < d * d) { ok = false; break; } }
            if (!ok) break;
            glyphs.push([chars[c], x, y, flip ? a + Math.PI : a]);
          }
          if (ok) { best = { glyphs }; break search; }
        }
      }
      const st = (this._drop ||= []);
      if (!best) { st[jb.p] = Math.min(8, (st[jb.p] || 0) + 1); if (st[jb.p] >= 3) hid.push(word); else hid.push(null); continue; }
      st[jb.p] = Math.max(0, (st[jb.p] || 0) - 1);
      for (const gl of best.glyphs) placed.push(gl[1], gl[2], rad);
      const a = wk * (0.5 + 0.5 * jb.front) * (0.5 + 0.5 * o.sat) * clamp(wk * n - jb.i);
      ctx.globalAlpha = Math.max(0, a) * A0;
      ctx.strokeStyle = 'rgba(8,5,14,0.75)'; ctx.lineWidth = Math.max(2, fs * 0.2);
      ctx.fillStyle = '#fff3ec';
      for (const [ch, x, y, ang] of best.glyphs) {
        ctx.setTransform(base); ctx.translate(x, y); ctx.rotate(ang);
        ctx.strokeText(ch, 0, 0); ctx.fillText(ch, 0, 0);
      }
    }
    ctx.restore();
    this.hidden = hid.filter((x) => x != null);
  }
}
