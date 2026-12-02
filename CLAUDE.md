# Working on this project

## Front-end quality bar (the owner's standing instruction)

The front end has to feel like an Apple app: smooth, calm, and never janky. "It works" is not done.

- **Motion.** Nothing pops or jumps. Things fade, ease and glide (eased curves, about 0.2 to 0.45 s).
  Move things on screen with GPU transforms (`translate3d`), never with `left`/`top` every frame.
  Map markers fade at the screen edges, behind terrain and when crowded, and never overlap.
- **Touch.** The page itself never moves: only the map and the lists inside panels do. Gestures
  follow the fingers exactly, as in Google/Apple Maps: one-finger drag, pinch, twist to spin,
  two-finger slide to tilt, double tap to zoom, single tap on the map to hide the panels.
- **Layout.** No text overlaps or runs off the screen at any size: portrait phone, landscape
  phone, small window, desktop.

### Test like a user before calling front-end work done

1. Run the automated UI checks: `npm run test:ui`. These run in a phone-sized Chromium with real
   multi-touch input and check gestures (including shaky fingers, wrist turns, fingers reported one at
   a time and slow frames, plus the glide after a pinch or twist), the compass, marker smoothness and
   hiding behind mountains, a layout sweep at 13 screen sizes, and the cloud pass and frame-rate
   governor. Also run `npm test`.
2. Then use the app as a person would, in a headless browser, on a phone (390×760, touch) and a
   desktop (1280×800), and look at a screenshot of every state:
   - pan, twist, tilt, zoom in fully and out fully, tap the compass;
   - tap a marker, open and close every panel and popover, tap the map with a popover open;
   - hide and show the panels; turn the phone to landscape; open the pipeline view.
   At each state, check in code that no text or icon overlaps or leaves the screen, and look at every
   screenshot yourself after the last change (a log saying "no problems" is not enough). Prove each
   check works by showing it catches a known bug.
3. Hunt for edge cases instead of following the happy path: slow frames, taps landing on markers,
   things hidden under panels, the screen edges, the smallest and largest zoom.

Software WebGL in the sandbox is slow. For timing-sensitive checks, swap `S.view.draw` (one frame: terrain,
the smaller cloud pass, then the overlay) for a cheap `camera.updateMatrixWorld()`. Give synthetic touches
real finger timestamps (CDP `timestamp`), since the app times gestures from the input events.

The owner uses Safari on an iPhone. Safari runs on WebKit, and Playwright's WebKit build comes from
`cdn.playwright.dev` (now on the environment's allowed hosts). Install it into the scratchpad with
`PLAYWRIGHT_BROWSERS_PATH=<scratchpad>/pw-webkit node /opt/node-tools/node_modules/playwright/cli.js install webkit`
once the owner allows it, and test in it too. Say plainly what could not be tested on a real device (for
example, iOS Safari's rubber-banding, or the frame rate on a real iPhone GPU).

### Rendering and smoothness

- Clouds are ray-marched into their own smaller image (`cloudScale`, 50–100% of the canvas), then
  softened and blended over the sharp terrain. A frame-rate governor (`view.adapt`) moves that scale in
  steps with hysteresis. Never resize the whole canvas per frame.
- Gestures time everything from the events' own time stamps, never from when a busy frame handled them.

## Conventions

- World: x is km east, z is km south, bearing 0 points to −z, heights in km (VEX = 2 is for display only).
- Develop on the session branch. Merge to `main` only when the owner asks.
