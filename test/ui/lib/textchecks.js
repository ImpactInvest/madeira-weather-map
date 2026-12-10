// In-page checks for the reader's text size, the smoothed hiking routes and the Refresh now button,
// shared by every browser runner (Chromium: text.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app, inject this file, then  await window.__textChecks()  ->  [[name, ok, detail], ...]
window.__textChecks = async function () {
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const px = (el) => parseFloat(getComputedStyle(el).fontSize);
  const root = document.documentElement, body = document.body, title = document.querySelector('.brand h1');

  // the type is built on the reader's size: 1rem is it (17px is the iPhone's default, 16px a browser's)
  const ios = CSS.supports('font', '-apple-system-body') && CSS.supports('-webkit-touch-callout', 'none');
  const unit = px(root) / (ios ? 17 : 16);
  check('body text is 15 pt at the reader\'s text size', Math.abs(px(body) - 15 * unit) < 0.05, `${px(body)}px, root ${px(root)}px${ios ? ', iOS' : ''}`);
  check('the title is 22 pt at the reader\'s text size', Math.abs(px(title) - 22 * unit) < 0.05, `${px(title)}px`);
  const lh = parseFloat(getComputedStyle(title).lineHeight);
  check('leading keeps the HIG ratio', Math.abs(lh / px(title) - 28 / 22) < 0.01, `${lh}px over ${px(title)}px`);
  // a larger setting makes the text larger, held at 1.35x; a smaller one smaller, held at 0.85x
  const was = root.style.fontSize, base = px(title);
  root.style.fontSize = '20px'; await frame(); const bigger = px(title);
  root.style.fontSize = '40px'; await frame(); const huge = px(title);
  root.style.fontSize = '8px'; await frame(); const tiny = px(title);
  root.style.fontSize = was; await frame();
  const want20 = Math.min(22 * 20 / (ios ? 17 : 16), 22 * 1.35);
  check('a larger text setting enlarges the text', Math.abs(bigger - want20) < 0.05 && bigger > base, `${base}px to ${bigger}px, want ${want20.toFixed(2)}`);
  check('the largest settings are held at 1.35x, the smallest at 0.85x', Math.abs(huge - 29.7) < 0.05 && Math.abs(tiny - 18.7) < 0.05, `${tiny}px to ${huge}px`);
  check('the text is back to the reader\'s size', Math.abs(px(title) - base) < 0.01, `${px(title)}px`);

  // the Refresh now button: its name, and no time stamp beside it
  const btn = document.getElementById('reload');
  const layersOpen = !document.getElementById('layers').hidden;
  if (!layersOpen) document.getElementById('layersBtn').click();
  await new Promise((r) => setTimeout(r, 500));
  check('the options button reads "Refresh now"', btn.textContent.trim() === 'Refresh now', btn.textContent.trim());
  const upd = document.getElementById('update').textContent.replace(/\s+/g, ' ').trim();
  check('no last-updated time beside it', upd === 'Refresh now' && !/\d:\d\d|updated/i.test(upd), `"${upd}"`);
  if (!layersOpen) document.getElementById('layersBtn').click();
  await new Promise((r) => setTimeout(r, 500));

  // every hiking route is drawn as a curve: sampled every 30 m or less, with few sharp turns
  const T = window.__mwm.trails?.trails || [];
  let far = 0, sharp = 0, n = 0;
  for (const t of T) for (const l of t.lines) for (let i = 1; i < l.length; i++) {
    if (Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) > 0.03) far++;
    if (i < l.length - 1) {
      const u = [l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]], v = [l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]];
      const c = (u[0] * v[0] + u[1] * v[1]) / (Math.hypot(...u) * Math.hypot(...v)); n++;
      if (c < Math.cos(Math.PI / 4)) sharp++;
    }
  }
  check('every hiking route is drawn as a smooth curve', T.length >= 30 && far === 0 && sharp / n < 0.05, `${T.length} routes, ${n} bends, ${sharp} sharper than 45°, ${far} gaps over 30 m`);
  return out;
};
