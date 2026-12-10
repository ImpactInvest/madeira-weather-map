import {
  MODELS, DEFAULT_MODEL, TIMEZONE, ISLAND, VEX, GRID_NX, GRID_NY, HALF_X, HALF_Z, lonLatToWorld,
} from './config.js';
import { THREE, loadTerrain, createScene } from './scene.js';
import { loadForecast, validate } from './weather.js';
import { buildVolume, terrainGrid, sampleVolume, lowLevelWind, steeringWinds, deckAt, levelHeightKm } from './cloudfield.js';
import { sunPosition, sunVector, sunEvents } from './sun.js';
import { moonState, starMatrix } from './sky.js';
import * as pipe from './pipeline.js';
import { createWind } from './wind.js';
import { VOL } from './cloudfield.js';
import { modelSkyCover, modelInCloud } from './compare.js';
import { createCameraRig } from './camera.js';
import { createGovernor } from './governor.js';
import { createTrails } from './trails.js';
import { directionsUrl } from './trailheads.js';
import { gradeOf, hikeWeather, lineDay, GRADE_NAME } from './hikes.js';
import { createRainy } from './rainyui.js';
import { tempAt, fmtTemp } from './temps.js';
import { createUsage } from './usage.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fmtTime = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtHM = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', minute: '2-digit' });
const fmtDay = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric' });
const fmtWd = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short' });
const fmtDate = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric', month: 'short' });
const dayKey = (t) => fmtDate.format(t);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = {
  data: null, terrain: null, tgrid: null, view: null,
  t: Date.now(), playing: false, modelPick: params.get('model') || 'auto',
  volumes: new Map(), pair: [-1, -1],
  spots: [], cams: [], obs: null, labels: [], selCam: null, trails: null, selTrail: null,
  events: [],
};
window.__mwm = S; // handy for debugging in the console
// The cloud and sea textures take a moment to make, so a worker starts on them right away,
// alongside the downloads, and the welcome screen keeps moving.
const noiseReady = new Promise((res) => {
  try {
    const w = new Worker(new URL('./noiseworker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => { res(e.data); w.terminate(); };
    w.onerror = () => res(undefined);
  } catch { res(undefined); }
  setTimeout(() => res(undefined), 4000); // never wait on it for long: the textures can be made here too
});

// ---------- pipeline view: no button on the site; open it with ?pipeline in the address
pipe.onChange(() => { if (!$('pipeModal').hidden) pipe.renderGraph($('pipeGraph')); });
// panels and the pipeline sheet ease out instead of vanishing
const isOpen = (el) => !el.hidden && !el.classList.contains('leaving');
function show(el) { clearTimeout(el._leave); el.classList.remove('leaving'); el.hidden = false; }
function hide(el) {
  if (!isOpen(el)) return;
  el.classList.add('leaving');
  el._leave = setTimeout(() => { el.hidden = true; el.classList.remove('leaving'); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240);
}
if (params.has('pipeline')) { show($('pipeModal')); pipe.renderGraph($('pipeGraph')); }
const setPopover = (id, btn, open) => { (open ? show : hide)($(id)); $(btn).setAttribute('aria-expanded', String(open)); };
// the rainy day guide: one popover among the others, so opening one puts the rest away
const rainy = createRainy({ show, hide, isOpen, getData: () => S.data, getTime: () => S.t });
S.rainy = rainy;
$('layersBtn').onclick = (e) => { e.stopPropagation(); rainy.close(); setPopover('sos', 'sosBtn', false); setPopover('layers', 'layersBtn', !isOpen($('layers'))); };
$('rainBtn').addEventListener('click', () => { setPopover('layers', 'layersBtn', false); setPopover('sos', 'sosBtn', false); });
// emergency numbers: the SOS pill at the end of the timeline opens and closes its sheet
$('sosBtn').onclick = (e) => { e.stopPropagation(); rainy.close(); setPopover('layers', 'layersBtn', false); setPopover('sos', 'sosBtn', !isOpen($('sos'))); };
$('sosClose').onclick = () => setPopover('sos', 'sosBtn', false);

// Any touch or click outside an open popover closes it, the map included. Registered on window in
// the capture phase, before the map's gesture handler, which keeps map touches to itself.
let popClosedAt = -1e9;
window.addEventListener('pointerdown', (e) => {
  let closed = false;
  if (isOpen($('layers')) && !$('layers').contains(e.target) && !$('layersBtn').contains(e.target)) { setPopover('layers', 'layersBtn', false); closed = true; }
  if (isOpen($('sos')) && !$('sos').contains(e.target) && !$('sosBtn').contains(e.target)) { setPopover('sos', 'sosBtn', false); closed = true; }
  if (rainy.isOpen() && !rainy.contains(e.target)) { rainy.close(); closed = true; }
  if (closed) popClosedAt = performance.now();
}, { capture: true });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { // closes the top-most thing that is open
    if (isOpen($('pipeModal'))) hide($('pipeModal'));
    else if (isOpen($('sos'))) setPopover('sos', 'sosBtn', false);
    else if (rainy.isOpen()) rainy.escape();
    else if (isOpen($('layers'))) setPopover('layers', 'layersBtn', false);
    else if (S.selCam) selectCam(null);
    else if (S.selTrail) selectTrail(null);
    else if (S.selHome) selectHome(null);
    else if (isOpen($('feeds'))) $('feedsClose').click();
    return;
  }
  if (!S.data || isOpen($('pipeModal')) || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(e.target.tagName) && e.key === ' ') return;
  if (e.key === ' ') { e.preventDefault(); setPlaying(!S.playing); }
  else if (e.target.id !== 'time' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { setPlaying(false); setTime(S.t + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 60 : 15) * 60000); }
  else if (e.key === '+' || e.key === '=') S.rig.zoom(-3.2);
  else if (e.key === '-' || e.key === '_') S.rig.zoom(3.2);
});
$('pipeClose').onclick = () => hide($('pipeModal'));
// usage counting, only once the visitor allows it (src/usage.js); Privacy in Layers changes the answer
const usage = createUsage({ show, hide });
S.usage = usage;
$('privacy').onclick = () => { setPopover('layers', 'layersBtn', false); usage.ask(); };
$('pipeModal').onclick = (e) => { if (e.target === $('pipeModal')) hide($('pipeModal')); };

// ---------- forecast model: picked automatically from how well each one matched the webcams
const autoModel = () => S.state?.best_model || DEFAULT_MODEL;
const pickedModel = () => (S.modelPick === 'auto' ? autoModel() : S.modelPick);

// ---------- cloud volumes
// How much of the observed cloud-height correction applies to forecast hour i:
// full at the time of the observations, fading to nothing four hours either side.
function shiftFor(i) {
  const a = S.state?.analysis;
  if (!a || S.data.model === 'demo') return 0;
  if (a.model && a.model !== S.data.model) return 0; // the correction was measured against another model
  const dtH = Math.abs(S.data.times[i] - Date.parse(a.at)) / 3600000;
  return a.cloud_base.shift_km * Math.max(0, 1 - dtH / 4);
}
// What the webcams saw (cloud map from the server): full weight at the time of the frames,
// fading to nothing three hours either side.
function obsFor(i) {
  const cm = S.state?.analysis?.cloudmap;
  if (!cm?.cells?.length || S.data.model === 'demo') return null;
  const dtH = Math.abs(S.data.times[i] - Date.parse(cm.at)) / 3600000;
  const weight = Math.max(0, 1 - dtH / 3);
  return weight > 0 ? { cells: cm.cells, weight } : null;
}
function volumeAt(i) {
  let v = S.volumes.get(i);
  if (!v) {
    const r = buildVolume(S.data, i, S.tgrid, { orographic: S.windOk, baseShiftKm: shiftFor(i), obs: obsFor(i) });
    v = r.data; S.volumes.set(i, v); S.lastBuild = r;
    if (S.volumes.size > 64) S.volumes.delete(S.volumes.keys().next().value);
  }
  return v;
}
// Build the cloud volumes for the other forecast hours ahead of time, nearest hours first, so
// dragging or playing the timeline never has to stop and compute. The work happens in a worker
// thread, so the map keeps every frame; without workers it falls back to idle time here.
let warmToken = 0, worker = null, workerData = null;
try {
  worker = new Worker(new URL('./volworker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.gen !== warmToken || S.volumes.has(m.i)) return; // an answer to an older request
    S.volumes.set(m.i, m.vol); S.fromWorker = (S.fromWorker || 0) + 1; S.lastBuild = { diag: m.diag, usedRH: m.usedRH, columns: m.columns };
    if (S.volumes.size > 64) S.volumes.delete(S.volumes.keys().next().value);
  };
  worker.onerror = () => { worker = null; if (S.data) warmVolumes(); };
} catch { worker = null; }
function warmVolumes() {
  const token = ++warmToken, d = S.data;
  const cur = Math.round((S.t - d.times[0]) / 3600000);
  const order = d.times.map((_, i) => i).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur));
  if (worker) {
    try {
      if (workerData !== d) { worker.postMessage({ type: 'data', data: d, tgrid: S.tgrid }); workerData = d; }
      const jobs = order.filter((i) => !S.volumes.has(i)).map((i) => ({ i, opts: { orographic: S.windOk, baseShiftKm: shiftFor(i), obs: obsFor(i) } }));
      worker.postMessage({ type: 'build', gen: token, jobs });
      return;
    } catch (e) { console.warn('cloud worker unavailable, building in idle time', e); worker = null; } // e.g. data that can't be copied
  }
  const idle = window.requestIdleCallback || ((f) => setTimeout(() => f({ timeRemaining: () => 8 }), 60));
  const step = (deadline) => {
    if (token !== warmToken) return;
    while (order.length && S.volumes.has(order[0])) order.shift();
    if (!order.length) return;
    if (!S.playing || deadline.timeRemaining() > 12) volumeAt(order.shift());
    idle(step, { timeout: 1500 });
  };
  idle(step, { timeout: 1500 });
}
const m = (km) => `${Math.round((km * 1000) / 50) * 50} m`;
function reportModels() {
  const r = S.lastBuild;
  if (!r) return;
  const g = r.diag;
  const where = [g.lclKm != null ? `base ~${m(g.lclKm)}` : null, g.inversionKm != null ? `inversion ~${m(g.inversionKm)}` : 'no inversion found'].filter(Boolean).join(', ');
  if (r.usedRH === r.columns) pipe.report('cloud3d', g.inversionColumns ? 'ok' : 'warn', where);
  else pipe.report('cloud3d', 'warn', r.usedRH > 0 ? `humidity profile only in ${r.usedRH}/${r.columns} columns` : 'no humidity profile → fixed-height slabs');
  if (!S.windOk) pipe.report('oro', 'fail', 'no wind data in this model');
  else pipe.report('oro', 'ok', `Froude ${g.Fr.toFixed(2)}: air below ${m(g.Hc)} goes around`);
  pipe.report('windviz', S.windOk ? 'ok' : 'fail', S.windOk ? `${g.U.toFixed(1)} m/s low-level wind moves the clouds` : 'no wind data in this model');
  S.deck = g;
}

// ---------- time
function setTime(t, fromSlider) {
  const d = S.data;
  S.t = Math.min(Math.max(t, S.t0 ?? d.times[0]), d.times[d.times.length - 1]);
  if (!fromSlider) $('time').value = String(S.t);
  const f = (S.t - d.times[0]) / 3600000;
  const i0 = Math.min(Math.floor(f), d.times.length - 2), mix = f - i0;
  if (S.pair[0] !== i0) {
    S.view.setVolumes(volumeAt(i0), volumeAt(i0 + 1));
    S.pair = [i0, i0 + 1];
    const wa = steeringWinds(d, i0), wb = steeringWinds(d, i0 + 1);
    S.view.setWinds(wa.map((w, k) => [(w[0] + wb[k][0]) / 2, (w[1] + wb[k][1]) / 2]), S.windOk ? 1 : 0);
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
  rainy.refresh();
  spotTemps(i0, mix);
  const sp = sunPosition(S.t, ISLAND.lat, ISLAND.lon);
  S.view.setSun(sunVector(sp), sp.altitude, moonState(S.t, ISLAND.lat, ISLAND.lon));
  if (document.body.classList.contains('dark') !== sp.altitude < -3) document.body.classList.toggle('dark', sp.altitude < -3); // the map shows night: what sits on it can turn light
  S.view.setStars(starMatrix(S.t, ISLAND.lat, ISLAND.lon));
  S.wind.setGain(0.2 + 0.4 * Math.min(Math.max((sp.altitude + 4) / 14, 0), 1));
  // fine cloud texture slides along with the low-level wind
  const w = lowLevelWind(d.points[Math.floor((GRID_NX * GRID_NY) / 2)], i0);
  const hours = (S.t - d.times[0]) / 3600000;
  S.view.cloudMat.uniforms.uDrift.value.set(-w[0] * 3.6 * hours * 0.085, 0, w[1] * 3.6 * hours * 0.085);
  $('clock').textContent = fmtHM.format(S.t);
  $('sunInfo').textContent = fmtDay.format(S.t);
  if (S.selTrail) trailWeather(); // weekday and date: the forecast spans only a few days
}
const setPlaying = (on) => { S.playing = on; $('playIcon').setAttribute('d', on ? 'M7 5h4v14H7zM13 5h4v14h-4z' : 'M8 5v14l11-7z'); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); };
$('time').oninput = (e) => { setPlaying(false); setTime(+e.target.value, true); };
$('play').onclick = () => setPlaying(!S.playing);
$('now').onclick = () => setTime(Date.now());
$('toSunset').onclick = () => {
  const e = S.events.find((x) => x.type === 'sunset' && x.t > S.t + 21 * 60000) || S.events.find((x) => x.type === 'sunset');
  if (e) setTime(e.t - 20 * 60000);
};

// The timeline starts two hours before now (on a 5-minute step, the slider's step) so the last
// couple of hours can be looked back at, and runs to the end of the forecast.
const BACK = 2 * 3600000, STEP = 5 * 60000;
function windowStart() {
  const d = S.data, end = d.times[d.times.length - 1];
  return Math.min(Math.max(Math.floor((Date.now() - BACK) / STEP) * STEP, d.times[0]), end - 3600000);
}
function buildTimeline() {
  const d = S.data, a = windowStart(), b = d.times[d.times.length - 1], span = b - a;
  S.t0 = a;
  const sl = $('time');
  sl.min = String(a); sl.max = String(b); sl.step = String(STEP);
  S.events = sunEvents(a - 86400000, b + 86400000, ISLAND.lat, ISLAND.lon);
  const pct = (t) => `${(Math.min(Math.max((t - a) / span, 0), 1) * 100).toFixed(3)}%`;
  const seg = (cls, t0, t1) => `<div class="${cls}" style="left:${pct(t0)};width:calc(${pct(t1)} - ${pct(t0)})"></div>`;
  let html = '', lbl = '';
  // daylight is the bright part of the track; the hour after sunrise and the hour before sunset glow
  const ev = S.events.filter((x) => x.t > a && x.t < b);
  let night = sunPosition(a, ISLAND.lat, ISLAND.lon).altitude < 0, start = a;
  for (const e of [...ev, { t: b, type: 'end' }]) {
    if (!night) html += seg('seg-d', start, e.t);
    start = e.t; night = e.type === 'sunset';
  }
  for (const e of ev) {
    if (e.type === 'sunrise') html += seg('seg-r', e.t, Math.min(e.t + 3600000, b));
    else html += seg('seg-g', Math.max(e.t - 3600000, a), e.t);
  }
  $('trackBg').innerHTML = html;
  // every label hangs under a small tick at its exact moment on the bar: now, sunrise, sunset,
  // and the day names at midnight (island time). Nothing more.
  const now = Date.now();
  if (now >= a && now <= b) lbl += `<span class="mark now" style="left:${pct(now)}">Now</span>`;
  for (const e of ev) lbl += `<span class="mark ${e.type === 'sunset' ? 'set' : 'rise'}" style="left:${pct(e.t)}" aria-label="${e.type === 'sunset' ? 'Sunset' : 'Sunrise'} ${fmtHM.format(e.t)}">${fmtHM.format(e.t)}</span>`;
  for (let t = Math.ceil(a / 3600000) * 3600000; t < b; t += 3600000) {
    if (fmtHM.format(t) === '00:00') lbl += `<span class="mark day" style="left:${pct(t)}" data-long="${fmtDay.format(t)}" data-short="${fmtWd.format(t)}"></span>`;
  }
  const box = $('trackLabels');
  box.classList.add('instant'); // a rebuilt label appears where it belongs, without a fade
  box.innerHTML = lbl;
  declutterLabels();
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.remove('instant')));
}
// Keep the start at "two hours ago" while the app stays open; never while the slider is held.
setInterval(() => {
  if (!S.data || S.t0 === windowStart() || document.querySelector('#time:active')) return;
  buildTimeline();
  setTime(S.t);
}, 30000);

// Labels never touch: now wins, then sunsets, sunrises and the day names. A now, sunrise or sunset
// label that would leave the bar is pinned to the bar's end (its tick stays on its moment). A day
// name starts at its midnight tick and may shorten to the weekday or slide a little to the right to
// make room, else it fades out. Measured in pixels, so it holds on the narrowest phone.
const GAP = 6, DAY_SLIDE = 36;
function declutterLabels() {
  const box = $('trackLabels'), W = box.clientWidth, kept = [];
  const rank = (e) => (e.classList.contains('now') ? 0 : e.classList.contains('set') ? 1 : e.classList.contains('rise') ? 2 : 3);
  const free = (l, r) => l >= 0 && r <= W && !kept.some(([p, q]) => l < q + GAP && r > p - GAP);
  for (const e of [...box.querySelectorAll('span')].sort((x, y) => rank(x) - rank(y))) {
    const c = (parseFloat(e.style.left) / 100) * W, w = e.offsetWidth;
    let dx = 0, l, r, off;
    if (rank(e) === 3) { // "Thu 10", or just "Thu" where that is all that fits
      const fits = () => { const w = e.offsetWidth; for (dx = 0; dx <= DAY_SLIDE; dx += 2) if (free(c + dx, c + dx + w)) return w; return 0; };
      e.textContent = e.dataset.long;
      let w2 = fits();
      if (!w2) { e.textContent = e.dataset.short; w2 = fits(); }
      off = !w2; if (off) dx = 0;
      l = c + dx; r = l + w2;
    } else {
      const icon = rank(e) > 0 ? 12 : 0; // the little sun hangs left of the time
      l = c - w / 2 - icon; r = c + w / 2;
      if (l < 0) dx = -l; else if (r > W) dx = W - r;
      l += dx; r += dx; off = !free(l, r);
    }
    e.style.setProperty('--dx', `${dx}px`);
    e.classList.toggle('off', off);
    if (!off) kept.push([l, r]);
  }
}
new ResizeObserver(declutterLabels).observe($('trackLabels'));

// ---------- touch: the page stays put
// iOS ignores user-scalable=no, so page pinch-zoom is stopped here; one-finger drags that start
// outside a scrollable list are stopped too, so the page never rubber-bands.
for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
const scrollerOf = (el) => {
  for (; el && el !== document.body; el = el.parentElement) {
    const cs = getComputedStyle(el);
    if ((/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1) || (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1)) return el;
  }
  return null;
};
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1 || (e.target.tagName !== 'INPUT' && !scrollerOf(e.target))) { if (e.cancelable) e.preventDefault(); }
}, { passive: false });
// panels above the timeline follow its height (it wraps onto two rows on a phone)
new ResizeObserver(() => {
  const r = $('timeline').getBoundingClientRect();
  document.documentElement.style.setProperty('--tl-top', `${Math.round(innerHeight - r.top)}px`);
}).observe($('timeline'));

// ---------- clean view: tap the map to put the panels away, tap again to bring them back
function setCalm(on) {
  settleIntro();
  document.body.classList.toggle('calm', on);
  if (on) { setPopover('layers', 'layersBtn', false); setPopover('sos', 'sosBtn', false); rainy.close(); }
}
// ---------- temperatures at the sunset spots
// Each spot's dot opens into a pill with the temperature there, at the spot's own height, for the
// time on the timeline. Only text that changes touches the page.
function spotTemps(i0, mix) {
  const d = S.data;
  if (!d || !$('lTemps').checked) return;
  for (const L of S.labels) {
    if (L.kind !== 'spot') continue;
    const sp = L.ref, txt = fmtTemp(tempAt(d, i0, mix, sp.lon, sp.lat, sp.elevation_m ?? 0));
    if (txt === L.temp) continue;
    L.temp = txt;
    L.el.querySelector('.tv').textContent = txt;
    // the pill's width from the characters (no layout read): digits and the minus are about 0.62 em,
    // the degree 0.45 em, at the label's text size (read once: it follows the reader's text size)
    const n = txt.length - 1;
    L.el.style.setProperty('--tn', String(n));
    L.em ??= parseFloat(getComputedStyle(L.el.querySelector('.b')).fontSize) || 11;
    L.bw = (n * 0.62 * L.em + 0.45 * L.em + 10) / 2 + 3; L.bh = (1.55 * L.em) / 2 + 2; // the size the declutter keeps clear around it
    L.el.classList.toggle('temp', !!txt);
    L.pill = !!txt;
  }
}
function setTemps(on) {
  $('lTemps').checked = on;
  if (on) {
    $('lSpots').checked = true; // the temperatures sit on the spots
    if (S.data) { const f = (S.t - S.data.times[0]) / 3600000, i0 = Math.min(Math.floor(f), S.data.times.length - 2); spotTemps(i0, f - i0); }
  } else {
    for (const L of S.labels) if (L.kind === 'spot') { L.temp = null; L.pill = false; L.bw = null; L.el.classList.remove('temp'); }
  }
}
S.setTemps = setTemps;
$('lTemps').onchange = (e) => setTemps(e.target.checked);
$('lSpots').addEventListener('change', (e) => { if (!e.target.checked && $('lTemps').checked) setTemps(false); });

function pickSpot(sp) {
  flyTo(sp.lon, sp.lat, 14);
  for (const L of S.labels) if (L.kind === 'spot' || L.kind === 'home') L.el.classList.toggle('picked', L.ref === sp);
}
// ---------- a partner brand's hotel (brands/brands.js): its photo, Directions and a call to the group.
// A pin with several hotels (place.hotels) shows one at a time, with their names to switch between.
function selectHome(h, i = 0) {
  if (h === S.selHome && (!h || i === S.selHomeAt)) return;
  const swap = !!h && h === S.selHome; // another hotel of the same pin: no flight, the card cross-fades
  S.selHome = h; S.selHomeAt = i;
  for (const L of S.labels) if (L.kind === 'home' || L.kind === 'spot') L.el.classList.toggle('picked', !!h && L.ref === h);
  document.body.classList.toggle('home-open', !!h);
  const card = $('homeCard');
  if (!h) { hide(card); return; }
  if (S.selCam) selectCam(null);
  if (S.selTrail) selectTrail(null);
  if (isOpen(card)) { card.classList.remove('fresh'); void card.offsetWidth; card.classList.add('fresh'); }
  const all = h.hotels || [h], o = all[i], call = window.MWM_BRAND?.call;
  // the photo fades in once it has loaded, over a quiet tint, and the card keeps its shape meanwhile
  card.innerHTML = `${o.photo ? `<figure class="ph"><img src="${esc(o.photo)}" alt="" decoding="async" referrerpolicy="no-referrer" onload="this.parentNode.classList.add('in')" onerror="this.parentNode.classList.add('gone')"></figure>` : ''}
    ${all.length > 1 ? `<div class="pick" role="tablist">${all.map((x, k) => `<button role="tab" data-k="${k}" aria-selected="${k === i}">${esc(x.name)}</button>`).join('')}</div>` : ''}
    <div class="head"><span class="title">${esc(o.name)}</span><button class="x" id="homeClose" aria-label="Close">×</button></div>
    ${o.town ? `<div class="meta">${esc(o.town)}</div>` : ''}
    <div class="acts"><a class="act main" data-track="hotelDirections" href="${esc(directionsUrl(o))}" target="_blank" rel="noopener" aria-label="Directions to ${esc(o.name)} in Google Maps">Directions</a>${call ? `<a class="act" data-track="hotelCall" href="tel:${esc(call.tel)}">${esc(call.label)}</a>` : ''}</div>
    ${call ? `<div class="meta num">${esc(call.number)}</div>` : ''}`;
  $('homeClose').onclick = () => selectHome(null);
  card.querySelectorAll('.pick button').forEach((b) => { b.onclick = () => selectHome(h, +b.dataset.k); });
  show(card);
  if (swap) return;
  // fly there and keep the hotel in the open map above the card: on a narrow screen the card covers
  // the lower half, so aim a little nearer the camera than the hotel itself (back along the way the
  // camera faces, which the flight keeps)
  const w = lonLatToWorld(h.lon, h.lat), d = 14, f = S.view.camera.getWorldDirection(new THREE.Vector3());
  const k = innerWidth <= 760 ? 0.9 * d : 0, n = Math.hypot(f.x, f.z) || 1;
  S.rig.lookAt(w.x - (f.x / n) * k, w.z - (f.z / n) * k, d);
}
S.selectHome = selectHome;

// ---------- labels (HTML overlay projected each frame)
function addLabel(kind, ref, html, onclick, at) {
  const el = document.createElement('div');
  el.className = `lab ${kind}`; el.innerHTML = html; if (onclick) el.onclick = onclick;
  $('labels').appendChild(el);
  const w = at || lonLatToWorld(ref.lon, ref.lat);
  const y = at?.y ?? Math.max(S.terrain.heightAt(w.x, w.z), 0) * VEX + 0.25;
  const L = { kind, ref, el, pos: new THREE.Vector3(w.x, y, w.z) };
  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') L.hover = true; });
  el.addEventListener('pointerleave', () => { L.hover = false; });
  S.labels.push(L);
}
const v3 = new THREE.Vector3();
// how far away (km) a marker's name shows, and who gives way when two would overlap
const NEAR = { cam: 9, spot: 30, trail: 12, home: 500 };
const KIND_RANK = { home: 120, spot: 100, trail: 60, cam: 0 }; // home: a partner brand's own places
// Markers glide with the map: positioned with GPU transforms at sub-pixel precision (no layout),
// and they never pop. They fade at the screen edges, fade out behind mountains, and when two would
// overlap the less important one steps back. All fades are eased here, per frame.
const occluder = new THREE.Vector3();
let labelFrame = 0;
function occluded(L, cam) {
  // walk the line of sight from the camera to the marker over the terrain
  const n = 28, p = cam.position, q = L.pos;
  for (let i = 2; i < n - 2; i++) {
    occluder.lerpVectors(p, q, i / n);
    if (Math.max(S.terrain.heightAt(occluder.x, occluder.z), 0) * VEX > occluder.y + 0.04) return true;
  }
  return false;
}
function updateLabels(dt = 16) {
  const cam = S.view.camera, W = window.innerWidth, H = window.innerHeight;
  const show = { home: true, spot: $('lSpots').checked, cam: $('lCams').checked, trail: $('lTrails').checked };
  const ease = 1 - Math.exp(-dt / 110); // ~0.3 s fades
  const occludeNow = (labelFrame++ % 3) === 0;
  const live = [];
  for (const L of S.labels) {
    let want = show[L.kind] ? 1 : 0;
    v3.copy(L.pos).project(cam);
    const behind = v3.z > 1;
    if (!behind) {
      L.x = ((v3.x + 1) / 2) * W; L.y = ((1 - v3.y) / 2) * H;
      // soft edges: fade over the last 28 px as a marker leaves the screen
      const m = 28, edge = Math.min(L.x + m, W + m - L.x, L.y + m, H + m - L.y) / m;
      want *= Math.min(1, Math.max(0, edge));
    } else want = 0;
    L.chosen = L.el.classList.contains('sel') || L.el.classList.contains('picked');
    if (want > 0 && (occludeNow || L.hidden == null)) L.hidden = !L.chosen && occluded(L, cam); // a chosen marker always shows
    if (L.hidden) want = 0;
    L.dist = L.pos.distanceTo(cam.position);
    L.want = want;
    if (want > 0) live.push(L);
  }
  // declutter: the most important marker keeps its place, ones that would sit on it step back
  // (with a little hysteresis so two markers at the threshold do not flicker)
  const rank = (L) => (L.chosen ? 1000 : 0) + (L.hover ? 500 : 0) + KIND_RANK[L.kind] - L.dist * 0.01;
  live.sort((a, b) => rank(b) - rank(a));
  // Each marker is a dot and, when its name shows, a name box beside it. Names sit to the right
  // unless that would run off the screen. A dot that would land on a more important dot or name
  // steps back; a name that would land on one is left out, and the dot stays.
  const kept = [], boxes = [];
  const hit = (b) => boxes.some((k) => b.x0 < k.x1 && b.x1 > k.x0 && b.y0 < k.y1 && b.y1 > k.y0);
  for (const L of live) {
    // round dots are squares of radius rd; the code and height pills are their own measured size
    const rd = (L.kind === 'cam' ? 7 : 12) + (L.crowded ? 4 : 1);
    if (L.pill && L.bw == null) { L.bw = L.el.querySelector('.b').offsetWidth / 2 + 3; L.bh = L.el.querySelector('.b').offsetHeight / 2 + 2; }
    const rx = L.pill ? L.bw + (L.crowded ? 4 : 1) : rd, ry = L.pill ? L.bh + (L.crowded ? 4 : 1) : rd;
    const dot = { x0: L.x - rx, x1: L.x + rx, y0: L.y - ry, y1: L.y + ry };
    L.crowded = hit(dot);
    if (L.crowded) { L.want = 0; continue; }
    kept.push(L); boxes.push(dot);
    L.named = L.el.querySelector('.n') && (L.dist < NEAR[L.kind] || L.chosen || L.hover);
    if (L.named) {
      if (L.nw == null) L.nw = L.el.querySelector('.n')?.offsetWidth || 80; // measured once
      const flip = L.x + rx + 8 + L.nw > W - 6;
      if (flip !== L.flip) { L.flip = flip; L.el.classList.toggle('flip', flip); }
      const nb = flip ? { x0: L.x - rx - 8 - L.nw, x1: L.x - rx, y0: L.y - 8, y1: L.y + 8 } : { x0: L.x + rx, x1: L.x + rx + 8 + L.nw, y0: L.y - 8, y1: L.y + 8 };
      const fits = nb.x0 >= 6 && nb.x1 <= W - 6; // a name too long for either side is left out (a chosen route's card names it)
      const quiet = !fits || (!L.chosen && !L.hover && hit(nb));
      if (quiet !== L.quiet) { L.quiet = quiet; L.el.classList.toggle('quiet', quiet); }
      if (!quiet) boxes.push(nb);
    }
  }
  kept.forEach((L, i) => { if (L.z !== kept.length - i) { L.z = kept.length - i; L.el.style.zIndex = String(L.z); } });
  for (const L of S.labels) {
    const near = L.dist < NEAR[L.kind];
    const focus = near || L.chosen || L.hover;
    const target = L.want * (L.el.classList.contains('dim') && !focus ? 0.55 : 1);
    const a = (L.a ?? 0) + (target - (L.a ?? 0)) * ease;
    L.a = Math.abs(a - target) < 0.004 ? target : a;
    if (L.a !== L.shownA) {
      L.shownA = L.a;
      L.el.style.opacity = L.a.toFixed(3);
      const on = L.a > 0.35;
      if (on !== L.on) { L.on = on; L.el.style.pointerEvents = on ? '' : 'none'; }
      L.el.style.visibility = L.a === 0 ? 'hidden' : '';
    }
    if (L.a > 0 && L.x != null) {
      const t = `translate3d(${L.x.toFixed(2)}px,${L.y.toFixed(2)}px,0) translate(-50%,-50%)`;
      if (t !== L.t) { L.t = t; L.el.style.transform = t; }
    }
    if (near !== L.near) { L.near = near; L.el.classList.toggle('near', near); }
  }
}
function flyTo(lon, lat, dist) {
  const w = lonLatToWorld(lon, lat);
  S.rig.lookAt(w.x, w.z, dist);
}

// ---------- webcams
let camGroup = null;
function buildCams() {
  camGroup = new THREE.Group();
  for (const c of S.cams) addLabel('cam', c, `<span class="b"></span><span class="n">${esc(c.name)}</span>`, () => selectCam(c));
  camGroup.visible = false;
  S.view.overlay.add(camGroup);
  buildCones();
}
// Pose a camera is drawn with: the one fitted from its skyline when there is one, else the registry's.
function camPose(c) {
  const f = S.state?.cameras?.[c.id];
  if (f?.status === 'ok' && f.pose) return { bearing: f.pose.bearing, hfov: f.pose.hfov, fitted: true, confidence: f.confidence };
  if (c.bearing_deg == null) return null;
  return { bearing: c.bearing_deg, hfov: c.fov_deg || 60, fitted: false, confidence: c.bearing_confidence };
}
function buildCones() {
  if (!camGroup) return;
  for (const m of [...camGroup.children]) { camGroup.remove(m); m.geometry.dispose(); m.material.dispose(); }
  for (const c of S.cams) {
    const p = camPose(c);
    if (!p) continue;
    const w = lonLatToWorld(c.lon, c.lat), y = Math.max(S.terrain.heightAt(w.x, w.z), c.elevation_m / 1000) * VEX + 0.12;
    const fov = (p.hfov * Math.PI) / 180, b = (p.bearing * Math.PI) / 180, R = p.fitted ? 4 : 3, n = 10;
    const pts = [w.x, y, w.z];
    for (let i = 0; i <= n; i++) { const a = b - fov / 2 + (fov * i) / n; pts.push(w.x + Math.sin(a) * R, y, w.z - Math.cos(a) * R); }
    const idx = [];
    for (let i = 1; i <= n; i++) idx.push(0, i, i + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setIndex(idx);
    // fitted from the landscape: brighter; registry guesses: faint
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: p.fitted ? 0xffd257 : 0xffe6a8, transparent: true, opacity: p.fitted ? 0.3 : p.confidence === 'low' ? 0.08 : 0.16, side: THREE.DoubleSide, depthTest: false }));
    m.renderOrder = 20; m.userData.cam = c;
    camGroup.add(m);
  }
}
// Webcam sightings: cells where oriented cameras saw cloud (white) or clear air (faint blue).
let seenPts = null;
function buildSightings() {
  if (seenPts) { S.view.overlay.remove(seenPts); seenPts.geometry.dispose(); seenPts.material.dispose(); seenPts = null; }
  const cm = S.state?.analysis?.cloudmap;
  if (!cm?.cells?.length) return;
  const pos = [], col = [];
  for (const [ix, iz, k, l10] of cm.cells) {
    const l = l10 / 10;
    if (l < 0 && l > -1.5) continue; // only well-established clear air, or the map turns blue
    const x = -HALF_X + ((ix + 0.5) / VOL.nx) * 2 * HALF_X, z = -HALF_Z + ((iz + 0.5) / VOL.nz) * 2 * HALF_Z;
    pos.push(x, levelHeightKm(k) * VEX, z);
    const a = Math.min(1, Math.abs(l) / 3);
    if (l > 0) col.push(0.55 + 0.45 * a, 0.55 + 0.45 * a, 0.6 + 0.4 * a); else col.push(0.25, 0.55 * a + 0.2, 0.85 * a + 0.15);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  seenPts = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.9, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
  seenPts.renderOrder = 21;
  S.view.overlay.add(seenPts);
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
function camEvidence(c) { return S.state?.analysis?.cams?.[c.id] || null; }
function facingText(c) {
  const p = camPose(c), f = S.state?.cameras?.[c.id];
  if (p?.fitted) return `Facing <b>${Math.round(p.bearing)}°</b>, ${Math.round(p.hfov)}° wide, measured from its skyline`;
  if (f?.status === 'moved') return 'Camera has moved since it was oriented, not used for the cloud map';
  if (p) return `Facing ${Math.round(p.bearing)}° (${p.confidence === 'low' ? 'rough estimate' : 'from the listing'})`;
  return 'Direction unknown';
}
function selectCam(c) {
  S.selCam = c;
  for (const L of S.labels) if (L.kind === 'cam') L.el.classList.toggle('sel', L.ref === c);
  document.body.classList.toggle('cam-open', !!c);
  if (!c) { // ease out, then let go of the live feed
    hide($('camCard'));
    clearTimeout(selectCam.clear); selectCam.clear = setTimeout(() => { if ($('camCard').hidden) $('camCard').innerHTML = ''; }, 300);
    return;
  }
  clearTimeout(selectCam.clear);
  if (S.selTrail) selectTrail(null);
  if (S.selHome) selectHome(null);
  $('lCams').checked = true; camGroup.visible = true;
  const ob = camEvidence(c), parts = [];
  if (ob) {
    const when = fmtHM.format(Date.parse(ob.time));
    if (ob.in_cloud) parts.push(`<b>Inside cloud</b> at ${Math.round(c.elevation_m)} m (${when})`);
    else if (ob.status === 'ok') parts.push(`Camera sees <b>${Math.round(ob.cloud_fraction * 100)}% cloud</b> (${when})${ob.calibrated ? '' : ', rough'}`);
    else parts.push(`Frame not usable: ${esc(ob.status)}`);
    if (ob.in_cloud != null) parts.push(ob.agrees ? 'forecast agrees' : `<b>forecast disagrees</b> (${ob.model_in_cloud > 0.45 ? 'has cloud here' : 'has clear air here'})`);
    if (ob.status === 'ok' && ob.model_sky != null) parts.push(`forecast ${Math.round(ob.model_sky * 100)}% in this direction`);
  }
  const card = $('camCard'), swap = isOpen(card);
  show(card);
  if (swap) { card.classList.remove('fresh'); void card.offsetWidth; card.classList.add('fresh'); } // a new webcam's content fades in
  card.innerHTML = `<div class="head"><span class="title">${esc(c.name)}</span><button class="x" id="camClose" aria-label="Close">×</button></div>${embedHtml(c, true)}
    <div class="meta">${parts.length ? parts.join(', ') : 'No analysed frame yet (night, or the pipeline has not run).'}</div>
    <div class="meta">${facingText(c)}</div>
    <div class="meta">At ${Math.round(c.elevation_m)} m, from <a href="${esc(c.page_url)}" target="_blank" rel="noopener">${esc(c.source)}</a></div>`;
  $('camClose').onclick = () => selectCam(null);
  flyTo(c.lon, c.lat, 12);
}
// ---------- layer switches: each layer eases to its new strength over about a third of a second
const fades = new Map();
function layerFade(key, apply, v) { fades.set(key, { v, target: v, apply }); apply(v); }
function fadeTo(key, on) { const f = fades.get(key); if (f) f.target = on ? 1 : 0; }
function fadeLayers(dt) {
  for (const f of fades.values()) {
    if (f.v === f.target) continue;
    f.v += (f.target - f.v) * (1 - Math.exp(-dt / 95));
    if (Math.abs(f.v - f.target) < 0.004) f.v = f.target;
    f.apply(f.v);
  }
}
// ---------- hiking routes
// is a point on the ground hidden from the eye by the land in front of it (checked on the drawn mesh)
function hiddenByLand(x, y, z) {
  const c = S.view.camera.position, n = 48;
  for (let i = 1; i < n - 1; i++) {
    const t = i / n, px = c.x + (x - c.x) * t, pz = c.z + (z - c.z) * t, py = c.y + (y - c.y) * t;
    if (S.view.surfaceY(px, pz) > py + 0.01 + 0.03 * (1 - t)) return true;
  }
  return false;
}
function pickTrail(at) {
  return S.trails?.pick(at.clientX, at.clientY, S.view.camera, window.innerWidth, window.innerHeight, hiddenByLand) || null;
}
function tapTrail(at) {
  const t = pickTrail(at);
  if (t) { selectTrail(t); return true; }
  if (S.selTrail) { selectTrail(null); return true; }
  if (S.selHome) { selectHome(null); return true; }
  return false;
}
// where the route starts, and a link that opens directions to it in Google Maps
function startRow(st) {
  if (!st) return '';
  return `<div class="start"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>
    <span class="where">Starts at <b>${esc(st.name)}</b>${st.via ? `, ${esc(st.via)}` : ''}</span>
    <a class="go" data-track="directions" href="${esc(directionsUrl(st))}" target="_blank" rel="noopener" aria-label="Directions to ${esc(st.name)} in Google Maps">Directions</a></div>`;
}
function selectTrail(t) {
  if (t === S.selTrail) return;
  S.selTrail = t;
  S.trails?.setSelected(t);
  for (const L of S.labels) if (L.kind === 'trail') L.el.classList.toggle('sel', L.ref === t);
  document.body.classList.toggle('trail-open', !!t);
  const card = $('trailCard');
  if (!t) { hide(card); return; }
  if (S.selCam) selectCam(null);
  if (S.selHome) selectHome(null);
  if (isOpen(card)) { card.classList.remove('fresh'); void card.offsetWidth; card.classList.add('fresh'); }
  const heights = t.highM - t.lowM < 30 ? `around ${t.highM} m` : `${t.lowM} to ${t.highM} m`;
  card.innerHTML = `<div class="head"><span class="title"><span class="code">${esc(t.code)}</span>${esc(t.name)}</span><button class="x" id="trailClose" aria-label="Close">×</button></div>
    <div class="meta">${t.km} km${t.island === 'Porto Santo' ? ' on Porto Santo' : ''}, ${heights}, <a data-track="routeMap" href="https://www.openstreetmap.org/relation/${t.osm}" target="_blank" rel="noopener">© OpenStreetMap</a></div>
    ${gradeRow(t)}${startRow(t.start)}`;
  S.trailDay = null; trailWeather();
  $('trailClose').onclick = () => selectTrail(null);
  show(card);
  // frame the whole route, a little from the south so the slopes read
  const b = t.box, span = Math.hypot(b.x1 - b.x0, b.z1 - b.z0), cam = S.view.camera;
  const fit = Math.tan((cam.fov * Math.PI) / 360) * Math.min(cam.aspect, 1); // the narrower half-angle of the view
  S.rig.lookAt((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, Math.min(Math.max((span * 0.62) / fit + 2, 4), 60));
}
// how hard the route is (the official grade) and what the day on the timeline does to it
function gradeRow(t) {
  const g = gradeOf(t);
  if (!g) return '';
  const name = GRADE_NAME[g.grade];
  return `<div class="grade"><span class="g ${g.grade}">${g.likely ? `Likely ${name.toLowerCase()}` : name}</span><span class="wx" id="trailWx"></span></div>`;
}
function trailWeather() {
  const t = S.selTrail, el = $('trailWx');
  if (!t || !el || !S.data) return;
  const day = `${t.id} ${lineDay(S.t)} ${S.data.generated}`; // an evening and the night after it share tomorrow's line
  if (day === S.trailDay) return; // worked out once per route, day and forecast, not every frame
  const first = S.trailDay == null; S.trailDay = day;
  const w = hikeWeather(S.data, { lon: t.lon, lat: t.lat, highM: t.highM }, S.t), key = w ? w.text : '';
  if (!first && key === el.textContent) return;
  const put = () => { el.textContent = key; el.dataset.level = w ? w.level : ''; el.classList.remove('out'); };
  if (first) { put(); return; }
  el.classList.add('out'); clearTimeout(el._t); el._t = setTimeout(put, 180); // a calm cross-fade, never a jump
}
function buildFeeds() {
  $('feedGrid').innerHTML = S.cams.map((c) => `<div class="feed" data-track="webcamFeed" data-id="${esc(c.id)}">${embedHtml(c, false)}<div class="capt">${esc(c.name)}</div></div>`).join('');
  $('feedGrid').querySelectorAll('.feed').forEach((el) => { el.onclick = () => selectCam(S.cams.find((c) => c.id === el.dataset.id)); });
}
// ---------- server pipeline state: what ran, what the cameras and airports saw
const STAGE_NODE = { forecast: 'src_openmeteo', metar: 'src_metar', webcams: 'src_cams', verify: 'verify', orient: 'campose', cloudmap: 'cloudmap' };
async function loadState() {
  if (params.has('demo')) { ['src_openmeteo', 'src_metar', 'src_cams', 'verify', 'db', 'obsfix', 'campose', 'cloudmap'].forEach((n) => pipe.report(n, 'skipped', 'demo mode')); return; }
  let st;
  try {
    const r = await fetch('/api/state');
    st = await r.json();
    if (!r.ok) throw new Error(st.error || `HTTP ${r.status}`);
  } catch (e) {
    pipe.report('db', 'fail', `server pipeline unreachable: ${e.message}`);
    ['src_metar', 'src_cams', 'verify', 'campose', 'cloudmap'].forEach((n) => pipe.report(n, 'idle'));
    pipe.report('obsfix', 'skipped', 'no observations');
    return;
  }
  S.state = st;
  if (pipe.get('db').status !== 'ok') pipe.report('db', 'ok', `${st.counts.forecasts} forecasts, ${st.counts.observations} observations stored`);
  const ageMin = st.last ? (Date.now() - Date.parse(st.last.started_at)) / 60000 : Infinity;
  for (const sg of st.last?.stages || []) {
    const node = STAGE_NODE[sg.id];
    if (node) pipe.report(node, sg.status === 'skipped' ? 'ok' : sg.status, `${sg.detail}${ageMin > 20 ? ` (${Math.round(ageMin)} min ago)` : ''}`, sg.ms);
  }
  if (st.usage) {
    const u = st.usage, cur = pipe.get('src_openmeteo');
    const line = `${Math.round(u.used.day)} of ${u.budget.day} daily calls used`;
    if (u.blocked) pipe.report('src_openmeteo', 'warn', `paused: ${u.blocked}`);
    else if (!/daily calls/.test(cur.detail)) pipe.report('src_openmeteo', cur.status === 'idle' ? 'ok' : cur.status, `${cur.detail ? cur.detail + ', ' : ''}${line}`, cur.ms);
  }
  const a = st.analysis, fresh = a && Date.now() - Date.parse(a.at) < 3 * 3600000;
  if (!fresh) { S.state.analysis = null; pipe.report('obsfix', 'skipped', a ? 'observations older than 3 h' : 'no observations yet'); }
  else {
    const cb = a.cloud_base, n = cb.evidence.length;
    pipe.report('obsfix', 'ok', n ? `deck moved ${cb.shift_km >= 0 ? 'up' : 'down'} ${Math.abs(Math.round(cb.shift_km * 1000))} m (${n} clues)` : 'forecast height matches observations');
  }
  for (const L of S.labels) if (L.kind === 'cam') {
    const o = fresh ? a.cams[L.ref.id] : null;
    L.el.dataset.sky = !o ? '' : o.in_cloud ? 'incloud' : o.status !== 'ok' ? '' : o.cloud_fraction > 0.6 ? 'cloudy' : o.cloud_fraction < 0.3 ? 'clear' : 'partly';
    L.el.classList.toggle('mismatch', !!o && o.agrees === false);
  }
  const sk = Object.fromEntries((a?.skill || []).map((k) => [k.kind, k]));
  const bits = [];
  if (sk.in_cloud) bits.push(`cameras and forecast agree on "inside cloud" ${Math.round(sk.in_cloud.hit_rate * 100)}% of the time (${sk.in_cloud.n} checks)`);
  if (sk.cloud_base) bits.push(`cloud base off by ${Math.round(sk.cloud_base.mae * 1000)} m on average (${sk.cloud_base.n} airport reports)`);
  if (sk.sky_cover) bits.push(`sky cover off by ${Math.round(sk.sky_cover.mae * 100)} points (${sk.sky_cover.n} frames)`);
  $('pipeSkill').textContent = bits.length ? `Forecast against reality, last 7 days: ${bits.join(', ')}. ${st.counts.forecasts} forecasts and ${st.counts.observations} observations stored.` : '';
  const usable = fresh ? Object.values(a.cams).filter((o) => o.in_cloud != null).length : 0;
  pipe.report('camlayer', 'ok', `${S.cams.length} cameras, ${usable} confirming right now`);
}
// ---------- refresh now: one tap fetches new camera frames and airport reports, for everyone
// (the server stores the result; every visitor sees it on their next load). Beside the button only
// the ring while it runs, and a word if it failed: no time stamp.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function updateNow() {
  const box = $('update'), arc = $('updRing').querySelector('.arc');
  if (box.classList.contains('busy')) return;
  // the ring fills over about as long as the last run took, slows near the end and closes when done
  const last = S.state?.last;
  const took = last?.finished_at ? Date.parse(last.finished_at) - Date.parse(last.started_at) : NaN;
  const expect = Number.isFinite(took) ? Math.min(55000, Math.max(8000, took)) : 25000;
  arc.style.transition = 'none'; arc.style.strokeDashoffset = '100';
  box.classList.add('busy');
  arc.getBoundingClientRect();
  arc.style.transition = `stroke-dashoffset ${expect / 1000}s cubic-bezier(0.3, 0.7, 0.4, 1)`;
  arc.style.strokeDashoffset = '8';
  let failed = false;
  try {
    if (!params.has('demo')) {
      const r = await fetch('/api/run?trigger=button');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      // someone else's update is still running: wait for it rather than start another
      for (let i = 0; i < 20; i++) { await loadState(); if (!S.state?.running) break; await wait(3000); }
    }
    await loadData(); await loadState(); refreshAfterState();
  } catch (e) { console.error(e); failed = true; }
  arc.style.transition = 'stroke-dashoffset 0.35s ease-out'; arc.style.strokeDashoffset = '0';
  await wait(450);
  box.classList.remove('busy');
  $('updWhen').textContent = failed ? 'Could not refresh' : '';
}
function refreshAfterState() {
  buildCones(); buildSightings();
  S.volumes.clear(); S.pair = [-1, -1];
  if (S.data) { setTime(S.t); updateStatus(); warmVolumes(); }
  if (S.selCam) selectCam(S.selCam);
}
function updateStatus() {
  const g = S.deck, bits = [];
  // only what matters at a glance; model and run details live in the pipeline view
  if (S.data.model === 'demo') bits.push('Demo data');
  else if (g && g.lclKm != null && g.inversionKm != null && g.inversionKm > g.lclKm) bits.push(`Clouds ${m(g.lclKm)} – ${m(g.inversionKm)}`);
  else bits.push(`Updated ${fmtHM.format(S.data.generated)}`);
  $('status').textContent = bits.join(', ');
}

// ---------- data (re)load
async function loadData() {
  $('status').textContent = 'Loading forecast…';
  try {
    S.data = await loadForecast({ model: pickedModel(), forceDemo: params.has('demo') });
  } catch (e) {
    $('banner').hidden = false; $('banner').className = ''; $('banner').textContent = e.message;
    $('status').textContent = '';
    throw e;
  }
  const v = validate(S.data);
  S.windOk = v.cov.wind >= 0.5;
  if (S.wind) fadeTo('wind', S.windOk);
  S.volumes.clear(); S.pair = [-1, -1];
  buildTimeline();
  const isDemo = S.data.model === 'demo', stale = String(S.data.source).startsWith('stale');
  (isDemo || stale ? show : hide)($('banner'));
  $('banner').classList.add('warn');
  $('banner').textContent = isDemo ? 'Demo mode: synthetic weather, not a forecast' : `Live sources unreachable. Showing the forecast from ${fmtHM.format(S.data.generated)}`;
  setTime(Math.min(Math.max(Date.now(), S.data.times[0]), S.data.times[S.data.times.length - 1]));
  updateStatus();
  warmVolumes();
}

async function init() {
  try {
    S.terrain = await pipe.run('src_terrain', loadTerrain);
    pipe.report('src_terrain', 'ok', `${S.terrain.W}×${S.terrain.H}, max ${Math.round(S.terrain.max * 1000)} m`, pipe.get('src_terrain').ms);
    S.tgrid = terrainGrid(S.terrain.heightAt);
    S.view = await pipe.run('render', async () => createScene($('gl'), S.terrain, await noiseReady));
  } catch (e) {
    $('banner').hidden = false; $('banner').textContent = `Cannot start the 3D map: ${e.message}`;
    $('status').textContent = '';
    throw e;
  }
  S.rig = createCameraRig(THREE, S.view, S.terrain);
  // a tap that only closed a popover does not also hide the panels
  // A tap on a route opens it; a tap beside an open route closes it; any other tap hides the panels.
  S.rig.onTap = (at) => {
    if (!document.body.classList.contains('ready') || performance.now() - popClosedAt < 700) return;
    if (tapTrail(at)) return;
    setCalm(!document.body.classList.contains('calm'));
  };
  S.wind = createWind(THREE, S.terrain, S.tgrid, VOL.nx, VOL.nz);
  S.view.overlay.add(S.wind.mesh);
  pipe.report('sun', 'ok', 'NOAA solar position formulas');
  // static registries
  const getJson = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  S.spots = (await getJson('data/spots.json')).spots;
  S.spots.forEach((sp) => addLabel('spot', sp, `<span class="b"><span class="tv"></span></span><span class="n">${esc(sp.name)}</span>`, () => pickSpot(sp)));
  // a partner brand (brands/brands.js, only with its ?brand= flag) adds its own places, its hotels
  for (const h of window.MWM_BRAND?.places || []) addLabel('home', h, `<span class="b"></span><span class="n">${esc(h.name)}</span>`, () => selectHome(h));
  try { // official walking routes
    const tr = await getJson('data/trails.json');
    S.trails = createTrails(THREE, tr, S.view.surfaceY, S.terrain.heightAt);
    S.view.scene.add(S.trails.group);
    S.trails.setVisible($('lTrails').checked);
    for (const t of S.trails.trails) {
      addLabel('trail', t, `<span class="b">${esc(t.code)}</span><span class="n">${esc(t.name)}</span>`, () => selectTrail(t), { x: t.mid[0], z: t.mid[1] });
    }
  } catch (e) { console.error('trails', e); }
  for (const L of S.labels) if (L.kind === 'trail') L.pill = true;
  try {
    const reg = await pipe.run('src_webcams', () => getJson('data/webcams.json'));
    S.cams = reg.webcams;
    const withDir = S.cams.filter((c) => c.bearing_deg != null).length;
    pipe.report('src_webcams', 'ok', `${S.cams.length} cams, ${withDir} with view direction`, pipe.get('src_webcams').ms);
    buildCams(); buildFeeds();
  } catch { pipe.report('camlayer', 'fail', 'webcam registry missing'); }
  await loadState().catch(console.error);
  await loadData();
  buildCones(); buildSightings();

  // clouds, high cloud, rain and wind are always on; they fade (see fadeLayers) when the code turns
  // one off, as the tests do to look past them (S.layer)
  const cu = S.view.cloudMat.uniforms;
  layerFade('clouds', (v) => { cu.uClouds.value = v; }, 1);
  layerFade('high', (v) => { cu.uHigh.value = v; }, 1);
  layerFade('rain', (v) => { cu.uRainOn.value = v; }, 1);
  layerFade('wind', (v) => S.wind.setShow(v), S.windOk ? 1 : 0);
  S.layer = (key, on) => fadeTo(key, on && (key !== 'wind' || S.windOk));
  $('lCams').onchange = (e) => { camGroup.visible = e.target.checked; $('skyKey').classList.toggle('open', e.target.checked); if (!e.target.checked) selectCam(null); };
  $('windKey').hidden = !S.windOk; // no wind in this forecast: no wind on the map, so no scale for it
  const setFeeds = (on) => { $('lFeeds').checked = on; (on ? show : hide)($('feeds')); document.body.classList.toggle('feeds-open', on); };
  $('lFeeds').onchange = (e) => setFeeds(e.target.checked);
  $('feedsClose').onclick = () => setFeeds(false);
  $('lTrails').onchange = (e) => { S.trails?.setVisible(e.target.checked); if (!e.target.checked) selectTrail(null); };
  S.rig.onClick = (at) => { if (performance.now() - popClosedAt > 700) tapTrail(at); }; // a mouse click on a route opens it
  // the pointer turns into a hand over a route
  let hoverT = 0;
  $('gl').addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || e.buttons || !S.trails?.on || performance.now() - hoverT < 60) return;
    hoverT = performance.now();
    $('gl').classList.toggle('over-trail', !!pickTrail(e));
  }, { passive: true });
  $('reload').onclick = updateNow;
  setInterval(() => {
    if (S.playing) return;
    loadState().then(refreshAfterState).catch(console.error);
    if (Date.now() - S.data.generated > 65 * 60000) loadData().catch(console.error);
  }, 10 * 60000);

  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) S.rig.intro();
  const gl = $('gl');
  gl.addEventListener('pointerdown', () => gl.classList.add('dragging'));
  addEventListener('pointerup', () => gl.classList.remove('dragging'));
  let shown = 0;
  // one gentle hint for first-time visitors, gone at the first touch
  let hinted = false;
  try { hinted = localStorage.getItem('mwm-hint') === '1'; } catch { /* private mode */ }
  if (!hinted) {
    const touch = matchMedia('(pointer: coarse)').matches;
    $('hint').textContent = touch ? 'Drag to move, pinch to zoom, tap the map to hide the panels' : 'Drag to move, pinch or scroll to zoom, slide two fingers or right-drag to turn';
    setTimeout(() => $('hint').classList.add('on'), 4200);
    const off = () => { $('hint').classList.remove('on'); try { localStorage.setItem('mwm-hint', '1'); } catch { /* ignore */ } };
    gl.addEventListener('pointerdown', off, { once: true }); gl.addEventListener('wheel', off, { once: true, passive: true });
    S.rig.onGrab = () => { off(); S.rig.onGrab = null; };
    setTimeout(off, 16000);
  }
  gl.addEventListener('dblclick', (ev) => S.rig.zoom(-5.5, ev));
  let last = performance.now(), prev = last, lastHeading = -1;
  // [cloud buffer pixels per CSS pixel, share of full screen resolution], richest first
  const QUALITY = [[1, 1], [0.85, 1], [0.72, 1], [0.6, 1], [0.5, 1], [0.42, 1], [0.42, 0.8], [0.36, 0.67]];
  const gov = createGovernor({ levels: QUALITY.length, start: 2, explore: 5 }); // past 5 the screen resolution drops too
  let level = 2, pointers = 0, lastInput = 0;
  const input = () => { lastInput = performance.now(); };
  addEventListener('pointerdown', () => { pointers++; input(); }, true);
  for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { pointers = Math.max(0, pointers - 1); input(); }, true);
  for (const e of ['wheel', 'gesturechange']) addEventListener(e, input, { capture: true, passive: true });
  addEventListener('pointermove', (e) => { if (!e.buttons && e.pointerType === 'mouse') pointers = 0; else input(); }, { capture: true, passive: true });
  addEventListener('blur', () => { pointers = 0; });
  const touching = () => pointers > 0 || performance.now() - lastInput < 600 || S.rig.busy; // fingers down, or the camera still gliding
  const needle = $('needle');
  $('compass').onclick = () => S.rig.faceNorth();
  const { cloudMat } = S.view;
  const tick = (now) => {
    const dt = Math.min(now - last, 100); last = now;
    if (S.playing) {
      const end = S.data.times[S.data.times.length - 1];
      setTime(S.t >= end ? S.t0 : S.t + dt * 1200); // 20 forecast-minutes per second
    }
    cloudMat.uniforms.uClock.value = (now / 1000) * 0.35;
    S.wind.update(dt);
    S.trails?.update(dt, S.view.renderer);
    fadeLayers(dt);
    S.rig.update(dt);
    const h = S.rig.heading();
    if (Math.abs(h - lastHeading) > 0.15) { needle.style.transform = `rotate(${h.toFixed(1)}deg)`; lastHeading = h; }
    S.view.render();
    updateLabels(dt);
    if (shown < 8 && ++shown === 8) liftVeil(); // lift the veil once real frames are flowing steadily
    // keep motion smooth: draw less detail when the GPU can't keep up, more when it can
    // (it waits until the welcome screen and the panels' entrance have finished: they are not the clouds' doing)
    const lv = liftedAt && now - liftedAt > 3200 ? gov.frame(now - prev, !touching()) : gov.level; prev = now;
    if (lv !== level) { level = lv; S.quality = lv; S.view.setQuality(...QUALITY[lv]); }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  pipe.report('render', 'ok', 'WebGL2 ray-marched volume');
}

let liftedAt = 0;
// The panels' entrance animations are dropped one by one as each finishes (all at once would cost a
// frame), so showing a panel again later never replays its entrance.
const introEls = () => [...document.querySelectorAll('#top .statusline, #top .actions'), ...['timeline', 'credits', 'compass'].map($)];
const settleIntro = () => introEls().forEach((el) => { el.style.animation = 'none'; });
// Move `el` by a GPU transform so that its part `from` lands exactly on `to`, scaling about from's corner.
function glide(el, from, to) {
  if (!(from.width > 0 && to.width > 0)) return false;
  const box = el.getBoundingClientRect();
  el.style.transformOrigin = `${from.left - box.left}px ${from.top - box.top}px`;
  el.style.transform = `translate3d(${to.left - from.left}px, ${to.top - from.top}px, 0) scale(${to.width / from.width})`;
  return true;
}
function liftVeil() {
  const veil = $('veil');
  // the rooster and the name glide up into the corner and hand over to the corner's own, and the
  // photo dissolves into the map; with a partner brand (brands/brands.js) its logo flies instead,
  // landing on the corner's own
  const bird = veil.querySelector('.veil-birdbox'), word = veil.querySelector('.veil-word');
  const from = bird.querySelector('.wm0') || bird, to = document.querySelector('#top .logo') || document.querySelector('#top [data-branded] .wm0');
  const flies = !!to && glide(bird, from.getBoundingClientRect(), to.getBoundingClientRect());
  if (word && !glide(word, word.getBoundingClientRect(), document.querySelector('#top .name').getBoundingClientRect())) word.style.opacity = '0';
  veil.classList.add('gone');
  document.body.classList.add('ready');
  liftedAt = performance.now();
  introEls().forEach((el) => el.addEventListener('animationend', () => { el.style.animation = 'none'; }, { once: true }));
  setTimeout(settleIntro, 3000); // ones that never showed (hidden on a small screen)
  // hand over to the corner once it has landed (at once if the corner is hidden): when the glide has
  // truly ended, so a slow frame never hands over a pixel short of the corner; the timer is a fallback
  const land = () => { bird.removeEventListener('transitionend', ended); clearTimeout(veil._land); veil.classList.add('landed'); document.body.classList.add('landed'); };
  const ended = (e) => { if (e.target === bird && e.propertyName === 'transform') land(); };
  clearTimeout(veil._land);
  if (flies) { bird.addEventListener('transitionend', ended); veil._land = setTimeout(land, 1300); } else veil._land = setTimeout(land, 300);
  // then take the veil out of the page so its looping animations stop costing frames
  setTimeout(() => { veil.style.display = 'none'; }, 1700);
  usage.ready(performance.now());
}
S.liftVeil = liftVeil; // the welcome checks replay the glide (test/ui/lib/welcomechecks.js)
init().catch((e) => { console.error(e); liftVeil(); if ($('banner').hidden) { $('banner').hidden = false; $('banner').textContent = `Error: ${e.message}`; } });
