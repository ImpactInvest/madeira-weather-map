import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { smoothLine } from '../src/trails.js';
import { lonLatToWorld } from '../src/config.js';

const trails = JSON.parse(readFileSync(new URL('../data/trails.json', import.meta.url))).trails;
const world = (l) => l.map(([lon, lat]) => { const w = lonLatToWorld(lon, lat); return [w.x, w.z]; });
const turn = (a, b, c) => { // angle in degrees between a→b and b→c
  const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
  return (Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v))))) * 180) / Math.PI;
};
const distToPolyline = (q, l) => {
  let best = Infinity;
  for (let i = 1; i < l.length; i++) {
    const [ax, az] = l[i - 1], [bx, bz] = l[i], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz;
    const t = L ? Math.max(0, Math.min(1, ((q[0] - ax) * dx + (q[1] - az) * dz) / L)) : 0;
    best = Math.min(best, Math.hypot(q[0] - ax - dx * t, q[1] - az - dz * t));
  }
  return best;
};

test('a smoothed route still passes through every mapped point, in order, ends included', () => {
  for (const t of trails) for (const l of t.lines) {
    const raw = world(l), s = smoothLine(raw);
    assert.deepEqual(s[0], raw[0]); assert.deepEqual(s[s.length - 1], raw[raw.length - 1]);
    let j = 0;
    for (const p of raw) { while (j < s.length && (s[j][0] !== p[0] || s[j][1] !== p[1])) j++; assert.ok(j < s.length, `${t.code}: lost a mapped point`); }
  }
});
test('every route curves: sharp corners mostly gone, and it never strays from the mapped path', () => {
  let rawSharp = 0, smoothSharp = 0;
  for (const t of trails) for (const l of t.lines) {
    const raw = world(l), s = smoothLine(raw);
    for (let i = 1; i < raw.length - 1; i++) if (turn(raw[i - 1], raw[i], raw[i + 1]) > 45) rawSharp++;
    for (let i = 1; i < s.length - 1; i++) if (turn(s[i - 1], s[i], s[i + 1]) > 45) smoothSharp++;
    for (const q of s) assert.ok(distToPolyline(q, raw) < 0.03, `${t.code}: strays ${(distToPolyline(q, raw) * 1000).toFixed(0)} m from the path`);
    for (let i = 1; i < s.length; i++) assert.ok(Math.hypot(s[i][0] - s[i - 1][0], s[i][1] - s[i - 1][1]) <= 0.03, 'samples at most 30 m apart');
  }
  // what is left is the tip of real hairpins, a few metres across
  assert.ok(rawSharp > 1000, `the mapped data has sharp corners (${rawSharp}), else this proves nothing`);
  assert.ok(smoothSharp * 2.5 < rawSharp, `${smoothSharp} sharp turns left of ${rawSharp}`);
});
test('a straight line stays straight and a right angle becomes a curve', () => {
  assert.deepEqual(smoothLine([[0, 0], [1, 0]]), [[0, 0], [1, 0]]);
  const s = smoothLine([[0, 0], [0.1, 0], [0.2, 0], [0.2, 0.1], [0.2, 0.2]], 0.01);
  const corner = s.findIndex((p) => p[0] === 0.2 && p[1] === 0);
  assert.ok(turn(s[corner - 1], s[corner], s[corner + 1]) < 30, 'the corner is rounded');
  // passing through the corner it swings out a little, never far
  assert.ok(s.every((p) => p[0] <= 0.21 && p[1] >= -0.01), 'swings out under a tenth of a side');
});
