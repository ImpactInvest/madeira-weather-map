// In-page touch checks for any engine (WebKit through WebDriver, or Chromium): the glide after a pinch,
// pan momentum, and that the sky is drawn. Returns [[name, ok, detail], ...].
// Fingers are synthetic pointer events (pointerType "touch") with their real creation time stamps.
window.__gestureChecks = async () => {
  const S = window.__mwm, { camera, controls, renderer } = S.view, el = document.getElementById('gl');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const real = renderer.render.bind(renderer);
  renderer.render = (s, c) => c.updateMatrixWorld(); // cheap frames: software WebGL is far too slow to time gestures
  const out = [], check = (n, ok, d) => out.push([n, !!ok, d]);
  const C = [innerWidth / 2, innerHeight / 2];
  const state = () => {
    const T = controls.target, P = camera.position, o = P.clone().sub(T), r = o.length();
    const v = new P.constructor(0, 0, 0.5).unproject(camera).sub(P).normalize(), t = (T.y - P.y) / v.y;
    return { dist: r, az: Math.atan2(o.x, o.z) * 180 / Math.PI, tx: T.x, tz: T.z, gx: P.x + v.x * t, gz: P.z + v.z * t };
  };
  const reset = () => { S.rig.cancel(); controls.target.set(0, 0.5, 0); camera.position.set(0, 22, 22); controls.update(); camera.updateMatrixWorld(); };
  const fire = (type, id, x, y) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1,
    clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
  // a spread from 100 px to 260 px, then the fingers lift: `hold` ms still before lifting, and
  // optionally the remaining finger drags on before it lifts
  const pinch = async (hold, dragOn) => {
    reset(); await sleep(200);
    fire('pointerdown', 1, C[0] - 50, C[1]); fire('pointerdown', 2, C[0] + 50, C[1]);
    for (let s = 1; s <= 10; s++) { fire('pointermove', 1, C[0] - 50 - 8 * s, C[1]); fire('pointermove', 2, C[0] + 50 + 8 * s, C[1]); await sleep(16); }
    if (hold) await sleep(hold);
    fire('pointerup', 2, C[0] + 130, C[1]);
    if (dragOn) { for (let s = 1; s <= 3; s++) { fire('pointermove', 1, C[0] - 130 + 12 * s, C[1]); await sleep(16); } await sleep(100); }
    else await sleep(40);
    fire('pointerup', 1, dragOn ? C[0] - 94 : C[0] - 130, C[1]);
    const a = state(); await sleep(1000); const b = state();
    return a.dist / b.dist;
  };
  let g = await pinch(0, false);
  check('a pinch still moving when the fingers lift glides on gently', g > 1.03 && g < 1.45, `extra zoom x${g.toFixed(3)}`);
  g = await pinch(250, false);
  check('a pinch that had stopped does not glide', Math.abs(g - 1) < 0.005, `extra zoom x${g.toFixed(3)}`);
  g = await pinch(0, true);
  check('dragging on with the other finger does not glide', Math.abs(g - 1) < 0.005, `extra zoom x${g.toFixed(3)}`);
  // one finger: a flick coasts, a drag that rests before lifting stops dead, and the ground follows the finger
  const drag = async (rest) => {
    reset(); await sleep(200);
    const x0 = C[0] - 60, y0 = C[1] + 60; fire('pointerdown', 1, x0, y0);
    for (let s = 1; s <= 8; s++) { fire('pointermove', 1, x0 + 15 * s, y0 - 15 * s); await sleep(16); }
    if (rest) await sleep(rest);
    fire('pointerup', 1, x0 + 120, y0 - 120);
    const a = state(); await sleep(800); const b = state();
    return Math.hypot(b.tx - a.tx, b.tz - a.tz);
  };
  let m = await drag(0);
  check('a flick coasts on after the finger lifts', m > 0.3, `coast ${m.toFixed(2)} km`);
  m = await drag(150);
  check('a drag that rests before lifting stops dead', m < 0.01, `coast ${m.toFixed(3)} km`);
  // a twist coasts gently, never far
  reset(); await sleep(200); let s0 = state();
  const tw = (t) => { const a = t * Math.PI / 2; return [[C[0] - 80 * Math.cos(a), C[1] - 80 * Math.sin(a)], [C[0] + 80 * Math.cos(a), C[1] + 80 * Math.sin(a)]]; };
  fire('pointerdown', 1, ...tw(0)[0]); fire('pointerdown', 2, ...tw(0)[1]);
  for (let s = 1; s <= 24; s++) { const p = tw(s / 24); fire('pointermove', 1, ...p[0]); fire('pointermove', 2, ...p[1]); await sleep(16); }
  const p1 = tw(1); fire('pointerup', 2, ...p1[1]); await sleep(30); fire('pointerup', 1, ...p1[0]);
  let s1 = state(); await sleep(1500); const s2 = state();
  const wrap = (a) => ((a + 540) % 360) - 180;
  check('a twist turns the map', Math.abs(wrap(s1.az - s0.az)) > 60, `turned ${wrap(s1.az - s0.az).toFixed(1)} deg`);
  check('a twist coasts gently (under 25 deg)', Math.abs(wrap(s2.az - s1.az)) < 25, `coast ${wrap(s2.az - s1.az).toFixed(1)} deg`);
  // the real renderer: the sky is drawn (not black), also right after the window changes size
  renderer.render = real; reset();
  // the start of a slow wrist turn (with a little spread) has no jolt: every step moves the camera
  // about as much as its neighbours, never several steps' worth at once
  {
    reset(); await sleep(50);
    const at = (t) => { const a = t * Math.PI / 6, r = 80 * (1 + 0.08 * t); return [[C[0] - r * Math.cos(a), C[1] - r * Math.sin(a)], [C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)]]; };
    const pose = () => [camera.position.x, camera.position.y, camera.position.z];
    const q0 = at(0); fire('pointerdown', 1, ...q0[0]); fire('pointerdown', 2, ...q0[1]);
    let last = pose(); const moves = [], t0 = performance.now();
    for (let k = 1; k <= 60; k++) { const q = at(k / 60); fire('pointermove', 1, ...q[0]); fire('pointermove', 2, ...q[1]); await sleep(16); const n = pose(); moves.push(Math.hypot(n[0] - last[0], n[1] - last[1], n[2] - last[2])); last = n; }
    const q1 = at(1); fire('pointerup', 2, ...q1[1]); fire('pointerup', 1, ...q1[0]);
    const nz = moves.filter((m) => m > 1e-6).sort((a, b) => a - b), med = nz[Math.floor(nz.length / 2)] || 0, big = Math.max(...moves);
    check('a twist starts smoothly, no jump as the map catches up', nz.length > 20 && big <= 3 * med, `largest step ${big.toFixed(3)} km, typical ${med.toFixed(3)} km, ${((performance.now() - t0) / 60).toFixed(0)} ms a step, steps ${moves.map((m) => m.toFixed(2)).join(' ')}`);
    await sleep(1500);
  }
  const gl = renderer.getContext(), px = new Uint8Array(4);
  const sky = () => { S.view.render ? S.view.render() : real(S.view.scene, camera); gl.readPixels(Math.round(gl.drawingBufferWidth / 2), gl.drawingBufferHeight - 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return [...px]; };
  camera.position.set(0, 6, 40); controls.update(); camera.updateMatrixWorld();
  let c = sky(); check('the sky is drawn (not black)', c[0] + c[1] + c[2] > 30, `rgb ${c.slice(0, 3)}`);
  window.__sky = sky; // the runner resizes the real window and calls it again
  reset();
  return out;
};
