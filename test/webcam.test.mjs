// Webcam orientation and cloud mapping, tested on frames rendered from the real terrain model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTerrainServer } from '../server/terrain.js';
import { fromRgb, analyseFrame } from '../server/skyline.js';
import { camEye, horizonProfile, pixelToDir, dirToPixel, rayHit, rayPoint } from '../src/camgeo.js';
import { fitPose, checkPose } from '../src/campose.js';
import { classifyBins, fuse, cellsOut, voxelOf, voxelCoords } from '../src/cloudmap.js';
import { buildVolume, terrainGrid, VOL } from '../src/cloudfield.js';
import { demoData } from '../src/demo.js';
import { renderFrame } from './synth.mjs';

const { heightAt } = await loadTerrainServer();
const cams = JSON.parse(readFileSync(new URL('../data/webcams.json', import.meta.url))).webcams;
const cam = (id) => cams.find((c) => c.id === id);
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

function shoot(c, pose, clouds = []) {
  const eye = camEye(c, heightAt);
  const fr = renderFrame({ eye, pose, heightAt, clouds });
  const feat = analyseFrame(fromRgb(fr.data, fr.w, fr.h, 3));
  return { eye, feat, aspect: fr.w / fr.h, prof: horizonProfile(eye, heightAt) };
}
// a pose aimed at a point
function aimAt(eye, x, z, h, extra = {}) {
  const dx = x - eye.x, dz = z - eye.z, d = Math.hypot(dx, dz);
  return { bearing: (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, hfov: 60, pitch: Math.atan2(h - eye.h, d) * 180 / Math.PI - 2, roll: 0, k1: 0, ...extra };
}

test('pixel <-> direction round trip', () => {
  const pose = { bearing: 137, hfov: 72, pitch: -3, roll: 2, k1: -0.08 };
  for (const [u, v] of [[0.1, 0.2], [0.5, 0.5], [0.9, 0.85]]) {
    const d = pixelToDir(pose, 16 / 9, u, v), p = dirToPixel(pose, 16 / 9, d.az, d.el);
    assert.ok(Math.abs(p.u - u) < 1e-4 && Math.abs(p.v - v) < 1e-4);
  }
});

test('orientation is recovered from the skyline (bearing 1°, field of view 2°, tilt 0.5°)', () => {
  const truth = { bearing: 200, hfov: 72, pitch: -3, roll: 1.5, k1: -0.06 };
  const s = shoot(cam('nm-boaventura'), truth);
  const fit = fitPose(s.feat.skyline, s.aspect, s.prof, { fov: 70 });
  assert.notEqual(fit.confidence, 'low', JSON.stringify(fit));
  assert.ok(angDiff(fit.pose.bearing, truth.bearing) < 1, `bearing ${fit.pose.bearing}`);
  assert.ok(Math.abs(fit.pose.hfov - truth.hfov) < 2, `fov ${fit.pose.hfov}`);
  assert.ok(Math.abs(fit.pose.pitch - truth.pitch) < 0.5, `pitch ${fit.pose.pitch}`);
});

test('a wrong registry bearing does not stop the fit', () => {
  const truth = { bearing: 300, hfov: 72, pitch: -3, roll: 1.5, k1: -0.06 };
  const s = shoot(cam('nm-santa-cruz'), truth); // registry says 225, medium confidence
  const fit = fitPose(s.feat.skyline, s.aspect, s.prof, { bearing: 225, fov: 70, confidence: 'medium' });
  assert.notEqual(fit.confidence, 'low');
  assert.ok(angDiff(fit.pose.bearing, truth.bearing) < 1, `bearing ${fit.pose.bearing}`);
});

test('an open-sea view is reported as not orientable, not given a bearing', () => {
  const s = shoot(cam('nm-funchal-baia-do-funchal'), { bearing: 137, hfov: 72, pitch: -3, roll: 1.5, k1: -0.06 });
  const fit = fitPose(s.feat.skyline, s.aspect, s.prof, { fov: 70 });
  assert.equal(fit.confidence, 'low');
});

test('a camera that has been turned is caught by the per-frame check', () => {
  const pose = { bearing: 200, hfov: 72, pitch: -3, roll: 1.5, k1: -0.06 };
  const s = shoot(cam('nm-boaventura'), pose);
  assert.equal(checkPose(pose, s.aspect, s.prof, s.feat.skyline).status, 'ok');
  assert.equal(checkPose({ ...pose, bearing: 225 }, s.aspect, s.prof, s.feat.skyline).status, 'moved');
});

const blob = { x: -14, z: 10, h: 1.6, r: 1.2 };
const pair = ['nm-funchal-baia-do-funchal', 'nm-funchal-parque-ecologico'];
function mapWith(clouds, ids = pair) {
  const input = ids.map((id) => {
    const eye = camEye(cam(id), heightAt), pose = aimAt(eye, blob.x, blob.z, blob.h, { bearing: aimAt(eye, blob.x, blob.z, blob.h).bearing + 8 });
    const s = shoot(cam(id), pose, clouds);
    return { eye, rays: classifyBins(s.feat, pose, eye, heightAt, {}) };
  });
  return { input, ...fuse(input, () => 0.05, heightAt) };
}

test('two cameras triangulate a cloud to within one grid cell', () => {
  const { L } = mapWith([blob]);
  const [best] = [...L].sort((a, b) => b[1] - a[1]);
  const got = voxelCoords(best[0]), want = voxelCoords(voxelOf(blob.x, blob.z, blob.h));
  assert.ok(best[1] > 2, `evidence ${best[1]}`);
  assert.ok(Math.abs(got.ix - want.ix) <= 1 && Math.abs(got.iz - want.iz) <= 1 && Math.abs(got.k - want.k) <= 2, `${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
});

test('a clear frame puts no cloud on the map, and visible terrain clears the air in front of it', () => {
  const { input, L } = mapWith([]);
  assert.equal(input.flatMap((c) => c.rays).filter((r) => r.cls === 'cloud' || r.cls === 'hidden').length, 0);
  const cells = cellsOut(L);
  assert.equal(cells.filter((c) => c[3] > 0).length, 0);
  assert.ok(cells.filter((c) => c[3] < 0).length > 100);
});

test('grey haze over distant slopes on a clear day is not mistaken for cloud', () => {
  // views with far ridges fading into grey (the case that fooled an earlier version)
  for (const [id, bearing, pitch] of [['nm-pico-do-arieiro', 290, -4], ['nm-pico-do-arieiro', 100, -4], ['nm-boaventura', 95, -1]]) {
    const eye = camEye(cam(id), heightAt), pose = { bearing, hfov: 70, pitch, roll: 0, k1: 0 };
    const fr = renderFrame({ eye, pose, heightAt, greyHaze: 14 });
    const rays = classifyBins(analyseFrame(fromRgb(fr.data, fr.w, fr.h, 3)), pose, eye, heightAt, {});
    const { L } = fuse([{ eye, rays }], () => 0.05, heightAt);
    const cloudy = cellsOut(L).filter((c) => c[3] > 0).length;
    assert.equal(cloudy, 0, `${id}: ${cloudy} cloud cells from haze; rays ${JSON.stringify(rays.reduce((a, r) => ({ ...a, [r.cls]: (a[r.cls] || 0) + 1 }), {}))}`);
  }
});

test('fog in front of a slope is placed where it is, from a single camera', () => {
  for (const [id, bearing, u, v] of [['nm-boaventura', 200, 0.5, 0.45], ['nm-pico-do-arieiro', 290, 0.4, 0.6]]) {
    const eye = camEye(cam(id), heightAt), pose = { bearing, hfov: 70, pitch: -3, roll: 0, k1: 0 };
    const q = pixelToDir(pose, 16 / 9, u, v), D = rayHit(eye, heightAt, q.az, q.el), P = rayPoint(eye, q.az, q.el, D * 0.8);
    const fr = renderFrame({ eye, pose, heightAt, clouds: [{ x: P.x, z: P.z, h: P.h, r: 0.6 }] });
    const rays = classifyBins(analyseFrame(fromRgb(fr.data, fr.w, fr.h, 3)), pose, eye, heightAt, {});
    const { L } = fuse([{ eye, rays }], () => 0.05, heightAt);
    const [best] = [...L].sort((a, b) => b[1] - a[1]);
    const got = voxelCoords(best[0]), want = voxelCoords(voxelOf(P.x, P.z, P.h));
    assert.ok(best[1] > 0.5, `${id}: evidence ${best[1]}`);
    assert.ok(Math.abs(got.ix - want.ix) <= 1 && Math.abs(got.iz - want.iz) <= 1 && Math.abs(got.k - want.k) <= 1, `${id}: ${JSON.stringify(got)} vs ${JSON.stringify(want)}`);
  }
});

test('the cloud map nudges the forecast volume where cameras saw cloud or clear air', () => {
  const tgrid = terrainGrid(heightAt);
  const d = demoData(Date.UTC(2026, 5, 1, 12));
  const plain = buildVolume(d, 3, tgrid, {}).data;
  const ix = 30, iz = 40, k = 20, o = 2 * (ix + k * VOL.nx + iz * VOL.nx * VOL.nv) + 1;
  const up = buildVolume(d, 3, tgrid, { obs: { cells: [[ix, iz, k, 40]], weight: 1 } }).data;
  const down = buildVolume(d, 3, tgrid, { obs: { cells: [[ix, iz, k, -40]], weight: 1 } }).data;
  const none = buildVolume(d, 3, tgrid, { obs: { cells: [[ix, iz, k, 40]], weight: 0 } }).data;
  assert.ok(up[o] >= plain[o] && up[o] > 180, `up ${plain[o]} -> ${up[o]}`);
  assert.ok(down[o] < 40, `down ${plain[o]} -> ${down[o]}`);
  assert.equal(none[o], plain[o]);
  assert.equal(up[o - 1], plain[o - 1]); // the travelling channel is left alone
});
