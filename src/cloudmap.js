// Webcam cloud map: turn what oriented cameras see into 3D evidence on the cloud-volume grid.
//
// Every bin of a frame is a ray from the camera. What the bin shows says something about the
// air along that ray:
//   clear sky        -> no cloud along the ray (strong near the camera, weaker far away, where
//                       thin cloud would go unnoticed)
//   visible terrain  -> no cloud between the camera and that terrain point (the best evidence)
//   hidden terrain   -> the terrain model says a slope is there, but the frame shows featureless
//                       grey: cloud somewhere before it
//   cloud in the sky -> cloud somewhere along the ray, distance unknown
//   anything else    -> no evidence (foreground objects, haze, the sun, night)
//
// Fusion, in log-odds per voxel:
//   1. every "no cloud" ray from every camera carves free space;
//   2. each "cloud somewhere on this ray" is shared out over the voxels the first pass did NOT
//      clear, weighted by how cloudy the forecast says each one is.
// Rays from two cameras crossing the same cloud therefore triangulate it, instead of every ray
// being pinned to one assumed height.
import { VOL, levelHeightKm, heightToT, sampleVolume } from './cloudfield.js';
import { HALF_X, HALF_Z } from './config.js';
import { pixelToDir, rayHit, rayPoint } from './camgeo.js';

const D2R = Math.PI / 180;
const { nx, nv, nz } = VOL;
const KMAX = (() => { let k = 0; while (k < nv - 1 && levelHeightKm(k) < 8) k++; return k; })(); // evidence up to ~8 km
export const MAP_TOP_KM = 4; // cells reported to the app: the layers webcams can actually judge

export function voxelOf(x, z, h) {
  const ix = Math.floor(((x + HALF_X) / (2 * HALF_X)) * nx), iz = Math.floor(((z + HALF_Z) / (2 * HALF_Z)) * nz);
  if (ix < 0 || iz < 0 || ix >= nx || iz >= nz || h < 0) return -1;
  const k = Math.min(nv - 1, Math.max(0, Math.round(heightToT(h) * nv - 0.5)));
  if (k > KMAX) return -1;
  return ix + iz * nx + k * nx * nz;
}
export const voxelCoords = (v) => ({ ix: v % nx, iz: Math.floor(v / nx) % nz, k: Math.floor(v / (nx * nz)) });

// ---- 1. classify the bins of one frame ---------------------------------------------------------
// feat: output of binFeatures (server/skyline.js). pose: fitted orientation. eye: camEye().
// opts: { sunAz, sunEl (deg), blocked: [u...] columns hidden by foreground, refTexture: per-bin
//         texture this camera shows on clear days (optional) }
export function classifyBins(feat, pose, eye, heightAt, opts = {}) {
  const rays = [];
  const lowSun = opts.sunEl != null && opts.sunEl < 6;
  const blocked = opts.blocked || [];
  for (let i = 0; i < feat.bins.length; i++) {
    const b = feat.bins[i];
    if (b.v < 0.08 || b.v > 0.94) continue; // burned-in clocks and logos live here
    if (blocked.some((u) => Math.abs(u - b.u) < 0.6 / feat.gw)) {
      if (b.sky < 0.5) continue; // foreground object in this column, below its top
    }
    const d = pixelToDir(pose, feat.aspect, b.u, b.v);
    if (opts.sunEl != null) {
      const cosA = Math.sin(d.el * D2R) * Math.sin(opts.sunEl * D2R) + Math.cos(d.el * D2R) * Math.cos(opts.sunEl * D2R) * Math.cos((d.az - opts.sunAz) * D2R);
      if (cosA > Math.cos(15 * D2R)) continue; // glare
    }
    const D = rayHit(eye, heightAt, d.az, d.el);
    const ref = opts.refTexture?.[i];
    let cls = null, weight = 1;
    if (b.sky >= 0.7) {
      if (b.cloud == null) continue;
      if (Number.isFinite(D)) {
        // sky-like where the terrain model puts a slope: cloud in front of it, if it looks like cloud
        // Only nearby: grey haze over distant slopes looks just like this. Further out it needs the
        // camera's own clear-day reference to show that the slope is normally visible there.
        const maxD = ref != null && ref >= 0.04 ? 25 : 12;
        if (b.cloud >= 0.6 && D < maxD) { cls = 'hidden'; weight = b.cloud; } else continue;
      } else if (lowSun) continue; // colour says little at sunrise / sunset
      else if (b.cloud >= 0.6) { cls = 'cloud'; weight = b.cloud; }
      else if (b.cloud <= 0.25) { cls = 'clear'; weight = 1 - b.cloud; }
      else continue;
    } else if (b.sky <= 0.2) {
      if (!Number.isFinite(D)) continue; // something in front of the camera that the terrain model does not know
      const textured = ref != null ? b.texture >= Math.max(0.04, ref * 0.45) : b.texture >= 0.06 || b.sat >= 0.2;
      const featureless = b.texture < (ref != null ? ref * 0.2 : 0.02) && b.sat < 0.1 && b.lum > 120;
      if (textured) { cls = 'terrain'; weight = D < 25 ? 1 : 0.6; }
      else if (featureless && D < (ref != null ? 20 : 12)) { cls = 'hidden'; weight = 0.8; }
      else continue; // haze, shadow, water glare: undecided
    } else continue;
    rays.push({ az: d.az, el: d.el, D, cls, w: weight });
  }
  // Haze or cloud? Haze hides everything beyond some distance; cloud hides a slope while slopes
  // just as far away elsewhere in the frame are still visible. So a "hidden" slope at distance D
  // only counts if this same frame shows clearly textured terrain at a similar distance.
  const seenD = rays.filter((r) => r.cls === 'terrain').map((r) => r.D).sort((a, b) => a - b);
  const seenNear = (D) => {
    let lo = 0, hi = seenD.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (seenD[m] < D * 0.75) lo = m + 1; else hi = m; }
    let n = 0;
    for (let i = lo; i < seenD.length && seenD[i] <= D * 1.3; i++) n++;
    return n;
  };
  return rays.filter((r) => r.cls !== 'hidden' || r.D < 1.5 || seenNear(r.D) >= 6);
}

// ---- 2. fuse rays from all cameras --------------------------------------------------------------
const STEP = 0.25; // km along the ray
const W_FREE = { clear: 0.35, terrain: 0.7 };
const W_OCC = { cloud: 1.4, hidden: 2.2 };
const FREE_RANGE = { clear: 25, terrain: 40 }; // e-folding distance of free-space evidence (km)

function* walk(eye, az, el, from, to) {
  for (let s = from; s < to; s += STEP) {
    const p = rayPoint(eye, az, el, s);
    if (p.h > 8.5) return;
    yield { s, p };
  }
}

// cams: [{ eye, rays, inCloud }]. prior(x, z, h) -> forecast cloud fraction 0..1.
// Returns a sparse map voxel -> log-odds, plus per-camera bookkeeping.
export function fuse(cams, prior, heightAt) {
  const L = new Map();
  const add = (v, d) => L.set(v, Math.max(-4, Math.min(4, (L.get(v) || 0) + d)));
  // a camera inside cloud is direct evidence at its own position
  for (const c of cams) if (c.inCloud) {
    for (const [dx, dz, dh] of [[0, 0, 0], [0, 0, 0.1], [0.6, 0, 0], [-0.6, 0, 0], [0, 0.6, 0], [0, -0.6, 0]]) {
      const v = voxelOf(c.eye.x + dx, c.eye.z + dz, c.eye.h + dh);
      if (v >= 0) add(v, dh || dx || dz ? 1.5 : 3);
    }
  }
  // pass 1: free space. Rays from one camera are not independent: dozens of neighbouring rays
  // cross the same 1.2 km voxel. Per camera, clearing grows only with the log of the ray count,
  // and is scaled down where the same camera also sees cloud through that voxel (partly cloudy).
  for (const c of cams) {
    if (c.inCloud) continue;
    const free = new Map(), occ = new Map();
    for (const r of c.rays) {
      const isFree = r.cls === 'clear' || r.cls === 'terrain';
      if (!isFree && r.cls !== 'cloud' && r.cls !== 'hidden') continue;
      const end = r.cls === 'terrain' ? r.D - 0.3 : r.cls === 'hidden' ? r.D - 0.1 : 60;
      const seen = new Set();
      for (const { s, p } of walk(c.eye, r.az, r.el, 0.15, end)) {
        const v = voxelOf(p.x, p.z, p.h);
        if (v < 0) { if (Math.abs(p.x) > HALF_X || Math.abs(p.z) > HALF_Z) break; continue; }
        if (seen.has(v)) continue;
        seen.add(v);
        if (isFree) {
          const w = W_FREE[r.cls] * r.w * Math.exp(-s / FREE_RANGE[r.cls]);
          const f = free.get(v) || { n: 0, w: 0 };
          f.n++; f.w = Math.max(f.w, w); free.set(v, f);
        } else occ.set(v, (occ.get(v) || 0) + 1);
      }
    }
    for (const [v, f] of free) {
      const mixed = f.n / (f.n + (occ.get(v) || 0));
      add(v, -f.w * Math.min(3, 1 + Math.log2(f.n)) * mixed);
    }
  }
  const cleared = new Map(L); // snapshot: cloud is shared out against the free-space evidence only
  // pass 2: cloud somewhere along the ray. Collect candidate voxels per ray first.
  const occRays = [];
  cams.forEach((c, ci) => {
    if (c.inCloud) return;
    for (const r of c.rays) {
      if (r.cls !== 'cloud' && r.cls !== 'hidden') continue;
      const end = r.cls === 'hidden' ? Math.max(0.3, r.D - 0.1) : 80;
      const cand = new Map();
      let outside = 0;
      for (const { p } of walk(c.eye, r.az, r.el, 0.2, end)) {
        const v = voxelOf(p.x, p.z, p.h);
        const ground = Math.max(heightAt(p.x, p.z), 0);
        if (p.h < ground) continue;
        const pr = 0.04 + prior(p.x, p.z, p.h); // a little probability everywhere: the forecast can miss cloud
        if (v < 0) { outside += pr * 0.5; continue; } // beyond the map: the cloud may be out there
        const free = 1 / (1 + Math.exp(-((cleared.get(v) || 0) + 1.2))); // ~0.77 untouched, small once cleared
        cand.set(v, Math.max(cand.get(v) || 0, pr * free));
      }
      occRays.push({ ci, cand, outside, mass: W_OCC[r.cls] * r.w });
    }
  });
  // Share each ray's cloud out; then let every ray lean towards voxels that OTHER cameras also
  // put cloud in (a few rounds). Where views cross, the cloud concentrates; a cloud seen by one
  // camera only stays spread along its rays, which is honest.
  // support: { per: Map per camera, total: Map over all cameras }. "Other cameras" = total - own,
  // which keeps a round linear in the number of candidates instead of x cameras.
  const share = (support) => {
    const per = cams.map(() => new Map()), total = new Map();
    for (const r of occRays) {
      const own = per[r.ci];
      let sum = r.outside;
      const ws = [];
      for (const [v, w0] of r.cand) {
        const other = support ? (support.total.get(v) || 0) - (support.per[r.ci].get(v) || 0) : 0;
        const w = w0 * Math.exp(Math.min(3, 2.5 * Math.max(0, other)));
        ws.push([v, w]); sum += w;
      }
      if (sum <= 0) continue;
      for (const [v, w] of ws) {
        const d = r.mass * (w / sum) * Math.min(1, 6 * w / sum + 0.3);
        own.set(v, (own.get(v) || 0) + d);
        total.set(v, (total.get(v) || 0) + d);
      }
    }
    return { per, total };
  };
  let support = share(null);
  for (let round = 0; round < 3; round++) support = share(support);
  let placed = 0, offMap = 0;
  for (const r of occRays) {
    let inMap = 0;
    for (const w of r.cand.values()) inMap += w;
    if (r.outside > inMap) offMap++; else placed++;
  }
  for (const [v, d] of support.total) add(v, d);
  return { L, placed, offMap };
}

// Sparse cells the app needs: [ix, iz, k, logOdds * 10] for voxels with clear evidence, low levels
// only. Clear air is everywhere a camera looks, so only well-established clear cells are sent.
export function cellsOut(L, { cloudMin = 0.6, clearMin = 1.5, max = 6000 } = {}) {
  const out = [];
  for (const [v, l] of L) {
    if (l > 0 ? l < cloudMin : -l < clearMin) continue;
    const { ix, iz, k } = voxelCoords(v);
    if (levelHeightKm(k) > MAP_TOP_KM) continue;
    out.push([ix, iz, k, Math.round(l * 10)]);
  }
  if (out.length > max) { out.sort((a, b) => Math.abs(b[3]) - Math.abs(a[3])); out.length = max; } // strongest evidence first
  return out;
}

// Prior from a built volume (uncorrected forecast).
export const volumePrior = (vol) => (x, z, h) => sampleVolume(vol, x, z, h);
