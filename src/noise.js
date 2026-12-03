// Procedural textures for the clouds and the sea. Pure and deterministic, so they can be made in a
// worker while the page loads (noiseworker.js) and never hold up the welcome screen.
function hash3(x, y, z, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177) ^ Math.imul(s, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// inverted, tiling Worley noise in [0,1] (1 = at a feature point) with F cells per tile
function worley3(N, F, seed) {
  const fp = new Float32Array(F * F * F * 3);
  for (let z = 0; z < F; z++) for (let y = 0; y < F; y++) for (let x = 0; x < F; x++) {
    const i = ((z * F + y) * F + x) * 3;
    fp[i] = hash3(x, y, z, seed) * 0.9 + 0.05; fp[i + 1] = hash3(x, y, z, seed + 1) * 0.9 + 0.05; fp[i + 2] = hash3(x, y, z, seed + 2) * 0.9 + 0.05;
  }
  const out = new Float32Array(N * N * N);
  const wrap = (v) => ((v % F) + F) % F;
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const px = ((i + 0.5) / N) * F, py = ((j + 0.5) / N) * F, pz = ((k + 0.5) / N) * F;
    const cx = Math.floor(px), cy = Math.floor(py), cz = Math.floor(pz);
    let m = 9;
    for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const q = ((wrap(cz + dz) * F + wrap(cy + dy)) * F + wrap(cx + dx)) * 3;
      const ex = cx + dx + fp[q] - px, ey = cy + dy + fp[q + 1] - py, ez = cz + dz + fp[q + 2] - pz;
      const d = ex * ex + ey * ey + ez * ez;
      if (d < m) m = d;
    }
    out[(k * N + j) * N + i] = Math.min(Math.max(1 - Math.sqrt(m) * 1.05, 0), 1);
  }
  return out;
}
// tiling gradient (Perlin) noise in [0,1] with F cells per tile
function perlin3(N, F, seed) {
  const gr = new Float32Array(F * F * F * 3);
  for (let i = 0; i < F * F * F; i++) {
    let x, y, z, l;
    do { x = hash3(i, 1, 7, seed) * 2 - 1; y = hash3(i, 2, 9, seed) * 2 - 1; z = hash3(i, 3, 11, seed) * 2 - 1; l = x * x + y * y + z * z; seed++; } while (l > 1 || l < 0.01);
    l = Math.sqrt(l); gr[i * 3] = x / l; gr[i * 3 + 1] = y / l; gr[i * 3 + 2] = z / l;
  }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const out = new Float32Array(N * N * N);
  for (let k = 0; k < N; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const px = (i / N) * F, py = (j / N) * F, pz = (k / N) * F;
    const x0 = Math.floor(px), y0 = Math.floor(py), z0 = Math.floor(pz);
    const fx = px - x0, fy = py - y0, fz = pz - z0, u = fade(fx), v = fade(fy), w = fade(fz);
    const dotc = (ox, oy, oz) => {
      const q = (((z0 + oz) % F) * F * F + ((y0 + oy) % F) * F + ((x0 + ox) % F)) * 3;
      return gr[q] * (fx - ox) + gr[q + 1] * (fy - oy) + gr[q + 2] * (fz - oz);
    };
    const l = (a, b, t) => a + (b - a) * t;
    const n = l(
      l(l(dotc(0, 0, 0), dotc(1, 0, 0), u), l(dotc(0, 1, 0), dotc(1, 1, 0), u), v),
      l(l(dotc(0, 0, 1), dotc(1, 0, 1), u), l(dotc(0, 1, 1), dotc(1, 1, 1), u), v), w);
    out[(k * N + j) * N + i] = Math.min(Math.max(0.5 + n * 0.85, 0), 1);
  }
  return out;
}
// Perlin-Worley cloud shapes (64³ RGBA) and erosion detail (32³ RGBA)
function cloudNoise() {
  const N = 64;
  const p1 = perlin3(N, 4, 11), p2 = perlin3(N, 8, 23), p3 = perlin3(N, 16, 37);
  const w4 = worley3(N, 4, 101), w8 = worley3(N, 8, 202), w16 = worley3(N, 16, 303);
  const data = new Uint8Array(N * N * N * 4);
  for (let i = 0; i < N * N * N; i++) {
    const perl = p1[i] * 0.55 + p2[i] * 0.3 + p3[i] * 0.15;
    const wf = w4[i] * 0.6 + w8[i] * 0.28 + w16[i] * 0.12;
    const pw = Math.min(Math.max(wf + perl * (1 - wf) * 1.0, 0), 1) ; // Perlin-Worley: worley base lifted by perlin
    data[i * 4] = Math.round(pw * 255);
    data[i * 4 + 1] = Math.round(w4[i] * 255);
    data[i * 4 + 2] = Math.round(w8[i] * 255);
    data[i * 4 + 3] = Math.round(w16[i] * 255);
  }
  const M = 32;
  const d1 = worley3(M, 2, 7), d2 = worley3(M, 4, 8), d3 = worley3(M, 8, 9);
  const dd = new Uint8Array(M * M * M * 4);
  for (let i = 0; i < M * M * M; i++) {
    dd[i * 4] = Math.round(d1[i] * 255); dd[i * 4 + 1] = Math.round(d2[i] * 255); dd[i * 4 + 2] = Math.round(d3[i] * 255); dd[i * 4 + 3] = 255;
  }
  return { shape: data, detail: dd };
}
// A tileable height field made of several octaves of smooth noise. RG = surface slope, B = height.
// The sea shader scrolls three differently scaled copies over each other, which never visibly
// repeats and has none of the regular "corrugated" look of summed sine waves.
function waterNoise() {
  const N = 256, h = new Float32Array(N * N);
  let seed = 9001;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  let amp = 1, total = 0;
  for (const F of [4, 8, 16, 32, 64]) {
    const g = new Float32Array(F * F);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = (x / N) * F, fy = (y / N) * F, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let tx = fx - x0, ty = fy - y0; tx = tx * tx * tx * (tx * (tx * 6 - 15) + 10); ty = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
      const a = g[(y0 % F) * F + (x0 % F)], b = g[(y0 % F) * F + ((x0 + 1) % F)], c = g[((y0 + 1) % F) * F + (x0 % F)], d = g[((y0 + 1) % F) * F + ((x0 + 1) % F)];
      // ridged shaping gives the slightly pointed crests of real wind waves
      const v = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      h[y * N + x] += amp * (1 - Math.abs(2 * v - 1) * 0.7);
    }
    total += amp; amp *= 0.52;
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, l = y * N + ((x + N - 1) % N), r = y * N + ((x + 1) % N), u = ((y + N - 1) % N) * N + x, d = ((y + 1) % N) * N + x;
    const sx = ((h[r] - h[l]) / total) * 14, sy = ((h[d] - h[u]) / total) * 14;
    data[i * 4] = Math.max(0, Math.min(255, 128 + sx * 127)); data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + sy * 127));
    data[i * 4 + 2] = Math.round((h[i] / total) * 255); data[i * 4 + 3] = 255;
  }
  return data;
}
export function noiseData() {
  const { shape, detail } = cloudNoise();
  return { shape, detail, water: waterNoise() };
}
