// In-page checks for the welcome screen, shared by every browser runner (Chromium: welcome.e2e.cjs;
// WebKit, the Safari engine: webkit/run.py). Load the app, wait for it to be ready, inject this file,
// then  await window.__welcomeChecks()  ->  [[name, ok, detail], ...]
// What they prove: a different landscape photo of the island on each visit, nothing over it but the
// rooster and the name together in the middle (no loading indicator), the name set in the wordmark
// face, and on lifting, both glide smoothly onto the corner's rooster and name. With a partner brand
// (?brand=, brands/brands.js) its logo plays the rooster and the name: it sits in the middle with the
// brand's welcome line, and glides onto the logo in the corner.
window.__welcomeChecks = async function () {
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const S = window.__mwm, veil = document.getElementById('veil'), photo = document.getElementById('veilPhoto');
  const B = window.MWM_BRAND;
  const PHOTOS = ['ponta', 'cliffs', 'peaks', 'cloudsea', 'lourenco'];

  // 1. the photo: one of the five, loaded, landscape
  check('the welcome photo is one of the five', PHOTOS.includes(photo.dataset.photo), photo.dataset.photo);
  const src = (photo.style.backgroundImage.match(/url\("?([^")]+)/) || [])[1];
  const im = src && await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; });
  check('the welcome photo loads and is landscape', im && im.naturalWidth > im.naturalHeight && im.naturalWidth >= 1600, im ? `${src} ${im.naturalWidth}x${im.naturalHeight}` : `${src} did not load`);

  // 2. a different one each visit: run the page's own picker 60 times (fake element, real storage)
  const code = [...document.body.querySelectorAll('script')].map((s) => s.textContent).find((t) => t.includes('veilPhoto')); // the page's own, not this file
  const kept = localStorage.getItem('veilPhoto'), seen = [];
  const fake = { dataset: {}, style: {}, classList: { add() {} } };
  const doc = { getElementById: () => fake };
  function FakeImage() {}
  for (let k = 0; k < 60; k++) { new Function('document', 'Image', code)(doc, FakeImage); seen.push(fake.dataset.photo); }
  if (kept === null) localStorage.removeItem('veilPhoto'); else localStorage.setItem('veilPhoto', kept);
  const repeats = seen.filter((p, k) => k && p === seen[k - 1]).length;
  check('never the same photo twice in a row', repeats === 0, `${repeats} repeats in 60 visits`);
  check('every photo comes up', PHOTOS.every((p) => seen.includes(p)), [...new Set(seen)].join(', '));

  // 4. after loading, the veil is gone and the corner shows the rooster and the name
  const title = document.querySelector('#top .brand h1');
  for (let k = 0; k < 40 && getComputedStyle(title).opacity !== '1'; k++) await wait(50); // its fade may still be running
  check('after loading, the welcome screen is gone and the name is in the corner', getComputedStyle(veil).display === 'none' && getComputedStyle(title).opacity === '1', `veil ${getComputedStyle(veil).display}, name opacity ${getComputedStyle(title).opacity}`);

  // 5. replay the lift and watch the glide frame by frame
  // (software WebGL in a test sandbox is slow: draw nothing while timing the glide, as in the other checks)
  const render = S.view.renderer.render; S.view.renderer.render = (sc, cam) => cam.updateMatrixWorld();
  const bird = veil.querySelector('.veil-birdbox'), word = veil.querySelector('.veil-word');
  if (word) word.style.transform = word.style.opacity = '';
  veil.style.display = ''; veil.classList.remove('gone', 'landed'); document.body.classList.remove('landed');
  bird.style.transform = '';
  await frame(); await frame(); await wait(400);
  // the welcome screen itself: the photo is left clear, the name already sits in its corner, above it
  const shown = [...veil.querySelectorAll('*')].filter((e) => e.getClientRects().length && +getComputedStyle(e).opacity > 0.05 && !e.closest('.veil-bg'))
    .filter((e) => !e.closest('.veil-birdbox') && !e.closest('.veil-word') && e !== veil.querySelector('.veil-in') && !(B && e.matches('.veil-hello')));
  if (B) {
    const words = veil.textContent.replace(/\s+/g, ''), allowed = (B.wordmark.join('') + B.hello).replace(/\s+/g, '');
    check('over the photo only the brand logo and its welcome line (no panel, no loading indicator)', shown.length === 0 && words === allowed && !word && !veil.querySelector('.veil-dots'), shown.map((e) => e.className || e.tagName).join(', ') || veil.textContent.trim());
    return brandGlide(out, check, wait, frame, S, veil, bird, title, render);
  }
  check('over the photo only the rooster and the name (no panel, no loading indicator)', shown.length === 0 && veil.textContent.trim() === 'Madeira' && !veil.querySelector('.veil-dots'), shown.map((e) => e.className || e.tagName).join(', ') || veil.textContent.trim());
  const logoEl = title.querySelector('.logo'), nameEl = title.querySelector('.name');
  check('the corner rooster and name wait for the flying ones', getComputedStyle(logoEl).opacity === '0' && getComputedStyle(nameEl).opacity === '0', `${getComputedStyle(logoEl).opacity}, ${getComputedStyle(nameEl).opacity}`);
  const start = bird.getBoundingClientRect(), ws = word.getBoundingClientRect(), logo = logoEl.getBoundingClientRect(), name = nameEl.getBoundingClientRect();
  const midY = (start.top + ws.bottom) / 2;
  check('the rooster and the name sit together in the middle of the screen', Math.abs(start.left + start.width / 2 - innerWidth / 2) < 2 && Math.abs(ws.left + ws.width / 2 - innerWidth / 2) < 2 && ws.top >= start.bottom - 2 && ws.top - start.bottom < 40 && Math.abs(midY - innerHeight / 2) < innerHeight * 0.1 && ws.left >= 0 && ws.right <= innerWidth,
    `rooster ${(start.left + start.width / 2).toFixed(1)}, name ${(ws.left + ws.width / 2).toFixed(1)} of ${innerWidth}; gap ${(ws.top - start.bottom).toFixed(0)} px; middle at ${midY.toFixed(0)} of ${innerHeight}`);
  await document.fonts.ready;
  check('the name is set in the wordmark face', document.fonts.check('600 40px "Cormorant Garamond"') && /Cormorant/.test(getComputedStyle(word).fontFamily) && getComputedStyle(word).fontFamily === getComputedStyle(nameEl).fontFamily, getComputedStyle(word).fontFamily.split(',')[0]);
  const track = [], wtrack = [], t0 = performance.now();
  let landedAt = 0;
  S.liftVeil();
  while (performance.now() - t0 < 1500) {
    await frame();
    if (veil.classList.contains('landed')) { if (!landedAt) { landedAt = performance.now() - t0;
      const b = bird.getBoundingClientRect(), w = word.getBoundingClientRect();
      check('the rooster lands exactly on the corner rooster', Math.hypot(b.left - logo.left, b.top - logo.top) < 1 && Math.abs(b.width - logo.width) < 0.5, `off by ${(b.left - logo.left).toFixed(2)}, ${(b.top - logo.top).toFixed(2)}, ${b.width.toFixed(1)} vs ${logo.width.toFixed(1)} px`);
      check('the name lands exactly on the corner name', Math.hypot(w.left - name.left, w.top - name.top) < 1 && Math.abs(w.width - name.width) < 0.5 && Math.abs(w.height - name.height) < 1, `off by ${(w.left - name.left).toFixed(2)}, ${(w.top - name.top).toFixed(2)}, ${w.width.toFixed(1)}x${w.height.toFixed(1)} vs ${name.width.toFixed(1)}x${name.height.toFixed(1)} px`);
    } } else { const b = bird.getBoundingClientRect(), w = word.getBoundingClientRect(); track.push(Math.hypot(b.left - logo.left, b.top - logo.top)); wtrack.push(Math.hypot(w.left - name.left, w.top - name.top)); }
  }
  const backs = track.filter((d, k) => k && d > track[k - 1] + 0.5).length, wbacks = wtrack.filter((d, k) => k && d > wtrack[k - 1] + 0.5).length;
  check('the rooster glides steadily toward the corner (never back)', track.length > 3 && backs === 0 && track[0] > 50, `${track.length} frames, from ${track[0]?.toFixed(0)} px, ${backs} steps back`);
  check('the name glides steadily toward the corner (never back)', wtrack.length > 3 && wbacks === 0 && wtrack[0] > 50, `${wtrack.length} frames, from ${wtrack[0]?.toFixed(0)} px, ${wbacks} steps back`);
  check('it lands in about a second', landedAt > 900 && landedAt < 1400, `${landedAt.toFixed(0)} ms`);
  await wait(700);
  S.view.renderer.render = render;
  check('the welcome screen leaves the page again', getComputedStyle(veil).display === 'none' && getComputedStyle(logoEl).opacity === '1' && getComputedStyle(nameEl).opacity === '1', `${getComputedStyle(veil).display}, corner rooster ${getComputedStyle(logoEl).opacity}, name ${getComputedStyle(nameEl).opacity}`);
  return out;
};

// with a brand: its logo in the middle glides onto the logo in the corner, steadily, in about a second
async function brandGlide(out, check, wait, frame, S, veil, bird, title, render) {
  const fly = bird.querySelector('.wm0') || bird, land = title.querySelector('.wm0');
  check('the corner logo waits for the flying one', getComputedStyle(title).opacity === '0', getComputedStyle(title).opacity);
  const start = bird.getBoundingClientRect(), logo = land.getBoundingClientRect();
  check('the logo starts in the middle of the screen', Math.abs(start.left + start.width / 2 - innerWidth / 2) < 2 && Math.abs(start.top + start.height / 2 - innerHeight / 2) < innerHeight * 0.12, `${(start.left + start.width / 2).toFixed(1)} of ${innerWidth}, ${(start.top + start.height / 2).toFixed(0)} of ${innerHeight}`);
  const track = [], t0 = performance.now();
  let landedAt = 0;
  S.liftVeil();
  while (performance.now() - t0 < 1500) {
    await frame();
    if (veil.classList.contains('landed')) { if (!landedAt) { landedAt = performance.now() - t0;
      const b = fly.getBoundingClientRect();
      check('the logo lands exactly on the corner logo', Math.hypot(b.left - logo.left, b.top - logo.top) < 1 && Math.abs(b.width - logo.width) < 0.5, `off by ${(b.left - logo.left).toFixed(2)}, ${(b.top - logo.top).toFixed(2)}, ${b.width.toFixed(1)} vs ${logo.width.toFixed(1)} px`);
    } } else { const b = fly.getBoundingClientRect(); track.push(Math.hypot(b.left - logo.left, b.top - logo.top)); }
  }
  const backs = track.filter((d, k) => k && d > track[k - 1] + 0.5).length;
  check('the logo glides steadily toward the corner (never back)', track.length > 3 && backs === 0 && track[0] > 50, `${track.length} frames, from ${track[0]?.toFixed(0)} px, ${backs} steps back`);
  check('it lands in about a second', landedAt > 900 && landedAt < 1400, `${landedAt.toFixed(0)} ms`);
  await wait(700);
  S.view.renderer.render = render;
  check('the welcome screen leaves the page again', getComputedStyle(veil).display === 'none' && getComputedStyle(title).opacity === '1', `${getComputedStyle(veil).display}, corner logo ${getComputedStyle(title).opacity}`);
  return out;
}
