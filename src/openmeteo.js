// Open-Meteo request builder + normaliser. No DOM usage: shared with scripts/fetch_weather.mjs.
import {
  BOUNDS, GRID_NX, GRID_NY, FAR_POINTS, ISLAND, LEVELS, WIND_LEVELS,
  PAST_HOURS, FORECAST_HOURS, destination,
} from './config.js';

export function gridPoints() {
  const pts = [];
  for (let j = 0; j < GRID_NY; j++) {
    for (let i = 0; i < GRID_NX; i++) {
      pts.push({
        lon: BOUNDS.west + ((BOUNDS.east - BOUNDS.west) * i) / (GRID_NX - 1),
        lat: BOUNDS.south + ((BOUNDS.north - BOUNDS.south) * j) / (GRID_NY - 1),
      });
    }
  }
  return pts;
}
export function farPoints() {
  return FAR_POINTS.map(([b, d]) => ({ ...destination(ISLAND.lon, ISLAND.lat, b, d), bearing: b, dist: d }));
}

export function hourlyVariables() {
  const v = [
    'cloud_cover', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high',
    'precipitation', 'wind_speed_10m', 'wind_direction_10m', 'temperature_2m', 'dew_point_2m',
  ];
  for (const l of LEVELS) v.push(`relative_humidity_${l}hPa`, `geopotential_height_${l}hPa`, `temperature_${l}hPa`);
  for (const l of WIND_LEVELS) v.push(`wind_speed_${l}hPa`, `wind_direction_${l}hPa`);
  return v;
}

export function buildUrl(model) {
  const pts = [...gridPoints(), ...farPoints()];
  const q = new URLSearchParams({
    latitude: pts.map((p) => p.lat.toFixed(3)).join(','),
    longitude: pts.map((p) => p.lon.toFixed(3)).join(','),
    hourly: hourlyVariables().join(','),
    models: model,
    wind_speed_unit: 'ms',
    timezone: 'UTC',
    past_hours: String(PAST_HOURS),
    forecast_hours: String(FORECAST_HOURS),
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

// Open-Meteo returns an array (one object per location). Normalise to
// { model, generated, source, times:[ms], points:[{lat,lon,h:{var:[...]}}] }.
export function normalise(raw, model, source) {
  const arr = Array.isArray(raw) ? raw : [raw];
  const expected = GRID_NX * GRID_NY + FAR_POINTS.length;
  if (arr.length !== expected) throw new Error(`expected ${expected} locations, got ${arr.length}`);
  if (arr[0].error) throw new Error(arr[0].reason || 'Open-Meteo error');
  const times = arr[0].hourly.time.map((t) => Date.parse(t + ':00Z'));
  const points = arr.map((loc) => {
    const h = { ...loc.hourly };
    delete h.time;
    return { lat: loc.latitude, lon: loc.longitude, elev: loc.elevation ?? 0, h };
  });
  return { model, source, generated: Date.now(), times, points };
}

export async function fetchLive(model, fetchImpl = fetch) {
  const res = await fetchImpl(buildUrl(model));
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) {
    const err = new Error(`Open-Meteo ${res.status}: ${(body && body.reason) || res.statusText}`);
    err.status = res.status;
    throw err;
  }
  const d = normalise(body, model, 'live');
  // Open-Meteo reports how many "calls" this request was weighted as (null when the header is hidden, e.g. cross-origin)
  const cost = parseFloat(res.headers.get('x-ratelimit-cost'));
  d.cost = Number.isFinite(cost) ? cost : null;
  return d;
}
