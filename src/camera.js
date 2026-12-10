// Camera feel: everything eases. Wheel / trackpad zoom glides toward the point under the cursor,
// rotation coasts to a stop, programmatic moves follow a smooth arc, and the camera can never
// end up inside the terrain or lost far out at sea.
import { HALF_X, HALF_Z, VEX } from './config.js';

const clamp = (x, a, b) => Math.min(Math.max(x, a), b);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createCameraRig(THREE, view, terrain) {
  const { camera, controls, renderer } = view;
  const el = renderer.domElement;
  controls.enableDamping = true;
  controls.dampingFactor = 0.055;   // longer, softer coast
  controls.rotateSpeed = 0.55;
  controls.panSpeed = 0.75;
  controls.zoomSpeed = 0.6;         // pinch zoom (touch) stays with OrbitControls
  controls.minDistance = 2.2;
  controls.maxDistance = 190;
  controls.maxPolarAngle = Math.PI * 0.492;
  controls.minPolarAngle = 0.12;    // never perfectly top-down: avoids the gimbal flip
  // Mouse / trackpad, as in Google Maps: press and drag moves the map (handled below, like a finger),
  // right-drag (two-finger click on a trackpad) or ctrl/⌘/shift + drag turns and tilts the view.
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };

  const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3();
  // --- eased wheel zoom about the point under the cursor
  let zoomVel = 0;                               // log-distance per second
  let fly = null;
  const anchor = new THREE.Vector3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.6);
  function pickAnchor(ev) {
    const r = el.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    ground.constant = -controls.target.y; // the same ground the fingers grab, so the point stays put
    const hit = ray.ray.intersectPlane(ground, anchor);
    ground.constant = -0.6;
    // looking at the sky, or a point absurdly far away: zoom about the orbit centre instead
    if (!hit || anchor.distanceTo(camera.position) > 400) anchor.copy(controls.target);
  }
  // --- laptop trackpad: the fingers act as if they touched the map, as on a phone
  //   pinch                 zoom about the point between the fingers, following them exactly
  //                         (Chrome, Edge, Firefox send it as ctrl + wheel; Safari as gesture events)
  //   twist (Safari)        spin the map about that point
  //   two-finger slide      up tilts toward the horizon, down looks back down on the map (as a
  //                         two-finger slide does on a phone); sideways spins the map (Chrome has
  //                         no twist), and a diagonal slide does both at once
  // --- mouse wheel: scrolling zooms about the cursor, as before. Scrolling while right-dragging zooms
  //   too (from either device), so turn, tilt and zoom can run together.
  // Browsers do not say which device a scroll came from, so each burst of scrolling is classified
  // from what it looks like (the approach Mapbox uses): a wheel moves in whole notches (lines in
  // Firefox, multiples of 4.000244 px on a Mac, 100 or 120 px on Windows) along one axis, a
  // trackpad sends a quick stream of small steps, often sideways and up or down at once. A burst that cannot be told at once waits
  // up to 40 ms for its next step, then plays back.
  // A small sideways part of a mostly vertical slide (or the reverse) is ignored, so straight slides do not wobble.
  let pinchLog = 0, spinPend = 0, tiltPend = 0, safari = null;
  const MAC_NOTCH = 4.000244140625, BURST_GAP = 400;
  let wheelKind = null, wheelT = -1e9, held = null, heldTimer = 0;
  const notch = (v) => v !== 0 && (v % MAC_NOTCH === 0 || (Math.abs(v) >= 50 && (v % 100 === 0 || v % 120 === 0)));
  function kindOf(e) {
    if (e.mode !== 0) return 'wheel';            // Firefox: whole lines for a wheel, pixels for a trackpad
    if (e.dx && e.dy) return 'pad';              // a wheel moves along one axis only
    const v = e.dx || e.dy;
    if (!v) return null;
    if (notch(v)) return 'wheel';
    if (Math.abs(v) < 4) return 'pad';           // finer than any wheel notch
    return null;
  }
  function applyWheel(kind, e) {
    turnTo = null;
    const { dx, dy } = e, ax = Math.abs(dx), ay = Math.abs(dy);
    const zoomIt = kind === 'wheel' || e.buttons; // a held button: right-drag turning, scroll adds zoom
    if (ax >= 0.18 * ay) spinPend -= clamp(dx, -120, 120) * 0.0042; // the near map follows the fingers
    if (ay >= 0.18 * ax && ay) {
      if (zoomIt) { pickAnchor(e); zoomVel = clamp(zoomVel + clamp(dy, -240, 240) * 0.0105, -9, 9); }
      else tiltPend += clamp(dy, -120, 120) * 0.0045; // fingers up: look further toward the horizon
    }
  }
  function flushHeld(kind) {
    clearTimeout(heldTimer);
    const h = held; held = null;
    if (!h) return;
    wheelKind = kind;
    if (!fly && !safari) applyWheel(kind, h);
  }
  // On window, so a cursor resting on a map marker still zooms and spins the map.
  window.addEventListener('wheel', (ev) => {
    if (!onMap(ev)) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (fly || safari) return; // Safari also sends a few ctrl+wheel events during its own pinch
    turnTo = null;
    const unit = ev.deltaMode === 1 ? 32 : ev.deltaMode === 2 ? 400 : 1;
    const e = { dx: ev.deltaX * unit, dy: ev.deltaY * unit, mode: ev.deltaMode, clientX: ev.clientX, clientY: ev.clientY, buttons: ev.buttons };
    if (ev.ctrlKey) { // a pinch: the browser reports the change in finger spread as -100·ln(scale)
      if (!pinchLog) pickAnchor(ev);
      zoomVel = 0;
      pinchLog += clamp(e.dy, -60, 60) / 100;
      return;
    }
    const now = ev.timeStamp, gap = now - wheelT; wheelT = now;
    if (held) { // the step after an unclear first one: a quick, small follow-up is a trackpad
      const v = held.dx || held.dy;
      flushHeld(kindOf(e) || (Math.abs(gap * v) < 200 ? 'pad' : 'wheel'));
    } else if (gap > BURST_GAP) wheelKind = null; // a new burst: look again
    if (!wheelKind) {
      const k = kindOf(e);
      if (!k) { held = e; heldTimer = setTimeout(() => flushHeld('wheel'), 40); return; }
      wheelKind = k;
    }
    applyWheel(wheelKind, e);
  }, { passive: false, capture: true });
  // Safari on a Mac: pinch and twist arrive together as gesture events (scale, rotation in degrees).
  // On iPhone / iPad the same events come from the touch screen, which the touch code handles.
  const SAFARI_SPIN_START = 5; // degrees of twist before the map turns, so a pinch does not wobble it
  window.addEventListener('gesturestart', (ev) => {
    if (!onMap(ev)) return;
    ev.preventDefault();
    if (touches.size) return;
    fly = null; turnTo = null; zoomVel = 0; pinchLog = 0; spinVel = 0; panVel.set(0, 0, 0);
    sync();
    pickAnchor(ev);
    safari = { P0: camera.position.clone(), T0: controls.target.clone(), dist0: orbitDist(), off: null, turn: 0, t: ev.timeStamp };
  });
  window.addEventListener('gesturechange', (ev) => {
    if (!safari || touches.size) return;
    ev.preventDefault();
    const G = safari, now = ev.timeStamp;
    camera.position.copy(G.P0); controls.target.copy(G.T0);
    const sc = clamp(1 / Math.max(ev.scale || 1, 0.01), controls.minDistance / G.dist0, controls.maxDistance / G.dist0);
    camera.position.sub(anchor).multiplyScalar(sc).add(anchor); controls.target.sub(anchor).multiplyScalar(sc).add(anchor);
    const rot = ev.rotation || 0;
    if (G.off == null && Math.abs(rot) > SAFARI_SPIN_START) G.off = Math.sign(rot) * SAFARI_SPIN_START;
    const turn = G.off == null ? 0 : ((rot - G.off) * Math.PI) / 180;
    rotateAbout(anchor, -turn);
    spinVel = clamp(spinVel * 0.6 + ((G.turn - turn) / Math.max(now - G.t, 1)) * 400, -2.2, 2.2);
    G.turn = turn; G.t = now;
    sync();
  });
  window.addEventListener('gestureend', (ev) => {
    if (!safari) return;
    ev.preventDefault();
    if (safari && ev.timeStamp - safari.t > 70) spinVel = 0; // only coast if still turning on release
    safari = null;
  });

  // --- touch: the gestures people know from map apps
  //   one finger          drag the map (the point under the finger stays under the finger)
  //   two fingers pinch   zoom about the point between the fingers
  //   two fingers twist   spin the map around that point
  //   two fingers slide   up / down together: tilt
  //   double tap          zoom in
  // Touch pointers are handled here and never reach OrbitControls (mouse and pen still do).
  const touches = new Map();
  let gesture = null, panVel = new THREE.Vector3(), spinVel = 0, lastTap = 0, tapTimer = 0;
  // Gestures are timed from the input events' own time stamps (when the finger moved), never from when a
  // busy frame got round to handling them, so momentum and glides stay true on a slow phone.
  // A mouse keeps the clock: WebKit stamps mouse moves when it delivers them, not when they happened.
  let inputT = 0;
  const stamp = (ev, mouse) => (mouse ? performance.now() : ev.timeStamp);
  let carry = null; // a pinch or twist still in motion when the first of its two fingers lifted
  // Ground point under a screen position. Points far beyond the orbit centre are refused: near the
  // horizon a few pixels cover tens of km, and grabbing there would fling the map away.
  const groundAt = (x, y, out, planeY, reach = 600) => {
    const r = el.getBoundingClientRect();
    ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    ground.constant = -planeY;
    const hit = ray.ray.intersectPlane(ground, out);
    ground.constant = -0.6;
    return !!hit && out.distanceTo(camera.position) < reach;
  };
  const SPIN_START = 0.14; // radians of twist (8°) the map lags behind the fingers once turning
  // The turn eases in instead of starting with a kick: below 4° of twist the map holds still (a pinch
  // never wobbles it), between 4° and 12° it picks up speed smoothly, and from there on it follows the
  // fingers one to one, 8° behind them (the same overall as a hard 8° threshold, minus the jolt).
  const SPIN_K0 = 0.07, SPIN_K1 = 0.21; // (SPIN_K0 + SPIN_K1) / 2 = SPIN_START
  const spinKnee = (rot) => {
    const a = Math.abs(rot);
    if (a <= SPIN_K0) return 0;
    const w = SPIN_K1 - SPIN_K0;
    if (a >= SPIN_K1) return Math.sign(rot) * (a - SPIN_START);
    const u = (a - SPIN_K0) / w;
    return Math.sign(rot) * w * (u * u * u - 0.5 * u * u * u * u); // the integral of a smoothstep
  };
  // Before a two-finger gesture is recognised (pinch or tilt) the map waits for the fingers to move a
  // little. What they did meanwhile is then caught up gradually as the fingers move on (over about as
  // much travel again), so it is smooth at any frame rate; if they hold still it settles in time.
  const CATCH_UP_PX = 14, CATCH_UP_IDLE_MS = 100, CATCH_UP_SETTLE_MS = 220;
  // bring the camera's matrices up to date after moving it by hand (normally done at render time)
  const sync = () => { camera.lookAt(controls.target); camera.updateMatrixWorld(); };
  const orbitDist = () => camera.position.distanceTo(controls.target);
  const grabReach = () => Math.min(600, orbitDist() * 4);
  // the most the map may move for a finger movement of `px` pixels: about what it would move if
  // the touched point were at the orbit centre, with some headroom
  const stepCap = (px) => (3 * orbitDist() * px) / Math.max(el.clientHeight, 1);
  const rotateAbout = (pivot, angle) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    for (const v of [camera.position, controls.target]) {
      const dx = v.x - pivot.x, dz = v.z - pivot.z;
      v.x = pivot.x + dx * c - dz * s; v.z = pivot.z + dx * s + dz * c;
    }
  };
  const tiltBy = (d) => {
    const off = tmpA.copy(camera.position).sub(controls.target), r = off.length();
    const phi = clamp(Math.acos(clamp(off.y / r, -1, 1)) + d, controls.minPolarAngle, controls.maxPolarAngle);
    const theta = Math.atan2(off.x, off.z);
    camera.position.set(controls.target.x + r * Math.sin(phi) * Math.sin(theta), controls.target.y + r * Math.cos(phi), controls.target.z + r * Math.sin(phi) * Math.cos(theta));
  };
  const two = () => {
    const [a, b] = [...touches.values()];
    return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), a, b };
  };
  const grab = new THREE.Vector3(), cur = new THREE.Vector3();
  function startGesture() {
    panVel.set(0, 0, 0); spinVel = 0; zoomVel = 0; fly = null; turnTo = null;
    if (touches.size === 1) {
      const t = [...touches.values()][0];
      // sky or far horizon under the finger: drag as if the orbit centre had been grabbed
      sync();
      gesture = { kind: 'pan', t: inputT, t0: t.ts ?? inputT, x: t.x, y: t.y, x0: t.x, y0: t.y, onMap: t.onMap, mouse: !!t.mouse, moved: false, far: !groundAt(t.x, t.y, grab, controls.target.y, grabReach()) };
    } else if (touches.size === 2) {
      const g = two();
      sync();
      gesture = { kind: 'two', mode: null, d0: g.d, cy0: g.cy, a0: { ...g.a }, b0: { ...g.b }, lastAng: g.ang, rot: 0, turning: false, rotOff: 0, turn: 0,
        P0: camera.position.clone(), T0: controls.target.clone(), dist0: orbitDist(), t: inputT, lz: 0, zoomRate: 0 };
      if (!groundAt(g.cx, g.cy, anchor, controls.target.y, grabReach())) anchor.copy(controls.target);
    } else gesture = null;
  }
  // Fingers often land on a map marker rather than on bare map; those touches count too
  // (a tap on a marker still opens it - only drags are taken over).
  const labels = document.getElementById('labels');
  const onMap = (ev) => ev.target === el || (labels && labels.contains(ev.target));
  const isTouch = (ev) => ev.pointerType === 'touch';
  // A plain left-button press (mouse, or a click on a laptop trackpad) drags the map like one finger.
  // With ctrl / ⌘ / shift held, or with the right button, OrbitControls turns and tilts instead.
  // A press on a marker counts too: a click still opens it, a drag moves the map.
  const isMouseDrag = (ev) => ev.pointerType !== 'touch' && ev.button === 0 && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && onMap(ev);
  window.addEventListener('pointerdown', (ev) => {
    const mouse = isMouseDrag(ev);
    if (!mouse && (!isTouch(ev) || !onMap(ev))) return;
    if (mouse && touches.size) return;
    if (ev.target === el) { ev.stopImmediatePropagation(); ev.preventDefault(); }
    if (mouse) el.classList.add('dragging');
    api.onGrab?.();
    // a mouse is captured only once it drags (see below), so a plain click still reaches a marker
    if (!mouse) try { el.setPointerCapture(ev.pointerId); } catch { /* synthetic events */ }
    inputT = stamp(ev, mouse); carry = null;
    touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, onMap: ev.target === el, ts: ev.timeStamp, mouse });
    clearTimeout(tapTimer);
    if (touches.size > 1) lastTap = 0; // two fingers down is never a tap
    if (touches.size === 1 && !mouse) {
      const now = ev.timeStamp; // when the finger touched, not when a slow frame let us see it
      if (now - lastTap < 300) { pickAnchor(ev); zoomVel = -5.5; lastTap = 0; } else lastTap = now;
    }
    startGesture();
  }, { capture: true });
  window.addEventListener('pointermove', (ev) => {
    if (!touches.has(ev.pointerId)) return;
    ev.stopImmediatePropagation();
    const t = touches.get(ev.pointerId);
    t.x = ev.clientX; t.y = ev.clientY;
    if (!gesture) return;
    const now = inputT = stamp(ev, t.mouse);
    if (gesture.kind === 'pan') {
      const px = Math.hypot(t.x - gesture.x, t.y - gesture.y);
      // a drag, not a tap (a mouse is steady, so it starts at once and the map never jumps)
      if (!gesture.moved && Math.hypot(t.x - gesture.x0, t.y - gesture.y0) > (gesture.mouse ? 2 : 8)) {
        gesture.moved = true; lastTap = 0;
        if (gesture.mouse) try { el.setPointerCapture(ev.pointerId); } catch { /* synthetic events */ } // keep the drag if the cursor leaves the window
      }
      if (!gesture.moved) return;
      let dx, dz;
      sync(); // an earlier event in this frame may have moved the camera already
      if (!gesture.far && groundAt(t.x, t.y, cur, controls.target.y, 1e9)) { dx = grab.x - cur.x; dz = grab.z - cur.z; }
      else { // screen-space drag, scaled by the distance to the orbit centre
        const k = (1.6 * orbitDist()) / Math.max(el.clientHeight, 1), mx = t.x - gesture.x, my = t.y - gesture.y;
        const az = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
        dx = -(mx * Math.cos(az) + my * Math.sin(az)) * k; dz = -(-mx * Math.sin(az) + my * Math.cos(az)) * k;
      }
      const m = Math.hypot(dx, dz), cap = stepCap(px);
      const capped = m > cap;
      if (capped) { dx *= cap / m; dz *= cap / m; }
      gesture.x = t.x; gesture.y = t.y;
      camera.position.x += dx; camera.position.z += dz; controls.target.x += dx; controls.target.z += dz;
      if (capped && !gesture.far) { camera.updateMatrixWorld(); groundAt(t.x, t.y, grab, controls.target.y, 1e9); } // re-grab what is under the finger now
      const dt = Math.max(now - gesture.t, 1); gesture.t = now;
      panVel.set(panVel.x * 0.6 + (dx / dt) * 400, 0, panVel.z * 0.6 + (dz / dt) * 400); // km per second, smoothed
      const vmax = orbitDist() * 2.2, v = panVel.length();
      if (v > vmax) panVel.multiplyScalar(vmax / v);
    } else if (gesture.kind === 'two' && touches.size === 2) {
      // Everything is worked out from where the fingers started, not added up event by event: on a
      // phone each finger reports on its own and frames can be slow, and summing small steps drifts.
      const g = two(), G = gesture;
      let da = g.ang - G.lastAng; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      G.rot += da; G.lastAng = g.ang; // unwrapped twist since the start, radians
      if (!G.mode) { // what is this gesture? decided once, early, and nothing done so far is lost
        const ay = g.a.y - G.a0.y, by = g.b.y - G.b0.y, ax = g.a.x - G.a0.x, bx = g.b.x - G.b0.x;
        const ma = Math.hypot(ax, ay), mb = Math.hypot(bx, by);
        if (Math.min(ma, mb) < 10 && Math.max(ma, mb) < 24) return;
        // Tilt only when both fingers slide up or down together by about the same amount, without
        // turning or spreading. A hand turning about the wrist also sweeps both fingers the same
        // way, but by different amounts and with the line between them turning: that is a spin.
        const parallel = ay * by > 0 && Math.abs(ay) > 1.4 * Math.abs(ax) && Math.abs(by) > 1.4 * Math.abs(bx)
          && Math.min(ma, mb) >= 10 && Math.min(ma, mb) / Math.max(ma, mb) > 0.6;
        G.mode = parallel && Math.abs(g.d - G.d0) < 0.12 * G.d0 && Math.abs(G.rot) < 0.07 ? 'tilt' : 'pinch';
        G.catchUp = 0; G.travel = 0; G.prevA = { ...g.a }; G.prevB = { ...g.b };
      }
      if (G.catchUp != null) { // finger travel since the gesture was recognised drives the catch-up
        G.travel += (Math.hypot(g.a.x - G.prevA.x, g.a.y - G.prevA.y) + Math.hypot(g.b.x - G.prevB.x, g.b.y - G.prevB.y)) / 2;
        G.prevA = { ...g.a }; G.prevB = { ...g.b }; G.lastMove = performance.now();
      }
      camera.position.copy(G.P0); controls.target.copy(G.T0);
      if (G.mode === 'tilt') {
        // A tilt keeps going, and a spread or a twist joins in: tilt, zoom and spin all at once, about
        // the point between the fingers. Each joins only once clearly meant, so a plain slide stays a tilt.
        tiltBy(-(g.cy - G.cy0) * 0.0065);
        const ln = Math.log(Math.max(g.d, 1) / G.d0);
        if (G.zoomOff == null && Math.abs(ln) > 0.1) G.zoomOff = Math.sign(ln) * 0.1;
        if (G.zoomOff != null) {
          const sc = clamp(Math.exp(-(ln - G.zoomOff)), controls.minDistance / G.dist0, controls.maxDistance / G.dist0);
          camera.position.sub(anchor).multiplyScalar(sc).add(anchor); controls.target.sub(anchor).multiplyScalar(sc).add(anchor);
        }
        rotateAbout(anchor, -spinKnee(G.rot));
      } else {
        // zoom about the point between the fingers
        const sc = clamp(G.d0 / Math.max(g.d, 1), controls.minDistance / G.dist0, controls.maxDistance / G.dist0);
        const lz = Math.log(sc);
        G.zoomRate = G.zoomRate * 0.6 + ((lz - G.lz) / Math.max(now - G.t, 1)) * 400; G.lz = lz; // log-distance per second, smoothed
        camera.position.sub(anchor).multiplyScalar(sc).add(anchor); controls.target.sub(anchor).multiplyScalar(sc).add(anchor);
        // turn, once the twist is clearly meant (so a plain pinch does not wobble the map)
        const turn = spinKnee(G.rot);
        rotateAbout(anchor, -turn); // the camera turns the other way so the map follows the fingers
        const dt = Math.max(now - G.t, 1);
        spinVel = clamp(spinVel * 0.6 + ((G.turn - turn) / dt) * 400, -2.2, 2.2); // rad/s, smoothed
        G.turn = turn;
        // and keep the grabbed point under the fingers as they move
        sync();
        if (groundAt(g.cx, g.cy, cur, anchor.y, 1e9)) {
          const dx = anchor.x - cur.x, dz = anchor.z - cur.z;
          camera.position.x += dx; camera.position.z += dz; controls.target.x += dx; controls.target.z += dz;
        }
      }
      if (G.catchUp != null) { // the pose the fingers ask for, reached over CATCH_UP_MS (see catchUp)
        (G.goalP ||= new THREE.Vector3()).copy(camera.position); (G.goalT ||= new THREE.Vector3()).copy(controls.target);
        catchUp(G);
      }
      sync();
      G.t = now; lastTap = 0;
    }
  }, { capture: true });
  // blend from where the map was when the gesture was recognised toward where the fingers ask it to be;
  // run on every move and every frame until done, so it also settles while the fingers hold still
  function catchUp(G) {
    const idle = performance.now() - G.lastMove;
    const k = Math.min(1, Math.max(G.catchUp, G.travel / CATCH_UP_PX, idle > CATCH_UP_IDLE_MS ? (idle - CATCH_UP_IDLE_MS) / CATCH_UP_SETTLE_MS : 0));
    G.catchUp = k; // never goes back
    const w = k * k * (3 - 2 * k);
    camera.position.lerpVectors(G.P0, G.goalP, w); controls.target.lerpVectors(G.T0, G.goalT, w);
    if (k >= 1) G.catchUp = null;
  }
  const end = (ev) => {
    if (!touches.has(ev.pointerId)) return;
    if (touches.get(ev.pointerId).mouse) el.classList.remove('dragging');
    ev.stopImmediatePropagation();
    inputT = stamp(ev, touches.get(ev.pointerId).mouse);
    touches.delete(ev.pointerId);
    const was = gesture;
    if (was?.mouse && was.moved && !was.onMap) { // a drag that began on a marker must not also open it
      const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
      window.addEventListener('click', eat, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', eat, { capture: true }), 0);
    }
    // a quick, still, single tap on bare map (not the first half of a double tap)
    if (!touches.size && was?.kind === 'pan' && !was.mouse && !was.moved && was.onMap && ev.timeStamp - was.t0 < 350 && lastTap) {
      { const at = { clientX: ev.clientX, clientY: ev.clientY }; tapTimer = setTimeout(() => api.onTap?.(at), 310); }
    }
    // a still mouse click on the map (a drag is not a click)
    if (!touches.size && was?.kind === 'pan' && was.mouse && !was.moved && was.onMap) api.onClick?.({ clientX: ev.clientX, clientY: ev.clientY });
    if (touches.size) {
      // Two fingers rarely lift at the same instant. Keep a pinch or twist's motion for a moment: if the
      // other finger follows without dragging, the map carries on gently, as in Maps.
      const moving = was?.kind === 'two' && was.mode === 'pinch' && ev.timeStamp - was.t < 80;
      const keep = moving ? { spin: spinVel, zoom: was.zoomRate, t: ev.timeStamp } : null;
      startGesture(); carry = keep;
      return;
    }
    // momentum: only if the finger was still moving when it lifted
    if (was?.kind === 'pan' && inputT - was.t > 70) panVel.set(0, 0, 0);
    if (was?.kind !== 'pan') panVel.set(0, 0, 0);
    if (was?.kind !== 'two' || was.mode !== 'pinch' || ev.timeStamp - (was.t || 0) > 70) spinVel = 0;
    if (carry && was?.kind === 'pan' && !was.moved && ev.timeStamp - carry.t < 250) {
      spinVel = clamp(carry.spin, -1.2, 1.2);    // at most about 16° of coast
      zoomVel = clamp(carry.zoom * 0.45, -2, 2); // at most about 1.3x more zoom
      panVel.set(0, 0, 0);
    }
    carry = null;
    gesture = null;
  };
  window.addEventListener('pointerup', end, { capture: true });
  window.addEventListener('pointercancel', end, { capture: true });

  // --- programmatic moves
  function flyTo(toTarget, toPos, ms = 1500) {
    turnTo = null;
    fly = { t: 0, ms, fromT: controls.target.clone(), toT: toTarget.clone(), fromP: camera.position.clone(), toP: toPos.clone() };
    zoomVel = 0;
  }
  // Keep the current viewing direction, look at a map point from `dist` km away.
  function lookAt(wx, wz, dist, ms) {
    const y = Math.max(terrain.heightAt(wx, wz), 0) * VEX;
    const t = new THREE.Vector3(wx, y, wz);
    const off = camera.position.clone().sub(controls.target).setLength(dist);
    off.y = Math.max(off.y, dist * 0.38);
    flyTo(t, t.clone().add(off), ms);
  }
  const cancel = () => { fly = null; turnTo = null; carry = null; spinVel = 0; zoomVel = 0; panVel.set(0, 0, 0); }; // stop every motion
  // --- compass: which way the view faces (0 = north up, degrees clockwise), and a gentle turn back to north
  let turnTo = null;
  const heading = () => {
    const h = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) * 180 / Math.PI;
    return (h + 360) % 360;
  };
  function faceNorth(ms = 1100) {
    let h = heading(); if (h > 180) h -= 360;
    if (Math.abs(h) < 0.05) return;
    fly = null; spinVel = 0; panVel.set(0, 0, 0);
    turnTo = { from: h * Math.PI / 180, t: 0, ms: ms * Math.min(1, 0.45 + Math.abs(h) / 180), done: 0 };
  }
  el.addEventListener('pointerdown', cancel);

  function keepSane() {
    const t = controls.target, p = camera.position;
    // orbit centre stays over the map and close to the surface
    const tx = clamp(t.x, -HALF_X * 1.05, HALF_X * 1.05), tz = clamp(t.z, -HALF_Z * 1.05, HALF_Z * 1.05);
    if (tx !== t.x || tz !== t.z) { p.x += tx - t.x; p.z += tz - t.z; t.x = tx; t.z = tz; }
    t.y = clamp(t.y, 0, 4.5);
    // never inside or skimming through the terrain: keep a little air under the camera
    const floor = Math.max(terrain.heightAt(p.x, p.z), 0) * VEX + 0.35;
    if (p.y < floor) p.y += (floor - p.y) * 0.5 + 0.002;
  }

  function update(dtMs) {
    const dt = Math.min(dtMs, 50) / 1000;
    if (gesture?.kind === 'two' && gesture.catchUp != null && gesture.goalP) { catchUp(gesture); sync(); }
    if (fly) {
      fly.t = Math.min(1, fly.t + Math.min(dtMs, 250) / fly.ms); // wall-clock: a slow frame must not stretch the move
      const k = easeInOut(fly.t);
      controls.target.lerpVectors(fly.fromT, fly.toT, k);
      camera.position.lerpVectors(fly.fromP, fly.toP, k);
      // rise a little mid-way on long moves so the path arcs over the island instead of through it
      const lift = Math.sin(Math.PI * k) * Math.min(fly.fromP.distanceTo(fly.toP) * 0.08, 6);
      camera.position.y += lift;
      if (fly.t >= 1) fly = null;
    } else if (!gesture && !safari && (panVel.lengthSq() > 1e-5 || Math.abs(spinVel) > 1e-4)) {
      // coast after a flick
      camera.position.x += panVel.x * dt; camera.position.z += panVel.z * dt; controls.target.x += panVel.x * dt; controls.target.z += panVel.z * dt;
      if (spinVel) rotateAbout(anchor, spinVel * dt);
      const k = Math.exp(-dt * 4.2); panVel.multiplyScalar(k); spinVel *= k;
    }
    if (turnTo) { // turn about the orbit centre: same place, same distance, same tilt
      turnTo.t = Math.min(1, turnTo.t + Math.min(dtMs, 250) / turnTo.ms);
      const want = turnTo.from * easeInOut(turnTo.t);
      rotateAbout(controls.target, want - turnTo.done); // positive angle lowers the heading
      turnTo.done = want;
      if (turnTo.t >= 1) turnTo = null;
    }
    if (pinchLog && !fly) { // trackpad pinch: applied in full, so the map stays with the fingers
      const dist = camera.position.distanceTo(controls.target);
      const s = clamp(Math.exp(pinchLog), controls.minDistance / dist, controls.maxDistance / dist);
      camera.position.sub(anchor).multiplyScalar(s).add(anchor); controls.target.sub(anchor).multiplyScalar(s).add(anchor);
      pinchLog = 0;
    }
    if (spinPend && !fly) { rotateAbout(controls.target, spinPend); spinPend = 0; } // macOS adds its own coasting
    if (tiltPend && !fly) { tiltBy(tiltPend); tiltPend = 0; }
    if (!fly && Math.abs(zoomVel) > 0.002) {
      const dist = camera.position.distanceTo(controls.target);
      let s = Math.exp(zoomVel * dt);
      s = clamp(s, controls.minDistance / dist, controls.maxDistance / dist);
      tmpA.copy(camera.position).sub(anchor).multiplyScalar(s).add(anchor);
      tmpB.copy(controls.target).sub(anchor).multiplyScalar(s).add(anchor);
      camera.position.copy(tmpA); controls.target.copy(tmpB);
      zoomVel *= Math.exp(-dt * 7.5); // glide to rest
    }
    keepSane();
    controls.update();
    // depth precision follows the view: tight near plane up close, generous when far out
    const dist = camera.position.distanceTo(controls.target);
    const near = clamp(dist * 0.02, 0.08, 4), far = Math.max(1500, dist * 14);
    if (Math.abs(near - camera.near) > camera.near * 0.15 || Math.abs(far - camera.far) > camera.far * 0.15) { camera.near = near; camera.far = far; camera.updateProjectionMatrix(); }
  }

  // Opening move: drift in from a wider, higher view.
  function intro() {
    const toP = camera.position.clone(), toT = controls.target.clone();
    const dir = toP.clone().sub(toT);
    camera.position.copy(toT).add(dir.multiplyScalar(1.7)).add(new THREE.Vector3(-18, 10, 0));
    controls.update();
    flyTo(toT, toP, 3200);
  }
  // nudge the zoom (keyboard, double click); with an event it zooms about that screen point
  function zoom(impulse, ev) {
    if (ev) pickAnchor(ev); else anchor.copy(controls.target);
    zoomVel = clamp(zoomVel + impulse, -9, 9);
  }
  const api = { update, flyTo, lookAt, intro, zoom, cancel, heading, faceNorth, onTap: null, onClick: null, onGrab: null, get busy() { return !!fly; } };
  return api;
}
