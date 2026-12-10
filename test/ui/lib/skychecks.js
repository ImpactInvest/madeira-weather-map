// In-page checks for the real night sky (stars and moon), shared by every runner (Chromium: sky.e2e.cjs;
// WebKit, the Safari engine: webkit/run.py). They set the sky for fixed instants, so they pass at any
// time of day, and put the app back on "now" at the end.
// window.__skyChecks() -> [[name, ok, detail], ...]
window.__skyChecks = async () => {
  const S = window.__mwm, v = S.view, out = [];
  const check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const { moonState, starMatrix } = await import('/src/sky.js');
  const { sunPosition, sunVector } = await import('/src/sun.js');
  const LAT = 32.75, LON = -16.95;
  const at = (iso) => {
    const t = Date.parse(iso), sp = sunPosition(t, LAT, LON), m = moonState(t, LAT, LON);
    v.setSun(sunVector(sp), sp.altitude, m); v.setStars(starMatrix(t, LAT, LON));
    return { sp, m };
  };
  const r = v.renderer, real = r.render, gl = r.getContext(), cam = v.camera;
  const cheap = (s, c) => c.updateMatrixWorld();
  r.render = cheap;
  const V3 = cam.position.constructor;
  const saved = { p: cam.position.clone(), t: v.controls.target.clone() };
  const lay = ['clouds', 'high', 'wind'];
  try {
    lay.forEach((k) => S.layer?.(k, false));
    const cu = v.cloudMat.uniforms; // the clouds fade out over a few frames; slow engines need longer
    for (let i = 0; i < 300 && (cu.uClouds.value > 0.001 || cu.uHigh.value > 0.001); i++) await sleep(50);
    const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, target = new v.sky.RenderTarget(W, H);
    // drawn into a target of its own and read back through three.js: WebKitGTK's readPixels on the
    // canvas hands rows back upside down, which a target avoids (row 0 is the bottom in every engine)
    const frame = () => {
      // the clouds are drawn into a buffer of their own first; draw them afresh too, or the frame shows
      // whatever clouds that buffer held when cheap frames began
      r.render = real; v.render(); r.render = cheap;
      const px = new Uint8Array(W * H * 4);
      r.setRenderTarget(target); real.call(r, v.scene, cam); r.readRenderTargetPixels(target, 0, 0, W, H, px); r.setRenderTarget(null);
      return px;
    };
    const lum = (px, x, y) => { // x, y in CSS pixels from the top left
      const X = Math.round((x / innerWidth) * W), Y = Math.round(H - 1 - (y / innerHeight) * H);
      if (X < 0 || Y < 0 || X >= W || Y >= H) return -1;
      const i = (Y * W + X) * 4; return 0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2];
    };
    // look across the island toward the sky at azimuth az (deg), the way a person tilts the map up
    const face = (az, up = false) => {
      S.rig.cancel();
      const a = (az * Math.PI) / 180, dx = Math.sin(a), dz = -Math.cos(a);
      v.controls.target.set(0, 0.8, 0);
      cam.position.set(-dx * (up ? 30 : 46), up ? 9 : 2.2, -dz * (up ? 30 : 46));
      v.controls.update(); cam.updateMatrixWorld();
    };
    const moonOnScreen = () => {
      const p = cam.position.clone().add(v.sky.moonU.uMoonC.value).project(cam);
      return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight, p.z < 1];
    };
    const moonPx = () => (v.sky.moonU.uMoonRad.value / (2 * Math.tan((cam.fov * Math.PI) / 360) * v.sky.moonU.uMoonC.value.length())) * innerHeight;

    // 1. Christmas Eve 2026: the full moon rising in the east-north-east
    let s = at('2026-12-24T19:40:00Z');
    const dirErr = v.sky.moonU.uMoonC.value.clone().normalize().angleTo(new V3(...s.m.dir));
    check('the moon is drawn where it really stands', v.sky.moon.visible && dirErr < 0.002,
      `${s.m.altitude.toFixed(1)} deg up, azimuth ${s.m.azimuth.toFixed(0)}, ${Math.round(s.m.illum * 100)}% lit, off by ${(dirErr * 57.3).toFixed(3)} deg`);
    face(s.m.azimuth);
    // the moon against the same frame drawn without it, so whatever lies behind (cloud, haze) cancels out
    let [mx, my, front] = moonOnScreen(), px = frame();
    v.sky.moon.visible = false; const bare = frame(); v.sky.moon.visible = true;
    const rad = moonPx(), add = (x, y) => lum(px, x, y) - lum(bare, x, y);
    const disc = add(mx, my), halo = add(mx + rad * 1.6, my), far = add(mx + rad * 12, my - rad * 4);
    const behind = lum(bare, mx, my); // over a bright, moonlit cloud there is less room left to add
    check('the full moon shines on the night sky', front && disc > Math.min(120, 0.8 * (255 - behind)) && lum(px, mx, my) > 200,
      `adds ${disc.toFixed(0)} at its centre over ${behind.toFixed(0)} behind it, ${(2 * rad).toFixed(1)} px wide`);
    check('with a soft halo around it, gone further out', halo > 5 && halo < disc - 60 && Math.abs(far) < 5, `adds ${halo.toFixed(0)} just outside, ${far.toFixed(0)} far off`);
    const lightTo = v.cloudMat.uniforms.uSunV.value, mdir = new (lightTo.constructor)(s.m.dir[0], s.m.dir[1] * 2, s.m.dir[2]).normalize();
    const col = v.cloudMat.uniforms.uSunCol.value;
    check('the land, sea and clouds are moonlit, from the moon', lightTo.angleTo(mdir) < 0.01 && col.b > 0.08 && col.b < 0.4, `light ${col.r.toFixed(2)} ${col.g.toFixed(2)} ${col.b.toFixed(2)}`);

    // 2. a first-quarter moon setting in the west after midnight: lit on the side that faces the sun
    s = at('2026-12-18T00:40:00Z');
    face(s.m.azimuth);
    [mx, my] = moonOnScreen(); px = frame();
    // the sun's true direction across the disc, worked out here, not read back from the shader
    const R3 = v.sky.moonU.uMoonR.value, U3 = v.sky.moonU.uMoonUp.value, sun = new V3(...s.m.sunDir);
    const sr = sun.dot(R3), su = sun.dot(U3), sl = Math.hypot(sr, su), mr = v.sky.moonU.uMoonRad.value * 0.55;
    const mc = () => cam.position.clone().add(v.sky.moonU.uMoonC.value);
    const toward = mc().addScaledVector(R3, (sr / sl) * mr).addScaledVector(U3, (su / sl) * mr).project(cam);
    const away = mc().addScaledVector(R3, (-sr / sl) * mr).addScaledVector(U3, (-su / sl) * mr).project(cam);
    const sp2 = (p) => [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight];
    const lt = lum(px, ...sp2(toward)), ld = lum(px, ...sp2(away));
    check('a half moon is lit on the side toward the sun', Math.abs(s.m.illum - 0.58) < 0.02 && lt > ld + 60, `${Math.round(s.m.illum * 100)}% lit, sunward ${lt.toFixed(0)}, far side ${ld.toFixed(0)}`);

    // 3. the moon below the horizon is not drawn, and gives no light
    s = at('2027-03-03T03:00:00Z');
    check('a moon below the horizon is not drawn', !v.sky.moon.visible && v.cloudMat.uniforms.uSunCol.value.b < 0.001, `${s.m.altitude.toFixed(1)} deg`);

    // 4. stars: out on a dark, moonless night; gone by day
    s = at('2026-12-10T22:30:00Z');
    face(160);
    const shown = v.sky.stars.visible, withStars = frame();
    v.sky.stars.visible = false; const noStars = frame(); v.sky.stars.visible = shown;
    let lit = 0;
    for (let i = 0; i < withStars.length; i += 4) if (withStars[i + 2] - noStars[i + 2] > 25) lit++;
    check('stars shine on a moonless night', v.sky.starU.uStarVis.value > 0.9 && lit > 10, `${lit} star pixels, ${s.m.altitude.toFixed(0)} deg moon`);
    // the pole star stands due north at the island's latitude
    const M = v.sky.starU.uStarM.value.elements, ra = (37.95 * Math.PI) / 180, de = (89.264 * Math.PI) / 180;
    const q = [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)];
    const w = [0, 1, 2].map((k) => M[k] * q[0] + M[3 + k] * q[1] + M[6 + k] * q[2]);
    const palt = (Math.asin(w[1]) * 180) / Math.PI, paz = ((Math.atan2(w[0], -w[2]) * 180) / Math.PI + 360) % 360;
    check('the pole star stands due north, at the latitude', Math.abs(palt - LAT) < 1 && Math.min(paz, 360 - paz) < 1.2, `${palt.toFixed(2)} deg up, azimuth ${paz.toFixed(2)}`);
    at('2026-12-11T13:00:00Z');
    check('no stars by day', !v.sky.stars.visible);

    // 5. dusk under a full moon: the light passes from the sun to the moon without a jump
    let last = null, jump = 0;
    for (let t = Date.parse('2026-12-24T17:50:00Z'); t <= Date.parse('2026-12-24T19:20:00Z'); t += 60000) {
      at(new Date(t).toISOString());
      const c = v.cloudMat.uniforms.uSunCol.value, now = [c.r, c.g, c.b];
      if (last) jump = Math.max(jump, ...now.map((x, k) => Math.abs(x - last[k])));
      last = now;
    }
    check('dusk hands the light from sun to moon smoothly', jump < 0.2, `largest step a minute ${jump.toFixed(3)}`);
  } finally {
    r.setRenderTarget(null);
    r.render = real;
    cam.position.copy(saved.p); v.controls.target.copy(saved.t); v.controls.update();
    lay.forEach((k) => S.layer?.(k, true));
    document.getElementById('now').click();
  }
  return out;
};
