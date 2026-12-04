// Camera views: which way is a webcam pointing right now?
//
// Public webcams get turned, zoomed and switched between presets. Each camera keeps a small
// library of the views it has shown. A view is recognised from the fixed objects in it (buildings,
// coastline, ridges, roads), the way a person recognises a place: by the layout of its edges.
//
//  fingerprint  the frame's edges on a coarse 64 x 36 grid, horizontal and vertical edges kept
//               apart (a horizon and a row of houses differ in direction, not just strength; as in
//               histogram-of-gradient descriptors, Dalal & Triggs 2005). Edges are what stays put
//               when the light, the season and the clouds change; colour and brightness are not used.
//  match        normalised cross-correlation against each known view over a range of shifts. The
//               best shift is how far the camera has panned or tilted since (a fraction of a cell
//               from the curve around the peak), so a small turn moves the known pose instead of
//               making a new view.
//  reference    a view's fingerprint keeps learning from matching frames, slowly, so clouds that
//               pass through it fade out and the fixed structure stays.
import { pixelToDir } from './camgeo.js';

export const GW = 64, GH = 36;
const TOP = 0.07, BOTTOM = 0.06;       // burned-in clocks and logos live here
export const SAME_VIEW = 0.5;          // correlation above which two frames show the same view
const MAX_DX = 12, MAX_DY = 5;         // search range in cells: about a fifth of the frame
const N = GW * GH;
const MIN_OVERLAP = 0.6;

// img: output of fromRgb (server/skyline.js): w, h and luminance per pixel.
// Returns 2 x 64 x 36 bytes: vertical-edge energy (|d/dx|), then horizontal-edge energy (|d/dy|).
export function fingerprint(img) {
  const { w, h, lum } = img, out = new Float32Array(2 * N);
  const y0 = Math.max(1, Math.floor(h * TOP)), y1 = Math.min(h - 1, Math.ceil(h * (1 - BOTTOM)));
  for (let gy = 0; gy < GH; gy++) {
    const ya = Math.floor((gy * h) / GH), yb = Math.floor(((gy + 1) * h) / GH);
    for (let gx = 0; gx < GW; gx++) {
      const xa = Math.max(1, Math.floor((gx * w) / GW)), xb = Math.min(w - 1, Math.floor(((gx + 1) * w) / GW));
      let sx = 0, sy = 0, n = 0;
      for (let y = Math.max(ya, y0); y < Math.min(yb, y1); y++) for (let x = xa; x < xb; x++) {
        const i = y * w + x;
        sx += Math.abs(lum[i + 1] - lum[i - 1]); sy += Math.abs(lum[i + w] - lum[i - w]); n++;
      }
      // log: a sharp roof edge must not drown a soft ridge
      out[gy * GW + gx] = n ? Math.log1p(sx / n) : 0;
      out[N + gy * GW + gx] = n ? Math.log1p(sy / n) : 0;
    }
  }
  const fp = toBytes(out);
  // How much the frame has to go on, before scaling: a frame in fog or at dusk shows almost no
  // structure, and a featureless frame resembles every other one. Such frames are not matched.
  let s = 0;
  for (let i = 0; i < out.length; i++) s += out[i];
  fp.structure = +(s / out.length).toFixed(3);
  return fp;
}
export const MIN_STRUCTURE = 1.0;
// Stored as bytes (4.6 kB a view): scaled so the 95th percentile is 200.
function toBytes(f) {
  const s = Float32Array.from(f).sort(), p95 = s[Math.floor(s.length * 0.95)] || 1;
  return Uint8Array.from(f, (v) => Math.min(255, Math.round((v / p95) * 200)));
}

// What every frame shares (the providers' logos and clocks, sky above a sea horizon, a busier
// lower half) says nothing about which view this is. Subtracted before comparing: the mean
// fingerprint over many cameras' frames.
export function commonFp(fps) {
  const out = new Float32Array(2 * N);
  for (const f of fps) for (let i = 0; i < out.length; i++) out[i] += f[i] / fps.length;
  return out;
}
const less = (f, common) => (common ? Float32Array.from(f, (v, i) => v - common[i]) : f);

function ncc(a, b, dx, dy) {
  // b shifted by (dx, dy) against a: compares a[x, y] with b[x - dx, y - dy]
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  const ya = Math.round(GH * TOP), yb = GH - Math.round(GH * BOTTOM);
  for (let c = 0; c < 2 * N; c += N) {
    for (let y = Math.max(ya, ya + dy); y < Math.min(yb, yb + dy); y++) {
      for (let x = Math.max(0, dx); x < Math.min(GW, GW + dx); x++) {
        const va = a[c + y * GW + x], vb = b[c + (y - dy) * GW + (x - dx)];
        n++; sa += va; sb += vb; saa += va * va; sbb += vb * vb; sab += va * vb;
      }
    }
  }
  const full = 2 * GW * (yb - ya);
  if (n < full * MIN_OVERLAP) return -1;
  const cov = sab - (sa * sb) / n, va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : -1;
}

// Best alignment of frame fingerprint `fp` with view fingerprint `ref`.
// dx, dy: how far (in cells, sub-cell) the scene has moved in the new frame (right, down).
export function matchFp(fp0, ref0, common = null) {
  const fp = less(fp0, common), ref = less(ref0, common);
  let best = { score: -1, dx: 0, dy: 0 };
  const grid = new Map();
  for (let dy = -MAX_DY; dy <= MAX_DY; dy++) for (let dx = -MAX_DX; dx <= MAX_DX; dx++) {
    const s = ncc(fp, ref, dx, dy);
    grid.set(`${dx},${dy}`, s);
    if (s > best.score) best = { score: s, dx, dy };
  }
  // sub-cell peak: a parabola through the peak and its neighbours, along each axis
  const at = (dx, dy) => grid.get(`${dx},${dy}`);
  const refine = (m, c, p) => (m == null || p == null || m < -0.5 || p < -0.5 ? 0 : Math.max(-0.5, Math.min(0.5, (m - p) / (2 * (m - 2 * c + p) || 1e-9))));
  const fx = refine(at(best.dx - 1, best.dy), best.score, at(best.dx + 1, best.dy));
  const fy = refine(at(best.dx, best.dy - 1), best.score, at(best.dx, best.dy + 1));
  return { score: +best.score.toFixed(3), dx: +(best.dx + fx).toFixed(2), dy: +(best.dy + fy).toFixed(2) };
}

// Which known view does this frame show? views: [{ id, fp (Uint8Array) }]
export function recogniseView(fp, views, common = null) {
  let best = null;
  for (const v of views) {
    const m = matchFp(fp, v.fp, common);
    if (!best || m.score > best.score) best = { view: v, ...m };
  }
  return best && best.score >= SAME_VIEW ? best : { view: null, score: best?.score ?? null };
}

// A view's reference learns from a frame that matches it without a shift.
export function blendFp(ref, fp, rate = 0.2) {
  return Uint8Array.from(ref, (v, i) => Math.round(v + rate * (fp[i] - v)));
}

// The pose of a frame whose scene has moved by (dx, dy) cells relative to a view with a known
// pose: what was at the centre of the view is now at (0.5 + dx/GW, 0.5 + dy/GH).
export function shiftPose(pose, aspect, dx, dy) {
  if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return { ...pose };
  const target = pixelToDir(pose, aspect, 0.5, 0.5), u = 0.5 + dx / GW, v = 0.5 + dy / GH;
  const p = { ...pose };
  for (let it = 0; it < 6; it++) {
    const d = pixelToDir(p, aspect, u, v);
    p.bearing = (((p.bearing - (((d.az - target.az + 540) % 360) - 180)) % 360) + 360) % 360;
    p.pitch -= d.el - target.el;
  }
  p.bearing = +p.bearing.toFixed(1); p.pitch = +p.pitch.toFixed(2);
  return p;
}
