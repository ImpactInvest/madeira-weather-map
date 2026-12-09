import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feeFor, quote, netMargin, windowsFor, madeiraTime, openWindows, nextDays, euro, skyAt } from '../src/tickets.js';

const T = (code, island = 'Madeira') => ({ code, island });
const DEC = Date.UTC(2026, 11, 9), MAY27 = Date.UTC(2027, 4, 1);

test('fees follow Portaria 48/2026 now and the April 2027 table after', () => {
  assert.equal(feeFor(T('PR 6'), 'rija', DEC), 4.5);
  assert.equal(feeFor(T('PR 1'), 'rija', DEC), 4.5);
  assert.equal(feeFor(T('PR 1'), 'full', DEC), 10.5);
  assert.equal(feeFor(T('PR 1', 'Porto Santo'), 'full', DEC), 4.5);
  assert.equal(feeFor(T('PR 18'), 'rija', MAY27), 7.5);
  assert.equal(feeFor(T('PR 9'), 'rija', MAY27), 15);
  assert.equal(feeFor(T('PR 6.2'), 'rija', MAY27), 18);
  assert.equal(feeFor(T('PR 1'), 'full', MAY27), 18);
  assert.equal(feeFor(T('PR 8'), 'rija', MAY27), 18);
  assert.equal(feeFor(T('PR 13'), 'rija', MAY27), 7.5);
});

test('a quote adds €2 per paying hiker, in whole cents', () => {
  const q = quote(T('PR 6'), { adults: 3, at: DEC });
  assert.deepEqual(q, { each: 650, fee: 1350, service: 600, total: 1950 });
  assert.equal(euro(q.total), '€19.50');
});

test('the €2 booking fee leaves money after VAT and card fees, even on one ticket and a foreign card', () => {
  assert.ok(netMargin(650, 200, 'eea') > 120, 'one hiker, EEA card');
  assert.ok(netMargin(650, 200, 'intl') > 110, 'one hiker, international card');
  assert.ok(netMargin(2050, 200, 'intl') > 70, 'one hiker on an €18 trail from April 2027, international card');
  assert.ok(netMargin(500, 50, 'intl') < 1, 'the old 50 cents kept nothing on a foreign card');
});

test('entry windows are every 30 minutes in Madeira time, summer and winter', () => {
  assert.deepEqual(windowsFor(T('PR 9')).slice(0, 3), [8, 8.5, 9]);
  assert.equal(windowsFor(T('PR 1'), 'full')[0], 7);
  assert.equal(new Date(madeiraTime('2026-12-12', 9)).toISOString(), '2026-12-12T09:00:00.000Z');
  assert.equal(new Date(madeiraTime('2027-07-12', 9.5)).toISOString(), '2027-07-12T08:30:00.000Z');
});

test('past and imminent windows are left out; days run from today', () => {
  const now = madeiraTime('2026-12-09', 10.2);
  const w = openWindows(T('PR 6'), '2026-12-09', { now, full: () => false });
  assert.equal(w[0].h, 11);
  assert.equal(nextDays(now)[0], '2026-12-09');
  assert.equal(nextDays(now).length, 14);
});

test('the sky at a route comes from the nearest forecast column', () => {
  const data = { times: [0, 3600000], points: [
    { lon: -17, lat: 32.7, h: { precipitation: [0, 1], cloud_cover_low: [10, 0], cloud_cover_mid: [0, 0] } },
    { lon: -16, lat: 32.7, h: { precipitation: [0, 0], cloud_cover_low: [90, 90], cloud_cover_mid: [0, 0] } }] };
  assert.equal(skyAt(data, -16.95, 32.7, 0), 'clear');
  assert.equal(skyAt(data, -16.95, 32.7, 3600000), 'rain');
  assert.equal(skyAt(data, -16.1, 32.7, 0), 'cloud');
  assert.equal(skyAt(data, -16.1, 32.7, 7200001), null);
});

import { detailsProblem, windowsWithPlaces, headcount } from '../src/tickets.js';
test('the details SIMplifica needs are checked before paying', () => {
  const ok = { name: 'Ana Silva', email: 'ana@example.com', country: 'Portugal', nif: '', agree: true };
  assert.equal(detailsProblem(ok), null);
  assert.equal(detailsProblem({ ...ok, name: 'Ana' }), 'name');
  assert.equal(detailsProblem({ ...ok, email: 'ana@' }), 'email');
  assert.equal(detailsProblem({ ...ok, country: '' }), 'country');
  assert.equal(detailsProblem({ ...ok, nif: '12345' }), 'nif');
  assert.equal(detailsProblem({ ...ok, nif: '123 456 789' }), null);
  assert.equal(detailsProblem({ ...ok, agree: false }), 'agree');
});
test('a window is open only with a place for everyone in the group', () => {
  const now = madeiraTime('2026-12-09', 6);
  const places = new Map([[8, 3], [8.5, 0], [9, 10]]);
  const w = windowsWithPlaces(T('PR 9'), '2026-12-10', places, { now, need: headcount({ adults: 2, kids: 2 }) });
  assert.deepEqual(w.filter((x) => x.ok).map((x) => x.h), [9]);
});

import { bookable, resourceId, parseIntervals } from '../src/tickets.js';
test('tickets only for routes SIMplifica books, by its own resource id', () => {
  assert.equal(resourceId(T('PR 1'), 'full'), 301);
  assert.equal(resourceId(T('PR 1'), 'rija'), 225);
  assert.equal(resourceId(T('PR 6')), 264);
  assert.equal(resourceId(T('PR 1', 'Porto Santo')), 282);
  assert.equal(bookable(T('PR 9')), false);
});
test("the portal's interval list becomes places per window for one day", () => {
  const iv = [
    { begin: { date: '2026-12-10 08:00:00.000000' }, maximumCapacity: 77, slotTitle: 'Disponibilidade: 100% Residentes • 81% Não residentes • 100% Operadores económicos' },
    { begin: { date: '2026-12-10 11:30:00.000000' }, maximumCapacity: 77, slotTitle: 'Disponibilidade: 100% Residentes • 0% Não residentes • 83% Operadores económicos' },
    { begin: { date: '2026-12-11 08:00:00.000000' }, maximumCapacity: 77, slotTitle: '50% Não residentes' },
  ];
  assert.deepEqual([...parseIntervals(iv, '2026-12-10')], [[8, 62], [11.5, 0]]);
});
