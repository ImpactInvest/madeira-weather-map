// Forecast ingest: try sources in order, validate, and report every step to the pipeline.
import { DEFAULT_MODEL, GRID_NX, GRID_NY, LEVELS, FAR_POINTS } from './config.js';
import { fetchLive } from './openmeteo.js';
import { demoData } from './demo.js';
import * as pipe from './pipeline.js';

const CACHE_KEY = 'mwm-forecast-v2';
const age = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 90 ? `${m} min old` : `${(m / 60).toFixed(1)} h old`; };

function readCache(model) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return c && c.model === model ? c : null;
  } catch { return null; }
}
function writeCache(d) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)); } catch { /* quota / private mode */ }
}
function checkShape(d) {
  if (!d || !Array.isArray(d.times) || !Array.isArray(d.points)) throw new Error(d?.error || 'malformed forecast');
  if (d.points.length !== GRID_NX * GRID_NY + FAR_POINTS.length) throw new Error('grid size mismatch (config changed?)');
  return d;
}

// Sources, in order: the project database (kept fresh by the server pipeline), Open-Meteo
// straight from the browser, then the last forecast this browser saw. Real data or an error -
// synthetic weather is only ever shown when explicitly asked for with ?demo=1.
export async function loadForecast({ model = DEFAULT_MODEL, forceDemo = false } = {}) {
  ['src_live', 'src_cache'].forEach((s) => pipe.report(s, 'idle'));
  pipe.report('ingest', 'running', 'choosing a source');
  const t0 = performance.now();
  if (forceDemo) {
    pipe.report('ingest', 'warn', 'synthetic demo data (?demo=1) — not real weather', performance.now() - t0);
    return demoData();
  }
  // 1. database via the server
  try {
    const d = await pipe.run('db', async () => {
      const r = await fetch(`/api/forecast?model=${encodeURIComponent(model)}`);
      const body = await r.json().catch(() => null);
      if (!r.ok) throw new Error(body?.error || `HTTP ${r.status}`);
      return checkShape(body);
    });
    const st = d.ingest?.status === 'warn' ? 'warn' : 'ok';
    pipe.report('src_openmeteo', st, d.ingest?.detail || '');
    pipe.report('db', 'ok', `forecast run #${d.run_id}, ${age(d.generated)}`, pipe.get('db').ms);
    pipe.report('src_live', 'skipped', 'not needed');
    pipe.report('src_cache', 'skipped', 'not needed');
    pipe.report('ingest', st, `from the database, ${age(d.generated)}`, performance.now() - t0);
    writeCache(d);
    return d;
  } catch { /* reported by run() */ }
  // 2. Open-Meteo straight from the browser - but never more than once an hour per visitor
  const recent = readCache(model);
  if (recent && Date.now() - recent.generated < 60 * 60000) {
    pipe.report('src_cache', 'ok', `fresh, ${age(recent.generated)}`);
    pipe.report('src_live', 'skipped', 'cache is fresh (saves API quota)');
    pipe.report('ingest', 'warn', `server unavailable — using this browser's copy, ${age(recent.generated)}`, performance.now() - t0);
    return recent;
  }
  try {
    const d = await pipe.run('src_live', () => fetchLive(model));
    pipe.report('src_live', 'ok', `${d.points.length} columns × ${d.times.length} h`, pipe.get('src_live').ms);
    pipe.report('ingest', 'warn', 'server unavailable — fetched directly from Open-Meteo', performance.now() - t0);
    writeCache(d);
    return d;
  } catch { /* reported */ }
  // 3. last forecast this browser saw, if it still covers the present
  const cached = readCache(model);
  if (cached && cached.times[cached.times.length - 1] > Date.now()) {
    pipe.report('src_cache', 'warn', `stale, ${age(cached.generated)}`);
    pipe.report('ingest', 'warn', `all live sources failed — forecast from ${age(cached.generated)}`, performance.now() - t0);
    return { ...cached, source: 'stale cache' };
  }
  pipe.report('src_cache', 'skipped', cached ? 'expired' : 'empty');
  pipe.report('ingest', 'fail', 'no forecast source is reachable', performance.now() - t0);
  throw new Error('No forecast available right now — every source failed. Open the data pipeline for details.');
}

// Coverage check: which variable groups actually carry numbers.
export function validate(d) {
  const groups = {
    'cloud layers': ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high'],
    'humidity profile': LEVELS.map((l) => `relative_humidity_${l}hPa`),
    'level heights': LEVELS.map((l) => `geopotential_height_${l}hPa`),
    'temperature profile': LEVELS.map((l) => `temperature_${l}hPa`),
    wind: ['wind_speed_925hPa', 'wind_direction_925hPa', 'wind_speed_10m', 'wind_direction_10m'],
    rain: ['precipitation'],
  };
  const cov = {};
  for (const [g, vars] of Object.entries(groups)) {
    let ok = 0, n = 0;
    for (const p of d.points) for (const v of vars) {
      const a = p.h[v];
      n += d.times.length;
      if (a) for (const x of a) if (x != null) ok++;
    }
    cov[g] = ok / n;
  }
  const now = Date.now();
  const coversNow = d.times[0] <= now && d.times[d.times.length - 1] >= now;
  const problems = [];
  if (!coversNow) problems.push('time range does not include now');
  if (cov['cloud layers'] < 0.9) problems.push(`cloud layers ${Math.round(cov['cloud layers'] * 100)}%`);
  if (cov['humidity profile'] < 0.6 || cov['level heights'] < 0.6) problems.push('no humidity profile → fixed-height cloud slabs');
  if (cov['temperature profile'] < 0.6) problems.push('no temperature profile → inversion not diagnosed');
  if (cov.wind < 0.5) problems.push('no wind → no terrain effect');
  if (cov.rain < 0.9) problems.push('no rain');
  const fatal = cov['cloud layers'] < 0.1 && cov['humidity profile'] < 0.1;
  const summary = Object.entries(cov).map(([g, c]) => `${g} ${Math.round(c * 100)}%`).join(' · ');
  pipe.report('validate', fatal ? 'fail' : problems.length ? 'warn' : 'ok', problems.length ? problems.join('; ') : summary);
  if (fatal) throw new Error('forecast has no cloud information');
  return { cov, coversNow, problems, summary };
}
