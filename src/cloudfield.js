// Turns the coarse NWP columns (relative humidity on pressure levels + low/mid/high cloud cover)
// into a 3D cloud-fraction volume over the island, with a simple terrain (orographic) correction.
// Pure functions, no DOM / WebGL: also usable from Node for testing.
import {
  BOUNDS, GRID_NX, GRID_NY, LEVELS, H_TOP, HALF_X, HALF_Z, lonLatToWorld,
} from './config.js';

export const VOL = { nx: 96, nv: 48, nz: 80 }; // east, vertical, south
const V_EXP = 1.8; // vertical levels are denser near the ground
export const levelHeightKm = (k) => H_TOP * Math.pow((k + 0.5) / VOL.nv, V_EXP);
export const heightToT = (hKm) => Math.pow(Math.min(Math.max(hKm / H_TOP, 0), 1), 1 / V_EXP);

// Critical relative humidity (Sundqvist-type scheme): cloud starts forming in a grid box
// before the box mean reaches saturation. Lower threshold aloft.
function rhCrit(hKm) {
  if (hKm < 2) return 0.86;
  if (hKm < 6) return 0.86 - (0.14 * (hKm - 2)) / 4;
  return 0.66;
}
function sundqvist(rh, hKm) {
  const c = rhCrit(hKm);
  if (rh <= c) return 0;
  return 1 - Math.sqrt(Math.max(0, 1 - Math.min(rh, 1)) / (1 - c));
}
const GROUPS = [
  { key: 'cloud_cover_low', lo: 0, hi: 3, slab: [0.8, 1.6] },
  { key: 'cloud_cover_mid', lo: 3, hi: 8, slab: [4.0, 5.5] },
  { key: 'cloud_cover_high', lo: 8, hi: 99, slab: [9.0, 10.5] },
];

// One vertical profile of cloud fraction (length VOL.nv) for a point at hour index i.
// Returns { cf: Float32Array, rhLow, usedRH } where usedRH tells whether pressure-level
// humidity was available (otherwise fixed-height slabs are used).
export function columnProfile(point, i) {
  const h = point.h;
  const zs = [], rhs = [];
  for (const l of LEVELS) {
    const z = h[`geopotential_height_${l}hPa`]?.[i];
    const rh = h[`relative_humidity_${l}hPa`]?.[i];
    if (z != null && rh != null) { zs.push(z / 1000); rhs.push(rh / 100); }
  }
  const usedRH = zs.length >= 4;
  const cf = new Float32Array(VOL.nv);
  let rhLow = 0;
  if (usedRH) {
    for (let k = 0; k < VOL.nv; k++) {
      const z = levelHeightKm(k);
      let rh;
      if (z <= zs[0]) rh = rhs[0];
      else if (z >= zs[zs.length - 1]) rh = rhs[rhs.length - 1];
      else {
        let j = 1;
        while (zs[j] < z) j++;
        const f = (z - zs[j - 1]) / (zs[j] - zs[j - 1]);
        rh = rhs[j - 1] + f * (rhs[j] - rhs[j - 1]);
      }
      if (z < 2.5) rhLow = Math.max(rhLow, rh);
      cf[k] = sundqvist(rh, z);
    }
  }
  // Rescale each layer group so that its maximum matches the model's own low/mid/high cover:
  // the model's cloud scheme is the reference, RH only decides the vertical placement.
  for (const g of GROUPS) {
    const target = h[g.key]?.[i];
    if (target == null) continue;
    const c = target / 100;
    let m = 0;
    for (let k = 0; k < VOL.nv; k++) {
      const z = levelHeightKm(k);
      if (z >= g.lo && z < g.hi) m = Math.max(m, cf[k]);
    }
    for (let k = 0; k < VOL.nv; k++) {
      const z = levelHeightKm(k);
      if (z < g.lo || z >= g.hi) continue;
      if (m > 0.03) cf[k] = Math.min(1, (cf[k] * c) / m);
      else cf[k] = z >= g.slab[0] && z <= g.slab[1] ? c : 0; // no RH signal: fixed-height slab
    }
  }
  return { cf, rhLow, usedRH };
}

function windUV(point, i, level) {
  const s = point.h[`wind_speed_${level}`]?.[i];
  const d = point.h[`wind_direction_${level}`]?.[i];
  if (s == null || d == null) return null;
  const r = (d * Math.PI) / 180;
  return [-s * Math.sin(r), -s * Math.cos(r)]; // u east, v north (m/s)
}
export function lowLevelWind(point, i) {
  return windUV(point, i, '925hPa') || windUV(point, i, '850hPa') || windUV(point, i, '10m') || [0, 0];
}

// Terrain sampled on the volume's horizontal grid: height (km) and smoothed slope.
export function terrainGrid(heightAt) {
  const { nx, nz } = VOL;
  const hgt = new Float32Array(nx * nz);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const wx = -HALF_X + ((x + 0.5) / nx) * 2 * HALF_X;
    const wz = -HALF_Z + ((z + 0.5) / nz) * 2 * HALF_Z;
    hgt[z * nx + x] = heightAt(wx, wz);
  }
  // smooth (2 passes of 3x3 box) so slopes represent the ~3 km scale flow actually feels
  let s = hgt;
  for (let p = 0; p < 2; p++) {
    const o = new Float32Array(nx * nz);
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      let a = 0, n = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, zz = z + dz;
        if (xx < 0 || zz < 0 || xx >= nx || zz >= nz) continue;
        a += s[zz * nx + xx]; n++;
      }
      o[z * nx + x] = a / n;
    }
    s = o;
  }
  const dx = (2 * HALF_X) / nx, dz = (2 * HALF_Z) / nz;
  const sx = new Float32Array(nx * nz), sn = new Float32Array(nx * nz);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const xm = Math.max(x - 1, 0), xp = Math.min(x + 1, nx - 1);
    const zm = Math.max(z - 1, 0), zp = Math.min(z + 1, nz - 1);
    sx[z * nx + x] = (s[z * nx + xp] - s[z * nx + xm]) / ((xp - xm) * dx); // d h / d east
    sn[z * nx + x] = -(s[zp * nx + x] - s[zm * nx + x]) / ((zp - zm) * dz); // d h / d north
  }
  return { hgt, smooth: s, sx, sn };
}

// Build the cloud-fraction volume (Uint8, 0..255) for hour index i.
// Layout: index = x + k * nx + z * nx * nv  (x east, k vertical level, z south).
export function buildVolume(data, i, terrain, opts = {}) {
  const { nx, nv, nz } = VOL;
  const orographic = opts.orographic !== false;
  const np = GRID_NX * GRID_NY;
  const cols = [], winds = [], rhLow = new Float32Array(np);
  let usedRH = 0;
  for (let p = 0; p < np; p++) {
    const c = columnProfile(data.points[p], i);
    cols.push(c.cf); rhLow[p] = c.rhLow; if (c.usedRH) usedRH++;
    winds.push(lowLevelWind(data.points[p], i));
  }
  const out = new Uint8Array(nx * nv * nz);
  const hk = Array.from({ length: nv }, (_, k) => levelHeightKm(k));
  for (let z = 0; z < nz; z++) {
    const gy = (1 - (z + 0.5) / nz) * (GRID_NY - 1); // north at z = 0
    const j0 = Math.min(Math.floor(gy), GRID_NY - 2), fy = gy - j0;
    for (let x = 0; x < nx; x++) {
      const gx = ((x + 0.5) / nx) * (GRID_NX - 1);
      const i0 = Math.min(Math.floor(gx), GRID_NX - 2), fx = gx - i0;
      const a = j0 * GRID_NX + i0, b = a + 1, c = a + GRID_NX, d = c + 1;
      const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
      const ti = z * nx + x;
      const ground = terrain.hgt[ti];
      let lift = 0, moist = 0;
      if (orographic) {
        const u = winds[a][0] * wa + winds[b][0] * wb + winds[c][0] * wc + winds[d][0] * wd;
        const v = winds[a][1] * wa + winds[b][1] * wb + winds[c][1] * wc + winds[d][1] * wd;
        lift = Math.tanh((u * terrain.sx[ti] + v * terrain.sn[ti]) / 0.6); // forced vertical motion, ~m/s
        const rl = rhLow[a] * wa + rhLow[b] * wb + rhLow[c] * wc + rhLow[d] * wd;
        moist = Math.min(Math.max((rl - 0.68) / 0.25, 0), 1);
      }
      for (let k = 0; k < nv; k++) {
        const h = hk[k];
        if (h < ground) continue;
        let cf = cols[a][k] * wa + cols[b][k] * wb + cols[c][k] * wc + cols[d][k] * wd;
        if (orographic && h < 2.6) {
          const agl = h - terrain.smooth[ti];
          const near = Math.min(Math.max(1 - agl / 1.0, 0), 1); // effect fades 1 km above the slope
          if (lift > 0) {
            // windward lifting: cap cloud forms on the slope above ~450 m if the low levels are humid
            const lcl = Math.min(Math.max((h - 0.45) / 0.3, 0), 1);
            cf = Math.min(1, cf + 0.75 * lift * moist * near * lcl);
          } else {
            cf *= 1 + 0.8 * lift * near; // lee-side descent dries and clears
          }
        }
        out[x + k * nx + z * nx * nv] = Math.round(cf * 255);
      }
    }
  }
  return { data: out, usedRH, columns: np };
}

// Cloud fraction 0..1 at a world position (km) and height (km).
export function sampleVolume(vol, wx, wz, hKm) {
  const { nx, nv, nz } = VOL;
  const fx = (wx + HALF_X) / (2 * HALF_X), fz = (wz + HALF_Z) / (2 * HALF_Z);
  if (fx < 0 || fx >= 1 || fz < 0 || fz >= 1 || hKm < 0 || hKm >= H_TOP) return 0;
  const x = Math.floor(fx * nx), z = Math.floor(fz * nz);
  const kf = heightToT(hKm) * nv - 0.5;
  const k0 = Math.min(Math.max(Math.floor(kf), 0), nv - 1), k1 = Math.min(k0 + 1, nv - 1);
  const f = Math.min(Math.max(kf - k0, 0), 1);
  const base = x + z * nx * nv;
  return (vol[base + k0 * nx] * (1 - f) + vol[base + k1 * nx] * f) / 255;
}

export function gridPointWorld(p) {
  const i = p % GRID_NX, j = Math.floor(p / GRID_NX);
  return lonLatToWorld(
    BOUNDS.west + ((BOUNDS.east - BOUNDS.west) * i) / (GRID_NX - 1),
    BOUNDS.south + ((BOUNDS.north - BOUNDS.south) * j) / (GRID_NY - 1),
  );
}
