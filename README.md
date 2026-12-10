# madeira-weather-map

A free, open-source 3D map of **Madeira** showing where the clouds, rain and wind are now and over the next two days, so you can pick a sunset viewpoint and know whether you will be under, inside or above the clouds.

**Live:** https://madeira-weather-map.vercel.app

![Madeira with the ICON-EU forecast](docs/screenshot.png)

## What it does

- **3D island** you can orbit, pan and zoom.
- **Volumetric clouds at the right height.** Cloud base comes from the lifting condensation level, cloud top from the trade-wind inversion, and both are corrected with what airports and mountain webcams actually report.
- **Clouds that move with the wind.** Between forecast hours each cloud layer travels with the wind at its own height, while cap and upslope clouds stay attached to the terrain that creates them.
- **Timeline**: drag or play from 6 hours ago to 48 hours ahead; sun and light follow.
- **The real night sky**: about 2,000 stars from the Yale Bright Star Catalogue and the moon, each where it really stands over Madeira at the time shown, the moon in its true phase. A risen moon lights the land, the sea and the clouds.
- **22 sunset viewpoints** on the map (layer "Sunset spots"): tap one to fly there. **Sunset** on the timeline jumps to just before the next sunset, and the 90 minutes before each sunset glow on the track.
- **Wind** as animated streaks that bend around the island. **Rain** as shafts under cloud, and a blue wash on the land, the sea and the raining clouds wherever rain is expected, deeper where it is heavier.
- **Temperatures** (layer "Temperatures"): each sunset spot shows the temperature at its own height for the time on the timeline, taken from the forecast's own temperature profile, so the trade-wind inversion's warm peaks show.
- **A key in the Layers panel**: each layer shows what it looks like on the map, with scales for wind and rain and the webcam dots' sky colours.
- **Webcams as ground truth**: 57 cameras with live feeds. Every run, each frame is analysed: is the camera inside cloud, and how cloudy is its sky? Markers show what each camera sees and whether the forecast agrees.
- **Data pipeline view**: a live diagram of every source, store, check and model with its status and the reason when something breaks. It has no button on the site; add `?pipeline` to the address to open it.
- **Webcam cloud map**: each camera's heading, zoom and tilt are measured by matching its skyline against the terrain model; what it sees (clear sky, visible slopes, cloud) becomes 3D evidence, fused across cameras so crossing views pin clouds down, and the forecast volume is nudged towards it for a few hours. The cells it saw are always shown on the map.
- **Automatic model choice**: every pipeline run checks each stored forecast model against the webcams and airport reports; the app shows the one that has matched best over the last 7 days (scores in the pipeline view).

### Controls

| | Phone / tablet | Mouse / trackpad | Keyboard |
| --- | --- | --- | --- |
| Move the map | one finger drag | press and drag | |
| Spin and tilt | two fingers: twist to spin, slide up/down to tilt | trackpad: two fingers, as on a phone (slide up/down to tilt, sideways or twist to spin); mouse: right-drag / ⌘-drag | |
| Zoom | pinch, or double tap | pinch, mouse wheel, or double click | `+` `-` |
| Time | drag the timeline | drag the timeline | `←` `→` (15 min, with Shift 1 h), `Space` to play |
| Close a panel | × | × | `Esc` |

Only real data is shown. If every source fails the app says so; synthetic weather exists only behind `?demo=1` for development.

## How the data flows

```mermaid
flowchart LR
  OM[Open-Meteo forecast] --> DB[(Neon Postgres)]
  ME[Airport reports - METAR] --> DB
  WC[Webcam frames - analysed, not stored] --> DB
  DB --> VF[Forecast vs reality]
  DB --> IN[Forecast ingest]
  OMB[Open-Meteo direct - browser fallback] --> IN
  IN --> VA[Validation] --> CM[3D cloud model]
  TE[Terrain DEM] --> TF[Terrain flow] --> CM
  VF --> HC[Height correction] --> CM
  CM --> MAP[3D map]
  VA --> WIND[Wind flow]
  VF --> CAM[Webcam layer]
```

One server pipeline (`server/pipeline.js`) runs when someone taps **Refresh now** in the app's options, and once a day at midday (the forecast itself is refreshed every two hours, within a hard call budget, see the method notes): fetch forecast → fetch airport reports → fetch and analyse webcam frames → compare forecast with observations → store everything. The browser reads the result from two endpoints and builds the 3D clouds locally.

| Endpoint | Returns |
| --- | --- |
| `GET /api/forecast?model=icon_eu` | latest stored forecast (refreshed when older than ~1 h) |
| `GET /api/state` | last pipeline run stage by stage, the forecast-vs-observation analysis, 7-day skill |
| `GET /api/run` | runs the pipeline now (at most once every 20 minutes) |

Database tables: `forecast_runs` (7 days), `observations` (90 days), `verification` (kept), `pipeline_runs` (30 days), `api_calls` (the rate-limit ledger, 7 days). The schema is created automatically on first use.

Method, formulas and sources: [docs/METHOD.md](docs/METHOD.md).

## Privacy and usage counting

Nothing about a visitor is stored or sent until they tap Accept on the cookie card (`src/usage.js`).
After Accept, a first-party cookie (`mwm_vid`, a random id, 13 months) lets the app count visits, taps on
each control, time with the app on screen, load time and browser errors, sent to `/api/collect` and kept
in the app's own Postgres (`usage_events`) for 13 months. No IP address or user agent string is stored,
only the kind of device, the browser family and the country. Decline stores only the answer. Layers,
Privacy changes the answer; declining after accepting deletes everything stored under that cookie.
Every request to the app's API is logged with its status and time (`api_requests`, 90 days) so server
errors show up on the owner's dashboard, which reads these tables through the Neon connector.

## Cost

Free tiers throughout: Vercel Hobby (static site + three small functions), Neon free plan, Open-Meteo without a key, NOAA aviation weather API.

## Run it locally

```bash
npm install
```

```bash
DATABASE_URL=postgres://user:pass@host/db node scripts/dev_server.mjs 8000
```

Open `http://localhost:8000`. Any Postgres works. Without a database the app still runs by fetching the forecast directly from the browser; add `?demo=1` for synthetic weather.

```bash
npm test
```

```bash
DATABASE_URL=... npm run pipeline
```

## Deploy your own

1. Import the repo in Vercel (no framework, no build step).
2. Add a Postgres database (Vercel → Storage → Neon) so `DATABASE_URL` is set.

## Data sources and terms

| What | Source | Terms |
| --- | --- | --- |
| Forecast | [Open-Meteo](https://open-meteo.com/) (DWD ICON-EU default; ECMWF, GFS selectable) | CC BY 4.0, free for non-commercial use |
| Cloud-base observations | NOAA Aviation Weather Center data API (METAR LPMA, LPPS) | public domain |
| Terrain | Mapzen Terrain Tiles on AWS Open Data | open, attribution |
| Webcams | NetMadeira, Madeira-Web / Webcamtaxi | embeds only; images belong to the operators |
| 3D engine | three.js (vendored) | MIT |

**Webcam frames are never stored or republished.** The pipeline downloads one frame per camera per run, reduces it to a handful of numbers and discards it. NetMadeira frames are read from its public embed page at low frequency. If you operate a camera and want it removed, open an issue.

## Known limits

- The forecast grid is ~7 km on a 57 km island. Placement is "which side, how high", not street level.
- Webcam sky-cover percentages are rough until a camera has ~25 daytime frames of history to calibrate against; "inside cloud" detection is the reliable signal.
- Webcam view directions are estimates. Corrections welcome in `data/webcams.json`.
- No public rain radar covers Madeira; rain is forecast-only.

## Repo layout

```
index.html, src/       browser app (ES modules, no build)
  cloudfield.js        forecast columns -> 3D cloud volume (shared with the server)
  scene.js             three.js scene and the cloud ray-marcher
  camera.js            camera feel: eased zoom, touch gestures, guards
  wind.js              wind streaks
  compare.js           forecast-vs-observation helpers (shared with the server)
  pipeline.js          pipeline status graph
api/                   Vercel functions: forecast, state, run
server/                pipeline, database, webcam frame analysis, sources
data/                  heightmap, viewpoints, webcam registry
test/                  model tests (node --test)
```

MIT licensed. Contributions welcome. Good first ones: fix a webcam bearing, add a viewpoint in `data/spots.json`.
