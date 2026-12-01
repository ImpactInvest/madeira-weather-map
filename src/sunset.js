// Sunset quality score per viewpoint: can you see the sun go down, and is there a good sky?
// A transparent heuristic, not a trained model — see docs/METHOD.md.
import { ISLAND, FAR_POINTS, GRID_NX, GRID_NY, lonLatToWorld } from './config.js';
import { sunPosition, sunVector } from './sun.js';
import { sampleVolume, columnProfile, levelHeightKm, VOL } from './cloudfield.js';

const EARTH_R = 6371;
const K_EXT = 1.5; // optical depth per km of fully cloudy path

// ctx: { data, volumeAt(hourIndex) -> Uint8Array, heightAt(wx, wz) -> km }
export function scoreSpot(spot, tSunset, ctx) {
  const { data } = ctx;
  const { x, z } = lonLatToWorld(spot.lon, spot.lat);
  const elev = Math.max(ctx.heightAt(x, z), (spot.elevation_m || 0) / 1000) + 0.003;
  const offsets = [-35, -18, -4]; // minutes before sea-level sunset
  let direct = 0, inCloud = 0, blockedBy = null, n = 0;
  const hi = hourIndex(data, tSunset);
  if (hi < 0) return null;
  const vol = ctx.volumeAt(hi);
  for (const off of offsets) {
    const t = tSunset + off * 60000;
    const pos = sunPosition(t, spot.lat, spot.lon);
    const alt = Math.max(pos.altitude, 0.3);
    const [dx, , dz] = sunVector({ azimuth: pos.azimuth, altitude: 0 });
    const tanA = Math.tan((alt * Math.PI) / 180);
    let tau = 0, blocked = false;
    for (let d = 0.4; d < 260 && !blocked && tau < 6; d += d < 30 ? 0.5 : 4) {
      const step = d < 30 ? 0.5 : 4;
      const h = elev + d * tanA + (d * d) / (2 * EARTH_R); // ray height incl. earth curvature
      const wx = x + dx * d, wz = z + dz * d;
      if (d < 60 && ctx.heightAt(wx, wz) > h) { blocked = true; break; }
      let cf = sampleVolume(vol, wx, wz, h);
      if (cf === 0 && d > 40) cf = farField(data, hi, pos.azimuth, d, h);
      tau += cf * K_EXT * step * (h < 2.5 ? 1 : h > 8 ? 0.16 : 1 - (0.84 * (h - 2.5)) / 5.5); // cirrus barely dims the sun
      if (h > 12) break;
    }
    if (blocked) blockedBy = 'terrain';
    direct += blocked ? 0 : Math.exp(-tau);
    inCloud += sampleVolume(vol, x, z, elev + 0.02);
    n++;
  }
  direct /= n; inCloud /= n;
  // "Canvas": mid / high cloud over the island that the low sun lights from below. 25-70 % is ideal.
  const c = islandCover(data, hi);
  const canvasCover = Math.min(1, c.mid * 0.6 + c.high * 0.8);
  const canvas = canvasCover < 0.25 ? 0.35 + (canvasCover / 0.25) * 0.65 : canvasCover < 0.7 ? 1 : Math.max(0.2, 1 - (canvasCover - 0.7) / 0.3);
  // Sea of clouds: standing above a low deck.
  const deckBelow = seaOfClouds(vol, x, z, elev);
  let score = 100 * (0.7 * direct + 0.3 * direct * canvas) + 18 * deckBelow * direct;
  score *= 1 - 0.85 * Math.min(1, inCloud * 1.5);
  score = Math.max(0, Math.min(100, score));
  const why = [];
  if (inCloud > 0.35) why.push('you would be inside cloud');
  else if (blockedBy) why.push('sun sets behind terrain');
  else if (direct < 0.25) why.push('cloud bank in front of the sun');
  else if (direct > 0.7) why.push('clear line to the sun');
  else why.push('sun partly veiled');
  if (deckBelow > 0.4 && inCloud < 0.35) why.push('above a sea of clouds');
  if (canvasCover >= 0.25 && canvasCover < 0.7 && direct > 0.4) why.push('high cloud to catch colour');
  return { score: Math.round(score), direct, inCloud, deckBelow, why: why.join(', ') };
}

export function hourIndex(data, t) {
  const i = Math.round((t - data.times[0]) / 3600000);
  return i >= 0 && i < data.times.length ? i : -1;
}

function islandCover(data, i) {
  let mid = 0, high = 0, n = 0;
  for (let p = 0; p < GRID_NX * GRID_NY; p++) {
    const h = data.points[p].h;
    mid += (h.cloud_cover_mid?.[i] ?? 0) / 100; high += (h.cloud_cover_high?.[i] ?? 0) / 100; n++;
  }
  return { mid: mid / n, high: high / n };
}

function seaOfClouds(vol, x, z, elev) {
  if (elev < 0.9) return 0;
  let s = 0, n = 0;
  for (let a = 0; a < 8; a++) {
    const wx = x + Math.cos(a * 0.785) * 9, wz = z + Math.sin(a * 0.785) * 9;
    let m = 0;
    for (let h = 0.4; h < elev - 0.15; h += 0.15) m = Math.max(m, sampleVolume(vol, wx, wz, h));
    s += m; n++;
  }
  return s / n;
}

// Cloud fraction out at sea beyond the 3D domain, from the far-field columns.
const farCache = new WeakMap();
function farField(data, i, azimuth, dist, hKm) {
  let best = -1, bestD = 1e9;
  FAR_POINTS.forEach(([b, d], k) => {
    const s = Math.abs(((b - azimuth + 540) % 360) - 180) * 2 + Math.abs(d - dist) * 0.5;
    if (s < bestD) { bestD = s; best = k; }
  });
  let m = farCache.get(data);
  if (!m) farCache.set(data, (m = new Map()));
  const key = i * 100 + best;
  let prof = m.get(key);
  if (!prof) m.set(key, (prof = columnProfile(data.points[GRID_NX * GRID_NY + best], i).cf));
  for (let k = 0; k < VOL.nv; k++) if (levelHeightKm(k) >= hKm) return prof[k];
  return 0;
}
export { ISLAND };
