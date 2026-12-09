// In-page checks for where each route starts and its Google Maps link, shared by every browser runner
// (Chromium: trails.e2e.cjs; WebKit, Safari's engine: webkit/run.py). Load the app with ?demo=1, inject
// this file, then   await window.__startChecks({ tap })   ->   [[name, ok, detail], ...]
window.__startChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms = 6000) => { const t0 = performance.now(); while (!cond() && performance.now() - t0 < ms) await wait(50); return cond(); };
  const W = () => innerWidth, H = () => innerHeight;
  for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await wait(400);
  const wasOn = $('lTrails').checked; // put the routes layer back as it was at the end
  if (!wasOn) $('lTrails').click();
  await until(() => S.trails?.on, 3000);
  const T = S.trails.trails;

  // 1. every route knows where it starts, and the pin sits on that route
  const km = (a, b) => { const dy = (a.lat - b.lat) * 111.2, dx = (a.lon - b.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180); return Math.hypot(dx, dy); };
  const raw = await (await fetch('data/trails.json')).json();
  const gap = (t, st) => { // km from a start to the nearest point of its route, in the route's own lon/lat
    const r = raw.trails.find((q) => q.code === t.code && q.island === t.island);
    let best = Infinity; for (const l of r.lines) for (const [lon, lat] of l) best = Math.min(best, km(st, { lat, lon }));
    return best;
  };
  const missing = T.filter((t) => !t.start || !t.start.name || !isFinite(t.start.lat) || !isFinite(t.start.lon));
  check('every route has a named starting point', missing.length === 0, missing.map((t) => `${t.island} ${t.code}`).join(', ') || `${T.length} routes`);
  const far = T.filter((t) => t.start && !t.start.via).map((t) => [t, gap(t, t.start)]).sort((a, b) => b[1] - a[1]);
  check('every start lies on its own route (within 1.5 km, the Rabaçal routes meet at its house)', far[0][1] < 1.5,
    far.slice(0, 3).map(([t, d]) => `${t.island} ${t.code} ${d.toFixed(2)} km`).join(', '));
  const ends = T.filter((t) => t.start && !t.start.via && t.start.name !== 'Casa do Rabaçal').map((t) => [t, gap(t, t.start)]).sort((a, b) => b[1] - a[1]);
  check('a start of its own sits right on the route (within 50 m)', ends[0][1] < 0.05, `${ends[0][0].code} ${(ends[0][1] * 1000).toFixed(0)} m`);
  // the check catches a pin in the wrong place: a start moved 5 km away fails it
  const moved = { ...T[0].start, lat: T[0].start.lat + 0.045 };
  check('the start check catches a misplaced pin', gap(T[0], moved) > 1.5, `${gap(T[0], moved).toFixed(2)} km`);

  // 2. every card shows its start in one tidy row, and the link opens Google Maps directions to it
  const bad = [];
  let widest = null;
  for (const t of T) {
    const lab = S.labels.find((L) => L.kind === 'trail' && L.ref === t);
    lab.el.click(); S.rig.cancel();
    const card = $('trailCard'), row = card.querySelector('.start'), a = row?.querySelector('a.go'), where = row?.querySelector('.where');
    if (!row || !a) { bad.push(`${t.code}: no start row`); continue; }
    const u = new URL(a.href);
    if (u.origin !== 'https://www.google.com' || u.pathname !== '/maps/dir/' || u.searchParams.get('api') !== '1' || u.searchParams.get('destination') !== `${t.start.lat},${t.start.lon}`) bad.push(`${t.code}: link ${a.href}`);
    if (a.target !== '_blank' || !/noopener/.test(a.rel)) bad.push(`${t.code}: link does not open apart`);
    if (!where.textContent.includes(t.start.name)) bad.push(`${t.code}: text "${where.textContent}"`);
    const cr = card.getBoundingClientRect(), wr = where.getBoundingClientRect(), ar = a.getBoundingClientRect();
    if (wr.right > ar.left + 0.5 && Math.min(wr.bottom, ar.bottom) > Math.max(wr.top, ar.top)) bad.push(`${t.code}: text runs under the button`);
    if (ar.right > cr.right - 8 || wr.left < cr.left || ar.height < 31.5 || ar.width < 60) bad.push(`${t.code}: button ${Math.round(ar.width)}x${Math.round(ar.height)} at ${Math.round(ar.right)} of ${Math.round(cr.right)}`);
    if (cr.left < 0 || cr.right > W() || cr.top < 0 || cr.bottom > H()) bad.push(`${t.code}: card off screen ${[cr.left, cr.top, cr.right, cr.bottom].map(Math.round)}`);
    if (!widest || wr.height > widest[1]) widest = [t.code, wr.height];
  }
  check('every route card shows its start and a Directions link that fits', bad.length === 0, bad.slice(0, 4).join('; ') || `tallest start text ${widest[1]}px (${widest[0]})`);
  const off = T.filter((t) => t.start?.via).map((t) => [t, gap(t, t.start)]);
  check('a start off the route says how to reach it, and is near (within 3 km)', off.length && off.every(([, d]) => d < 3), off.map(([t, d]) => `${t.code} ${d.toFixed(2)} km`).join(', '));
  const ruivo = T.find((t) => t.code === 'PR 1.3');
  S.labels.find((L) => L.ref === ruivo).el.click(); S.rig.cancel();
  check('a start reached only on foot says how', $('trailCard').querySelector('.where').textContent.includes('on foot via PR\u00a01.2'), $('trailCard').querySelector('.where').textContent);

  // 3. a real tap on Directions reaches the link and leaves the card and the map as they were
  const pr1 = T.find((t) => t.code === 'PR 1' && t.island === 'Madeira');
  S.labels.find((L) => L.ref === pr1).el.click();
  await until(() => !S.rig.busy, 9000); await wait(500);
  const a = $('trailCard').querySelector('a.go'), r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  check('nothing covers the Directions button', document.elementFromPoint(cx, cy)?.closest('a.go') === a, document.elementFromPoint(cx, cy)?.className);
  let hits = 0; const stop = (e) => { hits++; e.preventDefault(); }; // the test stays on the page
  a.addEventListener('click', stop);
  // hold the camera still where the flight left it, so any later move is the tap's doing
  { const { camera, controls } = S.view; S.rig.cancel(); const tg = controls.target.clone(), ps = camera.position.clone();
    for (let i = 0; i < 3; i++) { controls.target.copy(tg); camera.position.copy(ps); controls.update(); await wait(300); } }
  const calm0 = document.body.classList.contains('calm');
  const still0 = S.view.camera.position.clone(); await wait(800);
  const drift = S.view.camera.position.distanceTo(still0);
  const cam0 = S.view.camera.position.clone();
  if (tap) { await tap(cx, cy); await until(() => hits > 0, 3000); await wait(500); }
  a.removeEventListener('click', stop);
  check('a tap on Directions opens the link', !tap || hits === 1, `${hits} clicks`);
  check('and leaves the route card open, the map still', S.selTrail === pr1 && !$('trailCard').hidden && S.view.camera.position.distanceTo(cam0) < 1e-3 && document.body.classList.contains('calm') === calm0, `sel ${S.selTrail?.code}, moved ${S.view.camera.position.distanceTo(cam0).toFixed(4)}, drift before ${drift.toFixed(4)}, busy ${S.rig.busy}`);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await wait(500);
  if (!wasOn) { $('lTrails').click(); await until(() => S.trails.group.children.every((m) => !m.visible), 8000); }
  return out;
};
