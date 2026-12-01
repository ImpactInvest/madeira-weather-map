import test from 'node:test';
import assert from 'node:assert/strict';
import { sunEvents, sunPosition } from '../src/sun.js';
import { demoData } from '../src/demo.js';
import { buildVolume, terrainGrid, sampleVolume, columnState, lclAglKm, deckAt, VOL, levelHeightKm } from '../src/cloudfield.js';
import { metarBase } from '../src/compare.js';
import { GRID_NX, GRID_NY, HALF_X, HALF_Z } from '../src/config.js';

const flat = terrainGrid(() => 0);
const hill = terrainGrid((x, z) => Math.max(0, 1.6 - Math.hypot(x + 10, z) / 12));

// A forecast with one known cloud layer everywhere, so results can be checked by hand.
function uniformForecast({ baseKm = 0.9, topKm = 1.5, cover = 100 } = {}) {
  const d = demoData(Date.UTC(2026, 5, 1, 12));
  const z = { 1000: 110, 950: 540, 925: 770, 900: 1000, 850: 1480, 800: 1980, 700: 3080, 600: 4320, 500: 5750, 400: 7400, 300: 9400 };
  for (const p of d.points) {
    p.elev = 0;
    for (const [l, zm] of Object.entries(z)) {
      const inLayer = zm / 1000 >= baseKm - 0.2 && zm / 1000 <= topKm;
      p.h[`relative_humidity_${l}hPa`] = d.times.map(() => (inLayer ? 99 : zm / 1000 < baseKm ? 70 : 20));
      p.h[`temperature_${l}hPa`] = d.times.map(() => 20 - 6.5 * (zm / 1000) + (zm / 1000 > topKm ? 6 : 0));
    }
    p.h.temperature_2m = d.times.map(() => 20); p.h.dew_point_2m = d.times.map(() => 13);
    p.h.cloud_cover_low = d.times.map(() => cover); p.h.cloud_cover_mid = d.times.map(() => 0); p.h.cloud_cover_high = d.times.map(() => 0);
  }
  return d;
}

test('sunset in Funchal on 1 Dec 2026 is close to 18:00 UTC', () => {
  const t0 = Date.UTC(2026, 11, 1);
  const set = sunEvents(t0, t0 + 86400000, 32.65, -16.91).find((e) => e.type === 'sunset');
  assert.ok(Math.abs(set.t - Date.UTC(2026, 11, 1, 18, 0)) < 4 * 60000);
  assert.ok(Math.abs(sunPosition(Date.UTC(2026, 11, 1, 13), 32.65, -16.91).azimuth - 181) < 2);
});

test('lifting condensation level: 125 m per kelvin of dew-point spread', () => {
  assert.ok(Math.abs(lclAglKm(20, 13) - 0.875) < 0.06);
  assert.equal(lclAglKm(20, 20), 0);
  assert.equal(lclAglKm(null, 10), null);
});

test('cloud layer ends up at the heights the forecast implies, in every part of the volume', () => {
  const d = uniformForecast();
  const { data } = buildVolume(d, 3, flat, { orographic: false });
  for (const [x, z] of [[0, 0], [-HALF_X * 0.8, -HALF_Z * 0.8], [HALF_X * 0.8, HALF_Z * 0.8], [-40, 30], [35, -25]]) {
    assert.ok(sampleVolume(data, x, z, 1.2) > 0.8, `cloud expected at 1.2 km at (${x}, ${z})`);
    assert.ok(sampleVolume(data, x, z, 0.3) < 0.05, `clear air expected at 0.3 km at (${x}, ${z})`);
    assert.ok(sampleVolume(data, x, z, 2.6) < 0.05, `clear air expected at 2.6 km at (${x}, ${z})`);
    const deck = deckAt(data, x, z);
    assert.ok(deck && deck.base > 0.55 && deck.base < 1.15 && deck.top > 1.2 && deck.top < 1.95, JSON.stringify(deck));
  }
});

test('inversion and cloud base are diagnosed from the profile', () => {
  const s = columnState(uniformForecast().points[0], 3);
  assert.ok(s.zi > 1.3 && s.zi < 2.1, `inversion ${s.zi}`);
  assert.ok(Math.abs(s.lcl - 0.875) < 0.08, `lcl ${s.lcl}`);
});

test('observed height correction moves the deck by that amount', () => {
  const d = uniformForecast();
  const a = deckAt(buildVolume(d, 3, flat, { orographic: false }).data, 0, 0);
  const b = deckAt(buildVolume(d, 3, flat, { orographic: false, baseShiftKm: 0.3 }).data, 0, 0);
  assert.ok(Math.abs(b.base - a.base - 0.3) < 0.12, `${a.base} -> ${b.base}`);
});

test('terrain: no cloud inside the mountain, and wind lifts humid air into cloud on the windward slope', () => {
  const d = uniformForecast({ cover: 0 });
  for (const p of d.points) { // humid but cloud-free marine layer, steady wind from the north-east
    for (const l of [1000, 950, 925, 900]) p.h[`relative_humidity_${l}hPa`] = d.times.map(() => 88);
    for (const l of ['10m', '925hPa', '850hPa']) { p.h[`wind_speed_${l}`] = d.times.map(() => 9); p.h[`wind_direction_${l}`] = d.times.map(() => 45); }
  }
  const off = buildVolume(d, 3, hill, { orographic: false }).data, on = buildVolume(d, 3, hill, { orographic: true }).data;
  assert.equal(sampleVolume(on, -10, 0, 0.5), 0, 'voxel inside the mountain must be empty');
  const windward = [-10 + 4, -4], lee = [-10 - 4, 4]; // upper north-east and south-west slopes
  const col = (v, [x, z]) => Math.max(...[1.2, 1.35, 1.5, 1.65, 1.8].map((h) => sampleVolume(v, x, z, h)));
  assert.ok(col(off, windward) < 0.05, 'no cloud without the terrain effect');
  assert.ok(col(on, windward) > 0.3, `cap cloud expected on the windward slope, got ${col(on, windward)}`);
  assert.ok(col(on, windward) > col(on, lee) + 0.15, 'windward side must be cloudier than the lee');
});

test('volume layout matches the vertical level table', () => {
  assert.equal(buildVolume(uniformForecast(), 3, flat, {}).data.length, VOL.nx * VOL.nv * VOL.nz * 2);
  assert.ok(levelHeightKm(0) < 0.01 && levelHeightKm(VOL.nv - 1) > 11);
  assert.equal(GRID_NX * GRID_NY, 63);
});

test('airport cloud base: lowest significant layer, feet above ground to km above sea level', () => {
  const b = metarBase({ elev: 54, clouds: [{ cover: 'FEW', base: 1300 }, { cover: 'BKN', base: 3000 }] });
  assert.equal(b.cover, 'BKN'); assert.ok(Math.abs(b.km - 0.968) < 0.01); assert.equal(b.strong, true);
  assert.equal(metarBase({ elev: 54, clouds: [] }), null);
});
