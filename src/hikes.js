// How hard each walking route is, and what the day's weather does to it.
// No DOM: shared by the app and its unit tests (test/hikes.test.mjs).
import { BOUNDS, GRID_NX, GRID_NY, LEVELS, TIMEZONE } from './config.js';

// The official grade from each route's page on visitmadeira.com (the regional tourism board,
// which publishes IFCN's route data): Fácil, Médio or Difícil. Read December 2026.
// Where the page gives none, `likely` marks our own reading of its length, time and ground.
const E = 'easy', M = 'medium', H = 'hard';
const MADEIRA = {
  'PR 1': M, 'PR 1.1': M, 'PR 1.2': M, 'PR 1.3': M, 'PR 2': M, 'PR 3': E, 'PR 3.1': M, 'PR 4': E, 'PR 5': M,
  'PR 6': M, 'PR 6.1': E, 'PR 6.2': E, 'PR 6.3': E, 'PR 6.8': E /* "um caminho para todos": built for everyone */,
  'PR 7': M, 'PR 8': M, 'PR 9': M, 'PR 10': M, 'PR 11': E, 'PR 12': M, 'PR 13': M, 'PR 14': M, 'PR 15': M,
  'PR 16': M, 'PR 17': H, 'PR 18': M, 'PR 19': M, 'PR 20': E, 'PR 21': M, 'PR 22': E,
};
const MADEIRA_LIKELY = { // no grade published: 5 km gentle levada; short steep descents; short flat paths; a long levada
  'PR 6.4': E, 'PR 6.6': M, 'PR 6.7': M, 'PR 13.1': E, 'PR 23': E, 'PR 27': E, 'PR 28': M,
};
const PORTO_SANTO = { 'PR 1': M, 'PR 2': E, 'PR 3': M };

export const GRADE_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export function gradeOf(trail) {
  const ps = trail.island === 'Porto Santo';
  const g = ps ? PORTO_SANTO[trail.code] : MADEIRA[trail.code];
  if (g) return { grade: g, likely: false };
  const l = ps ? null : MADEIRA_LIKELY[trail.code];
  return l ? { grade: l, likely: true } : null;
}

// ---------- the day's weather along a route
const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourOf = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', hourCycle: 'h23' });
export const dayOf = (t) => dayKey.format(t); // the date on Madeira, e.g. 2026-12-09
const weekday = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'long' });

// the four grid columns around a point and their weights
function around(lon, lat) {
  const fx = Math.min(Math.max(((lon - BOUNDS.west) / (BOUNDS.east - BOUNDS.west)) * (GRID_NX - 1), 0), GRID_NX - 1.001);
  const fy = Math.min(Math.max(((lat - BOUNDS.south) / (BOUNDS.north - BOUNDS.south)) * (GRID_NY - 1), 0), GRID_NY - 1.001);
  const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
  return [[j * GRID_NX + i, (1 - u) * (1 - v)], [j * GRID_NX + i + 1, u * (1 - v)], [(j + 1) * GRID_NX + i, (1 - u) * v], [(j + 1) * GRID_NX + i + 1, u * v]];
}
const mix = (d, cols, name, k) => {
  let s = 0, w = 0;
  for (const [p, a] of cols) { const x = d.points[p]?.h[name]?.[k]; if (x != null) { s += x * a; w += a; } }
  return w ? s / w : null;
};

// Walking hours (08:00 to 18:00 on Madeira) of the day that holds time t: rain, wind and cloud on the
// route, and one short line that says what they mean for a walker. null when the forecast does not
// cover that day's walking hours.
//   trail: { lon, lat, highM }   now: the present, for "today" and "tomorrow"
// From 18:00, when the day's walking hours are over (or out of the forecast), the line is about the next day.
// The day a line for time t is about (from 18:00, the next one): the key the app caches it by.
export const lineDay = (t) => dayKey.format(+hourOf.format(t) >= 18 ? t + 86400000 : t);
export function hikeWeather(d, trail, t, now = Date.now()) {
  if (!d?.times?.length) return null;
  const next = t + 86400000;
  if (+hourOf.format(t) >= 18) return dayWeather(d, trail, next, now) || dayWeather(d, trail, t, now);
  return dayWeather(d, trail, t, now) || dayWeather(d, trail, next, now);
}
function dayWeather(d, trail, t, now) {
  const day = dayKey.format(t), cols = around(trail.lon, trail.lat);
  const hours = [];
  for (let k = 0; k < d.times.length; k++) {
    if (dayKey.format(d.times[k]) !== day) continue;
    const h = +hourOf.format(d.times[k]);
    if (h >= 8 && h <= 18) hours.push(k);
  }
  if (hours.length < 4) return null;
  const high = trail.highM >= 1000; // ridge and summit routes feel the wind of the free air, not the coast's
  let rain = 0, wet = 0, peakRain = 0, wind = 0, cloudy = 0;
  for (const k of hours) {
    const r = mix(d, cols, 'precipitation', k) ?? 0;
    rain += r; peakRain = Math.max(peakRain, r); if (r >= 0.2) wet++;
    const w10 = mix(d, cols, 'wind_speed_10m', k) ?? 0, w850 = mix(d, cols, 'wind_speed_850hPa', k);
    wind = Math.max(wind, high && w850 != null ? Math.max(w10, w850 * 0.85) : w10);
    // in cloud at the top: the pressure level nearest the route's high point is saturated
    if (trail.highM >= 600) {
      let best = null, gap = Infinity;
      for (const l of LEVELS) {
        const z = mix(d, cols, `geopotential_height_${l}hPa`, k);
        if (z != null && Math.abs(z - trail.highM) < gap) { gap = Math.abs(z - trail.highM); best = l; }
      }
      const rh = best != null ? mix(d, cols, `relative_humidity_${best}hPa`, k) : null;
      if (rh != null && rh >= 95) cloudy++;
    }
  }
  const n = hours.length;
  const heavyRain = rain >= 10 || peakRain >= 3, someRain = !heavyRain && (rain >= 1 || wet >= 2);
  const gale = wind >= (high ? 17 : 13), breezy = !gale && wind >= (high ? 11 : 9);
  const inCloud = cloudy >= n / 2;

  const today = dayKey.format(now), tomorrow = dayKey.format(now + 86400000);
  const when = day === today ? 'today' : day === tomorrow ? 'tomorrow' : `on ${weekday.format(t)}`;
  const parts = [];
  if (heavyRain) parts.push('heavy rain');
  else if (someRain) parts.push('showers');
  if (gale) parts.push(high ? 'strong wind on the tops' : 'strong wind');
  else if (breezy && parts.length) parts.push('wind');
  let text, level;
  if (heavyRain || gale) { level = 2; text = `${cap(parts.join(' and '))} ${when}: harder than usual, think twice`; }
  else if (someRain) { level = 1; text = `${cap(parts.join(' and '))} ${when}: paths will be slippery`; }
  else if (breezy) { level = 1; text = high ? `Windy on the tops ${when}: take care on exposed edges` : `Windy ${when}: take care on exposed edges`; }
  else if (inCloud) { level = 1; text = `In cloud at the top ${when}: few views, keep to the path`; }
  else { level = 0; text = `Dry and calm ${when}`; }
  return { level, text, rainMm: Math.round(rain * 10) / 10, windMs: Math.round(wind), inCloud, when };
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
