// Trail tickets inside the route card: pick a day, an entry time and how many walk, pay with
// Apple Pay or Google Pay, and keep the ticket on the phone for the trail (no signal up there).
// Picking a time moves the map to that hour, so you see the clouds over the route before you pay.
// This is a preview: no payment is taken and the ticket is a sample.
import {
  quote, euro, nextDays, openWindows, skyAt, SKY_WORDS, PR1_OPTIONS, MAX_HIKERS, hm, dayOf,
} from './tickets.js';
import { TIMEZONE } from './config.js';

const STORE = 'mwm-tickets';
const fmtChip = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'short', day: 'numeric' });
const fmtLong = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'long', day: 'numeric', month: 'long' });
const ua = navigator.userAgent;
const wallet = /iPhone|iPad|Macintosh/.test(ua) && !/Chrome|CriOS|Android|Firefox|FxiOS|Edg/.test(ua) ? 'Apple Pay' : 'Google Pay';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function load() { try { return JSON.parse(localStorage.getItem(STORE) || '[]'); } catch { return []; } }
function save(list) { try { localStorage.setItem(STORE, JSON.stringify(list)); } catch { /* private mode */ } }
const sameTrail = (k, t) => k.code === t.code && k.island === t.island;

// a sample code drawn like a QR (finder squares and modules from the reference): it is not a real ticket
function drawCode(canvas, ref) {
  const n = 25, px = 4, ctx = canvas.getContext('2d');
  canvas.width = canvas.height = (n + 4) * px;
  ctx.fillStyle = '#fbf1e1'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#2a2116';
  let s = 2166136261; for (const c of ref) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  const rnd = () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296;
  const finder = (x, y) => x < 8 && y < 8 || x >= n - 8 && y < 8 || x < 8 && y >= n - 8;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let on;
    if (finder(x, y)) {
      const fx = x < 8 ? x : x - (n - 7), fy = y < 8 ? y : y - (n - 7);
      on = fx >= 0 && fy >= 0 && fx < 7 && fy < 7 && (fx === 0 || fy === 0 || fx === 6 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4));
    } else on = rnd() < 0.5;
    if (on) ctx.fillRect((x + 2) * px, (y + 2) * px, px, px);
  }
}

export function createTickets({ getData, setTime }) {
  let host = null, trail = null, st = null;

  // the card grows and shrinks to its new content instead of jumping
  function morph(change) {
    if (!host) return;
    const h0 = host.offsetHeight;
    change();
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

  function mine() {
    const now = Date.now();
    return load().filter((k) => sameTrail(k, trail) && k.at + 3 * 3600000 > now).sort((a, b) => a.at - b.at)[0] || null;
  }

  function pickFirstOpen() {
    for (const day of nextDays()) {
      const w = openWindows(trail, day, { option: st.option }).find((x) => x.ok);
      if (w) { st.day = day; st.h = w.h; return; }
    }
    st.day = nextDays()[0]; st.h = null;
  }

  function offerHtml() {
    const k = mine();
    if (k) return `<button class="tixBtn mine" data-act="show"><span>Your ticket</span><span class="v">${esc(fmtChip.format(k.at))}, ${hm(k.h)}</span></button>`;
    const q = quote(trail, { adults: 1, option: 'rija' });
    return `<button class="tixBtn" data-act="book"><span>Tickets</span><span class="v">from ${euro(q.each)}</span></button>`;
  }

  function bookHtml() {
    const data = getData(), days = nextDays();
    const wins = openWindows(trail, st.day, { option: st.option });
    if (!wins.some((w) => w.h === st.h && w.ok)) st.h = wins.find((w) => w.ok)?.h ?? null;
    const q = quote(trail, { adults: st.adults, option: st.option });
    const chosen = wins.find((w) => w.h === st.h);
    const sky = chosen ? skyAt(data, trail.ll[0], trail.ll[1], chosen.at) : null;
    const dayChips = days.map((d, i) => `<button class="chip${d === st.day ? ' on' : ''}" data-day="${d}" aria-pressed="${d === st.day}">${i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : esc(fmtChip.format(Date.parse(`${d}T12:00:00Z`)))}</button>`).join('');
    const slotChips = wins.length
      ? wins.map((w) => {
        const s = w.ok ? skyAt(data, trail.ll[0], trail.ll[1], w.at) : null;
        return `<button class="chip slot${w.h === st.h ? ' on' : ''}" data-h="${w.h}" ${w.ok ? '' : 'disabled aria-label="' + hm(w.h) + ', full"'} aria-pressed="${w.h === st.h}">${hm(w.h)}${s ? `<i class="sky ${s}" aria-hidden="true"></i>` : ''}</button>`;
      }).join('')
      : '<span class="none">No times left on this day</span>';
    const opt = trail.code === 'PR 1' && trail.island === 'Madeira'
      ? `<div class="seg" role="radiogroup">${PR1_OPTIONS.map((o) => `<button role="radio" data-opt="${o.id}" aria-checked="${o.id === st.option}" class="${o.id === st.option ? 'on' : ''}">${o.label}</button>`).join('')}</div>` : '';
    const stepper = (key, label, sub, min) => `<div class="hk"><span class="hl">${label}${sub ? `<span class="hs">${sub}</span>` : ''}</span>
      <span class="step"><button data-step="${key}" data-d="-1" aria-label="One fewer" ${st[key] <= min ? 'disabled' : ''}>−</button><b>${st[key]}</b><button data-step="${key}" data-d="1" aria-label="One more" ${st.adults + st.kids >= MAX_HIKERS ? 'disabled' : ''}>+</button></span></div>`;
    return `<div class="book">
      ${opt}
      <div class="row days" role="group" aria-label="Day">${dayChips}</div>
      <div class="row slots" role="group" aria-label="Entry time">${slotChips}</div>
      <div class="skyline">${sky ? `${SKY_WORDS[sky]} at ${hm(st.h)}. The map shows that hour.` : chosen ? 'No forecast this far ahead yet.' : 'Pick an entry time.'}</div>
      ${stepper('adults', 'Adults', '', 1)}
      ${stepper('kids', 'Children', '12 and under, free', 0)}
      <div class="pay">
        <div class="sum"><b>${euro(q.total)}</b><span>Includes ${euro(q.service)} booking fee</span></div>
        <button class="wallet" data-act="pay" ${st.h == null ? 'disabled' : ''}>Pay with ${wallet}</button>
      </div>
      <div class="fine">Preview: no payment is taken. Fees go to IFCN, the forest service. No refunds unless the trail closes.</div>
    </div>`;
  }

  function ticketHtml(k) {
    const who = `${k.adults} adult${k.adults > 1 ? 's' : ''}${k.kids ? `, ${k.kids} child${k.kids > 1 ? 'ren' : ''}` : ''}`;
    return `<div class="ticket">
      <canvas class="qr" aria-label="Sample ticket code"></canvas>
      <div class="tk">
        <b>${esc(fmtLong.format(k.at))}</b>
        <span>Enter ${hm(k.h)} to ${hm(k.h + 0.5)}${k.option === 'full' ? ', to Pico Ruivo' : ''}</span>
        <span>${who}, ${euro(k.total)}</span>
        <span class="ref">${esc(k.ref)}</span>
      </div>
      <div class="fine">Sample ticket: not valid on the trail. Saved on this phone, it works without signal. Show it if the forest police ask.</div>
      <button class="tixBtn done" data-act="close"><span>Done</span></button>
    </div>`;
  }

  function render(view, k) {
    st.view = view;
    host.innerHTML = view === 'book' ? bookHtml() : view === 'ticket' ? ticketHtml(k) : offerHtml();
    if (view === 'ticket') drawCode(host.querySelector('canvas'), k.ref);
    host.dataset.view = view;
    const on = host.querySelector('.days .on'); if (on && view === 'book') keepInView(on);
    const slot = host.querySelector('.slots .on'); if (slot && view === 'book') keepInView(slot);
  }
  // a chosen chip glides into view inside its row; the page never moves
  function keepInView(el) {
    const row = el.parentElement, l = el.offsetLeft - row.offsetLeft, r = l + el.offsetWidth;
    if (l < row.scrollLeft + 8 || r > row.scrollLeft + row.clientWidth - 8) {
      row.scrollTo({ left: Math.max(0, l - (row.clientWidth - el.offsetWidth) / 2), behavior: reduced() ? 'auto' : 'smooth' });
    }
  }
  function rerender() { // the same view with new values: keep each row's scroll where it was
    const keep = [...host.querySelectorAll('.row')].map((r) => r.scrollLeft);
    morph(() => { render('book'); host.querySelectorAll('.row').forEach((r, i) => { r.scrollLeft = keep[i] ?? 0; }); });
  }

  // the map follows the chosen entry time, when the forecast reaches it
  function showOnMap() {
    const w = st.h == null ? null : openWindows(trail, st.day, { option: st.option }).find((x) => x.h === st.h), d = getData();
    if (w && d && w.at >= d.times[0] && w.at <= d.times[d.times.length - 1]) setTime(w.at);
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.act === 'book') { st = { ...st, adults: 1, kids: 0, option: 'rija' }; pickFirstOpen(); morph(() => render('book')); fadeIn(); showOnMap(); return; }
    if (b.dataset.act === 'show') { morph(() => render('ticket', mine())); fadeIn(); return; }
    if (b.dataset.act === 'close') { morph(() => render('offer')); fadeIn(); return; }
    if (b.dataset.act === 'pay') return pay(b);
    if (b.dataset.day) { st.day = b.dataset.day; st.h = null; const w = openWindows(trail, st.day, { option: st.option }).find((x) => x.ok); if (w) st.h = w.h; rerender(); showOnMap(); keepInView(host.querySelector(`[data-day="${st.day}"]`)); return; }
    if (b.dataset.h) {
      st.h = Number(b.dataset.h); rerender(); showOnMap();
      keepInView(host.querySelector('.slots .on'));
      return;
    }
    if (b.dataset.opt) { st.option = b.dataset.opt; rerender(); showOnMap(); return; }
    if (b.dataset.step) {
      const k = b.dataset.step; st[k] = Math.max(k === 'adults' ? 1 : 0, Math.min(MAX_HIKERS, st[k] + Number(b.dataset.d)));
      if (st.adults + st.kids > MAX_HIKERS) st[k] = MAX_HIKERS - (k === 'adults' ? st.kids : st.adults);
      rerender();
    }
  }
  function fadeIn() { host.classList.remove('fresh'); void host.offsetWidth; host.classList.add('fresh'); }

  // Preview: the wallet sheet would open here (Stripe's Express Checkout). We wait a moment, as a
  // real payment does, then keep a sample ticket.
  function pay(btn) {
    btn.disabled = true; btn.classList.add('busy'); btn.textContent = 'Paying';
    const w = openWindows(trail, st.day, { option: st.option }).find((x) => x.h === st.h);
    const q = quote(trail, { adults: st.adults, option: st.option });
    const ref = `SAMPLE-${trail.code.replace(/\s|\./g, '')}-${st.day.replace(/-/g, '').slice(2)}-${hm(st.h).replace(':', '')}`;
    const k = { ref, code: trail.code, island: trail.island, name: trail.name, day: st.day, h: st.h, at: w ? w.at : Date.now(), option: st.option, adults: st.adults, kids: st.kids, total: q.total };
    setTimeout(() => {
      if (!host || !trail || trail.code !== k.code) return;
      save([...load().filter((x) => x.ref !== ref), k]);
      morph(() => render('ticket', k)); fadeIn();
    }, 900);
  }

  return {
    // put the ticket row in a route card's host element
    attach(el, t) {
      host = el; trail = t; st = { view: 'offer', day: dayOf(Date.now()), h: null, adults: 1, kids: 0, option: 'rija' };
      host.onclick = onClick;
      render('offer');
    },
    detach() { host = null; trail = null; },
    get view() { return st?.view; },
  };
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
