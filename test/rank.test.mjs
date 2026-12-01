import test from 'node:test';
import assert from 'node:assert/strict';
import { rankModels } from '../server/pipeline.js';

const rows = (m, hit, sky, n = 40) => [{ model: m, kind: 'in_cloud', n, hit_rate: hit }, { model: m, kind: 'sky_cover', n, mae: sky }];

test('the model that matches the webcams best is picked', () => {
  const r = rankModels([...rows('icon_eu', 0.7, 0.3), ...rows('ecmwf_ifs025', 0.85, 0.25)]);
  assert.equal(r.best, 'ecmwf_ifs025');
  assert.equal(r.models[0].model, 'ecmwf_ifs025');
});
test('the default stays unless another model is clearly better', () => {
  assert.equal(rankModels([...rows('icon_eu', 0.8, 0.3), ...rows('gfs_global', 0.81, 0.3)]).best, 'icon_eu');
});
test('a model with too few checks cannot win', () => {
  const r = rankModels([...rows('icon_eu', 0.6, 0.4), ...rows('gfs_global', 1, 0, 8)]);
  assert.equal(r.best, 'icon_eu');
  assert.equal(r.models.find((m) => m.model === 'gfs_global').eligible, false);
});
test('without any checks the default is used', () => {
  assert.equal(rankModels([]).best, 'icon_eu');
});
