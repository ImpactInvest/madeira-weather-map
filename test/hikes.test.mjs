import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gradeOf, hikeWeather, lineDay } from '../src/hikes.js';
import { GRID_NX, GRID_NY, FAR_POINTS, LEVELS } from '../src/config.js';

const trails = JSON.parse(readFileSync(new URL('../data/trails.json', import.meta.url))).trails;

test('every route in the app has a grade', () => {
  for (const t of trails) assert.ok(gradeOf(t), `${t.code} ${t.island}`);
});
test('official grades as published, and Porto Santo is not mixed up with Madeira', () => {
  const g = (code, island = 'Madeira') => gradeOf({ code, island });
  assert.deepEqual(g('PR 17'), { grade: 'hard', likely: false });
  assert.deepEqual(g('PR 11'), { grade: 'easy', likely: false });
  assert.deepEqual(g('PR 1'), { grade: 'medium', likely: false });
  assert.deepEqual(g('PR 2', 'Porto Santo'), { grade: 'easy', likely: false });
  assert.equal(g('PR 2').grade, 'medium');
  assert.equal(g('PR 6.7').likely, true);
  assert.equal(g('PR 99'), null);
});

// a forecast with the same weather everywhere, hour by hour from midnight UTC (Madeira is UTC+0 in winter)
const T0 = Date.UTC(2026, 11, 9, 0);
function forecast({ rain = 0, wind = 3, wind850 = 5, rh = 60 } = {}) {
  const n = 72, times = Array.from({ length: n }, (_, k) => T0 + k * 3600000);
  const h = { precipitation: Array(n).fill(rain), wind_speed_10m: Array(n).fill(wind), wind_speed_850hPa: Array(n).fill(wind850) };
  LEVELS.forEach((l, i) => { h[`geopotential_height_${l}hPa`] = Array(n).fill(100 + i * 700); h[`relative_humidity_${l}hPa`] = Array(n).fill(rh); });
  return { times, points: Array.from({ length: GRID_NX * GRID_NY + FAR_POINTS.length }, () => ({ h })) };
}
const pico = { lon: -16.94, lat: 32.76, highM: 1860 }, coast = { lon: -16.85, lat: 32.65, highM: 300 };
const noon = T0 + 12 * 3600000, now = T0 + 9 * 3600000;

test('a dry, calm day says so', () => {
  const w = hikeWeather(forecast(), pico, noon, now);
  assert.equal(w.level, 0); assert.equal(w.text, 'Dry and calm today');
});
test('heavy rain makes a route harder', () => {
  const w = hikeWeather(forecast({ rain: 2 }), coast, noon, now);
  assert.equal(w.level, 2); assert.match(w.text, /^Heavy rain today/);
});
test('showers make paths slippery', () => {
  assert.match(hikeWeather(forecast({ rain: 0.3 }), coast, noon, now).text, /^Showers today: paths will be slippery/);
});
test('the free-air wind counts on the tops, not on the coast', () => {
  const f = forecast({ wind: 4, wind850: 22 });
  assert.equal(hikeWeather(f, pico, noon, now).level, 2);
  assert.match(hikeWeather(f, pico, noon, now).text, /strong wind on the tops today/i);
  assert.equal(hikeWeather(f, coast, noon, now).level, 0);
});
test('a summit in cloud is named, a low route is not', () => {
  const f = forecast({ rh: 99 });
  assert.match(hikeWeather(f, pico, noon, now).text, /^In cloud at the top today/);
  assert.equal(hikeWeather(f, coast, noon, now).level, 0);
});
test('tomorrow and later days are named', () => {
  assert.equal(hikeWeather(forecast(), pico, noon + 86400000, now).when, 'tomorrow');
  assert.equal(hikeWeather(forecast(), pico, noon + 2 * 86400000, now).when, 'on Friday');
});
test('a day the forecast does not cover gets no line', () => {
  assert.equal(hikeWeather(forecast(), pico, noon + 5 * 86400000, now), null);
  assert.equal(hikeWeather(null, pico, noon, now), null);
});
test('in the evening, once the walking hours are over, the line is about tomorrow', () => {
  const f = forecast(), late = T0 + 21 * 3600000;
  const h = f.points[0].h; // one shared column; the forecast starts at 16:00, as at 22:00 with 6 past hours
  f.times = f.times.slice(16); for (const k in h) h[k] = h[k].slice(16);
  assert.equal(h.precipitation.length, f.times.length);
  const w = hikeWeather(f, pico, late, late);
  assert.equal(w.when, 'tomorrow'); assert.equal(w.text, 'Dry and calm tomorrow');
});
test('an evening on the timeline always looks one day ahead', () => {
  const f = forecast(), eve = T0 + 20 * 3600000; // the whole of today is in this forecast
  assert.equal(hikeWeather(f, pico, eve, T0).when, 'tomorrow');
  assert.equal(hikeWeather(f, pico, eve + 86400000, T0).when, 'on Friday');
  assert.equal(hikeWeather(f, pico, T0 + 17 * 3600000, T0).when, 'today');
});
test('an evening and the night after it share one line-day', () => {
  assert.equal(lineDay(T0 + 20 * 3600000), lineDay(T0 + 24.2 * 3600000));
  assert.equal(lineDay(T0 + 20 * 3600000), '2026-12-10');
  assert.equal(lineDay(T0 + 17.9 * 3600000), '2026-12-09');
});
