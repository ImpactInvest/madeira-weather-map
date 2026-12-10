// In-page checks for the app icon (the rooster), shared by every browser runner
// (Chromium: icons.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app, inject this file, then  await window.__iconChecks()  ->  [[name, ok, detail], ...]
window.__iconChecks = async function () {
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const load = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  const pixels = (im) => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
  const links = [...document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]')];
  check('tab and home screen icons are declared', links.some((l) => l.rel === 'icon') && links.some((l) => l.rel === 'apple-touch-icon'), links.map((l) => l.getAttribute('href')).join(', '));
  for (const l of links) {
    const im = await load(l.href), want = l.rel === 'apple-touch-icon' ? 180 : parseInt(l.sizes.value, 10);
    check(`${l.getAttribute('href')} loads at its size`, im && im.naturalWidth === want && im.naturalHeight === want, im ? `${im.naturalWidth}x${im.naturalHeight}, want ${want}` : 'did not load');
    if (!im) continue;
    const d = pixels(im), n = d.length / 4; let colour = 0, clear = 0;
    for (let i = 0; i < n; i++) { const [r, g, b, a] = [d[4 * i], d[4 * i + 1], d[4 * i + 2], d[4 * i + 3]];
      if (a > 200 && Math.max(r, g, b) - Math.min(r, g, b) > 80) colour++; if (a < 255) clear++; }
    check(`${l.getAttribute('href')} shows the colourful rooster`, colour / n > 0.08, `${(100 * colour / n).toFixed(0)}% bright colour`);
    if (l.rel === 'apple-touch-icon') check('home screen icon is opaque (iOS paints see-through corners black)', clear === 0, `${clear} see-through pixels`);
    else check(`${l.getAttribute('href')} has a clear background, not a grey haze`, d[3] === 0 && d[4 * (n - 1) + 3] === 0, `corner alpha ${d[3]}, ${d[4 * (n - 1) + 3]}`);
  }
  // a partner brand (?brand=, brands/brands.js) puts its own logo in the corner instead of the rooster
  if (window.MWM_BRAND) check('with a brand, its logo takes the rooster\'s place, in the corner and on the welcome screen', !document.querySelector('#top .logo, .veil-bird') && !!document.querySelector('#top [data-branded]') && !!document.querySelector('#veil [data-branded]'));
  for (const [sel, size] of [['#top .logo', 26], ['.veil-bird', 0]].filter(() => !window.MWM_BRAND)) { // the rooster is not shown with a brand
    const el = document.querySelector(sel); if (!el) { check(`${sel} is on the page`, false); continue; }
    if (!el.complete) await new Promise((r) => { el.onload = el.onerror = r; });
    check(`${sel} shows the new rooster`, /rooster\.png$/.test(el.getAttribute('src')) && el.naturalWidth >= 252, `${el.getAttribute('src')} ${el.naturalWidth}px`);
    if (size) { const r = el.getBoundingClientRect(); check(`${sel} is ${size}px and square`, Math.abs(r.width - size) < 0.6 && Math.abs(r.height - size) < 0.6, `${r.width.toFixed(1)}x${r.height.toFixed(1)}`); }
  }
  const old = [...document.querySelectorAll('[src], [href]')].filter((e) => /rooster\.svg/.test(e.getAttribute('src') || e.getAttribute('href')));
  check('nothing points at the old rooster', old.length === 0, old.map((e) => e.tagName).join(', '));
  return out;
};
