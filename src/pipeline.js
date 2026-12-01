// Observable data pipeline: every source / processing step is a node with a live status.
// The graph is drawn in the "Data pipeline" panel so you can see where things break.

export const NODES = [
  // column 0: where data comes from
  { id: 'src_openmeteo', col: 0, row: 0, kind: 'source', label: 'Open-Meteo forecast', sub: 'fetched hourly by the server' },
  { id: 'src_metar', col: 0, row: 1, kind: 'source', label: 'Airport reports', sub: 'measured cloud base (METAR)' },
  { id: 'src_cams', col: 0, row: 2, kind: 'source', label: 'Webcam frames', sub: 'analysed, never stored' },
  { id: 'src_live', col: 0, row: 3, kind: 'source', label: 'Open-Meteo direct', sub: 'browser fallback' },
  { id: 'src_cache', col: 0, row: 4, kind: 'source', label: 'Browser cache', sub: 'last good forecast' },
  { id: 'src_terrain', col: 0, row: 5, kind: 'source', label: 'Terrain DEM', sub: 'data/heightmap.png' },
  { id: 'src_webcams', col: 0, row: 6, kind: 'source', label: 'Webcam registry', sub: 'data/webcams.json' },
  // column 1: storage and checks
  { id: 'db', col: 1, row: 0.5, kind: 'step', label: 'Database', sub: 'Neon Postgres' },
  { id: 'verify', col: 1, row: 2, kind: 'step', label: 'Forecast vs reality', sub: 'cameras + airports' },
  { id: 'ingest', col: 1, row: 3.5, kind: 'step', label: 'Forecast ingest', sub: 'first source that works' },
  { id: 'validate', col: 1, row: 5, kind: 'step', label: 'Validation', sub: 'coverage per variable group' },
  // column 2: models
  { id: 'cloud3d', col: 2, row: 0.5, kind: 'model', label: '3D cloud model', sub: 'humidity, inversion, LCL' },
  { id: 'oro', col: 2, row: 2, kind: 'model', label: 'Terrain flow', sub: 'over or around the island' },
  { id: 'obsfix', col: 2, row: 3.5, kind: 'model', label: 'Height correction', sub: 'from observations' },
  { id: 'sun', col: 2, row: 5, kind: 'model', label: 'Sun position', sub: 'computed locally' },
  // column 3: what you see
  { id: 'render', col: 3, row: 0.5, kind: 'out', label: '3D map', sub: 'WebGL2 volume render' },
  { id: 'windviz', col: 3, row: 2, kind: 'out', label: 'Wind flow', sub: 'streaks + cloud travel' },
  { id: 'sunset', col: 3, row: 3.5, kind: 'out', label: 'Sunset scores', sub: 'ray to the sun per spot' },
  { id: 'camlayer', col: 3, row: 6, kind: 'out', label: 'Webcam layer', sub: 'feeds + confirmation' },
];
export const EDGES = [
  ['src_openmeteo', 'db'], ['src_metar', 'db'], ['src_cams', 'db'], ['db', 'verify'], ['db', 'ingest'],
  ['src_live', 'ingest'], ['src_cache', 'ingest'], ['ingest', 'validate'],
  ['validate', 'cloud3d'], ['src_terrain', 'oro'], ['oro', 'cloud3d'], ['verify', 'obsfix'], ['obsfix', 'cloud3d'],
  ['cloud3d', 'render'], ['validate', 'windviz'], ['cloud3d', 'sunset'], ['sun', 'sunset'],
  ['src_webcams', 'camlayer'], ['verify', 'camlayer'],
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
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function renderGraph(el) {
  const W = 190, H = 54, GX = 60, GY = 16, PAD = 8;
  const pos = (n) => ({ x: PAD + n.col * (W + GX), y: PAD + 22 + n.row * (H + GY) });
  const width = PAD * 2 + 4 * W + 3 * GX, height = PAD * 2 + 22 + 7.5 * (H + GY);
  let svg = `<svg viewBox="0 0 ${width} ${height}" style="width:100%;min-width:720px;height:auto;display:block" role="img" aria-label="Data pipeline graph">`;
  ['Sources', 'Ingest', 'Models', 'Outputs'].forEach((t, c) => {
    svg += `<text x="${PAD + c * (W + GX)}" y="${PAD + 10}" class="pl-col">${t}</text>`;
  });
  for (const [a, b] of EDGES) {
    const na = NODES.find((n) => n.id === a), nb = NODES.find((n) => n.id === b);
    const pa = pos(na), pb = pos(nb), sa = state.get(a).status;
    const x1 = pa.x + W, y1 = pa.y + H / 2, x2 = pb.x, y2 = pb.y + H / 2, mx = (x1 + x2) / 2;
    const live = sa === 'ok' || sa === 'warn';
    const d = na.col === nb.col // same column: short vertical link
      ? (Math.abs(na.row - nb.row) > 1.7 // not neighbours: loop around the outside instead of crossing boxes
        ? `M${x1},${y1} C${x1 + 38},${y1} ${x1 + 38},${y2} ${x1},${y2}`
        : `M${pa.x + W / 2},${pa.y < pb.y ? pa.y + H : pa.y} L${pb.x + W / 2},${pa.y < pb.y ? pb.y : pb.y + H}`)
      : `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
    svg += `<path d="${d}" fill="none" stroke="${live ? COLORS[sa] : 'rgba(255,255,255,0.18)'}" stroke-width="${live ? 1.5 : 1}" ${sa === 'fail' ? 'stroke-dasharray="4 4"' : ''} opacity="${live ? 0.9 : 0.6}"/>`;
  }
  for (const n of NODES) {
    const p = pos(n), s = state.get(n.id), c = COLORS[s.status];
    svg += `<g class="pl-node" data-id="${n.id}" tabindex="0"><title>${esc(n.label)} — ${s.status}${s.detail ? ': ' + esc(s.detail) : ''}</title>`
      + `<rect x="${p.x}" y="${p.y}" width="${W}" height="${H}" rx="12" fill="rgba(255,255,255,0.06)" stroke="${c}" stroke-opacity="${s.status === 'idle' || s.status === 'skipped' ? 0.35 : 0.9}" stroke-width="1.25"/>`
      + `<circle cx="${p.x + 15}" cy="${p.y + 18}" r="4.5" fill="${c}"/>`
      + `<text x="${p.x + 27}" y="${p.y + 22}" class="pl-label">${esc(n.label)}</text>`
      + `<text x="${p.x + 27}" y="${p.y + 40}" class="pl-sub">${esc((s.detail || n.sub).slice(0, 30))}${(s.detail || n.sub).length > 30 ? '…' : ''}</text></g>`;
  }
  svg += '</svg>';
  const rows = NODES.filter((n) => state.get(n.id).status !== 'idle').map((n) => {
    const s = state.get(n.id);
    return `<tr><td><span class="pl-dot" style="background:${COLORS[s.status]}"></span>${esc(n.label)}</td><td>${s.status}</td><td>${esc(s.detail || '')}</td><td>${s.ms != null ? Math.round(s.ms) + ' ms' : ''}</td><td>${new Date(s.at).toLocaleTimeString()}</td></tr>`;
  }).join('');
  el.innerHTML = `<div class="pl-scroll">${svg}</div><table class="pl-table"><thead><tr><th>Stage</th><th>Status</th><th>Detail</th><th>Time</th><th>At</th></tr></thead><tbody>${rows}</tbody></table>`;
}
