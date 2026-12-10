import test from 'node:test';
import assert from 'node:assert/strict';
import { dayOutlook, ordered, mapsUrl, PLACES, GROUPS, dayKey } from '../src/rainy.js';
import { gridPoints, farPoints } from '../src/openmeteo.js';

// a forecast of 48 hours from local midnight (Madeira is on UTC in December) with rain(lat, hour) in mm/h
function forecast(rain) {
  const t0 = Date.UTC(2026, 11, 10, 0);
  const times = Array.from({ length: 48 }, (_, i) => t0 + i * 3600000);
  const points = [...gridPoints(), ...farPoints()].map((p) => ({ lat: p.lat, lon: p.lon, h: { precipitation: times.map((t, i) => rain(p.lat, i % 24, p.lon)) } }));
  return { times, points, t0 };
}
const noon = (d) => d.t0 + 12 * 3600000;

test('a dry day is not a rainy day', () => {
  const d = forecast(() => 0);
  const o = dayOutlook(d, noon(d));
  assert.equal(o.wet, false);
  assert.equal(o.key, '2026-12-10');
});
test('steady rain over the mountains and the north, with a dry south coast, is a rainy day that sends people south', () => {
  const d = forecast((lat, h) => (lat > 32.7 && h >= 10 && h <= 15 ? 1.2 : 0));
  const o = dayOutlook(d, noon(d));
  assert.equal(o.wet, true);
  assert.equal(o.southDry, true);
  const see = ordered(o).find((g) => g.id === 'see').places;
  const firstNorth = see.findIndex((p) => p.side === 'north');
  assert.ok(see.slice(firstNorth).every((p) => p.side === 'north'), 'north side places come last');
});
test('rain everywhere is a rainy day with no dry side', () => {
  const o = dayOutlook(forecast((lat, h) => (h >= 9 ? 0.8 : 0)), Date.UTC(2026, 11, 10, 12));
  assert.equal(o.wet, true);
  assert.equal(o.southDry, false);
});
test('a shower or two, or rain only at night, is not a rainy day', () => {
  assert.equal(dayOutlook(forecast((lat, h) => (h === 11 ? 0.5 : 0)), Date.UTC(2026, 11, 10, 12)).wet, false);
  assert.equal(dayOutlook(forecast((lat, h) => (h < 7 || h > 20 ? 3 : 0)), Date.UTC(2026, 11, 10, 12)).wet, false);
});
test('rain over Porto Santo or far out at sea does not count', () => {
  const o = dayOutlook(forecast((lat, h, lon) => (lon > -16.6 || lat > 32.95 || lat < 32.55 ? 5 : 0)), Date.UTC(2026, 11, 10, 12));
  assert.equal(o.wet, false);
});
test('each day is read on its own, and a day missing from the forecast gives no answer', () => {
  const d = forecast(() => 0);
  d.points.forEach((p) => { if (p.lat > 32.7) for (let i = 24 + 9; i <= 24 + 18; i++) p.h.precipitation[i] = 2; });
  assert.equal(dayOutlook(d, noon(d)).wet, false);
  assert.equal(dayOutlook(d, noon(d) + 86400000).wet, true);
  assert.equal(dayOutlook(d, noon(d) + 3 * 86400000), null);
  assert.equal(dayOutlook(null, noon(d)), null);
});
test('missing precipitation is read as dry, not as an error', () => {
  const d = forecast(() => 0);
  d.points.forEach((p) => { delete p.h.precipitation; });
  assert.equal(dayOutlook(d, noon(d)).wet, false);
});
test('days follow Madeira time, summer time included', () => {
  assert.equal(dayKey(Date.UTC(2026, 6, 10, 23, 30)), '2026-07-11'); // 00:30 WEST
  assert.equal(dayKey(Date.UTC(2026, 11, 10, 23, 30)), '2026-12-10');
});
test('every place belongs to a group, has a town and a short description, and gives directions in Google Maps', () => {
  const ids = new Set(GROUPS.map((g) => g.id));
  const names = new Set();
  for (const g of GROUPS) assert.ok(g.icon && g.title, g.id);
  for (const p of PLACES) {
    assert.ok(ids.has(p.group), p.name);
    assert.ok(p.town && p.about && p.about.length >= 40 && p.about.length <= 220, `${p.name}: ${p.about && p.about.length}`);
    assert.ok(['north', 'south'].includes(p.side));
    assert.ok(!names.has(p.name)); names.add(p.name);
    assert.ok(!/[—·]/.test(p.name + p.about + (p.place || '')), 'no long dashes or middle dots');
    const u = new URL(mapsUrl(p));
    assert.equal(u.host, 'www.google.com');
    assert.equal(u.pathname, '/maps/dir/');
    assert.equal(u.searchParams.get('api'), '1');
    assert.ok(u.searchParams.get('destination').startsWith(p.place || p.name));
    if (p.url) assert.equal(new URL(p.url).protocol, 'https:');
    assert.ok(Array.isArray(p.photos) && p.photos.length <= 2);
  }
  for (const id of ids) assert.ok(PLACES.some((p) => p.group === id), id);
  assert.ok(PLACES.filter((p) => p.group === 'poncha').length >= 4);
  assert.ok(PLACES.filter((p) => p.group === 'spa').length >= 3);
  assert.ok(PLACES.some((p) => /kart/i.test(p.name)));
  assert.ok(PLACES.some((p) => /Casino/.test(p.name)));
  assert.equal(ordered(null).reduce((n, g) => n + g.places.length, 0), PLACES.length);
});
test('in the evening the guide plans for the next day', async () => {
  const { planDay } = await import('../src/rainy.js');
  assert.equal(dayKey(planDay(Date.UTC(2026, 11, 10, 14))), '2026-12-10');
  assert.equal(dayKey(planDay(Date.UTC(2026, 11, 10, 19, 30))), '2026-12-11');
  assert.equal(dayKey(planDay(Date.UTC(2026, 11, 10, 23, 59))), '2026-12-11');
  assert.equal(dayKey(planDay(Date.UTC(2026, 11, 10, 0, 30))), '2026-12-10');
});
test('drizzle on the peaks, as on most days, is not a rainy day', () => {
  const o = dayOutlook(forecast((lat, h) => (lat > 32.7 && h >= 9 && h <= 14 ? 0.25 : 0)), Date.UTC(2026, 11, 10, 12));
  assert.equal(o.wet, false, JSON.stringify(o)); // a morning of light drizzle
  const p = dayOutlook(forecast((lat, h) => (lat > 32.7 && h >= 10 && h <= 11 ? 0.6 : 0)), Date.UTC(2026, 11, 10, 12));
  assert.equal(p.wet, false, JSON.stringify(p)); // one passing shower
});
