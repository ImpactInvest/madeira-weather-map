// Decodes data/heightmap.png for server-side use (same sampler as the browser).
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { HALF_X, HALF_Z } from '../src/config.js';

let cached = null;
export async function loadTerrainServer() {
  if (cached) return cached;
  const dir = new URL('../data/', import.meta.url);
  const meta = JSON.parse(await readFile(new URL('terrain.json', dir), 'utf8'));
  const { data, info } = await sharp(await readFile(new URL('heightmap.png', dir))).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, h = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) h[i] = (data[i * 3] * 256 + data[i * 3 + 1]) / 8000;
  const heightAt = (wx, wz) => {
    const fx = ((wx + HALF_X) / (2 * HALF_X)) * (W - 1), fz = ((wz + HALF_Z) / (2 * HALF_Z)) * (H - 1);
    if (fx < 0 || fz < 0 || fx > W - 1 || fz > H - 1) return 0;
    const x0 = Math.min(Math.floor(fx), W - 2), z0 = Math.min(Math.floor(fz), H - 2), ax = fx - x0, az = fz - z0, i = z0 * W + x0;
    return (h[i] * (1 - ax) + h[i + 1] * ax) * (1 - az) + (h[i + W] * (1 - ax) + h[i + W + 1] * ax) * az;
  };
  cached = { meta, heightAt };
  return cached;
}
