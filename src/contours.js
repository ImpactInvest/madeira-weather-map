// Where to write the heights on the altitude rings: a few points on each 500 m ring, well apart,
// found on the same surface the rings are drawn on, so each number sits exactly on its line.
import { HALF_X, HALF_Z, VEX } from './config.js';

export function contourLabelSpots(surfaceY, levels = [500, 1000, 1500], step = 0.35, spacing = 7) {
  const out = [];
  for (const m of levels) {
    const y = (m / 1000) * VEX, cand = [];
    for (let z = -HALF_Z + step; z < HALF_Z - step; z += step) {
      let prev = surfaceY(-HALF_X + step, z);
      for (let x = -HALF_X + 2 * step; x < HALF_X - step; x += step) {
        const h = surfaceY(x, z);
        if ((prev - y) * (h - y) < 0) {
          let lo = x - step, hi = x; // find the crossing on the drawn triangles themselves
          for (let k = 0; k < 24; k++) { const mid = (lo + hi) / 2; if ((surfaceY(lo, z) - y) * (surfaceY(mid, z) - y) <= 0) hi = mid; else lo = mid; }
          const cx = (lo + hi) / 2;
          // where the ring runs across the slope rather than along it, so the number reads clearly
          const gz = Math.abs(surfaceY(cx, z + step) - surfaceY(cx, z - step)), gx = Math.abs(h - prev);
          if (gx > gz * 0.6) cand.push({ x: cx, z, y, m, s: gx });
        }
        prev = h;
      }
    }
    cand.sort((a, b) => b.s - a.s); // steepest crossings first: the ring is crisp there
    const kept = [];
    for (const c of cand) if (kept.every((k) => Math.hypot(k.x - c.x, k.z - c.z) > spacing)) kept.push(c);
    out.push(...kept);
  }
  return out;
}
