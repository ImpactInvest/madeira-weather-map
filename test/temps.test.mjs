import test from 'node:test';
import assert from 'node:assert/strict';
import { tempAt, fmtTemp } from '../src/temps.js';
import { GRID_NX, GRID_NY, LEVELS } from '../src/config.js';
import { gridPoints } from '../src/openmeteo.js';
import { demoData } from '../src/demo.js';

// a forecast where every grid point has the same 2 m temperature and profile
function flat({ t2 = 18, elev = 0, profile = null }) {
  const times = [0, 3600000];
  const points = gridPoints().map((p) => {
    const h = { temperature_2m: [t2, t2 + 2] };
    if (profile) for (const l of LEVELS) { const [z, t] = profile(l); h[`geopotential_height_${l}hPa`] = [z, z]; h[`temperature_${l}hPa`] = [t, t + 2]; }
    return { ...p, elev, h };
  });
  return { times, points };
}
const STD = { 1000: 110, 950: 540, 925: 770, 900: 1000, 850: 1480, 800: 1980, 700: 3080, 600: 4320, 500: 5750, 400: 7400, 300: 9400 };

test('at the grid point height the 2 m temperature comes back', () => {
  assert.equal(Math.round(tempAt(flat({}), 0, 0, -16.9, 32.7, 2) * 10) / 10, 18);
});
test('blends the two forecast hours', () => {
  assert.equal(Math.round(tempAt(flat({}), 0, 0.5, -16.9, 32.7, 2) * 10) / 10, 19);
});
test('without a profile a peak is colder by the standard lapse rate', () => {
  const t = tempAt(flat({}), 0, 0, -16.93, 32.74, 1802);
  assert.ok(Math.abs(t - (18 - 6.5 * 1.8)) < 0.05, String(t));
});
test('an inversion keeps the peaks warmer than the lapse rate says', () => {
  // cools 6 °C/km to 1 km, then warms 4 °C up to 1.5 km, then cools again
  const prof = (l) => { const z = STD[l]; const t = z < 1000 ? 18 - 6 * z / 1000 : z < 1500 ? 12 + 8 * (z - 1000) / 1000 : 16 - 6.5 * (z - 1500) / 1000; return [z, t]; };
  const t = tempAt(flat({ profile: prof }), 0, 0, -16.93, 32.74, 1800);
  assert.ok(t > 18 - 6.5 * 1.8 + 3, `peak ${t.toFixed(1)} should be well above the lapse-rate value`);
  assert.ok(t < 18, 'but still cooler than the coast');
});
test('no temperature in the forecast gives null', () => {
  const d = flat({}); for (const p of d.points) delete p.h.temperature_2m;
  assert.equal(tempAt(d, 0, 0, -16.9, 32.7, 100), null);
});
test('the demo forecast has temperatures, cooler on the peaks', () => {
  const d = demoData(Date.parse('2026-12-10T15:00:00Z'));
  const coast = tempAt(d, 6, 0, -17.229, 32.757, 10), peak = tempAt(d, 6, 0, -16.9289, 32.7356, 1818);
  assert.ok(coast > 12 && coast < 26, String(coast));
  assert.ok(peak < coast - 4, `${peak} vs ${coast}`);
  assert.equal(d.points.length >= GRID_NX * GRID_NY, true);
});
test('written as whole degrees with a true minus', () => {
  assert.equal(fmtTemp(14.4), '14°');
  assert.equal(fmtTemp(-2.6), '−3°');
  assert.equal(fmtTemp(-0.3), '0°');
  assert.equal(fmtTemp(null), '');
});
