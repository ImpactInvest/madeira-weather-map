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

function terrainColor(hKm, slope, out) {
  // hypsometric tint tuned for Madeira: coast -> laurel forest -> heath plateau -> bare peaks
  const stops = [[0, 0.42, 0.47, 0.30], [0.25, 0.30, 0.42, 0.22], [0.8, 0.16, 0.32, 0.17], [1.3, 0.36, 0.40, 0.24], [1.6, 0.52, 0.46, 0.36], [1.9, 0.62, 0.58, 0.54]];
  let k = 1;
  while (k < stops.length - 1 && stops[k][0] < hKm) k++;
  const a = stops[k - 1], b = stops[k], f = Math.min(Math.max((hKm - a[0]) / (b[0] - a[0]), 0), 1);
  const rock = Math.min(Math.max((slope - 0.7) / 0.8, 0), 1) * 0.55;
  for (let c = 0; c < 3; c++) {
    const v = a[c + 1] + f * (b[c + 1] - a[c + 1]);
    out[c] = v * (1 - rock) + [0.40, 0.36, 0.33][c] * rock;
  }
}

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
    col.set(rgb, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const land = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  scene.add(land);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1d4f73 }));
  scene.add(sea);

  const sunLight = new THREE.DirectionalLight(0xffffff, 2.4);
  const hemi = new THREE.HemisphereLight(0xbfd6ff, 0x3a3a30, 0.9);
  scene.add(sunLight, sunLight.target, hemi);

  // --- sky dome
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uGlow: { value: new THREE.Color() } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position + cameraPosition, 1.0); }',
    fragmentShader: `uniform vec3 uSun, uZenith, uHorizon, uGlow; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir); float y = max(d.y, 0.0);
        vec3 c = mix(uHorizon, uZenith, pow(y, 0.45));
        float s = max(dot(d, uSun), 0.0);
        c += uGlow * (0.55 * pow(s, 6.0) * (1.0 - y * 0.7) + pow(s, 600.0) * 4.0 + smoothstep(0.99985, 0.99995, s) * 6.0);
        if (d.y < 0.0) c = mix(c, uHorizon * 0.55, min(-d.y * 6.0, 1.0));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMat);
  sky.renderOrder = -10; sky.frustumCulled = false;
  scene.add(sky);

  // --- cloud volume
  const mkVol = () => {
    const t = new THREE.Data3DTexture(new Uint8Array(VOL.nx * VOL.nv * VOL.nz), VOL.nx, VOL.nv, VOL.nz);
    t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return t;
  };
  const volA = mkVol(), volB = mkVol();
  const N = 32, nd = new Uint8Array(N * N * N);
  let seed = 12345;
  for (let i = 0; i < nd.length; i++) { seed = (seed * 1664525 + 1013904223) >>> 0; nd[i] = seed >>> 24; }
  const noise = new THREE.Data3DTexture(nd, N, N, N);
  noise.format = THREE.RedFormat; noise.minFilter = noise.magFilter = THREE.LinearFilter;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping; noise.unpackAlignment = 1; noise.needsUpdate = true;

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
  const cloudMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true,
    uniforms: {
      uVolA: { value: volA }, uVolB: { value: volB }, uMix: { value: 0 }, uNoise: { value: noise }, uHeight: { value: hTex }, uRain: { value: rainTex },
      uHalf: { value: new THREE.Vector3(HALF_X, topY, HALF_Z) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.5, 0.55, 0.6) },
      uDrift: { value: new THREE.Vector3() }, uClock: { value: 0 }, uClouds: { value: 1 }, uRainOn: { value: 1 }, uHigh: { value: 1 },
    },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `precision highp float; precision highp sampler3D;
      uniform sampler3D uVolA, uVolB, uNoise; uniform sampler2D uHeight, uRain;
      uniform float uMix, uClock, uClouds, uRainOn, uHigh; uniform vec3 uHalf, uSunDir, uSunCol, uAmb, uDrift;
      varying vec3 vW;
      const float VEX = ${VEX.toFixed(2)}; const float HTOP = ${H_TOP.toFixed(1)}; const int STEPS = 110;
      float frac(vec3 p){ // model cloud fraction at world position
        vec2 uv = (p.xz + uHalf.xz) / (2.0 * uHalf.xz);
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || p.y < 0.0 || p.y > uHalf.y) return 0.0;
        vec3 q = vec3(uv.x, pow(p.y / uHalf.y, 1.0 / 1.8), uv.y);
        vec2 e = smoothstep(vec2(0.0), vec2(0.07), uv) * smoothstep(vec2(0.0), vec2(0.07), 1.0 - uv); // soft domain edge
        return mix(texture(uVolA, q).r, texture(uVolB, q).r, uMix) * e.x * e.y;
      }
      float dens(vec3 p, float cf){
        vec3 s = vec3(p.x, p.y * 1.6, p.z);
        float n = texture(uNoise, s * 0.085 + uDrift).r * 0.62 + texture(uNoise, s * 0.29 + uDrift * 2.3).r * 0.38;
        return smoothstep(0.0, 0.3, cf - n * 0.62 * (1.0 - cf * 0.72));
      }
      void main(){
        vec3 ro = cameraPosition, rd = normalize(vW - ro);
        vec3 bmin = vec3(-uHalf.x, 0.0, -uHalf.z), bmax = vec3(uHalf.x, uHalf.y, uHalf.z);
        vec3 inv = 1.0 / rd, ta = (bmin - ro) * inv, tb = (bmax - ro) * inv;
        vec3 tmin = min(ta, tb), tmax = max(ta, tb);
        float t0 = max(max(tmin.x, tmin.y), max(tmin.z, 0.0)), t1 = min(tmax.x, min(tmax.y, tmax.z));
        if (t1 <= t0) discard;
        float dt = (t1 - t0) / float(STEPS);
        float j = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        vec3 acc = vec3(0.0); float T = 1.0;
        for (int i = 0; i < STEPS; i++) {
          vec3 p = ro + rd * (t0 + (float(i) + j) * dt);
          vec2 uv = (p.xz + uHalf.xz) / (2.0 * uHalf.xz);
          float ground = texture(uHeight, uv).r * 2.0 * VEX;
          if (p.y < ground) break;
          float cf = frac(p) * uClouds * (p.y > 3.0 * VEX ? uHigh : 1.0);
          if (cf > 0.012) {
            float d = dens(p, cf);
            if (d > 0.0) {
              float sh = frac(p + uSunDir * 0.9) + frac(p + uSunDir * 2.6) * 1.4;
              float lit = exp(-1.7 * sh);
              float hf = clamp(p.y / uHalf.y * 3.0, 0.0, 1.0);
              vec3 c = min(uAmb * (0.55 + 0.25 * hf) + uSunCol * lit * 0.6, vec3(1.0));
              float thin = mix(1.0, 0.07, smoothstep(2.5 * VEX, 7.0 * VEX, p.y)); // ice cloud aloft is optically thin
              float a = 1.0 - exp(-d * 1.5 * thin * dt);
              acc += T * a * c; T *= 1.0 - a;
            }
          }
          if (uRainOn > 0.5 && p.y < 2.4 * VEX) {
            float r = texture(uRain, vec2(uv.x, 1.0 - uv.y)).r * 12.0; // mm/h
            if (r > 0.08) {
              float streak = texture(uNoise, vec3(p.x * 0.55, p.y * 0.035 + uClock, p.z * 0.55)).r;
              float d = clamp(r / 4.0, 0.08, 1.0) * smoothstep(0.42, 0.75, streak) * (1.0 - smoothstep(1.3 * VEX, 2.4 * VEX, p.y));
              float a = 1.0 - exp(-d * 0.55 * dt);
              acc += T * a * (vec3(0.42, 0.52, 0.72) * (uAmb + uSunCol * 0.35) * 1.5); T *= 1.0 - a;
            }
          }
          if (T < 0.02) break;
        }
        gl_FragColor = vec4(acc, 1.0 - T);
      }`,
  });
  const cloudBox = new THREE.Mesh(new THREE.BoxGeometry(2 * HALF_X, topY, 2 * HALF_Z), cloudMat);
  cloudBox.position.y = topY / 2; cloudBox.renderOrder = 10; cloudBox.frustumCulled = false;
  scene.add(cloudBox);

  const overlay = new THREE.Group(); // webcam cones, wind arrows: drawn over the clouds
  overlay.renderOrder = 20;
  scene.add(overlay);

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  const smooth = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
  const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  // Set all sun-dependent lighting from a sun unit vector + altitude in degrees.
  function setSun(vec, alt) {
    const day = smooth(-7, 7, alt), warm = smooth(0, 22, alt), up = smooth(-5, 1.5, alt);
    const sunCol = mix3([1.0, 0.42, 0.16], [1.0, 0.96, 0.9], warm).map((v) => v * up);
    const amb = mix3([0.035, 0.045, 0.085], mix3([0.42, 0.36, 0.40], [0.50, 0.56, 0.64], warm), day);
    const dir = new THREE.Vector3(vec[0], vec[1] * VEX, vec[2]).normalize(); // scene is vertically exaggerated
    cloudMat.uniforms.uSunDir.value.set(dir.x, Math.max(dir.y, 0.03), dir.z).normalize();
    cloudMat.uniforms.uSunCol.value.setRGB(...sunCol);
    cloudMat.uniforms.uAmb.value.setRGB(...amb);
    sunLight.position.copy(dir).multiplyScalar(300); sunLight.target.position.set(0, 0, 0);
    sunLight.color.setRGB(...sunCol); sunLight.intensity = 2.6 * up;
    hemi.intensity = 0.25 + 1.0 * day; hemi.color.setRGB(...mix3([0.3, 0.35, 0.6], [0.75, 0.84, 1.0], day));
    skyMat.uniforms.uSun.value.copy(dir);
    skyMat.uniforms.uZenith.value.setRGB(...mix3([0.01, 0.015, 0.04], mix3([0.16, 0.22, 0.42], [0.20, 0.42, 0.78], warm), day));
    skyMat.uniforms.uHorizon.value.setRGB(...mix3([0.03, 0.04, 0.08], mix3([0.95, 0.50, 0.25], [0.66, 0.80, 0.94], warm), day));
    skyMat.uniforms.uGlow.value.setRGB(...mix3([1.0, 0.5, 0.2], [1.0, 0.95, 0.85], warm).map((v) => v * up));
  }
  function setVolumes(a, b) {
    volA.image.data = a; volA.needsUpdate = true;
    volB.image.data = b; volB.needsUpdate = true;
  }
  function setRain(values) { // mm/h per grid point, south-west first
    for (let i = 0; i < rainData.length; i++) rainData[i] = Math.min(255, Math.round(((values[i] || 0) / 12) * 255));
    rainTex.needsUpdate = true;
  }
  return { renderer, scene, camera, controls, cloudMat, overlay, setSun, setVolumes, setRain };
}
