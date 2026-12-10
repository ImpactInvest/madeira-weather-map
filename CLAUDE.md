# Working on this project

## Front-end quality bar (the owner's standing instruction)

The front end has to feel like an Apple app: smooth, calm, and never janky. "It works" is not done.

- **Simplicity, always.** Remove what isn't needed: every label, number and control has to earn its place.
- **Writing.** Never use the long dash (—), in the app's text or in replies to the owner. Use a colon,
  a comma or a full stop instead. Never separate words with a middle dot (·) either: it reads as
  machine-made. Write it as a person would, and keep only the words that are needed.
  The browser tab is titled just "Madeira Map".
- **Motion.** Nothing pops or jumps. Things fade, ease and glide (eased curves, about 0.2 to 0.45 s).
  Move things on screen with GPU transforms (`translate3d`), never with `left`/`top` every frame.
  Map markers fade at the screen edges, behind terrain and when crowded, and never overlap.
- **Touch.** The page itself never moves: only the map and the lists inside panels do. Gestures
  follow the fingers exactly, as in Google/Apple Maps: one-finger drag, pinch, twist to spin,
  two-finger slide to tilt (a spread or twist during the slide zooms and spins too: all motions connect),
  double tap to zoom, single tap on the map to hide the panels. On a laptop:
  press and drag moves the map. Two fingers on a trackpad act as on a touch screen: pinch zooms 1:1 about
  the cursor, sliding up tilts toward the horizon and down looks back down, twist (Safari) or a sideways
  slide spins (a diagonal slide spins and tilts at once). A mouse wheel zooms; each burst of scrolling is
  told apart as trackpad or wheel from its steps. Right-drag turns and tilts and scrolling during it zooms
  (`test/ui/trackpad.e2e.cjs`, `test/ui/lib/trackpadchecks.js`).
- **Performance.** Heavy work (cloud volumes, noise textures) runs in workers, never on the main
  thread after load. Clouds are drawn into a smaller buffer; `src/governor.js` picks its size from the
  measured frame rate and never changes it during a gesture. Nothing loops invisibly.
- **Layout.** No text overlaps or runs off the screen at any size: portrait phone, landscape
  phone, small window, desktop.
- **Centred icons.** An icon sits at the exact centre of its button, which the hover circle makes
  plain. Draw glyphs such as the close × as an SVG or CSS shape centred on the box (the `.x` class
  does this), never as a typed character: fonts set it on their baseline, a pixel or two low and
  different in every font. `test/ui/lib/soschecks.js` checks every close button.

### Test every branch before its pull request (the owner's rule)

No pull request is opened until its branch has been tested and shown to do what it is meant to,
in Chrome **and** the Safari engine, on a phone and a laptop. Deploy only once all the tested pull
requests are ready, and only when the owner asks. The full recipe, one command per browser and device,
is the `ui-testing` skill (`.claude/skills/ui-testing/SKILL.md`): `npm run test:all` runs everything
side by side in about 8 minutes (run it in the background); `npm run test:changed` is the quick pass while working.

### Test like a user before calling front-end work done

1. Run the automated UI checks: `npm run test:ui`. These run in a phone-sized Chromium with real
   multi-touch input and check gestures (including shaky fingers, wrist turns, fingers reported one at
   a time and slow frames), the compass, marker smoothness and hiding behind mountains, and a layout
   sweep at 13 screen sizes, and that no frame drops after load (Chrome, Safari-like and a 4x slower
   CPU). Also run `npm test`. `test/ui/devices.e2e.cjs` walks through the app on a phone and a laptop
   and saves a screenshot of each state to `test/ui/shots/`. `npm run test:safari` runs the walkthrough
   (`test/ui/lib/*checks.js`) and a layout audit in WebKit, Safari's engine, in the sandbox:
   WebKitGTK through its WebDriver under a virtual screen, phone and laptop profiles, with
   `-- --shots DIR` for screenshots (`scripts/safari_test.sh` installs it the first time). Run it
   here, not on GitHub Actions (the owner's choice), before opening a pull request.
2. Then use the app as a person would, in a headless browser, on a phone (390×760, touch) and a
   desktop (1280×800), and look at a screenshot of every state:
   - pan, twist, tilt, zoom in fully and out fully, tap the compass;
   - tap a marker, open and close every panel and popover, tap the map with a popover open;
   - hide and show the panels; turn the phone to landscape; open the pipeline view (`?pipeline` in the address).
   At each state, check in code that no text or icon overlaps or leaves the screen, and look at every
   screenshot yourself after the last change (a log saying "no problems" is not enough). Prove each
   check works by showing it catches a known bug.
3. Hunt for edge cases instead of following the happy path: slow frames, taps landing on markers,
   things hidden under panels, the screen edges, the smallest and largest zoom.

Software WebGL in the sandbox is slow. For timing-sensitive checks, swap `renderer.render` for a cheap
`camera.updateMatrixWorld()`, or give synthetic input real timestamps. Say plainly what could not be
tested on a real device (for example, iOS Safari's rubber-banding).

## Conventions

- World: x is km east, z is km south, bearing 0 points to −z, heights in km (VEX = 2 is for display only).
- Develop on the session branch. Merge to `main` only when the owner asks.
