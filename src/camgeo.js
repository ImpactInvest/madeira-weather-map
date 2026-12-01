// Webcam geometry: where a camera stands, which way each pixel looks, and what the terrain
// model says it should see there. Shared by the server pipeline (calibration, cloud mapping)
// and the browser (view wedges, skyline overlay).
//
// Conventions (same as the rest of the project): world x = km east, z = km south, heights in km
// above sea level, bearing 0 = north = -z, so a bearing b points along (sin b, -cos b).
// Vertical exaggeration (VEX) is a display matter and never enters here.
import { lonLatToWorld } from './config.js';

export const EARTH_R = 6371; // km
export const REFRACTION_K = 0.13; // standard terrestrial refraction coefficient
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const CURV = (1 - REFRACTION_K) / (2 * EARTH_R); // apparent drop of a distant point: d^2 * CURV (km)

export const drop = (dKm) => dKm * dKm * CURV;
// Angle (deg, negative) of the sea horizon seen from height h km, and its distance.
export const seaHorizon = (hKm) => ({ el: -Math.sqrt(2 * Math.max(hKm, 0.001) * (1 - REFRACTION_K) / EARTH_R) * R2D, dist: Math.sqrt(2 * EARTH_R * Math.max(hKm, 0.001) / (1 - REFRACTION_K)) });

// Eye position of a camera. The registry height includes the building or mast; it is never
// allowed below the terrain model at that spot.
export function camEye(cam, heightAt) {
  const w = lonLatToWorld(cam.lon, cam.lat);
  const ground = heightAt(w.x, w.z);
  const h = Math.max(cam.elevation_m != null ? cam.elevation_m / 1000 + 0.003 : ground + 0.008, ground + 0.002);
  return { x: w.x, z: w.z, h };
}

// Step length when marching outward: fine near the camera, coarser far away.
const stepAt = (d) => 0.02 + d * 0.006;
const MAX_DIST = 90;

// Horizon profile: for each azimuth (deg, `res` steps per degree) the elevation angle of the
// skyline and the distance of the terrain (or sea horizon) that forms it.
export function horizonProfile(eye, heightAt, res = 10) {
  const n = 360 * res, el = new Float32Array(n), dist = new Float32Array(n), sea = new Uint8Array(n);
  const sh = seaHorizon(eye.h);
  for (let a = 0; a < n; a++) {
    const b = (a / res) * D2R, sx = Math.sin(b), sz = -Math.cos(b);
    let best = -90, bestD = 0;
    for (let d = 0.04; d < Math.min(MAX_DIST, sh.dist); d += stepAt(d)) {
      const t = heightAt(eye.x + sx * d, eye.z + sz * d);
      if (t <= 0.0005) continue; // sea: handled by the analytic horizon below
      const e = Math.atan2(t - drop(d) - eye.h, d) * R2D;
      if (e > best) { best = e; bestD = d; }
    }
    if (best < sh.el) { el[a] = sh.el; dist[a] = sh.dist; sea[a] = 1; } else { el[a] = best; dist[a] = bestD; }
  }
  return { res, el, dist, sea, eye };
}
export function horizonAt(prof, azDeg) {
  const n = prof.el.length, f = ((((azDeg % 360) + 360) % 360) * prof.res);
  const i = Math.floor(f) % n, j = (i + 1) % n, t = f - Math.floor(f);
  return prof.el[i] * (1 - t) + prof.el[j] * t;
}

// Where a ray from the eye first meets terrain or sea. Returns distance (km) along the ground,
// or Infinity when the ray leaves for the sky.
export function rayHit(eye, heightAt, azDeg, elDeg, maxD = MAX_DIST) {
  const b = azDeg * D2R, sx = Math.sin(b), sz = -Math.cos(b), te = Math.tan(elDeg * D2R);
  let prev = 0;
  for (let d = 0.02; d < maxD; d += stepAt(d)) {
    const ray = eye.h + d * te;
    if (ray > 2.2 && te > 0) return Infinity; // above every summit
    const ground = Math.max(heightAt(eye.x + sx * d, eye.z + sz * d), 0) - drop(d);
    if (ray <= ground) return (prev + d) / 2;
    prev = d;
  }
  return Infinity;
}
// Point on a ray at ground distance d: world x, z and height h (km).
export function rayPoint(eye, azDeg, elDeg, d) {
  const b = azDeg * D2R;
  return { x: eye.x + Math.sin(b) * d, z: eye.z - Math.cos(b) * d, h: eye.h + d * Math.tan(elDeg * D2R) + drop(d) }; // the earth curves away below a straight ray
}

// ---- camera model ---------------------------------------------------------------------------
// pose = { bearing, hfov, pitch, roll, k1 } in degrees (k1 is a radial distortion term).
// Pixels are given as fractions of the frame: u in [0, 1] left to right, v in [0, 1] top to bottom,
// with the frame's aspect ratio `aspect` = width / height.
export function pixelToDir(pose, aspect, u, v) {
  const f = 0.5 / Math.tan((pose.hfov * D2R) / 2); // focal length in frame widths
  let x = (u - 0.5) / f, y = ((0.5 - v) / aspect) / f;
  const k1 = pose.k1 || 0;
  if (k1) { const r2 = x * x + y * y, s = 1 + k1 * r2; x /= s; y /= s; } // undo barrel distortion (first order)
  const cr = Math.cos((pose.roll || 0) * D2R), sr = Math.sin((pose.roll || 0) * D2R);
  const xr = x * cr - y * sr, yr = x * sr + y * cr;
  // camera frame: x right, y up, z forward; tilt by pitch, then turn to bearing
  const cp = Math.cos(pose.pitch * D2R), sp = Math.sin(pose.pitch * D2R);
  const fwd = cp - yr * sp, up = sp + yr * cp;
  const b = pose.bearing * D2R, cb = Math.cos(b), sb = Math.sin(b);
  const east = fwd * sb + xr * cb, north = fwd * cb - xr * sb;
  return { az: (Math.atan2(east, north) * R2D + 360) % 360, el: Math.atan2(up, Math.hypot(east, north)) * R2D };
}
export function dirToPixel(pose, aspect, azDeg, elDeg) {
  const ce = Math.cos(elDeg * D2R), east = ce * Math.sin(azDeg * D2R), north = ce * Math.cos(azDeg * D2R), up = Math.sin(elDeg * D2R);
  const b = pose.bearing * D2R, cb = Math.cos(b), sb = Math.sin(b);
  const fwd = east * sb + north * cb, xr = east * cb - north * sb;
  const cp = Math.cos(pose.pitch * D2R), sp = Math.sin(pose.pitch * D2R);
  const zc = fwd * cp + up * sp, yr = -fwd * sp + up * cp;
  if (zc <= 1e-6) return null; // behind the camera
  const cr = Math.cos((pose.roll || 0) * D2R), sr = Math.sin((pose.roll || 0) * D2R);
  let x = (xr * cr + yr * sr) / zc, y = (-xr * sr + yr * cr) / zc;
  const k1 = pose.k1 || 0;
  if (k1) { // re-apply distortion: solve x_d / (1 + k1 r_d^2) = x by two fixed-point steps
    let xd = x, yd = y;
    for (let it = 0; it < 3; it++) { const s = 1 + k1 * (xd * xd + yd * yd); xd = x * s; yd = y * s; }
    x = xd; y = yd;
  }
  const f = 0.5 / Math.tan((pose.hfov * D2R) / 2);
  return { u: 0.5 + x * f, v: 0.5 - y * f * aspect };
}

// Skyline a pose predicts across the frame: v (0..1) at each u sample, or null outside the frame.
export function predictedSkyline(pose, aspect, prof, samples = 64) {
  const out = [];
  for (let s = 0; s < samples; s++) {
    const u = (s + 0.5) / samples;
    // find the pixel row where pixelToDir's elevation equals the horizon (bisection on v)
    let lo = -0.5, hi = 1.5;
    for (let it = 0; it < 30; it++) {
      const m = (lo + hi) / 2, d = pixelToDir(pose, aspect, u, m);
      if (d.el > horizonAt(prof, d.az)) lo = m; else hi = m;
    }
    const v = (lo + hi) / 2;
    out.push({ u, v: v >= 0 && v <= 1 ? v : null });
  }
  return out;
}
