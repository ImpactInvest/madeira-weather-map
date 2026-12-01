// Camera orientation from the landscape: match the skyline seen in webcam frames against the
// skyline the terrain model predicts from the camera's position.
//
// A pose is { bearing, hfov, pitch, roll, k1 } (degrees; k1 = radial distortion). The fit:
//   1. Coarse: every bearing (1 deg) x a range of fields of view. With pitch and roll at zero a
//      pixel's azimuth is bearing + a fixed offset, so each hypothesis is just table lookups;
//      pitch is taken as the median elevation offset.
//   2. Fine: the best few, clearly different bearings are refined with the full camera model
//      (pitch, roll, distortion) by coordinate descent.
//   3. Confidence: how clearly the winner beats the best alternative bearing, how many skyline
//      points it explains, and whether the view has any relief at all. A view of open sea has a
//      flat horizon that fits every bearing equally: that must come out as "unknown".
import { pixelToDir, horizonAt } from './camgeo.js';

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const TAU = 1.2;      // deg: residuals beyond this count as outliers (trees, roofs, cloud on a summit)
const INLIER = 0.45;  // deg

const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };
const wrap = (a) => ((a % 360) + 360) % 360;
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

export function residuals(pose, aspect, prof, pts) {
  return pts.map((p) => { const d = pixelToDir(pose, aspect, p.u, p.v); return d.el - horizonAt(prof, d.az); });
}
export function smoothCost(pose, aspect, prof, pts) {
  let c = 0;
  for (const r of residuals(pose, aspect, prof, pts)) c += Math.log1p((r / 0.25) ** 2);
  // mild preference for a level camera with little distortion, to break near-ties
  return c / Math.max(pts.length, 1) + 0.004 * ((pose.roll || 0) / 4) ** 2 + 0.004 * ((pose.k1 || 0) / 0.08) ** 2;
}
function nelderMead(f, x0, step, iters) {
  const n = x0.length;
  let simplex = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step[i] : v)))].map((x) => ({ x, y: f(x) }));
  for (let it = 0; it < iters; it++) {
    simplex.sort((a, b) => a.y - b.y);
    const c = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i].x[j] / n;
    const worst = simplex[n], pt = (t) => c.map((v, j) => v + t * (worst.x[j] - v));
    const r = { x: pt(-1) }; r.y = f(r.x);
    if (r.y < simplex[0].y) { const e = { x: pt(-2) }; e.y = f(e.x); simplex[n] = e.y < r.y ? e : r; }
    else if (r.y < simplex[n - 1].y) simplex[n] = r;
    else {
      const k = { x: pt(0.5) }; k.y = f(k.x);
      if (k.y < worst.y) simplex[n] = k;
      else simplex = simplex.map((s, i) => (i === 0 ? s : (() => { const x = s.x.map((v, j) => simplex[0].x[j] + 0.5 * (v - simplex[0].x[j])); return { x, y: f(x) }; })()));
    }
  }
  simplex.sort((a, b) => a.y - b.y);
  return simplex[0].x;
}
export function poseCost(pose, aspect, prof, pts) {
  let c = 0;
  for (const r of residuals(pose, aspect, prof, pts)) c += Math.min(Math.abs(r), TAU);
  return c / Math.max(pts.length, 1);
}

// How much the horizon varies across the view: the information the skyline can carry.
function relief(prof, bearing, hfov) {
  const vals = [];
  for (let a = -hfov / 2; a <= hfov / 2; a += 0.5) vals.push(horizonAt(prof, bearing + a));
  const m = vals.reduce((s, v) => s + v, 0) / vals.length;
  return Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length);
}

// prior: { bearing, fov, confidence } from the registry. pts: skyline points from one or more
// frames of the same camera (fractions of the frame). aspect = width / height.
export function fitPose(pts, aspect, prof, prior = {}) {
  if (pts.length < 20) return { status: 'too few skyline points', n: pts.length };
  const trustBearing = prior.bearing != null && (prior.confidence === 'medium' || prior.confidence === 'high');
  // Always the full circle: a listed bearing that is simply wrong must not trap the search.
  const bearings = [];
  for (let b = 0; b < 360; b++) bearings.push(b);
  const f0 = prior.fov || 65, fovs = [];
  // webcams rarely differ from their listed field of view by more than a third; letting the field
  // of view run free lets a narrow fit hide on any flat stretch of horizon
  const fovLim = [Math.max(25, f0 * 0.7), Math.min(120, f0 * 1.4)];
  for (let f = fovLim[0]; f <= fovLim[1]; f *= 1.04) fovs.push(f);

  // 1. coarse. Turning the camera (bearing) only rotates every pixel's azimuth, so the pixel
  // directions are computed once per (field of view, tilt, roll) and each bearing is lookups.
  const coarse = [], TAU_C = 2;
  for (const hfov of fovs) for (const roll of [-3, 0, 3]) for (let pitch = -14; pitch <= 10; pitch += 2) {
    const off = pts.map((p) => pixelToDir({ bearing: 0, hfov, pitch, roll }, aspect, p.u, p.v));
    for (const bearing of bearings) {
      let c = 0;
      for (let i = 0; i < pts.length; i++) c += Math.min(Math.abs(off[i].el - horizonAt(prof, bearing + off[i].az)), TAU_C);
      coarse.push({ bearing, hfov, roll, pitch, cost: c / pts.length });
    }
  }
  coarse.sort((a, b) => a.cost - b.cost);
  // the best hypothesis per bearing neighbourhood, then the top few distinct ones
  const peaks = [];
  for (const h of coarse) {
    if (peaks.every((p) => angDiff(p.bearing, h.bearing) > 6)) peaks.push(h);
    if (peaks.length >= 7) break;
  }

  // 2. fine
  const keys = ['bearing', 'hfov', 'pitch', 'roll', 'k1'];
  const lim = { roll: [-8, 8], k1: [-0.15, 0.03], hfov: fovLim, pitch: [-30, 25] };
  const toPose = (v) => Object.fromEntries(keys.map((k, i) => [k, lim[k] ? Math.max(lim[k][0], Math.min(lim[k][1], v[i])) : v[i]]));
  const tiltFor = (bearing, hfov, roll) => { // best tilt on a 0.5 deg grid for a given heading and zoom
    let best = 0, bc = Infinity;
    for (let pitch = -20; pitch <= 15; pitch += 0.5) { const c = poseCost({ bearing, hfov, pitch, roll, k1: -0.04 }, aspect, prof, pts); if (c < bc) { bc = c; best = pitch; } }
    return best;
  };
  const refine = (h) => {
    // Nelder-Mead on a smooth robust (Cauchy) cost. Field of view, tilt and lens distortion all
    // move the skyline up and down together, so each candidate heading is refined from several
    // starting zooms rather than only the coarse one.
    const f = (v) => smoothCost(toPose(v), aspect, prof, pts);
    let out = null;
    const starts = [...new Set([h.hfov, f0, fovLim[0] + (fovLim[1] - fovLim[0]) * 0.3, fovLim[0] + (fovLim[1] - fovLim[0]) * 0.7].map((x) => Math.round(Math.max(fovLim[0], Math.min(fovLim[1], x)))))];
    for (const hf of starts) {
      let x0 = [h.bearing, hf, hf === Math.round(h.hfov) ? h.pitch : tiltFor(h.bearing, hf, h.roll), h.roll || 0, -0.04];
      for (let restart = 0; restart < 2; restart++) x0 = nelderMead(f, x0, [1.5, hf * 0.05, 0.8, 1.5, 0.04].map((s) => s / (1 + restart)), 240);
      const pose = toPose(x0), cost = poseCost(pose, aspect, prof, pts);
      if (!out || cost < out.cost) out = { pose, cost };
    }
    out.pose.bearing = wrap(out.pose.bearing);
    return out;
  };
  const fits = peaks.map(refine).sort((a, b) => a.cost - b.cost);
  // the listing's bearing only breaks near-ties
  if (trustBearing && fits.length > 1 && angDiff(fits[0].pose.bearing, prior.bearing) > 40) {
    const near = fits.find((f) => angDiff(f.pose.bearing, prior.bearing) <= 40);
    if (near && near.cost < fits[0].cost * 1.05) fits.splice(fits.indexOf(near), 1), fits.unshift(near);
  }
  const best = fits[0], alt = fits.find((f) => angDiff(f.pose.bearing, best.pose.bearing) > 12);

  // 3. confidence
  // A gently sloping skyline lets field of view and tilt trade against each other: refit with the
  // field of view held at other values and see how far the tilt wanders among fits nearly as good.
  const tilt = [best.pose.pitch];
  for (const hf of [fovLim[0], (fovLim[0] + best.pose.hfov) / 2, (best.pose.hfov + fovLim[1]) / 2, fovLim[1]]) {
    if (Math.abs(hf - best.pose.hfov) < 3) continue;
    const keys = ['bearing', 'pitch', 'roll', 'k1'];
    const f = (v) => smoothCost({ ...Object.fromEntries(keys.map((k, i) => [k, v[i]])), hfov: hf }, aspect, prof, pts);
    const x = nelderMead(f, [best.pose.bearing, best.pose.pitch, best.pose.roll, best.pose.k1], [1, 1.5, 1, 0.03], 220);
    const pose = { bearing: x[0], pitch: x[1], roll: x[2], k1: Math.max(-0.15, Math.min(0.03, x[3])), hfov: hf };
    if (poseCost(pose, aspect, prof, pts) < best.cost * 1.25 + 0.01) tilt.push(pose.pitch);
  }
  const tiltSpread = Math.max(...tilt) - Math.min(...tilt);
  const res = residuals(best.pose, aspect, prof, pts);
  const inliers = res.filter((r) => Math.abs(r) < INLIER).length / res.length;
  const rel = relief(prof, best.pose.bearing, best.pose.hfov);
  const margin = alt ? (alt.cost - best.cost) / Math.max(alt.cost, 1e-3) : (trustBearing ? 0.3 : 0);
  const medAbs = median(res.map(Math.abs));
  // a fit that only works with the zoom or lens distortion pushed to the edge of what is allowed
  // is a contortion, not a measurement
  const p = best.pose, atBound = p.hfov <= fovLim[0] + 0.5 || p.hfov >= fovLim[1] - 0.5 || p.k1 <= -0.149 || p.k1 >= 0.029 || Math.abs(p.roll) >= 7.9;
  let confidence = 'low';
  if (medAbs > 0.35 || atBound) { /* not trustworthy */ }
  else if (rel >= 0.6 && inliers >= 0.6 && margin >= 0.35 && tiltSpread < 0.6) confidence = 'high';
  else if (rel >= 0.4 && inliers >= 0.45 && margin >= 0.2 && tiltSpread < 1.2) confidence = 'medium';
  const round = (x, d = 2) => +x.toFixed(d);
  const pose = { bearing: round(best.pose.bearing, 1), hfov: round(best.pose.hfov, 1), pitch: round(best.pose.pitch), roll: round(best.pose.roll), k1: round(best.pose.k1, 3) };
  // Obstructions: frame columns whose skyline sits well above the terrain horizon in this fit
  // (trees, roofs, a pole). Their pixels say nothing about the sky behind them.
  const blocked = [];
  pts.forEach((p, i) => { if (res[i] > 1.5) blocked.push(round(p.u, 3)); });
  return {
    status: confidence !== 'low' ? 'ok' : rel < 0.4 ? 'horizon too flat to orient' : tiltSpread >= 1.2 ? 'zoom and tilt not separable' : medAbs > 0.35 || atBound ? 'skyline does not match the terrain' : 'ambiguous',
    confidence, pose, registry_agrees: prior.bearing == null ? null : angDiff(pose.bearing, prior.bearing) <= 30, cost: round(best.cost, 3), inliers: round(inliers), margin: round(margin), relief: round(rel), tilt_spread: round(tiltSpread), n: pts.length,
    alt_bearing: alt ? round(alt.pose.bearing, 1) : null, blocked: [...new Set(blocked)].sort((a, b) => a - b),
  };
}

// Is the camera still pointing where it was calibrated? A camera that has been turned, zoomed or
// switched to another preset would otherwise feed confident nonsense into the cloud map.
// Skyline points well BELOW the terrain horizon are summits hidden by cloud - evidence, not a
// mismatch - and points in columns known to be blocked by foreground are ignored.
export function checkPose(pose, aspect, prof, pts, blocked = []) {
  const bl = new Set(blocked.map((u) => u.toFixed(3)));
  const res = residuals(pose, aspect, prof, pts).filter((r, i) => r > -0.6 && !bl.has(pts[i].u.toFixed(3)));
  if (res.length < 12) return { status: 'unverified', n: res.length }; // skyline hidden (cloud, night)
  const inliers = res.filter((r) => Math.abs(r) < 0.6).length / res.length;
  const med = median(res.map(Math.abs));
  const out = { inliers: +inliers.toFixed(2), median_deg: +med.toFixed(2), n: res.length };
  return { status: inliers >= 0.5 && med < 0.9 ? 'ok' : 'moved', ...out };
}
