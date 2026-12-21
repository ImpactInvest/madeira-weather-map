// Sharing and feedback.
//
// Share: the WhatsApp glyph in the timeline is a plain link to wa.me with the message filled in, so one
// tap opens WhatsApp (the app on a phone, WhatsApp Web or the desktop app on a laptop) ready to pick a
// contact. Feedback: the question mark under the compass opens a short note that goes to the app's own
// server (/api/feedback) and from there to the owner's dashboard. Nothing is sent until Send is tapped.

const $ = (id) => document.getElementById(id);
const SITE = 'https://madeira-weather-map.vercel.app/';
export const SHARE_TEXT = "Madeira's hiking and weather app";

// the address to share: this site's own front page (a custom domain once there is one), never the
// address of a local copy and never the current one's query (?demo, ?brand)
export function siteUrl(loc = location) {
  return loc.protocol === 'https:' ? `${loc.origin}/` : SITE;
}
export const whatsappUrl = (url) => `https://wa.me/?text=${encodeURIComponent(`${SHARE_TEXT}\n${url}`)}`;

export function createFeedback({ show, hide, isOpen, closeOthers }) {
  $('shareBtn').href = whatsappUrl(siteUrl());

  const card = $('feedback'), btn = $('feedbackBtn');
  card.innerHTML = `<div class="head"><span class="title">Feedback</span><button id="feedbackClose" class="x" aria-label="Close">×</button></div>
    <form id="fbForm" class="fb-form" novalidate>
      <p class="hint">Ideas, problems, anything. It goes straight to the person who makes this map.</p>
      <textarea id="fbText" rows="4" maxlength="2000" aria-label="Your feedback" placeholder="What would make the map better?"></textarea>
      <input id="fbContact" type="email" maxlength="200" autocomplete="email" aria-label="Email, if you'd like a reply" placeholder="Email, if you'd like a reply">
      <div class="fb-row"><span id="fbNote" class="hint" role="status"></span><button id="fbSend" class="pill solid" type="submit" disabled>Send</button></div>
    </form>
    <div class="fb-done" aria-live="polite"><b>Thank you</b><span>Your note has arrived.</span></div>`;
  const text = $('fbText'), contact = $('fbContact'), send = $('fbSend'), note = $('fbNote');
  let sending = false, doneTimer = 0;

  const ready = () => { send.disabled = sending || !text.value.trim(); };
  text.addEventListener('input', () => { ready(); if (note.textContent) note.textContent = ''; });

  function setOpen(open) {
    clearTimeout(doneTimer);
    if (open) {
      closeOthers();
      card.classList.remove('done');
      show(card);
      // a laptop gets the cursor in the box at once; on a phone the keyboard waits for a tap
      if (matchMedia('(hover: hover) and (pointer: fine)').matches) setTimeout(() => text.focus({ preventScroll: true }), 60);
    } else {
      if (card.contains(document.activeElement)) document.activeElement.blur();
      hide(card);
    }
    btn.setAttribute('aria-expanded', String(open));
  }
  btn.onclick = (e) => { e.stopPropagation(); setOpen(!isOpen(card)); };
  $('feedbackClose').onclick = () => setOpen(false);

  $('fbForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const message = text.value.trim();
    if (!message || sending) return;
    sending = true; ready(); send.textContent = 'Sending';
    let ok = false;
    try {
      const r = await fetch('/api/feedback', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ message, contact: contact.value.trim(), lang: navigator.language || null, w: innerWidth, h: innerHeight,
          brand: new URLSearchParams(location.search).get('brand') }),
      });
      ok = r.ok;
    } catch { /* offline */ }
    sending = false; send.textContent = 'Send';
    if (!ok) { note.textContent = 'Not sent. Try again in a moment.'; ready(); return; }
    // the thanks fades in over the form, then the sheet puts itself away
    text.value = ''; contact.value = ''; ready();
    card.classList.add('done');
    doneTimer = setTimeout(() => setOpen(false), 2200);
  });

  return {
    isOpen: () => isOpen(card),
    close: () => { if (isOpen(card)) setOpen(false); },
    contains: (el) => card.contains(el) || btn.contains(el),
  };
}
