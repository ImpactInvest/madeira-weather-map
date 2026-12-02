// Rendering check: clouds are drawn in their own smaller pass and blended over the terrain, and the
// frame-rate governor shrinks that pass under slow frames and grows it back when frames are fast,
// without hunting.   node test/ui/render.e2e.cjs
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = process.argv[2] || path.join(__dirname, '..', '..');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png' };
const srv = http.createServer((q, r) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; const f = path.join(root, u);
  try { const b = fs.readFileSync(f); r.writeHead(200, { 'content-type': types[f.split('.').pop()] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end('{}'); } }).listen(8795, async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:8795/?demo=1'); await p.waitForTimeout(10000);
  const r = await p.evaluate(async () => {
    const v = window.__mwm.view, { renderer, camera, controls } = v;
    window.__mwm.rig.cancel(); controls.target.set(-14, 1.2, 3); camera.position.set(-26, 9, 26); controls.update();
    v.draw(); // one real frame
    // how much of the cloud image has cloud in it
    const rt = v.cloudRT, px = new Uint8Array(rt.width * rt.height * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, px);
    let cloudy = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 20) cloudy++;
    const buf = renderer.domElement, rtW = rt.width;
    const start = v.cloudScale;
    // governor, fed frame times as a real screen delivers them
    let changes = 0; const run = (n, dtOf) => { for (let k = 0; k < n; k++) if (v.adapt(dtOf(v.cloudScale))) changes++; };
    run(400, () => 40);                                   // a slow spell (loading, a heavy moment)
    const low = v.cloudScale;
    run(6000, () => 16.7);                                // then a 60 Hz screen keeping up
    const high = v.cloudScale;
    // a GPU on the edge: 60 fps at 70% clouds, 33 fps above that. Five minutes of frames.
    changes = 0; let at70 = 0; const N = 18000;
    for (let k = 0; k < N; k++) { if (v.adapt(v.cloudScale > 0.7 ? 30 : 16.7)) changes++; if (v.cloudScale === 0.7) at70++; }
    const edge = { changes, share70: at70 / N, final: v.cloudScale };
    // frames between the thresholds (about 50 fps): nothing moves
    let hunting = 0; for (let k = 0; k < 3000; k++) if (v.adapt(20)) hunting++;
    return { cloudyShare: cloudy / (px.length / 4), rtW, canvasW: buf.width, start, low, high, edge, hunting, fpsShown: typeof v.fps === 'function' };
  });
  console.log(JSON.stringify(r));
  const checks = [
    ['clouds are drawn into the cloud image', r.cloudyShare > 0.05],
    ['the cloud image is smaller than the screen on a phone', r.rtW < r.canvasW],
    ['slow frames shrink the cloud image', r.low < r.start],
    ['on a 60 Hz screen it grows back to full resolution', r.high === 1],
    ['a GPU on the edge settles at the scale it can hold (≥ 85% of the time, ≤ 12 changes in 5 min)', r.edge.share70 >= 0.85 && r.edge.changes <= 12],
    ['frames between the thresholds leave it alone', r.hunting === 0],
    ['no page errors', errs.length === 0],
  ];
  for (const [n, ok] of checks) console.log((ok ? 'PASS ' : 'FAIL ') + n);
  process.exitCode = checks.every((c) => c[1]) ? 0 : 1;
  await b.close(); srv.close();
});
