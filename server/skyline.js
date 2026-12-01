// Webcam frame -> skyline and per-region features, at 480 px width.
// Only derived numbers leave this module; the frame itself is never stored.
//
//  1. Sky region: grown from the top of the frame through smooth, bright pixels, stopping at
//     strong edges (ridges, roofs, trees). Clouds are part of the sky region; that is wanted -
//     cloud covering a summit then shows up as "sky where the terrain should be".
//  2. Skyline: per column, the row where the top sky region ends on a real edge.
//  3. Bins (a coarse grid over the frame): brightness, colour, texture and how much of the bin is
//     sky / cloud. These are what the cloud mapper classifies.
import sharp from 'sharp';

export const FRAME_W = 480;
export const BIN = 12; // px

export async function decodeFrame(buf) {
  const img = await sharp(buf, { failOn: 'none' }).removeAlpha().resize({ width: FRAME_W, withoutEnlargement: false }).raw().toBuffer({ resolveWithObject: true });
  return fromRgb(img.data, img.info.width, img.info.height, img.info.channels);
}

export function fromRgb(data, w, h, channels = 3) {
  const n = w * h, r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n), lum = new Float32Array(n), edge = new Float32Array(n), sat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    r[i] = data[i * channels]; g[i] = data[i * channels + 1]; b[i] = data[i * channels + 2];
    lum[i] = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];
    const mx = Math.max(r[i], g[i], b[i]), mn = Math.min(r[i], g[i], b[i]);
    sat[i] = mx > 0 ? (mx - mn) / mx : 0;
  }
  // Sobel magnitude on a lightly blurred luminance (JPEG noise would otherwise look like texture)
  const bl = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    bl[i] = (lum[i] * 4 + lum[i - 1] + lum[i + 1] + lum[i - w] + lum[i + w]) / 8;
  }
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const i = y * w + x;
    const gx = bl[i - w + 1] + 2 * bl[i + 1] + bl[i + w + 1] - bl[i - w - 1] - 2 * bl[i - 1] - bl[i + w - 1];
    const gy = bl[i + w - 1] + 2 * bl[i + w] + bl[i + w + 1] - bl[i - w - 1] - 2 * bl[i - w] - bl[i - w + 1];
    edge[i] = Math.hypot(gx, gy) / 8;
  }
  return { w, h, r, g, b, lum, edge, sat };
}

const EDGE_SKY = 5;       // sky is smoother than this
const EDGE_TEXTURE = 7;   // a pixel with this much gradient counts as "structure"

// opts.top: fraction skipped at the top (burned-in clocks / logos); opts.bottom likewise
export function skyMask(img, opts = {}) {
  const { w, h, lum, edge, r, g, b, sat } = img;
  const top = Math.round(h * (opts.top ?? 0.07)), bottom = Math.round(h * (1 - (opts.bottom ?? 0.06)));
  const sky = new Uint8Array(w * h), stack = [];
  // sky is blue, or grey to white (cloud, haze); a smooth green or brown slope is not
  const skyColour = (i) => sat[i] < 0.18 || (b[i] >= g[i] - 6 && b[i] > r[i] + 8);
  const ok = (i) => lum[i] > 60 && edge[i] < EDGE_SKY && skyColour(i);
  for (let x = 2; x < w - 2; x++) { const i = top * w + x; if (ok(i)) { sky[i] = 1; stack.push(i); } }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = (i - x) / w;
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 2 || xx >= w - 2 || yy < top || yy >= bottom) continue;
      const j = yy * w + xx;
      if (sky[j] || !ok(j) || Math.abs(lum[j] - lum[i]) > 12) continue; // do not leak across a soft horizon
      sky[j] = 1; stack.push(j);
    }
  }
  // Clouds have edges of their own, so growing stops at them. Add every grey-to-white region that
  // touches the sky and is smooth inside: that is cloud. Textured white things (buildings, a
  // limestone wall) and anything green or brown stay out.
  const cand = (i) => !sky[i] && lum[i] > 90 && sat[i] < 0.2;
  // "touches" allows a gap of a few pixels: the cloud's own edge stops the growing just short of it
  const near = new Uint8Array(w * h);
  for (let y = top; y < bottom; y++) for (let x = 2; x < w - 2; x++) {
    if (!sky[y * w + x]) continue;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) near[yy * w + xx] = 1;
    }
  }
  const label = new Int32Array(w * h);
  let next = 1;
  for (let y0 = top; y0 < bottom; y0++) for (let x0 = 2; x0 < w - 2; x0++) {
    const s0 = y0 * w + x0;
    if (label[s0] || !cand(s0)) continue;
    const comp = [s0]; label[s0] = next;
    let touches = false, rough = 0, satSum = 0;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], x = i % w, y = (i - x) / w;
      satSum += sat[i]; if (edge[i] > EDGE_TEXTURE * 2) rough++;
      if (near[i]) touches = true;
      for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 2 || xx >= w - 2 || yy < top || yy >= bottom) continue;
        const j = yy * w + xx;
        if (label[j] || !cand(j)) continue;
        label[j] = next; comp.push(j);
      }
    }
    next++;
    if (touches && comp.length >= 30 && rough / comp.length < 0.06 && satSum / comp.length < 0.15) for (const i of comp) sky[i] = 1;
  }
  return { sky, top, bottom };
}

// Skyline points {u, v} (fractions of the frame) where the top sky region ends on a real edge.
export function extractSkyline(img, mask, step = 4) {
  const { w, h, edge } = img, { sky, top, bottom } = mask, pts = [];
  for (let x = 4; x < w - 4; x += step) {
    if (!sky[(top + 1) * w + x]) continue; // column does not start in sky (overlay, tree, cloud-free roof...)
    let y = top + 1;
    while (y < bottom && sky[y * w + x]) y++;
    if (y >= bottom - 2) continue; // sky all the way down: nothing to anchor on
    // the boundary must be a real edge, not the sky region giving up on a soft gradient
    let e = 0;
    for (let k = 0; k < 3; k++) e = Math.max(e, edge[Math.min(y + k, h - 1) * w + x]);
    if (e < EDGE_TEXTURE) continue;
    // the sky region stops a pixel or two early (the edge filter is blurred): snap to the
    // strongest brightness step just around it, which is where the ridge really is
    let by = y, bg = -1;
    for (let yy = Math.max(top, y - 3); yy < Math.min(bottom - 1, y + 4); yy++) {
      const gstep = Math.abs(img.lum[(yy + 1) * w + x] - img.lum[yy * w + x]);
      if (gstep > bg) { bg = gstep; by = yy + 1; }
    }
    pts.push({ u: (x + 0.5) / w, v: by / h });
  }
  return pts;
}

// Coarse bins over the frame. thr: blue/red cloud threshold (per camera, see skycam.js).
export function binFeatures(img, mask, thr = 0.12) {
  const { w, h, r, g, b, lum, edge, sat } = img, { sky } = mask;
  const gw = Math.floor(w / BIN), gh = Math.floor(h / BIN), bins = [];
  for (let by = 0; by < gh; by++) for (let bx = 0; bx < gw; bx++) {
    let n = 0, nSky = 0, nCloud = 0, nBlown = 0, L = 0, S = 0, tex = 0, nbrSum = 0;
    for (let y = by * BIN; y < (by + 1) * BIN; y++) for (let x = bx * BIN; x < (bx + 1) * BIN; x++) {
      const i = y * w + x;
      n++; L += lum[i]; S += sat[i];
      if (edge[i] > EDGE_TEXTURE) tex++;
      if (sky[i]) {
        nSky++;
        if (r[i] > 242 && g[i] > 242 && b[i] > 242) { nBlown++; continue; }
        const nbr = (b[i] - r[i]) / Math.max(b[i] + r[i], 1);
        nbrSum += nbr;
        if (sat[i] < 0.12 || (nbr < thr && sat[i] < 0.3)) nCloud++; // grey / white, or not blue enough
      }
    }
    bins.push({
      u: (bx + 0.5) / gw, v: (by + 0.5) / gh,
      sky: nSky / n, cloud: nSky ? (nCloud + nBlown) / nSky : null,
      lum: L / n, sat: S / n, texture: tex / n, nbr: nSky - nBlown > 0 ? nbrSum / (nSky - nBlown) : null,
    });
  }
  return { gw, gh, aspect: w / h, bins };
}

export function analyseFrame(img, opts = {}) {
  const mask = skyMask(img, opts);
  return { skyline: extractSkyline(img, mask), ...binFeatures(img, mask, opts.nbrThreshold ?? 0.12) };
}
