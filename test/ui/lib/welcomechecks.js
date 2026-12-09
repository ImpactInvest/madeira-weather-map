// In-page checks for the welcome screen, shared by every browser runner (Chromium: welcome.e2e.cjs;
// WebKit, the Safari engine: webkit/run.py). Load the app, wait for it to be ready, inject this file,
// then  await window.__welcomeChecks()  ->  [[name, ok, detail], ...]
// What they prove: a different landscape photo of the island on each visit, the words on a frosted
// plate, and on lifting, the rooster and the name glide smoothly onto the ones in the corner.
window.__welcomeChecks = async function () {
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
  const S = window.__mwm, veil = document.getElementById('veil'), photo = document.getElementById('veilPhoto');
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

  // 3. the words sit on frosted glass
  const plate = getComputedStyle(veil.querySelector('.veil-plate'));
  const blur = plate.backdropFilter || plate.webkitBackdropFilter || '';
  check('the welcome words sit on a frosted plate', /blur/.test(blur) && /rgba/.test(plate.backgroundColor), `${blur} ${plate.backgroundColor}`);

  // 4. after loading, the veil is gone and the corner shows the rooster and the name
  const title = document.querySelector('#top .brand h1');
  for (let k = 0; k < 40 && getComputedStyle(title).opacity !== '1'; k++) await wait(50); // its fade may still be running
  check('after loading, the welcome screen is gone and the name is in the corner', getComputedStyle(veil).display === 'none' && getComputedStyle(title).opacity === '1', `veil ${getComputedStyle(veil).display}, name opacity ${getComputedStyle(title).opacity}`);

  // 5. replay the lift and watch the glide frame by frame
  const bird = veil.querySelector('.veil-birdbox'), name = veil.querySelector('.veil-name');
  const textRect = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
  const titleText = [...title.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
  // (software WebGL in a test sandbox is slow: draw nothing while timing the glide, as in the other checks)
  const render = S.view.renderer.render; S.view.renderer.render = (sc, cam) => cam.updateMatrixWorld();
  veil.style.display = ''; veil.classList.remove('gone', 'landed'); document.body.classList.remove('landed');
  bird.style.transform = name.style.transform = '';
  await frame(); await frame();
  const start = bird.getBoundingClientRect(), logo = title.querySelector('.logo').getBoundingClientRect();
  check('the rooster starts in the middle of the screen', Math.abs(start.left + start.width / 2 - innerWidth / 2) < 2, `${(start.left + start.width / 2).toFixed(1)} of ${innerWidth}`);
  const track = [], t0 = performance.now();
  let landedAt = 0, plateAt600 = null;
  const plateEl = veil.querySelector('.veil-plate'), words = veil.querySelector('.veil-hello');
  S.liftVeil();
  while (performance.now() - t0 < 1500) {
    await frame();
    if (plateAt600 === null && performance.now() - t0 > 600) plateAt600 = [+getComputedStyle(plateEl).opacity, +getComputedStyle(words).opacity];
    if (veil.classList.contains('landed')) { if (!landedAt) { landedAt = performance.now() - t0;
      const b = bird.getBoundingClientRect(), n = textRect(name), d = textRect(titleText);
      check('the rooster lands exactly on the corner rooster', Math.hypot(b.left - logo.left, b.top - logo.top) < 1 && Math.abs(b.width - logo.width) < 0.5, `off by ${b.left - logo.left}, ${b.top - logo.top}, ${b.width.toFixed(1)} vs ${logo.width.toFixed(1)} px`);
      check('the name lands exactly on the corner name', Math.hypot(n.left - d.left, n.top - d.top) < 1 && Math.abs(n.width - d.width) < 1.5, `off by ${(n.left - d.left).toFixed(2)}, ${(n.top - d.top).toFixed(2)}, ${n.width.toFixed(1)} vs ${d.width.toFixed(1)} px`);
    } } else { const b = bird.getBoundingClientRect(); track.push(Math.hypot(b.left - logo.left, b.top - logo.top)); }
  }
  const backs = track.filter((d, k) => k && d > track[k - 1] + 0.5).length;
  check('the rooster glides steadily toward the corner (never back)', track.length > 3 && backs === 0 && track[0] > 50, `${track.length} frames, from ${track[0]?.toFixed(0)} px, ${backs} steps back`);
  check('the plate and the words have faded while the rooster is still flying', plateAt600 && plateAt600[0] < 0.05 && plateAt600[1] < 0.05, `opacity at 0.6 s: plate ${plateAt600?.[0]}, words ${plateAt600?.[1]}`);
  check('it lands in about a second', landedAt > 900 && landedAt < 1400, `${landedAt.toFixed(0)} ms`);
  await wait(700);
  S.view.renderer.render = render;
  check('the welcome screen leaves the page again', getComputedStyle(veil).display === 'none' && getComputedStyle(title).opacity === '1', getComputedStyle(veil).display);
  return out;
};
