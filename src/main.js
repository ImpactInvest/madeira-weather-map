import {
  MODELS, DEFAULT_MODEL, TIMEZONE, ISLAND, VEX, GRID_NX, GRID_NY, HALF_X, HALF_Z, lonLatToWorld,
} from './config.js';
import { THREE, loadTerrain, createScene } from './scene.js';
import { loadForecast, validate } from './weather.js';
import { buildVolume, terrainGrid, sampleVolume, lowLevelWind, gridPointWorld } from './cloudfield.js';
import { sunPosition, sunVector, sunEvents } from './sun.js';
import { scoreSpot, hourIndex } from './sunset.js';
import * as pipe from './pipeline.js';
import { createWind } from './wind.js';
import { VOL } from './cloudfield.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtHM = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric' });
const scoreColor = (s) => (s >= 65 ? '#30d158' : s >= 40 ? '#ffd60a' : s >= 20 ? '#ff9f0a' : '#8e8e93');
const fmtDate = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short' });
const dayKey = (t) => fmtDate.format(t);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = {
  data: null, terrain: null, tgrid: null, view: null,
  t: Date.now(), playing: false, model: params.get('model') || DEFAULT_MODEL,
  orographic: true, volumes: new Map(), pair: [-1, -1],
  spots: [], cams: [], obs: null, labels: [], selCam: null,
  events: [], sunsetIdx: 0, scores: new Map(),
};
window.__mwm = S; // handy for debugging in the console

// ---------- pipeline UI
function refreshPipeUI() {
  $('pipeDot').className = `dot ${pipe.overall()}`;
  if (!$('pipeModal').hidden) pipe.renderGraph($('pipeGraph'));
}
pipe.onChange(refreshPipeUI);
$('pipeBtn').onclick = $('banner').onclick = () => { $('pipeModal').hidden = false; pipe.renderGraph($('pipeGraph')); };
$('layersBtn').onclick = (e) => { e.stopPropagation(); $('layers').hidden = !$('layers').hidden; $('layersBtn').setAttribute('aria-expanded', String(!$('layers').hidden)); };
document.addEventListener('pointerdown', (e) => { if (!$('layers').hidden && !$('layers').contains(e.target) && !$('layersBtn').contains(e.target)) { $('layers').hidden = true; $('layersBtn').setAttribute('aria-expanded', 'false'); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { $('pipeModal').hidden = true; $('layers').hidden = true; } });
$('pipeClose').onclick = () => { $('pipeModal').hidden = true; };
$('pipeModal').onclick = (e) => { if (e.target === $('pipeModal')) $('pipeModal').hidden = true; };

// ---------- cloud volumes
function volumeAt(i) {
  let v = S.volumes.get(i);
  if (!v) {
    const r = buildVolume(S.data, i, S.tgrid, { orographic: S.orographic && S.windOk });
    v = r.data; S.volumes.set(i, v); S.lastBuild = r;
    if (S.volumes.size > 16) S.volumes.delete(S.volumes.keys().next().value);
  }
  return v;
}
function reportModels() {
  const r = S.lastBuild;
  if (!r) return;
  if (r.usedRH === r.columns) pipe.report('cloud3d', 'ok', `humidity profiles in ${r.columns}/${r.columns} columns`);
  else if (r.usedRH > 0) pipe.report('cloud3d', 'warn', `humidity profile only in ${r.usedRH}/${r.columns} columns`);
  else pipe.report('cloud3d', 'warn', 'no humidity profile → fixed-height slabs');
  if (!S.orographic) pipe.report('oro', 'skipped', 'switched off in Layers');
  else if (!S.windOk) pipe.report('oro', 'fail', 'no wind data in this model');
  else pipe.report('oro', 'ok', 'using 925 hPa wind × terrain slope');
  pipe.report('windviz', S.windOk ? 'ok' : 'fail', S.windOk ? '2,200 streaks from 925 hPa wind' : 'no wind data in this model');
}

// ---------- time
function setTime(t, fromSlider) {
  const d = S.data;
  S.t = Math.min(Math.max(t, d.times[0]), d.times[d.times.length - 1]);
  if (!fromSlider) $('time').value = String(S.t);
  const f = (S.t - d.times[0]) / 3600000;
  const i0 = Math.min(Math.floor(f), d.times.length - 2), mix = f - i0;
  if (S.pair[0] !== i0) {
    S.view.setVolumes(volumeAt(i0), volumeAt(i0 + 1));
    S.pair = [i0, i0 + 1];
    reportModels();
  }
  S.view.cloudMat.uniforms.uMix.value = mix;
  S.wind.setField(d, i0, mix);
  const rain = [];
  for (let p = 0; p < GRID_NX * GRID_NY; p++) {
    const a = d.points[p].h.precipitation;
    rain.push(a ? (a[i0] ?? 0) * (1 - mix) + (a[i0 + 1] ?? 0) * mix : 0);
  }
  S.view.setRain(rain);
  const sp = sunPosition(S.t, ISLAND.lat, ISLAND.lon);
  S.view.setSun(sunVector(sp), sp.altitude);
  // clouds drift with the low-level wind between model hours (visual only)
  const w = lowLevelWind(d.points[Math.floor((GRID_NX * GRID_NY) / 2)], i0);
  const hours = (S.t - d.times[0]) / 3600000;
  S.view.cloudMat.uniforms.uDrift.value.set(-w[0] * 3.6 * hours * 0.085, 0, w[1] * 3.6 * hours * 0.085);
  $('clock').textContent = fmtHM.format(S.t);
  const dn = Math.round((S.t - Date.now()) / 60000), ad = Math.abs(dn);
  const rel = ad < 8 ? 'Now' : `${ad >= 90 ? (ad / 60).toFixed(ad >= 600 ? 0 : 1) + ' h' : ad + ' min'} ${dn > 0 ? 'ahead' : 'ago'}`;
  $('sunInfo').textContent = `${dayKey(S.t)} · ${rel}`;
  const k = nearestSunset();
  if (k !== S.sunsetIdx) { S.sunsetIdx = k; renderSunset(); }
}
const setPlaying = (on) => { S.playing = on; $('playIcon').setAttribute('d', on ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z'); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); };
$('time').oninput = (e) => { setPlaying(false); setTime(+e.target.value, true); };
$('play').onclick = () => setPlaying(!S.playing);
$('now').onclick = () => setTime(Date.now());
$('toSunset').onclick = () => {
  const e = S.events.find((x) => x.type === 'sunset' && x.t > S.t + 21 * 60000) || S.events.find((x) => x.type === 'sunset');
  if (e) setTime(e.t - 20 * 60000);
};

function buildTimeline() {
  const d = S.data, a = d.times[0], b = d.times[d.times.length - 1], span = b - a;
  const sl = $('time');
  sl.min = String(a); sl.max = String(b); sl.step = String(5 * 60000);
  S.events = sunEvents(a - 86400000, b + 86400000, ISLAND.lat, ISLAND.lon);
  const pct = (t) => `${(Math.min(Math.max((t - a) / span, 0), 1) * 100).toFixed(3)}%`;
  let html = '', lbl = '';
  // daylight is the bright part of the track; the hour before sunset glows
  const ev = S.events.filter((x) => x.t > a && x.t < b);
  let night = sunPosition(a, ISLAND.lat, ISLAND.lon).altitude < 0, start = a;
  for (const e of [...ev, { t: b, type: 'end' }]) {
    if (!night) html += `<div class="seg-d" style="left:${pct(start)};width:calc(${pct(e.t)} - ${pct(start)})"></div>`;
    if (e.type === 'sunset') html += `<div class="seg-g" style="left:${pct(Math.max(e.t - 5400000, a))};width:calc(${pct(e.t)} - ${pct(Math.max(e.t - 5400000, a))})"></div>`;
    start = e.t; night = e.type === 'sunset';
  }
  $('trackBg').innerHTML = html;
  const taken = [];
  for (const e of ev.filter((x) => x.type === 'sunset')) { lbl += `<span class="sun" style="left:${pct(e.t)}">${fmtHM.format(e.t)}</span>`; taken.push(e.t); }
  for (let t = Math.ceil(a / 43200000) * 43200000; t < b; t += 43200000) {
    if (taken.some((x) => Math.abs(x - t) < span * 0.07) || (t - a) < span * 0.03 || (b - t) < span * 0.03) continue;
    const hm = fmtHM.format(t);
    lbl += `<span style="left:${pct(t)}">${hm === '00:00' ? fmtDay.format(t) : hm}</span>`;
  }
  if (Date.now() > a && Date.now() < b) lbl += `<span class="nowtick" style="left:${pct(Date.now())}"></span>`;
  $('trackLabels').innerHTML = lbl;
}

// ---------- sunset scoring
function sunsetsInRange() {
  const d = S.data;
  return S.events.filter((e) => e.type === 'sunset' && e.t > d.times[0] + 3600000 && e.t < d.times[d.times.length - 1]);
}
function nearestSunset() {
  const ss = sunsetsInRange();
  const k = ss.findIndex((e) => e.t > S.t - 45 * 60000);
  return k < 0 ? ss.length - 1 : k;
}
function computeScores() {
  S.scores.clear();
  const ss = sunsetsInRange();
  if (!ss.length) { pipe.report('sunset', 'warn', 'no sunset inside the forecast window'); return; }
  const t0 = performance.now();
  const ctx = { data: S.data, volumeAt, heightAt: S.terrain.heightAt };
  ss.forEach((e, k) => {
    S.scores.set(k, S.spots.map((sp) => ({ spot: sp, ...scoreSpot(sp, e.t, ctx) })).sort((x, y) => y.score - x.score));
  });
  pipe.report('sunset', 'ok', `${S.spots.length} spots × ${ss.length} sunsets`, performance.now() - t0);
}
function renderSunset() {
  const ss = sunsetsInRange(), k = S.sunsetIdx;
  const names = ss.map((e) => (dayKey(e.t) === dayKey(Date.now()) ? 'Today' : dayKey(e.t) === dayKey(Date.now() + 86400000) ? 'Tomorrow' : fmtDay.format(e.t)));
  $('sunsetTabs').innerHTML = ss.length > 1 ? ss.map((e, i) => `<button class="${i === k ? 'on' : ''}" data-k="${i}">${names[i]}</button>`).join('') : '';
  $('sunsetTabs').querySelectorAll('button').forEach((b) => { b.onclick = () => setTime(ss[+b.dataset.k].t - 20 * 60000); });
  $('sunsetWhen').textContent = ss[k] ? fmtHM.format(ss[k].t) : '';
  const all = S.scores.get(k) || [], list = S.sunsetAll ? all : all.slice(0, 3);
  $('sunsetList').innerHTML = list.map((r) => `<li data-id="${r.spot.id}"><div class="score" style="--s:${r.score};--c:${scoreColor(r.score)}"><span>${r.score}</span></div><div style="min-width:0"><div class="name">${esc(r.spot.name)}</div><div class="why">${esc(r.why)}</div></div></li>`).join('')
    || '<li style="cursor:default"><div></div><div class="why">No sunset in the forecast window</div></li>';
  $('sunset').classList.toggle('all', !!S.sunsetAll);
  $('sunsetMore').hidden = all.length <= 3;
  $('sunsetMore').textContent = S.sunsetAll ? 'Show less' : 'Show all';
  $('sunsetList').querySelectorAll('li[data-id]').forEach((li) => {
    li.onclick = () => { const sp = S.spots.find((s) => s.id === li.dataset.id); flyTo(sp.lon, sp.lat, 14); setTime(ss[k].t - 20 * 60000); };
  });
  for (const L of S.labels) if (L.kind === 'spot') {
    const r = all.find((x) => x.spot.id === L.ref.id), b = L.el.querySelector('.b');
    b.textContent = r ? r.score : '';
    b.style.setProperty('--c', r ? scoreColor(r.score) : '#8e8e93');
    L.el.title = r ? `${L.ref.name} — ${r.why}` : L.ref.name;
  }
}
$('sunsetMore').onclick = () => { S.sunsetAll = !S.sunsetAll; renderSunset(); };

// ---------- labels (HTML overlay projected each frame)
function addLabel(kind, ref, html, onclick) {
  const el = document.createElement('div');
  el.className = `lab ${kind}`; el.innerHTML = html; el.onclick = onclick;
  $('labels').appendChild(el);
  const w = lonLatToWorld(ref.lon, ref.lat);
  const y = Math.max(S.terrain.heightAt(w.x, w.z), 0) * VEX + 0.25;
  S.labels.push({ kind, ref, el, pos: new THREE.Vector3(w.x, y, w.z) });
}
const v3 = new THREE.Vector3();
function updateLabels() {
  const cam = S.view.camera, W = window.innerWidth, H = window.innerHeight;
  const show = { spot: $('lSpots').checked, cam: $('lCams').checked };
  for (const L of S.labels) {
    if (!show[L.kind]) { L.el.style.display = 'none'; continue; }
    v3.copy(L.pos).project(cam);
    const dist = L.pos.distanceTo(cam.position);
    if (v3.z > 1 || Math.abs(v3.x) > 1.05 || Math.abs(v3.y) > 1.05) { L.el.style.display = 'none'; continue; }
    L.el.classList.toggle('near', dist < (L.kind === 'cam' ? 9 : 30));
    L.el.style.display = '';
    L.el.style.left = `${((v3.x + 1) / 2) * W}px`;
    L.el.style.top = `${((1 - v3.y) / 2) * H}px`;
    L.el.style.zIndex = String(100000 - Math.round(dist * 10));
  }
}
function flyTo(lon, lat, dist) {
  const w = lonLatToWorld(lon, lat), c = S.view.controls, cam = S.view.camera;
  const y = S.terrain.heightAt(w.x, w.z) * VEX;
  const off = cam.position.clone().sub(c.target).setLength(dist);
  off.y = Math.max(off.y, dist * 0.35);
  S.fly = { t: 0, fromT: c.target.clone(), toT: new THREE.Vector3(w.x, y, w.z), fromP: cam.position.clone(), toP: new THREE.Vector3(w.x, y, w.z).add(off) };
}

// ---------- webcams
let camGroup = null;
function buildCams() {
  camGroup = new THREE.Group();
  for (const c of S.cams) {
    addLabel('cam', c, `<span class="b"></span><span class="n">${esc(c.name)}</span>`, () => selectCam(c));
    if (c.bearing_deg == null) continue;
    const w = lonLatToWorld(c.lon, c.lat), y = Math.max(S.terrain.heightAt(w.x, w.z), c.elevation_m / 1000) * VEX + 0.12;
    const fov = ((c.fov_deg || 60) * Math.PI) / 180, b = (c.bearing_deg * Math.PI) / 180, R = 3, n = 10;
    const pts = [w.x, y, w.z];
    for (let i = 0; i <= n; i++) { const a = b - fov / 2 + (fov * i) / n; pts.push(w.x + Math.sin(a) * R, y, w.z - Math.cos(a) * R); }
    const idx = [];
    for (let i = 1; i <= n; i++) idx.push(0, i, i + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffd257, transparent: true, opacity: c.bearing_confidence === 'low' ? 0.1 : 0.24, side: THREE.DoubleSide, depthTest: false }));
    m.renderOrder = 20; m.userData.cam = c;
    camGroup.add(m);
  }
  camGroup.visible = false;
  S.view.overlay.add(camGroup);
}
function embedHtml(c, big) {
  if (c.embed?.type === 'youtube') {
    return big ? `<iframe src="${esc(c.embed.url)}?autoplay=1&mute=1" allow="autoplay; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
      : (c.thumb ? `<img loading="lazy" alt="" src="${esc(c.thumb)}?t=${Math.floor(Date.now() / 300000)}">` : '<img alt="">');
  }
  // NetMadeira's sanctioned embed is a fixed 208×156 page; scale it up for the detail card
  if (c.embed?.type === 'iframe') return `<div class="nm ${big ? 'big' : ''}"><iframe loading="lazy" scrolling="no" width="208" height="156" src="${esc(c.embed.url)}"></iframe></div>`;
  return '<img alt="">';
}
// Model sky cover in the direction a camera looks (0..1), at time index i.
function modelSkyCover(c, i) {
  if (c.bearing_deg == null) return null;
  const vol = volumeAt(i), w = lonLatToWorld(c.lon, c.lat), b = (c.bearing_deg * Math.PI) / 180;
  const h0 = Math.max(S.terrain.heightAt(w.x, w.z), c.elevation_m / 1000);
  let sum = 0, n = 0;
  for (const elev of [4, 10, 18, 28]) {
    let clear = 1;
    for (let d = 0.5; d < 25; d += 0.5) {
      const h = h0 + d * Math.tan((elev * Math.PI) / 180);
      clear *= 1 - Math.min(1, sampleVolume(vol, w.x + Math.sin(b) * d, w.z - Math.cos(b) * d, h) * 0.5);
    }
    sum += 1 - clear; n++;
  }
  return sum / n;
}
function selectCam(c) {
  S.selCam = c;
  for (const L of S.labels) if (L.kind === 'cam') L.el.classList.toggle('sel', L.ref === c);
  if (!c) { $('camCard').hidden = true; $('camCard').innerHTML = ''; return; }
  $('lCams').checked = true; camGroup.visible = true;
  const i = hourIndex(S.data, Date.now());
  const model = i >= 0 ? modelSkyCover(c, i) : null;
  const ob = S.obs?.cams?.[c.id];
  const parts = [];
  if (ob && ob.status === 'ok') parts.push(`Camera sees <b>${Math.round(ob.cloud_fraction * 100)}% cloud</b> (${fmtHM.format(Date.parse(ob.time))})`);
  else if (ob) parts.push(`Camera frame: ${esc(ob.status)}`);
  if (model != null) parts.push(`Forecast says <b>${Math.round(model * 100)}%</b> in this direction`);
  $('camCard').hidden = false;
  $('camCard').innerHTML = `<div class="head"><span class="title">${esc(c.name)}</span><button class="x" id="camClose" aria-label="Close">×</button></div>${embedHtml(c, true)}
    ${parts.length ? `<div class="meta">${parts.join(' · ')}</div>` : ''}
    <div class="meta">${c.bearing_deg != null ? `Facing ${Math.round(c.bearing_deg)}°${c.bearing_confidence === 'low' ? ' (rough estimate)' : ''}` : 'Direction unknown'} · ${Math.round(c.elevation_m)} m · <a href="${esc(c.page_url)}" target="_blank" rel="noopener">${esc(c.source)}</a></div>`;
  $('camClose').onclick = () => selectCam(null);
  flyTo(c.lon, c.lat, 12);
}
function buildFeeds() {
  $('feedGrid').innerHTML = S.cams.map((c) => `<div class="feed" data-id="${esc(c.id)}">${embedHtml(c, false)}<div class="capt">${esc(c.name)}</div></div>`).join('');
  $('feedGrid').querySelectorAll('.feed').forEach((el) => { el.onclick = () => selectCam(S.cams.find((c) => c.id === el.dataset.id)); });
}
function compareWithObs() {
  if (!S.obs) return;
  if (S.data.source === 'demo') { pipe.report('camcheck', 'skipped', 'demo data — nothing real to compare'); return; }
  const i = hourIndex(S.data, Date.parse(S.obs.generated));
  const ageH = (Date.now() - Date.parse(S.obs.generated)) / 3600000;
  if (i < 0 || ageH > 3) { pipe.report('camcheck', 'warn', `webcam analysis is ${ageH.toFixed(1)} h old — not compared`); return; }
  let n = 0, err = 0;
  for (const c of S.cams) {
    const ob = S.obs.cams[c.id], m = modelSkyCover(c, i);
    if (!ob || ob.status !== 'ok' || m == null) continue;
    err += Math.abs(m - ob.cloud_fraction); n++;
  }
  if (!n) pipe.report('camcheck', 'warn', 'no usable camera frames (night / fog / unknown bearing)');
  else pipe.report('camcheck', err / n > 0.4 ? 'warn' : 'ok', `${n} cams, mean |model − camera| = ${Math.round((err / n) * 100)}%`);
}

// ---------- data (re)load
async function loadData(forceLive) {
  $('status').textContent = 'Loading forecast…';
  S.data = await loadForecast({ model: S.model, forceDemo: params.has('demo'), forceLive });
  const v = validate(S.data);
  S.windOk = v.cov.wind >= 0.5;
  if (S.wind) S.wind.mesh.visible = $('lWind').checked && S.windOk;
  S.volumes.clear(); S.pair = [-1, -1]; S.sunsetIdx = -1;
  buildTimeline();
  const isDemo = S.data.source === 'demo', src = S.data.source;
  $('banner').hidden = !(isDemo || src.startsWith('stale'));
  $('banner').className = isDemo ? '' : 'warn';
  $('banner').textContent = isDemo ? 'Demo data — not a real forecast. See why'
    : `Live forecast unavailable — showing data from ${fmtHM.format(S.data.generated)}`;
  $('status').textContent = isDemo ? 'Demo data' : `${(MODELS[S.data.model] || S.data.model).split(' (')[0]} · updated ${fmtHM.format(S.data.generated)}`;
  setTime(Math.min(Math.max(Date.now(), S.data.times[0]), S.data.times[S.data.times.length - 1]));
  computeScores();
  S.sunsetIdx = nearestSunset(); renderSunset();
  compareWithObs();
}

async function init() {
  $('model').innerHTML = Object.entries(MODELS).map(([k, v]) => `<option value="${k}" ${k === S.model ? 'selected' : ''}>${v.split(' (')[0].replace(/^(DWD|NOAA) /, '')}</option>`).join('');
  try {
    S.terrain = await pipe.run('src_terrain', loadTerrain);
    pipe.report('src_terrain', 'ok', `${S.terrain.W}×${S.terrain.H}, max ${Math.round(S.terrain.max * 1000)} m`, pipe.get('src_terrain').ms);
    S.tgrid = terrainGrid(S.terrain.heightAt);
    S.view = await pipe.run('render', async () => createScene($('gl'), S.terrain));
  } catch (e) {
    $('banner').hidden = false; $('banner').textContent = `Cannot start the 3D map: ${e.message}`;
    $('status').textContent = '';
    throw e;
  }
  S.wind = createWind(THREE, S.terrain, S.tgrid, VOL.nx, VOL.nz);
  S.view.overlay.add(S.wind.mesh);
  pipe.report('sun', 'ok', 'NOAA solar position formulas');
  // static registries
  const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  S.spots = (await getJson('data/spots.json')).spots;
  S.spots.forEach((sp) => addLabel('spot', sp, `<span class="b"></span><span class="n">${esc(sp.name)}</span>`, () => { flyTo(sp.lon, sp.lat, 14); }));
  try {
    const reg = await pipe.run('src_webcams', () => getJson('data/webcams.json'));
    S.cams = reg.webcams;
    const withDir = S.cams.filter((c) => c.bearing_deg != null).length;
    pipe.report('src_webcams', 'ok', `${S.cams.length} cams, ${withDir} with view direction`, pipe.get('src_webcams').ms);
    buildCams(); buildFeeds();
    pipe.report('camlayer', 'ok', `${S.cams.length} cameras, embeds load on demand`);
  } catch { pipe.report('camlayer', 'fail', 'webcam registry missing'); }
  try {
    S.obs = await pipe.run('src_obs', () => getJson(`data/webcam_obs.json?t=${Math.floor(Date.now() / 600000)}`));
    const ok = Object.values(S.obs.cams).filter((c) => c.status === 'ok').length;
    pipe.report('src_obs', 'ok', `${ok}/${Object.keys(S.obs.cams).length} frames usable, ${fmtHM.format(Date.parse(S.obs.generated))}`);
  } catch { pipe.report('camcheck', 'skipped', 'no webcam analysis published'); }

  await loadData(false);

  $('lClouds').onchange = (e) => { S.view.cloudMat.uniforms.uClouds.value = e.target.checked ? 1 : 0; };
  $('lHigh').onchange = (e) => { S.view.cloudMat.uniforms.uHigh.value = e.target.checked ? 1 : 0; };
  $('lRain').onchange = (e) => { S.view.cloudMat.uniforms.uRainOn.value = e.target.checked ? 1 : 0; };
  $('lOro').onchange = (e) => { S.orographic = e.target.checked; S.volumes.clear(); S.pair = [-1, -1]; setTime(S.t); computeScores(); renderSunset(); };
  $('lWind').onchange = (e) => { S.wind.mesh.visible = e.target.checked && S.windOk; };
  S.wind.mesh.visible = $('lWind').checked && S.windOk;
  $('lCams').onchange = (e) => { camGroup.visible = e.target.checked; if (!e.target.checked) selectCam(null); };
  $('lFeeds').onchange = (e) => { $('feeds').hidden = !e.target.checked; };
  $('feedsClose').onclick = () => { $('lFeeds').checked = false; $('feeds').hidden = true; };
  $('model').onchange = (e) => { S.model = e.target.value; loadData(true).catch(console.error); };
  $('reload').onclick = () => loadData(true).catch(console.error);
  setInterval(() => { if (!S.playing && Date.now() - S.data.generated > 65 * 60000) loadData(false).catch(console.error); }, 5 * 60000);

  let last = performance.now(), frames = 0, slow = 0;
  const { renderer, scene, camera, controls, cloudMat } = S.view;
  const tick = (now) => {
    const dt = Math.min(now - last, 100); last = now;
    if (S.playing) {
      const end = S.data.times[S.data.times.length - 1];
      setTime(S.t >= end ? S.data.times[0] : S.t + dt * 1200); // 20 forecast-minutes per second
    }
    if (S.fly) {
      S.fly.t = Math.min(1, S.fly.t + dt / 900);
      const k = S.fly.t * S.fly.t * (3 - 2 * S.fly.t);
      controls.target.lerpVectors(S.fly.fromT, S.fly.toT, k); camera.position.lerpVectors(S.fly.fromP, S.fly.toP, k);
      if (S.fly.t >= 1) S.fly = null;
    }
    cloudMat.uniforms.uClock.value = (now / 1000) * 0.35;
    S.wind.update(dt);
    controls.update();
    renderer.render(scene, camera);
    updateLabels();
    // adapt resolution if the volume render is too heavy for this GPU
    frames++; if (dt > 45) slow++;
    if (frames === 90) { if (slow > 60 && renderer.getPixelRatio() > 0.6) { renderer.setPixelRatio(renderer.getPixelRatio() * 0.7); pipe.report('render', 'warn', `slow GPU → resolution scaled to ${renderer.getPixelRatio().toFixed(2)}×`); } frames = 0; slow = 0; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  pipe.report('render', 'ok', 'WebGL2 ray-marched volume');
}

init().catch((e) => { console.error(e); if ($('banner').hidden) { $('banner').hidden = false; $('banner').textContent = `Error: ${e.message}`; } });
