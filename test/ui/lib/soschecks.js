// In-page checks for the emergency numbers (the SOS pill and its sheet), shared by every browser runner
// (Chromium through Playwright: sos.e2e.cjs; WebKit, the Safari engine, through WebDriver: webkit/run.py).
// Load the app with ?demo=1, inject this file, then
//   await window.__sosChecks({ tap })   ->   [[name, ok, detail], ...]
// tap(x, y) is the runner's own finger (touch) or mouse; the checks never fake input themselves.
window.__sosChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 4000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await wait(50); } return !!f(); };
  const open = () => !$('sos').hidden && !$('sos').classList.contains('leaving');
  const shut = () => $('sos').hidden;
  const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const tapEl = (el) => tap(...mid(el));
  // cheap frames: a quick tap must not arrive as a long press on a slow software-WebGL frame
  const r = S.view.renderer, realRender = r.render;
  r.render = (s, c) => c.updateMatrixWorld();
  try {
    for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (document.body.classList.contains('calm')) document.body.classList.remove('calm');
    await wait(500);
    const W = innerWidth, H = innerHeight;
    const btn = $('sosBtn'), b = btn.getBoundingClientRect(), tl = $('timeline').getBoundingClientRect();
    check('the SOS button sits in the bottom bar, on screen', b.width > 0 && b.left >= 0 && b.right <= W && b.bottom <= H && b.top >= tl.top && b.bottom <= tl.bottom,
      `${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)} in ${W}x${H}`);
    const hit = document.elementFromPoint(...mid(btn));
    check('nothing covers the SOS button', hit === btn || btn.contains(hit), hit && (hit.id || hit.className));
    const pl = $('play').getBoundingClientRect();
    check('the SOS button shares a row with Play, never wrapping alone', Math.abs((b.top + b.bottom) / 2 - (pl.top + pl.bottom) / 2) < 10, `centres ${Math.round((b.top + b.bottom) / 2)} vs ${Math.round((pl.top + pl.bottom) / 2)}`);
    check('the SOS button is big enough to tap', b.height >= 28 && b.width >= 44, `${Math.round(b.width)}x${Math.round(b.height)}`);

    await tapEl(btn);
    check('tapping SOS opens the emergency numbers', await until(open), '');
    check('the button says the sheet is open', btn.getAttribute('aria-expanded') === 'true');
    await wait(500); // the sheet has risen
    const s = $('sos').getBoundingClientRect();
    check('the sheet stays on screen', s.left >= 0 && s.right <= W + 0.5 && s.top >= 0 && s.bottom <= H, `${Math.round(s.left)},${Math.round(s.top)} to ${Math.round(s.right)},${Math.round(s.bottom)}`);
    check('the sheet sits above the bottom bar, not over it', s.bottom <= $('timeline').getBoundingClientRect().top + 0.5);
    const main = $('sos').querySelector('.call.main');
    check('112 is the first, biggest number, and calls 112', main && main.getAttribute('href') === 'tel:112' && main.querySelector('.num').textContent.trim() === '112');
    const mr = main.getBoundingClientRect();
    check('the 112 button is a comfortable target (44 pt or more)', mr.height >= 44 && mr.width >= 200, `${Math.round(mr.width)}x${Math.round(mr.height)}`);
    const sb = Math.min(s.bottom, H);
    check('the whole 112 button is visible without scrolling', mr.top >= s.top && mr.bottom <= sb);
    check('the poison line calls +351 800 250 250', !!$('sos').querySelector('a[href="tel:+351800250250"]'));
    const hosp = $('sos').querySelector('a[href^="https://www.google.com/maps/"]');
    check('the hospital opens directions in a new tab', hosp && hosp.target === '_blank' && /N%C3%A9lio/.test(hosp.href));
    check('it is called just "Hospital" and points to 112 for an ambulance', hosp && hosp.querySelector('b').textContent === 'Hospital' && /ambulance, call 112/.test(hosp.textContent));
    // no text clipped or running out of its row
    const clipped = [...$('sos').querySelectorAll('.what b, .what span, .num, .title, .hint')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > s.right + 0.5).map((e) => e.textContent.slice(0, 20));
    check('no text in the sheet is cut off', !clipped.length, clipped.join(' | '));
    // tapping SOS again closes it
    await tapEl(btn);
    check('tapping SOS again closes it', await until(shut));
    check('the button says the sheet is closed', btn.getAttribute('aria-expanded') === 'false');
    // the close button
    await tapEl(btn); await until(open); await wait(450);
    // the design rule: every close × is drawn at the centre of its button, never typed (fonts set it low)
    const xs = [...document.querySelectorAll('button.x')].filter((e) => e.clientHeight > 0), offX = xs.filter((e) => {
      const cs = getComputedStyle(e), a = getComputedStyle(e, '::before');
      const m = a.maskPosition || a.webkitMaskPosition || '';
      return parseFloat(cs.fontSize) !== 0 || a.position !== 'absolute' || a.content === 'none' || a.top !== '0px' || a.left !== '0px' || a.bottom !== '0px' || a.right !== '0px' || !/^50% 50%|^center/.test(m);
    }).map((e) => e.id || e.closest('[id]')?.id);
    check('every close × is drawn at the centre of its button', xs.length && !offX.length, offX.join(', ') || `${xs.length} buttons`);
    // and nothing sits on top of any of them: open each panel that has one and hit-test its ×
    const covered = [];
    $('sosClose').click(); await until(shut);
    for (const [openIt, sel, shutIt] of [
      [() => $('infoBtn').click(), '#info .x', () => $('infoBtn').click()],
      [() => { if (!$('lFeeds').checked) $('lFeeds').click(); }, '#feedsClose', () => { if ($('lFeeds').checked) $('lFeeds').click(); }],
      [() => $('pipeBtn').click(), '#pipeClose', () => $('pipeClose').click()],
      [() => $('rainBtn').click(), '#rainClose', () => $('rainClose').click()],
    ]) {
      openIt(); await wait(700);
      const e = document.querySelector(sel), h = e && document.elementFromPoint(...mid(e));
      if (!e || !(h === e || e.contains(h))) covered.push(`${sel} under ${h ? h.id || h.className || h.tagName : 'nothing'}`);
      shutIt(); await wait(450);
    }
    check('no close × is covered by anything', !covered.length, covered.join(', '));
    await tapEl(btn); await until(open); await wait(450);
    await tapEl($('sosClose'));
    check('the × closes it', await until(shut));
    // a tap on the map closes it and does not also hide the panels
    await tapEl(btn); await until(open); await wait(450);
    await tap(W * 0.15, Math.min(H * 0.45, $('sos').getBoundingClientRect().top - 20));
    check('tapping the map closes it', await until(shut));
    await wait(300);
    check('…and keeps the panels on screen', !document.body.classList.contains('calm'));
    // Escape closes it
    await tapEl(btn); await until(open);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    check('Escape closes it', await until(shut));
    // it closes the layers popover so two panels never stack
    $('layersBtn').click(); await wait(500);
    const over = document.elementFromPoint(...mid(btn));
    if (btn.contains(over)) {
      await tapEl(btn); await until(open);
      check('opening it closes the layers', await until(() => $('layers').hidden));
    } else { // on a short window the tall layers list reaches down over the bottom bar (as before this change)
      check('opening it closes the layers (skipped: the layers list covers the bottom bar at this size)', true);
      $('layersBtn').click(); await until(() => $('layers').hidden);
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(shut);
  } catch (e) { check('the checks ran', false, e && e.stack || e); }
  finally { r.render = realRender; }
  return out;
};
