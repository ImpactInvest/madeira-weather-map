// In-page checks for how hard a route is and what the day's weather does to it, shared by every
// browser runner (Chromium: hikes.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app with ?demo=1, inject this file, then  await window.__hikeChecks({ tap })  ->  [[name, ok, detail], ...]
window.__hikeChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  const until = async (cond, ms = 6000) => { const t0 = performance.now(); while (!cond() && performance.now() - t0 < ms) await wait(50); return cond(); };
  const { renderer } = S.view, realRender = renderer.render.bind(renderer);
  const cheap = (on) => { renderer.render = on ? (sc, c) => c.updateMatrixWorld() : realRender; }; // software WebGL is slow
  const W = innerWidth, H = innerHeight;
  for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  if (!$('lTrails').checked) $('lTrails').click();
  await wait(600);
  const lab = (code, island = 'Madeira') => S.labels.find((L) => L.kind === 'trail' && L.ref.code === code && L.ref.island === island);
  const card = $('trailCard');
  const open = async (L) => { L.el.click(); await until(() => S.selTrail === L.ref && !card.hidden, 3000); await until(() => !S.rig.busy, 9000); await wait(450); };
  const inside = (r, o) => r.left >= o.left - 0.5 && r.right <= o.right + 0.5 && r.top >= o.top - 0.5 && r.bottom <= o.bottom + 0.5;
  const overlap = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  cheap(true);
  try {
    // 1. a real tap on a route's marker opens it with its grade
    const easy = lab('PR 11');
    await open(lab('PR 6')); // somewhere else first, so the tap below is a change
    await open(easy); $('trailClose').click(); await until(() => card.hidden && !S.selTrail, 2000);
    // whichever route markers are in view now (the crowded ones fade out): a real tap on one opens it
    S.rig.cancel(); const { camera, controls } = S.view; controls.target.set(-14, 1, -1); camera.position.set(-14, 16, 14); controls.update();
    await wait(1200);
    const seen = S.labels.filter((L) => L.kind === 'trail' && +getComputedStyle(L.el).opacity > 0.9 && L.el.style.visibility !== 'hidden')
      .map((L) => [L, L.el.querySelector('.b').getBoundingClientRect()])
      .find(([L, r]) => r.width && r.left > 10 && r.right < W - 10 && r.top > 60 && r.bottom < H - 150 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.lab') === L.el);
    if (tap && seen) {
      const [L, r] = seen;
      await tap(r.left + r.width / 2, r.top + r.height / 2); await until(() => S.selTrail === L.ref && !card.hidden, 3000); await wait(450);
      check('a tap on a route marker opens its card with a grade', S.selTrail === L.ref && /^(Likely )?(Easy|Medium|Hard|easy|medium|hard)/.test(card.querySelector('.grade .g')?.textContent), `${L.ref.code}: ${card.querySelector('.grade')?.textContent}`);
    } else check('a route marker is in view to tap', false);
    // pin a day on purpose, so the check reads the same whatever the clock says: tomorrow at noon
    { const sl = $('time'), noon = new Date(S.data.times[0]); noon.setUTCDate(noon.getUTCDate() + 1); noon.setUTCHours(12, 0, 0, 0);
      sl.value = String(Math.min(+sl.max, noon.getTime())); sl.dispatchEvent(new Event('input', { bubbles: true })); await wait(300); }
    await open(easy);
    const pill = () => card.querySelector('.grade .g'), wx = () => $('trailWx');
    check('an easy route says Easy', pill()?.textContent === 'Easy' && pill().classList.contains('easy'), pill()?.textContent);
    // 2. the day's weather line, written for the day on the timeline
    check('it says what the day\'s weather does to it', /today|tomorrow|on \w+day/.test(wx()?.textContent || ''), wx()?.textContent);
    check('the weather line has no long dash', !/—/.test(card.textContent));
    // 3. layout: the grade row sits inside the card, the pill and the line never overlap, nothing leaves the screen
    const cr = card.getBoundingClientRect(), pr = pill().getBoundingClientRect(), wr = wx().getBoundingClientRect();
    check('the grade row fits inside the card', inside(pr, cr) && inside(wr, cr), JSON.stringify([pr, wr, cr].map((r) => [r.left, r.top, r.right, r.bottom].map(Math.round))));
    check('the grade and the weather line do not overlap', !overlap(pr, wr));
    check('the card stays on screen', cr.left >= 0 && cr.right <= W && cr.top >= 0 && cr.bottom <= H, JSON.stringify([cr.left, cr.top, cr.right, cr.bottom].map(Math.round)));
    const tl = $('timeline').getBoundingClientRect();
    check('the card does not cover the timeline', cr.bottom <= tl.top + 1, `${Math.round(cr.bottom)} vs ${Math.round(tl.top)}`);
    // 4. the other grades, and Porto Santo's routes are not confused with Madeira's
    await open(lab('PR 17'));
    check('a hard route says Hard', pill()?.textContent === 'Hard', pill()?.textContent);
    await open(lab('PR 1'));
    check('a medium route says Medium', pill()?.textContent === 'Medium', pill()?.textContent);
    await open(lab('PR 2', 'Porto Santo'));
    check('Porto Santo\'s PR 2 has its own grade (Easy)', pill()?.textContent === 'Easy', pill()?.textContent);
    await open(lab('PR 6.7'));
    check('a route without a published grade says Likely', /^Likely (easy|medium|hard)$/.test(pill()?.textContent), pill()?.textContent);
    // 5. moving the timeline to another day rewrites the line with a fade, not a jump
    const slider = $('time'), t0 = +slider.value, dayMs = 86400000;
    // a day later, or a day earlier when the forecast ends before the next day's walking hours
    const { hikeWeather } = await import('/src/hikes.js'), tr = S.selTrail;
    const covered = (t) => t >= S.data.times[0] && t <= S.data.times[S.data.times.length - 1] && hikeWeather(S.data, { lon: tr.lon, lat: tr.lat, highM: tr.highM }, t);
    const next = covered(t0 + dayMs) ? t0 + dayMs : t0 - dayMs;
    const before = wx().textContent;
    slider.value = String(next); slider.dispatchEvent(new Event('input', { bubbles: true }));
    await frame();
    const faded = wx().classList.contains('out') || wx().textContent === before; // still the old line, fading out
    await until(() => !wx().classList.contains('out'), 1500); await wait(250);
    check('another day on the timeline rewrites the line', /today|tomorrow|on \w+day/.test(wx().textContent) && wx().textContent !== before, `${before} -> ${wx().textContent}`);
    check('the line cross-fades rather than jumping', faded && getComputedStyle(wx()).transitionDuration !== '0s', getComputedStyle(wx()).transitionDuration);
    // 6. scrubbing within a day does no work: the line is worked out once per route and day
    //    whatever the clock says: 20 one-minute steps that stay on one line-day (never across 18:00), and
    //    20 steps across midnight, which an evening and the night after it share (both say tomorrow)
    const { lineDay, dayOf } = await import('/src/hikes.js');
    const scrub = async (from, dir) => {
      slider.value = String(from); slider.dispatchEvent(new Event('input', { bubbles: true }));
      await until(() => !wx().classList.contains('out'), 1500); await wait(250);
      const key = S.trailDay; let changed = 0;
      const obs = new MutationObserver(() => changed++); obs.observe(wx(), { childList: true, characterData: true, subtree: true, attributes: true });
      for (let k = 1; k <= 20; k++) { slider.value = String(from + dir * k * 60000); slider.dispatchEvent(new Event('input', { bubbles: true })); }
      await wait(300); obs.disconnect();
      return { same: S.trailDay === key, changed };
    };
    const back = lineDay(next - 20 * 60000) === lineDay(next);
    const a = await scrub(next, back ? -1 : 1);
    check('scrubbing within the same day never flickers the line', a.same && a.changed === 0, `${a.changed} changes, key ${a.same ? 'kept' : 'changed'}`);
    const ts = S.data.times, m = ts.findIndex((x, k) => k > 0 && dayOf(x) !== dayOf(ts[k - 1]) && x - 600000 > ts[0] && x + 600000 < ts[ts.length - 1]);
    if (m > 0) {
      const b = await scrub(ts[m] - 600000, 1);
      check('scrubbing across midnight keeps the evening\'s line', b.same && b.changed === 0, `${b.changed} changes, key ${b.same ? 'kept' : 'changed'}`);
    } else check('the forecast has a midnight to scrub across', false);
    slider.value = String(t0); slider.dispatchEvent(new Event('input', { bubbles: true })); await wait(400);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); await until(() => card.hidden, 2000);
    check('Escape still closes the card', S.selTrail === null && card.hidden);
  } catch (e) { check('hike checks ran', false, e.stack || e); }
  cheap(false);
  return out;
};
