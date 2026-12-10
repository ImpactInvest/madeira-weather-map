// In-page checks for partner brands (brands/brands.js), shared by every runner (Chromium or WebKitGTK).
// Without ?brand= (or with an unknown one) they prove the flag is off and the map is untouched;
// with ?brand=<id> they prove the brand is fully on. window.__brandChecks({ tap }) -> [[name, ok, detail], ...]
window.__brandChecks = async ({ tap }) => {
  const $ = (id) => document.getElementById(id), out = [], S = window.__mwm;
  const check = (name, ok, detail = '') => out.push([name, !!ok, detail]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // the last look comes after a 300 ms pause: in the sandbox one frame of software WebGL can outlast the
  // whole wait, and the pause lets a short timer that is already due (a 0.24 s fade) run first
  const until = async (f, ms = 4000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(30); } await sleep(300); return !!f(); };
  const asked = new URLSearchParams(location.search).get('brand');
  const B = window.MWM_BRAND, root = document.documentElement;
  const accent = getComputedStyle(root).getPropertyValue('--accent').trim().toLowerCase();
  const homes = S.labels.filter((L) => L.kind === 'home');
  const sheets = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href'));
  if (!B) {
    const tag = asked ? `(?brand=${asked}, not a brand)` : '(no ?brand=)';
    check(`flag off ${tag}: the page carries no brand`, !root.hasAttribute('data-brand') && !document.querySelector('[data-branded]'));
    check(`flag off ${tag}: only the app's own stylesheet loads`, sheets.length === 1 && sheets[0] === 'src/style.css', sheets.join(', '));
    check(`flag off ${tag}: tab title is "Madeira Map"`, document.title === 'Madeira Map', document.title);
    check(`flag off ${tag}: the corner says Madeira beside the rooster`, $('top').querySelector('h1').textContent.trim() === 'Madeira' && !!$('top').querySelector('h1 img.logo'));
    check(`flag off ${tag}: default colours`, accent === '#ec8f3e', accent);
    check(`flag off ${tag}: no brand markers on the map`, homes.length === 0, `${homes.length}`);
    return out;
  }
  check('flag on: the page carries the brand', root.getAttribute('data-brand') === asked && B.id === asked, root.getAttribute('data-brand'));
  check('flag on: the brand stylesheet is in force', sheets.includes(B.css) && accent !== '#ec8f3e', `--accent ${accent}`);
  check('flag on: tab title names the brand', document.title === B.title, document.title);
  const meta = document.querySelector('meta[name="theme-color"]').getAttribute('content');
  check('flag on: the browser bar takes the brand colour', meta === B.themeColor, meta);
  for (const where of ['top', 'veil']) {
    const h = $(where).querySelector('[data-brand-name]');
    const words = [...h.querySelectorAll('[class^="wm"]')].map((s) => s.firstChild.textContent);
    check(`flag on: the ${where === 'top' ? 'corner' : 'welcome screen'} shows the wordmark, not "Madeira"`,
      words.join('|') === B.wordmark.join('|') && !h.querySelector('img') && h.getAttribute('aria-label') === B.name && !$(where).querySelector('.veil-bird'), words.join(' '));
  }
  // the wordmark keeps clear of the buttons on the right at this size
  const wm = $('top').querySelector('.brand').getBoundingClientRect(), act = document.querySelector('#top .actions').getBoundingClientRect();
  check('the wordmark fits beside the buttons', wm.right + 8 <= act.left && wm.left >= 0, `${Math.round(wm.right)} px vs ${Math.round(act.left)} px`);
  // the logo reads over bright cloud, sunset and night sea alike: on a solid enough plate, or (with no
  // plate) with a halo round its letters
  const corner = $('top').querySelector('.brand'), plate = getComputedStyle(corner).backgroundColor.match(/[\d.]+/g)?.map(Number) || [];
  const solid = plate.length >= 3 && (plate[3] ?? 1) >= 0.8, halo = getComputedStyle(corner.querySelector('.wm0')).textShadow;
  check('the logo reads over any sky (a plate or a halo)', solid || (halo && halo !== 'none'), `plate ${getComputedStyle(corner).backgroundColor}, letters ${halo}`);
  if (!solid) { // with no plate, a night map turns the logo light (body.dark, set from the sun)
    const lum = () => { const c = getComputedStyle(corner.querySelector('.wm0')).color.match(/[\d.]+/g).map(Number); return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; };
    const had = document.body.classList.contains('dark'), wmEl = corner.querySelector('.wm0'), tr = wmEl.style.transition;
    wmEl.style.transition = 'none';
    document.body.classList.remove('dark'); const day = lum(); document.body.classList.add('dark'); const night = lum();
    document.body.classList.toggle('dark', had); wmEl.style.transition = tr;
    check('at night the logo turns light, by day it is dark', night > 0.8 && day < 0.4, `day ${day.toFixed(2)}, night ${night.toFixed(2)}`);
  }
  // what opens under the corner starts below the plate: the rainy day card (full width on a phone)
  const line = $('top').querySelector('.brand').getBoundingClientRect(); // the corner, plate and all
  $('rainBtn').click(); await until(() => !$('rainCard').hidden, 5000); await sleep(500);
  const rc = $('rainCard'), rr = { left: rc.offsetLeft, right: rc.offsetLeft + rc.offsetWidth, top: rc.offsetTop }; // its resting place, not a frame of its motion
  const under = rr.left < line.right && rr.right > line.left;
  check('the rainy day card keeps clear of the plate', !under || rr.top >= line.bottom + 2, `card ${rr.left}-${rr.right} from ${rr.top} px, plate ${Math.round(line.left)}-${Math.round(line.right)} to ${Math.round(line.bottom)} px`);
  $('rainBtn').click(); // the button that opened it closes it
  check('the rainy day card closes again', await until(() => $('rainCard').hidden, 10000)); // software WebGL frames can hold up its 0.24 s fade
  if (!$('banner').hidden) {
    const bn = $('banner').getBoundingClientRect();
    const clear = bn.top >= line.bottom + 2 || bn.left >= line.right + 4;
    check('the banner keeps clear of the corner', clear, `banner ${Math.round(bn.left)},${Math.round(bn.top)} corner ends ${Math.round(line.right)},${Math.round(line.bottom)}`);
  }
  check('flag on: every brand place is on the map', homes.length === (B.places || []).length && homes.length > 0, `${homes.length} of ${(B.places || []).length}`);
  // a tap on a brand place flies there and picks it
  const r = S.view.renderer, real = r.render; r.render = (s, c) => c.updateMatrixWorld(); // cheap frames: a quick tap stays a tap
  try {
    // earlier checks may have left the camera anywhere: look at the first place from a little to its east
    const H = homes[0];
    S.rig.lookAt(H.pos.x + 3, H.pos.z, 22);
    await until(() => !S.rig.busy, 20000);
    const seen = (h) => h.a > 0.8 && h.x > 40 && h.x < innerWidth - 40 && h.y > 140 && h.y < innerHeight - 200;
    await until(() => homes.some(seen), 6000);
    const L = homes.filter(seen)[0];
    check('a brand place is visible to tap', !!L, homes.map((h) => `${h.ref.name} a=${(h.a ?? 0).toFixed(2)} at ${Math.round(h.x)},${Math.round(h.y)}`).join(', '));
    if (L) {
      const before = S.view.controls.target.clone();
      await tap(L.x, L.y);
      const top = document.elementFromPoint(L.x, L.y);
      const picked = await until(() => L.el.classList.contains('picked'), 3000);
      check(`tapping ${L.ref.name} picks it`, picked, picked ? '' : `on top at ${Math.round(L.x)},${Math.round(L.y)}: ${top && (top.id || top.className || top.tagName)}`);
      const moved = await until(() => S.view.controls.target.distanceTo(before) > 0.5, 6000);
      check(`tapping ${L.ref.name} flies the map to it`, moved, `${S.view.controls.target.distanceTo(before).toFixed(2)} km`);
      const named = await until(() => getComputedStyle(L.el.querySelector('.n')).opacity > 0.9, 3000);
      check(`${L.ref.name} shows its name`, named);
      // and opens its card: the hotel's photo, its name, Directions to it and the group's number
      const card = $('homeCard'), all = L.ref.hotels || [L.ref], o = all[0];
      const opened = await until(() => !card.hidden && card.querySelector('.title')?.textContent === o.name, 4000);
      check(`tapping ${L.ref.name} opens its card`, opened, card.hidden ? 'hidden' : card.querySelector('.title')?.textContent);
      if (opened) {
        const dir = card.querySelector('a.act.main'), call = card.querySelector('a[href^="tel:"]');
        check('the card leads to Google Maps directions to the hotel', dir && dir.href.startsWith('https://www.google.com/maps/dir/') && dir.href.includes(`${o.lat},${o.lon}`) && dir.target === '_blank', dir?.href);
        if (B.call) check('the card calls the group', call && call.getAttribute('href') === `tel:${B.call.tel}` && call.textContent === B.call.label && card.textContent.includes(B.call.number), call?.outerHTML);
        if (o.photo) check('the card shows the hotel\'s photo', card.querySelector('.ph img')?.getAttribute('src') === o.photo);
        const cr = card.getBoundingClientRect(), tl = $('timeline').getBoundingClientRect();
        check('the card sits on screen, above the timeline', cr.left >= 0 && cr.right <= innerWidth && cr.top >= 0 && cr.bottom <= tl.top + 1, `${Math.round(cr.left)},${Math.round(cr.top)} to ${Math.round(cr.right)},${Math.round(cr.bottom)}, timeline at ${Math.round(tl.top)}`);
        await until(() => !S.rig.busy, 20000);
        check('the hotel stays in view above its card', L.a > 0.5 && L.y > 0 && L.y < cr.top - 10 && L.x > 0 && L.x < innerWidth, `pin at ${Math.round(L.x)},${Math.round(L.y)} (a ${(L.a ?? 0).toFixed(2)}), card from ${Math.round(cr.top)}`);
        if (all.length > 1) { // a shared pin switches between its hotels, without flying anywhere
          const at = S.view.controls.target.clone();
          card.querySelector('.pick button[data-k="1"]').click();
          const sw = await until(() => card.querySelector('.title')?.textContent === all[1].name, 3000);
          check(`the card switches to ${all[1].name}`, sw && card.querySelector('a.act.main').href.includes(`${all[1].lat},${all[1].lon}`) && card.querySelector('.pick [aria-selected="true"]')?.textContent === all[1].name, card.querySelector('.title')?.textContent);
          await sleep(400);
          check('switching hotels keeps the map still', S.view.controls.target.distanceTo(at) < 1e-3, `${S.view.controls.target.distanceTo(at).toFixed(4)} km`);
        }
        card.querySelector('#homeClose').click();
        check('the card closes with its ×', await until(() => card.hidden, 10000) && !L.el.classList.contains('picked'));
        L.el.click(); await until(() => !card.hidden, 3000);
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        check('and with Escape', await until(() => card.hidden, 10000));
      }
    }
  } finally { r.render = real; }
  return out;
};
