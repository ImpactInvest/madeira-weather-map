// Rainy day guide, the panel: an umbrella beside the other buttons opens a list of good places
// under a roof, by kind. A tap on a name slides in its card: a few words, photos where there are
// free ones, Directions and Find out more. When the day shown on the timeline is wet in the hills, a
// small note under the compass offers the guide, once a day, and fades away when it is not wanted.
import { dayOutlook, ordered, mapsUrl, dayKey, planDay, PLACES } from './rainy.js';
import { TIMEZONE } from './config.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtWeekday = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'long' });
const svg = (d, size = 18) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// one small line icon per kind of place
const ICONS = {
  museum: svg('<path d="M3 9.5 12 4l9 5.5"/><path d="M4.5 20h15"/><path d="M6.5 10.5v7M10 10.5v7M14 10.5v7M17.5 10.5v7"/>'),
  glass: svg('<path d="M6 4h12l-1.4 14.2a2 2 0 0 1-2 1.8H9.4a2 2 0 0 1-2-1.8Z"/><path d="M6.6 10h10.8"/>'),
  spa: svg('<path d="M12 20c-4.4 0-8-2.6-8-6.5 2.8 0 5.4.9 8 3.4 2.6-2.5 5.2-3.4 8-3.4 0 3.9-3.6 6.5-8 6.5Z"/><path d="M12 16.9c-2.2-2.6-2.4-6.6 0-11.9 2.4 5.3 2.2 9.3 0 11.9Z"/>'),
  play: svg('<path d="M5 21V4"/><path d="M5 4h13l-2.5 4.5L18 13H5"/>'),
};
const CHEVRON = svg('<path d="m9.5 6 6 6-6 6"/>', 16);

// { show, hide, isOpen } are the app's own easing helpers; getData() and getTime() read the forecast
// and the time on the timeline
export function createRainy({ show, hide, isOpen, getData, getTime }) {
  const card = $('rainCard'), btn = $('rainBtn'), tip = $('rainTip');
  let outlook = null, cacheKey = '', cacheData = null, rendered = '', lastSig = '';
  const seen = new Set();
  try { for (const k of JSON.parse(localStorage.getItem('mwm-rain-seen') || '[]')) seen.add(k); } catch { /* private mode */ }
  const remember = (key) => {
    seen.add(key);
    try { localStorage.setItem('mwm-rain-seen', JSON.stringify([...seen].slice(-7))); } catch { /* private mode */ }
  };
  const dayWord = (t) => {
    const k = dayKey(t), now = Date.now();
    if (k === dayKey(now)) return 'today';
    if (k === dayKey(now + 86400000)) return 'tomorrow';
    return `on ${fmtWeekday.format(t)}`;
  };
  const lede = (o, t) => {
    const d = dayWord(t);
    if (!o) return 'For the days the mountains are in the cloud.';
    if (o.wet && o.southDry) return `Rain in the mountains ${d}, while the south coast stays drier. Funchal is a good bet.`;
    if (o.wet) return `A wet day ${d}, all over the island. These are all under a roof.`;
    return `Good walking weather ${d}. Keep these for a grey day.`;
  };
  // the card holds the list; one place's details open as a small sheet over it
  card.innerHTML = '<div class="rc-list"></div><div class="rc-detail" role="dialog" aria-hidden="true"></div>';
  const list = card.querySelector('.rc-list'), detail = card.querySelector('.rc-detail');
  let picked = null;
  function render() {
    const t = planDay(getTime()), sig = `${outlook?.key}|${outlook?.wet}|${outlook?.southDry}|${dayWord(t)}`;
    if (sig === rendered) return;
    const swap = rendered && isOpen(card) && !picked;
    rendered = sig;
    list.innerHTML = `<div class="head"><span class="title">Rainy day</span><button class="x" id="rainClose" data-close aria-label="Close">×</button></div>
      <p class="lede">${esc(lede(outlook, t))}</p>
      ${ordered(outlook).map((g) => `<section class="kind kind-${g.id}"><h3><span class="ic">${ICONS[g.icon]}</span>${esc(g.title)}</h3><ul class="places">${g.places.map((p) => `<li><button class="place" data-track="rainyPlace" data-i="${PLACES.indexOf(p)}" data-side="${p.side}"><span class="pn">${esc(p.name)}</span><span class="go">${CHEVRON}</span></button></li>`).join('')}</ul></section>`).join('')}`;
    if (swap) { list.classList.remove('fresh'); void list.offsetWidth; list.classList.add('fresh'); }
  }
  // Photo credits under the pictures, each one linked to its Commons page (author and licence, as the
  // licences ask). Two photos by the same author share one credit.
  function credits(photos) {
    const seen = new Map();
    for (const ph of photos) if (!seen.has(ph.credit)) seen.set(ph.credit, ph.page);
    return `${photos.length > 1 ? 'Photos' : 'Photo'}: ${[...seen].map(([c, page]) => page ? `<a href="${esc(page)}" target="_blank" rel="noopener">${esc(c)}</a>` : esc(c)).join('; ')}`;
  }
  function pick(p) {
    picked = p;
    if (p) {
      detail.setAttribute('aria-label', p.name);
      detail.innerHTML = `<div class="head"><h2>${esc(p.name)}</h2><button class="x" data-back aria-label="Back to the list">×</button></div>
        <p class="town">${esc(p.place || p.town)}</p>
        ${p.photos.length ? `<div class="photos">${p.photos.slice(0, 2).map((ph) => `<figure><img src="${esc(ph.src)}" alt="" loading="lazy" decoding="async" onerror="this.parentNode.classList.add('gone')"></figure>`).join('')}</div>
        <p class="credit">${credits(p.photos.slice(0, 2))}</p>` : ''}
        <p class="about">${esc(p.about)}</p>
        <div class="acts"><a class="act main" data-track="rainyDirections" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener">Directions</a>${p.url ? `<a class="act" data-track="rainyMore" href="${esc(p.url)}" target="_blank" rel="noopener">Find out more</a>` : ''}</div>`;
      detail.scrollTop = 0;
    }
    card.classList.toggle('picked', !!p);
    detail.setAttribute('aria-hidden', String(!p));
    list.setAttribute('aria-hidden', String(!!p));
    list.inert = !!p; detail.inert = !p;
  }
  card.addEventListener('click', (e) => {
    const row = e.target.closest('.place');
    if (row) { pick(PLACES[+row.dataset.i]); return; }
    if (e.target.closest('[data-back]') || (picked && e.target === card)) { pick(null); return; }
    if (e.target.closest('[data-close]')) setOpen(false);
  });
  function setOpen(open) {
    if (open) {
      render();
      pick(null);
      show(card);
      list.scrollTop = 0; // after show: a hidden list keeps where it was scrolled to
      if (outlook?.wet) remember(outlook.key);
    } else hide(card);
    btn.setAttribute('aria-expanded', String(open));
    refresh(true);
  }
  // re-read the weather for the day on the timeline; cheap when the day has not changed
  // (called on every move of the timeline: it does nothing until the day or the forecast changes)
  function refresh(force = false) {
    const data = getData(), t = planDay(getTime());
    if (!data) return;
    const key = dayKey(t);
    if (key !== cacheKey || data !== cacheData) { outlook = dayOutlook(data, t); cacheKey = key; cacheData = data; }
    const sig = `${key}|${dayWord(t)}|${outlook?.wet}|${outlook?.southDry}|${seen.has(key)}|${isOpen(card)}`;
    if (sig === lastSig && !force) return;
    lastSig = sig;
    const wet = !!outlook?.wet;
    btn.classList.toggle('wet', wet);
    btn.setAttribute('aria-label', wet ? 'Rainy day ideas, recommended for this day' : 'Rainy day ideas');
    const offer = wet && !seen.has(outlook.key) && !isOpen(card);
    if (offer) { place(); $('rainTipText').textContent = `Rainy ${dayWord(t)}? Ideas under a roof`; tip.hidden = false; requestAnimationFrame(() => tip.classList.add('on')); } else tip.classList.remove('on');
    if (isOpen(card)) render();
  }
  // the offer sits under the compass, or under the notice banner where that reaches down further
  // (on a narrow phone the banner wraps onto several lines)
  function place() {
    tip.style.top = '';
    const ban = $('banner');
    if (ban.hidden) return;
    const b = ban.getBoundingClientRect();
    if (b.bottom + 10 > parseFloat(getComputedStyle(tip).top)) tip.style.top = `${Math.round(b.bottom + 10)}px`;
  }
  addEventListener('resize', () => { if (!tip.hidden) place(); });
  // it steps aside while another popover or the pipeline view is open up there (a class on the body,
  // set only when one opens or closes: a :has() rule would be re-checked on every frame of the map)
  const others = ['layers', 'pipeModal', 'feedback'].map($);
  const mo = new MutationObserver(() => document.body.classList.toggle('pop-open', others.some((el) => !el.hidden)));
  for (const el of others) mo.observe(el, { attributes: true, attributeFilter: ['hidden'] });
  btn.onclick = (e) => { e.stopPropagation(); setOpen(!isOpen(card)); };
  $('rainTipOpen').onclick = (e) => { e.stopPropagation(); setOpen(true); };
  $('rainTipClose').onclick = (e) => { e.stopPropagation(); if (outlook) remember(outlook.key); refresh(true); };
  tip.addEventListener('transitionend', () => { if (!tip.classList.contains('on')) tip.hidden = true; });
  return {
    refresh,
    isOpen: () => isOpen(card),
    close: () => { if (isOpen(card)) setOpen(false); },
    // Escape steps back from a place to the list first, then closes
    escape: () => { if (picked) pick(null); else setOpen(false); },
    contains: (el) => card.contains(el) || btn.contains(el) || tip.contains(el),
    get outlook() { return outlook; },
  };
}
