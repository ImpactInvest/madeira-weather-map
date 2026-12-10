// The night sky's moon and stars are where they really are, seen from Madeira.
// Reference values from astronomy-engine 2.1.19 (topocentric, no refraction), at 32.75 N, 16.95 W.
import test from 'node:test';
import assert from 'node:assert/strict';
import { moonState, starMatrix, starColor } from '../src/sky.js';
import { STARS } from '../src/starcat.js';

const LAT = 32.75, LON = -16.95;
const angle = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test('the moon stands where it really is, lit as it really is', () => {
  const ref = [
    ['2026-12-10T18:45:00Z', 3.199, 234.341, 0.0283], // a two-day-old crescent low in the west after sunset
    ['2026-12-18T00:40:00Z', 13.662, 267.014, 0.5823], // just past first quarter, setting
    ['2026-12-24T19:40:00Z', 9.539, 65.956, 0.9904], // Christmas Eve full moon rising
    ['2027-03-03T03:00:00Z', -19.852, 109.035, 0.2388], // below the horizon
    ['2026-07-01T22:00:00Z', 1.787, 118.871, 0.966],
  ];
  for (const [iso, alt, az, illum] of ref) {
    const m = moonState(Date.parse(iso), LAT, LON);
    assert.ok(Math.abs(m.altitude - alt) < 0.15, `${iso} altitude ${m.altitude} vs ${alt}`);
    assert.ok(angle(m.azimuth, az) * Math.cos((alt * Math.PI) / 180) < 0.15, `${iso} azimuth ${m.azimuth} vs ${az}`);
    assert.ok(Math.abs(m.illum - illum) < 0.005, `${iso} lit ${m.illum} vs ${illum}`);
    assert.ok(Math.abs(Math.hypot(...m.dir) - 1) < 1e-9);
  }
});

test('phases: new on 9 Dec 2026, first quarter 17 Dec, full 24 Dec', () => {
  const at = (iso) => moonState(Date.parse(iso), LAT, LON);
  assert.ok(at('2026-12-09T00:52:00Z').illum < 0.01);
  const q = at('2026-12-17T05:43:00Z');
  assert.ok(Math.abs(q.illum - 0.5) < 0.02 && q.waxing);
  const f = at('2026-12-24T01:28:00Z');
  assert.ok(f.illum > 0.995);
  assert.equal(at('2026-12-27T00:00:00Z').waxing, false);
});

test('stars: Sirius, Vega and Polaris where they stand on 10 Dec 2026, 23:00 UTC', () => {
  const ms = Date.UTC(2026, 11, 10, 23, 0);
  const look = (raDeg, decDeg, M = starMatrix(ms, LAT, LON)) => {
    const r = (raDeg * Math.PI) / 180, d = (decDeg * Math.PI) / 180;
    const v = [Math.cos(d) * Math.cos(r), Math.cos(d) * Math.sin(r), Math.sin(d)];
    const w = [0, 1, 2].map((i) => M[i] * v[0] + M[3 + i] * v[1] + M[6 + i] * v[2]);
    return { alt: (Math.asin(w[1]) * 180) / Math.PI, az: ((Math.atan2(w[0], -w[2]) * 180) / Math.PI + 360) % 360 };
  };
  for (const [ra, dec, alt, az] of [[101.287, -16.716, 18.614, 125.317], [279.235, 38.784, -3.837, 322.182], [37.95, 89.264, 33.373, 359.987]]) {
    const s = look(ra, dec);
    assert.ok(Math.abs(s.alt - alt) < 0.05 && angle(s.az, az) * Math.cos((alt * Math.PI) / 180) < 0.05, JSON.stringify([s, alt, az]));
  }
  // the pole star sits at the latitude's height over due north, all night
  for (let h = 0; h < 24; h += 3) {
    const p = look(37.95, 89.264, starMatrix(ms + h * 3600000, LAT, LON));
    assert.ok(Math.abs(p.alt - LAT) < 1.0);
  }
});

test('the catalogue holds the bright stars, with sane colours', () => {
  assert.equal(STARS.length % 4, 0);
  const n = STARS.length / 4;
  assert.ok(n > 1500 && n < 2500, `${n} stars`);
  let sirius = false;
  for (let i = 0; i < n; i++) if (STARS[i * 4 + 2] === -146) sirius = true;
  assert.ok(sirius, 'Sirius (mag -1.46) is in');
  const red = starColor(3300), blue = starColor(25000);
  assert.ok(red[0] > red[2] && blue[2] > blue[0]);
});
