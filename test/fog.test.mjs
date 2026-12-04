// Fog counts as being inside the cloud: a camera whose frame has lost most of its usual detail
// and colour is in cloud, even when a railing or a near slope still shows a little structure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseRgb } from '../server/skycam.js';

const W = 160, H = 90;
// A hillside scene: blue sky on top, a textured green-brown slope below with some bright houses.
function scene() {
  const px = Buffer.alloc(W * H * 3);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, sky = y < 30 + 8 * Math.sin(x / 17);
    let r, g, b;
    if (sky) { r = 120 + y; g = 165 + y; b = 225; }
    else {
      const n = rnd() * 70, house = (x * 7 + y * 3) % 23 === 0;
      r = house ? 230 : 70 + n; g = house ? 225 : 105 + n; b = house ? 215 : 50 + n * 0.6;
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = b;
  }
  return px;
}
// Koschmieder: what reaches the camera is the scene times t plus grey airlight times (1 - t)
const fog = (px, t, air = 205) => Buffer.from(px.map((v) => Math.round(v * t + air * (1 - t))));

const clear = scene();
const edgeRef = analyseRgb(clear, 3).edges;

test('a clear frame is not in cloud', () => {
  assert.equal(analyseRgb(clear, 3, { edgeRef, elevation: 900 }).in_cloud, false);
});

test('fog that still shows some detail is in cloud for a mountain camera', () => {
  const r = analyseRgb(fog(clear, 0.35), 3, { edgeRef, elevation: 900 });
  assert.equal(r.in_cloud, true);
  assert.equal(r.fog, true);
  assert.ok(r.fog_ratio < 0.45, `fog ratio ${r.fog_ratio}`);
});

test('the absolute test alone misses that fog (why the camera reference is needed)', () => {
  assert.notEqual(analyseRgb(fog(clear, 0.35), 3, {}).in_cloud, true);
});

test('fog with a colour cast from the camera still counts', () => {
  const tinted = Buffer.from(fog(clear, 0.35).map((v, i) => (i % 3 === 2 ? Math.min(255, v + 14) : i % 3 === 0 ? v - 8 : v)));
  assert.equal(analyseRgb(tinted, 3, { edgeRef, elevation: 900 }).in_cloud, true);
});

test('light haze is not cloud', () => {
  assert.equal(analyseRgb(fog(clear, 0.8), 3, { edgeRef, elevation: 900 }).in_cloud, false);
});

test('a grey coastal frame is not called cloud from the relative test', () => {
  // low on the coast, a flat grey frame is more often rain or spray than cloud
  assert.notEqual(analyseRgb(fog(clear, 0.35), 3, { edgeRef, elevation: 40 }).fog, true);
});
