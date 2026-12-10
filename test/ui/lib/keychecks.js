// In-page checks for the map key, the temperatures on the sunset spots and the rain wash, shared by
// every runner (Chromium: keys.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app with ?demo=1, inject this file, then   await window.__keyChecks({ tap })   ->   [[name, ok, detail], ...]
window.__keyChecks = async ({ tap } = {}) => {
  const $ = (id) => document.getElementById(id), S = window.__mwm, out = [];
  const check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms = 5000) => { const t = performance.now(); while (performance.now() - t < ms) { if (f()) return true; await sleep(40); } return !!f(); };
  const box = (el) => el.getBoundingClientRect();
  const centre = (el) => { const r = box(el); return [r.left + r.width / 2, r.top + r.height / 2]; };
  // the panel scrolls on a short screen, so only the sides count
  const within = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5;
  const inside = (a, b) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
  const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)) > 1;
  const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  const press = async (el) => { const [x, y] = centre(el); if (tap) await tap(x, y); else el.click(); };
  const r = S.view.renderer, real = r.render; r.render = (s, c) => c.updateMatrixWorld();
  const setT = (t) => { const el = $('time'); el.value = String(t); el.dispatchEvent(new Event('input')); };
  const t0 = S.t;
  try {
    for (let i = 0; i < 3; i++) esc();
    await sleep(400);
    // ---- the key, inside the Layers panel
    await press($('layersBtn'));
    await until(() => !$('layers').hidden && +getComputedStyle($('layers')).opacity > 0.95, 3000);
    await sleep(450);
    const panel = box($('layers'));
    const keys = [...$('layers').querySelectorAll('.sw .key')];
    check('every layer switch shows what its layer looks like', keys.length === 5 && keys.filter((k) => k.className !== 'key').every((k) => box(k).width > 6), `${keys.length} keys`);
    const scales = ['windKey', 'rainKey'].map($).filter((e) => !e.hidden);
    check('wind and rain have a scale', scales.length === (S.windOk ? 2 : 1) && !$('rainKey').hidden);
    // every piece of text in the panel sits inside it, and no two touch
    const texts = [...$('layers').querySelectorAll('.sw > span:first-child, .scale .name, .scale .ends span, .scale .ramp')].filter((e) => box(e).width > 0);
    const out1 = texts.filter((e) => !within(box(e), panel));
    check('the key fits inside the panel', !out1.length, out1.map((e) => e.textContent || e.className).join(', '));
    let clash = '';
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      if (texts[i].contains(texts[j]) || texts[j].contains(texts[i])) continue;
      if (overlap(box(texts[i]), box(texts[j]))) clash += `${texts[i].textContent || texts[i].className} / ${texts[j].textContent || texts[j].className}; `;
    }
    check('nothing in the key overlaps', !clash, clash);
    const glyphs = keys.filter((k) => k.className !== 'key').map((k) => { const b = box(k), row = box(k.closest('.sw')); return Math.abs((b.top + b.bottom) / 2 - (row.top + row.bottom) / 2); });
    check('the key glyphs sit centred on their rows', glyphs.every((d) => d < 1.5), glyphs.map((d) => d.toFixed(1)).join(' '));
    const names = [...$('layers').querySelectorAll('.sw > span:first-child')].map((e) => { const rg = document.createRange(); rg.selectNodeContents(e.lastChild); return Math.round(rg.getBoundingClientRect().left * 2) / 2; });
    check('the layer names line up', Math.max(...names) - Math.min(...names) < 0.6, names.join(' '));
    check('the panel is on the screen, and scrolls if it is taller', panel.top >= 0 && panel.bottom <= innerHeight + 0.5 && panel.right <= innerWidth + 0.5 && panel.left >= 0 && ($('layers').scrollHeight <= $('layers').clientHeight + 1 || getComputedStyle($('layers')).overflowY === 'auto'), `${Math.round(panel.left)},${Math.round(panel.top)} ${Math.round(panel.right)}`);
    // the webcam sky colours open with the webcams, and fold away again
    const fold = $('skyKey'), h0 = box(fold).height;
    await press($('lCams').closest('.sw'));
    const mid = []; for (let k = 0; k < 8; k++) { await sleep(40); mid.push(box(fold).height); }
    await until(() => box(fold).height > 20, 2000);
    await sleep(400);
    const h1 = box(fold).height;
    check('the webcam sky colours open with the webcams', $('lCams').checked && h0 < 1 && h1 > 20, `${h0.toFixed(0)} to ${h1.toFixed(0)} px`);
    const tr = getComputedStyle(fold), dur = tr.transitionProperty.split(',').map((x) => x.trim()).indexOf('max-height');
    const secs = dur >= 0 ? parseFloat(tr.transitionDuration.split(',')[dur]) : 0;
    // judged by its declared transition: a slow engine can skip every frame in between (the heights seen are in the detail)
    check('they open with a glide, not a jump', secs >= 0.2 && secs <= 0.45, `${secs}s; ${mid.map((h) => h.toFixed(0)).join(' ')}`);
    const sk = [...fold.querySelectorAll('.skies > span')];
    check('the four sky colours fit in the panel', sk.length === 4 && sk.every((e) => within(box(e), box($('layers')))));
    await press($('lCams').closest('.sw'));
    await until(() => box(fold).height < 1, 2000);
    check('they fold away with the webcams', !$('lCams').checked && box(fold).height < 1);

    // ---- temperatures on the sunset spots
    const spots = S.labels.filter((L) => L.kind === 'spot');
    check('temperatures start off', !$('lTemps').checked && spots.every((L) => !L.el.classList.contains('temp')));
    await press($('lTemps').closest('.sw'));
    await until(() => spots.some((L) => L.el.classList.contains('temp')), 2000);
    const txt = spots.map((L) => L.el.querySelector('.tv').textContent);
    check('every sunset spot shows its temperature', $('lTemps').checked && txt.every((t) => /^−?\d{1,2}°$/.test(t)), txt.slice(0, 6).join(' '));
    const temp = (id) => { const L = spots.find((q) => q.ref.id === id); return L ? parseInt(L.el.querySelector('.tv').textContent.replace('−', '-'), 10) : NaN; };
    check('a mountain top is colder than the coast', temp('arieiro') < temp('paul-do-mar') - 4, `Pico do Arieiro ${temp('arieiro')}°, Paul do Mar ${temp('paul-do-mar')}°`);
    // the pill holds its text: nothing is cut off
    await sleep(500);
    const cut = spots.filter((L) => L.a > 0.5).filter((L) => { const b = box(L.el.querySelector('.b')), t = box(L.el.querySelector('.tv')); return t.width > 0 && (t.left < b.left - 0.5 || t.right > b.right + 0.5); });
    check('each temperature fits in its pill', !cut.length, cut.map((L) => L.ref.name).join(', '));
    // the temperatures follow the timeline
    const d = S.data, before = spots.map((L) => L.el.querySelector('.tv').textContent).join();
    let changed = false;
    for (let k = 1; k < 24 && !changed; k += 3) { setT(d.times[Math.min(d.times.length - 1, Math.max(0, d.times.indexOf(d.times.find((t) => t >= t0)) + k))]); changed = spots.map((L) => L.el.querySelector('.tv').textContent).join() !== before; }
    check('the temperatures follow the time on the timeline', changed);
    setT(t0);
    // turning the spots off takes the temperatures with them; temperatures back on bring the spots
    await press($('lSpots').closest('.sw'));
    await sleep(100);
    check('switching the spots off switches the temperatures off', !$('lSpots').checked && !$('lTemps').checked && spots.every((L) => !L.el.classList.contains('temp')));
    await press($('lTemps').closest('.sw'));
    await sleep(100);
    check('switching temperatures on brings the spots back', $('lSpots').checked && $('lTemps').checked);
    await press($('lTemps').closest('.sw'));
    await sleep(100);
    check('the spots stay when only the temperatures go', $('lSpots').checked && !$('lTemps').checked && spots.every((L) => !L.el.classList.contains('temp')));
    esc(); await sleep(400);

    // ---- the rain wash: drawn on the ground and the sea where rain is expected, nowhere else
    {
      const v = S.view, cam = v.camera, gl = r.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const saved = { p: cam.position.clone(), t: v.controls.target.clone() };
      S.rig.cancel?.();
      v.controls.target.set(-10, 0, 8); cam.position.set(-10, 60, 30); cam.lookAt(v.controls.target); cam.updateProjectionMatrix();
      const frame = () => { real.call(r, v.scene, cam); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
      const n = 63;
      v.setRain(new Array(n).fill(0)); const dry = frame();
      v.setRain(new Array(n).fill(3)); const wet = frame();
      // rain only on the west half of the grid: the east half must stay as it was
      v.setRain(Array.from({ length: n }, (_, k) => (k % 9 < 3 ? 3 : 0))); const half = frame();
      let bluer = 0, cnt = 0, eastSame = 0, eastN = 0;
      for (let y = Math.floor(H * 0.3); y < H * 0.7; y += 4) for (let x = 0; x < W; x += 4) {
        const i = (y * W + x) * 4; cnt++;
        const db = (wet[i + 2] - wet[i]) - (dry[i + 2] - dry[i]); if (db > 6 || Math.abs(wet[i] - dry[i]) + Math.abs(wet[i + 1] - dry[i + 1]) > 20) bluer++;
        if (x > W * 0.8) { eastN++; if (Math.abs(half[i] - dry[i]) + Math.abs(half[i + 1] - dry[i + 1]) + Math.abs(half[i + 2] - dry[i + 2]) < 9) eastSame++; }
      }
      check('rain tints the land and the sea beneath it', bluer / cnt > 0.6, `${(100 * bluer / cnt).toFixed(0)}% of the view changes`);
      check('where no rain is expected, nothing changes', eastSame / eastN > 0.95, `${(100 * eastSame / eastN).toFixed(0)}% unchanged`);
      // the rain layer switch fades the wash too
      // (dry and switched-off frames back to back: the waves move between frames far apart)
      const on = v.cloudMat.uniforms.uRainOn; const keep = on.value; on.value = 0;
      v.setRain(new Array(n).fill(0)); const dry2 = frame();
      v.setRain(new Array(n).fill(3)); const off = frame(); on.value = keep;
      let same = 0, m = 0; for (let i = 0; i < off.length; i += 64) { m++; if (Math.abs(off[i] - dry2[i]) + Math.abs(off[i + 1] - dry2[i + 1]) + Math.abs(off[i + 2] - dry2[i + 2]) < 9) same++; }
      check('the rain switch takes the wash away', same / m > 0.95, `${(100 * same / m).toFixed(0)}% as dry`);
      cam.position.copy(saved.p); v.controls.target.copy(saved.t); cam.lookAt(saved.t); cam.updateProjectionMatrix(); v.controls.update();
      setT(t0);
      // let the page settle on cheap frames before handing the real renderer back, so the next check
      // (the welcome glide times its landing) does not start on a backlog of slow software frames
      await sleep(800);
    }
  } catch (e) {
    check('key checks ran to the end', false, e && e.message);
  } finally {
    r.render = real;
  }
  return out;
};
