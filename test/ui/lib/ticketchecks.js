// In-page checks for trail tickets (the preview of buying the IFCN trail fee in the app), shared by
// every browser runner (Chromium: tickets.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app with ?demo=1, inject this file, then
//   await window.__ticketChecks({ tap })   ->   [[name, ok, detail], ...]
// tap(x, y) is the runner's own finger or mouse; the checks never fake a tap themselves.
window.__ticketChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms = 8000) => { const t0 = performance.now(); while (!cond() && performance.now() - t0 < ms) await wait(40); return cond(); };
  const { renderer } = S.view;
  const realRender = renderer.render.bind(renderer);
  renderer.render = (sc, c) => c.updateMatrixWorld(); // cheap frames: taps stay taps on a slow machine
  for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  try { localStorage.removeItem('mwm-tickets'); } catch { /* ignore */ }
  await wait(500);
  const trailsWereOn = $('lTrails').checked;
  if (!trailsWereOn) $('lTrails').click();
  const open = async (code) => {
    const L = S.labels.find((l) => l.kind === 'trail' && l.ref.code === code && l.ref.island === 'Madeira');
    if (S.selTrail === L.ref) return;
    L.el.onclick(); // setup only: opening a route card is covered by the route checks
    await until(() => $('tix')?.querySelector('.tixBtn'));
    await until(() => !S.rig.busy, 15000);
    await wait(500);
  };
  const press = async (el) => { const r = el.getBoundingClientRect(); await tap(r.left + r.width / 2, r.top + r.height / 2); };
  const card = () => $('trailCard'), tix = () => $('tix');
  const text = (sel) => tix().querySelector(sel)?.textContent.trim() || '';
  const inside = () => { // every piece of the card is on screen, above the timeline, and nothing spills sideways
    const c = card().getBoundingClientRect(), tl = $('timeline').getBoundingClientRect().top, bad = [];
    if (c.top < 0 || c.bottom > tl + 1 || c.left < 0 || c.right > innerWidth) bad.push(`card ${Math.round(c.left)},${Math.round(c.top)} to ${Math.round(c.right)},${Math.round(c.bottom)}`);
    for (const el of card().querySelectorAll('*')) {
      if (el.closest('.row')) continue; // the day and time rows scroll sideways inside the card
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > c.right + 1 || r.left < c.left - 1)) bad.push(el.className || el.tagName);
    }
    return bad;
  };

  await open('PR 6');
  const btn = tix().querySelector('[data-act="book"]');
  check('a route card offers tickets with the price per hiker', btn && /Tickets/.test(btn.textContent) && /€6\.50/.test(btn.textContent), btn?.textContent.trim());

  // opening the booking grows the card smoothly: its height eases over several frames, never in one jump
  // (sampled on the clock, not per frame: a CSS transition's value follows real time, and the test
  // machine's frames are slow)
  const h0 = card().offsetHeight, hs = [];
  let stop = false;
  const watch = (async () => { while (!stop) { hs.push([performance.now(), card().offsetHeight]); await wait(15); } })();
  await press(btn);
  await wait(900); stop = true; await watch;
  const h1 = card().offsetHeight;
  const mid = hs.filter(([, h]) => h > h0 + 4 && h < h1 - 4);
  const span = mid.length ? mid[mid.length - 1][0] - mid[0][0] : 0;
  check('the booking opens and the card grows smoothly', !!tix().querySelector('.book') && h1 > h0 + 80 && mid.length >= 3 && span >= 150, `${h0} to ${h1} px, ${mid.length} samples in between over ${Math.round(span)} ms`);

  const days = tix().querySelectorAll('.days .chip');
  check('two weeks of days to choose from, starting today', days.length === 14 && days[0].textContent === 'Today', `${days.length} days, first "${days[0]?.textContent}"`);
  check('an open entry time is chosen for you, so Pay is ready', !!tix().querySelector('.slots .chip.on:not([disabled])') && !tix().querySelector('[data-act="pay"]').disabled, text('.slots .on'));
  check('the card fits the screen with the booking open', inside().length === 0, inside().join(', '));

  // a later day and a time: the map moves to that hour when the forecast reaches it
  await press(tix().querySelector('.days .chip:nth-child(2)'));
  await wait(500);
  const slots = [...tix().querySelectorAll('.slots .chip:not([disabled])')];
  const pick = slots[Math.min(2, slots.length - 1)];
  pick.scrollIntoView({ inline: 'center', block: 'nearest' }); await wait(300);
  const want = pick.dataset.h;
  await press(pick);
  await wait(400);
  const chosen = tix().querySelector('.slots .chip.on');
  const at = new Intl.DateTimeFormat('en-GB', { timeZone: 'Atlantic/Madeira', hour: '2-digit', minute: '2-digit' }).format(S.t);
  check('tapping an entry time chooses it and moves the map to that hour', chosen?.dataset.h === want && at === chosen.textContent.trim(), `chose ${chosen?.textContent.trim()}, map at ${at}`);
  check('the forecast for that time is named in words', /forecast at|No forecast/.test(text('.skyline')), text('.skyline'));
  check('the page itself never moved', scrollX === 0 && scrollY === 0 && document.documentElement.scrollTop === 0 && document.body.scrollTop === 0);

  // hikers and the total
  await press(tix().querySelector('[data-step="adults"][data-d="1"]')); await wait(300);
  check('two adults cost two trail fees plus €2 each', text('.sum b') === '€13.00' && /€4\.00 booking/.test(text('.sum span')), `${text('.sum b')}, ${text('.sum span')}`);
  await press(tix().querySelector('[data-step="kids"][data-d="1"]')); await wait(300);
  check('children walk free', text('.sum b') === '€13.00' && tix().querySelector('[data-step="kids"]').parentElement.querySelector('b').textContent === '1', text('.sum b'));
  check('no fewer than one adult', tix().querySelector('[data-step="adults"][data-d="-1"]').disabled === false && (await (async () => { await press(tix().querySelector('[data-step="adults"][data-d="-1"]')); await wait(300); return tix().querySelector('[data-step="adults"][data-d="-1"]').disabled; })()), 'minus is off at one adult');
  check('no text uses the long dash', !/—/.test(card().textContent));

  // pay: a short wait, then a sample ticket that stays on the phone
  await press(tix().querySelector('[data-act="pay"]'));
  const paid = await until(() => tix().querySelector('.ticket'), 6000);
  await wait(500);
  let saved = []; try { saved = JSON.parse(localStorage.getItem('mwm-tickets') || '[]'); } catch { /* ignore */ }
  check('paying shows the ticket and keeps it on the device', paid && saved.length === 1 && saved[0].code === 'PR 6', `${saved.length} saved`);
  check('the ticket says plainly it is a sample', /Sample ticket: not valid/.test(text('.ticket .fine')));
  check('the ticket fits the card', inside().length === 0, inside().join(', '));
  await press(tix().querySelector('[data-act="close"]')); await wait(600);
  check('after Done, the card shows your ticket instead of the offer', /Your ticket/.test(text('.tixBtn')), text('.tixBtn'));

  // PR 1 is sold two ways, and the full ridge costs more
  await open('PR 1');
  await press(tix().querySelector('[data-act="book"]')); await wait(700);
  const before = text('.sum b');
  await press(tix().querySelector('[data-opt="full"]')); await wait(400);
  check('PR 1: the full ridge to Pico Ruivo costs €10.50 plus €2', before === '€6.50' && text('.sum b') === '€12.50', `${before} to ${text('.sum b')}`);
  check('PR 1 card fits the screen', inside().length === 0, inside().join(', '));

  renderer.render = realRender;
  try { localStorage.removeItem('mwm-tickets'); } catch { /* ignore */ }
  for (let i = 0; i < 2; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  $('trailClose')?.click();
  await wait(400);
  if (!trailsWereOn && $('lTrails').checked) $('lTrails').click();
  return out;
};
