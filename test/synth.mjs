// Synthetic webcam frames rendered from the real terrain model, for testing orientation and
// cloud mapping without real (copyrighted, unstorable) frames.
import { pixelToDir, rayHit, rayPoint } from '../src/camgeo.js';

const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y) => { // value noise
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
};

// clouds: [{ x, z, h, r }] spheres (km). fog: true renders the whole frame as the inside of a cloud.
// greyHaze: km over which distant terrain fades into colourless grey (a hazy, clear day).
export function renderFrame({ eye, pose, heightAt, w = 480, h = 270, clouds = [], fog = false, overlay = true, greyHaze = null }) {
  const data = new Uint8Array(w * h * 3), aspect = w / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    if (fog) { const g = 196 + noise(x * 0.05, y * 0.05) * 4; data[i] = g; data[i + 1] = g; data[i + 2] = g + 2; continue; }
    const d = pixelToDir(pose, aspect, (x + 0.5) / w, (y + 0.5) / h);
    const D = rayHit(eye, heightAt, d.az, d.el);
    // first cloud along the ray
    let hitCloud = null;
    const end = Number.isFinite(D) ? D : 80;
    for (const c of clouds) {
      for (let s = 0.2; s < end; s += 0.15) {
        const p = rayPoint(eye, d.az, d.el, s);
        if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 + ((p.h - c.h) * 3) ** 2 < c.r * c.r) { if (!hitCloud || s < hitCloud) hitCloud = s; break; }
      }
    }
    let r, g, b;
    if (hitCloud != null) {
      const v = 218 + noise(x * 0.08, y * 0.08) * 10; r = v; g = v; b = v + 3;
    } else if (Number.isFinite(D)) {
      const p = rayPoint(eye, d.az, d.el, D);
      const ground = heightAt(p.x, p.z);
      const haze = Math.min(0.75, D / 45);
      const n = noise(p.x * 9, p.z * 9) * 0.6 + noise(p.x * 37, p.z * 37) * 0.4;
      const grain = (noise(x * 0.9, y * 0.9) - 0.5) * 40 * (1 - haze); // fine detail the eye (and the edge filter) sees
      if (ground <= 0.0005) { r = 30 + n * 30; g = 70 + n * 35; b = 105 + n * 30; } else { r = 60 + n * 70 + grain; g = 85 + n * 70 + grain; b = 40 + n * 40 + grain * 0.6; }
      if (greyHaze) { const k = Math.min(0.97, D / greyHaze); r = r * (1 - k) + 196 * k; g = g * (1 - k) + 198 * k; b = b * (1 - k) + 202 * k; }
      else { r = r * (1 - haze) + 160 * haze; g = g * (1 - haze) + 180 * haze; b = b * (1 - haze) + 205 * haze; }
    } else {
      const t = Math.min(1, Math.max(0, d.el / 25));
      r = 175 - 90 * t; g = 205 - 60 * t; b = 240 - 10 * t;
    }
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
  }
  if (overlay) for (let y = 4; y < 14; y++) for (let x = 8; x < 120; x++) { const i = (y * w + x) * 3; data[i] = data[i + 1] = data[i + 2] = (x + y) % 3 ? 255 : 0; } // burned-in clock
  return { data, w, h };
}
