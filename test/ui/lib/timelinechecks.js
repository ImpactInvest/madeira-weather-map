// In-page checks for the timeline at the bottom, shared by every browser runner (Chromium:
// timeline.e2e.cjs; WebKit, the Safari engine: webkit/run.py).
// Load the app with ?demo=1, inject this file, then  await window.__timelineChecks()  ->  [[name, ok, detail], ...]
window.__timelineChecks = async function () {
  const S = window.__mwm, $ = (id) => document.getElementById(id);
  const out = [], check = (name, ok, detail = '') => out.push([name, !!ok, String(detail)]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  $('now').click(); await wait(400); // the opacity fades have settled
  const sl = $('time'), min = +sl.min, max = +sl.max, d = S.data, end = d.times[d.times.length - 1];
  const want = Math.max(Date.now() - 2 * 3600000, d.times[0]);
  // the start moves in 5 min steps and is refreshed every 30 s
  check('the timeline starts two hours before now', Math.abs(min - want) <= 5 * 60000 + 32000, `${((Date.now() - min) / 60000).toFixed(0)} min back`);
  check('the timeline runs to the end of the forecast', max === end, `${((max - Date.now()) / 3600000).toFixed(1)} h ahead`);

  const tr = $('track').getBoundingClientRect(), bar = $('trackBg').getBoundingClientRect(), si = sl.getBoundingClientRect();
  const W = bar.width, xOf = (t) => bar.left + ((t - min) / (max - min)) * W;
  // the slider's thumb (18 px) runs from end to end of the bar: its centre is on the moment it shows
  check('the thumb centre spans the bar exactly', Math.abs(si.left + 9 - bar.left) < 0.6 && Math.abs(si.right - 9 - bar.right) < 0.6,
    `thumb range ${(si.left + 9).toFixed(1)}..${(si.right - 9).toFixed(1)}, bar ${bar.left.toFixed(1)}..${bar.right.toFixed(1)}`);

  const shown = [...document.querySelectorAll('#trackLabels span')].filter((e) => +getComputedStyle(e).opacity > 0.5);
  const tickX = (e) => {
    const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before');
    return r.left + parseFloat(b.left) + parseFloat(b.marginLeft || 0) + parseFloat(b.width) / 2;
  };
  const tickY = (e) => { const r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before'); return [r.top + parseFloat(b.top), r.top + parseFloat(b.top) + parseFloat(b.height)]; };
  const segs = (cls) => [...document.querySelectorAll(`#trackBg .${cls}`)].map((e) => e.getBoundingClientRect());

  // now: a tick that crosses the bar, on the moment now
  const nowEl = shown.find((e) => e.classList.contains('now'));
  check('"Now" is marked on the bar', nowEl, nowEl ? 'shown' : 'missing');
  if (nowEl) {
    const x = tickX(nowEl), [y0, y1] = tickY(nowEl);
    check('the now tick sits on the moment now', Math.abs(x - xOf(Date.now())) < 1, `${(x - xOf(Date.now())).toFixed(2)} px off`);
    check('the now tick crosses the bar', y0 < bar.top && y1 > bar.bottom, `tick ${y0.toFixed(0)}..${y1.toFixed(0)}, bar ${bar.top.toFixed(0)}..${bar.bottom.toFixed(0)}`);
  }
  // sunrise and sunset: each tick on the edge of the daylight it opens or closes, under the bar
  const day = segs('seg-d');
  for (const [cls, name, edge] of [['rise', 'sunrise', 'left'], ['set', 'sunset', 'right']]) {
    const els = shown.filter((e) => e.classList.contains(cls));
    check(`${name} times are marked`, els.length > 0, `${els.length} shown`);
    let worst = 0, under = true;
    for (const e of els) {
      const x = tickX(e), near = Math.min(...day.map((s) => Math.abs(s[edge] - x)));
      worst = Math.max(worst, near);
      const [y0] = tickY(e); under = under && y0 >= bar.bottom - 0.5 && y0 - bar.bottom < 3;
    }
    if (els.length) {
      check(`each ${name} tick sits on the edge of daylight`, worst < 1, `worst ${worst.toFixed(2)} px`);
      check(`each ${name} tick hangs just under the bar`, under);
    }
  }
  // labels: on one line, inside the bar's width, never touching
  const rs = shown.map((e) => {
    const r = e.getBoundingClientRect(), a = getComputedStyle(e, '::after');
    const icon = a.content && a.content !== 'none' ? parseFloat(a.width) + parseFloat(a.marginRight) : 0;
    return { l: r.left - icon, r: r.right, t: r.top, txt: e.textContent };
  });
  const inside = rs.every((r) => r.l >= tr.left - 0.5 && r.r <= tr.right + 0.5);
  check('every label stays within the bar', inside, rs.filter((r) => r.l < tr.left - 0.5 || r.r > tr.right + 0.5).map((r) => r.txt).join(', '));
  const hit = rs.some((a, i) => rs.some((b, j) => j > i && Math.min(a.r, b.r) - Math.max(a.l, b.l) > -2));
  check('labels never touch', !hit, rs.map((r) => r.txt).join(' · '));
  check('labels sit on one line', rs.every((r) => Math.abs(r.t - rs[0].t) < 0.5));
  return out;
};
