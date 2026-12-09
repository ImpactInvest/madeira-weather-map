// Signed distance to the coast, in km: positive out at sea, negative on land, zero on the waterline.
// The sea uses it for its shallows and surf, the land for the wet rock and the smooth waterline itself,
// so the coast is one soft, continuous curve instead of the terrain grid's 180 m steps.
// Pure and fast (an exact Euclidean distance transform, linear in the number of cells): ~20 ms at load.

const INF = 1e20;

// 1-D squared distance transform of f (Felzenszwalb and Huttenlocher), into d.
function edt1(f, n, d, v, z) {
  let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = v[k];
      s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s > z[k]) break;
      k--;
    }
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const dq = q - v[k];
    d[q] = dq * dq + f[v[k]];
  }
}

// squared distance (in cells) from each cell to the nearest cell where mask is set
function edt2(mask, W, H) {
  const g = new Float64Array(W * H);
  for (let i = 0; i < g.length; i++) g[i] = mask[i] ? 0 : INF;
  const n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = g[y * W + x];
    edt1(f, H, d, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    edt1(f, W, d, v, z);
    for (let x = 0; x < W; x++) g[y * W + x] = d[x];
  }
  return g;
}

/**
 * isLand: Uint8Array (W*H, row-major), 1 for land. cell: size of one cell in km (square cells assumed
 * close enough; pass the mean). Returns a Float32Array of signed distances in km, positive at sea.
 * The raw transform is a staircase along the coast; two light 3x3 blurs round it into a smooth curve
 * (the waterline moves by well under a cell).
 */
export function coastDistance(isLand, W, H, cell) {
  const sea = new Uint8Array(W * H);
  for (let i = 0; i < sea.length; i++) sea[i] = isLand[i] ? 0 : 1;
  const toLand = edt2(isLand, W, H), toSea = edt2(sea, W, H);
  let out = new Float32Array(W * H);
  for (let i = 0; i < out.length; i++) {
    out[i] = isLand[i] ? -(Math.sqrt(toSea[i]) - 0.5) * cell : (Math.sqrt(toLand[i]) - 0.5) * cell;
    if (!(out[i] < 1e6)) out[i] = 1e3; // no land at all: everything is far out at sea
  }
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= W) continue;
          const w = (dx ? 1 : 2) * (dy ? 1 : 2); s += out[yy * W + xx] * w; n += w;
        }
      }
      b[y * W + x] = s / n;
    }
    out = b;
  }
  return out;
}
