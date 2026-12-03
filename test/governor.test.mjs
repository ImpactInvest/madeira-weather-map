import test from 'node:test';
import assert from 'node:assert/strict';
import { createGovernor } from '../src/governor.js';

// A fake device: cost(level) is the GPU time per frame; frames land on the next vsync after it.
function run(g, { hz = 60, cost, seconds = 30, cap = 0, jitter = 0.3, busy = () => false }) {
  const vs = 1000 / hz; const trace = []; let t = 0, k = 0;
  while (t < seconds * 1000) {
    const work = cost(g.level, t) * (1 + (((k++ * 7919) % 100) / 100 - 0.5) * 0.1);
    let dt = Math.max(vs, Math.ceil(work / vs - 1e-9) * vs, cap);
    dt += (((k * 104729) % 100) / 100 - 0.5) * jitter;
    t += dt; trace.push(g.frame(dt, !busy(t)));
  }
  return trace;
}
const LV = 8;
const gpu = (full) => (l) => full * [1, 0.8, 0.62, 0.48, 0.36, 0.28, 0.22, 0.17][l];
const changes = (tr) => tr.reduce((n, l, i) => n + (i && l !== tr[i - 1] ? 1 : 0), 0);

test('a fast GPU at 60 Hz climbs to full detail and stays there', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  const tr = run(g, { cost: gpu(8) });
  assert.equal(g.level, 0); assert.ok(changes(tr) <= 2);
});

test('a slow GPU steps down quickly until frames fit, without overshooting', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  const tr = run(g, { cost: gpu(40), seconds: 15 });
  // 40 ms of work at full: levels 0..3 miss 60 Hz, level 4 (14.4 ms) fits
  assert.equal(g.level, 4);
  assert.ok(tr.length > 650, `${tr.length} frames in 15 s`);
  run(g, { cost: gpu(40), seconds: 60 });
  assert.ok(g.level >= 4 && g.level <= 5, `settled at ${g.level}`);
});

test('a 120 Hz display is learned, and detail is chosen to hold 120', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  run(g, { hz: 120, cost: gpu(14), seconds: 20 });
  assert.ok(g.vsync < 9, `vsync ${g.vsync}`);
  assert.ok(gpu(14)(g.level) <= 8.4, `level ${g.level}`);
});

test('a steady 30 Hz cap (low power mode) is not mistaken for a slow GPU', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  const tr = run(g, { cost: gpu(5), cap: 1000 / 30, seconds: 120 });
  assert.equal(g.level, 0);
  assert.ok(changes(tr) <= 6, `${changes(tr)} changes in two minutes`); // climbs to full, then at most two brief checks, never again
  assert.ok(g.vsync > 30);
});

test('when going cheaper does not help (CPU bound), the step is undone', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  const tr = run(g, { cost: () => 22, seconds: 30 }); // same cost at every level: detail costs nothing
  assert.equal(g.level, 0);
  assert.ok(changes(tr) <= 6, `${changes(tr)} changes`);
});

test('on the edge of the budget it does not flip back and forth', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  const tr = run(g, { cost: gpu(19), seconds: 120 }); // level 0 misses, level 1 (15.2 ms) just fits
  assert.ok(changes(tr) <= 8, `${changes(tr)} changes in two minutes`);
  assert.equal(g.level, 1);
  assert.ok(g.level >= 1);
});

test('nothing changes while the map is being touched', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  const tr = run(g, { cost: gpu(40), seconds: 10, busy: () => true });
  assert.equal(changes(tr), 0);
});

test('a hidden tab (huge gaps) is ignored', () => {
  const g = createGovernor({ levels: LV, start: 2 });
  for (let i = 0; i < 50; i++) g.frame(1000);
  assert.equal(g.level, 2);
});

test('a very slow GPU first tries the cheap levels, then lowers resolution one step at a time', () => {
  const g = createGovernor({ levels: LV, start: 2, explore: 5 });
  const seen = new Set(run(g, { cost: gpu(70), seconds: 40 }));
  // 70 ms at full: level 5 (19.6 ms) is still slow, level 6 (15.4 ms) fits
  assert.equal(g.level, 6);
  assert.ok(!seen.has(7), 'never jumped straight to the lowest resolution');
});
