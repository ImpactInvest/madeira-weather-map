// Forecast ingest: try sources in order, validate, and report every step to the pipeline.
import { DEFAULT_MODEL, GRID_NX, GRID_NY, LEVELS, FAR_POINTS } from './config.js';
import { fetchLive } from './openmeteo.js';
import { demoData } from './demo.js';
import * as pipe from './pipeline.js';

const CACHE_KEY = 'mwm-forecast-v1';
const CACHE_FRESH_MS = 60 * 60000; // reuse without hitting the API (one load costs ~255 of 10,000 daily calls)
const SNAPSHOT_FRESH_MS = 100 * 60000;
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
  if (!d || !Array.isArray(d.times) || !Array.isArray(d.points)) throw new Error('malformed forecast file');
  if (d.points.length !== GRID_NX * GRID_NY + FAR_POINTS.length) throw new Error('grid size mismatch (config changed?)');
  return d;
}

export async function loadForecast({ model = DEFAULT_MODEL, forceDemo = false, forceLive = false } = {}) {
  const sources = ['src_live', 'src_snapshot', 'src_cache', 'src_demo'];
  sources.forEach((s) => pipe.report(s, 'idle'));
  pipe.report('ingest', 'running', 'choosing a source');
  const t0 = performance.now();
  const done = (d, why) => {
    pipe.report('ingest', d.source === 'demo' ? 'fail' : d.source === 'live' ? 'ok' : 'warn',
      `using ${d.source}${why ? ' — ' + why : ''}`, performance.now() - t0);
    return d;
  };
  if (forceDemo) {
    pipe.report('src_demo', 'warn', 'forced with ?demo=1');
    return done(demoData(), 'NOT REAL WEATHER');
  }
  const cached = readCache(model);
  if (cached && !forceLive && Date.now() - cached.generated < CACHE_FRESH_MS && cached.source !== 'demo') {
    pipe.report('src_cache', 'ok', `fresh, ${age(cached.generated)}`);
    pipe.report('src_live', 'skipped', 'cache is fresh (saves API quota)');
    pipe.report('src_snapshot', 'skipped', 'cache is fresh');
    pipe.report('ingest', 'ok', `using cache of ${cached.source} data, ${age(cached.generated)}`, performance.now() - t0);
    return cached;
  }
  // 1. hourly snapshot published with the site (one small file, costs no API quota)
  let stale = null;
  try {
    const d = await pipe.run('src_snapshot', async () => {
      const r = await fetch(`data/forecast.json?t=${Math.floor(Date.now() / 600000)}`);
      if (!r.ok) throw new Error(`HTTP ${r.status} (no snapshot published yet?)`);
      return checkShape(await r.json());
    });
    if (d.model !== model) pipe.report('src_snapshot', 'skipped', `snapshot is ${d.model}, you asked for ${model}`);
    else if (Date.now() - d.generated < SNAPSHOT_FRESH_MS && !forceLive) {
      pipe.report('src_snapshot', 'ok', `${d.model}, ${age(d.generated)}`);
      pipe.report('src_live', 'skipped', 'snapshot is fresh (saves API quota)');
      pipe.report('ingest', 'ok', `using snapshot, ${age(d.generated)}`, performance.now() - t0);
      return { ...d, source: 'snapshot' };
    } else {
      pipe.report('src_snapshot', 'warn', forceLive ? `kept as fallback, ${age(d.generated)}` : `stale, ${age(d.generated)}`);
      stale = { ...d, source: 'stale snapshot' };
    }
  } catch { /* reported by run() */ }
  // 2. live API, straight from the browser
  try {
    const d = await pipe.run('src_live', () => fetchLive(model));
    pipe.report('src_live', 'ok', `${d.points.length} columns × ${d.times.length} h`, pipe.get('src_live').ms);
    writeCache(d);
    return done(d);
  } catch { /* reported */ }
  // 3. whatever the browser still has
  if (cached && cached.source !== 'demo' && cached.times[cached.times.length - 1] > Date.now()) {
    pipe.report('src_cache', 'warn', `stale, ${age(cached.generated)}`);
    if (!stale || cached.generated > stale.generated) return done({ ...cached, source: 'stale cache' }, 'live API failed');
  } else pipe.report('src_cache', 'skipped', cached ? 'expired' : 'empty');
  if (stale && stale.times[stale.times.length - 1] > Date.now()) return done(stale, 'live API failed');
  // 4. demo
  pipe.report('src_demo', 'warn', 'synthetic data in use');
  return done(demoData(), 'ALL REAL SOURCES FAILED — NOT REAL WEATHER');
}

// Coverage check: which variable groups actually carry numbers.
export function validate(d) {
  const groups = {
    'cloud layers': ['cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high'],
    'humidity profile': LEVELS.map((l) => `relative_humidity_${l}hPa`),
    'level heights': LEVELS.map((l) => `geopotential_height_${l}hPa`),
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
  if (cov.wind < 0.5) problems.push('no wind → no terrain effect');
  if (cov.rain < 0.9) problems.push('no rain');
  const fatal = cov['cloud layers'] < 0.1 && cov['humidity profile'] < 0.1;
  const summary = Object.entries(cov).map(([g, c]) => `${g} ${Math.round(c * 100)}%`).join(' · ');
  pipe.report('validate', fatal ? 'fail' : problems.length ? 'warn' : 'ok', problems.length ? problems.join('; ') : summary);
  if (fatal) throw new Error('forecast has no cloud information');
  return { cov, coversNow, problems, summary };
}
