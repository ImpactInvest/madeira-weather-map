// three.js scene: terrain, sea, sky, sun and the ray-marched cloud / rain volume.
import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { HALF_X, HALF_Z, VEX, H_TOP, GRID_NX, GRID_NY, ISLAND, lonLatToWorld } from './config.js';
import { VOL } from './cloudfield.js';
import { noiseData } from './noise.js';
import { coastDistance } from './coast.js';
import { STARS } from './starcat.js';
import { starFlux, starColor } from './sky.js';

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

// Terrain tint (sRGB-ish): warm coastal greens -> dark laurel forest -> golden-russet heath -> bare rock.
function terrainColor(hKm, slope, out) {
  const stops = [[0, 0.50, 0.46, 0.25], [0.25, 0.35, 0.42, 0.20], [0.8, 0.17, 0.32, 0.15], [1.3, 0.36, 0.36, 0.17], [1.6, 0.46, 0.35, 0.22], [1.9, 0.46, 0.38, 0.30]];
  let k = 1;
  while (k < stops.length - 1 && stops[k][0] < hKm) k++;
  const a = stops[k - 1], b = stops[k], f = Math.min(Math.max((hKm - a[0]) / (b[0] - a[0]), 0), 1);
  const rock = Math.min(Math.max((slope - 0.7) / 0.8, 0), 1) * 0.55;
  for (let c = 0; c < 3; c++) {
    const v = a[c + 1] + f * (b[c + 1] - a[c + 1]);
    out[c] = v * (1 - rock) + [0.38, 0.31, 0.26][c] * rock;
  }
}

// ---------------------------------------------------------------- procedural textures (see noise.js)
function makeNoiseTextures(noise) {
  const tex3 = (data, n) => {
    const t = new THREE.Data3DTexture(data, n, n, n);
    t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const water = new THREE.DataTexture(noise.water, 256, 256, THREE.RGBAFormat);
  water.wrapS = water.wrapT = THREE.RepeatWrapping; water.minFilter = THREE.LinearMipmapLinearFilter; water.magFilter = THREE.LinearFilter;
  water.generateMipmaps = true; water.anisotropy = 4; water.needsUpdate = true;
  return { shape: tex3(noise.shape, 64), detail: tex3(noise.detail, 32), water };
}

const SEA_LEVEL = 0.0005; // km: ground below this is sea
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
    float s = max(dot(d, uSunV), 0.0);
    c += uGlow * smoothstep(0.99972, 0.99988, s) * 22.0;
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
  // The clouds thin out toward the forecast grid's edge, starting a little inside it, along a soft,
  // rounded and gently wavering border: never a rectangle, and the edge values the texture holds
  // beyond the grid (which would stretch into streaks) are gone before they could show.
  float edgeFade(vec2 uv){
    vec2 a = abs(uv - 0.5) * 2.0; a *= a; a *= a;           // a rounded square (superellipse) ...
    float r = sqrt(sqrt(a.x + a.y));
    float wob = 0.05 * sin(uv.x * 23.0 + uv.y * 7.0) + 0.035 * sin(uv.y * 31.0 - uv.x * 13.0);
    return 1.0 - smoothstep(0.76, 1.2, r + wob);             // ... with a soft, wavering rim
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
// Where rain is expected the ground and the sea take a soft blue wash, deeper where it is heavier, so
// rain reads at a glance from any height (the rain shafts under the clouds only show up close).
// The forecast's rain is a coarse grid; the wash is that grid smoothed, fading out at its rounded edge.
const RAIN_GLSL_COL = 'const vec3 RAIN_COL = vec3(0.17, 0.16, 0.92);'; // an indigo blue that stands out on the turquoise sea and the green land
const GLSL_RAIN = `
  ${RAIN_GLSL_COL}
  uniform sampler2D uRain; uniform float uRainOn;
  float rainAt(vec2 xz){ // mm/h
    vec2 uv = (xz + uHalf.xz) / (2.0 * uHalf.xz);
    vec2 n = vec2(${GRID_NX}.0, ${GRID_NY}.0);
    vec2 tc = (vec2(uv.x, 1.0 - uv.y) * (n - 1.0) + 0.5) / n; // grid points sit on texel centres
    return texture(uRain, tc).r * 12.0 * edgeFade(uv) * uRainOn;
  }
  vec3 rainWash(vec3 c, vec2 xz){
    if (uRainOn < 0.003) return c;
    float r = rainAt(xz);
    float a = smoothstep(0.08, 0.5, r) * (0.5 + 0.3 * smoothstep(0.5, 4.0, r));
    if (a <= 0.0) return c;
    float light = dot(uAmbTop * 0.85 + uSunCol * 0.18, vec3(0.333));
    return mix(c, RAIN_COL * light * 0.8, a);
  }
`;
// The coast, shared by the sea and the land so the two meet in one soft line: signed distance to the
// waterline in km (positive at sea), and the surf drawn on both sides of it.
const GLSL_COAST = `
  uniform sampler2D uCoast; uniform vec2 uCoastHalf;
  float coastD(vec2 xz){
    vec2 uv = (xz + uCoastHalf) / (2.0 * uCoastHalf);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 50.0;
    return texture(uCoast, uv).r;
  }
  // Foam at signed distance d (km) from the waterline, fp = km per pixel there, t = sea clock,
  // n = slow noise in [0,1] along the shore. Waves roll in, steepen and break into a broken white
  // line that washes up and back; every part fades out before it could shimmer in the distance.
  // the three noise values the surf needs at xz, slow to fine (shared so sea and land match exactly)
  vec4 surfNoise(vec2 xz, float t){
    return vec4(texture(uWater, xz * 0.06 + t * vec2(0.0055, 0.0032)).b,
                texture(uWater, xz * 0.9 + t * vec2(-0.0105, 0.0078)).br,
                texture(uWater, xz * 3.7 + t * vec2(0.021, -0.017)).b);
  }
  float surf(float d, float fp, float t, vec4 n){
    // swash: the thin line where the sea runs up the shore, breathing in and out
    float run = 0.010 + 0.010 * sin(t * 1.7 + n.x * 7.0 + n.z * 3.0);
    float w = 0.012 + fp;
    float line = (1.0 - smoothstep(run - w, run + w, d)) * smoothstep(-0.028 - w, -0.006, d) * (0.012 / w);
    line *= mix(0.45, 1.0, smoothstep(0.3, 0.7, n.w));
    // breakers: crests ~80 m apart rolling in, bent and broken up by the noise, a sharp face and a
    // soft trail behind; only the last two or three before the shore, and only where waves are
    // breaking (patchy), so it never reads as rings around the island
    float ph = d / 0.08 + t * 0.85 + n.z * 1.8 + n.x * 3.0;
    float f = fract(ph);
    float band = smoothstep(0.0, 0.08, f) * exp(-f * 4.5);
    float zone = smoothstep(0.0, 0.02, d) * exp(-d / 0.075) * smoothstep(0.3, 0.7, n.y) * smoothstep(0.25, 0.65, n.w);
    band *= zone * (1.0 - smoothstep(0.25, 0.6, fp / 0.08));
    return clamp(line + band * 0.8, 0.0, 1.0);
  }
`;

export function createScene(canvas, terrain, noise = noiseData()) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  if (!renderer.capabilities.isWebGL2) throw new Error('WebGL2 is required');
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

  // --- coast: signed distance to the waterline on square cells (see coast.js)
  const CW = 768, CH = Math.round((CW * HALF_Z) / HALF_X), cCell = (2 * HALF_X) / CW;
  const landMask = new Uint8Array(CW * CH);
  for (let j = 0; j < CH; j++) for (let i = 0; i < CW; i++) {
    landMask[j * CW + i] = terrain.heightAt(-HALF_X + ((i + 0.5) / CW) * 2 * HALF_X, -HALF_Z + ((j + 0.5) / CH) * 2 * HALF_Z) > SEA_LEVEL ? 1 : 0;
  }
  const coast = coastDistance(landMask, CW, CH, (cCell + (2 * HALF_Z) / CH) / 2);
  const coastAt = (x, z) => { // bilinear, like the GPU
    const fx = ((x + HALF_X) / (2 * HALF_X)) * CW - 0.5, fz = ((z + HALF_Z) / (2 * HALF_Z)) * CH - 0.5;
    const i = Math.min(Math.max(Math.floor(fx), 0), CW - 2), j = Math.min(Math.max(Math.floor(fz), 0), CH - 2);
    const u = Math.min(Math.max(fx - i, 0), 1), v = Math.min(Math.max(fz - j, 0), 1), k = j * CW + i;
    return (coast[k] * (1 - u) + coast[k + 1] * u) * (1 - v) + (coast[k + CW] * (1 - u) + coast[k + CW + 1] * u) * v;
  };
  const half = new Uint16Array(coast.length);
  for (let k = 0; k < coast.length; k++) half[k] = THREE.DataUtils.toHalfFloat(Math.min(Math.max(coast[k], -8), 60));
  const coastTex = new THREE.DataTexture(half, CW, CH, THREE.RedFormat, THREE.HalfFloatType);
  coastTex.minFilter = coastTex.magFilter = THREE.LinearFilter; coastTex.needsUpdate = true;
  const coastU = { uCoast: { value: coastTex }, uCoastHalf: { value: new THREE.Vector2(HALF_X, HALF_Z) } };

  // --- terrain
  const SX = 639, SZ = 451;
  const geo = new THREE.PlaneGeometry(2 * HALF_X, 2 * HALF_Z, SX, SZ);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), rgb = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), h = terrain.heightAt(x, z);
    // Sea cells right beside the coast are raised just above the water, so the land's own triangles
    // always reach the true waterline: the land shader then cuts the coast along the smooth distance
    // field (antialiased) instead of along the grid's zigzag.
    pos.setY(i, h > SEA_LEVEL ? h * VEX : coastAt(x, z) < 0.45 ? 0.003 : -0.08);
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
  // Height of the drawn ground at (x, z): the same triangles the GPU draws, so anything laid on the
  // land with it (hiking routes) sits exactly on the surface, neither floating nor sinking.
  // PlaneGeometry splits each cell along the diagonal from its south-west to its north-east corner.
  const cellX = (2 * HALF_X) / SX, cellZ = (2 * HALF_Z) / SZ;
  const surfaceY = (x, z) => {
    const fx = (x + HALF_X) / cellX, fz = (z + HALF_Z) / cellZ;
    const i = Math.min(Math.max(Math.floor(fx), 0), SX - 1), j = Math.min(Math.max(Math.floor(fz), 0), SZ - 1);
    const u = Math.min(Math.max(fx - i, 0), 1), v = Math.min(Math.max(fz - j, 0), 1);
    const at = (ii, jj) => pos.array[(jj * (SX + 1) + ii) * 3 + 1];
    const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), d = at(i + 1, j);
    return u + v <= 1 ? a + u * (d - a) + v * (b - a) : c + (1 - u) * (b - c) + (1 - v) * (d - c);
  };
  surfaceY.cell = [cellX, cellZ];

  // --- noise, height and rain textures
  const volOf = () => {
    const t = new THREE.Data3DTexture(new Uint8Array(VOL.nx * VOL.nv * VOL.nz * 2), VOL.nx, VOL.nv, VOL.nz);
    t.format = THREE.RGFormat; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const volA = volOf(), volB = volOf();
  const { shape: shapeTex, detail: detailTex, water: waterTex } = makeNoiseTextures(noise);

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
  // the two forecast hours being blended; shared by every material so they can swap places
  const volAU = { value: volA }, volBU = { value: volB };
  const mixU = { value: 0 }, halfU = { value: new THREE.Vector3(HALF_X, topY, HALF_Z) };
  const sunDirU = { value: new THREE.Vector3(0, 1, 0) };
  // rain and its layer switch, shared by the clouds (rain shafts), the land and the sea (the wash)
  const rainU = { uRain: { value: rainTex }, uRainOn: { value: 1 } };

  // --- terrain material
  const landMat = new THREE.ShaderMaterial({
    uniforms: { ...U, ...coastU, ...rainU, uWater: { value: waterTex }, uVolA: volAU, uVolB: volBU, uMix: mixU, uHalf: halfU, uShape: { value: shapeTex } },
    alphaToCoverage: true, // the waterline is cut smoothly, antialiased by the multisampled canvas
    vertexShader: `attribute vec3 aCol; varying vec3 vW, vN, vC;
      void main(){ vW = position; vN = normal; vC = aCol; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `${PRE} uniform sampler3D uShape; uniform sampler2D uWater; uniform float uClock; ${GLSL_COMMON} ${GLSL_VOL} ${GLSL_RAIN} ${GLSL_COAST}
      varying vec3 vW, vN, vC;
      void main(){
        if (vW.y < 0.0005) discard; // the sea floor skirt must never show through the water
        // the waterline: where the smooth coast says sea, the land fades out over about a pixel
        float cd = coastD(vW.xz), fp = max(fwidth(cd), 1e-4);
        float cover = 1.0 - smoothstep(-0.5 * fp, 0.5 * fp, cd);
        if (cover < 0.01) discard;
        vec3 n = normalize(vN), V = vW - cameraPosition; float dist = length(V); vec3 rd = V / dist;
        vec3 alb = pow(vC, vec3(2.2));
        // Madeira meets the sea in dark basalt: shingle and cliff feet near the water, wet and darker
        // in the band the waves reach, with a soft sheen
        float inland = -cd;
        float rock = (1.0 - smoothstep(0.02, 0.2, inland)) * (1.0 - smoothstep(0.03, 0.16, vW.y));
        // and the steep faces the sea has cut (Madeira's sea cliffs) show their bare, darker rock
        float cliff = (1.0 - smoothstep(0.55, 0.85, normalize(vN).y)) * (1.0 - smoothstep(0.15, 0.7, inland));
        alb = mix(alb, vec3(0.060, 0.050, 0.042), cliff * 0.55);
        alb = mix(alb, vec3(0.034, 0.031, 0.029) * (0.8 + 0.5 * dot(vC, vec3(0.33))), rock * 0.75);
        float wet = (1.0 - smoothstep(0.0, 0.05, inland)) * (1.0 - smoothstep(0.003, 0.016, vW.y));
        alb *= 1.0 - 0.45 * wet;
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
        // the wet band mirrors a little sky, and the sea's foam washes over the waterline onto it
        if (wet > 0.0) {
          vec3 R = reflect(rd, n); R.y = abs(R.y);
          c += skyBase(R) * wet * 0.10 * (0.02 + 0.98 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0));
        }
        if (inland < 0.08 && dist < 90.0) {
          float t = uClock * 0.6;
          float foam = surf(cd, fp, t, surfNoise(vW.xz, t)) * (1.0 - smoothstep(30.0, 90.0, dist));
          float sunUp = clamp(uSunV.y * 3.0, 0.0, 1.0);
          c = mix(c, (uAmbTop + uSunCol * 0.40 * sunUp) * 0.92, foam * 0.75);
        }
        c = rainWash(c, vW.xz);
        c = mix(c, hazeCol(rd), hazeAmt(dist, cameraPosition.y, vW.y));
        gl_FragColor = vec4(finalize(c), cover);
      }`,
  });
  const land = new THREE.Mesh(geo, landMat);
  scene.add(land);

  // --- sea
  const seaMat = new THREE.ShaderMaterial({
    // The beaches lie only metres above the water. Far off, or on a GPU with a coarse depth buffer,
    // the two fall within one depth step and fight, flashing the sea through the sand in squares.
    // The sea is pushed back in depth so the land always wins. It is safe: the camera is above the
    // water, so nothing above sea level can ever be behind the water along a line of sight.
    polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 64,
    uniforms: { ...U, ...coastU, ...rainU, uWater: { value: waterTex }, uVolA: volAU, uVolB: volBU, uMix: mixU, uHalf: halfU },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${PRE} uniform sampler2D uWater; uniform float uClock; ${GLSL_COMMON} ${GLSL_VOL} ${GLSL_RAIN} ${GLSL_COAST}
      varying vec3 vW;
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
        // the coast: clear turquoise water over the narrow shelf, deepening quickly to ocean blue
        float cd = coastD(p), fp = max(fwidth(cd), 1e-4);
        float shallow = clamp(exp(-max(cd, 0.0) / 0.16) * 0.85 + exp(-max(cd, 0.0) / 0.9) * 0.22, 0.0, 1.0);
        shallow *= 1.0 - smoothstep(0.5, 3.0, fp); // seen from far away the shelf is a hint, not a halo
        // water body: deep ocean blue, lighter where waves face the light, turquoise over the shelf
        vec3 deep = vec3(0.005, 0.040, 0.086), scatter = vec3(0.010, 0.105, 0.135), shal = vec3(0.030, 0.290, 0.300);
        vec3 light = uAmbTop * 0.95 + uSunCol * 0.20 * sunUp * lit;
        float crest = smoothstep(0.45, 0.95, w2.b * f2 + w1.b * 0.35 * f1);
        vec3 body = mix(mix(deep, scatter, 0.35 + 0.45 * crest * sunUp), shal, shallow) * light * 2.1 + deep * 0.12;
        // sun on the water: a wide soft path with a brighter core, dimmed under cloud
        float sp = max(dot(R, uSunV), 0.0);
        // far off the waves are smaller than a pixel: the sharp highlight widens and dims (same light in
        // total) instead of sparkling as single pixels that flicker when the map moves
        float spread = smoothstep(4.0, 45.0, dist);
        vec3 glint = uSunCol * lit * (pow(sp, mix(420.0, 110.0, spread)) * mix(22.0, 5.7, spread) + pow(sp, 60.0) * 1.3 + pow(sp, 9.0) * 0.10);
        vec3 c = mix(body, refl, F) + glint * (0.25 + 0.75 * F);
        // surf: waves rolling in and breaking on the shore (the land draws the same foam on its side)
        if (cd < 0.6 && dist < 90.0) {
          float foam = surf(cd, fp, t, surfNoise(p, t)) * (1.0 - smoothstep(30.0, 90.0, dist));
          c = mix(c, (uAmbTop + uSunCol * 0.40 * sunUp * lit) * 0.92, foam * 0.75);
        }
        c = rainWash(c, p);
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

  // --- the real night sky: catalogue stars and the moon, drawn just inside the sky dome around the
  // camera. Nothing writes depth here, so the land, the sea and the clouds drawn after cover them.
  const SKY_R = 85;
  const nStar = STARS.length / 4, sPos = new Float32Array(nStar * 3), sCol = new Float32Array(nStar * 4);
  for (let i = 0; i < nStar; i++) {
    const ra = STARS[i * 4] / 1e4, de = STARS[i * 4 + 1] / 1e4, f = starFlux(STARS[i * 4 + 2] / 100), col = starColor(STARS[i * 4 + 3] * 100);
    sPos.set([Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)], i * 3);
    sCol.set([...col, f], i * 4);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aCol', new THREE.BufferAttribute(sCol, 4));
  const starU = { uStarM: { value: new THREE.Matrix3() }, uStarVis: { value: 0 }, uPR: { value: 1 } };
  const starMat = new THREE.ShaderMaterial({
    uniforms: starU, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    vertexShader: `uniform mat3 uStarM; uniform float uStarVis, uPR; attribute vec4 aCol; varying vec4 vC;
      void main(){
        vec3 d = uStarM * position;
        gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + d * ${SKY_R.toFixed(1)}, 1.0);
        float f = aCol.a;
        // brighter stars are larger and fuller; all thin out toward the horizon, where the air is thick
        float a = clamp(sqrt(f) * 4.6, 0.0, 1.0) * uStarVis * smoothstep(-0.01, 0.08, d.y);
        gl_PointSize = (3.2 + 5.0 * sqrt(f)) * uPR;
        vC = vec4(aCol.rgb, a);
        if (a < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // nothing to draw: off screen
      }`,
    fragmentShader: `varying vec4 vC;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r2 = dot(q, q);
        float k = exp(-r2 * 3.2) * (1.0 - smoothstep(0.6, 1.0, r2));
        gl_FragColor = vec4(vC.rgb * vC.a * k, 1.0); }`,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.renderOrder = -9; stars.frustumCulled = false; stars.visible = false;
  scene.add(stars);

  // The moon: a lit sphere seen from the earth, shaded from the sun's true direction so its phase and
  // the tilt of its bright edge are those of the day, with the darker seas in their places and a soft
  // halo at night. Drawn a little larger than life (1.8x), as the eye takes it.
  const MOON_SCALE = 1.8, HALO = 9;
  const moonU = {
    uMoonC: { value: new THREE.Vector3() }, uMoonR: { value: new THREE.Vector3() }, uMoonUp: { value: new THREE.Vector3() },
    uMoonS: { value: new THREE.Vector3() }, uMoonRad: { value: 1 }, uMoonTint: { value: new THREE.Color() },
    uMoonVis: { value: 0 }, uHaloVis: { value: 0 }, uIllum: { value: 0 },
  };
  const moonMat = new THREE.ShaderMaterial({
    uniforms: moonU, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
    vertexShader: `uniform vec3 uMoonC, uMoonR, uMoonUp; uniform float uMoonRad; varying vec2 vQ;
      void main(){ vQ = position.xy * ${HALO.toFixed(1)};
        vec3 w = cameraPosition + uMoonC + (uMoonR * vQ.x + uMoonUp * vQ.y) * uMoonRad;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
    fragmentShader: `uniform vec3 uMoonS, uMoonTint; uniform float uMoonVis, uHaloVis, uIllum; varying vec2 vQ;
      // a mare: soft dark patch centred at selenographic (lat, lon) degrees, radius r degrees
      float mare(vec3 n, float la, float lo, float r){
        la = radians(la); lo = radians(lo);
        vec3 c = vec3(cos(la) * sin(lo), sin(la), cos(la) * cos(lo));
        float a = acos(clamp(dot(n, c), -1.0, 1.0)) / radians(r);
        return exp(-a * a * 0.8);
      }
      void main(){
        float r = length(vQ), aa = fwidth(r) * 1.2;
        vec3 col = vec3(0.0);
        if (r < 1.0 + aa) {
          vec3 n = vec3(vQ, sqrt(max(1.0 - r * r, 0.0))); // x west on the sky, y north, z toward us
          float m = mare(n, 33.0, -16.0, 17.0) + mare(n, 18.0, -57.0, 24.0) + mare(n, 28.0, 17.0, 9.5)
            + mare(n, 8.5, 31.0, 11.0) + mare(n, 17.0, 59.0, 7.0) + mare(n, -8.0, 51.0, 9.0)
            + mare(n, -15.0, 35.0, 5.5) + mare(n, -21.0, -17.0, 9.0) + mare(n, -24.0, -39.0, 5.5)
            + mare(n, 56.0, 0.0, 8.0) + mare(n, 13.0, 4.0, 5.0) + mare(n, -10.0, -23.0, 6.0);
          float alb = 1.0 - 0.27 * smoothstep(0.05, 0.9, m);
          float ndl = dot(n, uMoonS);
          float lit = smoothstep(-0.04, 0.08, ndl) * (0.85 + 0.15 * sqrt(max(ndl, 0.0))) * 1.15;
          float earth = 0.025 * (1.0 - uIllum) * uHaloVis; // earthshine on the dark part of a young moon
          col = uMoonTint * alb * (lit * uMoonVis + earth) * (1.0 - smoothstep(1.0 - aa, 1.0 + aa, r));
        }
        // the halo: moonlight scattered in the air around it, brighter the fuller it is
        float h = exp(-(r - 1.0) * 1.1) * 0.10 + exp(-(r - 1.0) * 0.32) * 0.05;
        col += uMoonTint * vec3(0.78, 0.86, 1.0) * h * uHaloVis * pow(uIllum, 1.3) * step(1.0, r) * (1.0 - smoothstep(${(HALO * 0.6).toFixed(1)}, ${HALO.toFixed(1)}, r));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const moonMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), moonMat);
  moonMesh.renderOrder = -8; moonMesh.frustumCulled = false; moonMesh.visible = false;
  scene.add(moonMesh);

  // --- cloud volume
  const cloudMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true,
    uniforms: {
      ...U,
      uVolA: volAU, uVolB: volBU, uMix: mixU, uShape: { value: shapeTex }, uDetail: { value: detailTex }, uHeight: { value: hTex }, uRain: rainU.uRain,
      uHalf: halfU, uSunDir: sunDirU,
      uDrift: { value: new THREE.Vector3() }, uClouds: { value: 1 }, uRainOn: rainU.uRainOn, uHigh: { value: 1 },
      uWind: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `${PRE}
      uniform sampler3D uShape, uDetail; uniform sampler2D uHeight, uRain; ${RAIN_GLSL_COL}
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
          if (uRainOn > 0.003 && p.y < 2.4 * VEX) {
            float r = texture(uRain, vec2(uv.x, 1.0 - uv.y)).r * 12.0 * edgeFade(uv) * uRainOn; // mm/h (fades with the layer switch)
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
        // clouds that are raining take the rain's blue (the same blue the ground gets beneath them),
        // so rain reads from above too, where the cloud would hide the ground
        if (uRainOn > 0.003) {
          vec3 hp = ro + rd * md;
          vec2 huv = (hp.xz + uHalf.xz) / (2.0 * uHalf.xz), gn = vec2(${GRID_NX}.0, ${GRID_NY}.0);
          float rr = texture(uRain, (vec2(huv.x, 1.0 - huv.y) * (gn - 1.0) + 0.5) / gn).r * 12.0 * edgeFade(huv) * uRainOn;
          float ra = smoothstep(0.08, 0.5, rr) * (0.5 + 0.3 * smoothstep(0.5, 4.0, rr));
          col = mix(col, vec3(0.50, 0.58, 1.35) * dot(col, vec3(0.333)), ra); // a softer slate blue on the cloud itself
        }
        col = mix(col, hazeCol(rd), hazeAmt(md, ro.y, ro.y + rd.y * md));
        gl_FragColor = vec4(finalize(col) * alpha, alpha);
      }`,
  });
  const cloudBox = new THREE.Mesh(new THREE.BoxGeometry(4 * HALF_X, topY, 4 * HALF_Z), cloudMat); // twice the data domain, see EXT
  cloudBox.position.y = topY / 2; cloudBox.frustumCulled = false;
  // The ray-marched clouds are most of the GPU's work, and they are soft, so they are drawn into a
  // smaller buffer and laid over the terrain at full size. The governor in main.js picks its size.
  const cloudScene = new THREE.Scene(); cloudScene.add(cloudBox);
  const cloudRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const cloudLayer = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
    uniforms: { tC: { value: cloudRT.texture }, uTexel: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    // The ray start is dithered per pixel (it hides banding). A small soft filter takes the dither out
    // again, so cloud edges read as soft rather than sparkling: five bilinear taps, a ~3x3 tent.
    fragmentShader: `uniform sampler2D tC; uniform vec2 uTexel; varying vec2 vUv;
      void main(){
        vec2 o = uTexel * 0.75;
        gl_FragColor = texture2D(tC, vUv) * 0.28
          + (texture2D(tC, vUv + vec2(o.x, o.y)) + texture2D(tC, vUv + vec2(-o.x, o.y))
           + texture2D(tC, vUv + vec2(o.x, -o.y)) + texture2D(tC, vUv + vec2(-o.x, -o.y))) * 0.18;
      }`,
  }));
  cloudLayer.renderOrder = 10; cloudLayer.frustumCulled = false;
  scene.add(cloudLayer);

  scene.onBeforeRender = () => { U.uFrame.value = (U.uFrame.value + 1) % 8; };
  const overlay = new THREE.Group(); // webcam cones, wind arrows: drawn over the clouds
  overlay.renderOrder = 20;
  scene.add(overlay);

  const basePR = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(basePR);
  let cloudPR = 0.72; // cloud buffer pixels per CSS pixel
  const sizeClouds = () => {
    const w = window.innerWidth, h = window.innerHeight, c = Math.min(cloudPR, renderer.getPixelRatio());
    const nw = Math.max(1, Math.round(w * c)), nh = Math.max(1, Math.round(h * c));
    if (nw === cloudRT.width && nh === cloudRT.height) return;
    cloudRT.setSize(nw, nh); cloudLayer.material.uniforms.uTexel.value.set(1 / nw, 1 / nh);
    // a resized buffer starts out clear: WebKit can hand back an uncleared one, which shows as a black sky
    const prev = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
    renderer.setRenderTarget(cloudRT); renderer.setClearColor(0x000000, 0); renderer.clear(true, false, false);
    renderer.setRenderTarget(prev); renderer.setClearColor(cc, ca);
  };
  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    sizeClouds();
    camera.aspect = w / h; camera.updateProjectionMatrix();
    starU.uPR.value = renderer.getPixelRatio();
  }
  // cloud: buffer pixels per CSS pixel; pr: share of the full screen resolution.
  // Resizing the canvas itself costs a frame, so it only happens when the screen resolution changes.
  function setQuality(cloud, pr) {
    cloudPR = cloud;
    if (Math.abs(renderer.getPixelRatio() - basePR * pr) > 1e-3) { renderer.setPixelRatio(basePR * pr); resize(); } else sizeClouds();
  }
  const clear = new THREE.Color();
  function render() {
    renderer.getClearColor(clear); const alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(cloudRT); renderer.setClearColor(0x000000, 0);
    renderer.render(cloudScene, camera);
    renderer.setRenderTarget(null); renderer.setClearColor(clear, alpha);
    renderer.render(scene, camera);
  }
  window.addEventListener('resize', resize);
  resize();

  const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // Set all sun-dependent lighting from a sun unit vector + altitude in degrees, and, when given, the
  // moon (sky.js moonState): once the sun is well down, a risen moon becomes the light. Its light
  // takes over only where the sun's is already gone, so the switch never shows.
  function setSun(vec, alt, moon) {
    const day = smooth(-7, 7, alt), warm = smooth(0, 24, alt), up = smooth(-5, 1.5, alt);
    const gold = (1 - warm) * smooth(-6, 3, alt); // golden hour / sunset strength
    let sunCol = mix3([1.0, 0.36, 0.11], [1.0, 0.90, 0.76], warm).map((v) => v * up * (2.3 + 1.4 * warm));
    let moonLit = 0, lv = vec;
    if (moon) {
      const mUp = smooth(-0.5, 8, moon.altitude), low = smooth(0, 14, moon.altitude);
      moonLit = (1 - smooth(-10, -5, alt)) * mUp * Math.pow(moon.illum, 1.5); // a half moon is far dimmer than a full one
      if (moonLit > 0) {
        lv = moon.dir;
        sunCol = mix3([0.15, 0.11, 0.08], [0.11, 0.13, 0.18], low).map((v) => v * moonLit);
      }
      setMoon(moon, alt, day);
    }
    const dir = new THREE.Vector3(lv[0], lv[1] * VEX, lv[2]).normalize(); // scene is vertically exaggerated
    sunDirU.value.set(dir.x, Math.max(dir.y, 0.03), dir.z).normalize();
    U.uSunV.value.copy(dir);
    U.uSunCol.value.setRGB(...sunCol);
    // sky ambient seen by clouds and ground
    const ambTopDay = mix3([0.46, 0.34, 0.36], [0.50, 0.62, 0.86], warm);
    // night keeps a soft ambient, a little brighter and bluer under a high, full moon
    const nightTop = [0.060 + 0.030 * moonLit, 0.082 + 0.045 * moonLit, 0.160 + 0.080 * moonLit];
    U.uAmbTop.value.setRGB(...mix3(nightTop, ambTopDay, day));
    U.uAmbBot.value.setRGB(...mix3([0.024 + 0.010 * moonLit, 0.032 + 0.014 * moonLit, 0.062 + 0.026 * moonLit], mix3([0.30, 0.22, 0.17], [0.20, 0.23, 0.24], warm), day));
    U.uZenith.value.setRGB(...mix3([0.0012 + 0.003 * moonLit, 0.0025 + 0.006 * moonLit, 0.012 + 0.016 * moonLit], mix3([0.06, 0.10, 0.26], [0.07, 0.20, 0.52], warm), day));
    U.uHorizon.value.setRGB(...mix3([0.006 + 0.006 * moonLit, 0.010 + 0.010 * moonLit, 0.026 + 0.020 * moonLit], mix3([0.50, 0.34, 0.34], [0.50, 0.66, 0.86], warm), day));
    U.uGlow.value.setRGB(...mix3([1.0, 0.42, 0.14], [1.0, 0.86, 0.62], warm).map((v) => v * up * (1.0 + 0.8 * gold)));
    U.uGrade.value.setRGB(...mix3([1.0, 1.0, 1.0], [1.05, 1.0, 0.92], warm * day));
    U.uNight.value = 1 - smooth(-12, -3, alt);
    // stars come out as the sky darkens; a bright moon washes the faint ones out
    starU.uStarVis.value = (1 - smooth(-14, -4, alt)) * (1 - 0.3 * moonLit);
    stars.visible = starU.uStarVis.value > 0.003;
    U.uHazeK.value = 0.0036 + 0.0016 * gold;
    U.uExposure.value = 0.82 + 0.42 * (1 - day); // eyes adapt in the dark
    sunLight.position.copy(dir).multiplyScalar(300); sunLight.target.position.set(0, 0, 0);
    sunLight.color.setRGB(...sunCol.map((v) => Math.min(v / 3, 1))); sunLight.intensity = 2.6 * up;
    hemi.intensity = 0.25 + 1.0 * day; hemi.color.setRGB(...mix3([0.3, 0.35, 0.6], [0.75, 0.84, 1.0], day));
  }
  // The moon's place, size and lighting on the sky. Seen by day too, faintly, as it really is.
  const _p = new THREE.Vector3(), _m = new THREE.Vector3(), _up = new THREE.Vector3(), _r = new THREE.Vector3(), _t = new THREE.Vector3();
  function setMoon(moon, sunAlt, day) {
    _m.fromArray(moon.dir);
    const vis = smooth(-0.6, 1.2, moon.altitude); // sets behind the sea horizon
    moonMesh.visible = vis > 0.002;
    if (!moonMesh.visible) return;
    // up on the disc is celestial north, so the seas sit as they do in the real sky
    _p.set(0, Math.sin(ISLAND.lat * Math.PI / 180), -Math.cos(ISLAND.lat * Math.PI / 180));
    _up.copy(_p).addScaledVector(_m, -_p.dot(_m)).normalize();
    _t.copy(_m).negate();
    _r.crossVectors(_up, _t).normalize();
    const s = new THREE.Vector3().fromArray(moon.sunDir);
    moonU.uMoonS.value.set(s.dot(_r), s.dot(_up), s.dot(_t));
    moonU.uMoonC.value.copy(_m).multiplyScalar(SKY_R);
    moonU.uMoonR.value.copy(_r); moonU.uMoonUp.value.copy(_up);
    moonU.uMoonRad.value = SKY_R * Math.tan(Math.asin(1737.4 / moon.dist) * MOON_SCALE);
    moonU.uIllum.value = moon.illum;
    // low in the sky it rises orange through the thick air, then whitens
    moonU.uMoonTint.value.setRGB(...mix3([1.0, 0.62, 0.36], [1.0, 0.97, 0.90], smooth(0, 16, moon.altitude)));
    moonU.uMoonVis.value = vis * (0.30 + 0.62 * (1 - day)); // a pale daytime moon, bright at night
    moonU.uHaloVis.value = vis * (1 - smooth(-10, -2, sunAlt));
  }
  function setStars(m) { starU.uStarM.value.fromArray(m); }
  // Stepping one hour on, the old second hour becomes the first: the two textures swap places and only
  // the new hour is uploaded, which halves the upload while the forecast plays.
  function setVolumes(a, b) {
    const A = volAU.value, B = volBU.value;
    if (B.image.data === a && A.image.data !== b) { volAU.value = B; volBU.value = A; A.image.data = b; A.needsUpdate = true; return; }
    if (A.image.data === b && B.image.data !== a) { volAU.value = B; volBU.value = A; B.image.data = a; B.needsUpdate = true; return; }
    if (A.image.data !== a) { A.image.data = a; A.needsUpdate = true; }
    if (B.image.data !== b) { B.image.data = b; B.needsUpdate = true; }
  }
  function setRain(values) { // mm/h per grid point, south-west first
    for (let i = 0; i < rainData.length; i++) rainData[i] = Math.min(255, Math.round(((values[i] || 0) / 12) * 255));
    rainTex.needsUpdate = true;
  }
  // winds: [[u east, v north] m/s] at 0.75, 1.5, 3 and 5.5 km; scale 0 switches cloud travel off
  function setWinds(winds, scale = 1) {
    winds.forEach((w, k) => cloudMat.uniforms.uWind.value[k].set(w[0] * 3.6 * scale, -w[1] * 3.6 * scale));
  }
  return { renderer, scene, camera, controls, cloudMat, landMat, seaMat, coastAt, surfaceY, overlay, render, setQuality, setSun, setStars, setVolumes, setRain, setWinds, sky: { stars, moon: moonMesh, starU, moonU, RenderTarget: THREE.WebGLRenderTarget } };
}
