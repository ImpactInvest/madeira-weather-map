// Camera views: a turned webcam is recognised from its scene, and a small turn moves the known pose.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTerrainServer } from '../server/terrain.js';
import { fromRgb } from '../server/skyline.js';
import { camEye } from '../src/camgeo.js';
import { fingerprint, recogniseView, matchFp, shiftPose, SAME_VIEW, MIN_STRUCTURE } from '../src/camview.js';
import { renderFrame } from './synth.mjs';

const { heightAt } = await loadTerrainServer();
const cams = JSON.parse(readFileSync(new URL('../data/webcams.json', import.meta.url))).webcams;
const cam = (id) => cams.find((c) => c.id === id);
const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

const base = { bearing: 200, hfov: 60, pitch: -4, roll: 0, k1: 0 };
function fp(id, pose, clouds = []) {
  const fr = renderFrame({ eye: camEye(cam(id), heightAt), pose, heightAt, clouds });
  return { fp: fingerprint(fromRgb(fr.data, fr.w, fr.h, 3)), aspect: fr.w / fr.h };
}
const ref = fp('nm-boaventura', base);

test('a landscape frame has enough structure to be matched', () => {
  assert.ok(ref.fp.structure >= MIN_STRUCTURE, `structure ${ref.fp.structure}`);
});

test('the same view with a cloud passing through is recognised, unshifted', () => {
  const now = fp('nm-boaventura', base, [{ x: -8, z: -8, h: 1.2, r: 1.5 }]);
  const m = recogniseView(now.fp, [{ id: 1, fp: ref.fp }]);
  assert.equal(m.view?.id, 1, `score ${m.score}`);
  assert.ok(Math.abs(m.dx) < 0.5 && Math.abs(m.dy) < 0.5, `shift ${m.dx}, ${m.dy}`);
});

test('a small pan is measured and moves the known pose with it', () => {
  const turned = { ...base, bearing: base.bearing + 6, pitch: base.pitch + 1 };
  const now = fp('nm-boaventura', turned);
  const m = matchFp(now.fp, ref.fp);
  assert.ok(m.score >= SAME_VIEW, `score ${m.score}`);
  const pose = shiftPose(base, ref.aspect, m.dx, m.dy);
  assert.ok(angDiff(pose.bearing, turned.bearing) < 1, `bearing ${pose.bearing} vs ${turned.bearing}`);
  assert.ok(Math.abs(pose.pitch - turned.pitch) < 0.7, `pitch ${pose.pitch} vs ${turned.pitch}`);
});

test('a different preset is a new view, not the old one moved', () => {
  for (const b of [base.bearing + 70, base.bearing - 110]) {
    const now = fp('nm-boaventura', { ...base, bearing: b });
    assert.equal(recogniseView(now.fp, [{ id: 1, fp: ref.fp }]).view, null, `bearing ${b}`);
  }
});

test('a frame in thick fog has too little structure to match', () => {
  const fr = renderFrame({ eye: camEye(cam('nm-boaventura'), heightAt), pose: base, heightAt });
  const t = 0.12, data = Buffer.from(fr.data.map((v) => Math.round(v * t + 200 * (1 - t))));
  assert.ok(fingerprint(fromRgb(data, fr.w, fr.h, 3)).structure < MIN_STRUCTURE);
});
