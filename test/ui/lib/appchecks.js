// In-page walkthrough of the app, shared by every runner (Chromium or WebKitGTK).
// window.__appChecks({ tap, touch }) -> [[name, ok, detail], ...]
// tap(x, y) is supplied by the runner (a finger on the phone, a real mouse on the laptop).
window.__appChecks = async ({ tap, touch }) => {
  const $ = (id) => document.getElementById(id), out = [], S = window.__mwm;
  const check = (name, ok, detail = '') => out.push([name, !!ok, detail]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 4000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(50); } return !!f(); };
  const open = (id) => { const e = $(id); return !e.hidden && !e.classList.contains('leaving') && getComputedStyle(e).display !== 'none'; };
  const calm = () => document.body.classList.contains('calm');
  const centre = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const press = async (id) => { await tap(...centre($(id))); await sleep(400); };
  const mapSpot = [innerWidth * 0.15, innerHeight * 0.6]; // open map, clear of every panel
  // software WebGL is slow: cheap frames, so a tap is not read as a long press
  const r = S.view.renderer, real = r.render; r.render = (s, c) => c.updateMatrixWorld();
  try {
    // a marker: the most opaque one in the middle of the screen, once the opening flight has settled
    // (a marker still gliding can slip out from under the click on a slow software-GL frame)
    await until(() => !S.rig.busy, 10000); await sleep(300);
    let mk = null;
    for (const e of document.querySelectorAll('#labels .lab')) {
      const b = e.getBoundingClientRect(), o = +getComputedStyle(e).opacity;
      if (o > 0.6 && b.width && b.top > 120 && b.bottom < innerHeight - 200 && b.left > 20 && b.right < innerWidth - 20 && (!mk || o > mk.o)) mk = { e, o };
    }
    check('a marker is visible', mk);
    { // the owner's rule: no '·' separators anywhere in the app's text (cards, hint, credits, status)
      const hasDot = () => document.body.textContent.includes('\u00b7');
      check('no dot separators in the text', !hasDot(), (document.body.textContent.match(/.{0,30}\u00b7.{0,30}/) || [''])[0]);
      S.__dotCheck = new MutationObserver(() => { if (hasDot()) S.__dotSeen = (document.body.textContent.match(/.{0,30}\u00b7.{0,30}/) || [''])[0]; });
      S.__dotCheck.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    if (mk) {
      const [x, y] = centre(mk.e.querySelector('.b') || mk.e); await tap(x, y);
      const opened = await until(() => open('camCard') || mk.e.classList.contains('picked'));
      check('tapping a marker opens it', opened, opened ? '' : `${mk.e.className} "${mk.e.textContent}" at ${Math.round(x)},${Math.round(y)}; under it: ${document.elementFromPoint(x, y)?.closest('.lab')?.textContent ?? document.elementFromPoint(x, y)?.id}`);
      if (open('camCard')) { await press('camClose'); check('the card closes', await until(() => !open('camCard'))); }
      await sleep(800);
    }
    await press('layersBtn'); check('layers open', await until(() => open('layers')));
    { // the terrain effect and observations are always on: no switch for either
      const names = [...$('layers').querySelectorAll('.sw span')].map((e) => e.textContent.trim());
      check('layers have no terrain or observations switch', !names.some((t) => /terrain|observ/i.test(t)) && !$('lOro') && !$('lObs'), names.join(', '));
    }
    await tap(...mapSpot); check('tapping the map closes the layers', await until(() => !open('layers')));
    await sleep(900); check('closing a popover by tapping the map keeps the panels', !calm());
    check('no info button next to the cloud height', !$('infoBtn') && !$('info'));
    S.__dotCheck.disconnect(); check('no dot separators in any card opened', !S.__dotSeen, S.__dotSeen || '');
    check('no data-flow button and no altitude rings', !$('pipeBtn') && !$('lAlt') && !S.labels.some((L) => L.kind === 'alt') && !('uContour' in S.view.landMat.uniforms));
    if (touch) { // on a laptop a click on the map does nothing, so a slip of the mouse never hides them
      await sleep(800);
      // bare map: not on a marker or a hiking route (a tap there opens it instead), which the map may have moved under the spot
      const onRoute = (x, y) => !!S.trails?.pick?.(x, y, S.view.camera, innerWidth, innerHeight, () => false); // counts routes behind hills too: stricter than a real tap
      const bare = [mapSpot, [innerWidth * 0.5, innerHeight * 0.55], [innerWidth * 0.8, innerHeight * 0.6], [innerWidth * 0.3, innerHeight * 0.45], [innerWidth * 0.5, innerHeight * 0.3], [innerWidth * 0.2, innerHeight * 0.3], [innerWidth * 0.8, innerHeight * 0.35]]
        .find(([x, y]) => document.elementFromPoint(x, y)?.id === 'gl' && !S.labels.some((L) => L.on && Math.hypot(L.x - x, L.y - y) < 30) && !onRoute(x, y)) || mapSpot;
      const hit = document.elementFromPoint(...bare);
      await tap(...bare); check('tapping the map hides the panels', await until(calm), calm() ? '' : `tapped ${bare.map(Math.round)} on ${hit?.id || hit?.className}`);
      await sleep(800);
      await tap(...bare); check('tapping again shows them', await until(() => !calm()));
    }
    // timeline: no two visible labels touch
    const ls = [...document.querySelectorAll('#trackLabels span:not(.nowtick)')].filter((e) => +getComputedStyle(e).opacity > 0.05).map((e) => e.getBoundingClientRect());
    const hit = ls.some((a, i) => ls.some((b, j) => j > i && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0));
    check('timeline labels never overlap', !hit, `${ls.length} shown`);
  } finally { r.render = real; }
  return out;
};
