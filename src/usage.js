// Usage counting, only with the visitor's consent (GDPR and the ePrivacy rules on cookies).
//
// Nothing is stored on the device and nothing is sent until the visitor taps Allow. Then a
// first-party cookie (mwm_vid, a random id, 13 months) tells one visit from the next, and the app
// sends, in small batches to its own server (/api/collect, Postgres in Frankfurt): which controls
// are tapped, how long the app is in use, how fast it loaded and any error it hit. The server adds
// the kind of device and the country, never the IP address. No third party sees any of it.
// No thanks stores only that answer (the mwm_consent cookie, so the question is not asked again).
// Changing the answer later (Layers, Privacy) withdraws consent and deletes what was collected.

const YEAR13 = 400 * 86400; // 13 months, the longest a consent cookie should last (CNIL guidance)
const IDLE = 30 * 60000;    // a new session after 30 minutes away
const $ = (id) => document.getElementById(id);

const cookie = (name) => (document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`)) || [])[1] || null;
function setCookie(name, value, maxAge) {
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${value}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}
const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

export function createUsage({ show, hide }) {
  let readied = false, queue = [], session = null, lastSeen = 0, visibleSince = 0, timer = 0, errors = 0;
  const card = $('consent');
  const consent = () => cookie('mwm_consent');
  const on = () => consent() === 'yes' && !!cookie('mwm_vid');

  function send(body, beacon) {
    const text = JSON.stringify(body);
    if (beacon && navigator.sendBeacon && navigator.sendBeacon('/api/collect', new Blob([text], { type: 'text/plain' }))) return;
    fetch('/api/collect', { method: 'POST', body: text, headers: { 'Content-Type': 'text/plain' }, keepalive: true, credentials: 'same-origin' }).catch(() => {});
  }
  function flush(beacon = false) {
    clearTimeout(timer); timer = 0;
    if (!queue.length || !on()) { queue = []; return; }
    send({ s: session, e: queue.splice(0, 60) }, beacon);
    if (queue.length) flush(beacon);
  }
  function push(k, n, v) {
    if (!on()) return;
    const now = Date.now();
    if (!session || now - lastSeen > IDLE) startSession(now);
    lastSeen = now;
    queue.push({ k, n: n == null ? null : String(n).slice(0, 120), v: v == null || !isFinite(v) ? null : Math.round(v * 10) / 10, t: now });
    if (!timer) timer = setTimeout(flush, 8000);
  }
  function startSession(now) {
    session = rid(); lastSeen = now; visibleSince = document.visibilityState === 'visible' ? now : 0;
    try { sessionStorage.setItem('mwm-sid', `${session}:${now}`); } catch { /* private mode */ }
    queue.push({ k: 'start', n: document.referrer && new URL(document.referrer).host !== location.host ? new URL(document.referrer).host : null,
      v: null, t: now, w: innerWidth, h: innerHeight, lang: navigator.language || null });
  }
  // time in use: the seconds the app was on screen, reported whenever it leaves the screen
  function reportActive(beacon) {
    if (!on() || !visibleSince) return;
    const s = (Date.now() - visibleSince) / 1000; visibleSince = 0;
    if (s >= 1) push('active', null, Math.min(s, 4 * 3600));
    flush(beacon);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') reportActive(true);
    else if (on()) {
      const now = Date.now();
      if (!session || now - lastSeen > IDLE) startSession(now);
      visibleSince = now; lastSeen = now;
    }
  });
  addEventListener('pagehide', () => reportActive(true));

  // every tap on a control, named by its id (or what it is), so the dashboard can show what is used
  // and what never is. Map gestures are not counted.
  function nameOf(el) {
    const lab = el.closest('.lab');
    if (lab) return `marker:${[...lab.classList].find((c) => c !== 'lab' && !c.includes('-')) || 'other'}`;
    const c = el.closest('button, a, input, select, label, [data-track]');
    if (!c) return null;
    if (c.dataset.track) return c.dataset.track;
    const ctl = c.matches('label') ? c.querySelector('input') || c : c;
    if (ctl.id) return ctl.id;
    const holder = ctl.parentElement?.closest('[id]');
    const kind = ctl.classList[0] || ctl.tagName.toLowerCase();
    return holder ? `${holder.id}:${kind}` : kind;
  }
  document.addEventListener('click', (e) => {
    if (!on() || !(e.target instanceof Element)) return;
    const n = nameOf(e.target);
    if (n && !n.startsWith('consent')) push('tap', n);
  }, true);
  // what went wrong in the visitor's browser (message and place only: no page content)
  const clean = (s) => String(s || '').replace(/https?:\/\/[^\s)]+/g, (u) => { try { return new URL(u).pathname; } catch { return '?'; } }).slice(0, 300);
  addEventListener('error', (e) => { if (on() && errors++ < 5) push('error', clean(e.message || 'resource failed'), null); });
  addEventListener('unhandledrejection', (e) => { if (on() && errors++ < 5) push('error', clean(e.reason?.message || e.reason), null); });

  // ---------- the question
  function render(changing) {
    const yes = consent() === 'yes';
    card.innerHTML = `<p class="ask">${changing ? (yes ? 'You allow anonymous usage counting.' : 'Usage counting is off.') : 'May we count your visit?'}</p>
      <p class="more">A cookie lets us see which parts of the map are used and how long, so we can make it better. No ads, nothing shared, nothing about who you are. Kept 13 months.${changing && yes ? ' Turning it off deletes what we have.' : ''}</p>
      <div class="row"><button id="consentNo" class="pill">${changing && yes ? 'Turn off' : 'No thanks'}</button><button id="consentYes" class="pill solid">${changing && yes ? 'Keep on' : 'Allow'}</button></div>`;
    $('consentNo').onclick = () => answer(false);
    $('consentYes').onclick = () => answer(true);
  }
  function place() {
    // from the timeline's layout, not its box on screen: its entrance and the calm slide move it with
    // a transform for a moment, and the card must not settle where it happened to be
    const tl = $('timeline');
    if (tl?.offsetHeight) card.style.setProperty('--above', `${Math.round(parseFloat(getComputedStyle(tl).bottom) + tl.offsetHeight + 10)}px`);
  }
  function ask(changing = false) {
    render(changing); place();
    card.style.animation = ''; show(card);
    // once it has risen, drop the entrance so the rules that set it aside can fade it
    card.addEventListener('animationend', () => { if (!card.classList.contains('leaving')) card.style.animation = 'none'; }, { once: true });
    document.body.classList.add('consent-open');
  }
  function close() { hide(card); document.body.classList.remove('consent-open'); }
  function answer(yes) {
    const was = on();
    if (yes) {
      setCookie('mwm_consent', 'yes', YEAR13);
      if (!cookie('mwm_vid')) setCookie('mwm_vid', rid(), YEAR13);
      if (!was) { startSession(Date.now()); flush(); }
    } else {
      if (was) send({ forget: true }); // the server deletes everything under this cookie's id, then we drop it
      queue = []; session = null; visibleSince = 0;
      setTimeout(() => setCookie('mwm_vid', '', 0), was ? 1500 : 0);
      setCookie('mwm_consent', 'no', YEAR13);
    }
    close();
  }
  addEventListener('resize', () => { if (!card.hidden) place(); });

  // a session already running in this tab carries on across a reload
  try {
    const [sid, at] = (sessionStorage.getItem('mwm-sid') || '').split(':');
    if (sid && Date.now() - +at < IDLE) { session = sid; lastSeen = Date.now(); visibleSince = document.visibilityState === 'visible' ? Date.now() : 0; }
  } catch { /* private mode */ }

  return {
    // called once the map is showing: ask first-time visitors, quietly start counting for the rest
    ready(loadMs) {
      if (readied) return; readied = true;
      // automated browsers (the UI tests, crawlers) are not asked, unless the address says ?consent
      const robot = navigator.webdriver && !new URLSearchParams(location.search).has('consent');
      if (!consent()) { if (!robot) setTimeout(() => { if (!consent()) ask(false); }, 2600); }
      else if (on()) {
        if (!session) startSession(Date.now());
        else if (!visibleSince && document.visibilityState === 'visible') visibleSince = Date.now();
        push('perf', 'ready', loadMs);
      }
    },
    perf: (name, v) => push('perf', name, v),
    ask: () => ask(!!consent()),
    close,
    isOpen: () => !card.hidden,
    flush,
  };
}
