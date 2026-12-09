// Animated wind: thousands of short streaks drifting with the forecast wind field,
// draped over the terrain. Purely a visualisation of the model's low-level wind;
// the bending around steep slopes is a visual approximation, not a flow simulation.
import { HALF_X, HALF_Z, VEX, GRID_NX, GRID_NY, ISLAND, lonLatToWorld } from './config.js';
import { lowLevelWind } from './cloudfield.js';

const N = 2200, TRAIL = 14, SPEED = 0.3; // km of travel per second for each m/s of wind
const AGL = 0.3; // km above the smoothed ground

export function createWind(THREE, terrain, tgrid, volNx, volNz) {
  const u = new Float32Array(GRID_NX * GRID_NY), v = new Float32Array(GRID_NX * GRID_NY);
  const hx = new Float32Array(N * TRAIL), hy = new Float32Array(N * TRAIL), hz = new Float32Array(N * TRAIL);
  const age = new Float32Array(N), life = new Float32Array(N), spd = new Float32Array(N);
  const pos = new Float32Array(N * (TRAIL - 1) * 6), alpha = new Float32Array(N * (TRAIL - 1) * 2);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'attribute float alpha; varying float vA; void main(){ vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    uniforms: { uGain: { value: 0.6 }, uShow: { value: 1 } },
    fragmentShader: 'uniform float uGain, uShow; varying float vA; void main(){ gl_FragColor = vec4(1.0, 1.0, 1.0, vA * uGain * uShow); }',
  });
  const mesh = new THREE.LineSegments(geo, mat);
  mesh.frustumCulled = false; mesh.renderOrder = 22; mesh.visible = false;
  const c = lonLatToWorld(ISLAND.lon, ISLAND.lat);

  function sample(x, z, out) {
    const gx = Math.min(Math.max(((x + HALF_X) / (2 * HALF_X)) * (GRID_NX - 1), 0), GRID_NX - 1.001);
    const gy = Math.min(Math.max((1 - (z + HALF_Z) / (2 * HALF_Z)) * (GRID_NY - 1), 0), GRID_NY - 1.001);
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, a = j * GRID_NX + i;
    let uu = (u[a] * (1 - fx) + u[a + 1] * fx) * (1 - fy) + (u[a + GRID_NX] * (1 - fx) + u[a + GRID_NX + 1] * fx) * fy;
    let vv = (v[a] * (1 - fx) + v[a + 1] * fx) * (1 - fy) + (v[a + GRID_NX] * (1 - fx) + v[a + GRID_NX + 1] * fx) * fy;
    // steep ground ahead: shed part of the up-slope component so the flow bends around the island
    const tx = Math.min(Math.max(Math.floor(((x + HALF_X) / (2 * HALF_X)) * volNx), 0), volNx - 1);
    const tz = Math.min(Math.max(Math.floor(((z + HALF_Z) / (2 * HALF_Z)) * volNz), 0), volNz - 1);
    const sx = tgrid.sx[tz * volNx + tx], sn = tgrid.sn[tz * volNx + tx], s2 = sx * sx + sn * sn;
    if (s2 > 1e-4) {
      const up = uu * sx + vv * sn;
      if (up > 0) { const k = (0.75 * Math.min(1, Math.sqrt(s2) * 4) * up) / s2; uu -= k * sx; vv -= k * sn; }
    }
    out[0] = uu; out[1] = vv;
  }
  // smoothed terrain height (km): streaks glide over the relief instead of zig-zagging through every ravine
  function ground(x, z) {
    const gx = Math.min(Math.max(((x + HALF_X) / (2 * HALF_X)) * volNx - 0.5, 0), volNx - 1.001);
    const gz = Math.min(Math.max(((z + HALF_Z) / (2 * HALF_Z)) * volNz - 0.5, 0), volNz - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, a = j * volNx + i, t = tgrid.smooth;
    return (t[a] * (1 - fx) + t[a + 1] * fx) * (1 - fz) + (t[a + volNx] * (1 - fx) + t[a + volNx + 1] * fx) * fz;
  }
  function spawn(p) {
    const near = Math.random() < 0.6;
    const x = near ? c.x + (Math.random() - 0.5) * 80 : (Math.random() * 2 - 1) * HALF_X;
    const z = near ? c.z + (Math.random() - 0.5) * 52 : (Math.random() * 2 - 1) * HALF_Z;
    const y = (ground(x, z) + AGL) * VEX;
    for (let k = 0; k < TRAIL; k++) { hx[p * TRAIL + k] = x; hy[p * TRAIL + k] = y; hz[p * TRAIL + k] = z; }
    age[p] = 0; life[p] = 2.5 + Math.random() * 4;
  }
  for (let p = 0; p < N; p++) { spawn(p); age[p] = Math.random() * life[p]; }
  // streaks thin out toward the edge of the forecast grid along a rounded border (like the clouds),
  // so they never stop at a straight line or vanish where they leave it
  function edge(x, z) {
    const a = (x / HALF_X) ** 4, b = (z / HALF_Z) ** 4, r = Math.sqrt(Math.sqrt(a + b));
    const t = Math.min(Math.max((r - 0.68) / 0.28, 0), 1);
    return 1 - t * t * (3 - 2 * t);
  }

  const w = [0, 0];
  let acc = 0;
  return {
    mesh,
    // blend the wind of two forecast hours
    setField(data, i0, mix) {
      for (let p = 0; p < GRID_NX * GRID_NY; p++) {
        const a = lowLevelWind(data.points[p], i0), b = lowLevelWind(data.points[p], Math.min(i0 + 1, data.times.length - 1));
        u[p] = a[0] * (1 - mix) + b[0] * mix; v[p] = a[1] * (1 - mix) + b[1] * mix;
      }
    },
    setGain(g) { mat.uniforms.uGain.value = g; }, // quieter at night and at dusk
    setShow(f) { mat.uniforms.uShow.value = f; mesh.visible = f > 0; }, // the layer switch fades it in and out
    speedAt(x, z) { sample(x, z, w); return Math.hypot(w[0], w[1]); },
    update(dtMs) {
      if (!mesh.visible) return;
      const dt = Math.min(dtMs, 60) / 1000;
      acc += dt;
      const shift = acc > 0.045; // trail sample interval
      if (shift) acc = 0;
      for (let p = 0; p < N; p++) {
        const o = p * TRAIL;
        age[p] += dt;
        let x = hx[o], z = hz[o];
        if (age[p] > life[p] || Math.abs(x) > HALF_X || Math.abs(z) > HALF_Z) { spawn(p); continue; }
        sample(x, z, w);
        spd[p] = Math.hypot(w[0], w[1]);
        if (shift) for (let k = TRAIL - 1; k > 0; k--) { hx[o + k] = hx[o + k - 1]; hy[o + k] = hy[o + k - 1]; hz[o + k] = hz[o + k - 1]; }
        x += w[0] * SPEED * dt; z -= w[1] * SPEED * dt;
        hx[o] = x; hz[o] = z; hy[o] = (ground(x, z) + AGL) * VEX;
        const fade = Math.min(1, age[p] / 0.5) * Math.min(1, (life[p] - age[p]) / 0.8);
        const strength = Math.min(1, 0.2 + spd[p] / 12) * fade * edge(x, z) * 0.7;
        for (let k = 0; k < TRAIL - 1; k++) {
          const q = (p * (TRAIL - 1) + k) * 6, qa = (p * (TRAIL - 1) + k) * 2;
          pos[q] = hx[o + k]; pos[q + 1] = hy[o + k]; pos[q + 2] = hz[o + k];
          pos[q + 3] = hx[o + k + 1]; pos[q + 4] = hy[o + k + 1]; pos[q + 5] = hz[o + k + 1];
          alpha[qa] = strength * (1 - k / (TRAIL - 1)); alpha[qa + 1] = strength * (1 - (k + 1) / (TRAIL - 1));
        }
      }
      geo.attributes.position.needsUpdate = true; geo.attributes.alpha.needsUpdate = true;
    },
  };
}
