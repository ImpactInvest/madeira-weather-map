// In-page checks for the coast and the motion polish, shared by every runner (Chromium or WebKitGTK).
// window.__polishChecks({ tap }) -> [[name, ok, detail], ...]
window.__polishChecks = async ({ tap }) => {
  const $ = (id) => document.getElementById(id), out = [], S = window.__mwm;
  const check = (name, ok, detail = '') => out.push([name, !!ok, detail]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 4000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(30); } return !!f(); };
  const anim = (id) => getComputedStyle($(id)).animationName;
  const centre = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const mapSpot = [innerWidth * 0.15, innerHeight * 0.6];
  const r = S.view.renderer, real = r.render; r.render = (s, c) => c.updateMatrixWorld();
  try {
    // the coast: one smooth signed distance field, sea positive, land negative
    const ca = S.view.coastAt;
    check('the coast field exists', typeof ca === 'function');
    if (ca) {
      // the surface's own heights: the sea well offshore is far from the coast, the highest summit far inland
      let hi = [0, 0, -1];
      for (let x = -40; x <= 20; x += 0.5) for (let z = -10; z <= 20; z += 0.5) { const y = S.view.surfaceY(x, z); if (y > hi[2]) hi = [x, z, y]; }
      check('the highest summit is well inland', ca(hi[0], hi[1]) < -2, `${ca(hi[0], hi[1]).toFixed(2)} km`);
      check('open sea is far from any coast', ca(-14, 40) > 8, `${ca(-14, 40).toFixed(2)} km`);
      // walking from the summit straight out to sea crosses the waterline once, smoothly
      let crossings = 0, prev = ca(hi[0], hi[1]), jump = 0;
      for (let k = 1; k <= 400; k++) { const z = hi[1] + k * 0.1, d = ca(hi[0], z); if (Math.sign(d) !== Math.sign(prev)) crossings++; jump = Math.max(jump, Math.abs(d - prev)); prev = d; }
      check('the waterline is one clean crossing, no steps', crossings >= 1 && jump < 0.13, `${crossings} crossing(s), largest step ${jump.toFixed(3)} km per 0.1 km`);
      check('the land cuts its waterline smoothly (antialiased)', S.view.landMat.alphaToCoverage === true);
    }
    // Beaches lie metres above the water. On a coarse depth buffer (16-bit on some phones) the sea used
    // to win the depth test there and flash through the sand in squares. Emulate that buffer: a near
    // plane 256x closer costs the same precision, and the sea's depth offset is scaled to match (it
    // counts in steps of the real buffer). The coast must look the same as with fine depth.
    {
      const v = S.view, cam = v.camera, gl = r.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const saved = { p: cam.position.clone(), t: v.controls.target.clone(), near: cam.near, units: v.seaMat.polygonOffsetUnits };
      const lay = ['clouds', 'high', 'wind']; lay.forEach((k) => S.layer(k, false));
      await sleep(900);
      const frame = () => { real.call(r, v.scene, cam); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
      const pose = (near, units) => { S.rig.cancel(); v.controls.target.set(-9, 0.3, 14.6); cam.position.set(-5.5, 0.9, 15.6); cam.lookAt(v.controls.target); cam.near = near; cam.updateProjectionMatrix(); v.seaMat.polygonOffsetUnits = units; };
      pose(0.08, saved.units); const fine = frame();
      pose(0.08 / 256, saved.units * 256); const coarse = frame();
      let diff = 0, n = 0;
      for (let i = 0; i < fine.length; i += 16) { n++; if (Math.abs(fine[i] - coarse[i]) + Math.abs(fine[i + 1] - coarse[i + 1]) + Math.abs(fine[i + 2] - coarse[i + 2]) > 60) diff++; }
      check('a coarse depth buffer does not flash the sea through the beaches', diff / n < 0.01, `${(100 * diff / n).toFixed(2)}% of pixels change`);
      v.seaMat.polygonOffsetUnits = saved.units; cam.near = saved.near; cam.position.copy(saved.p); v.controls.target.copy(saved.t); cam.lookAt(saved.t); cam.updateProjectionMatrix();
      lay.forEach((k) => S.layer(k, true)); await sleep(600);
    }
    // clouds, high cloud, rain and wind are always on, webcam sightings always shown, routes on at start
    const lab = [...$('layers').querySelectorAll('.sw span')].map((e) => e.textContent.trim());
    check('no switch for clouds, high cloud, rain, wind or webcam sightings', !lab.some((t) => /^(clouds|high cloud|rain|wind|webcam sightings)$/i.test(t)), lab.join(', '));
    const cu = S.view.cloudMat.uniforms;
    check('clouds, high cloud and rain are drawn', cu.uClouds.value === 1 && cu.uHigh.value === 1 && cu.uRainOn.value === 1);
    check('hiking routes are on from the start', $('lTrails').checked && S.trails?.on);
    // popovers grow from their button and shrink back into it
    await tap(...centre($('layersBtn')));
    check('the layers popover grows from its button', await until(() => !$('layers').hidden) && anim('layers') === 'pop-in', anim('layers'));
    await sleep(500);
    await tap(...mapSpot);
    check('and shrinks back when closed', await until(() => $('layers').classList.contains('leaving'), 1500) && anim('layers') === 'pop-out', anim('layers'));
    check('then it is gone', await until(() => $('layers').hidden, 1500));
    // the webcams panel eases in and out (it used to pop)
    $('lFeeds').click();
    check('the webcams panel eases in', await until(() => !$('feeds').hidden) && anim('feeds') === 'pop-in', anim('feeds'));
    await sleep(500);
    $('feedsClose').click();
    check('the webcams panel eases out', $('feeds').classList.contains('leaving') && anim('feeds') === 'pop-out' && !$('lFeeds').checked, anim('feeds'));
    check('then it is gone', await until(() => $('feeds').hidden, 1500));
    await sleep(900);
  } finally { r.render = real; }
  return out;
};
