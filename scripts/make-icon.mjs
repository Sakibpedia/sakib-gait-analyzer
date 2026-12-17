// Generates the app icon (PNG) for Electron, Android launcher icons and favicon.
// Pure Node PNG encoder + simple SDF renderer (no dependencies).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------ PNG encoder ------------------------------ */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy ? rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4) : Buffer.from(rgba.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

/* ------------------------------ icon drawing ----------------------------- */
function hex(c) { return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]; }
const C1 = hex('#14b8a6'), C2 = hex('#0369a1');

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay || 1)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}
const U = 1 / 48; // design in 48-unit space
const LIMBS = [
  [26, 17.5, 22.5, 26.5], [22.5, 26.5, 27.5, 31], [27.5, 31, 25.3, 39.5],
  [22.5, 26.5, 16.5, 32], [26, 19.5, 33, 23.5], [33, 23.5, 34.5, 29.5]
];
function figureSDF(x, y) {
  let d = Math.hypot(x - 27.5 * U, y - 11.5 * U) - 3.3 * U;
  for (const s of LIMBS) {
    const dd = sdSegment(x, y, s[0] * U, s[1] * U, s[2] * U, s[3] * U) - 1.65 * U;
    if (dd < d) d = dd;
  }
  return d;
}
function waveSDF(x, y) {
  let d = 1e9;
  for (let i = 0; i < 14; i++) {
    const x0 = (7 + i * 2.6) * U, x1 = (7 + (i + 1) * 2.6) * U;
    const y0 = (43 + Math.sin(i * 0.9) * 1.5 * (i === 0 ? 0 : 1) * 1.0) * U;
    const y1 = (43 + Math.sin((i + 1) * 0.9) * 1.5 * 1.0) * U;
    const dd = sdSegment(x, y, x0, y0, x1, y1) - 0.95 * U;
    if (dd < d) d = dd;
  }
  return d;
}
function render(size) {
  const SS = 3;
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const x = (px + (sx + 0.5) / SS) / size, y = (py + (sy + 0.5) / SS) / size;
        const dBg = sdRoundRect(x, y, 0.5, 0.5, 0.5, 0.5, 0.225);
        let cr = 0, cg = 0, cb = 0, ca = 0;
        if (dBg <= 0) {
          const t = Math.max(0, Math.min(1, (x * 0.55 + y * 0.9)));
          cr = C1[0] + (C2[0] - C1[0]) * t; cg = C1[1] + (C2[1] - C1[1]) * t; cb = C1[2] + (C2[2] - C1[2]) * t; ca = 1;
          /* subtle light glow top-left */
          const glow = Math.max(0, 1 - Math.hypot(x - 0.2, y - 0.1) * 2.1) * 0.22;
          cr = cr + (255 - cr) * glow; cg = cg + (255 - cg) * glow; cb = cb + (255 - cb) * glow;
          const dF = figureSDF(x, y);
          if (dF <= 0) { cr = 255; cg = 255; cb = 255; }
          const dW = waveSDF(x, y);
          if (dW <= 0) { cr = 167; cg = 243; cb = 208; }
        }
        r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
      }
      const n = SS * SS, idx = (py * size + px) * 4;
      const alpha = a / n;
      out[idx] = alpha > 0 ? Math.round(r / a) : 0;
      out[idx + 1] = alpha > 0 ? Math.round(g / a) : 0;
      out[idx + 2] = alpha > 0 ? Math.round(b / a) : 0;
      out[idx + 3] = Math.round(alpha * 255);
    }
  }
  return out;
}

function save(rel, size) {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, encodePNG(size, size, render(size)));
  console.log('icon written:', rel, size + 'px');
}

save('build/icon.png', 512);
save('app/assets/icon.png', 256);
const mip = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [k, s] of Object.entries(mip)) save('android/app/src/main/res/mipmap-' + k + '/ic_launcher.png', s);
for (const [k, s] of Object.entries(mip)) save('android/app/src/main/res/mipmap-' + k + '/ic_launcher_round.png', s);
