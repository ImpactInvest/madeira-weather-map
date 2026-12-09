import test from 'node:test';
import assert from 'node:assert/strict';
import { coastDistance } from '../src/coast.js';

// a round island of radius 20 cells in a 100x80 sea, 0.1 km cells
const W = 100, H = 80, R = 20, cx = 50, cy = 40, cell = 0.1;
const land = new Uint8Array(W * H);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) land[y * W + x] = Math.hypot(x - cx, y - cy) < R ? 1 : 0;
const d = coastDistance(land, W, H, cell);

test('the coast distance is the true distance to the shore, signed', () => {
  // near the waterline, where the sea and the land use it (the blur only rounds the far peaks)
  for (const [x, y] of [[70, 40], [73, 40], [50, 15], [36, 40], [64, 54], [50, 57]]) {
    const want = (Math.hypot(x - cx, y - cy) - (R - 0.25)) * cell, got = d[y * W + x];
    assert.ok(Math.abs(got - want) < 0.07, `(${x},${y}) got ${got.toFixed(3)} km, want ${want.toFixed(3)} km`);
  }
});

test('land is negative, sea positive, and it changes smoothly (no steps)', () => {
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x, r = Math.hypot(x - cx, y - cy);
    if (r < R - 2) assert.ok(d[i] < 0); if (r > R + 2) assert.ok(d[i] > 0);
    assert.ok(Math.abs(d[i + 1] - d[i]) <= cell * 1.05 && Math.abs(d[i + W] - d[i]) <= cell * 1.05, 'a distance field grows at most a cell per cell');
  }
});

test('with no land the sea is far from any coast', () => {
  const e = coastDistance(new Uint8Array(16), 4, 4, 1);
  assert.ok(e.every((v) => v > 100));
});
