// In-page checks for the welcome screen, shared by every browser runner (Chromium: welcome.e2e.cjs;
// WebKit, the Safari engine: webkit/run.py). Load the app, wait for it to be ready, inject this file,
// then  await window.__welcomeChecks()  ->  [[name, ok, detail], ...]
// What they prove: a different landscape photo of the island on each visit, nothing over it but the
// rooster and a loading pulse in the middle and the name in its corner, and on lifting, the rooster
// glides smoothly onto the corner's rooster.
window.__welcomeChecks = async function () {
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const S = window.__mwm, veil = document.getElementById('veil'), photo = document.getElementById('veilPhoto');
  const PHOTOS = ['ponta', 'cliffs', 'peaks', 'cloudsea', 'lourenco'];
  // with a partner brand (?brand=, brands/brands.js) its logo plays the rooster: it sits in the middle
  // with the brand's welcome line, and glides onto the logo in the corner
  const B = window.MWM_BRAND;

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
  const bird = veil.querySelector('.veil-birdbox'), dots = veil.querySelector('.veil-dots');
  veil.style.display = ''; veil.classList.remove('gone', 'landed'); document.body.classList.remove('landed');
  bird.style.transform = '';
  await frame(); await frame(); await wait(400);
  // the welcome screen itself: the photo is left clear, the name already sits in its corner, above it
  const shown = [...veil.querySelectorAll('*')].filter((e) => e.getClientRects().length && +getComputedStyle(e).opacity > 0.05 && !e.closest('.veil-bg'))
    .filter((e) => !e.closest('.veil-birdbox') && !e.closest('.veil-dots') && e !== veil.querySelector('.veil-in') && !(B && e.matches('.veil-hello')));
  const words = veil.textContent.replace(/\s+/g, ''), allowed = B ? (B.wordmark.join('') + B.hello).replace(/\s+/g, '') : '';
  check(B ? 'over the photo only the brand logo, its welcome line and the loading pulse' : 'over the photo only the rooster and the loading pulse (no panel, no words)', shown.length === 0 && words === allowed, shown.map((e) => e.className || e.tagName).join(', ') || veil.textContent.trim());
  const tr = title.getBoundingClientRect(), z = +getComputedStyle(document.getElementById('top')).zIndex; // the veil lets taps through, so compare layers
  if (!B) check('"Madeira" shows in the top left during the welcome', getComputedStyle(title).opacity === '1' && z > +getComputedStyle(veil).zIndex && tr.left < 40 && tr.top < 70, `opacity ${getComputedStyle(title).opacity}, at ${tr.left.toFixed(0)},${tr.top.toFixed(0)}, layer ${z} over ${getComputedStyle(veil).zIndex}`);
  const logoEl = B ? title : title.querySelector('.logo'); // what waits in the corner
  const fly = (B && bird.querySelector('.wm0')) || bird, land = B ? title.querySelector('.wm0') : logoEl; // what lands on what
  check('the corner rooster waits for the flying one', getComputedStyle(logoEl).opacity === '0', getComputedStyle(logoEl).opacity);
  const start = bird.getBoundingClientRect(), logo = land.getBoundingClientRect();
  check('the rooster starts in the middle of the screen', Math.abs(start.left + start.width / 2 - innerWidth / 2) < 2 && Math.abs(start.top + start.height / 2 - innerHeight / 2) < innerHeight * 0.12, `${(start.left + start.width / 2).toFixed(1)} of ${innerWidth}, ${(start.top + start.height / 2).toFixed(0)} of ${innerHeight}`);
  const track = [], t0 = performance.now();
  let landedAt = 0, dotsAt600 = null;
  S.liftVeil();
  while (performance.now() - t0 < 1500) {
    await frame();
    if (dotsAt600 === null && performance.now() - t0 > 600) dotsAt600 = +getComputedStyle(dots).opacity;
    if (veil.classList.contains('landed')) { if (!landedAt) { landedAt = performance.now() - t0;
      const b = fly.getBoundingClientRect();
      check('the rooster lands exactly on the corner rooster', Math.hypot(b.left - logo.left, b.top - logo.top) < 1 && Math.abs(b.width - logo.width) < 0.5, `off by ${(b.left - logo.left).toFixed(2)}, ${(b.top - logo.top).toFixed(2)}, ${b.width.toFixed(1)} vs ${logo.width.toFixed(1)} px`);
    } } else { const b = fly.getBoundingClientRect(); track.push(Math.hypot(b.left - logo.left, b.top - logo.top)); }
  }
  const backs = track.filter((d, k) => k && d > track[k - 1] + 0.5).length;
  check('the rooster glides steadily toward the corner (never back)', track.length > 3 && backs === 0 && track[0] > 50, `${track.length} frames, from ${track[0]?.toFixed(0)} px, ${backs} steps back`);
  check('the loading pulse has faded while the rooster is still flying', dotsAt600 !== null && dotsAt600 < 0.05, `opacity at 0.6 s: ${dotsAt600}`);
  check('it lands in about a second', landedAt > 900 && landedAt < 1400, `${landedAt.toFixed(0)} ms`);
  await wait(700);
  S.view.renderer.render = render;
  check('the welcome screen leaves the page again', getComputedStyle(veil).display === 'none' && getComputedStyle(logoEl).opacity === '1', `${getComputedStyle(veil).display}, corner rooster ${getComputedStyle(logoEl).opacity}`);
  return out;
};
