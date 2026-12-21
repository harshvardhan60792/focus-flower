// Draws the Focus Flower icon with a tiny software rasteriser and writes PNGs (no dependencies).
// Run once: node scripts/make-icons.mjs  -> public/icons/icon-192.png, icon-512.png, maskable-512.png, apple-touch-icon.png
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const BG = [26, 7, 16], PETAL_A = [255, 92, 138], PETAL_B = [255, 196, 120], CORE = [255, 246, 238], DARK = [26, 7, 16];
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// colour of the icon at (x, y) in 0..1 space. `scale` shrinks the flower (maskable icons need a safe zone).
function sample(x, y, scale, full) {
  let c = null;
  if (full) { const d = Math.hypot(x - 0.5, y - 0.45); c = mix([48, 14, 32], BG, Math.min(1, d * 1.6)); }   // soft glow behind the flower
  const dx = (x - 0.5) / scale, dy = (y - 0.5) / scale;
  const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  for (let i = 0; i < 6; i++) {                                                  // six round petals
    const pa = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const px = Math.cos(pa) * 0.2, py = Math.sin(pa) * 0.2;
    const d = Math.hypot(dx - px, dy - py);
    if (d < 0.17) c = mix(PETAL_A, PETAL_B, Math.min(1, Math.max(0, (d / 0.17) * 0.5 + (r - 0.1) * 1.1)));
  }
  if (r < 0.105) c = DARK;
  if (r < 0.065) c = CORE;
  return c;
}
function render(size, scale, full) {
  const buf = Buffer.alloc(size * size * 4), SS = 3;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let r = 0, g = 0, b = 0, al = 0;
    for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
      const c = sample((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, scale, full);
      if (c) { r += c[0]; g += c[1]; b += c[2]; al++; }
    }
    const i = (y * size + x) * 4;
    buf[i] = al ? r / al : 0; buf[i + 1] = al ? g / al : 0; buf[i + 2] = al ? b / al : 0; buf[i + 3] = Math.round((al / (SS * SS)) * 255);
  }
  return png(size, size, buf);
}
mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', render(192, 1.15, true));
writeFileSync('public/icons/icon-512.png', render(512, 1.15, true));
writeFileSync('public/icons/maskable-512.png', render(512, 0.8, true));          // flower inside the 80% safe zone, full-bleed background
writeFileSync('public/icons/apple-touch-icon.png', render(180, 1.0, true));
writeFileSync('public/icons/icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#1a0710"/>${
  [0, 1, 2, 3, 4, 5].map((i) => { const a = (i / 6) * Math.PI * 2 - Math.PI / 2; return `<circle cx="${(50 + Math.cos(a) * 20).toFixed(1)}" cy="${(50 + Math.sin(a) * 20).toFixed(1)}" r="17" fill="#ff5c8a"/>`; }).join('')
}<circle cx="50" cy="50" r="10.5" fill="#1a0710"/><circle cx="50" cy="50" r="6.5" fill="#fff6ee"/></svg>\n`);
console.log('icons written to public/icons');
