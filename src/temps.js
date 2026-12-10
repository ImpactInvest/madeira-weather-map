// Air temperature at a place on the island, for the temperatures on the sunset spots.
// No DOM here, so it can be unit tested (test/temps.test.mjs).
//
// The forecast gives the 2 m temperature at each grid point, at that point's own (smoothed) ground
// height, and a temperature profile on pressure levels. A spot high on the mountains is colder than
// the grid point next to it, but not always by the textbook 6.5 °C per km: under the trade-wind
// inversion the peaks are often warmer than that. So the 2 m value is moved to the spot's height
// along the forecast's own profile, and only where the profile is missing along the standard lapse rate.
import { GRID_NX, GRID_NY, BOUNDS, LEVELS } from './config.js';

const LAPSE = 6.5; // °C per km, the standard atmosphere

// temperature (°C) of the profile at height z (m) for hour i, or null when the profile is missing
function profileAt(h, i, z) {
  const pts = [];
  for (const l of LEVELS) {
    const zz = h[`geopotential_height_${l}hPa`]?.[i], t = h[`temperature_${l}hPa`]?.[i];
    if (Number.isFinite(zz) && Number.isFinite(t)) pts.push([zz, t]);
  }
  if (pts.length < 2) return null;
  pts.sort((a, b) => a[0] - b[0]);
  // below the lowest level (1000 hPa can sit above a low ground point) continue at the standard rate
  if (z <= pts[0][0]) return pts[0][1] + ((pts[0][0] - z) * LAPSE) / 1000;
  for (let k = 1; k < pts.length; k++) {
    if (z <= pts[k][0]) {
      const [z0, t0] = pts[k - 1], [z1, t1] = pts[k];
      return t0 + ((t1 - t0) * (z - z0)) / (z1 - z0);
    }
  }
  return pts[pts.length - 1][1];
}

// temperature (°C) at height zM (m) above one grid point, hour i, or null without a 2 m value
function pointTemp(p, i, zM) {
  const t2 = p.h.temperature_2m?.[i];
  if (!Number.isFinite(t2)) return null;
  const z0 = (p.elev || 0) + 2;
  const a = profileAt(p.h, i, z0), b = profileAt(p.h, i, zM);
  return a != null && b != null ? t2 + (b - a) : t2 - ((zM - z0) * LAPSE) / 1000;
}

// temperature (°C) at lon, lat and height zM (m) for forecast hour i0 blended with i0 + 1 by mix,
// spread between the four grid points around the place; null when the forecast has no temperature
export function tempAt(data, i0, mix, lon, lat, zM) {
  const gx = Math.min(Math.max(((lon - BOUNDS.west) / (BOUNDS.east - BOUNDS.west)) * (GRID_NX - 1), 0), GRID_NX - 1.0001);
  const gy = Math.min(Math.max(((lat - BOUNDS.south) / (BOUNDS.north - BOUNDS.south)) * (GRID_NY - 1), 0), GRID_NY - 1.0001);
  const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j;
  const i1 = Math.min(i0 + 1, data.times.length - 1);
  let sum = 0, wsum = 0;
  for (const [di, dj, w] of [[0, 0, (1 - fx) * (1 - fy)], [1, 0, fx * (1 - fy)], [0, 1, (1 - fx) * fy], [1, 1, fx * fy]]) {
    if (w <= 0) continue;
    const p = data.points[(j + dj) * GRID_NX + i + di];
    if (!p) continue;
    const a = pointTemp(p, i0, zM), b = pointTemp(p, i1, zM);
    if (a == null || b == null) continue;
    sum += w * (a * (1 - mix) + b * mix); wsum += w;
  }
  return wsum > 0.25 ? sum / wsum : null;
}

// how a temperature is written on the map: whole degrees, a true minus sign
export const fmtTemp = (t) => (t == null ? '' : `${Math.round(t) === 0 ? 0 : Math.round(t)}°`.replace('-', '−'));
