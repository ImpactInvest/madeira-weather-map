// Shared by the Chromium runners (test/ui/*.e2e.cjs).
//
// openApp(page, url): load the app and wait until it is ready and the opening flight has landed.
// Software WebGL in the sandbox draws a frame in 1 to 3 s, so loading with real frames took about 9 s
// (the welcome screen lifts after 8 frames) and the opening flight about 40 s. Here the frames are cheap
// while the app loads (the same swap every runner already made after its fixed 9 s wait), then the real
// renderer is put back, so the checks start from the state they always had, only with the flight landed.
// devices.e2e.cjs, smooth.e2e.cjs and startup.e2e.cjs load the app their own way on purpose.
exports.openApp = async (p, url, { timeout = 60000 } = {}) => {
  await p.addInitScript(() => {
    const iv = setInterval(() => {
      const r = window.__mwm?.view?.renderer;
      if (!r) return;
      clearInterval(iv);
      const real = r.render;
      r.render = (s, c) => c.updateMatrixWorld();
      window.__loadRender = () => { if (r.render !== real) r.render = real; };
    }, 1);
  });
  await p.goto(url);
  await p.waitForFunction(() => document.body.classList.contains('ready') && window.__mwm && !window.__mwm.rig.busy, null, { timeout, polling: 50 });
  await p.evaluate(() => window.__loadRender());
};
