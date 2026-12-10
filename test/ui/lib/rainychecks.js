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
    const list = card.querySelector('.rc-list'), sheet = card.querySelector('.rc-detail');
    const rows = [...card.querySelectorAll('button.place')];
    const heads = [...card.querySelectorAll('.kind h3')];
    check('the guide lists places in four kinds, each headed with its icon', rows.length >= 15 && heads.length === 4 && heads.every((h) => h.querySelector('.ic svg')), `${rows.length} places, ${heads.map((h) => h.textContent).join(', ')}`);
    const names = rows.map((a) => a.querySelector('.pn').textContent);
    check('spas, poncha bars, go-karting and the casino are in it', heads.some((h) => /Spas/.test(h.textContent)) && heads.some((h) => /Poncha/.test(h.textContent)) && names.some((n) => /kart/i.test(n)) && names.includes('Casino da Madeira'));
    check('a row is just the name: no line under it, no link out', rows.every((a) => a.textContent.trim() === a.querySelector('.pn').textContent.trim()) && !list.querySelector('a'));
    check('wet in the hills, dry in the south: the lede says so', /south coast stays drier/.test(card.querySelector('.lede').textContent), card.querySelector('.lede').textContent);
    const sides = [...[...card.querySelectorAll('.places')][0].querySelectorAll('button.place')].map((a) => a.dataset.side);
    const firstNorth = sides.indexOf('north');
    check('places on the drier side come first', firstNorth > 0 && sides.slice(firstNorth).every((x) => x === 'north'), sides.join(', '));
    check('no middle dots between words', !/·/.test(card.textContent + tip.textContent));
    // layout: on screen, under the buttons, above the timeline, no text cut off or on top of other text
    const r = box(card), topBtns = [...document.querySelectorAll('#top .actions button')].map(box);
    check('the guide sits on screen, below the buttons and above the timeline', onScreen(r) && topBtns.every((b) => r.top >= b.bottom - 0.5) && r.bottom <= box($('timeline')).top + 0.5,
      `${r.left.toFixed(0)},${r.top.toFixed(0)} ${r.width.toFixed(0)}x${r.height.toFixed(0)}; timeline top ${box($('timeline')).top.toFixed(0)}`);
    const cut = [...list.querySelectorAll('.pn, .lede, .title, h3')].filter((e) => e.scrollWidth > e.clientWidth + 1 || box(e).right > r.right + 0.5);
    check('no text in the guide is cut off or runs past its edge', !cut.length, cut.map((e) => e.textContent.slice(0, 30)).join(' | '));
    const clash = rows.findIndex((a) => overlap(box(a.querySelector('.pn')), box(a.querySelector('.go'))));
    check('in every row the name and the arrow never overlap', clash < 0, clash >= 0 ? names[clash] : '');
    check('rows are big enough to tap (44 px)', rows.every((a) => box(a).height >= 44), Math.min(...rows.map((a) => box(a).height)).toFixed(0));
    // the list scrolls inside the panel; the page itself never moves
    list.scrollTop = 0; list.scrollTop = 120; await wait(100);
    const scrolls = list.scrollHeight <= list.clientHeight + 1 || list.scrollTop > 0;
    check('a long list scrolls inside the panel', scrolls && getComputedStyle(list).overflowY === 'auto', `${list.scrollHeight} > ${list.clientHeight}, scrollTop ${list.scrollTop}`);
    check('the page itself has not moved', scrollX === 0 && scrollY === 0 && document.documentElement.scrollTop === 0);
    list.scrollTop = 0;

    // ---------- tap a name: its card rises over the list
    const sheetUp = () => card.classList.contains('picked') && +getComputedStyle(sheet).opacity > 0.98 && getComputedStyle(sheet).transform === 'none';
    const sheetDown = () => !card.classList.contains('picked') && +getComputedStyle(sheet).opacity < 0.02;
    check('the place card is hidden until a name is tapped', sheetDown() && sheet.getAttribute('aria-hidden') === 'true');
    const spaRow = rows.find((a) => /Laurea/.test(a.textContent)) || rows[0];
    list.scrollTop = Math.max(0, spaRow.offsetTop - 40); await wait(150);
    const keptAt = list.scrollTop;
    await tap(...centre(spaRow));
    const t0 = performance.now(), midway = await until(() => card.classList.contains('picked'), 2000);
    await wait(80);
    const mid = +getComputedStyle(sheet).opacity;
    const rose = await until(sheetUp, 3000);
    check('tapping a name opens its card, easing in (no pop)', midway && rose && parseFloat(getComputedStyle(sheet).transitionDuration) >= 0.2, `opacity ${mid.toFixed(2)} at 80 ms, settled after ${(performance.now() - t0).toFixed(0)} ms`);
    const sr = box(sheet);
    check('the card sits inside the guide, on screen', onScreen(sr) && sr.left >= r.left - 0.5 && sr.right <= r.right + 0.5 && sr.bottom <= r.bottom + 0.5 && sr.top >= r.top - 0.5, `${sr.left.toFixed(0)},${sr.top.toFixed(0)} ${sr.width.toFixed(0)}x${sr.height.toFixed(0)}`);
    check('it names the place, where it is and what it is', /Laurea/.test(sheet.querySelector('h2').textContent) && sheet.querySelector('.town').textContent.length > 3 && sheet.querySelector('.about').textContent.length >= 40, sheet.querySelector('.about').textContent.slice(0, 60));
    const dir = sheet.querySelector('a.act.main'), more = [...sheet.querySelectorAll('a.act')].find((a) => /Find out more/.test(a.textContent));
    const outLink = (a) => a && a.target === '_blank' && /noopener/.test(a.rel);
    let du = null; try { du = new URL(dir.href); } catch { /* none */ }
    check('Directions opens Google Maps directions, in a new tab', du && du.host === 'www.google.com' && du.pathname === '/maps/dir/' && du.searchParams.get('destination') && outLink(dir), dir?.href);
    check('Find out more opens the official page, in a new tab', more && /^https:/.test(more.href) && !/google\./.test(more.href) && outLink(more), more?.href);
    // with a photo the card can be taller than a small phone's panel: it scrolls, so scroll to the buttons first
    sheet.scrollTop = sheet.scrollHeight; await wait(100);
    const acts = [...sheet.querySelectorAll('.act')].map(box);
    check('the buttons are big enough to tap, inside the card, apart from each other', acts.every((b) => b.height >= 44 && b.left >= sr.left && b.right <= sr.right + 0.5 && b.bottom <= sr.bottom + 0.5) && !overlap(acts[0], acts[1] || { left: 0, right: 0, top: 0, bottom: 0 }), acts.map((b) => `${b.width.toFixed(0)}x${b.height.toFixed(0)}`).join(' '));
    sheet.scrollTop = 0; await wait(100);
    const cut2 = [...sheet.querySelectorAll('h2, .town, .about, .act, .credit')].filter((e) => e.scrollWidth > e.clientWidth + 1 || box(e).right > sr.right + 0.5);
    check('no text in the card is cut off', !cut2.length, cut2.map((e) => e.textContent.slice(0, 30)).join(' | '));
    // photos: free-licensed, they load, they sit inside the card above the words, each credited and linked
    const photoOk = async (n) => {
      const imgs = [...sheet.querySelectorAll('.photos img')];
      await until(() => imgs.every((im) => im.complete), 6000);
      const cr = sheet.querySelector('.credit'), links = cr ? [...cr.querySelectorAll('a')] : [];
      const fr = imgs.map((im) => box(im.parentNode)), ab = box(sheet.querySelector('.about'));
      check(`${sheet.querySelector('h2').textContent}: ${n} photo${n > 1 ? 's' : ''}, loaded, inside the card, above the words`, imgs.length === n && imgs.every((im) => im.naturalWidth >= 600 && !im.parentNode.classList.contains('gone'))
        && fr.every((f) => f.left >= sr.left - 0.5 && f.right <= sr.right + 0.5 && f.bottom <= ab.top && f.height >= 60) && !(n === 2 && overlap(fr[0], fr[1])),
        imgs.map((im) => `${im.naturalWidth}x${im.naturalHeight}`).join(' '));
      check(`${sheet.querySelector('h2').textContent}: the credit names author and licence and links to Wikimedia Commons`, cr && /^Photos?: /.test(cr.textContent) && /CC (BY|0)|Public domain/.test(cr.textContent) && links.length >= 1
        && links.every((a) => /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/.test(a.href) && outLink(a)) && box(cr).right <= sr.right + 0.5 && box(cr).bottom <= ab.top, cr?.textContent);
    };
    await photoOk(1);
    const hx = sheet.querySelector('[data-back]'), hh = hx && document.elementFromPoint(...centre(hx));
    check('the card has its own ×, uncovered, and the list behind it cannot be tapped', hx && (hh === hx || hx.contains(hh)) && list.inert !== false && list.getAttribute('aria-hidden') === 'true');
    // a place without an official page shows Directions only
    await tap(...centre(hx)); await until(sheetDown, 2000);
    check('its × goes back to the list, which is where it was', sheetDown() && !card.hidden && Math.abs(list.scrollTop - keptAt) < 2, `scrollTop ${list.scrollTop}, was ${keptAt}`);
    const plain = rows.find((a) => /Taberna da Poncha/.test(a.textContent));
    plain.click(); await until(sheetUp, 2000);
    check('a place with no official page offers Directions only', sheet.querySelectorAll('a.act').length === 1 && /Directions/.test(sheet.querySelector('a.act').textContent));
    check('a place with no good free photo shows none, and no credit', !sheet.querySelector('.photos, .credit'));
    esc(); await until(sheetDown, 2000);
    rows.find((a) => /Museu CR7/.test(a.textContent)).click(); await until(sheetUp, 2000);
    await photoOk(2);
    // every photo in the guide is there to load, at least 600 px wide
    const { PLACES } = await import(new URL('src/rainy.js', location.href).href);
    const all = PLACES.flatMap((p) => p.photos.map((ph) => ph.src));
    const sizes = await Promise.all(all.map((src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im.naturalWidth); im.onerror = () => res(0); im.src = src; })));
    check('every photo in the guide loads', all.length >= 10 && sizes.every((w) => w >= 600), `${all.length} photos, ${sizes.filter((w) => w < 600).length} missing`);
    // Escape steps back one level: first the card, then the guide
    esc(); await until(sheetDown, 2000);
    check('Escape closes the card first, leaving the guide open', sheetDown() && !card.hidden);
    // a tap on the dimmed list behind the card also goes back
    rows[0].click(); await until(sheetUp, 2000);
    const lr = box(list), hb = box(card.querySelector('.rc-list .head'));
    const behind = [lr.left + lr.width / 2, Math.max(hb.bottom + 6, r.top + 10)];
    if (behind[1] < box(sheet).top - 4) {
      await tap(...behind); await until(sheetDown, 2000);
      check('a tap on the list behind the card goes back to it', sheetDown() && !card.hidden);
    } else { esc(); await until(sheetDown, 2000); }

    // ---------- other popovers and the map put it away
    $('layersBtn').click(); await wait(600);
    check('opening the layers puts the guide away', card.hidden && !$('layers').hidden);
    $('layersBtn').click(); await wait(500);
    await tap(...centre(btn));
    await until(() => !card.hidden && !card.classList.contains('leaving'), 3000); await wait(450);
    check('the umbrella opens the guide, at the top of its list', !card.hidden && list.scrollTop === 0, `scrollTop ${list.scrollTop}`);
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
