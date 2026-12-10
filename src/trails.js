// Official walking routes (PR trails), laid on the 3D land.
// Each route is cut wherever it crosses an edge of the terrain mesh, and every point is put at the
// height of the triangle the GPU draws there, so the line lies on the ground the eye sees: it never
// floats over a valley or dives into a ridge. Lines are ribbons a fixed number of pixels wide,
// with a dark edge so they read on forest, rock and cloud alike.
import { HALF_X, HALF_Z, lonLatToWorld, worldToLonLat } from './config.js';
import { TRAILHEADS } from './trailheads.js';

const CORE = [1.0, 0.42, 0.26]; // trail-sign red, warm enough to sit with the map's palette

// Round the corners of a route. The mapped path is a chain of straight pieces (thinned at bake time), which
// reads as a jagged wire on the 3D land; a walker's path curves. A centripetal Catmull-Rom spline passes
// through every mapped point, so it never cuts a switchback or leaves the path, and unlike the uniform
// kind it cannot loop or swing wide where points bunch up. Sampled about every `step` km, and at least
// four times between two mapped points, so even a short bend of a zigzag is rounded.
export function smoothLine(pts, step = 0.02) {
  const p = pts.filter((q, i) => i === 0 || Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) > 1e-7);
  if (p.length < 3) return p.map((q) => [q[0], q[1]]);
  const n = p.length, out = [[p[0][0], p[0][1]]];
  // ends extended by mirroring, so the curve leaves the first and last point along the path
  const at = (i) => (i < 0 ? [2 * p[0][0] - p[1][0], 2 * p[0][1] - p[1][1]]
    : i >= n ? [2 * p[n - 1][0] - p[n - 2][0], 2 * p[n - 1][1] - p[n - 2][1]] : p[i]);
  const knot = (a, b) => Math.max(Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])), 1e-6);
  for (let i = 0; i < n - 1; i++) {
    const P0 = at(i - 1), P1 = p[i], P2 = p[i + 1], P3 = at(i + 2);
    const t1 = knot(P0, P1), t2 = t1 + knot(P1, P2), t3 = t2 + knot(P2, P3);
    const k = Math.max(4, Math.ceil(Math.hypot(P2[0] - P1[0], P2[1] - P1[1]) / step));
    for (let j = 1; j <= k; j++) {
      if (j === k) { out.push([P2[0], P2[1]]); break; }
      const t = t1 + ((t2 - t1) * j) / k, q = [0, 0];
      for (let c = 0; c < 2; c++) { // Barry and Goldman's pyramid
        const A1 = ((t1 - t) * P0[c] + t * P1[c]) / t1, A2 = ((t2 - t) * P1[c] + (t - t1) * P2[c]) / (t2 - t1);
        const A3 = ((t3 - t) * P2[c] + (t - t2) * P3[c]) / (t3 - t2);
        const B1 = ((t2 - t) * A1 + t * A2) / t2, B2 = ((t3 - t) * A2 + (t - t1) * A3) / (t3 - t1);
        q[c] = ((t2 - t) * B1 + (t - t1) * B2) / (t2 - t1);
      }
      out.push(q);
    }
  }
  return out;
}

// Split a world segment at every mesh edge it crosses: x and z grid lines and the cell diagonals.
function drape(pts, surfaceY) {
  const [cx, cz] = surfaceY.cell, out = [];
  const fx = (x) => (x + HALF_X) / cx, fz = (z) => (z + HALF_Z) / cz;
  const push = (x, z) => out.push(x, surfaceY(x, z), z);
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, z0] = pts[k], [x1, z1] = pts[k + 1];
    const ts = [];
    const cross = (a, b) => { // t where a + (b - a) t passes an integer
      if (Math.abs(b - a) < 1e-9) return;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      for (let n = Math.ceil(lo); n <= hi; n++) { const t = (n - a) / (b - a); if (t > 1e-6 && t < 1 - 1e-6) ts.push(t); }
    };
    cross(fx(x0), fx(x1)); cross(fz(z0), fz(z1)); cross(fx(x0) + fz(z0), fx(x1) + fz(z1));
    ts.sort((a, b) => a - b);
    push(x0, z0);
    for (const t of ts) push(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
  }
  const [xl, zl] = pts[pts.length - 1];
  push(xl, zl);
  return out;
}

export function createTrails(THREE, data, surfaceY, heightAt) {
  const trails = data.trails.map((t, id) => {
    const lines = t.lines.map((l) => smoothLine(l.map(([lon, lat]) => { const w = lonLatToWorld(lon, lat); return [w.x, w.z]; })));
    // stats from the fine heightmap (the mesh is coarser), rounded: the walker's own map is the authority
    let lo = Infinity, hi = -Infinity, len = 0, all = [];
    for (const l of lines) for (let i = 0; i < l.length; i++) {
      const h = heightAt(l[i][0], l[i][1]) * 1000; lo = Math.min(lo, h); hi = Math.max(hi, h);
      if (i) len += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
      all.push(l[i]);
    }
    // a marker half way along the longest piece; the camera frames the whole route
    const main = lines.reduce((a, b) => (b.length > a.length ? b : a));
    let acc = 0, total = 0;
    for (let i = 1; i < main.length; i++) total += Math.hypot(main[i][0] - main[i - 1][0], main[i][1] - main[i - 1][1]);
    let mid = main[0];
    for (let i = 1; i < main.length; i++) {
      acc += Math.hypot(main[i][0] - main[i - 1][0], main[i][1] - main[i - 1][1]);
      if (acc >= total / 2) { mid = main[i]; break; }
    }
    const xs = all.map((p) => p[0]), zs = all.map((p) => p[1]);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    const geo = worldToLonLat(mid[0], mid[1]); // where the day's weather is read
    return { id, lon: geo.lon, lat: geo.lat, code: t.code, name: t.name, island: t.island, km: t.km, osm: t.osm?.[0], start: TRAILHEADS[`${t.island} ${t.code}`] || null, lowM: Math.round(lo / 10) * 10, highM: Math.round(hi / 10) * 10, lines, mid, box };
  });

  // ribbon geometry: every draped point twice (left and right edge), widened on screen in the shader
  const P = [], A = [], B = [], S = [], I = [], idx = [];
  let base = 0;
  for (const t of trails) for (const l of t.lines) {
    if (l.length < 2) continue;
    const d = drape(l, surfaceY), n = d.length / 3;
    for (let i = 0; i < n; i++) {
      const a = Math.max(i - 1, 0), b = Math.min(i + 1, n - 1);
      for (const side of [-1, 1]) {
        P.push(d[i * 3], d[i * 3 + 1], d[i * 3 + 2]);
        A.push(d[a * 3], d[a * 3 + 1], d[a * 3 + 2]);
        B.push(d[b * 3], d[b * 3 + 1], d[b * 3 + 2]);
        S.push(side); I.push(t.id);
      }
      if (i < n - 1) { const v = base + i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    base += n * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('aPrev', new THREE.Float32BufferAttribute(A, 3));
  geo.setAttribute('aNext', new THREE.Float32BufferAttribute(B, 3));
  geo.setAttribute('aSide', new THREE.Float32BufferAttribute(S, 1));
  geo.setAttribute('aId', new THREE.Float32BufferAttribute(I, 1));
  geo.setIndex(idx);

  const shared = { uRes: { value: new THREE.Vector2(1, 1) }, uPx: { value: 1 }, uSel: { value: -1 }, uFade: { value: 0 } };
  const make = (alpha, order) => {
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, // a ribbon's winding flips with its direction on screen
      uniforms: { ...shared, uAlpha: { value: alpha }, uCore: { value: new THREE.Color(...CORE) } },
      vertexShader: `
        attribute vec3 aPrev, aNext; attribute float aSide, aId;
        uniform vec2 uRes; uniform float uPx, uSel;
        varying float vOff, vW, vSel, vDim;
        vec4 clip(vec3 p){
          vec4 v = viewMatrix * vec4(p, 1.0);
          // pull the line a hair towards the eye (a few metres, far more than the depth buffer's step) so the
          // ground it lies on never covers it, yet a ridge in front still does; the screen position does not change
          float d = length(v.xyz);
          v.xyz *= 1.0 - min((0.006 + (aId == uSel ? 0.004 : 0.0)) / max(d, 0.05) + 0.0004, 0.5);
          return projectionMatrix * v;
        }
        void main(){
          vSel = aId == uSel ? 1.0 : 0.0;
          vDim = uSel >= 0.0 && vSel < 0.5 ? 1.0 : 0.0;
          vec4 c = clip(position), a = clip(aPrev), b = clip(aNext);
          vec2 hs = uRes * 0.5;
          vec2 sc = c.xy / max(c.w, 1e-4) * hs;
          vec2 sa = a.w > 1e-4 ? a.xy / a.w * hs : sc, sb = b.w > 1e-4 ? b.xy / b.w * hs : sc;
          vec2 dir = sb - sa; float l = length(dir);
          dir = l > 1e-4 ? dir / l : vec2(1.0, 0.0);
          vW = (vSel > 0.5 ? 6.5 : 4.2) * uPx;                     // full width in pixels, edge included
          vOff = aSide * (vW * 0.5 + 1.0);                           // one spare pixel for a soft edge
          c.xy += vec2(-dir.y, dir.x) * vOff / hs * c.w;
          gl_Position = c;
        }`,
      fragmentShader: `
        uniform vec3 uCore; uniform float uAlpha, uFade, uPx;
        varying float vOff, vW, vSel, vDim;
        void main(){
          float r = abs(vOff), hw = vW * 0.5;
          float a = clamp(hw - r + 0.5, 0.0, 1.0);                  // anti-aliased outer edge
          float core = clamp(hw - 1.1 * uPx - r + 0.5, 0.0, 1.0);    // dark rim of about one pixel
          vec3 col = mix(vec3(0.10, 0.06, 0.04), mix(uCore, vec3(1.0, 0.93, 0.82), vSel * 0.35), core);
          float o = a * uAlpha * uFade * mix(1.0, 0.38, vDim);
          if (o < 0.004) discard;
          gl_FragColor = vec4(col, o);
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false; m.renderOrder = order; m.visible = false;
    return m;
  };
  // under the clouds like the ground, and a faint copy over them so a route in cloud stays findable
  const under = make(1, 5), over = make(0.34, 21);
  const group = new THREE.Group(); group.add(under, over);

  let fade = 0, target = 0;
  function setVisible(on) { target = on ? 1 : 0; }
  function setSelected(t) { shared.uSel.value = t ? t.id : -1; }
  function update(dt, renderer) {
    const ease = 1 - Math.exp(-dt / 110);
    fade += (target - fade) * ease;
    if (Math.abs(fade - target) < 0.003) fade = target;
    shared.uFade.value = fade;
    under.visible = over.visible = fade > 0; // nothing is drawn once it has faded out
    if (fade > 0) {
      renderer.getDrawingBufferSize(shared.uRes.value);
      shared.uPx.value = renderer.getPixelRatio();
    }
  }

  // Which route is under a tap: the nearest one within a finger's width, if the land does not hide it.
  const v = new THREE.Vector3(), w = new THREE.Vector3();
  function pick(sx, sy, camera, W, H, hidden, radius = 22) {
    if (target === 0) return null;
    let best = null, bestD = radius;
    const proj = (x, z, out) => { out.set(x, surfaceY(x, z), z).project(camera); return out.z < 1 && out.z > -1; };
    for (const t of trails) for (const l of t.lines) {
      let prevOk = proj(l[0][0], l[0][1], v), px = ((v.x + 1) / 2) * W, py = ((1 - v.y) / 2) * H;
      for (let i = 1; i < l.length; i++) {
        const ok = proj(l[i][0], l[i][1], w), qx = ((w.x + 1) / 2) * W, qy = ((1 - w.y) / 2) * H;
        if (ok && prevOk) {
          const dx = qx - px, dy = qy - py, L2 = dx * dx + dy * dy;
          const s = L2 ? Math.min(Math.max(((sx - px) * dx + (sy - py) * dy) / L2, 0), 1) : 0;
          const d = Math.hypot(sx - px - s * dx, sy - py - s * dy);
          if (d < bestD) {
            const x = l[i - 1][0] + (l[i][0] - l[i - 1][0]) * s, z = l[i - 1][1] + (l[i][1] - l[i - 1][1]) * s;
            if (!hidden(x, surfaceY(x, z), z)) { bestD = d; best = t; }
          }
        }
        prevOk = ok; px = qx; py = qy;
      }
    }
    return best;
  }
  return { trails, group, setVisible, setSelected, update, pick, get on() { return target > 0; } };
}
