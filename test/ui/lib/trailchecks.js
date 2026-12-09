// In-page checks for the hiking routes and altitude rings, shared by every browser runner
// (Chromium through Playwright: trails.e2e.cjs; WebKit, the Safari engine, through WebDriver:
// webkit/run.py). Load the app with ?demo=1, inject this file, then
//   await window.__trailChecks({ tap })   ->   [[name, ok, detail], ...]
// tap(x, y) is the runner's own finger (touch: true) or mouse: real touch input in Chromium, synthetic pointer events in WebKit.
// Rendering is real (WebGL); pixels are read back straight after a frame is drawn.
window.__trailChecks = async function ({ tap, touch = false } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame((ts) => setTimeout(() => r(ts), 0))); // resolves after the app's own frame
  const { camera, controls, renderer, surfaceY } = S.view;
  const W = () => innerWidth, H = () => innerHeight;
  // start from a clean map: an earlier check file may have left a popover or the pipeline view open
  for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await wait(600);
  const setOn = (id, on) => { if ($(id).checked !== on) $(id).click(); };
  const view = (tx, ty, tz, px, py, pz) => { S.rig.cancel(); controls.target.set(tx, ty, tz); camera.position.set(px, py, pz); controls.update(); camera.updateMatrixWorld(); };
  const project = (x, y, z) => { const v = camera.position.clone().set(x, y, z).project(camera); return { x: ((v.x + 1) / 2) * W(), y: ((1 - v.y) / 2) * H(), z: v.z }; };
  const gl = renderer.getContext();
  // Software WebGL in a test machine is slow: timing checks run on cheap frames, and fades are
  // judged per 1/60 s of real time, as a person sees them.
  const realRender = renderer.render.bind(renderer);
  const cheap = (on) => { renderer.render = on ? (sc, c) => c.updateMatrixWorld() : realRender; };
  // Steps are measured between the frames the app itself drew, with the app's own frame times.
  const fadeSteps = async (get, start) => {
    const v = [], t = [];
    t.push(await frame()); v.push(get());
    start();
    for (let i = 0; i < 60; i++) { t.push(await frame()); v.push(get()); }
    let worst = 0; for (let i = 1; i < v.length; i++) worst = Math.max(worst, Math.abs(v[i] - v[i - 1]) / Math.max(1, (t[i] - t[i - 1]) / 16.7));
    return { first: v[0], last: v[v.length - 1], worst, ms: t[t.length - 1] - t[0] };
  };
  const until = async (cond, ms = 6000) => { const t0 = performance.now(); while (!cond() && performance.now() - t0 < ms) await wait(50); return cond(); };
  const diff = (a, b) => { let m = 0; for (let i = 0; i < a.length; i++) if (i % 4 !== 3) m = Math.max(m, Math.abs(a[i] - b[i])); return m; };
  const settle = async (ms = 900) => { await wait(ms); await frame(); };
  // the map itself keeps drawing: the middle of the screen is never left black
  const alive = (when) => {
    const b = (S.view.render(), new Uint8Array(4 * 400));
    gl.readPixels(Math.round(gl.drawingBufferWidth / 2) - 10, Math.round(gl.drawingBufferHeight / 2) - 10, 20, 20, gl.RGBA, gl.UNSIGNED_BYTE, b);
    let s = 0; for (let i = 0; i < b.length; i += 4) s += b[i] + b[i + 1] + b[i + 2];
    let probe = '';
    if (s / 1200 <= 12) { // which layer turns it black?
      const layer = S.view.scene.children.find((m) => m.renderOrder === 10);
      layer.visible = false; S.view.render(); const c = new Uint8Array(4 * 400);
      gl.readPixels(Math.round(gl.drawingBufferWidth / 2) - 10, Math.round(gl.drawingBufferHeight / 2) - 10, 20, 20, gl.RGBA, gl.UNSIGNED_BYTE, c);
      let s2 = 0; for (let i = 0; i < c.length; i += 4) s2 += c[i] + c[i + 1] + c[i + 2];
      layer.visible = true; probe = `; without the cloud layer ${(s2 / 1200).toFixed(0)}; governor level ${S.quality}`;
    }
    check(`the map still draws ${when}`, s / 1200 > 12, `mean brightness ${(s / 1200).toFixed(0)}${probe}`);
  };

  // a calm, still scene: no clouds, rain or wind streaks in front of what we measure
  for (const id of ['lClouds', 'lRain', 'lWind', 'lHigh']) setOn(id, false);
  setOn('lAlt', false); setOn('lTrails', false);
  await settle();
  // an earlier check may have left the routes on: wait until they have fully faded out (on a busy
  // machine that takes longer than the settle above), so the fade-in below starts from nothing
  await until(() => S.trails.group.children.every((m) => !m.visible && m.material.uniforms.uFade.value === 0), 8000);
  const T = S.trails, pr = T.trails.find((t) => t.code === 'PR 1' && t.island === 'Madeira');
  check('40 official routes loaded, Madeira and Porto Santo', T.trails.length >= 38 && T.trails.some((t) => t.island === 'Porto Santo'), T.trails.length);

  // 1. every point of every ribbon lies on the drawn ground
  const pos = T.group.children[0].geometry.attributes.position.array;
  let worst = 0;
  for (let i = 0; i < pos.length; i += 3 * 7) worst = Math.max(worst, Math.abs(pos[i + 1] - surfaceY(pos[i], pos[i + 2])));
  check('routes lie exactly on the drawn ground', worst < 1e-5, `worst gap ${(worst * 1000 / 2).toFixed(4)} m`);
  // and the cuts sit on mesh edges: between two neighbours the ground under a ribbon is straight
  const nxt = T.group.children[0].geometry.attributes.aNext.array; // each point's neighbour on its own route
  let bend = 0;
  for (let i = 0; i < pos.length; i += 6) {
    const ax = pos[i], az = pos[i + 2], bx = nxt[i], bz = nxt[i + 2];
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, my = (pos[i + 1] + nxt[i + 1]) / 2;
    bend = Math.max(bend, Math.abs(surfaceY(mx, mz) - my));
  }
  check('routes follow every fold of the mesh (no shortcut through a ridge)', bend < 1e-4, `largest mid-segment gap ${(bend * 500).toFixed(3)} m`);

  // 2. the toggle fades in, never pops, and nothing is drawn once it is off
  cheap(true);
  const f1 = await fadeSteps(() => T.group.children[0].material.uniforms.uFade.value, () => setOn('lTrails', true));
  check('routes fade in (no step bigger than 0.2 per 1/60 s)', f1.first === 0 && f1.worst <= 0.2 && f1.last > 0.9, `largest step ${f1.worst.toFixed(3)}`);
  cheap(false);

  // 3. visible on screen where nothing hides the route; hidden where a ridge stands in front
  view(-14, 2, -1, -14, 14, 12);
  await settle(300);
  const hidden = (x, y, z, m = 0.01) => { // a straight look from the eye to the point, over the ground
    const c = camera.position; for (let i = 2; i < 60; i++) { const t = i / 62, x2 = c.x + (x - c.x) * t, z2 = c.z + (z - c.z) * t, y2 = c.y + (y - c.y) * t; if (surfaceY(x2, z2) > y2 + m) return true; } return false; };
  const pts = [];
  for (const t of T.trails) for (const l of t.lines) for (let i = 0; i < l.length; i += 3) {
    const [x, z] = l[i], y = surfaceY(x, z), s = project(x, y, z);
    if (s.z < 1 && s.x > 40 && s.x < W() - 40 && s.y > 120 && s.y < H() - 200) pts.push({ x, y, z, s, t, hid: hidden(x, y, z, 0.03), seen: !hidden(x, y, z, -0.01) });
  }
  // a point well away from any marker and from other routes, so only this line can change its pixel
  const clear = (p) => !document.elementsFromPoint(p.s.x, p.s.y).some((e) => e.closest('.lab, .glass, #top, #timeline, #compass'));
  // a hidden point must not sit on screen next to some other route that is in view (that one may show there)
  const segs = [];
  for (const tr of T.trails) for (const l of tr.lines) for (let i = 1; i < l.length; i++) {
    const a = l[i - 1], b = l[i], ya = surfaceY(a[0], a[1]), yb = surfaceY(b[0], b[1]);
    if (!hidden(a[0], ya, a[1], 0) || !hidden(b[0], yb, b[1], 0)) segs.push([project(a[0], ya, a[1]), project(b[0], yb, b[1])]);
  }
  const nearSeen = (p) => segs.some(([a, b]) => {
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy, s = L2 ? Math.min(Math.max(((p.s.x - a.x) * dx + (p.s.y - a.y) * dy) / L2, 0), 1) : 0;
    return Math.hypot(p.s.x - a.x - s * dx, p.s.y - a.y - s * dy) < 9;
  });
  const open = pts.filter((p) => p.seen && clear(p)).slice(0, 25), shut = pts.filter((p) => p.hid && clear(p) && !nearSeen(p)).slice(0, 25);
  // one whole frame without the routes and one with them, each read straight back; every point compares
  // the 3x3 pixels around it (two renders in all, not two per point: software WebGL is slow)
  const T0 = T.group.children.map((m) => m.visible);
  const grab = () => { S.view.render(); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(4 * w * h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return { b, w }; };
  T.group.children.forEach((m) => { m.visible = false; }); const offF = grab(); T.group.children.forEach((m, i) => { m.visible = T0[i]; }); const onF = grab();
  const at = (F, sx, sy) => {
    const pr = renderer.getPixelRatio(), x0 = Math.round(sx * pr) - 1, y0 = Math.round((H() - sy) * pr) - 1, b = new Uint8Array(4 * 9);
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) for (let k = 0; k < 4; k++) b[4 * (3 * j + i) + k] = F.b[4 * ((y0 + j) * F.w + x0 + i) + k];
    return b;
  };
  const delta = (p) => diff(at(onF, p.s.x, p.s.y), at(offF, p.s.x, p.s.y));
  const seen = open.map(delta), hid = shut.map(delta);
  check('a route in open view shows on screen', seen.length > 5 && seen.filter((d) => d > 40).length / seen.length > 0.8, `${seen.filter((d) => d > 40).length} of ${seen.length} points drawn`);
  check('a route behind a ridge stays hidden', hid.length === 0 || hid.filter((d) => d > 40).length / hid.length < 0.15, `${hid.filter((d) => d > 40).length} of ${hid.length} hidden points leaked`);

  alive('after the pixel checks');
  // 4. a tap on a route opens it; a tap on bare map closes it; the next tap hides the panels
  if (tap) {
    const p = open.find((q) => !document.elementsFromPoint(q.s.x, q.s.y).some((e) => e.closest('.lab')));
    if (p) {
      cheap(true); // input is judged on cheap frames: a software renderer stretches a quick tap into a long press
      await tap(p.s.x, p.s.y); await until(() => S.selTrail, 3000); await settle(300);
      check('tap on a route opens its card', S.selTrail === p.t && !$('trailCard').hidden, `${S.selTrail?.code} expected ${p.t.code}`);
      const r = $('trailCard').getBoundingClientRect();
      check('route card stays on screen', r.left >= 0 && r.right <= W() && r.top >= 0 && r.bottom <= H(), JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round)));
      const tl = $('timeline').getBoundingClientRect();
      check('route card does not cover the timeline', r.bottom <= tl.top + 1 || r.top >= tl.bottom - 1, `${Math.round(r.bottom)} vs ${Math.round(tl.top)}`);
      await wait(600); // the camera glides to the route; the tap below lands on open sea
      view(0, 0, 70, 0, 6, 82); await settle(300); // looking down at open sea, south of the island
      const bare = [W() / 2, H() * 0.3];
      check('the bare-map test point is bare', !T.pick(bare[0], bare[1], camera, W(), H(), () => false, 60) && document.elementFromPoint(...bare)?.id === 'gl');
      const calm0 = document.body.classList.contains('calm');
      await tap(bare[0], bare[1]); await until(() => !S.selTrail, 3000); await settle(400);
      check('tap on bare map closes the card (panels stay)', S.selTrail === null && document.body.classList.contains('calm') === calm0, `sel ${S.selTrail?.code}, calm ${document.body.classList.contains('calm')}`);
      if (touch) { // a finger's tap on the map hides the panels; a mouse click never does
        await tap(bare[0], bare[1]); await until(() => document.body.classList.contains('calm') !== calm0, 3000);
        check('the next tap on bare map hides the panels as before', document.body.classList.contains('calm') !== calm0);
        await tap(bare[0], bare[1]); await until(() => document.body.classList.contains('calm') === calm0, 3000); await settle(400);
      }
      cheap(false);
    } else check('found an open route point to tap', false);
  }

  alive('after the taps');
  // 5. a route label opens the route and frames it
  const lab = S.labels.find((L) => L.kind === 'trail' && L.ref.code === 'PR 6');
  cheap(true); lab.el.click(); await until(() => !S.rig.busy, 8000); cheap(false); await settle(200);
  const box = lab.ref.box, ends = [[box.x0, box.z0], [box.x1, box.z1]].map(([x, z]) => project(x, surfaceY(x, z), z));
  check('choosing a route frames all of it', ends.every((e) => e.x > 0 && e.x < W() && e.y > 0 && e.y < H()), JSON.stringify(ends.map((e) => [Math.round(e.x), Math.round(e.y)])));
  check('its card names it', $('trailCard').textContent.includes('Levada das 25 Fontes') && /\d km/.test($('trailCard').textContent), $('trailCard').textContent.trim().replace(/\s+/g, ' '));
  // the longest name, chosen: on a phone it fits neither side of its marker and must not run off the screen
  const lab1 = S.labels.find((L) => L.kind === 'trail' && L.ref.code === 'PR 1' && L.ref.island === 'Madeira');
  cheap(true); lab1.el.click(); await until(() => !S.rig.busy, 8000); await settle(500); cheap(false);
  const n1 = lab1.el.querySelector('.n'), r1 = n1.getBoundingClientRect(), shown1 = +getComputedStyle(n1).opacity > 0.5;
  check('a chosen route\'s long name never runs off the screen', !shown1 || (r1.left >= 0 && r1.right <= W()), `${shown1 ? 'shown' : 'left out'} at ${Math.round(r1.left)}..${Math.round(r1.right)}`);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await settle(500);
  check('Escape closes the route card', S.selTrail === null && $('trailCard').hidden);

  alive('after choosing routes');
  // 6. altitude rings fade in, appear on the ground and carry their heights
  view(-14, 2, -1, -14, 14, 12); await settle(300);
  const lm = S.view.landMat.uniforms.uContour;
  cheap(true);
  const f2 = await fadeSteps(() => lm.value, () => setOn('lAlt', true));
  check('altitude rings fade in (no step bigger than 0.2 per 1/60 s)', f2.first === 0 && f2.worst <= 0.2 && f2.last > 0.9, `largest step ${f2.worst.toFixed(3)}`);
  cheap(false);
  const alts = S.labels.filter((L) => L.kind === 'alt');
  check('ring heights are written exactly on their rings', alts.length > 6 && alts.every((L) => Math.abs(surfaceY(L.pos.x, L.pos.z) - L.pos.y) < 0.002 && Math.abs(L.pos.y * 500 - L.ref.m) < 1e-6), `${alts.length} labels`);
  // rings drawn: across the whole view, switching them on changes a good share of the land's pixels
  // (far rings fade out on purpose where they would crowd, so single points are not a fair test)
  const whole = () => { S.view.render(); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, b = new Uint8Array(4 * w * h); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); return b; };
  lm.value = 0; const off = whole(); lm.value = 1; const on = whole();
  let changed = 0; for (let i = 0; i < on.length; i += 4) if (Math.abs(on[i] - off[i]) + Math.abs(on[i + 1] - off[i + 1]) + Math.abs(on[i + 2] - off[i + 2]) > 40) changed++;
  const share = changed / (on.length / 4);
  let lit = 0; for (let i = 0; i < on.length; i += 4) lit += on[i] + on[i + 1] + on[i + 2];
  check('rings show on the ground', share > 0.01, `${(share * 100).toFixed(1)}% of the view changed; mean ${(lit / on.length * 4 / 3).toFixed(0)}; buffer ${gl.drawingBufferWidth}x${gl.drawingBufferHeight}; cam ${camera.position.toArray().map((v) => v.toFixed(1))}; calm ${document.body.className}`);
  await until(() => S.labels.some((L) => L.kind === 'alt' && L.a > 0.5), 3000);
  const visAlt = alts.filter((L) => L.a > 0.5).length;
  check('ring heights are shown', visAlt > 0, `${visAlt} visible`);

  // 7. no two visible markers overlap (dots, route codes and heights alike)
  const rects = S.labels.filter((L) => L.a > 0.6).map((L) => ({ L, r: L.el.querySelector('.b').getBoundingClientRect() }));
  let over = 0;
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i].r, b = rects[j].r;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) over++;
  }
  check('no two visible markers overlap', over === 0, `${over} overlapping of ${rects.length}`);
  // and no marker name runs off the screen, even a chosen route's long name near an edge
  const offNames = S.labels.filter((L) => L.a > 0.6 && L.el.querySelector('.n')).map((L) => L.el.querySelector('.n'))
    .filter((n) => +getComputedStyle(n).opacity > 0.5).map((n) => n.getBoundingClientRect()).filter((r) => r.left < 0 || r.right > W());
  check('no marker name runs off the screen', offNames.length === 0, `${offNames.length} names cut off`);

  // 8. off again: everything fades away and stops drawing
  cheap(true); setOn('lAlt', false); setOn('lTrails', false);
  await until(() => T.group.children.every((m) => !m.visible) && lm.value === 0); cheap(false);
  check('switched off, routes stop drawing', T.group.children.every((m) => !m.visible));
  check('switched off, rings are gone', lm.value === 0);
  for (const id of ['lClouds', 'lRain', 'lHigh', 'lWind']) setOn(id, true);
  return out;
};
