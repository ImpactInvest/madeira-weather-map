// In-page checks for sharing on WhatsApp (the glyph in the timeline) and feedback (the question mark under
// the compass and its sheet), shared by every browser runner (Chromium: feedback.e2e.cjs; WebKit, the
// Safari engine: webkit/run.py). Load the app with ?demo=1, inject this file, then
//   await window.__feedbackChecks({ tap })   ->   [[name, ok, detail], ...]
// tap(x, y) is the runner's own finger (touch) or mouse. Nothing is really sent: fetch is swapped for a
// stand-in for the moment of each Send, so the checks see exactly what would go to /api/feedback.
window.__feedbackChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 4000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await wait(50); } return !!f(); };
  const card = $('feedback'), btn = $('feedbackBtn');
  const open = () => !card.hidden && !card.classList.contains('leaving');
  const shut = () => card.hidden;
  const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const tapEl = (el) => tap(...mid(el));
  const box = (r) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  const meets = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  const r = S.view.renderer, realRender = r.render, realFetch = window.fetch;
  r.render = (s, c) => c.updateMatrixWorld(); // cheap frames, so a quick tap is a tap
  try {
    for (let i = 0; i < 4; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.body.classList.remove('calm');
    await wait(500);
    const W = innerWidth, H = innerHeight;

    // ---------- share
    const sh = $('shareBtn'), s = sh.getBoundingClientRect(), tl = $('timeline').getBoundingClientRect();
    check('the share glyph sits in the bottom bar, on screen', s.width > 0 && s.left >= 0 && s.right <= W && s.top >= tl.top && s.bottom <= tl.bottom, box(s));
    const hit = document.elementFromPoint(...mid(sh));
    check('nothing covers the share glyph', hit === sh || sh.contains(hit), hit && (hit.id || hit.className));
    check('the share glyph is big enough to tap', s.width >= 28 && s.height >= 28, box(s));
    const others = ['play', 'now', 'toSunset', 'sosBtn', 'track'].map((id) => [id, $(id).getBoundingClientRect()]).filter(([, b]) => meets(s, b)).map(([id]) => id);
    check('it overlaps nothing else in the bar', !others.length, others.join(', '));
    const sos = $('sosBtn').getBoundingClientRect(), cy = (b) => (b.top + b.bottom) / 2;
    if (W > 350) check('it sits beside SOS, on the same row', Math.abs(cy(s) - cy(sos)) < 4 && s.right <= sos.left && sos.left - s.right < 12, `${box(s)} / SOS ${box(sos)}`);
    else check('on the narrowest phones it ends the time track\'s row', Math.abs(cy(s) - cy($('track').getBoundingClientRect())) < 8, box(s));
    const u = new URL(sh.href);
    check('it opens WhatsApp with the message and the link', u.host === 'wa.me' && u.searchParams.get('text') === 'Have a look at Madeira Map\nhttps://madeira-weather-map.vercel.app/', sh.href);
    check('…in a new tab, so the map stays open', sh.target === '_blank' && /noopener/.test(sh.rel));
    check('it is named for screen readers', sh.getAttribute('aria-label') === 'Share on WhatsApp');

    // ---------- the question mark
    const q = btn.getBoundingClientRect(), c = $('compass').getBoundingClientRect();
    check('the question mark sits right under the compass, on the right', q.width >= 40 && Math.abs(q.right - c.right) < 1 && q.top >= c.bottom && q.top - c.bottom < 14, `${box(q)} / compass ${box(c)}`);
    const qh = document.elementFromPoint(...mid(btn));
    check('nothing covers the question mark', qh === btn || btn.contains(qh), qh && (qh.id || qh.className));
    check('the wet-day note sits below it, never on it', parseFloat(getComputedStyle($('rainTip')).top) >= q.bottom + 4, getComputedStyle($('rainTip')).top);
    const g = btn.querySelector('svg').getBoundingClientRect();
    check('its glyph is at the centre of the button', Math.abs(cy(g) - cy(q)) < 0.75 && Math.abs((g.left + g.right) / 2 - (q.left + q.right) / 2) < 0.75, `${box(g)} in ${box(q)}`);

    await tapEl(btn);
    check('tapping the question mark opens the feedback sheet', await until(open));
    check('the button says the sheet is open', btn.getAttribute('aria-expanded') === 'true');
    await wait(450);
    const k = card.getBoundingClientRect();
    check('the sheet stays on screen', k.left >= 0 && k.right <= W + 0.5 && k.top >= 0 && k.bottom <= H, box(k));
    const qk = document.elementFromPoint(...mid(btn));
    check('the question mark stays in view and tappable while the sheet is open', btn.contains(qk), qk && (qk.id || qk.className));
    check('the sheet stays clear of the bottom bar', k.bottom <= $('timeline').getBoundingClientRect().top + 0.5, `${Math.round(k.bottom)} vs ${Math.round($('timeline').getBoundingClientRect().top)}`);
    const ta = $('fbText'), em = $('fbContact'), send = $('fbSend');
    check('the boxes use 16px text or more (smaller makes iOS zoom the page in)', [ta, em].every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16), [ta, em].map((e) => getComputedStyle(e).fontSize).join(' '));
    check('Send waits for some words', send.disabled);
    const clipped = [...card.querySelectorAll('.title, .hint, .pill')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > k.right + 0.5)).map((e) => e.textContent.slice(0, 20));
    check('no text in the sheet is cut off', !clipped.length, clipped.join(' | '));
    const sb = send.getBoundingClientRect();
    check('Send is in the sheet and big enough to tap', sb.bottom <= k.bottom && sb.height >= 40 && sb.width >= 80, box(sb));

    // typing never moves the map or the time
    ta.focus({ preventScroll: true });
    const t0 = S.t, d0 = S.rig?.state?.dist;
    for (const key of ['ArrowRight', 'ArrowLeft', '+', '-', ' ']) ta.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await wait(200);
    check('arrow keys, + and space in the box leave the map and time alone', S.t === t0 && S.rig?.state?.dist === d0 && !S.playing, `t ${t0}->${S.t}`);
    type(ta, '   ');
    check('…and spaces alone are not a note', send.disabled);
    type(ta, 'Love the clouds! Could you add sea temperatures?');
    check('words make Send ready', !send.disabled);
    type(em, 'anna@example.com');

    // a failed send keeps the words and says so
    window.fetch = async () => new Response('{}', { status: 500 });
    await tapEl(send);
    check('a failed send says so and keeps the note', await until(() => /Not sent/.test($('fbNote').textContent)) && ta.value.startsWith('Love') && open() && !card.classList.contains('done'), $('fbNote').textContent);
    // a good one: what goes to the server, the thanks, and the sheet puts itself away
    let sent = null;
    window.fetch = async (url, o) => { sent = { url, ...o }; return new Response(null, { status: 204 }); };
    await tapEl(send);
    check('Send posts the note to /api/feedback', await until(() => sent) && sent.url === '/api/feedback' && sent.method === 'POST');
    const body = sent ? JSON.parse(sent.body) : {};
    check('…with the words and the email given', body.message === 'Love the clouds! Could you add sea temperatures?' && body.contact === 'anna@example.com', JSON.stringify(body).slice(0, 160));
    check('…and nothing about who they are beyond that', Object.keys(body).sort().join() === 'brand,contact,h,lang,message,w', Object.keys(body).join());
    check('a thank you takes the form\'s place', await until(() => card.classList.contains('done')));
    await wait(500);
    const thanks = card.querySelector('.fb-done'), th = thanks.getBoundingClientRect(), k2 = card.getBoundingClientRect();
    check('…and sits inside the sheet', getComputedStyle(thanks).opacity > 0.9 && th.top >= k2.top && th.bottom <= k2.bottom, `${box(th)} in ${box(k2)}`);
    check('the sheet closes by itself after the thanks', await until(shut, 4000));
    check('…and the boxes are empty for next time', !ta.value && !em.value && send.disabled);
    window.fetch = realFetch;

    // the ways to close it
    await tapEl(btn); await until(open); await wait(450);
    check('the thanks has gone when it opens again', !card.classList.contains('done'));
    await tapEl(btn);
    check('tapping the question mark again closes it', await until(shut));
    check('the button says the sheet is closed', btn.getAttribute('aria-expanded') === 'false');
    await tapEl(btn); await until(open); await wait(450);
    type(ta, 'half a thought');
    await tapEl($('feedbackClose'));
    check('the × closes it', await until(shut));
    await tapEl(btn); await until(open); await wait(450);
    check('a half-written note is still there when it opens again', ta.value === 'half a thought');
    type(ta, '');
    // an empty bit of map: left of the sheet if there is room, else between it and the bar
    const kb = card.getBoundingClientRect(), tt = $('timeline').getBoundingClientRect().top;
    const [mx, my] = kb.left > 120 ? [kb.left / 2, (kb.top + kb.bottom) / 2] : [W * 0.3, (kb.bottom + tt) / 2];
    await tap(mx, my);
    check('tapping the map closes it', await until(shut));
    await wait(300);
    check('…and keeps the panels on screen', !document.body.classList.contains('calm'));
    await tapEl(btn); await until(open);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    check('Escape closes it', await until(shut));
    // one popover at a time
    await tapEl(btn); await until(open); await wait(300);
    $('layersBtn').click();
    check('opening the layers closes it', await until(shut) && await until(() => !$('layers').hidden));
    const lo = document.elementFromPoint(...mid(btn));
    if (btn.contains(lo)) {
      await tapEl(btn);
      check('opening it closes the layers', await until(open) && await until(() => $('layers').hidden));
    } else { // the layers list hangs over the column of round buttons, the compass too
      check('opening it closes the layers (skipped: the layers list covers the button at this size)', true);
      $('layersBtn').click(); await until(() => $('layers').hidden); await tapEl(btn); await until(open);
    }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(shut);
    // the clean view puts it away with the other panels
    document.body.classList.add('calm'); await wait(500);
    const qs = getComputedStyle(btn);
    check('it hides with the panels when the map is tapped', qs.visibility === 'hidden' && parseFloat(qs.opacity) < 0.05, `${qs.visibility} ${qs.opacity}`);
    document.body.classList.remove('calm'); await wait(500);
  } catch (e) { check('the checks ran', false, e && e.stack || e); }
  finally { r.render = realRender; window.fetch = realFetch; }
  return out;
};
