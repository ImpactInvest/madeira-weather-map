// Turns the coarse NWP columns into a 3D cloud-fraction volume over the island.
// Pure functions, no DOM / WebGL: used by the browser and by the server pipeline.
//
// Physics, with sources (details in docs/METHOD.md):
//  - cloud fraction from relative humidity: Sundqvist-type critical-RH scheme
//  - low-cloud top = trade-wind inversion base, diagnosed as the layer of strongest
//    potential-temperature increase (Wood & Bretherton 2004; Carrillo et al. 2016)
//  - cloud base of a well-mixed marine layer = lifting condensation level of surface air (Bolton 1980)
//  - flow over vs around the island: Froude number Fr = U / (N h) and dividing-streamline
//    height Hc = h (1 - Fr) (Sheppard 1956; Smith 1989)
//  - lifted air moistens by ~40 % RH per km (dew-point spread closes ~8 K/km; Lawrence 2005)
import {
  BOUNDS, GRID_NX, GRID_NY, LEVELS, H_TOP, HALF_X, HALF_Z, lonLatToWorld,
} from './config.js';

export const VOL = { nx: 96, nv: 48, nz: 80 }; // east, vertical, south
const V_EXP = 1.8; // vertical levels are denser near the ground
export const levelHeightKm = (k) => H_TOP * Math.pow((k + 0.5) / VOL.nv, V_EXP);
export const heightToT = (hKm) => Math.pow(Math.min(Math.max(hKm / H_TOP, 0), 1), 1 / V_EXP);
const HK = Array.from({ length: VOL.nv }, (_, k) => levelHeightKm(k));
const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function rhCrit(hKm) {
  if (hKm < 2) return 0.86;
  if (hKm < 6) return 0.86 - (0.14 * (hKm - 2)) / 4;
  return 0.66;
}
export function sundqvist(rh, hKm) {
  const c = rhCrit(hKm);
  if (rh <= c) return 0;
  return 1 - Math.sqrt(Math.max(0, 1 - Math.min(rh, 1)) / (1 - c));
}
const GROUPS = [
  { key: 'cloud_cover_low', lo: 0, hi: 3, slab: [0.8, 1.6] },
  { key: 'cloud_cover_mid', lo: 3, hi: 8, slab: [4.0, 5.5] },
  { key: 'cloud_cover_high', lo: 8, hi: 99, slab: [9.0, 10.5] },
];
const groupOf = (z) => (z < 3 ? 0 : z < 8 ? 1 : 2);

// Lifting condensation level above the surface, km (Bolton 1980, eq. 15 + dry adiabat).
export function lclAglKm(tC, tdC) {
  if (tC == null || tdC == null) return null;
  const T = tC + 273.15, Td = Math.min(tdC, tC) + 273.15;
  const tl = 1 / (1 / (Td - 56) + Math.log(T / Td) / 800) + 56;
  return Math.max(0, (T - tl) / 9.76);
}

function interp(zs, vs, z) {
  if (z <= zs[0]) return vs[0];
  const n = zs.length - 1;
  if (z >= zs[n]) return vs[n];
  let j = 1;
  while (zs[j] < z) j++;
  return vs[j - 1] + ((z - zs[j - 1]) / (zs[j] - zs[j - 1])) * (vs[j] - vs[j - 1]);
}

// Everything the cloud model needs to know about one forecast column at hour i.
export function columnState(point, i) {
  const h = point.h;
  const zs = [], rhs = [], th = [], zt = [];
  for (const l of LEVELS) {
    const z = h[`geopotential_height_${l}hPa`]?.[i];
    const rh = h[`relative_humidity_${l}hPa`]?.[i];
    const t = h[`temperature_${l}hPa`]?.[i];
    if (z != null && rh != null) { zs.push(z / 1000); rhs.push(rh / 100); }
    if (z != null && t != null) { zt.push(z / 1000); th.push((t + 273.15) * Math.pow(1000 / l, 0.2857)); }
  }
  const usedRH = zs.length >= 4;
  const rh = new Float32Array(VOL.nv), bg = new Float32Array(VOL.nv), scale = [1, 1, 1];
  let rhLow = 0;

  // --- trade-wind inversion: layer with the strongest potential-temperature increase, 0.4-3.5 km
  let zi = null, nBV = 0.011, invStrength = 0;
  if (th.length >= 4) {
    let best = 0;
    for (let j = 1; j < th.length; j++) {
      const mid = (zt[j] + zt[j - 1]) / 2;
      if (mid < 0.4 || mid > 3.5) continue;
      const g = (th[j] - th[j - 1]) / (zt[j] - zt[j - 1]); // K per km
      if (g > best) {
        best = g;
        // place the base inside the layer where humidity starts to fall off
        const a = usedRH ? interp(zs, rhs, zt[j - 1]) : 1, b = usedRH ? interp(zs, rhs, zt[j]) : 0;
        const f = a > b ? clamp((a - 0.8) / (a - b), 0, 1) : 0.5;
        zi = zt[j - 1] + f * (zt[j] - zt[j - 1]);
      }
    }
    invStrength = best;
    if (best < 5.5) zi = null; // no real inversion (well-mixed or frontal air)
    // stability of the layer the flow has to climb through (surface to ~2 km)
    const t0 = interp(zt, th, 0.15), t1 = interp(zt, th, 2.0);
    nBV = Math.sqrt(Math.max(1e-6, (9.81 / ((t0 + t1) / 2)) * ((t1 - t0) / 1850)));
  }
  // --- cloud base of the marine layer
  const lclAgl = lclAglKm(h.temperature_2m?.[i], h.dew_point_2m?.[i]);
  let lcl = lclAgl == null ? null : (point.elev || 0) / 1000 + lclAgl;
  // no surface temperature: dew-point spread ~ (100 - RH) / 5 K (Lawrence 2005), base ~ 125 m per K (Espy)
  if (lcl == null && usedRH) lcl = zs[0] + 2.5 * (1 - rhs[0]);

  if (usedRH) {
    for (let k = 0; k < VOL.nv; k++) {
      rh[k] = interp(zs, rhs, HK[k]);
      if (HK[k] < 2.5) rhLow = Math.max(rhLow, rh[k]);
      bg[k] = sundqvist(rh[k], HK[k]);
    }
    // low cloud lives between the LCL and the inversion base
    if (zi != null) for (let k = 0; k < VOL.nv; k++) if (HK[k] < 3) bg[k] *= 1 - smooth(zi - 0.05, zi + 0.25, HK[k]);
    if (lcl != null && (zi == null || lcl < zi - 0.1)) for (let k = 0; k < VOL.nv; k++) if (HK[k] < 3) bg[k] *= smooth(lcl - 0.2, lcl + 0.05, HK[k]);
  }
  // Rescale each band so its peak matches the model's own low / mid / high cover:
  // the model's cloud scheme decides how much, the profile decides at what height.
  for (let g = 0; g < 3; g++) {
    const G = GROUPS[g], target = h[G.key]?.[i];
    if (target == null) continue;
    const c = target / 100;
    let m = 0;
    for (let k = 0; k < VOL.nv; k++) if (groupOf(HK[k]) === g) m = Math.max(m, bg[k]);
    let slab = G.slab;
    if (g === 0 && zi != null) slab = [Math.max(lcl != null && lcl < zi - 0.15 ? lcl : zi - 0.5, 0.15), zi];
    for (let k = 0; k < VOL.nv; k++) {
      if (groupOf(HK[k]) !== g) continue;
      if (m > 0.03) bg[k] = Math.min(1, (bg[k] * c) / m);
      else bg[k] = HK[k] >= slab[0] && HK[k] <= slab[1] ? c : 0; // no humidity signal: place by inversion / fixed height
    }
    scale[g] = m > 0.03 ? Math.min(c / m, 3) : 1;
  }
  // cloud base / top of the low deck as the model sees it (km AMSL), for verification
  let base = null, top = null;
  for (let k = 0; k < VOL.nv && HK[k] < 3; k++) if (bg[k] > 0.12) { if (base == null) base = HK[k]; top = HK[k]; }
  return { rh, bg, scale, rhLow, usedRH, zi, lcl, nBV, invStrength, base, top };
}
// Backwards-compatible helper: background cloud-fraction profile only.
export function columnProfile(point, i) {
  const s = columnState(point, i);
  return { cf: s.bg, rhLow: s.rhLow, usedRH: s.usedRH };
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
// Domain-mean wind at the heights clouds travel at: [[u, v] m/s] for ~0.75, 1.5, 3, 5.5 km.
export const WIND_HEIGHTS_KM = [0.75, 1.5, 3.0, 5.5];
export function steeringWinds(data, i) {
  const lv = ['925hPa', '850hPa', '700hPa', '500hPa'];
  return lv.map((l) => {
    let u = 0, v = 0, n = 0;
    for (let p = 0; p < GRID_NX * GRID_NY; p++) {
      const w = windUV(data.points[p], i, l);
      if (w) { u += w[0]; v += w[1]; n++; }
    }
    return n ? [u / n, v / n] : [0, 0];
  });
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
  // smooth (2 passes of 3x3 box) so slopes represent the ~3 km scale the flow actually feels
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
  let peak = 0;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const xm = Math.max(x - 1, 0), xp = Math.min(x + 1, nx - 1);
    const zm = Math.max(z - 1, 0), zp = Math.min(z + 1, nz - 1);
    sx[z * nx + x] = (s[z * nx + xp] - s[z * nx + xm]) / ((xp - xm) * dx); // d h / d east
    sn[z * nx + x] = -(s[zp * nx + x] - s[zm * nx + x]) / ((zp - zm) * dz); // d h / d north
    peak = Math.max(peak, s[z * nx + x]);
  }
  return { hgt, smooth: s, sx, sn, peak };
}

// Build the cloud volume for hour index i.
// Two channels per voxel (Uint8, 0..255): [background cloud that travels with the wind,
// final cloud including the stationary terrain-forced part].
// Layout: index = 2 * (x + k * nx + z * nx * nv)  (x east, k vertical level, z south).
// opts: { orographic: bool, baseShiftKm: number (observed minus model cloud base),
//         obs: { cells: [[ix, iz, k, logOdds*10]], weight: 0..1 } (webcam cloud map, see cloudmap.js) }
export function buildVolume(data, i, terrain, opts = {}) {
  const { nx, nv, nz } = VOL;
  const orographic = opts.orographic !== false;
  const shift = opts.baseShiftKm || 0;
  const np = GRID_NX * GRID_NY;
  const cols = [], winds = [];
  let usedRH = 0, ziSum = 0, ziN = 0, nSum = 0, uSum = 0, lclSum = 0, lclN = 0;
  for (let p = 0; p < np; p++) {
    const c = columnState(data.points[p], i);
    if (shift) { // move the low deck up or down to where observations put it
      const b = new Float32Array(nv), r = new Float32Array(nv);
      for (let k = 0; k < nv; k++) {
        const src = HK[k] < 3 ? HK[k] - shift * (1 - smooth(2.2, 3, HK[k])) : HK[k];
        b[k] = HK[k] < 3 && src < 0.02 ? 0 : interp(HK, c.bg, src);
        r[k] = interp(HK, c.rh, src);
      }
      c.bg = b; c.rh = r;
      if (c.zi != null) c.zi += shift;
    }
    cols.push(c);
    if (c.usedRH) usedRH++;
    if (c.zi != null) { ziSum += c.zi; ziN++; }
    if (c.lcl != null) { lclSum += c.lcl; lclN++; }
    nSum += c.nBV;
    const w = lowLevelWind(data.points[p], i);
    winds.push(w); uSum += Math.hypot(w[0], w[1]);
  }
  // Island-scale flow regime
  const U = uSum / np, N = nSum / np, peak = Math.max(terrain.peak, 0.3);
  const Fr = U / (N * peak * 1000);
  const Hc = peak * Math.max(0, 1 - Fr); // air below this goes around the island, not over it
  const ziMean = ziN ? ziSum / ziN : null;

  const out = new Uint8Array(nx * nv * nz * 2);
  for (let z = 0; z < nz; z++) {
    const gy = (1 - (z + 0.5) / nz) * (GRID_NY - 1); // north at z = 0
    const j0 = Math.min(Math.floor(gy), GRID_NY - 2), fy = gy - j0;
    for (let x = 0; x < nx; x++) {
      const gx = ((x + 0.5) / nx) * (GRID_NX - 1);
      const i0 = Math.min(Math.floor(gx), GRID_NX - 2), fx = gx - i0;
      const a = j0 * GRID_NX + i0, b = a + 1, c = a + GRID_NX, d = c + 1;
      const wa = (1 - fx) * (1 - fy), wb = fx * (1 - fy), wc = (1 - fx) * fy, wd = fx * fy;
      const A = cols[a], B = cols[b], C = cols[c], D = cols[d];
      const ti = z * nx + x;
      const ground = terrain.hgt[ti], hs = terrain.smooth[ti];
      let lift = 0;
      if (orographic && hs > 0.03) {
        const u = winds[a][0] * wa + winds[b][0] * wb + winds[c][0] * wc + winds[d][0] * wd;
        const v = winds[a][1] * wa + winds[b][1] * wb + winds[c][1] * wc + winds[d][1] * wd;
        const w = u * terrain.sx[ti] + v * terrain.sn[ti]; // forced vertical velocity at the surface, m/s
        // vertical displacement of the streamline here (km): air that clears the dividing
        // streamline rides over the terrain; up-slope flow adds lift, down-slope flow sinks.
        lift = Math.max(0, hs - Hc) * 0.6 + clamp(w, -3, 3) * 0.25 * clamp(Fr, 0.25, 1);
      }
      for (let k = 0; k < nv; k++) {
        const h = HK[k];
        const bgv = A.bg[k] * wa + B.bg[k] * wb + C.bg[k] * wc + D.bg[k] * wd;
        const o = 2 * (x + k * nx + z * nx * nv);
        out[o] = Math.round(bgv * 255); // travelling cloud is kept even "inside" terrain so advection has no holes
        if (h < ground) continue;
        let cf = bgv;
        if (lift !== 0 && h < 4) {
          let dl = lift * Math.exp(-Math.max(0, h - hs) / 1.2);
          if (ziMean != null && h > ziMean) dl *= 0.25; // the inversion is a lid
          const src = h - dl; // height this air came from
          const kf = clamp(heightToT(Math.max(src, 0.01)) * nv - 0.5, 0, nv - 1.001), k0 = Math.floor(kf), f = kf - k0;
          const rhAt = (S) => S.rh[k0] * (1 - f) + S.rh[k0 + 1] * f;
          const rh0 = A.rh[k] * wa + B.rh[k] * wb + C.rh[k] * wc + D.rh[k] * wd;
          const rh1 = rhAt(A) * wa + rhAt(B) * wb + rhAt(C) * wc + rhAt(D) * wd + 0.4 * dl; // +40 % RH per km lifted
          if (dl > 0) {
            // rising air forms cloud only once it reaches saturation, i.e. above its own condensation level
            cf = Math.max(bgv, smooth(0.94, 1.03, rh1));
          } else {
            // sinking air warms and dries: thin whatever cloud the forecast had here
            const s0 = sundqvist(rh0, h);
            cf = s0 > 0.01 ? bgv * clamp(sundqvist(rh1, h) / s0, 0, 1) : bgv * smooth(-0.6, 0, dl);
          }
        }
        out[o + 1] = Math.round(cf * 255);
      }
    }
  }
  if (opts.obs?.cells?.length && opts.obs.weight > 0) applyObservations(out, opts.obs, terrain);
  return {
    data: out, usedRH, columns: np,
    diag: { U, N, Fr, Hc, peak, inversionKm: ziMean, inversionColumns: ziN, lclKm: lclN ? lclSum / lclN : null },
  };
}

// Nudge the final cloud channel towards what the webcams saw. Each cell carries log-odds from the
// cloud map; the nudge grows with how sure that evidence is and with opts.obs.weight (which the
// caller fades with time since the observation). Only the final channel changes: the correction
// stays where it was observed instead of drifting with the forecast wind, and fades out instead.
function applyObservations(out, obs, terrain) {
  const { nx, nv } = VOL;
  for (const [ix, iz, k, l10] of obs.cells) {
    if (ix < 0 || iz < 0 || ix >= nx || iz >= VOL.nz || k < 0 || k >= nv) continue;
    if (HK[k] < terrain.hgt[iz * nx + ix]) continue;
    const l = l10 / 10, p = 1 / (1 + Math.exp(-l));
    const a = Math.min(1, Math.abs(l) / 3) * 0.85 * obs.weight;
    const o = 2 * (ix + k * nx + iz * nx * nv) + 1;
    const cf = out[o] / 255;
    out[o] = Math.round((cf + a * (p - cf)) * 255);
  }
}

// Final cloud fraction 0..1 at a world position (km) and height (km).
export function sampleVolume(vol, wx, wz, hKm) {
  const { nx, nv, nz } = VOL;
  const fx = (wx + HALF_X) / (2 * HALF_X), fz = (wz + HALF_Z) / (2 * HALF_Z);
  if (fx < 0 || fx >= 1 || fz < 0 || fz >= 1 || hKm < 0 || hKm >= H_TOP) return 0;
  const x = Math.floor(fx * nx), z = Math.floor(fz * nz);
  const kf = heightToT(hKm) * nv - 0.5;
  const k0 = clamp(Math.floor(kf), 0, nv - 1), k1 = Math.min(k0 + 1, nv - 1);
  const f = clamp(kf - k0, 0, 1);
  const base = x + z * nx * nv;
  return (vol[2 * (base + k0 * nx) + 1] * (1 - f) + vol[2 * (base + k1 * nx) + 1] * f) / 255;
}

// Lowest and highest cloud (km AMSL) in the low deck above a world position, or null.
export function deckAt(vol, wx, wz, minCf = 0.25) {
  let base = null, top = null;
  for (let h = 0.05; h < 3; h += 0.05) if (sampleVolume(vol, wx, wz, h) >= minCf) { if (base == null) base = h; top = h; }
  return base == null ? null : { base, top };
}

export function gridPointWorld(p) {
  const i = p % GRID_NX, j = Math.floor(p / GRID_NX);
  return lonLatToWorld(
    BOUNDS.west + ((BOUNDS.east - BOUNDS.west) * i) / (GRID_NX - 1),
    BOUNDS.south + ((BOUNDS.north - BOUNDS.south) * j) / (GRID_NY - 1),
  );
}
