// The map key, the temperatures on the sunset spots and the rain wash in Chromium: a phone with real
// touch input, a laptop with a mouse, a small phone and a landscape phone. The checks live in
// lib/keychecks.js and run unchanged in WebKit (webkit/run.py).
//   node test/ui/keys.e2e.cjs            screenshots go to test/ui/shots/
//   ONLY=small node test/ui/keys.e2e.cjs  one device (phone, laptop, small, landscape)
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..'), shots = path.join(__dirname, 'shots');
const { openApp } = require('./lib/harness.cjs');
const types = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp' };
const srv = http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html';
  try { const b = fs.readFileSync(path.join(root, u)); r.writeHead(200, { 'content-type': types[u.split('.').pop()] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end('{}'); }
}).listen(0, async () => {
  const host = `http://localhost:${srv.address().port}`;
  fs.mkdirSync(shots, { recursive: true });
  const b = await chromium.launch(); let failed = 0;
  for (const dev of [
    { name: 'Chrome phone', viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { name: 'Chrome laptop', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
    { name: 'Chrome small phone', viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
    { name: 'Chrome landscape phone', viewport: { width: 760, height: 390 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
  ].filter((d) => !process.env.ONLY || d.name.toLowerCase().includes(process.env.ONLY))) {
    const ctx = await b.newContext(dev); const p = await ctx.newPage(); const errs = [];
    p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await openApp(p, host + '/?demo=1', { timeout: 120000 });
    await p.addScriptTag({ path: path.join(__dirname, 'lib', 'keychecks.js') });
    const cdp = dev.hasTouch ? await ctx.newCDPSession(p) : null;
    await p.exposeFunction('__tap', async (x, y) => {
      if (cdp) {
        const pt = [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt, timestamp: Date.now() / 1000 }); await new Promise((r) => setTimeout(r, 60));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: Date.now() / 1000 });
      } else await p.mouse.click(x, y, { noWaitAfter: true });
    });
    p.setDefaultTimeout(240000);
    const res = await p.evaluate(() => window.__keyChecks({ tap: (x, y) => window.__tap(x, y) }));
    for (const [n, ok, d] of res) { console.log(`${ok ? 'PASS' : 'FAIL'} [${dev.name}] ${n}${d ? '  (' + d + ')' : ''}`); if (!ok) failed++; }
    // screenshots: the temperatures on the map, and the open key
    const slug = dev.name.toLowerCase().replace(/ /g, '-');
    await p.evaluate(() => { document.getElementById('lTemps').click(); });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: path.join(shots, `keys-${slug}-temps.png`), timeout: 120000 });
    await p.evaluate(() => { document.getElementById('layersBtn').click(); document.getElementById('lCams').click(); });
    await p.waitForTimeout(1200);
    await p.screenshot({ path: path.join(shots, `keys-${slug}-key.png`), timeout: 120000 });
    if (errs.length) { console.log(`FAIL [${dev.name}] page errors: ${errs.join(' | ')}`); failed++; }
    await ctx.close();
  }
  console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
  process.exitCode = failed ? 1 : 0; await b.close(); srv.close();
});
