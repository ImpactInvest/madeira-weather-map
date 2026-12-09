// Trail tickets inside the route card, one step at a time:
//   1 When   day and entry window (places come from SIMplifica; the map moves to that hour)
//   2 Who    hikers by the portal's own groups
//   3 You    the details SIMplifica asks for, so we can book for you the moment you pay
//   4 Pay    Apple Pay or Google Pay. The money is only held; we book on SIMplifica, then charge.
// This is a preview: no payment is taken and nothing is booked.
import {
  quote, euro, nextDays, skyAt, SKY_WORDS, PR1_OPTIONS, MAX_HIKERS, hm, dayOf,
  GROUPS, headcount, detailsProblem, previewAvailability, windowsWithPlaces, bookable,
} from './tickets.js';
import { TIMEZONE } from './config.js';

const STORE = 'mwm-tickets', ME = 'mwm-hiker';
const STEPS = ['when', 'who', 'you', 'pay'];
const TITLES = { when: 'Choose a time', who: 'Who is walking', you: 'Your details', pay: 'Check and pay' };
const fmtChip = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric' });
const fmtLong = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'long', day: 'numeric', month: 'long' });
const ua = navigator.userAgent;
const wallet = /iPhone|iPad|Macintosh/.test(ua) && !/Chrome|CriOS|Android|Firefox|FxiOS|Edg/.test(ua) ? 'Apple Pay' : 'Google Pay';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } }
function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* private mode */ } }
const sameTrail = (k, t) => k.code === t.code && k.island === t.island;
const PROBLEM_WORDS = { name: 'Your first and last name', email: 'An email address for the ticket', country: 'Your country', nif: 'A Portuguese tax number has 9 digits', agree: 'Please accept the trail rules' };

export function createTickets({ getData, setTime, demo = false }) {
  let host = null, trail = null, st = null;
  const places = new Map(); // trail|day|option -> Map(hours -> places left)
  const filled = new Set(); // windows a check marks as just sold out (simulateFull)

  // ---------- availability: from our server (SIMplifica); the fixed preview pattern in demo mode or offline
  // Map(hours -> places); Infinity where the portal could not tell us (confirmed when booking instead)
  const sources = new Map();
  async function fetchPlaces(day, option, fresh = false) {
    const key = `${trail.code}|${trail.island}|${day}|${option}`;
    if (!fresh && places.has(key)) return places.get(key);
    let m, source = 'preview';
    if (demo) m = previewAvailability(trail, day, option);
    else {
      try {
        const q = new URLSearchParams({ code: trail.code, island: trail.island, day, option });
        const r = await fetch(`/api/availability?${q}`, { cache: 'no-store' });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const body = await r.json();
        source = body.source;
        m = new Map(body.windows.map((w) => [w.h, w.left ?? Infinity]));
      } catch { // the portal is out of reach: offer the usual hours, and let the booking itself confirm the place
        source = 'unknown';
        m = new Map([...previewAvailability(trail, day, option).keys()].map((h) => [h, Infinity]));
      }
    }
    for (const f of filled) if (f.startsWith(`${key}|`)) m.set(Number(f.split('|').pop()), 0);
    places.set(key, m); sources.set(key, source);
    return m;
  }
  const placesNow = () => places.get(`${trail.code}|${trail.island}|${st.day}|${st.option}`);
  const unsure = () => sources.get(`${trail.code}|${trail.island}|${st.day}|${st.option}`) === 'unknown';
  const windows = () => { const p = placesNow(); return p ? windowsWithPlaces(trail, st.day, p, { need: headcount(st) }) : null; };

  // ---------- motion: the card grows and shrinks to its new content, which slides in from the side it comes from
  function sizeTo(h0) {
    if (reduced()) return;
    const h1 = host.scrollHeight;
    if (Math.abs(h1 - h0) < 1) return;
    host.style.height = `${h0}px`;
    void host.offsetHeight;
    host.classList.add('morph');
    host.style.height = `${h1}px`;
    clearTimeout(host._m);
    host._m = setTimeout(() => { host.classList.remove('morph'); host.style.height = ''; }, 420);
  }
  function morph(change, dir = 0) {
    if (!host) return;
    const h0 = host.offsetHeight;
    change();
    host.classList.remove('fwd', 'back', 'fresh'); void host.offsetWidth;
    host.classList.add(dir > 0 ? 'fwd' : dir < 0 ? 'back' : 'fresh');
    sizeTo(h0);
  }

  function mine() {
    const now = Date.now();
    return load(STORE, []).filter((k) => sameTrail(k, trail) && k.at + 3 * 3600000 > now).sort((a, b) => a.at - b.at)[0] || null;
  }

  // ---------- the views
  const PORTAL = 'https://simplifica.madeira.gov.pt/';
  function offerHtml() {
    if (!bookable(trail)) return `<p class="tixOff">Ticket sales aren't active for this route yet. Please check <a href="${PORTAL}" target="_blank" rel="noopener">SIMplifica</a>, the official booking site.</p>`;
    const k = mine();
    if (k) return `<button class="tixBtn mine" data-act="show"><span>Your booking</span><span class="v">${esc(fmtChip.format(k.at))}, ${hm(k.h)}</span></button>`;
    const q = quote(trail, { adults: 1, option: 'rija' });
    return `<button class="tixBtn" data-act="book"><span>Tickets</span><span class="v">from ${euro(q.each)}</span></button>`;
  }

  function navHtml(step) {
    const i = STEPS.indexOf(step);
    return `<div class="steps"><button class="backBtn" data-act="back" aria-label="Back">
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
      <b>${TITLES[step]}</b><span class="of">${i + 1} of ${STEPS.length}</span></div>`;
  }
  const nextBtn = (ok) => `<button class="tixBtn next" data-act="next" ${ok ? '' : 'disabled'}><span>Next</span></button>`;

  function whenHtml() {
    const data = getData(), days = nextDays(), wins = windows();
    if (wins && !wins.some((w) => w.h === st.h && w.ok)) st.h = wins.find((w) => w.ok)?.h ?? null;
    const chosen = wins?.find((w) => w.h === st.h);
    const sky = chosen ? skyAt(data, trail.ll[0], trail.ll[1], chosen.at) : null;
    const opt = trail.code === 'PR 1' && trail.island === 'Madeira'
      ? `<div class="seg" role="radiogroup">${PR1_OPTIONS.map((o) => `<button role="radio" data-opt="${o.id}" aria-checked="${o.id === st.option}" class="${o.id === st.option ? 'on' : ''}">${o.label}</button>`).join('')}</div>` : '';
    const dayChips = days.map((d, i) => `<button class="chip${d === st.day ? ' on' : ''}" data-day="${d}" aria-pressed="${d === st.day}">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : esc(fmtChip.format(Date.parse(`${d}T12:00:00Z`)))}</button>`).join('');
    const slotChips = !wins ? '<span class="none">Checking places</span>'
      : wins.length ? wins.map((w) => {
        const s = w.ok ? skyAt(data, trail.ll[0], trail.ll[1], w.at) : null;
        return `<button class="chip slot${w.h === st.h ? ' on' : ''}" data-h="${w.h}" ${w.ok ? '' : `disabled aria-label="${hm(w.h)}, full"`} aria-pressed="${w.h === st.h}">${hm(w.h)}${s ? `<i class="sky ${s}" aria-hidden="true"></i>` : ''}</button>`;
      }).join('')
        : '<span class="none">No times left on this day</span>';
    const line = st.gone ? 'That time has just filled up. Please choose another.'
      : sky ? `${SKY_WORDS[sky]} on the trail at ${hm(st.h)}.${unsure() ? ' Places are confirmed when you pay.' : ''}` : chosen ? `No forecast this far ahead yet.${unsure() ? ' Places are confirmed when you pay.' : ''}` : wins ? 'Pick an entry time.' : '';
    return `<div class="book">${navHtml('when')}
      ${opt}
      <div class="row days" role="group" aria-label="Day">${dayChips}</div>
      <div class="row slots" role="group" aria-label="Entry time">${slotChips}</div>
      <div class="skyline${st.gone ? ' warn' : ''}">${line}</div>
      ${nextBtn(st.h != null)}
    </div>`;
  }

  function whoHtml() {
    const q = quote(trail, { adults: st.adults, option: st.option });
    const n = headcount(st);
    const left = placesNow()?.get(st.h);
    const rows = GROUPS.map((g) => `<div class="hk"><span class="hl">${g.label}${g.sub ? `<span class="hs">${g.sub}</span>` : ''}</span>
      <span class="step"><button data-step="${g.key}" data-d="-1" aria-label="One fewer" ${st[g.key] <= g.min ? 'disabled' : ''}>−</button><b>${st[g.key]}</b><button data-step="${g.key}" data-d="1" aria-label="One more" ${n >= MAX_HIKERS || n >= (left ?? Infinity) ? 'disabled' : ''}>+</button></span></div>`).join('');
    return `<div class="book">${navHtml('who')}
      ${rows}
      <div class="sumline"><span>${n} ${n === 1 ? 'person' : 'people'}</span><b>${euro(q.total)}</b></div>
      ${nextBtn(true)}
    </div>`;
  }

  function youHtml() {
    const d = st.me, bad = st.tried ? detailsProblem(d) : null;
    const field = (key, label, attrs) => `<label class="fld${bad === key ? ' bad' : ''}"><span>${label}</span><input data-f="${key}" value="${esc(d[key] || '')}" ${attrs}></label>`;
    return `<div class="book">${navHtml('you')}
      ${field('name', 'Full name', 'autocomplete="name" autocapitalize="words" enterkeyhint="next"')}
      ${field('email', 'Email for the ticket', 'type="email" autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false" enterkeyhint="next"')}
      ${field('country', 'Country', 'autocomplete="country-name" autocapitalize="words" enterkeyhint="next"')}
      ${field('nif', 'Portuguese tax number, optional', 'inputmode="numeric" autocomplete="off" enterkeyhint="done"')}
      <label class="agree${bad === 'agree' ? ' bad' : ''}"><input type="checkbox" data-f="agree" ${d.agree ? 'checked' : ''}><span>I take responsibility for my own safety and conduct on the trail, and will follow IFCN's rules.</span></label>
      <div class="problem" role="status">${bad ? PROBLEM_WORDS[bad] : ''}</div>
      ${nextBtn(true)}
    </div>`;
  }

  function payHtml() {
    const q = quote(trail, { adults: st.adults, option: st.option });
    const w = windows()?.find((x) => x.h === st.h);
    const who = GROUPS.filter((g) => st[g.key]).map((g) => `${st[g.key]} ${g.label.toLowerCase()}`).join(', ');
    return `<div class="book">${navHtml('pay')}
      <dl class="review">
        <dt>When</dt><dd>${w ? esc(fmtLong.format(w.at)) : ''}, enter ${hm(st.h)} to ${hm(st.h + 0.5)}${st.option === 'full' && trail.code === 'PR 1' ? ', to Pico Ruivo' : ''}</dd>
        <dt>Who</dt><dd>${esc(who)}</dd>
        <dt>Ticket to</dt><dd>${esc(st.me.email)}</dd>
      </dl>
      <div class="pay">
        <div class="sum"><b>${euro(q.total)}</b><span>Trail fee ${euro(q.fee)}, booking ${euro(q.service)}</span></div>
        <button class="wallet" data-act="pay">Pay with ${wallet}</button>
      </div>
      <div class="fine">Your card is only held. We book your place on SIMplifica, the official portal, at once and charge you when it is confirmed; if it can't be booked, the hold is released. Preview: no payment is taken.</div>
    </div>`;
  }

  function doneHtml(k) {
    const n = (k.adults || 0) + (k.kids || 0) + (k.care || 0);
    return `<div class="ticket">
      <div class="okmark" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
      <div class="tk">
        <b>${esc(fmtLong.format(k.at))}</b>
        <span>Enter ${hm(k.h)} to ${hm(k.h + 0.5)}${k.option === 'full' ? ', to Pico Ruivo' : ''}, ${n} ${n === 1 ? 'person' : 'people'}, ${euro(k.total)}</span>
        <span class="ref">${esc(k.ref)}</span>
      </div>
      <div class="fine">IFCN emails the official ticket, with the QR code to show on the trail, to ${esc(k.email)}. Save it on your phone: there is often no signal up there. Preview: nothing was booked.</div>
      <button class="tixBtn done" data-act="close"><span>Done</span></button>
    </div>`;
  }

  const busyHtml = () => '<div class="ticket busyView"><div class="spin" aria-hidden="true"></div><div class="tk"><b>Booking your place</b><span>On SIMplifica, the official portal</span></div></div>';

  const VIEWS = { offer: offerHtml, when: whenHtml, who: whoHtml, you: youHtml, pay: payHtml, busy: busyHtml };
  function render(view, k) {
    st.view = view;
    host.dataset.view = view;
    host.innerHTML = view === 'done' ? doneHtml(k) : VIEWS[view]();
    if (view === 'when') { keepInView(host.querySelector('.days .on'), true); keepInView(host.querySelector('.slots .on'), true); }
  }
  // a chosen chip glides into view inside its row; the page never moves
  function keepInView(el, instant) {
    if (!el) return;
    const row = el.parentElement, l = el.offsetLeft - row.offsetLeft, r = l + el.offsetWidth;
    if (l < row.scrollLeft + 8 || r > row.scrollLeft + row.clientWidth - 8) {
      row.scrollTo({ left: Math.max(0, l - (row.clientWidth - el.offsetWidth) / 2), behavior: instant || reduced() ? 'auto' : 'smooth' });
    }
  }
  function rerender() { // the same step with new values, changed in place: nothing redraws, rows keep their scroll
    if (!host) return;
    const h0 = host.offsetHeight;
    const t = document.createElement('div');
    t.innerHTML = VIEWS[st.view]();
    patch(host, t);
    sizeTo(h0);
  }
  // change only what differs between the shown elements and the new ones, so chips, rows and fields stay put
  function patch(a, b) {
    const ak = [...a.childNodes], bk = [...b.childNodes];
    for (let i = 0; i < bk.length; i++) {
      const x = ak[i], y = bk[i];
      if (!x) { a.appendChild(y); continue; }
      if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName) { a.replaceChild(y, x); continue; }
      if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
      for (const at of [...x.attributes]) if (!y.hasAttribute(at.name)) x.removeAttribute(at.name);
      for (const at of [...y.attributes]) if (x.getAttribute(at.name) !== at.value) x.setAttribute(at.name, at.value);
      if (x.tagName === 'INPUT' && x !== document.activeElement && x.value !== y.value) x.value = y.value;
      patch(x, y);
    }
    for (let i = ak.length - 1; i >= bk.length; i--) ak[i].remove();
  }
  const go = (view, dir) => morph(() => render(view), dir);

  // the map keeps the time the person chose on the timeline: booking never changes the weather shown
  function showOnMap() {}
  async function loadDay() {
    const want = `${st.day}|${st.option}`;
    await fetchPlaces(st.day, st.option);
    if (!host || st.view !== 'when' || `${st.day}|${st.option}` !== want) return;
    rerender(); showOnMap();
  }
  // the other days load quietly in the background, so tapping one shows its times at once
  async function prefetch() {
    const t0 = trail;
    for (const day of nextDays()) { if (trail !== t0 || !host) return; await fetchPlaces(day, st.option); }
  }
  async function firstOpenDay() {
    for (const day of nextDays()) {
      st.day = day;
      await fetchPlaces(day, st.option);
      if (windows()?.some((w) => w.ok)) return;
    }
    st.day = nextDays()[0];
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'book') {
      st = { ...st, adults: 1, kids: 0, care: 0, option: 'rija', h: null, tried: false, gone: false, me: { agree: false, ...load(ME, {}) } };
      go('when', 1);
      firstOpenDay().then(() => { if (host && st.view === 'when') { rerender(); showOnMap(); } prefetch(); });
      return;
    }
    if (act === 'show') { const k = mine(); morph(() => render('done', k), 1); return; }
    if (act === 'close') { go('offer', -1); return; }
    if (act === 'back') { const i = STEPS.indexOf(st.view); go(i > 0 ? STEPS[i - 1] : 'offer', -1); return; }
    if (act === 'next') {
      if (st.view === 'you') {
        readFields(); st.tried = true;
        if (detailsProblem(st.me)) { rerender(); host.querySelector('.bad input')?.focus({ preventScroll: true }); return; }
        save(ME, { name: st.me.name, email: st.me.email, country: st.me.country }); // remembered for next time, on this device only
      }
      st.gone = false;
      go(STEPS[STEPS.indexOf(st.view) + 1], 1);
      return;
    }
    if (act === 'pay') { pay(b); return; }
    if (b.dataset.day) { st.day = b.dataset.day; st.h = null; st.gone = false; rerender(); keepInView(host.querySelector(`[data-day="${st.day}"]`)); loadDay(); return; }
    if (b.dataset.h) { st.h = Number(b.dataset.h); st.gone = false; rerender(); showOnMap(); keepInView(host.querySelector('.slots .on')); return; }
    if (b.dataset.opt) { // the other way of walking PR 1 has other hours: stay on the day if it still has room
      st.option = b.dataset.opt; st.h = null; rerender();
      const keep = st.day;
      fetchPlaces(st.day, st.option).then(async () => {
        if (!windows()?.some((w) => w.ok)) await firstOpenDay();
        if (!host || st.view !== 'when') return;
        rerender(); showOnMap(); if (st.day !== keep) keepInView(host.querySelector('.days .on'));
      });
      return;
    }
    if (b.dataset.step) {
      const g = GROUPS.find((x) => x.key === b.dataset.step);
      st[g.key] = Math.max(g.min, st[g.key] + Number(b.dataset.d));
      rerender();
    }
  }
  function readFields() {
    host.querySelectorAll('[data-f]').forEach((i) => { st.me[i.dataset.f] = i.type === 'checkbox' ? i.checked : i.value.trim(); });
  }
  function onInput(e) {
    if (!e.target.dataset?.f) return;
    readFields();
    if (st.tried) { // once Next was tried, the message follows the typing
      const bad = detailsProblem(st.me);
      host.querySelectorAll('.fld, .agree').forEach((l) => l.classList.toggle('bad', l.querySelector('[data-f]').dataset.f === bad));
      host.querySelector('.problem').textContent = bad ? PROBLEM_WORDS[bad] : '';
    }
  }
  function onKey(e) { // Return moves to the next field
    if (e.key !== 'Enter' || !e.target.dataset?.f || e.target.type === 'checkbox') return;
    e.preventDefault();
    const all = [...host.querySelectorAll('input[data-f]')], i = all.indexOf(e.target);
    if (all[i + 1] && all[i + 1].type !== 'checkbox') all[i + 1].focus({ preventScroll: true });
    else e.target.blur();
  }

  // Paying, in the real app: the wallet sheet (Stripe) authorises the total but does not charge it.
  // Our server checks the window again, books it on SIMplifica with these details, and only then
  // captures the money; if the booking fails, the authorisation is cancelled and nothing is charged.
  // The preview checks the window again, waits as a booking would, and keeps a sample booking.
  async function pay(btn) {
    btn.disabled = true; btn.classList.add('busy'); btn.textContent = 'Checking';
    await fetchPlaces(st.day, st.option, true);
    if (!host || st.view !== 'pay') return;
    const w = windows()?.find((x) => x.h === st.h);
    if (!w || !w.ok) { st.gone = true; go('when', -1); return; }
    const q = quote(trail, { adults: st.adults, option: st.option });
    morph(() => render('busy'), 1);
    const ref = `SAMPLE-${trail.code.replace(/\s|\./g, '')}-${st.day.replace(/-/g, '').slice(2)}-${hm(st.h).replace(':', '')}`;
    const k = { ref, code: trail.code, island: trail.island, name: trail.name, day: st.day, h: st.h, at: w.at, option: st.option, adults: st.adults, kids: st.kids, care: st.care, total: q.total, email: st.me.email };
    const code = trail.code;
    setTimeout(() => {
      if (!host || !trail || trail.code !== code || st.view !== 'busy') return;
      save(STORE, [...load(STORE, []).filter((x) => x.ref !== ref), k]);
      morph(() => render('done', k), 1);
    }, 1400);
  }

  // The phone's keyboard covers the bottom of the screen: the card rides up above it.
  const vv = window.visualViewport;
  function onViewport() {
    const card = host?.closest('#trailCard');
    if (!card || !vv) return;
    const kb = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    card.style.setProperty('--kb', `${kb > 80 ? kb : 0}px`);
    card.classList.toggle('kb', kb > 80);
  }
  vv?.addEventListener('resize', onViewport);

  return {
    attach(el, t) {
      host = el; trail = t; st = { view: 'offer', day: dayOf(Date.now()), h: null, adults: 1, kids: 0, care: 0, option: 'rija', me: {} };
      host.onclick = onClick; host.oninput = onInput; host.onchange = onInput; host.onkeydown = onKey;
      render('offer');
    },
    detach() { host?.closest('#trailCard')?.classList.remove('kb'); host = null; trail = null; },
    get view() { return st?.view; },
    // for the checks: the next look at this window finds it sold out, as if someone else just booked it
    simulateFull(day, h) { filled.add(`${trail.code}|${trail.island}|${day}|${st.option}|${h}`); },
    get state() { return st; },
  };
}
