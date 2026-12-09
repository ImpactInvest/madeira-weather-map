// In-page checks for trail tickets (the preview of buying the IFCN trail fee in the app, step by step),
// shared by every browser runner (Chromium: tickets.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app with ?demo=1, inject this file, then
//   await window.__ticketChecks({ tap })   ->   [[name, ok, detail], ...]
// tap(x, y) is the runner's own finger or mouse; the checks never fake a tap themselves.
// Typing is the one thing they do directly: they set a field's value and send its input event.
window.__ticketChecks = async function ({ tap } = {}) {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (cond, ms = 8000) => { const t0 = performance.now(); while (!cond() && performance.now() - t0 < ms) await wait(40); return cond(); };
  const { renderer } = S.view;
  const realRender = renderer.render.bind(renderer);
  renderer.render = (sc, c) => c.updateMatrixWorld(); // cheap frames: taps stay taps on a slow machine
  for (let i = 0; i < 3; i++) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  try { localStorage.removeItem('mwm-tickets'); localStorage.removeItem('mwm-hiker'); } catch { /* ignore */ }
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
  const tix = () => $('tix'), card = () => $('trailCard');
  const q = (sel) => tix().querySelector(sel);
  const text = (sel) => q(sel)?.textContent.trim() || '';
  const press = async (el, settle = 450) => { if (!el) { check("a control the next step needs is on screen", false, new Error().stack.split("\n")[2]?.trim()); return; } const r = el.getBoundingClientRect(); await tap(r.left + r.width / 2, r.top + r.height / 2); await wait(settle); };
  const step = () => text('.steps .of');
  const type = (key, v) => { const i = q(`[data-f="${key}"]`); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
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
  // the card's height eases over time when a step changes: sampled on the clock (a CSS transition's value
  // follows real time; the test machine's frames are slow)
  const grows = async (act) => {
    const h0 = card().offsetHeight, hs = [];
    let stop = false;
    const watch = (async () => { while (!stop) { hs.push([performance.now(), card().offsetHeight]); await wait(15); } })();
    await act(); await wait(900); stop = true; await watch;
    const h1 = card().offsetHeight, lo = Math.min(h0, h1), hi = Math.max(h0, h1);
    const mid = hs.filter(([, h]) => h > lo + 4 && h < hi - 4);
    const span = mid.length ? mid[mid.length - 1][0] - mid[0][0] : 0;
    return { ok: Math.abs(h1 - h0) > 30 && mid.length >= 3 && span >= 150, d: `${h0} to ${h1} px, ${mid.length} samples in between over ${Math.round(span)} ms` };
  };

  await open('PR 6');
  const btn = q('[data-act="book"]');
  check('a route card offers tickets with the price per hiker', btn && /Tickets/.test(btn.textContent) && /€6\.50/.test(btn.textContent), btn?.textContent.trim());

  // step 1: when
  const g1 = await grows(() => press(btn, 0));
  await until(() => q('.slots .chip.on'));
  check('Tickets opens step 1 of 4 and the card grows smoothly', step() === '1 of 4' && g1.ok, `${step()}; ${g1.d}`);
  const days = tix().querySelectorAll('.days .chip');
  check('two weeks of days to choose from, starting today', days.length === 14 && days[0].textContent === 'Today', `${days.length} days, first "${days[0]?.textContent}"`);
  check('an open entry time is chosen for you, so Next is ready', !!q('.slots .chip.on:not([disabled])') && !q('[data-act="next"]').disabled, text('.slots .on'));
  check('step 1 fits the screen', inside().length === 0, inside().join(', '));
  await press(q('.days .chip:nth-child(2)'));
  await until(() => q('.slots .chip.on'));
  const slots = [...tix().querySelectorAll('.slots .chip:not([disabled])')];
  const pick = slots[Math.min(2, slots.length - 1)];
  pick.scrollIntoView({ inline: 'center', block: 'nearest' }); await wait(300);
  const want = pick.dataset.h, t0 = S.t, dayEl = q('.days .chip.on');
  await press(pick);
  const chosen = q('.slots .chip.on');
  check('tapping an entry time chooses it in place: the same chip lights up, nothing is redrawn', chosen === pick && chosen?.dataset.h === want && q('.days .chip.on') === dayEl, `chose ${chosen?.textContent.trim()}`);
  check('choosing a time leaves the weather on the map alone', S.t === t0, `${t0} then ${S.t}`);
  const dchips = [...tix().querySelectorAll('.days .chip')], other = dchips[dchips.indexOf(dayEl) + 1];
  if (other) {
    await press(other); await until(() => q('.slots .chip'));
    check('tapping another day keeps the same day chips and the map time', q('.days .chip.on') === other && dchips.every((d) => d.isConnected) && S.t === t0, `${S.t === t0}`);
    await press(dayEl); await until(() => q('.slots .chip:not([disabled])'));
    const back = [...tix().querySelectorAll('.slots .chip:not([disabled])')].find((c) => c.dataset.h === want);
    if (back) await press(back);
  }
  check('the page itself never moved', scrollX === 0 && scrollY === 0 && document.documentElement.scrollTop === 0 && document.body.scrollTop === 0);

  // step 2: who
  await press(q('[data-act="next"]'));
  check('Next goes to step 2, who is walking', step() === '2 of 4' && tix().classList.contains('fwd'), step());
  await press(q('[data-step="adults"][data-d="1"]'));
  check('two over 12 cost two trail fees plus €2 each', text('.sumline b') === '€13.00', text('.sumline'));
  await press(q('[data-step="kids"][data-d="1"]'));
  await press(q('[data-step="care"][data-d="1"]'));
  check('children and people with a disability walk free', text('.sumline b') === '€13.00' && /4 people/.test(text('.sumline span')), text('.sumline'));
  check('never fewer than one over 12', q('[data-step="adults"][data-d="-1"]').disabled === false && q('[data-step="kids"][data-d="-1"]').disabled === false);
  check('step 2 fits the screen', inside().length === 0, inside().join(', '));
  await press(q('[data-act="back"]'));
  check('Back returns to step 1 with the same time', step() === '1 of 4' && q('.slots .chip.on')?.dataset.h === want && tix().classList.contains('back'), `${step()}, ${text('.slots .on')}`);
  await press(q('[data-act="next"]'));
  check('and forward again keeps the group', step() === '2 of 4' && text('.sumline b') === '€13.00', text('.sumline'));

  // step 3: you
  await press(q('[data-act="next"]'));
  check('step 3 asks what SIMplifica asks: name, email, country, tax number, the trail rules', step() === '3 of 4' && ['name', 'email', 'country', 'nif', 'agree'].every((k) => q(`[data-f="${k}"]`)), step());
  check('fields use 16 px text, so iPhone does not zoom in on them', getComputedStyle(q('[data-f="email"]')).fontSize === '16px', getComputedStyle(q('[data-f="email"]')).fontSize);
  await press(q('[data-act="next"]'));
  check('Next with empty details stays and says what is missing', step() === '3 of 4' && /name/i.test(text('.problem')) && q('.fld.bad [data-f="name"]'), text('.problem'));
  type('name', 'Ana Silva'); type('email', 'ana@example'); type('country', 'Portugal');
  check('the message follows the typing', /email/i.test(text('.problem')), text('.problem'));
  type('email', 'ana@example.com');
  await press(q('[data-f="agree"]'));
  check('step 3 fits the screen', inside().length === 0, inside().join(', '));
  await press(q('[data-act="next"]'));

  // step 4: pay
  check('with all details, Next goes to step 4', step() === '4 of 4', step() + ' ' + text('.problem'));
  check('the review shows the time, the group and where the ticket goes', /ana@example\.com/.test(text('.review')) && /over 12/.test(text('.review')), text('.review'));
  check('the total splits the trail fee and our booking fee', text('.sum b') === '€13.00' && /Trail fee €9\.00, booking €4\.00/.test(text('.sum span')), `${text('.sum b')} ${text('.sum span')}`);
  check('it says the card is only held until the booking is confirmed', /only held/.test(text('.fine')) && /hold is released/.test(text('.fine')));
  check('step 4 fits the screen', inside().length === 0, inside().join(', '));
  check('no text uses the long dash', !/—/.test(card().textContent));

  // the window fills up while paying: back to step 1, nothing taken
  S.tickets.simulateFull(S.tickets.state.day, Number(want));
  await press(q('[data-act="pay"]'), 0);
  await until(() => step() === '1 of 4');
  await wait(400);
  check('if the time fills up meanwhile, paying stops and asks for another time', step() === '1 of 4' && /just filled up/.test(text('.skyline')) && q(`.slots [data-h="${want}"]`)?.disabled, `${step()}: ${text('.skyline')}`);
  await press(q('[data-act="next"]')); await press(q('[data-act="next"]'));
  check('details are kept when going round again', step() === '3 of 4' && q('[data-f="email"]')?.value === 'ana@example.com', step());
  await press(q('[data-act="next"]'));
  await press(q('[data-act="pay"]'), 0);
  const busy = await until(() => q('.busyView'), 4000);
  const done = await until(() => q('.ticket .okmark'), 8000);
  await wait(500);
  let saved = []; try { saved = JSON.parse(localStorage.getItem('mwm-tickets') || '[]'); } catch { /* ignore */ }
  check('paying shows the booking in progress, then the booking', busy && done && saved.length === 1 && saved[0].email === 'ana@example.com', `${saved.length} saved`);
  check('it says where the official ticket goes', /ana@example\.com/.test(text('.ticket .fine')) && /Preview: nothing was booked/.test(text('.ticket .fine')));
  check('the booking fits the card', inside().length === 0, inside().join(', '));
  await press(q('[data-act="close"]'), 600);
  check('after Done, the card shows your booking instead of the offer', /Your booking/.test(text('.tixBtn')), text('.tixBtn'));

  // PR 1 is sold two ways, and the full ridge costs more
  await open('PR 1');
  await press(q('[data-act="book"]'), 700);
  await until(() => q('.slots .chip.on'));
  await press(q('[data-opt="full"]'));
  await until(() => q('.slots .chip.on'));
  await press(q('[data-act="next"]'));
  check('PR 1: the full ridge to Pico Ruivo costs €10.50 plus €2', text('.sumline b') === '€12.50', text('.sumline'));
  check('PR 1 card fits the screen', inside().length === 0, inside().join(', '));
  await press(q('[data-act="back"]')); await press(q('[data-act="back"]'));
  check('Back from step 1 returns to the offer', !!q('[data-act="book"]'));

  // a route the portal takes no bookings for offers no tickets
  await open('PR 9');
  check('a route SIMplifica takes no bookings for (PR 9) offers no tickets', !q('.tixBtn'), tix().innerHTML.slice(0, 60));
  const off = q('.tixOff'), link = off && off.querySelector('a');
  check('it says ticket sales are not active, with a link to SIMplifica opening in a new tab',
    !!off && /active/.test(off.textContent) && !!link && link.href.startsWith('https://simplifica.madeira.gov.pt') && link.target === '_blank', off ? off.textContent : 'missing');

  renderer.render = realRender;
  try { localStorage.removeItem('mwm-tickets'); localStorage.removeItem('mwm-hiker'); } catch { /* ignore */ }
  $('trailClose')?.click();
  await wait(400);
  if (!trailsWereOn && $('lTrails').checked) $('lTrails').click();
  return out;
};
