---
name: ui-testing
description: Test a madeira-weather-map branch like a user in Chrome and Safari (WebKit), phone and laptop, before opening a pull request. Use for any front-end change.
---

# Test a branch before its pull request

The owner's rule: every branch is tested, and shown to do what it was meant to do, **before** a pull
request is opened. Deploys happen only once all the tested pull requests are ready. This is the recipe.
Run it from the repository root. Nothing here needs a real phone, an account or a network beyond the
first-time install.

## 1. One command per browser and device

| Browser and device | Command | Where | Time (cloud sandbox) |
|---|---|---|---|
| Unit tests | `npm test` (after `npm ci` in a fresh sandbox) | anywhere | seconds |
| Everything: unit, Chrome and Safari engine, phone and laptop, Safari gestures | `npm run test:all` | sandbox | about 8 min |
| Only the jobs the branch's changes can affect (quick pass while working) | `npm run test:changed` | sandbox | depends on the change |
| Chrome, phone and laptop, every UI check | `npm run test:ui` | anywhere | about 6 min |
| Named jobs only, e.g. routes and polish | `node scripts/ui_test.mjs trails polish` | anywhere | a few min |
| Safari engine, phone and laptop | `node scripts/ui_test.mjs --safari` | sandbox or Linux (WebKitGTK) | about 3 min |
| List the job names | `node scripts/ui_test.mjs --list` | anywhere | instant |
| Chrome, partner brands (flag off and `?brand=savoy`) | `node scripts/ui_test.mjs brand` | anywhere | about 5 min |
| Chrome, another partner brand | `BRAND=<id> node test/ui/brand.e2e.cjs` | anywhere | about 5 min |
| Safari engine, a partner brand | `npm run test:safari -- --query brand=<id>` (savoy, portobay, ...) | sandbox or Linux (WebKitGTK) | about 6 min |

`scripts/ui_test.mjs` runs 4 jobs side by side, longest first, each on a free port, and prints each
job's full log when it ends, then a summary (logs also in `/tmp/ui-test-logs/`). `smooth` and
`markers` measure frame timing, so they run alone at the end. Do not raise `--jobs` above 4 on the
4-core sandbox: timing checks start failing and it is no faster. `test:changed` runs everything when
it can't tell what a changed file affects; always finish with `npm run test:all` before a pull request.
A new `test/ui/*.e2e.cjs` file must be added to the job list (`ALL`) in `scripts/ui_test.mjs`, or no
runner runs it. Serve on a free port (`listen(0)`) and load the app with `openApp` from `test/ui/lib/harness.cjs`.

Add `--shots DIR` to save a screenshot of every Safari state it visits;
`test/ui/devices.e2e.cjs` saves its screenshots to `test/ui/shots/`. Look at them yourself.
Each line of output starts with PASS or FAIL; a run passes only with no FAIL and exit code 0.
A full run takes over two minutes: run it in the background and read the log (a foreground command
is capped at 10 minutes), and never start a second copy while one runs (the box has 4 cores).

Known flake: Safari laptop "the pipeline view closes" (and the popover checks right after it) fails
now and then, on main too. Re-run `node scripts/ui_test.mjs safari-laptop` before calling it a regression.

### The order before a pull request

Everything runs in this session, in emulators. Do not use GitHub Actions as the test step (the
owner's rule, 8 Dec 2026): it is slow, and its results and screenshots can't be read from here.

1. While working: `npm run test:changed`.
2. Before the pull request: `npm run test:all` (Chrome and the Safari engine, phone and laptop), with
   `--shots` if the change is visual. A new feature adds its checks to `test/ui/lib/` so the Safari
   runner covers it.
3. Look at the screenshots, then open the pull request with a Testing section: what ran, the
   results, and what could not be tested on a real device.

### What each engine is

* **Chrome**: Playwright's Chromium. The phone is 390×760 with real multi-touch input sent through
  the DevTools protocol (`Input.dispatchTouchEvent`), the laptop 1280×800 with a real mouse.
* **Safari engine (the one to use)**: WebKitGTK 2.5x, the same WebKit engine as Safari (layout, CSS,
  JavaScript, WebGL 2), driven by its own WebDriver (`WebKitWebDriver`) through Selenium under a
  virtual screen (`xvfb-run`). `scripts/safari_test.sh` installs it the first time with apt and pip.
  The phone profile has an iPhone user agent and synthetic `pointerType: 'touch'` pointer events;
  the laptop profile clicks with a real WebDriver mouse. It runs the shared in-page checks
  (`test/ui/lib/*.js`) and a layout audit.
* **Not covered by any of them**: iOS Safari itself (rubber-banding, the collapsing toolbar, Apple's
  touch timing and GPU) and macOS Safari's trackpad gestures. Say so plainly in the pull request.

## 2. How the checks are built (so new features get the same)

* In-page checks live in `test/ui/lib/<name>checks.js` as one async function `window.__<name>Checks`
  that returns `[[name, ok, detail], ...]`. The Safari runner (`test/ui/webkit/run.py`) loads every
  `*checks.js` file and runs each such function, so a new file is picked up with no runner change;
  the Chrome runner for the feature injects the same file. Follow `test/ui/lib/trailchecks.js`.
* The runner supplies `tap(x, y)`; the checks never fake input themselves.
* Software WebGL in the sandbox draws a frame in hundreds of milliseconds. For anything about timing
  or input (fades, taps, camera flights) swap in cheap frames:
  `renderer.render = (s, c) => c.updateMatrixWorld()`, and restore the real one for pixel checks.
  Without it a quick tap arrives as a long press and is ignored, a false failure.
* Judge fades per 1/60 s of real time, never per frame (a slow frame is a big step).
* To prove something is drawn, render one frame and read the pixel straight back
  (`gl.readPixels`, the canvas is not kept between frames), with the thing on and off.
* Prove each check can fail: break the feature on purpose once (for example remove
  `side: THREE.DoubleSide` from the route ribbons, which hides half of every route) and see the check
  go red, then put it back.
* Wait for conditions (`until(() => ...)`), not fixed sleeps: the sandbox speed varies a lot.

## 3. Look like a person, then hunt edge cases

After the commands pass, use the app in both engines at phone (390×760, touch) and laptop (1280×800)
size and **look at every screenshot yourself** after the last change:

* pan, twist, tilt, zoom fully in and out, tap the compass;
* open every panel, popover and card; tap the map with each open; hide and show the panels;
* landscape phone (844×390), a small window (320×640), a big one (1440×900);
* the layers you changed on and off, quickly and repeatedly.

Edge cases worth a minute each: slow frames, a tap landing on a marker, a card under the timeline,
markers at the screen edge, the smallest and largest zoom, Porto Santo (the far east of the map),
a route hidden behind a ridge, toggling a layer during a camera flight.

## 4. Before opening the pull request

1. `npm run test:all` passes in this session (Chrome and the Safari engine, phone and laptop).
2. Screenshots of the new feature in both engines, phone and laptop, looked at.
3. The pull request lists what was run, the results, and what could not be tested (real iOS).
4. Do not merge or deploy: the owner merges and deploys once all tested pull requests are ready.

