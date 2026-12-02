// three.js scene: terrain, sea, sky, sun and the ray-marched cloud / rain volume.
import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { HALF_X, HALF_Z, VEX, H_TOP, GRID_NX, GRID_NY, ISLAND, lonLatToWorld } from './config.js';
import { VOL } from './cloudfield.js';

export { THREE };

export async function loadTerrain() {
  const meta = await (await fetch('data/terrain.json')).json();
  const img = new Image();
  img.src = 'data/heightmap.png';
  await img.decode();
  const c = document.createElement('canvas');
  c.width = meta.width; c.height = meta.height;
  const g = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' });
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, meta.width, meta.height).data;
  const h = new Float32Array(meta.width * meta.height); // km, row 0 = north
  let max = 0;
  for (let i = 0; i < h.length; i++) { h[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 8000; if (h[i] > max) max = h[i]; }
  if (Math.abs(max * 1000 - meta.max_m) > 5) throw new Error(`heightmap decode mismatch (${Math.round(max * 1000)} m vs ${Math.round(meta.max_m)} m)`);
  const W = meta.width, H = meta.height;
  const heightAt = (wx, wz) => {
    const fx = ((wx + HALF_X) / (2 * HALF_X)) * (W - 1), fz = ((wz + HALF_Z) / (2 * HALF_Z)) * (H - 1);
    if (fx < 0 || fz < 0 || fx > W - 1 || fz > H - 1) return 0;
    const x0 = Math.min(Math.floor(fx), W - 2), z0 = Math.min(Math.floor(fz), H - 2), ax = fx - x0, az = fz - z0;
    const i = z0 * W + x0;
    return (h[i] * (1 - ax) + h[i + 1] * ax) * (1 - az) + (h[i + W] * (1 - ax) + h[i + W + 1] * ax) * az;
  };
  return { meta, h, W, H, max, heightAt };
}

// Terrain tint (sRGB-ish): warm coastal greens -> dark laurel forest -> heath -> bare rock.
function terrainColor(hKm, slope, out) {
  const stops = [[0, 0.46, 0.46, 0.26], [0.25, 0.33, 0.42, 0.21], [0.8, 0.17, 0.32, 0.15], [1.3, 0.30, 0.37, 0.19], [1.6, 0.40, 0.37, 0.25], [1.9, 0.44, 0.38, 0.31]];
  let k = 1;
  while (k < stops.length - 1 && stops[k][0] < hKm) k++;
  const a = stops[k - 1], b = stops[k], f = Math.min(Math.max((hKm - a[0]) / (b[0] - a[0]), 0), 1);
  const rock = Math.min(Math.max((slope - 0.7) / 0.8, 0), 1) * 0.55;
  for (let c = 0; c < 3; c++) {
    const v = a[c + 1] + f * (b[c + 1] - a[c + 1]);
    out[c] = v * (1 - rock) + [0.38, 0.31, 0.26][c] * rock;
  }
}

// ---------------------------------------------------------------- procedural tileable 3D noise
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
function makeNoiseTextures() {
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
  const shape = new THREE.Data3DTexture(data, N, N, N);
  shape.format = THREE.RGBAFormat; shape.type = THREE.UnsignedByteType;
  shape.minFilter = shape.magFilter = THREE.LinearFilter;
  shape.wrapS = shape.wrapT = shape.wrapR = THREE.RepeatWrapping; shape.unpackAlignment = 1; shape.needsUpdate = true;
  const M = 32;
  const d1 = worley3(M, 2, 7), d2 = worley3(M, 4, 8), d3 = worley3(M, 8, 9);
  const dd = new Uint8Array(M * M * M * 4);
  for (let i = 0; i < M * M * M; i++) {
    dd[i * 4] = Math.round(d1[i] * 255); dd[i * 4 + 1] = Math.round(d2[i] * 255); dd[i * 4 + 2] = Math.round(d3[i] * 255); dd[i * 4 + 3] = 255;
  }
  const detail = new THREE.Data3DTexture(dd, M, M, M);
  detail.format = THREE.RGBAFormat; detail.type = THREE.UnsignedByteType;
  detail.minFilter = detail.magFilter = THREE.LinearFilter;
  detail.wrapS = detail.wrapT = detail.wrapR = THREE.RepeatWrapping; detail.unpackAlignment = 1; detail.needsUpdate = true;
  return { shape, detail };
}

// ---------------------------------------------------------------- water surface texture
// A tileable height field made of several octaves of smooth noise. RG = surface slope, B = height.
// The sea shader scrolls three differently scaled copies over each other, which never visibly
// repeats and has none of the regular "corrugated" look of summed sine waves.
function makeWaterTexture(THREE) {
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
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- shared GLSL
const GLSL_COMMON = `
  uniform vec3 uSunV, uZenith, uHorizon, uGlow, uSunCol, uAmbTop, uAmbBot, uGrade;
  uniform float uNight, uExposure, uHazeK, uFrame;
  float ign(vec2 p){ p += uFrame * vec2(5.588238, 3.143129); return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec3 skyBase(vec3 d){
    float y = max(d.y, 0.0), s = max(dot(d, uSunV), 0.0);
    float hz = pow(1.0 - y, 4.0);
    vec3 c = mix(uZenith, uHorizon, clamp(hz * 0.85 + pow(1.0 - y, 1.6) * 0.15, 0.0, 1.0));
    float lowband = exp(-y * 9.0);
    c += uGlow * (0.20 * pow(s, 3.0) * (0.35 + 0.65 * lowband) + 0.65 * pow(s, 18.0) * (0.25 + 0.75 * lowband) + 1.6 * pow(s, 160.0));
    return c;
  }
  vec3 skyCol(vec3 d){
    vec3 c = skyBase(d);
    float y = max(d.y, 0.0), s = max(dot(d, uSunV), 0.0);
    c += uGlow * smoothstep(0.99972, 0.99988, s) * 22.0;
    if (uNight > 0.02 && d.y > 0.0) { // sparse stars
      vec2 gp = vec2(atan(d.z, d.x) * 143.0, asin(clamp(d.y, -1.0, 1.0)) * 286.0);
      vec2 id = floor(gp), f = fract(gp);
      float h = h21(id), h2 = h21(id + 17.3);
      if (h > 0.985) c += vec3(0.85, 0.9, 1.0) * smoothstep(0.2, 0.0, length(f - (0.2 + 0.6 * vec2(h2, fract(h * 91.7))))) * (0.3 + 1.2 * h2) * uNight * smoothstep(0.0, 0.2, y) * 0.9;
    }
    return c;
  }
  vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
  vec3 finalize(vec3 c){ c = aces(c * uGrade * uExposure); return pow(c, vec3(1.0 / 2.2)); }
  // aerial perspective: blend toward the horizon colour with distance (thinner when high up)
  vec3 hazeCol(vec3 rd){ return skyBase(normalize(vec3(rd.x, max(rd.y, 0.0) * 0.4 + 0.015, rd.z))); }
  float hazeAmt(float dist, float yA, float yB){ return 1.0 - exp(-dist * uHazeK * exp(-0.045 * max(0.5 * (yA + yB), 0.0))); }
`;
const GLSL_VOL = `
  uniform sampler3D uVolA, uVolB; uniform float uMix; uniform vec3 uHalf;
  // Outside the forecast grid the edge values are held and faded out over half a domain width,
  // so the cloud field thins into the distance instead of stopping at a visible border.
  float edgeFade(vec2 uv){
    vec2 o = max(max(-uv, uv - 1.0), 0.0);
    return 1.0 - smoothstep(0.0, 0.5, max(o.x, o.y) + 0.35 * min(o.x, o.y));
  }
  float fracFast(vec3 p){ // final cloud fraction at the current hour, no wind advection (cheap)
    vec2 uv = (p.xz + uHalf.xz) / (2.0 * uHalf.xz);
    if (p.y < 0.0 || p.y > uHalf.y) return 0.0;
    float e = edgeFade(uv); if (e <= 0.0) return 0.0;
    vec3 q = vec3(uv.x, pow(p.y / uHalf.y, 1.0 / 1.8), uv.y);
    return mix(texture(uVolA, q).g, texture(uVolB, q).g, uMix) * e;
  }
`;
const PRE = 'precision highp float; precision highp sampler3D;';

export function createScene(canvas, terrain) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 is required');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.2, 4000);
  const c0 = lonLatToWorld(ISLAND.lon, ISLAND.lat);
  camera.position.set(c0.x - 30, 17, c0.z + 52);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(c0.x, 1, c0.z);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.497;
  controls.minDistance = 1.5;
  controls.maxDistance = 420;
  controls.screenSpacePanning = false;
  controls.zoomToCursor = true;

  // shared atmosphere uniforms (same objects in every material)
  const U = {
    uSunV: { value: new THREE.Vector3(0, 1, 0) },
    uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() },
    uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmbTop: { value: new THREE.Color(0.5, 0.55, 0.6) }, uAmbBot: { value: new THREE.Color(0.2, 0.2, 0.2) },
    uGrade: { value: new THREE.Color(1, 1, 1) }, uNight: { value: 0 }, uExposure: { value: 0.82 }, uHazeK: { value: 0.0055 },
    uClock: { value: 0 }, uFrame: { value: 0 },
  };

  // --- terrain
  const SX = 639, SZ = 451;
  const geo = new THREE.PlaneGeometry(2 * HALF_X, 2 * HALF_Z, SX, SZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), rgb = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = terrain.heightAt(x, z);
    pos.setY(i, h > 0.0005 ? h * VEX : -0.08);
    const e = 0.12;
    const slope = Math.hypot(terrain.heightAt(x + e, z) - terrain.heightAt(x - e, z), terrain.heightAt(x, z + e) - terrain.heightAt(x, z - e)) / (2 * e);
    terrainColor(h, slope, rgb);
    // soft curvature occlusion: valleys darker, ridges a touch brighter
    const r = 0.45, avg = (terrain.heightAt(x + r, z) + terrain.heightAt(x - r, z) + terrain.heightAt(x, z + r) + terrain.heightAt(x, z - r)) / 4;
    const ao = 1 + Math.min(Math.max((h - avg) * 2.6, -0.32), 0.1);
    col[i * 3] = rgb[0] * ao; col[i * 3 + 1] = rgb[1] * ao; col[i * 3 + 2] = rgb[2] * ao;
  }
  geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();

  // --- noise, height and rain textures
  const volOf = () => {
    const t = new THREE.Data3DTexture(new Uint8Array(VOL.nx * VOL.nv * VOL.nz * 2), VOL.nx, VOL.nv, VOL.nz);
    t.format = THREE.RGFormat; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const volA = volOf(), volB = volOf();
  const { shape: shapeTex, detail: detailTex } = makeNoiseTextures();

  const HW = 768, HH = 544, hd = new Uint8Array(HW * HH);
  for (let z = 0; z < HH; z++) for (let x = 0; x < HW; x++) {
    hd[z * HW + x] = Math.min(255, Math.round((terrain.heightAt(-HALF_X + (x / (HW - 1)) * 2 * HALF_X, -HALF_Z + (z / (HH - 1)) * 2 * HALF_Z) / 2.0) * 255));
  }
  const hTex = new THREE.DataTexture(hd, HW, HH, THREE.RedFormat);
  hTex.minFilter = hTex.magFilter = THREE.LinearFilter; hTex.unpackAlignment = 1; hTex.needsUpdate = true;
  const rainData = new Uint8Array(GRID_NX * GRID_NY);
  const rainTex = new THREE.DataTexture(rainData, GRID_NX, GRID_NY, THREE.RedFormat);
  rainTex.minFilter = rainTex.magFilter = THREE.LinearFilter; rainTex.unpackAlignment = 1; rainTex.needsUpdate = true;

  const topY = H_TOP * VEX;
  const mixU = { value: 0 }, halfU = { value: new THREE.Vector3(HALF_X, topY, HALF_Z) };
  const sunDirU = { value: new THREE.Vector3(0, 1, 0) };

  // --- terrain material
  const landMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uVolA: { value: volA }, uVolB: { value: volB }, uMix: mixU, uHalf: halfU, uShape: { value: shapeTex } },
    vertexShader: `attribute vec3 aCol; varying vec3 vW, vN, vC;
      void main(){ vW = position; vN = normal; vC = aCol; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${PRE} uniform sampler3D uShape; ${GLSL_COMMON} ${GLSL_VOL}
      varying vec3 vW, vN, vC;
      void main(){
        if (vW.y < 0.004) discard; // the sea floor skirt must never show through the water
        vec3 n = normalize(vN), V = vW - cameraPosition; float dist = length(V); vec3 rd = V / dist;
        vec3 alb = pow(vC, vec3(2.2));
        float dn = texture(uShape, vec3(vW.x * 0.41, vW.z * 0.41, 0.31)).r;
        alb *= mix(1.0, 0.82 + 0.4 * dn, 1.0 - smoothstep(6.0, 40.0, dist));
        // close up the ground gets finer texture and small relief, so slopes do not look like plastic
        float close = 1.0 - smoothstep(2.0, 16.0, dist);
        if (close > 0.0) {
          vec4 fine = texture(uShape, vec3(vW.x * 1.7, vW.z * 1.7, 0.63));
          alb *= mix(1.0, 0.80 + 0.42 * fine.g, close);
          n = normalize(n + vec3(fine.b - 0.5, 0.0, fine.a - 0.5) * 0.55 * close);
        }
        float ndl = max(dot(n, uSunV), 0.0);
        // cloud shadows: look up the volume where the sun ray crosses a few cloud altitudes
        float tot = 0.0;
        if (uSunV.y > 0.03 && uSunCol.r > 0.01) {
          float hs[3] = float[3](1.5, 3.2, 6.5), wt[3] = float[3](0.95, 0.75, 0.3);
          for (int i = 0; i < 3; i++) { float t = (hs[i] - vW.y) / uSunV.y; if (t > 0.0 && t < 160.0) tot += fracFast(vW + uSunV * t) * wt[i]; }
        }
        float sh = mix(0.10, 1.0, exp(-1.5 * tot));
        float hh = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 amb = mix(uAmbBot, uAmbTop, hh) * mix(0.62, 1.0, sh);
        vec3 c = alb * (uSunCol * ndl * sh + amb);
        // faint warm rim from low sun on lit slopes
        c = mix(c, hazeCol(rd), hazeAmt(dist, cameraPosition.y, vW.y));
        gl_FragColor = vec4(finalize(c), 1.0);
      }`,
  });
  const land = new THREE.Mesh(geo, landMat);
  scene.add(land);

  // --- sea
  const seaMat = new THREE.ShaderMaterial({
    uniforms: { ...U, uHeight: { value: hTex }, uWater: { value: makeWaterTexture(THREE) }, uVolA: { value: volA }, uVolB: { value: volB }, uMix: mixU, uHalf: halfU },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${PRE} uniform sampler2D uHeight, uWater; uniform float uClock; ${GLSL_COMMON} ${GLSL_VOL}
      varying vec3 vW;
      float land(vec2 xz){
        vec2 uv = (xz + uHalf.xz) / (2.0 * uHalf.xz);
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
        return step(0.0012, texture(uHeight, uv).r);
      }
      void main(){
        vec3 V = vW - cameraPosition; float dist = length(V); vec3 rd = V / dist;
        vec2 p = vW.xz; float t = uClock * 0.6;
        // three drifting layers: long swell, wind waves, fine ripples. Each fades out with distance
        // before it could shimmer, leaving a calm, slightly rough surface far away.
        vec4 w1 = texture(uWater, p * 0.021 + t * vec2(0.0055, 0.0032));
        vec4 w2 = texture(uWater, p * 0.083 + t * vec2(-0.0105, 0.0078) + w1.rg * 0.02);
        vec4 w3 = texture(uWater, p * 0.37 + t * vec2(0.019, -0.026));
        float f1 = 1.0 - smoothstep(120.0, 420.0, dist), f2 = 1.0 - smoothstep(35.0, 140.0, dist), f3 = 1.0 - smoothstep(6.0, 34.0, dist);
        vec2 g = (w1.rg - 0.5) * 0.16 * f1 + (w2.rg - 0.5) * 0.20 * f2 + (w3.rg - 0.5) * 0.15 * f3;
        vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
        float ndv = clamp(dot(n, -rd), 0.0, 1.0);
        float F = 0.02 + 0.90 * pow(1.0 - ndv, 5.0);
        vec3 R = reflect(rd, n); R.y = abs(R.y) * 0.98 + 0.004; R = normalize(R);
        // what the surface mirrors: sky, and the clouds standing above it
        vec3 refl = skyBase(R);
        float cl = 0.0, shade = 0.0;
        float sunUp = clamp(uSunV.y * 3.0, 0.0, 1.0);
        if (dist < 260.0) {
          vec3 q = vW + R * (3.0 / max(R.y, 0.06));                     // reflected ray at ~1.5 km
          cl = fracFast(q) * (1.0 - smoothstep(60.0, 200.0, length(q.xz - p)));
          if (uSunV.y > 0.03) shade = fracFast(vW + uSunV * (2.6 / uSunV.y)) * 0.9 + fracFast(vW + uSunV * (6.0 / uSunV.y)) * 0.35;
        }
        float lit = mix(0.22, 1.0, exp(-1.6 * shade));                 // cloud shadow on the water
        vec3 cloudCol = uAmbTop * 0.85 + uSunCol * 0.42 * sunUp;
        refl = mix(refl, cloudCol, clamp(cl * 1.15, 0.0, 0.85));
        // coast proximity -> turquoise shallows and a soft foam line
        float near = 0.0, mid = 0.0, rim = 0.0;
        vec2 uv = (p + uHalf.xz) / (2.0 * uHalf.xz);
        if (uv.x > -0.02 && uv.x < 1.02 && uv.y > -0.02 && uv.y < 1.02 && dist < 220.0) {
          const vec2 D[4] = vec2[4](vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0));
          const vec2 E[4] = vec2[4](vec2(0.7, 0.7), vec2(-0.7, 0.7), vec2(0.7, -0.7), vec2(-0.7, -0.7));
          for (int i = 0; i < 4; i++) { rim += land(p + D[i] * 0.16); near += land(p + E[i] * 0.55); mid += land(p + D[i] * 1.7) + land(p + E[i] * 2.6); }
          rim *= 0.25; near *= 0.25; mid *= 0.125;
        }
        float shallow = clamp(near * 0.9 + mid * 0.8 + rim, 0.0, 1.0);
        // water body: deep ocean blue, lighter where waves face the light, turquoise over the shelf
        vec3 deep = vec3(0.005, 0.040, 0.086), scatter = vec3(0.010, 0.105, 0.135), shal = vec3(0.030, 0.290, 0.300);
        vec3 light = uAmbTop * 0.95 + uSunCol * 0.20 * sunUp * lit;
        float crest = smoothstep(0.45, 0.95, w2.b * f2 + w1.b * 0.35 * f1);
        vec3 body = mix(mix(deep, scatter, 0.35 + 0.45 * crest * sunUp), shal, shallow) * light * 2.1 + deep * 0.12;
        // sun on the water: a wide soft path with a brighter core, dimmed under cloud
        float sp = max(dot(R, uSunV), 0.0);
        vec3 glint = uSunCol * lit * (pow(sp, 420.0) * 22.0 + pow(sp, 60.0) * 1.3 + pow(sp, 9.0) * 0.10);
        vec3 c = mix(body, refl, F) + glint * (0.25 + 0.75 * F);
        // foam: an irregular, slowly breathing line along the shore
        float breath = 0.5 + 0.5 * sin(t * 0.9 + w1.b * 9.0);
        float foam = smoothstep(0.15, 0.9, rim) * smoothstep(0.35, 0.75, w3.b * 0.6 + w2.b * 0.4 + breath * 0.25) * (1.0 - smoothstep(25.0, 80.0, dist));
        c = mix(c, (uAmbTop + uSunCol * 0.40 * sunUp * lit) * 0.92, foam * 0.6);
        c = mix(c, hazeCol(rd), hazeAmt(dist, cameraPosition.y, 0.0));
        c += (ign(gl_FragCoord.xy) - 0.5) * (1.0 / 255.0); // no banding on the big smooth gradients
        gl_FragColor = vec4(finalize(c), 1.0);
      }`,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), seaMat);
  scene.add(sea);

  const sunLight = new THREE.DirectionalLight(0xffffff, 2.4);
  const hemi = new THREE.HemisphereLight(0xbfd6ff, 0x3a3a30, 0.9);
  scene.add(sunLight, sunLight.target, hemi);

  // --- sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { ...U },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + cameraPosition, 1.0); }',
    fragmentShader: `${PRE} ${GLSL_COMMON} varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        vec3 c = skyCol(d);
        if (d.y < 0.0) c = mix(c, hazeCol(d) * 0.8, min(-d.y * 8.0, 1.0));
        c += (ign(gl_FragCoord.xy) - 0.5) * (1.0 / 255.0) / max(uExposure, 0.2); // de-band the gradient
        gl_FragColor = vec4(finalize(c), 1.0); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);

  // --- cloud volume
  const cloudMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true,
    uniforms: {
      ...U,
      uVolA: { value: volA }, uVolB: { value: volB }, uMix: mixU, uShape: { value: shapeTex }, uDetail: { value: detailTex }, uHeight: { value: hTex }, uRain: { value: rainTex },
      uHalf: halfU, uSunDir: sunDirU,
      uDrift: { value: new THREE.Vector3() }, uClouds: { value: 1 }, uRainOn: { value: 1 }, uHigh: { value: 1 },
      uWind: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${PRE}
      uniform sampler3D uShape, uDetail; uniform sampler2D uHeight, uRain;
      uniform float uClock, uClouds, uRainOn, uHigh; uniform vec2 uWind[4]; uniform vec3 uSunDir, uDrift;
      ${GLSL_COMMON} ${GLSL_VOL}
      varying vec3 vW;
      const float VEX = ${VEX.toFixed(2)}; const float HTOP = ${H_TOP.toFixed(1)}; const int STEPS = 136; const float EXT = 2.0;
      vec2 windAt(float hkm){ // steering wind (world km per hour) at this height
        if (hkm < 0.75) return uWind[0];
        if (hkm < 1.5) return mix(uWind[0], uWind[1], (hkm - 0.75) / 0.75);
        if (hkm < 3.0) return mix(uWind[1], uWind[2], (hkm - 1.5) / 1.5);
        if (hkm < 5.5) return mix(uWind[2], uWind[3], (hkm - 3.0) / 2.5);
        return uWind[3];
      }
      // Cloud fraction at a world position. The travelling part (channel r) is carried by the
      // wind at its own height between the two forecast hours; the terrain-forced part (g - r)
      // stays put, because cap and upslope clouds form in place while the air flows through.
      float frac(vec3 p){
        vec2 uv = (p.xz + uHalf.xz) / (2.0 * uHalf.xz);
        if (p.y < 0.0 || p.y > uHalf.y) return 0.0;
        float e = edgeFade(uv); if (e <= 0.0) return 0.0;
        vec3 q = vec3(uv.x, pow(p.y / uHalf.y, 1.0 / 1.8), uv.y);
        vec2 w = windAt(p.y / VEX) / (2.0 * uHalf.xz);
        vec2 a0 = texture(uVolA, q).rg, b0 = texture(uVolB, q).rg;
        float bgA = texture(uVolA, vec3(q.x - w.x * uMix, q.y, q.z - w.y * uMix)).r;
        float bgB = texture(uVolB, vec3(q.x + w.x * (1.0 - uMix), q.y, q.z + w.y * (1.0 - uMix))).r;
        float forced = mix(a0.g - a0.r, b0.g - b0.r, uMix);
        return clamp(mix(bgA, bgB, uMix) + forced, 0.0, 1.0) * e;
      }
      // coverage remap of the billow noise -> density 0..1 (cov = data-driven fraction)
      float billow(vec3 p, float cov, float lod){
        vec4 nz = texture(uShape, p * vec3(0.085, 0.14, 0.085) + uDrift);
        float wf = nz.g * 0.55 + nz.b * 0.3 + nz.a * 0.15 * lod + nz.a * 0.15 * (1.0 - lod) * 0.5;
        float shp = nz.r * 0.62 + wf * 0.38;
        float d = clamp((shp - (1.0 - cov * 1.02)) / (0.26 + 0.5 * cov), 0.0, 1.0);
        return d * d * (3.0 - 2.0 * d);
      }
      float cirrus(vec3 p, float cov, vec2 wd, float lod){
        vec2 q = vec2(dot(p.xz, wd), dot(p.xz, vec2(-wd.y, wd.x)));
        vec4 nz = texture(uShape, vec3(q.x * 0.018, p.y * 0.07, q.y * 0.11) + uDrift * 0.25);
        float s = nz.r * (0.55 + 0.45 * (1.0 - lod)) + nz.b * 0.45 * lod;
        return clamp((s - (1.0 - cov * 0.9)) / (0.35 + 0.4 * cov), 0.0, 1.0);
      }
      float hgN(float c, float g){ float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }
      float phase(float c, float k){ return mix(hgN(c, -0.28 * k), hgN(c, 0.62 * k), 0.3) * 0.5 + 0.5 * 0.35; }
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vW - ro);
        vec3 bmin = vec3(-uHalf.x * EXT, 0.0, -uHalf.z * EXT), bmax = vec3(uHalf.x * EXT, uHalf.y, uHalf.z * EXT);
        vec3 inv = 1.0 / rd, ta = (bmin - ro) * inv, tb = (bmax - ro) * inv;
        vec3 tmin = min(ta, tb), tmax = max(ta, tb);
        float t0 = max(max(tmin.x, tmin.y), max(tmin.z, 0.0)), t1 = min(tmax.x, min(tmax.y, tmax.z));
        if (t1 <= t0) discard;
        float jit = ign(gl_FragCoord.xy);
        float cosT = dot(rd, uSunDir);
        float ph0 = phase(cosT, 1.0), ph1 = phase(cosT, 0.5), ph2 = phase(cosT, 0.25);
        vec2 wdir = normalize(uWind[3] + vec2(0.001, 0.0));
        float t = t0 + jit * clamp(0.14 + 0.03 * t0, 0.14, 1.4);
        vec3 acc = vec3(0.0); float T = 1.0, wsum = 0.0, skip = 1.0;
        for (int i = 0; i < STEPS; i++) {
          if (t >= t1 || T < 0.03) break;
          vec3 p = ro + rd * t;
          float ds = min(clamp(0.14 + 0.03 * t, 0.14, 0.9 + 0.006 * t) * skip, 1.0 + 0.007 * t);
          // never step over a whole cloud layer: limit the vertical travel per step (finer in the low-cloud band)
          ds = min(ds, (p.y < 7.0 ? 0.42 : 1.1) / max(abs(rd.y), 0.07));
          vec2 uv = (p.xz + uHalf.xz) / (2.0 * uHalf.xz);
          float ground = texture(uHeight, uv).r * 2.0 * VEX;
          if (p.y < ground) break;
          float cf = frac(p) * uClouds * (p.y > 3.0 * VEX ? uHigh : 1.0);
          if (cf > 0.012) {
            skip = 1.0; ds = min(ds, 0.55 + 0.006 * t);
            float hi = smoothstep(2.6 * VEX, 4.6 * VEX, p.y);
            float lod = 1.0 - smoothstep(8.0, 40.0, t);
            float d = hi < 0.99 ? billow(p, cf, lod) : 0.0;
            if (hi > 0.01) d = mix(d, cirrus(p, cf, wdir, lod) * 0.9, hi);
            if (d > 0.0 && hi < 0.99 && lod > 0.01) { // erosion: wispy edges, cauliflower detail
              vec3 dt = texture(uDetail, p * 0.43 + uDrift * 5.0).rgb;
              float er = 1.0 - (dt.r * 0.5 + dt.g * 0.32 + dt.b * 0.18);
              d = max(d - er * 0.34 * lod * (1.0 - 0.5 * d), 0.0);
            }
            if (d > 0.004) {
              float sig = mix(2.7, 0.3, hi); // extinction per world km: cirrus is optically thin
              // sun-ward optical depth: two noise taps for billow shadowing + two coarse volume taps
              float tau = billow(p + uSunDir * 0.45, cf, 0.0) * 0.45 + billow(p + uSunDir * 1.2, cf, 0.0) * 0.8;
              tau += (fracFast(p + uSunDir * 2.4) * 1.4 + fracFast(p + uSunDir * 5.5) * 3.0) * 0.55;
              tau *= sig;
              float cover = fracFast(p + vec3(0.0, 1.0, 0.0));
              float L = exp(-tau) * ph0 + 0.5 * exp(-tau * 0.4) * ph1 + 0.25 * exp(-tau * 0.16) * ph2;
              float powder = 0.6 + 0.4 * (1.0 - exp(-d * sig * 2.2));
              powder = mix(powder, 1.0, smoothstep(-0.1, 0.8, cosT) * 0.7);
              vec3 sunL = uSunCol * L * 0.72 * powder;
              vec3 ambL = mix(uAmbBot, uAmbTop, clamp(1.0 - cover * 0.85, 0.0, 1.0)) * (0.42 + 0.58 * exp(-tau * 0.25));
              vec3 c = sunL + ambL;
              float a = 1.0 - exp(-sig * d * ds);
              acc += T * a * c; wsum += T * a * t; T *= 1.0 - a;
            }
          } else {
            skip = min(skip * 1.25, 1.8);
          }
          if (uRainOn > 0.5 && p.y < 2.4 * VEX) {
            float r = texture(uRain, vec2(uv.x, 1.0 - uv.y)).r * 12.0 * edgeFade(uv); // mm/h
            if (r > 0.08) {
              float under = smoothstep(0.05, 0.5, fracFast(p + vec3(0.0, 1.6, 0.0)));
              float streak = texture(uShape, vec3(p.x * 0.1, p.y * 0.012 + uClock * 0.12, p.z * 0.1)).r;
              float d = clamp(r / 4.0, 0.08, 1.0) * smoothstep(0.30, 0.85, streak) * under * (1.0 - smoothstep(1.3 * VEX, 2.4 * VEX, p.y));
              float a = 1.0 - exp(-d * 0.38 * ds);
              acc += T * a * vec3(0.46, 0.54, 0.66) * (uAmbTop * 0.9 + uSunCol * 0.12); wsum += T * a * t; T *= 1.0 - a;
            }
          }
          t += ds;
        }
        float alpha = 1.0 - T;
        if (alpha < 0.002) { gl_FragColor = vec4(0.0); return; }
        vec3 col = acc / alpha;
        float md = wsum / alpha;
        col = mix(col, hazeCol(rd), hazeAmt(md, ro.y, ro.y + rd.y * md));
        gl_FragColor = vec4(finalize(col) * alpha, alpha);
      }`,
  });
  const cloudBox = new THREE.Mesh(new THREE.BoxGeometry(4 * HALF_X, topY, 4 * HALF_Z), cloudMat); // twice the data domain, see EXT
  cloudBox.position.y = topY / 2; cloudBox.renderOrder = 10; cloudBox.frustumCulled = false;
  // Clouds are soft, so they are ray-marched into their own, smaller image and blended over the
  // sharp terrain: a fraction of the pixels for the costliest pass. `cloudScale` follows the frame
  // rate (see adapt()), so a phone keeps its 60 fps and a strong GPU gets full-resolution clouds.
  const cloudScene = new THREE.Scene();
  cloudScene.add(cloudBox);
  const cloudRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const compMat = new THREE.ShaderMaterial({
    uniforms: { uTex: { value: cloudRT.texture }, uTexel: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    // The ray start is dithered per pixel (it hides banding); a small soft filter here takes the
    // dither out again, so cloud edges read as soft rather than as sparkling dots. Five bilinear
    // taps make a ~3x3 tent over the cloud image's own pixels.
    fragmentShader: `uniform sampler2D uTex; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec2 o = uTexel * 0.75;
        vec4 c = texture2D(uTex, vUv) * 0.28
          + (texture2D(uTex, vUv + vec2(o.x, o.y)) + texture2D(uTex, vUv + vec2(-o.x, o.y))
           + texture2D(uTex, vUv + vec2(o.x, -o.y)) + texture2D(uTex, vUv + vec2(-o.x, -o.y))) * 0.18;
        gl_FragColor = c;
      }`,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, // premultiplied
  });
  const compQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), compMat); compQuad.frustumCulled = false;
  const compScene = new THREE.Scene(); compScene.add(compQuad);
  const compCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  scene.onBeforeRender = () => { U.uFrame.value = (U.uFrame.value + 1) % 8; };
  const overlay = new THREE.Group(); // webcam cones, wind arrows: drawn over the clouds
  overlay.renderOrder = 20;
  const overlayScene = new THREE.Scene();
  overlayScene.add(overlay);

  const coarse = matchMedia('(pointer: coarse)').matches;
  const SCALES = [1, 0.85, 0.7, 0.6, 0.5, 0.42, 0.35];
  let scaleIdx = coarse ? 2 : 1; // start a step lower on phones; adapt() settles it within seconds
  const view = { cloudScale: SCALES[scaleIdx] };
  function sizeClouds() {
    const b = renderer.getDrawingBufferSize(new THREE.Vector2());
    const w = Math.max(1, Math.round(b.x * view.cloudScale)), h = Math.max(1, Math.round(b.y * view.cloudScale));
    if (cloudRT.width !== w || cloudRT.height !== h) { cloudRT.setSize(w, h); compMat.uniforms.uTexel.value.set(1 / w, 1 / h); }
  }
  const clear = new THREE.Color();
  function draw() {
    sizeClouds(); // cheap; follows any change of the canvas size or pixel ratio
    renderer.render(scene, camera);                       // sky, sea, land (and their depth)
    const prevTarget = renderer.getRenderTarget(), prevAlpha = renderer.getClearAlpha(), prevAuto = renderer.autoClear;
    renderer.getClearColor(clear);
    renderer.setRenderTarget(cloudRT); renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false);
    renderer.render(cloudScene, camera);                  // clouds, smaller
    renderer.setRenderTarget(prevTarget); renderer.setClearColor(clear, prevAlpha);
    renderer.autoClear = false;
    renderer.render(compScene, compCam);                  // blended over the terrain
    renderer.render(overlayScene, camera);                // cones, sightings, wind: on top, depth-tested against the land
    renderer.autoClear = prevAuto;
  }
  // Frame-rate governor. Only the cloud image changes size, never the canvas.
  // - a run of slow frames (average over 22 ms, under ~45 fps): one step smaller;
  // - a few seconds of on-time frames (a 60 Hz screen delivers one every 16.7 ms): try one step
  //   larger. If that step soon proves too slow, step back and wait twice as long before trying
  //   again, so a GPU on the edge settles instead of hunting.
  let ema = 16.7, slowRun = 0, goodRun = 0, upWait = 300, sinceUp = Infinity, probing = false;
  function adapt(dtMs) {
    ema += (Math.min(dtMs, 100) - ema) * 0.1;
    sinceUp++;
    if (ema > 22) { slowRun++; goodRun = 0; } else if (ema < 18.5) { goodRun++; slowRun = 0; } else { slowRun = 0; goodRun = 0; }
    // right after trying a step up, retreat quickly if it does not hold (a short hiccup, not a second of it)
    if (slowRun > (probing ? 8 : 30) && scaleIdx < SCALES.length - 1) {
      scaleIdx++; slowRun = 0; ema = 18;
      if (probing) upWait = Math.min(upWait * 2, 9000); // that step up was too much: wait twice as long
      probing = false;
    } else if (goodRun > upWait && scaleIdx > 0) {
      scaleIdx--; goodRun = 0; sinceUp = 0; probing = true;
    } else {
      if (probing && sinceUp > 1200) { probing = false; upWait = Math.max(300, upWait / 2); } // it held: be braver again
      return false;
    }
    view.cloudScale = SCALES[scaleIdx]; sizeClouds();
    return true;
  }
  const atLowest = () => scaleIdx === SCALES.length - 1;

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    sizeClouds();
  }
  window.addEventListener('resize', resize);
  resize();

  const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // Set all sun-dependent lighting from a sun unit vector + altitude in degrees.
  function setSun(vec, alt) {
    const day = smooth(-7, 7, alt), warm = smooth(0, 24, alt), up = smooth(-5, 1.5, alt);
    const gold = (1 - warm) * smooth(-6, 3, alt); // golden hour / sunset strength
    const sunCol = mix3([1.0, 0.36, 0.11], [1.0, 0.90, 0.76], warm).map((v) => v * up * (2.3 + 1.4 * warm));
    const dir = new THREE.Vector3(vec[0], vec[1] * VEX, vec[2]).normalize(); // scene is vertically exaggerated
    sunDirU.value.set(dir.x, Math.max(dir.y, 0.03), dir.z).normalize();
    U.uSunV.value.copy(dir);
    U.uSunCol.value.setRGB(...sunCol);
    // sky ambient seen by clouds and ground
    const ambTopDay = mix3([0.46, 0.34, 0.36], [0.50, 0.62, 0.86], warm);
    U.uAmbTop.value.setRGB(...mix3([0.060, 0.082, 0.160], ambTopDay, day)); // night keeps a soft moonlit ambient
    U.uAmbBot.value.setRGB(...mix3([0.024, 0.032, 0.062], mix3([0.30, 0.22, 0.17], [0.20, 0.23, 0.24], warm), day));
    U.uZenith.value.setRGB(...mix3([0.0012, 0.0025, 0.012], mix3([0.06, 0.10, 0.26], [0.07, 0.20, 0.52], warm), day));
    U.uHorizon.value.setRGB(...mix3([0.006, 0.010, 0.026], mix3([0.50, 0.34, 0.34], [0.50, 0.66, 0.86], warm), day));
    U.uGlow.value.setRGB(...mix3([1.0, 0.42, 0.14], [1.0, 0.86, 0.62], warm).map((v) => v * up * (1.0 + 0.8 * gold)));
    U.uGrade.value.setRGB(...mix3([1.0, 1.0, 1.0], [1.05, 1.0, 0.92], warm * day));
    U.uNight.value = 1 - smooth(-12, -3, alt);
    U.uHazeK.value = 0.0036 + 0.0016 * gold;
    U.uExposure.value = 0.82 + 0.42 * (1 - day); // eyes adapt in the dark
    sunLight.position.copy(dir).multiplyScalar(300); sunLight.target.position.set(0, 0, 0);
    sunLight.color.setRGB(...sunCol.map((v) => Math.min(v / 3, 1))); sunLight.intensity = 2.6 * up;
    hemi.intensity = 0.25 + 1.0 * day; hemi.color.setRGB(...mix3([0.3, 0.35, 0.6], [0.75, 0.84, 1.0], day));
  }
  function setVolumes(a, b) {
    volA.image.data = a; volA.needsUpdate = true;
    volB.image.data = b; volB.needsUpdate = true;
  }
  function setRain(values) { // mm/h per grid point, south-west first
    for (let i = 0; i < rainData.length; i++) rainData[i] = Math.min(255, Math.round(((values[i] || 0) / 12) * 255));
    rainTex.needsUpdate = true;
  }
  // winds: [[u east, v north] m/s] at 0.75, 1.5, 3 and 5.5 km; scale 0 switches cloud travel off
  function setWinds(winds, scale = 1) {
    winds.forEach((w, k) => cloudMat.uniforms.uWind.value[k].set(w[0] * 3.6 * scale, -w[1] * 3.6 * scale));
  }
  view.fps = () => 1000 / ema;
  Object.assign(view, { renderer, scene, camera, controls, cloudMat, overlay, cloudRT, draw, adapt, sizeClouds, atLowest, setSun, setVolumes, setRain, setWinds });
  return view;
}
