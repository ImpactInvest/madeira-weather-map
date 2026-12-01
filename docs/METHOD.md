# Method notes

What each step does, why it was chosen, and what has and has not been verified.

## 1. Forecast source

**Open-Meteo** was chosen because it is free, needs no key, allows browser (CORS) requests and serves several national models through one API, including pressure-level variables.

- Default model: **DWD ICON-EU** (~7 km, hourly, runs every 3 h). Alternatives in the UI: ECMWF IFS 0.25°, NOAA GFS, and Open-Meteo's "best match".
- Higher-resolution regional models (ICON-D2, AROME-France, HARMONIE, UKV) do not cover Madeira. IPMA runs AROME over Madeira but does not publish the gridded output.
- One request fetches a 9×7 grid over the domain plus 6 far-field points out to sea in the sunset direction: low/mid/high cloud cover, precipitation, relative humidity and geopotential height on 11 pressure levels (1000–300 hPa), wind on 4 levels. 54 hourly steps.
- The site first uses the hourly snapshot built by the GitHub Action, and only calls the API from the browser when that is missing or older than 100 minutes. Results are cached in the browser for an hour.

**Verified on 1 Dec 2026** (live calls to the API):

| Model | Result for the Madeira grid |
| --- | --- |
| `icon_eu` | all 37 variables present in all 69 columns |
| `gfs_global` | all 37 variables present |
| `ecmwf_ifs025` | no data on the 950, 900 and 800 hPa levels; the other 8 levels are present, which is enough for the humidity profile |
| `best_match` | not checked (rate limit reached during the test) |

**Quota.** One full load is weighted by Open-Meteo as about 255 calls. The free tier allows 600 per minute and 10,000 per day per IP, so roughly two loads a minute and 39 a day. That is why the snapshot comes first, and why switching model twice in a minute can return "limit exceeded" (shown in the pipeline view). CORS is open (`access-control-allow-origin: *`). The API can also answer "service overloaded" for minutes at a time; the fallbacks cover that.

## 2. From forecast columns to 3D cloud

For every column and hour:

1. Interpolate relative humidity to 48 height levels (0–12 km, denser near the ground) using the geopotential heights.
2. Convert humidity to cloud fraction with a Sundqvist-type scheme: `C = 1 − sqrt((1 − RH) / (1 − RHcrit))` for `RH > RHcrit`, with `RHcrit` = 0.86 below 2 km falling to 0.66 above 6 km.
3. Rescale within each band (low < 3 km, mid 3–8 km, high > 8 km) so the peak matches the model's own low/mid/high cloud cover. The model's cloud scheme stays the authority on *how much* cloud; humidity only decides *at what height*.
4. If there is no humidity profile, place the cover in fixed slabs (0.8–1.6 km, 4–5.5 km, 9–10.5 km).

Columns are interpolated horizontally onto a 96×80×48 volume.

**Terrain effect (optional, on by default).** A 7 km model cannot see Madeira's ridges. Where the low-level wind blows up a slope and the low levels are humid, cloud is added on the slope above ~450 m; on the lee side cloud is thinned. The forcing is `wind · terrain slope` on terrain smoothed to ~3 km. This is a physically motivated heuristic, not a flow model, and can be switched off to see the raw forecast.

Between hours the two volumes are blended linearly; small-scale texture is procedural noise that drifts with the wind. The texture is decoration, the placement is data.

## 3. Sunset score

For each viewpoint, at 35, 18 and 4 minutes before sea-level sunset, a ray is marched from the viewpoint towards the sun:

- blocked by terrain → no direct sun;
- otherwise accumulate optical depth through the 3D cloud (thin weighting for high ice cloud), continuing beyond the domain using the far-field columns, with earth curvature included.

Score = mostly the fraction of direct sun that gets through, with a bonus for 25–70 % mid/high cloud overhead (colour) and for standing above a low cloud deck (sea of clouds), and a heavy penalty if the viewpoint itself is inside cloud. Each score comes with a one-line reason.

Not included yet: aerosols/dust, humidity haze, and cloud beyond ~210 km.

## 4. Webcams

- **Registry** (`data/webcams.json`): 57 cameras from NetMadeira and Madeira-Web/Webcamtaxi with position, elevation, view bearing, field of view and a bearing confidence. Bearings were estimated from frames (sun position, coastline geometry); most are "low" or "medium" confidence and 11 are unknown.
- **Feeds**: NetMadeira via its official iframe embed (its direct image URLs carry short-lived anti-hotlinking tokens and are not used); Madeira-Web via YouTube embeds.
- **Sky analysis** (`scripts/analyze_webcams.py`, hourly, daytime only, YouTube thumbnails only): find bright, low-texture pixels in the upper 45 % of the frame, classify each as cloud when the normalised blue–red ratio `(B − R)/(B + R)` is below 0.15 (the fixed threshold from Li et al. 2011, HYTA), and flag fog when the whole frame has almost no contrast. Runs on CPU in a second.
- **Known weakness**: a camera looking down at blue sea can be read as clear sky. A proper sky mask per camera is the obvious next step.
- **Model vs webcams**: for cameras with a known bearing, the app computes the forecast's cloud cover along the view direction and reports the mean difference in the pipeline view. It is a sanity check, not a correction — observations are not yet fed back into the cloud field.

Other sources looked at: Windy Webcams API (key required, image tokens expire in 10 minutes on the free tier, no view-direction field), SkylineWebcams (stale frames), airport site (bot challenge).

## 5. Things considered and left for later

- **Satellite** (EUMETSAT EUMETView WMS, NASA GIBS): reachable without a key; a cloud-top or visible layer draped over the scene would give a true "now" picture and a way to nudge the first forecast hours.
- **Rain radar**: no public coverage of Madeira was found (IPMA's Porto Santo radar is not published as tiles).
- **Observation nudging**: blending webcam/satellite cloud into the first 1–3 hours.
- **Cloud shadows on the ground** and real-time-of-day terrain shadows.
