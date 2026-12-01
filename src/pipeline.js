// Observable data pipeline: every source / processing step is a node with a live status.
// The graph is drawn in the "Data pipeline" panel so you can see where things break.

export const NODES = [
  // column 0: where data comes from
  { id: 'src_openmeteo', col: 0, row: 0, kind: 'source', label: 'Open-Meteo forecast', sub: 'fetched by the server' },
  { id: 'src_metar', col: 0, row: 1, kind: 'source', label: 'Airport reports', sub: 'measured cloud base' },
  { id: 'src_cams', col: 0, row: 2, kind: 'source', label: 'Webcam frames', sub: 'analysed, never stored' },
  { id: 'src_live', col: 0, row: 3, kind: 'source', label: 'Open-Meteo direct', sub: 'browser fallback' },
  { id: 'src_cache', col: 0, row: 4, kind: 'source', label: 'Browser cache', sub: 'last good forecast' },
  { id: 'src_terrain', col: 0, row: 5.25, kind: 'source', label: 'Terrain DEM', sub: 'data/heightmap.png' },
  { id: 'src_webcams', col: 0, row: 6.6, kind: 'source', label: 'Webcam registry', sub: 'positions, rough headings' },
  // column 1: storage and ingest
  { id: 'db', col: 1, row: 1, kind: 'step', label: 'Database', sub: 'Neon Postgres' },
  { id: 'ingest', col: 1, row: 3.15, kind: 'step', label: 'Forecast ingest', sub: 'first source that works' },
  { id: 'validate', col: 1, row: 4.4, kind: 'step', label: 'Validation', sub: 'coverage per variable group' },
  { id: 'campose', col: 1, row: 5.85, kind: 'step', label: 'Camera orientation', sub: 'skyline vs terrain model' },
  { id: 'cloudmap', col: 1, row: 7.05, kind: 'model', label: 'Webcam cloud map', sub: 'where cameras see cloud' },
  // column 2: checks and models
  { id: 'sun', col: 2, row: 0, kind: 'model', label: 'Sun position', sub: 'computed locally' },
  { id: 'verify', col: 2, row: 1, kind: 'step', label: 'Forecast vs reality', sub: 'cameras + airports' },
  { id: 'obsfix', col: 2, row: 2.1, kind: 'model', label: 'Height correction', sub: 'from observations' },
  { id: 'cloud3d', col: 2, row: 3.2, kind: 'model', label: '3D cloud model', sub: 'humidity, inversion, LCL' },
  { id: 'oro', col: 2, row: 5.25, kind: 'model', label: 'Terrain flow', sub: 'over or around the island' },
  // column 3: what you see
  { id: 'sunset', col: 3, row: 0.55, kind: 'out', label: 'Sunset scores', sub: 'ray to the sun per spot' },
  { id: 'render', col: 3, row: 3.2, kind: 'out', label: '3D map', sub: 'WebGL2 volume render' },
  { id: 'windviz', col: 3, row: 4.4, kind: 'out', label: 'Wind flow', sub: 'streaks + cloud travel' },
  { id: 'camlayer', col: 3, row: 5.85, kind: 'out', label: 'Webcam layer', sub: 'feeds, cones, sightings' },
];
export const EDGES = [
  ['src_openmeteo', 'db'], ['src_metar', 'db'], ['src_cams', 'db'], ['db', 'verify'], ['db', 'ingest'],
  ['src_live', 'ingest'], ['src_cache', 'ingest'], ['ingest', 'validate'],
  ['validate', 'cloud3d'], ['src_terrain', 'oro'], ['oro', 'cloud3d'], ['verify', 'obsfix'], ['obsfix', 'cloud3d'],
  ['cloud3d', 'render'], ['validate', 'windviz'], ['cloud3d', 'sunset'], ['sun', 'sunset'],
  ['src_webcams', 'campose'], ['src_cams', 'campose'], ['src_terrain', 'campose'], ['campose', 'cloudmap'],
  ['cloudmap', 'cloud3d'], ['campose', 'camlayer'], ['verify', 'camlayer'],
];

const state = new Map(NODES.map((n) => [n.id, { status: 'idle', detail: '', at: 0, ms: null }]));
const listeners = new Set();
const log = [];

// status: idle | running | ok | warn | fail | skipped
export function report(id, status, detail = '', ms = null) {
  const s = state.get(id);
  if (!s) throw new Error(`unknown pipeline node ${id}`);
  Object.assign(s, { status, detail, at: Date.now(), ms });
  if (status !== 'running') log.push({ id, status, detail, at: s.at });
  if (log.length > 200) log.shift();
  listeners.forEach((f) => f());
}
export async function run(id, fn) {
  const t = performance.now();
  report(id, 'running');
  try {
    const r = await fn();
    const s = state.get(id);
    if (s.status === 'running') report(id, 'ok', s.detail, performance.now() - t);
    else s.ms = performance.now() - t;
    return r;
  } catch (e) {
    report(id, 'fail', e.message || String(e), performance.now() - t);
    throw e;
  }
}
export const get = (id) => state.get(id);
export const onChange = (f) => listeners.add(f);
export function overall() {
  // A failed source is only a degradation as long as ingest found another one.
  let rank = 0;
  for (const n of NODES) {
    const st = state.get(n.id).status;
    if (st === 'fail') rank = Math.max(rank, n.kind === 'source' ? 1 : 2);
    else if (st === 'warn') rank = Math.max(rank, 1);
  }
  return ['ok', 'warn', 'fail'][rank];
}


const COLORS = { idle: '#636366', running: '#0a84ff', ok: '#30d158', warn: '#ffd60a', fail: '#ff453a', skipped: '#636366' };
const DIM = 'rgba(255,255,255,0.2)';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---- layout: orthogonal connectors routed through the gutters between columns --------------------
// Every connector leaves a box on the right and enters the next on the left (or runs straight down
// within a column). Vertical runs get their own lane in the gutter; the lane order is chosen so that
// connectors cross each other as little as possible, and a line that has to pass a whole column
// does so through a gap between boxes, never through one.
const W = 184, H = 52, GX = 76, ROW = 70, PAD = 6, TOP = 30, PORT_GAP = 10, RADIUS = 8, ARROW = 5;
const COLS = ['Sources', 'Ingest', 'Checks & models', 'Outputs'];
const byId = new Map(NODES.map((n) => [n.id, n]));
const boxOf = (n) => ({ x: PAD + n.col * (W + GX), y: TOP + n.row * ROW });
const cy = (n) => boxOf(n).y + H / 2;
const gutterL = (g) => PAD + g * (W + GX) + W, gutterR = (g) => gutterL(g) + GX;

function freeAt(col, y, margin = 7) {
  return NODES.every((n) => n.col !== col || y < boxOf(n).y - margin || y > boxOf(n).y + H + margin);
}
function* permutations(a) {
  if (a.length <= 1) { yield a; return; }
  for (let i = 0; i < a.length; i++) for (const p of permutations([...a.slice(0, i), ...a.slice(i + 1)])) yield [a[i], ...p];
}
const between = (v, a, b) => v > Math.min(a, b) + 0.5 && v < Math.max(a, b) - 0.5;

function routeEdges() {
  const edges = EDGES.map(([a, b]) => ({ a, b, na: byId.get(a), nb: byId.get(b) }));
  // spread ports along each side, ordered by where the other end is, so lines leave without crossing
  const sides = new Map();
  const side = (key, e, other) => { if (!sides.has(key)) sides.set(key, []); sides.get(key).push({ e, other }); };
  for (const e of edges) {
    if (e.na.col === e.nb.col) continue;
    side(`${e.a}:out`, e, cy(e.nb)); side(`${e.b}:in`, e, cy(e.na));
  }
  for (const [key, list] of sides) {
    const [id, dir] = key.split(':');
    list.sort((p, q) => p.other - q.other);
    list.forEach((p, i) => { p.e[dir === 'out' ? 'ya' : 'yb'] = cy(byId.get(id)) + (i - (list.length - 1) / 2) * PORT_GAP; });
  }
  // a step of a few pixels reads as a glitch: when one end has the side to itself, line it up with the other
  const count = (id, dir) => sides.get(`${id}:${dir}`)?.length || 0;
  for (const e of edges) {
    if (e.ya == null || Math.abs(e.ya - e.yb) > 14) continue;
    if (count(e.a, 'out') === 1) e.ya = e.yb;
    else if (count(e.b, 'in') === 1) e.yb = e.ya;
  }
  // decide where each connector changes height
  const bends = new Map(); // gutter index -> [{ e, yIn, yOut }]
  const bend = (g, e, yIn, yOut) => {
    if (Math.abs(yIn - yOut) < 0.5) return;
    if (!bends.has(g)) bends.set(g, []);
    const b = { e, yIn, yOut }; bends.get(g).push(b); e.bends.push({ g, b });
  };
  for (const e of edges) {
    e.bends = [];
    if (e.na.col === e.nb.col) continue;
    const ca = e.na.col, cb = e.nb.col, mids = [];
    for (let c = ca + 1; c < cb; c++) mids.push(c);
    const clear = (y) => mids.every((c) => freeAt(c, y));
    if (!mids.length || clear(e.yb)) bend(ca, e, e.ya, e.yb);
    else if (clear(e.ya)) bend(cb - 1, e, e.ya, e.yb);
    else {
      let yc = null;
      for (let d = 0; d < 600 && yc == null; d += 2) for (const y of [(e.ya + e.yb) / 2 + d, (e.ya + e.yb) / 2 - d]) if (clear(y)) { yc = y; break; }
      bend(ca, e, e.ya, yc); bend(cb - 1, e, yc, e.yb);
    }
  }
  // lane order per gutter: try every order, keep the one with the fewest crossings
  for (const [g, list] of bends) {
    const xL = gutterL(g), xR = gutterR(g), n = list.length;
    const step = Math.min(12, (GX - 30) / Math.max(1, n - 1));
    const lane = (i) => (xL + xR) / 2 + (i - (n - 1) / 2) * step;
    const crossings = (order) => {
      let c = 0;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        if (i === j) continue;
        const p = order[i], q = order[j], xp = lane(i), xq = lane(j);
        // p's vertical run against q's incoming (left of xq) and outgoing (right of xq) horizontals
        if (xp < xq && between(q.yIn, p.yIn, p.yOut)) c++;
        if (xp > xq && between(q.yOut, p.yIn, p.yOut)) c++;
      }
      return c;
    };
    let best = list, bestC = Infinity;
    if (n <= 7) for (const o of permutations(list)) { const c = crossings(o); if (c < bestC) { bestC = c; best = o; } }
    best.forEach((b, i) => { b.x = lane(i); });
  }
  // turn into point lists
  for (const e of edges) {
    const A = boxOf(e.na), B = boxOf(e.nb);
    if (e.na.col === e.nb.col) {
      const x = A.x + W / 2, down = B.y > A.y;
      e.pts = [[x, down ? A.y + H : A.y], [x, down ? B.y - 1 : B.y + H + 1]];
      continue;
    }
    const pts = [[A.x + W, e.ya]];
    let y = e.ya;
    for (const { b } of e.bends.sort((p, q) => p.g - q.g)) { pts.push([b.x, y], [b.x, b.yOut]); y = b.yOut; }
    pts.push([B.x - 1, y]);
    e.pts = pts;
  }
  return edges;
}

function roundedPath(pts) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
    const l1 = Math.hypot(x - px, y - py), l2 = Math.hypot(nx - x, ny - y);
    const r = Math.min(RADIUS, l1 / 2, l2 / 2);
    if (r < 0.5) { d += ` L${x},${y}`; continue; }
    d += ` L${x - ((x - px) / l1) * r},${y - ((y - py) / l1) * r} Q${x},${y} ${x + ((nx - x) / l2) * r},${y + ((ny - y) / l2) * r}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return `${d} L${lx},${ly}`;
}

let ROUTED = null;
const maxRow = Math.max(...NODES.map((n) => n.row));
const VB_W = PAD * 2 + 4 * W + 3 * GX, VB_H = TOP + maxRow * ROW + H + PAD;

function buildGraph(el) {
  ROUTED ||= routeEdges();
  const markers = Object.entries({ ...COLORS, dim: DIM }).map(([k, c]) =>
    `<marker id="pl-arrow-${k}" viewBox="0 0 6 6" refX="5.4" refY="3" markerWidth="${ARROW + 1}" markerHeight="${ARROW + 1}" markerUnits="userSpaceOnUse" orient="auto"><path d="M0,0.4 L5.6,3 L0,5.6 Z" fill="${c}"/></marker>`).join('');
  let svg = `<svg class="pl-svg" viewBox="0 0 ${VB_W} ${VB_H}" role="img" aria-label="Data pipeline graph"><defs>${markers}</defs>`;
  COLS.forEach((t, c) => { svg += `<text x="${PAD + c * (W + GX) + 2}" y="${TOP - 14}" class="pl-col">${t}</text>`; });
  svg += '<g class="pl-edges">';
  ROUTED.forEach((e, i) => {
    const d = roundedPath(e.pts);
    svg += `<g class="pl-edge" data-i="${i}"><path class="pl-halo" d="${d}"/><path class="pl-line" d="${d}"/></g>`;
  });
  svg += '</g>';
  for (const n of NODES) {
    const p = boxOf(n);
    svg += `<g class="pl-node" data-id="${n.id}" tabindex="0"><title></title>`
      + `<rect class="pl-box" x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="12"/>`
      + `<circle class="pl-led" cx="${p.x + 15}" cy="${p.y + 18}" r="4.5"/>`
      + `<text x="${p.x + 27}" y="${p.y + 22}" class="pl-label">${esc(n.label)}</text>`
      + `<text x="${p.x + 27}" y="${p.y + 39}" class="pl-sub"></text></g>`;
  }
  svg += '</svg>';
  el.innerHTML = `<div class="pl-scroll">${svg}</div>`
    + '<table class="pl-table"><thead><tr><th>Stage</th><th>Status</th><th>Detail</th><th>Time</th><th>At</th></tr></thead><tbody></tbody></table>';
  const lines = [...el.querySelectorAll('.pl-edge')];
  const nodes = new Map([...el.querySelectorAll('.pl-node')].map((g) => [g.dataset.id, {
    g, box: g.querySelector('.pl-box'), led: g.querySelector('.pl-led'), sub: g.querySelector('.pl-sub'), title: g.querySelector('title'),
  }]));
  const sc = el.querySelector('.pl-scroll');
  const edgesFade = () => {
    const max = sc.scrollWidth - sc.clientWidth;
    sc.classList.toggle('fade-l', sc.scrollLeft > 2);
    sc.classList.toggle('fade-r', max > 2 && sc.scrollLeft < max - 2);
  };
  sc.addEventListener('scroll', edgesFade, { passive: true });
  new ResizeObserver(edgesFade).observe(sc);
  el.__pl = { lines, nodes, rows: new Map(), tbody: el.querySelector('tbody'), shown: new Map() };
}

const clip = (s, n = 27) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const fmtMs = (ms) => (ms != null ? `${Math.round(ms)} ms` : '');

function updateGraph(el) {
  const ui = el.__pl;
  ROUTED.forEach((e, i) => {
    const st = state.get(e.a).status, g = ui.lines[i];
    const live = st === 'ok' || st === 'warn';
    const key = live || st === 'running' || st === 'fail' ? st : 'dim';
    g.dataset.state = key;
    const line = g.lastChild;
    line.style.stroke = key === 'dim' ? DIM : COLORS[st];
    line.setAttribute('marker-end', `url(#pl-arrow-${key})`);
  });
  // draw live connectors above dimmed ones, so their halos cut the quiet lines and not the other way round
  const wrap = el.querySelector('.pl-edges');
  const rank = { dim: 0, fail: 1, ok: 2, warn: 2, running: 3 };
  const sorted = [...ui.lines].sort((p, q) => rank[p.dataset.state] - rank[q.dataset.state] || p.dataset.i - q.dataset.i);
  if (sorted.some((g, i) => wrap.children[i] !== g)) sorted.forEach((g) => wrap.appendChild(g));

  for (const n of NODES) {
    const s = state.get(n.id), c = COLORS[s.status], u = ui.nodes.get(n.id);
    const quiet = s.status === 'idle' || s.status === 'skipped';
    u.g.dataset.status = s.status;
    u.box.style.stroke = c; u.box.style.strokeOpacity = quiet ? 0.35 : 0.9;
    u.led.style.fill = c;
    const sub = clip(s.detail || n.sub);
    if (u.sub.textContent !== sub) {
      if (u.sub.textContent) { u.sub.classList.remove('pl-fresh'); u.sub.getBoundingClientRect(); u.sub.classList.add('pl-fresh'); }
      u.sub.textContent = sub;
    }
    u.title.textContent = `${n.label} — ${s.status}${s.detail ? `: ${s.detail}` : ''}`;
  }

  // the log: rows are kept and updated in place; new ones ease in instead of the table being rebuilt
  for (const n of NODES) {
    const s = state.get(n.id);
    let row = ui.rows.get(n.id);
    if (s.status === 'idle') { if (row) { row.remove(); ui.rows.delete(n.id); } continue; }
    if (!row) {
      row = document.createElement('tr');
      row.innerHTML = `<td><span class="pl-dot"></span>${esc(n.label)}</td><td class="pl-st"></td><td></td><td></td><td></td>`;
      const next = NODES.slice(NODES.indexOf(n) + 1).map((m) => ui.rows.get(m.id)).find(Boolean);
      ui.tbody.insertBefore(row, next || null);
      ui.rows.set(n.id, row);
      row.classList.add('pl-in');
    } else if (row.dataset.status !== s.status) {
      row.classList.remove('pl-flash'); void row.offsetWidth; row.classList.add('pl-flash');
    }
    row.dataset.status = s.status;
    const cells = row.children;
    cells[0].firstChild.style.background = COLORS[s.status];
    const vals = [null, s.status, s.detail || '', fmtMs(s.ms), new Date(s.at).toLocaleTimeString()];
    for (let i = 1; i < 5; i++) if (cells[i].textContent !== vals[i]) cells[i].textContent = vals[i];
  }
}

// Called on every status change; drawing is coalesced into one update per frame.
const pending = new Set();
export function renderGraph(el) {
  if (!el.__pl) { buildGraph(el); updateGraph(el); return; }
  if (pending.has(el)) return;
  pending.add(el);
  requestAnimationFrame(() => { pending.delete(el); updateGraph(el); });
}
