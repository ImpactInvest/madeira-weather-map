// In-page checks for the cookie question and usage counting (src/usage.js), shared by every browser
// runner (Chromium: consent.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app with ?demo=1 and no cookies, inject this file, then
//   await window.__consentChecks({ tap })   ->   [[name, ok, detail], ...]
// tap(x, y) is the runner's own finger or mouse. The checks leave no cookie behind.
window.__consentChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 4000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await wait(50); } return !!f(); };
  const card = $('consent');
  const open = () => !card.hidden && !card.classList.contains('leaving');
  const mid = (el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const tapEl = (el) => tap(...mid(el));
  const cookie = (n) => (document.cookie.match(new RegExp(`(?:^|; )${n}=([^;]*)`)) || [])[1] || null;
  const clearCookies = () => { for (const n of ['mwm_consent', 'mwm_vid']) document.cookie = `${n}=; Max-Age=0; Path=/`; };
  // every request to /api/collect from here on, with its body
  const sent = [];
  const realFetch = window.fetch, realBeacon = navigator.sendBeacon && navigator.sendBeacon.bind(navigator);
  const grab = (url, body) => { if (String(url).includes('/api/collect')) sent.push(body); };
  window.fetch = function (url, o) { grab(url, o && o.body); return realFetch.apply(this, arguments); };
  if (realBeacon) navigator.sendBeacon = (url, data) => { if (String(url).includes('/api/collect')) { data.text().then((t) => sent.push(t)); return true; } return realBeacon(url, data); };
  const r = S.view.renderer, realRender = r.render;
  r.render = (s, c) => c.updateMatrixWorld();
  try {
    for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.body.classList.remove('calm');
    await wait(400);
    // before any answer: nothing stored, nothing sent
    const early = performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/collect'));
    check('before an answer, no usage cookie exists', !cookie('mwm_vid') && !cookie('mwm_consent'), document.cookie || 'none');
    check('before an answer, nothing was sent', !early.length, early.length + ' requests');
    await tapEl($('play')); await wait(200); await tapEl($('play')); await wait(200);
    S.usage.flush();
    await wait(300);
    check('taps before an answer are not counted', !sent.length, sent.length + ' sent');

    // the question
    S.usage.ask();
    check('the question appears', await until(open));
    await wait(600);
    const W = innerWidth, H = innerHeight, c = card.getBoundingClientRect(), tl = $('timeline').getBoundingClientRect();
    check('the card stays on screen', c.left >= 0 && c.right <= W + 0.5 && c.top >= 0 && c.bottom <= H, `${Math.round(c.left)},${Math.round(c.top)} to ${Math.round(c.right)},${Math.round(c.bottom)} in ${W}x${H}`);
    check('the card sits above the timeline, not over it', c.bottom <= tl.top - 4, `card bottom ${Math.round(c.bottom)}, timeline top ${Math.round(tl.top)}`);
    const no = $('consentNo'), yes = $('consentYes'), nb = no.getBoundingClientRect(), yb = yes.getBoundingClientRect();
    check('Decline and Accept are the same size (an equal choice)', Math.abs(nb.width - yb.width) < 1 && Math.abs(nb.height - yb.height) < 1, `${Math.round(nb.width)}x${Math.round(nb.height)} vs ${Math.round(yb.width)}x${Math.round(yb.height)}`);
    check('both answers are comfortable targets', nb.height >= 40 && yb.height >= 40, `${Math.round(nb.height)} px`);
    const hit = document.elementFromPoint(...mid(yes));
    check('nothing covers the answers', hit === yes && document.elementFromPoint(...mid(no)) === no, hit && (hit.id || hit.className));
    const clipped = [...card.querySelectorAll('p, button')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > c.right + 0.5).map((e) => e.textContent.slice(0, 20));
    check('no text in the card is cut off', !clipped.length, clipped.join(' | '));
    check('the card says what is kept and for how long', /cookie/i.test(card.textContent) && /13 months/.test(card.textContent));
    check('the answers are Accept and Decline', $('consentYes').textContent === 'Accept' && $('consentNo').textContent === 'Decline');
    check('it never asks to count the visit', !/count your visit/i.test(card.textContent));
    check('it uses no long dash or middle dot', !/[—·]/.test(card.textContent));

    // it steps aside while the emergency numbers are open
    await tapEl($('sosBtn'));
    await wait(700);
    check('the card fades away while SOS is open', +getComputedStyle(card).opacity < 0.05, getComputedStyle(card).opacity);
    await tapEl($('sosBtn'));
    await wait(700);
    check('and comes back after', +getComputedStyle(card).opacity > 0.95, getComputedStyle(card).opacity);

    // Decline
    await tapEl($('consentNo'));
    check('Decline closes the card', await until(() => card.hidden));
    check('Decline stores only the answer', cookie('mwm_consent') === 'no' && !cookie('mwm_vid'), document.cookie);
    await tapEl($('play')); await wait(200); await tapEl($('play')); await wait(200);
    S.usage.flush(); await wait(300);
    check('after Decline nothing is sent', !sent.length, sent.length + ' sent');

    // Accept, from Privacy in Layers
    await tapEl($('layersBtn')); await wait(500);
    const pv = $('privacy');
    check('Layers has a Privacy button', pv && pv.getBoundingClientRect().height > 0);
    pv.scrollIntoView({ block: 'nearest' }); await wait(300); // a short landscape screen scrolls the sheet
    const pr = pv.getBoundingClientRect(), lr = $('layers').getBoundingClientRect();
    check('Privacy can be reached inside the Layers sheet', pr.top >= lr.top - 0.5 && pr.bottom <= lr.bottom + 0.5 && pr.bottom <= innerHeight, `${Math.round(pr.top)}-${Math.round(pr.bottom)} in ${Math.round(lr.top)}-${Math.round(lr.bottom)}`);
    await tapEl(pv);
    check('Privacy opens the question again', await until(open));
    check('it says cookies were declined', /declined/i.test(card.querySelector('.ask').textContent), card.querySelector('.ask').textContent);
    await wait(500);
    await tapEl($('consentYes'));
    await until(() => card.hidden);
    check('Accept sets a random visitor cookie', /^[a-f0-9]{24}$/.test(cookie('mwm_vid') || '') && cookie('mwm_consent') === 'yes', document.cookie);
    await tapEl($('layersBtn')); await wait(400);
    await tapEl($('layersBtn')); await wait(400);
    S.usage.flush(); await wait(400);
    const evs = sent.flatMap((t) => { try { return JSON.parse(t).e || []; } catch { return []; } });
    check('after Accept, a visit is started', evs.some((e) => e.k === 'start'), evs.map((e) => e.k).join(','));
    check('after Accept, taps are counted by name', evs.filter((e) => e.k === 'tap' && e.n === 'layersBtn').length >= 2, evs.filter((e) => e.k === 'tap').map((e) => e.n).join(','));
    check('the answer buttons themselves are not counted', !evs.some((e) => e.k === 'tap' && /^consent/.test(e.n || '')));
    check('nothing personal is sent (no page address, no text typed)', !sent.some((t) => /location|href|cookie/i.test(t)));

    // Decline: consent withdrawn, data deleted
    sent.length = 0;
    S.usage.ask();
    await until(open); await wait(500);
    check('with cookies accepted, the card says Decline deletes the data', $('consentNo').textContent === 'Decline' && /deletes/.test(card.textContent));
    await tapEl($('consentNo'));
    await until(() => card.hidden);
    await wait(300);
    check('declining asks the server to delete what it has', sent.some((t) => /"forget":true/.test(t)), sent.join(' | '));
    check('declining stores No', cookie('mwm_consent') === 'no');
    check('and the visitor cookie goes', await until(() => !cookie('mwm_vid'), 3000), document.cookie);
  } catch (e) {
    check('consent checks ran without an error', false, e.message);
  } finally {
    S.usage.close();
    clearCookies();
    window.fetch = realFetch;
    if (realBeacon) navigator.sendBeacon = realBeacon;
    r.render = realRender;
    for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await wait(400);
  }
  return out;
};
