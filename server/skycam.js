// Webcam frame -> "what does the sky look like". CPU only, no ML model.
//
// Steps (sources in docs/METHOD.md):
//  1. In-cloud / fog test: a camera inside cloud sees a flat grey frame - very low contrast
//     and almost no edges anywhere. For a camera at a known elevation this is direct evidence
//     of cloud AT that elevation.
//  2. Sky region: grown downwards from the top of the frame through smooth, bright pixels;
//     it stops at the first strong edge (skyline, horizon, buildings).
//  3. Each sky pixel is cloud or clear by colour: normalised blue-red ratio
//     NBR = (B - R) / (B + R) below a threshold is cloud (Li et al. 2011, HYTA; same idea as
//     the red/blue ratio of Long et al. 2006). Cameras differ in white balance, so the threshold
//     is calibrated per camera from its own history once enough frames exist.
//  4. Quality flags decide whether the number may be used as evidence.
//
// Fog is cloud: in Madeira a camera in fog is inside the cloud deck. Fog takes away detail and
// colour but rarely all of it (a railing or a near slope still shows), so besides the absolute
// test a camera is also in cloud when its frame has much less detail than the same camera shows
// on ordinary days (its own reference, like the clear-sky reference used for colour) and almost
// no colour once the camera's colour cast is taken out (grey-world correction).
import sharp from 'sharp';

const W = 160, H = 90;

export async function analyseImage(buf, opts = {}) {
  let raw;
  try {
    // crop letterbox bars, then shrink: the analysis runs on a 160 x 90 thumbnail
    raw = await sharp(buf, { failOn: 'none' }).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  } catch (e) { return { status: 'decode failed' }; }
  if (raw.info.channels < 3) return { status: 'decode failed' };
  return analyseRgb(raw.data, raw.info.channels, opts);
}

// opts.skyTop: 0..1 fraction of the frame to skip at the top (burned-in clocks), default 0.08
// opts.noSky: true for cameras that never show sky (looking down at the sea / a street)
// opts.edgeRef: this camera's usual edge strength (90th percentile of its recent frames)
// opts.elevation: camera height (m). The relative fog test is only used from 300 m up: low on the
//   coast a flat grey frame is more often rain or spray than cloud.
export function analyseRgb(data, channels, opts = {}) {
  const r = new Float32Array(W * H), g = new Float32Array(W * H), b = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) { r[i] = data[i * channels]; g[i] = data[i * channels + 1]; b[i] = data[i * channels + 2]; }
  const lum = new Float32Array(W * H), edge = new Float32Array(W * H);
  let mean = 0;
  for (let i = 0; i < W * H; i++) { lum[i] = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i]; mean += lum[i]; }
  mean /= W * H;
  const top = Math.round(H * (opts.skyTop ?? 0.08)), bottom = Math.round(H * 0.92); // ignore overlays / watermarks
  let varSum = 0, edgeSum = 0, n = 0, sat = 0, busy = 0;
  // colour cast of the frame, for the grey-world corrected saturation
  let mr = 0, mg = 0, mb = 0, nc = 0;
  for (let y = top; y < bottom; y++) for (let x = 0; x < W; x++) { const i = y * W + x; mr += r[i]; mg += g[i]; mb += b[i]; nc++; }
  const ma = (mr + mg + mb) / 3, kr = mr > 0 ? ma / mr : 1, kg = mg > 0 ? ma / mg : 1, kb = mb > 0 ? ma / mb : 1;
  let satGw = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    edge[i] = Math.hypot(lum[i + 1] - lum[i - 1], lum[i + W] - lum[i - W]) / 2;
    if (y >= top && y < bottom) {
      varSum += (lum[i] - mean) ** 2; edgeSum += edge[i]; n++;
      if (edge[i] > 6) busy++;
      const mx = Math.max(r[i], g[i], b[i]), mn = Math.min(r[i], g[i], b[i]);
      sat += mx > 0 ? (mx - mn) / mx : 0;
      const cr = r[i] * kr, cg = g[i] * kg, cb = b[i] * kb, cx = Math.max(cr, cg, cb), cn = Math.min(cr, cg, cb);
      satGw += cx > 0 ? (cx - cn) / cx : 0;
    }
  }
  const contrast = Math.sqrt(varSum / n), edges = edgeSum / n, saturation = sat / n;
  const detail = busy / n; // share of the frame that shows any structure
  const out = { contrast: +contrast.toFixed(1), edges: +edges.toFixed(2), detail: +detail.toFixed(3), brightness: +mean.toFixed(0), saturation: +saturation.toFixed(2), sat_gw: +(satGw / n).toFixed(3) };
  if (mean < 28) return { status: 'dark', ...out };
  // 1a. in fog: far less detail than this camera usually shows, and colourless once the cast is removed
  if (opts.edgeRef > 0 && (opts.elevation ?? 0) >= 300) {
    out.fog_ratio = +(edges / opts.edgeRef).toFixed(2);
    if (out.fog_ratio < 0.45 && out.sat_gw < 0.1 && mean > 60) return { status: 'in cloud', in_cloud: true, fog: true, cloud_fraction: 1, ...out };
  }
  // 1. inside cloud: grey, flat, featureless
  // (a smooth brightness gradient is fine - what fog removes is detail and colour)
  if (edges < 2.6 && detail < 0.09) {
    // fog is colourless; a featureless frame that still has colour is a blurred / defocused lens
    if (saturation < 0.085) return { status: 'in cloud', in_cloud: true, cloud_fraction: 1, ...out };
    return { status: 'blurred frame', ...out };
  }
  if (opts.noSky) return { status: 'no sky in view', in_cloud: false, ...out };
  // 2. sky = connected smooth bright region reachable from the top of the frame
  const sky = new Uint8Array(W * H), stack = [];
  const ok = (i) => lum[i] > 80 && edge[i] < 7;
  for (let x = 2; x < W - 2; x++) { const i = top * W + x; if (ok(i)) { sky[i] = 1; stack.push(i); } }
  const maxRow = Math.round(H * 0.72);
  while (stack.length) {
    const i = stack.pop(), x = i % W, y = (i - x) / W;
    for (const j of [i + W, i - 1, i + 1]) {
      const xj = j % W, yj = (j - xj) / W;
      if (yj > maxRow || yj <= top || Math.abs(xj - x) > 1 || sky[j] || !ok(j)) continue;
      if (Math.abs(lum[j] - lum[i]) > 14) continue; // do not leak across a soft horizon
      sky[j] = 1; stack.push(j);
    }
  }
  // Without a per-camera reference the threshold is the literature value; the pipeline replaces it
  // with one derived from the bluest sky this camera has shown (clear-sky reference, Ghonima et al. 2012).
  const thr = opts.nbrThreshold ?? 0.12, nbrs = [];
  let nSky = 0, nCloud = 0, nBlue = 0, nBlown = 0;
  for (let i = 0; i < W * H; i++) {
    if (!sky[i]) continue;
    nSky++;
    if (r[i] > 242 && g[i] > 242 && b[i] > 242) { nBlown++; continue; } // blown out: decided below
    const nbr = (b[i] - r[i]) / Math.max(b[i] + r[i], 1);
    const mx = Math.max(r[i], g[i], b[i]), s = (mx - Math.min(r[i], g[i], b[i])) / mx;
    nbrs.push(nbr);
    if (nbr < thr || s < 0.10) nCloud++; else nBlue++;
  }
  const skyShare = nSky / (W * H);
  out.sky_share = +skyShare.toFixed(2);
  if (skyShare < 0.05) return { status: 'no sky in view', in_cloud: false, ...out };
  // Blown-out white is bright overcast unless the rest of the sky is mostly blue (then it is the sun).
  const rest = nCloud + nBlue;
  const sunny = rest > 0 && nBlue / rest > 0.5;
  if (sunny && nBlown > nSky * 0.6) return { status: 'sun glare', in_cloud: false, ...out };
  const cloud = sunny ? nCloud : nCloud + nBlown, usable = sunny ? rest : nSky;
  nbrs.sort((x, y) => x - y);
  out.nbr_p90 = nbrs.length ? +nbrs[Math.floor(nbrs.length * 0.9)].toFixed(3) : null;
  out.calibrated = opts.nbrThreshold != null;
  return { status: 'ok', in_cloud: false, cloud_fraction: +(cloud / usable).toFixed(2), blown: +(nBlown / nSky).toFixed(2), ...out };
}
