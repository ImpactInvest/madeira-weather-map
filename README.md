# maderia-weather-map

A free, open-source 3D map of **Madeira** that shows where the clouds, rain and wind are now and over the next two days — so you can find the best place to watch the sunset.

![Madeira with the ICON-EU forecast of 1 Dec 2026](docs/screenshot.png)

| Sunset view | Data pipeline view |
| --- | --- |
| ![Sunset](docs/screenshot-sunset.png) | ![Pipeline](docs/screenshot-pipeline.png) |

## What it does

- **3D island** you can orbit, pan and zoom (30 m-class terrain, 2× vertical exaggeration).
- **Volumetric clouds** built from the forecast's humidity profile, so you can see whether a viewpoint is *under*, *inside* or *above* the cloud deck.
- **Timeline** along the bottom: drag it or press play, from 6 hours ago to 48 hours ahead. The sun moves and the light changes with it.
- **Sunset score (0–100)** for 22 viewpoints, for today and tomorrow.
- **Wind** as animated streaks, **rain** as shafts under the cloud.
- **Webcams**: 57 public cameras placed on the map with their view direction, with a toggle to open the live feeds.
- **Data pipeline view**: a live diagram of every source, check and model, coloured by status, so you can see exactly what is working, what fell back and what broke.

## Cost

Zero. It is a static site (GitHub Pages), the weather API needs no key, and the hourly refresh runs on free GitHub Actions minutes for public repos. There is no server and no database.

## Run it locally

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`. Add `?demo=1` to force the synthetic dataset. No build step, no dependencies to install (three.js is vendored).

## Deploy your own

1. Fork or push this repo to GitHub.
2. Repo **Settings → Pages → Source: GitHub Actions**.
3. The workflow in `.github/workflows/deploy.yml` publishes on every push and refreshes data hourly.

## How the data flows

```mermaid
flowchart LR
  B[Repo snapshot<br>hourly GitHub Action] --> I[Forecast ingest]
  A[Open-Meteo API<br>live, from the browser] --> I
  C[Browser cache] --> I
  D[Demo generator<br>last resort, flagged] --> I
  I --> V[Validation<br>coverage per variable group]
  V --> M[3D cloud model]
  T[Terrain DEM] --> O[Terrain effect] --> M
  V --> O
  M --> R[3D map]
  V --> W[Wind flow]
  M --> S[Sunset scores]
  SUN[Sun position] --> S
  WR[Webcam registry] --> L[Webcam layer]
  WO[Webcam sky analysis<br>hourly GitHub Action] --> X[Model vs webcams] --> L
  M --> X
```

The same graph is drawn live inside the app (round button, top right). Ingest tries the sources in order (fresh browser cache, hourly snapshot, live API, stale copies) and says which one it used and why; if everything real fails, the app shows synthetic data under a visible "Demo data" banner rather than pretending.

Details of each step, the formulas and their limits are in [docs/METHOD.md](docs/METHOD.md).

## Data sources and licences

| What | Source | Licence / terms |
| --- | --- | --- |
| Forecast | [Open-Meteo](https://open-meteo.com/) (DWD ICON-EU by default; ECMWF, GFS selectable) | CC BY 4.0, free for non-commercial use |
| Terrain | Mapzen Terrain Tiles on AWS Open Data | Open, attribution — see their notice |
| Webcams | NetMadeira (official iframe embed), Madeira-Web / Webcamtaxi (YouTube embed) | Embeds only; images belong to the operators |
| 3D engine | three.js (vendored) | MIT |

Webcam frames are never stored or redistributed. The optional sky analysis downloads public YouTube live thumbnails, keeps one number per camera and discards the image. If you are a camera operator and want a camera removed, open an issue.

## Known limits

- The forecast grid is ~7 km. The island is 57 km long, so clouds are shaped by a handful of model columns plus a terrain correction. Treat it as "which side of the island, and how high is the deck", not "which street".
- The sunset score is a transparent heuristic, not a trained model.
- Webcam view directions are estimates (each has a confidence). Corrections welcome in `data/webcams.json`.
- No rain radar covers Madeira publicly, so rain is forecast-only.

## Repo layout

```
index.html            page shell
src/                  app (ES modules, no build)
  openmeteo.js        API request + normalisation (shared with the Node script)
  weather.js          ingest fallbacks + validation
  cloudfield.js       humidity profile -> 3D cloud volume, terrain effect
  scene.js            three.js scene and the cloud/rain ray-marcher
  wind.js             animated wind streaks
  sunset.js           sunset scoring
  pipeline.js         status registry + pipeline diagram
data/                 heightmap, viewpoints, webcam registry
scripts/              build_terrain.py, fetch_weather.mjs, analyze_webcams.py
docs/                 method notes, webcam source notes
```

## Contributing

Good first contributions: correct a webcam bearing, add a viewpoint to `data/spots.json`, or compare scores against a real sunset and report back.

MIT licensed.
