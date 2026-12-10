// In-page trackpad and mouse wheel checks for any engine (WebKit through WebDriver, or Chromium).
// Scrolls are synthetic wheel events sent to the map at a real pace. A Mac trackpad's two-finger slide
// is a quick stream of small steps that starts gently; a mouse wheel moves in notches (multiples of
// 4.000244 px on a Mac, 100 px in Chrome on Windows, lines in Firefox), far apart in time. A Mac
// mouse notch is a gentle step (as before this change), so its checks ask for less zoom.
// Returns [[name, ok, detail], ...].
window.__trackpadChecks = async () => {
  const S = window.__mwm, { camera, controls, renderer } = S.view, el = document.getElementById('gl');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const real = renderer.render;
  renderer.render = (s, c) => c.updateMatrixWorld(); // cheap frames: software WebGL is far too slow to time input
  const out = [], check = (n, ok, d) => out.push([n, !!ok, d]);
  const C = [innerWidth / 2, innerHeight / 2];
  const wrap = (a) => ((a + 540) % 360) - 180;
  const state = () => {
    const T = controls.target, P = camera.position, o = P.clone().sub(T), r = o.length();
    return { dist: r, az: Math.atan2(o.x, o.z) * 180 / Math.PI, pol: Math.acos(o.y / r) * 180 / Math.PI, tx: T.x, tz: T.z };
  };
  const reset = async () => { await sleep(500); S.rig.cancel(); controls.target.set(0, 0.5, 0); camera.position.set(0, 18, 22); controls.update(); camera.updateMatrixWorld(); await sleep(60); };
  const wheel = (dx, dy, o = {}) => el.dispatchEvent(new WheelEvent('wheel', { deltaX: dx, deltaY: dy, deltaMode: o.mode || 0, ctrlKey: !!o.ctrl,
    buttons: o.buttons || 0, clientX: C[0], clientY: C[1], bubbles: true, cancelable: true, composed: true }));
  // one two-finger slide: eases in, travels, eases out, every 12 ms; (ux, uy) is its direction
  const slide = async (ux, uy, px = 160) => {
    const shape = [0.5, 1.5, 3, 5, 7, 8, 9, 9, 9, 9, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0.5];
    const k = px / shape.reduce((a, b) => a + b, 0);
    for (const v of shape) { wheel(ux * v * k, uy * v * k); await sleep(12); }
    await sleep(150);
  };
  const delta = (a, b) => ({ az: wrap(b.az - a.az), pol: b.pol - a.pol, zoom: a.dist / b.dist, moved: Math.hypot(b.tx - a.tx, b.tz - a.tz) });
  const fmt = (d) => `turn ${d.az.toFixed(1)}°, tilt ${d.pol.toFixed(1)}°, zoom x${d.zoom.toFixed(3)}, centre moved ${d.moved.toFixed(3)} km`;
  const still = (d, what) => (what !== 'az' ? Math.abs(d.az) < 0.05 : true) && (what !== 'pol' ? Math.abs(d.pol) < 0.05 : true)
    && (what !== 'zoom' ? Math.abs(d.zoom - 1) < 0.002 : true) && d.moved < 0.01;
  try {
    // trackpad: fingers act as on a touch screen
    await reset(); let a = state(); await slide(0, 1); let d = delta(a, state()); // natural scrolling: fingers up, deltaY > 0
    check('trackpad: two fingers up tilt the view toward the horizon', d.pol > 15 && still(d, 'pol'), fmt(d));
    await reset(); camera.position.set(0, 10, 25); camera.updateMatrixWorld(); a = state(); await slide(0, -1); d = delta(a, state());
    check('trackpad: two fingers down look back down on the map', d.pol < -15 && still(d, 'pol'), fmt(d));
    await reset(); a = state(); await slide(1, 0); d = delta(a, state());
    check('trackpad: a sideways slide spins the map', Math.abs(d.az) > 15 && still(d, 'az'), fmt(d));
    await reset(); a = state(); await slide(0.75, 0.66); d = delta(a, state());
    check('trackpad: a diagonal slide spins and tilts at once, without zooming', Math.abs(d.az) > 10 && d.pol > 8 && Math.abs(d.zoom - 1) < 0.002, fmt(d));
    await reset(); a = state(); await slide(0.06, 1); d = delta(a, state());
    check('trackpad: a nearly straight slide (6% sideways) keeps the heading', Math.abs(d.az) < 0.05 && d.pol > 15, fmt(d));
    // a slide whose first step looks like a wheel notch: told apart by the quick step that follows
    await reset(); a = state(); for (let i = 0; i < 16; i++) { wheel(0, 8); await sleep(10); } await sleep(150); d = delta(a, state());
    check('trackpad: a slide that starts with an even step still tilts', d.pol > 15 && still(d, 'pol'), fmt(d));
    // the pinch: ctrl + wheel, applied in full
    await reset(); a = state(); for (let i = 0; i < 10; i++) { wheel(0, -10, { ctrl: true }); await sleep(12); } await sleep(100); d = delta(a, state());
    check('trackpad: pinch zooms with the fingers (e×), no tilt', Math.abs(d.zoom - Math.E) < 0.03 && Math.abs(d.pol) < 0.05 && Math.abs(d.az) < 0.05, fmt(d));
    // scroll while the right button turns the view: zooms, so turn, tilt and zoom run together
    await reset(); a = state(); for (let i = 0; i < 12; i++) { wheel(0, -6, { buttons: 2 }); await sleep(12); } await sleep(900); d = delta(a, state());
    check('trackpad: scrolling during a right-drag zooms', d.zoom > 1.06 && Math.abs(d.pol) < 0.05, fmt(d));
    // mouse wheels keep zooming
    const notches = async (v, n, o) => { for (let i = 0; i < n; i++) { wheel(0, v, o); await sleep(120); } await sleep(1200); };
    await reset(); a = state(); await notches(-4.000244140625 * 3, 4); d = delta(a, state());
    check('mouse (Mac): the wheel zooms in, no tilt', d.zoom > 1.04 && Math.abs(d.pol) < 0.05 && Math.abs(d.az) < 0.05, fmt(d));
    await reset(); a = state(); await notches(4.000244140625 * 2, 4); d = delta(a, state());
    check('mouse (Mac): the wheel zooms out', d.zoom < 0.97 && Math.abs(d.pol) < 0.05, fmt(d));
    await reset(); a = state(); await notches(-100, 3); d = delta(a, state());
    check('mouse (Windows): the wheel zooms in', d.zoom > 1.2 && Math.abs(d.pol) < 0.05, fmt(d));
    await reset(); a = state(); await notches(-80, 3); d = delta(a, state());
    check('mouse (Windows at 125%): an uneven notch still zooms', d.zoom > 1.2 && Math.abs(d.pol) < 0.05, fmt(d));
    await reset(); a = state(); await notches(-3, 3, { mode: 1 }); d = delta(a, state());
    check('mouse (Firefox, lines): the wheel zooms in', d.zoom > 1.2 && Math.abs(d.pol) < 0.05, fmt(d));
    // the same visitor switching devices: each burst is judged afresh
    await reset(); await slide(0, 1); await sleep(450); a = state(); await notches(-4.000244140625 * 3, 3); d = delta(a, state());
    check('a mouse wheel right after a trackpad slide zooms', d.zoom > 1.03 && Math.abs(d.pol) < 0.05, fmt(d));
    await reset(); await notches(-100, 2); await sleep(450); a = state(); await slide(0, 1); d = delta(a, state());
    check('a trackpad slide right after a mouse wheel tilts', d.pol > 15 && Math.abs(d.zoom - 1) < 0.002, fmt(d));
    // tilt stays within its limits
    await reset(); for (let i = 0; i < 6; i++) await slide(0, 1, 300); a = state();
    check('trackpad: tilting stops at the horizon limit', a.pol <= 88.6 + 0.01, `tilt ${a.pol.toFixed(2)}°`);
    await reset(); for (let i = 0; i < 6; i++) await slide(0, -1, 300); a = state();
    check('trackpad: tilting stops just short of straight down', a.pol >= 6.8, `tilt ${a.pol.toFixed(2)}°`);
  } finally {
    renderer.render = real;
    await reset();
  }
  return out;
};
