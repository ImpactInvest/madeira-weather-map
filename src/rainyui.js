// Rainy day guide, the panel: an umbrella beside the other buttons opens a list of good places
// under a roof, each one a tap from Google Maps. When the day shown on the timeline is wet in the
// hills, a small note under the compass offers it, once a day, and fades away when it is not wanted.
import { dayOutlook, ordered, mapsUrl, dayKey, planDay } from './rainy.js';
import { TIMEZONE } from './config.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtWeekday = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, weekday: 'long' });
const ARROW = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M5.5 3.5h7v7M12.2 3.8 3.8 12.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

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
  function render() {
    const t = planDay(getTime()), sig = `${outlook?.key}|${outlook?.wet}|${outlook?.southDry}|${dayWord(t)}`;
    if (sig === rendered) return;
    const swap = rendered && isOpen(card);
    rendered = sig;
    card.innerHTML = `<div class="head"><span class="title">Rainy day</span><button class="x" id="rainClose" aria-label="Close">×</button></div>
      <p class="lede">${esc(lede(outlook, t))}</p>
      ${ordered(outlook).map((g) => `<h3 class="cap">${esc(g.title)}</h3><ul class="places">${g.places.map((p) => `<li><a class="place" href="${esc(mapsUrl(p))}" target="_blank" rel="noopener"><span class="pn">${esc(p.name)}</span><span class="pw">${esc(p.town)} · ${esc(p.what)}</span><span class="go" aria-hidden="true">${ARROW}</span></a></li>`).join('')}</ul>`).join('')}
      <p class="foot">Opens in Google Maps. Check opening hours before you go.</p>`;
    $('rainClose').onclick = () => setOpen(false);
    if (swap) { card.classList.remove('fresh'); void card.offsetWidth; card.classList.add('fresh'); }
  }
  function setOpen(open) {
    if (open) {
      render();
      card.scrollTop = 0;
      show(card);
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
  const others = ['layers', 'info', 'pipeModal'].map($);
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
    contains: (el) => card.contains(el) || btn.contains(el) || tip.contains(el),
    get outlook() { return outlook; },
  };
}
