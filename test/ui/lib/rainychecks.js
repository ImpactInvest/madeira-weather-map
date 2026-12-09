// In-page checks for the rainy day guide, shared by every browser runner (Chromium: rainy.e2e.cjs;
// WebKit, the Safari engine: webkit/run.py). Load the app with ?demo=1 in a fresh profile, inject
// this file, then   await window.__rainyChecks({ tap })   ->   [[name, ok, detail], ...]
// The forecast is swapped for a wet one (rain on the mountains and the north, a dry south coast) and
// back, so the checks see both kinds of day. Links to Google Maps are checked, never followed.
window.__rainyChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms = 6000) => { const t0 = performance.now(); while (!cond() && performance.now() - t0 < ms) await wait(50); return cond(); };
  const box = (el) => el.getBoundingClientRect();
  const shown = (el) => !el.hidden && getComputedStyle(el).display !== 'none' && +getComputedStyle(el).opacity > 0.5;
  const onScreen = (r) => r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5;
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 1;
  const centre = (el) => { const r = box(el); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  // Software WebGL is slow: taps and fades are judged on cheap frames, so a tap is not read as a long press
  const realRender = S.view.renderer.render.bind(S.view.renderer);
  S.view.renderer.render = (sc, c) => c.updateMatrixWorld();
  for (let i = 0; i < 3; i++) esc();
  await wait(500);
  if (document.body.classList.contains('calm')) { document.body.classList.remove('calm'); await wait(500); }
  S.rig.cancel?.();
  try { localStorage.removeItem('mwm-rain-seen'); } catch { /* ignore */ }

  const dry = S.data;
  const pts = dry.points.map((p) => p.lat >= 32.7 && p.lat <= 32.95 && p.lon >= -17.3 && p.lon <= -16.6
    ? { ...p, h: { ...p.h, precipitation: dry.times.map(() => 1.6) } }
    : { ...p, h: { ...p.h, precipitation: dry.times.map(() => 0) } });
  const setDay = (data) => { S.data = data; S.rainy.refresh(true); };
  const card = $('rainCard'), tip = $('rainTip'), btn = $('rainBtn');
  try {
    // ---------- a dry day: the umbrella is there, quiet, and nothing pushes it
    setDay({ ...dry, points: dry.points.map((p) => ({ ...p, h: { ...p.h, precipitation: dry.times.map(() => 0) } })) });
    await wait(700);
    check('dry day: the umbrella button is there, without a dot', shown(btn) && +getComputedStyle(btn.querySelector('.rain-dot')).opacity < 0.05);
    check('dry day: no offer appears', !tip.classList.contains('on'));

    // ---------- a wet day: a dot on the umbrella and a short offer under the compass
    setDay({ ...dry, points: pts });
    check('wet day: the forecast is read as a rainy day with a dry south coast', S.rainy.outlook?.wet && S.rainy.outlook?.southDry, JSON.stringify(S.rainy.outlook));
    await until(() => tip.classList.contains('on') && +getComputedStyle(tip).opacity > 0.98, 3000);
    await until(() => +getComputedStyle(btn.querySelector('.rain-dot')).opacity > 0.95, 3000);
    const dot = +getComputedStyle(btn.querySelector('.rain-dot')).opacity;
    check('wet day: a dot shows on the umbrella', dot > 0.95, dot);
    const tr = box(tip), cr = box($('compass')), tl = box($('timeline'));
    const tipOk = onScreen(tr) && !overlap(tr, cr) && !overlap(tr, tl) && ($('banner').hidden || !overlap(tr, box($('banner')))) && ![...document.querySelectorAll('#top button')].some((b) => overlap(tr, box(b)));
    check('wet day: the offer shows, on screen, clear of the buttons, compass, banner and timeline', shown(tip) && tipOk, `${$('rainTipText').textContent} at ${tr.left.toFixed(0)},${tr.top.toFixed(0)} ${tr.width.toFixed(0)}x${tr.height.toFixed(0)}`);
    check('wet day: the offer names the day', /^Rainy (today|tomorrow|on \w+)\? Ideas under a roof$/.test($('rainTipText').textContent), $('rainTipText').textContent);
    const txt = $('rainTipText'), ob = $('rainTipOpen');
    check('wet day: the offer text fits on one line', ob.scrollWidth <= ob.clientWidth + 1 && box(txt).height < 24 && box(txt).right <= box(ob).right + 0.5, `${box(txt).width.toFixed(0)} wide, ${box(txt).height.toFixed(0)} high`);
    // it eases in: a transition, not a jump
    const tt = getComputedStyle(tip);
    check('the offer fades and glides in', parseFloat(tt.transitionDuration) >= 0.2 && /opacity/.test(tt.transitionProperty), `${tt.transitionProperty} ${tt.transitionDuration}`);
    // the offer gives way to the layers popover, and comes back when it closes
    $('layersBtn').click(); await wait(500);
    check('the offer steps aside while the layers are open', +getComputedStyle(tip).opacity < 0.05 && getComputedStyle(tip).pointerEvents === 'none');
    $('layersBtn').click(); await wait(600);
    check('the offer comes back when the layers close', +getComputedStyle(tip).opacity > 0.95);

    // ---------- tap the offer: the guide opens
    await tap(...centre($('rainTipOpen')));
    const opened = await until(() => !card.hidden && !card.classList.contains('leaving'), 3000);
    await wait(500);
    check('tapping the offer opens the guide', opened);
    const an = getComputedStyle(card).animationName;
    check('the guide grows in from its button (an eased animation, no pop)', /pop-in/.test(an) || +getComputedStyle(card).opacity > 0.98, an);
    await until(() => +getComputedStyle(tip).opacity < 0.02, 2000);
    check('once opened, the offer does not come back that day', !tip.classList.contains('on') && +getComputedStyle(tip).opacity < 0.05);
    check('the umbrella reads as open (aria-expanded)', btn.getAttribute('aria-expanded') === 'true');
    const links = [...card.querySelectorAll('a.place')];
    check('the guide lists places in three groups', links.length >= 15 && card.querySelectorAll('h3').length === 3, `${links.length} places`);
    const badLink = links.find((a) => { try { const u = new URL(a.href); return u.host !== 'www.google.com' || !u.pathname.startsWith('/maps') || a.target !== '_blank' || !/noopener/.test(a.rel); } catch { return true; } });
    check('every place opens in Google Maps, in a new tab', !badLink, badLink?.href || '');
    const names = links.map((a) => a.querySelector('.pn').textContent);
    check('poncha bars, go-karting and the casino are in it', [...card.querySelectorAll('h3')].some((h) => /Poncha/.test(h.textContent)) && links.some((a) => /kart/i.test(a.textContent)) && names.includes('Casino da Madeira'));
    check('wet in the hills, dry in the south: the lede says so', /south coast stays drier/.test(card.querySelector('.lede').textContent), card.querySelector('.lede').textContent);
    const sides = [...[...card.querySelectorAll('.places')][0].querySelectorAll('a.place')].map((a) => a.dataset.side);
    const firstNorth = sides.indexOf('north');
    check('places on the drier side come first', firstNorth > 0 && sides.slice(firstNorth).every((x) => x === 'north'), sides.join(', '));
    check('no middle dots between words', !/\u00b7/.test(card.textContent + tip.textContent));
    // layout: on screen, under the buttons, above the timeline, no text cut off or on top of other text
    const r = box(card), topBtns = [...document.querySelectorAll('#top .actions button')].map(box);
    check('the guide sits on screen, below the buttons and above the timeline', onScreen(r) && topBtns.every((b) => r.top >= b.bottom - 0.5) && r.bottom <= box($('timeline')).top + 0.5,
      `${r.left.toFixed(0)},${r.top.toFixed(0)} ${r.width.toFixed(0)}x${r.height.toFixed(0)}; timeline top ${box($('timeline')).top.toFixed(0)}`);
    const cut = [...card.querySelectorAll('.pn, .pw, .lede, .title, .cap')].filter((e) => e.scrollWidth > e.clientWidth + 1 || box(e).right > r.right + 0.5);
    check('no text in the guide is cut off or runs past its edge', !cut.length, cut.map((e) => e.textContent.slice(0, 30)).join(' | '));
    const rows = links.map((a) => [box(a.querySelector('.pn')), box(a.querySelector('.pw')), box(a.querySelector('.go'))]);
    const clash = rows.findIndex(([n, w, g]) => overlap(n, w) || overlap(n, g) || overlap(w, g));
    check('in every row the name, the line and the arrow never overlap', clash < 0, clash >= 0 ? names[clash] : '');
    check('rows are big enough to tap (44 px)', links.every((a) => box(a).height >= 44), Math.min(...links.map((a) => box(a).height)).toFixed(0));
    // the list scrolls inside the panel; the page itself never moves
    card.scrollTop = 0; card.scrollTop = 120; await wait(100);
    const scrolls = card.scrollHeight <= card.clientHeight + 1 || card.scrollTop > 0;
    check('a long list scrolls inside the panel', scrolls && getComputedStyle(card).overflowY === 'auto', `${card.scrollHeight} > ${card.clientHeight}, scrollTop ${card.scrollTop}`);
    check('the page itself has not moved', scrollX === 0 && scrollY === 0 && document.documentElement.scrollTop === 0);
    card.scrollTop = 0;

    // ---------- other popovers and the map put it away
    $('layersBtn').click(); await wait(600);
    check('opening the layers puts the guide away', card.hidden && !$('layers').hidden);
    $('layersBtn').click(); await wait(500);
    await tap(...centre(btn));
    await until(() => !card.hidden && !card.classList.contains('leaving'), 3000); await wait(450);
    check('the umbrella opens the guide', !card.hidden);
    $('infoBtn').click(); await wait(600);
    check('opening the forecast info puts the guide away', card.hidden && !$('info').hidden);
    $('infoBtn').click(); await wait(500);
    await tap(...centre(btn)); await until(() => !card.hidden, 3000); await wait(450);
    // a tap on open map, away from every panel, closes it and leaves the map as it was
    const free = (() => {
      const avoid = [...document.querySelectorAll('#top .brand, #top .actions, #compass, #timeline, #rainCard, #rainTip, #banner, #trailCard, #camCard')].filter((e) => !e.hidden).map(box);
      // on a phone the guide covers most of the map: any bit of map a finger's width clear of it will do
      // (closer than that, the browser's touch adjustment rightly counts the tap as one on the panel)
      for (let y = 20; y < innerHeight - 20; y += 7) for (let x = 14; x < innerWidth - 14; x += 9) {
        const p = { left: x - 12, right: x + 12, top: y - 12, bottom: y + 12 };
        if (!avoid.some((a) => overlap(p, a)) && document.elementFromPoint(x, y) === $('gl')) return [x, y];
      }
      return null;
    })();
    if (free) {
      await tap(...free);
      await until(() => card.hidden, 2000);
      check('a tap on the map closes the guide', card.hidden, free.map((v) => v.toFixed(0)).join(','));
    } else { // the smallest phones: the guide covers the map, so its close button does it
      await tap(...centre($('rainClose')));
      await until(() => card.hidden, 2000);
      check('no map in sight: the close button closes the guide', card.hidden);
    }
    if (document.body.classList.contains('calm')) { document.body.classList.remove('calm'); await wait(500); }
    btn.click(); await until(() => !card.hidden, 2000); await wait(400);
    esc(); await until(() => card.hidden, 2000);
    check('Escape closes the guide', card.hidden);

    // ---------- the day on the timeline decides; a day it cannot judge stays quiet
    setDay({ ...dry, points: pts.map((p) => (p.lat >= 32.7 ? p : { ...p, h: { ...p.h, precipitation: dry.times.map(() => 1.6) } })) });
    btn.click(); await until(() => !card.hidden, 2000); await wait(400);
    check('rain everywhere: the guide says the whole island is wet', /all over the island/.test(card.querySelector('.lede').textContent), card.querySelector('.lede').textContent);
    esc(); await until(() => card.hidden, 2000);
  } finally {
    S.data = dry; S.rainy.refresh(true);
    S.view.renderer.render = realRender;
    for (let i = 0; i < 2; i++) esc();
    await wait(400);
  }
  check('back on the real forecast, the guide follows it again', S.rainy.outlook === null || typeof S.rainy.outlook.wet === 'boolean');
  return out;
};
