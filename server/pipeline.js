// The server-side data pipeline. Each stage reports { id, status, detail, ms } and everything
// lands in Postgres, so the app (and you) can see what ran, what it found and what broke.
//
//   forecast -> metar -> webcams -> verify (forecast vs observations) -> prune
import { readFile } from 'node:fs/promises';
import { db, ensureSchema, prune } from './db.js';
import { fetchMetars, fetchCamFrame, METAR_STATIONS } from './sources.js';
import { analyseImage } from './skycam.js';
import { decodeFrame, analyseFrame } from './skyline.js';
import { fingerprint } from '../src/camview.js';
import { orientCameras, mapClouds, loadPoses, poseSummary } from './webcamgeo.js';
import { loadTerrainServer } from './terrain.js';
import { fetchLive } from '../src/openmeteo.js';
import { DEFAULT_MODEL, MODELS } from '../src/config.js';
import { buildVolume, terrainGrid, deckAt } from '../src/cloudfield.js';
import { sunPosition } from '../src/sun.js';
import { modelSkyCover, modelInCloud, modelCloudBase, metarBase } from '../src/compare.js';
import { lonLatToWorld } from '../src/config.js';

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };

async function stage(stages, id, fn) {
  const t = Date.now();
  try {
    const r = await fn();
    stages.push({ id, status: r?.status || 'ok', detail: r?.detail || '', ms: Date.now() - t });
    return r;
  } catch (e) {
    stages.push({ id, status: 'fail', detail: String(e.message || e).slice(0, 300), ms: Date.now() - t });
    return null;
  }
}

// ---- Open-Meteo rate-limit budget -------------------------------------------------------------
// Free tier: 600 weighted calls / minute, 5,000 / hour, 10,000 / day per IP. One of our requests is
// weighted ~350. We stay well inside by (a) refreshing no more often than the forecast models
// actually update, (b) counting every request in the database and refusing to send one that would
// cross 80 % of any limit, and (c) backing off for an hour after any 429.
export const BUDGET = { minute: 480, hour: 4000, day: 8000 };
const ASSUMED_COST = 360;              // used until a real cost has been measured
const REFRESH_MIN = { default: 120, other: 360, background: 720 }; // ICON-EU publishes a new run every 3 h

export async function openMeteoUsage() {
  const r = (await db().query(
    `select coalesce(sum(cost) filter (where at > now() - interval '1 minute'), 0) used_minute,
            coalesce(sum(cost) filter (where at > now() - interval '1 hour'), 0) used_hour,
            coalesce(sum(cost) filter (where at > now() - interval '1 day'), 0) used_day,
            max(at) filter (where status = 429) last_429,
            (select avg(cost) from (select cost from api_calls where api = 'open-meteo' and status = 200 order by at desc limit 5) x) typical
       from api_calls where api = 'open-meteo'`)).rows[0];
  const typical = +r.typical || ASSUMED_COST;
  const backoffUntil = r.last_429 ? +new Date(r.last_429) + 3600000 : 0;
  const used = { minute: +r.used_minute, hour: +r.used_hour, day: +r.used_day };
  let blocked = null;
  if (Date.now() < backoffUntil) blocked = `backing off until ${new Date(backoffUntil).toISOString().slice(11, 16)} UTC after a rate-limit response`;
  else for (const k of ['minute', 'hour', 'day']) if (used[k] + typical > BUDGET[k]) { blocked = `${k} budget reached (${Math.round(used[k])} of ${BUDGET[k]} calls)`; break; }
  return { used, budget: BUDGET, typical: Math.round(typical), blocked };
}

export async function latestForecast(model = DEFAULT_MODEL) {
  const { rows } = await db().query('select id, fetched_at, payload from forecast_runs where model = $1 order by fetched_at desc limit 1', [model]);
  return rows[0] ? { ...rows[0].payload, generated: +new Date(rows[0].fetched_at), source: 'database', run_id: rows[0].id } : null;
}

// ---- which model to show: the one that has matched the webcams and airports best ----------------
// Every pipeline run checks each stored model against the same observations. The score blends how
// often a model got "camera inside cloud" right, how close its sky cover was to what cameras saw, and
// how close its cloud base was to airport reports. A model needs enough checks before it can win, and
// the default only gives way to a clearly better one, so the choice does not flip back and forth.
const MIN_CAM_CHECKS = 30, SWITCH_MARGIN = 0.02;
export function rankModels(rows, fallback = DEFAULT_MODEL) {
  const by = new Map();
  for (const r of rows) {
    if (!r.model) continue;
    if (!by.has(r.model)) by.set(r.model, { model: r.model });
    by.get(r.model)[r.kind] = r;
  }
  const out = [...by.values()].map((m) => {
    const parts = [];
    if (m.in_cloud?.n >= 10 && m.in_cloud.hit_rate != null) parts.push([0.5, m.in_cloud.hit_rate]);
    if (m.sky_cover?.n >= 10) parts.push([0.3, 1 - Math.min(1, m.sky_cover.mae)]);
    if (m.cloud_base?.n >= 5) parts.push([0.2, 1 - Math.min(1, m.cloud_base.mae)]);
    const wsum = parts.reduce((a, [w]) => a + w, 0);
    const camChecks = (m.in_cloud?.n || 0) + (m.sky_cover?.n || 0);
    return {
      model: m.model,
      score: wsum ? +(parts.reduce((a, [w, v]) => a + w * v, 0) / wsum).toFixed(3) : null,
      checks: camChecks + (m.cloud_base?.n || 0),
      cam_checks: camChecks,
      hit_rate: m.in_cloud?.hit_rate ?? null,
      sky_mae: m.sky_cover?.mae ?? null,
      base_mae_km: m.cloud_base?.mae ?? null,
      eligible: !!wsum && camChecks >= MIN_CAM_CHECKS,
    };
  }).sort((a, b) => (b.eligible - a.eligible) || ((b.score ?? -1) - (a.score ?? -1)));
  const top = out.find((m) => m.eligible);
  const base = out.find((m) => m.model === fallback && m.eligible);
  const best = !top ? fallback : base && top.score - base.score < SWITCH_MARGIN ? fallback : top.model;
  return { best, models: out };
}
export async function modelSkill() {
  const { rows } = await db().query(
    `select model, kind, count(*) n, avg(abs(observed - forecast)) mae,
            avg(case when kind = 'in_cloud' then ((observed > 0.5) = (forecast > 0.45))::int end) hit_rate
       from verification where at > now() - interval '7 days' and model is not null group by model, kind`);
  return rankModels(rows.filter((r) => MODELS[r.model]).map((r) => ({ model: r.model, kind: r.kind, n: +r.n, mae: +(+r.mae).toFixed(3), hit_rate: r.hit_rate == null ? null : +(+r.hit_rate).toFixed(3) })));
}
let bestCache = { at: 0, model: null };
export async function bestModel() {
  if (Date.now() - bestCache.at > 10 * 60000) {
    try { bestCache = { at: Date.now(), model: (await modelSkill()).best }; } catch { bestCache = { at: Date.now(), model: DEFAULT_MODEL }; }
  }
  return bestCache.model || DEFAULT_MODEL;
}

export async function refreshForecast(model = DEFAULT_MODEL, { force = false, maxAgeMin = null } = {}) {
  await ensureSchema();
  const cur = await latestForecast(model);
  const ageMin = cur ? (Date.now() - cur.generated) / 60000 : Infinity;
  const maxAge = maxAgeMin ?? (model === await bestModel() ? REFRESH_MIN.default : REFRESH_MIN.other);
  const stillCovers = cur && cur.times[cur.times.length - 1] > Date.now() + 6 * 3600000;
  if (!force && ageMin < maxAge && stillCovers) return { data: cur, status: 'skipped', detail: `stored run is ${Math.round(ageMin)} min old (refreshed every ${maxAge} min)` };
  const usage = await openMeteoUsage();
  if (usage.blocked) {
    if (cur) return { data: cur, status: 'warn', detail: `not fetching: ${usage.blocked}; serving stored run, ${Math.round(ageMin)} min old` };
    throw new Error(`no stored forecast and not fetching: ${usage.blocked}`);
  }
  // reserve the budget before sending, so two simultaneous requests cannot both go out
  const call = (await db().query(`insert into api_calls (api, cost, status, note) values ('open-meteo', $1, 0, $2) returning id`, [usage.typical, `${model} (in flight)`])).rows[0].id;
  try {
    const d = await fetchLive(model);
    const cost = d.cost ?? usage.typical;
    await db().query(`update api_calls set cost = $1, status = 200, note = $2 where id = $3`, [cost, model, call]);
    const payload = { model: d.model, times: d.times, points: d.points };
    const ins = await db().query(
      'insert into forecast_runs (model, valid_from, valid_to, payload, cost) values ($1, to_timestamp($2 / 1000.0), to_timestamp($3 / 1000.0), $4, $5) returning id, fetched_at',
      [model, d.times[0], d.times[d.times.length - 1], JSON.stringify(payload), cost]);
    return { data: { ...payload, generated: +new Date(ins.rows[0].fetched_at), source: 'database', run_id: ins.rows[0].id }, status: 'ok',
      detail: `${d.points.length} columns × ${d.times.length} h stored; ${Math.round(usage.used.day + cost)} of ${BUDGET.day} daily calls used` };
  } catch (e) {
    // a refused request still counts against us; a 429 starts the one-hour back-off
    await db().query(`update api_calls set cost = $1, status = $2, note = $3 where id = $4`, [e.status === 429 ? 0 : usage.typical, e.status || -1, String(e.message).slice(0, 200), call]).catch(() => {});
    if (cur) return { data: cur, status: 'warn', detail: `${e.message}; serving stored run, ${Math.round(ageMin)} min old` };
    throw e;
  }
}

async function loadCams() {
  return JSON.parse(await readFile(new URL('../data/webcams.json', import.meta.url), 'utf8')).webcams;
}

// Per-camera references from the camera's own history: the blue/red threshold (from its bluest
// skies) and its usual edge strength (from its sharpest frames), against which fog is judged.
async function calibration() {
  const { rows } = await db().query(
    `select station,
            percentile_cont(0.95) within group (order by (data->>'nbr_p90')::float) ref,
            count(data->>'nbr_p90') n,
            percentile_cont(0.9) within group (order by (data->>'edges')::float) edge_ref,
            count(data->>'edges') n_edges
       from observations where kind = 'webcam' and observed_at > now() - interval '21 days'
      group by station`);
  const nbr = new Map(), edge = new Map();
  for (const r of rows) {
    if (+r.n >= 25 && r.ref > 0.16) nbr.set(r.station, Math.max(0.06, r.ref * 0.55));
    if (+r.n_edges >= 8 && r.edge_ref > 2) edge.set(r.station, +r.edge_ref);
  }
  return { nbr, edge };
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

// Compare one forecast run with what the cameras and airports report right now.
function checkModel(d, hi, { cams, camObs, metars, terrain, tgrid, now }) {
  const built = buildVolume(d, hi, tgrid, {});
  const vol = built.data;
  const evidence = [], camOut = {}, rows = [], metarOut = [];
  let agree = 0, compared = 0;
  for (const cam of cams) {
    const o = camObs[cam.id];
    if (!o || o.in_cloud == null) continue;
    const mIn = modelInCloud(cam, vol, terrain.heightAt), mSky = modelSkyCover(cam, vol, terrain.heightAt);
    const entry = { ...o, model_in_cloud: +mIn.toFixed(2), model_sky: mSky == null ? null : +mSky.toFixed(2) };
    const elev = cam.elevation_m / 1000, w = lonLatToWorld(cam.lon, cam.lat), deck = deckAt(vol, w.x, w.z, 0.2);
    // in-cloud check: the strongest evidence a camera can give
    const modelSaysIn = mIn > 0.45;
    entry.agrees = o.in_cloud === modelSaysIn;
    compared++; if (entry.agrees) agree++;
    rows.push(['in_cloud', cam.id, o.in_cloud ? 1 : 0, mIn]);
    if (elev < 0.4) { /* sea-level fog is rare here; low cameras are not used for deck height */ } else if (o.in_cloud && !modelSaysIn && deck) {
      const diff = elev < deck.base ? elev - deck.base : elev > deck.top ? elev - deck.top : 0;
      if (diff) evidence.push({ source: cam.id, kind: 'camera in cloud', shift_km: +diff.toFixed(2), weight: 1 });
    } else if (!o.in_cloud && modelSaysIn && deck) {
      const up = elev - deck.base + 0.05, down = -(deck.top - elev + 0.05);
      evidence.push({ source: cam.id, kind: 'camera in clear air', shift_km: +(up < -down ? up : down).toFixed(2), weight: 1 });
    }
    if (o.status === 'ok' && mSky != null) rows.push(['sky_cover', cam.id, o.cloud_fraction, mSky]);
    camOut[cam.id] = entry;
  }
  for (const m of metars) {
    const st = METAR_STATIONS.find((s) => s.icao === m.icao);
    if (!st || now - Date.parse(m.time) > 90 * 60000) continue;
    const ob = metarBase(m), mb = modelCloudBase(st.lon, st.lat, vol);
    metarOut.push({ icao: m.icao, name: st.name, time: m.time, raw: m.raw, base_km: ob ? +ob.km.toFixed(2) : null, cover: ob?.cover || null, model_base_km: mb == null ? null : +mb.toFixed(2) });
    if (ob && mb != null) {
      rows.push(['cloud_base', m.icao, ob.km, mb]);
      evidence.push({ source: m.icao, kind: `airport report ${ob.cover}`, shift_km: +(ob.km - mb).toFixed(2), weight: ob.strong ? 2 : 0.5 });
    }
  }
  return { built, evidence, camOut, rows, metarOut, agree, compared };
}

export async function runPipeline({ trigger = 'manual', model = null, forceForecast = false } = {}) {
  await ensureSchema();
  model ||= await bestModel(); // the model people are shown gets the fast refresh cadence
  const stages = [], started = new Date();
  const run = await db().query('insert into pipeline_runs (trigger) values ($1) returning id', [trigger]);
  const runId = run.rows[0].id;

  // 1. forecast
  const fc = await stage(stages, 'forecast', () => refreshForecast(model, { force: forceForecast }));

  // 1b. the other models, slowly and only with quota to spare, so they can be checked too
  await stage(stages, 'models', async () => {
    const notes = [];
    for (const m of Object.keys(MODELS)) {
      if (m === model) continue;
      const u = await openMeteoUsage();
      if (u.blocked || u.used.day + u.typical > BUDGET.day * 0.7) { notes.push(`${m}: saving quota`); continue; }
      const r = await refreshForecast(m, { maxAgeMin: REFRESH_MIN.background });
      notes.push(`${m}: ${r.status === 'skipped' ? 'stored run fresh' : r.status}`);
    }
    return { detail: notes.join(' · ') };
  });

  // 2. airport reports
  const metars = (await stage(stages, 'metar', async () => {
    const list = await fetchMetars();
    for (const m of list) {
      await db().query(`insert into observations (kind, station, observed_at, data) values ('metar', $1, $2, $3) on conflict do nothing`, [m.icao, m.time, JSON.stringify(m)]);
    }
    return { list, detail: list.map((m) => `${m.icao} ${m.clouds.map((c) => c.cover + (c.base ?? '')).join(' ') || 'no cloud reported'}`).join(' · ') };
  }))?.list || [];

  // 3. webcam frames
  const cams = await loadCams();
  const camObs = {}, frames = {}; // frames: derived geometry per camera, for orientation and the cloud map
  await stage(stages, 'webcams', async () => {
    const calib = await calibration();
    const now = Date.now();
    let fetched = 0, failed = 0, night = 0;
    await pool(cams, 6, async (cam) => {
      if (sunPosition(now, cam.lat, cam.lon).altitude < 4) { night++; return; }
      try {
        const buf = await fetchCamFrame(cam);
        if (!buf) return;
        const r = await analyseImage(buf, { nbrThreshold: calib.nbr.get(cam.id), edgeRef: calib.edge.get(cam.id), elevation: cam.elevation_m, noSky: cam.no_sky === true });
        r.time = new Date(now).toISOString();
        camObs[cam.id] = r; fetched++;
        if (r.status === 'ok' || r.status === 'in cloud') {
          const img = await decodeFrame(buf);
          const a = analyseFrame(img, { nbrThreshold: calib.nbr.get(cam.id) });
          frames[cam.id] = { skyline: a.skyline, aspect: +(img.w / img.h).toFixed(4), feat: a, inCloud: r.in_cloud === true, fp: fingerprint(img) };
        }
        await db().query(`insert into observations (kind, station, observed_at, data) values ('webcam', $1, $2, $3) on conflict do nothing`, [cam.id, r.time, JSON.stringify(r)]);
      } catch (e) { failed++; camObs[cam.id] = { status: `fetch failed: ${String(e.message).slice(0, 60)}`, time: new Date(now).toISOString() }; }
    });
    if (night && !fetched) return { status: 'skipped', detail: 'night: colour analysis needs daylight' };
    const inCloud = Object.values(camObs).filter((o) => o.in_cloud).length;
    return { status: failed > fetched ? 'warn' : 'ok', detail: `${fetched} frames analysed, ${inCloud} cameras inside cloud, ${failed} failed, ${calib.nbr.size} colour-calibrated, ${calib.edge.size} with a fog reference` };
  });

  // 3b. which way is each camera looking? (from the skyline against the terrain model)
  let terrainSrv = null, poses = null;
  await stage(stages, 'orient', async () => {
    if (!Object.keys(frames).length) return { status: 'skipped', detail: 'no frames this run' };
    terrainSrv = await loadTerrainServer();
    const r = await orientCameras(cams, frames, terrainSrv);
    poses = r.poses;
    return r;
  });

  // 4. forecast vs observations, for every model with a stored run that covers the present
  let analysis = null, mainBuilt = null;
  await stage(stages, 'verify', async () => {
    const now = Date.now();
    const runs = [];
    for (const m of Object.keys(MODELS)) {
      const d = m === model && fc?.data ? fc.data : await latestForecast(m);
      if (!d) continue;
      const hi = Math.round((now - d.times[0]) / 3600000);
      if (hi < 0 || hi >= d.times.length || now - d.generated > 18 * 3600000) continue;
      runs.push({ m, d, hi });
    }
    if (!runs.length) throw new Error('no stored forecast covers the present');
    const terrain = await loadTerrainServer();
    const tgrid = terrainGrid(terrain.heightAt);
    const at = new Date(now).toISOString();
    const results = runs.map((r) => ({ ...r, ...checkModel(r.d, r.hi, { cams, camObs, metars, terrain, tgrid, now }) }));
    for (const r of results) {
      for (const [kind, station, observed, forecast] of r.rows) {
        await db().query(`insert into verification (at, kind, station, observed, forecast, model) values ($1, $2, $3, $4, $5, $6) on conflict do nothing`, [at, kind, station, observed, forecast, r.d.model]);
      }
    }
    const ranking = await modelSkill();
    const main = results.find((r) => r.m === ranking.best) || results.find((r) => r.m === model) || results[0];
    const { evidence, camOut, metarOut, agree, compared, built } = main;
    mainBuilt = built;
    // One height correction for the low deck: weighted median of what each instrument implies.
    const w = evidence.flatMap((e) => Array(Math.round(e.weight * 2)).fill(e.shift_km));
    const raw = w.length ? median(w) : 0;
    const shift = Math.max(-0.6, Math.min(0.6, raw));
    const inCams = cams.filter((c) => camObs[c.id]?.in_cloud && c.elevation_m >= 400).map((c) => c.elevation_m), clearCams = cams.filter((c) => camObs[c.id]?.in_cloud === false && c.elevation_m > 300).map((c) => c.elevation_m);
    const skill = (await db().query(
      `select kind, count(*) n, avg(abs(observed - forecast)) mae, avg(observed - forecast) bias,
              avg(case when kind = 'in_cloud' then ((observed > 0.5) = (forecast > 0.45))::int end) hit_rate
         from verification where at > now() - interval '7 days' and model = $1 group by kind`, [main.d.model])).rows
      .map((r) => ({ kind: r.kind, n: +r.n, mae: +(+r.mae).toFixed(2), bias: +(+r.bias).toFixed(2), hit_rate: r.hit_rate == null ? null : +(+r.hit_rate).toFixed(2) }));
    analysis = {
      at, model: main.d.model, forecast_run: main.d.run_id, flow: built.diag,
      cams: camOut, metar: metarOut,
      cloud_base: { shift_km: +shift.toFixed(2), evidence, lowest_camera_in_cloud_m: inCams.length ? Math.min(...inCams) : null, highest_camera_in_clear_m: clearCams.length ? Math.max(...clearCams) : null },
      skill, models: ranking.models, best_model: ranking.best,
    };
    const tag = compared ? `${agree}/${compared} cameras agree with ${main.m} on in-cloud` : 'no camera evidence';
    return { status: compared && agree / compared < 0.6 ? 'warn' : 'ok', detail: `${tag}; deck height correction ${shift >= 0 ? '+' : ''}${Math.round(shift * 1000)} m from ${evidence.length} clues; ${results.length} models checked` };
  });

  // 5. where the cameras see cloud, in 3D (the forecast only breaks ties along a line of sight)
  await stage(stages, 'cloudmap', async () => {
    if (!poses || !mainBuilt) return { status: 'skipped', detail: !poses ? 'no camera orientation this run' : 'no forecast to use as a prior' };
    const r = await mapClouds(cams, frames, poses, terrainSrv, mainBuilt.data);
    if (r.cloudmap) {
      await db().query(`insert into cloud_map (id, at, data) values (1, $1, $2) on conflict (id) do update set at = excluded.at, data = excluded.data`, [r.cloudmap.at, JSON.stringify(r.cloudmap)]);
      const kb = Math.round(JSON.stringify(r.cloudmap).length / 1024);
      r.detail += ` (${kb} kB)`;
    }
    return r;
  });

  await stage(stages, 'prune', async () => { await prune(); return { detail: 'old rows removed' }; });
  const ok = !stages.some((s) => s.status === 'fail');
  await db().query('update pipeline_runs set finished_at = now(), ok = $1, stages = $2, analysis = $3 where id = $4', [ok, JSON.stringify(stages), analysis ? JSON.stringify(analysis) : null, runId]);
  return { id: runId, started_at: started.toISOString(), ok, stages, analysis };
}

export async function latestState() {
  await ensureSchema();
  const last = (await db().query('select id, started_at, finished_at, trigger, ok, stages, analysis from pipeline_runs where finished_at is not null order by started_at desc limit 1')).rows[0] || null;
  const withAnalysis = last?.analysis ? last : (await db().query('select id, started_at, analysis from pipeline_runs where analysis is not null order by started_at desc limit 1')).rows[0] || null;
  const history = (await db().query(`select started_at, ok, trigger from pipeline_runs where finished_at is not null order by started_at desc limit 48`)).rows;
  const running = (await db().query(`select count(*) n from pipeline_runs where finished_at is null and started_at > now() - interval '3 minutes'`)).rows[0].n > 0;
  const counts = (await db().query(`select (select count(*) from forecast_runs) forecasts, (select count(*) from observations) observations, (select count(*) from verification) verifications`)).rows[0];
  const usage = await openMeteoUsage();
  const ranking = await modelSkill();
  let cameras = {};
  let cloudmap = null;
  try {
    cameras = poseSummary(await loadPoses());
    cloudmap = (await db().query('select data from cloud_map where id = 1 and at > now() - interval \'4 hours\'')).rows[0]?.data || null;
  } catch { /* tables may not exist yet */ }
  const analysisOut = withAnalysis?.analysis ? { ...withAnalysis.analysis, cloudmap } : null;
  return { cameras, last, analysis: analysisOut, analysis_at: withAnalysis?.started_at || null, history, running, counts, usage, models: ranking.models, best_model: ranking.best };
}
