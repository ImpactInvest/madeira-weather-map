# Method notes

What each step does, the sources behind it, and what has and has not been verified.
Citations marked † were located (DOI or URL) during the literature review for this project; those marked ‡ are standard references cited from memory and not re-read for this work.

## 1. Forecast

**Open-Meteo**, model **DWD ICON-EU** (~7 km, hourly, new run every 3 h); ECMWF IFS 0.25° and NOAA GFS selectable. No finer public model covers Madeira (IPMA's AROME-Madeira output is not published).

One request covers a 9×7 grid plus 6 points out to sea toward the sunset: low/mid/high cloud cover, precipitation, 2 m temperature and dew point, and relative humidity, temperature and geopotential height on 11 pressure levels (1000–300 hPa), wind on 4 levels, 54 hourly steps.

Verified live on 1 Dec 2026: `icon_eu` and `gfs_global` return every requested variable for Madeira; `ecmwf_ifs025` has no data on 950/900/800 hPa (8 levels remain). One full request is weighted by Open-Meteo at roughly 250–350 "calls"; the free tier allows 600 per minute, 5,000 per hour and 10,000 per day per IP, and shared cloud IPs can hit the hourly limit. That is why the server fetches once an hour and stores the result, and why the browser can fall back to fetching directly.

### Staying inside the rate limits

| Service | Limit | What the pipeline does |
| --- | --- | --- |
| Open-Meteo (free) | 600 weighted calls/min, 5,000/h, 10,000/day per IP | One request costs 345 (measured from the `x-ratelimit-cost` header). The default model is refreshed at most every 2 h, other models at most every 6 h and only when someone asks for them. Every request is logged in `api_calls`; a request that would pass 80 % of any limit (480 / 4,000 / 8,000) is not sent and the stored forecast is served instead. Budget is reserved before sending, so simultaneous visitors cannot both trigger a fetch. Any 429 response starts a one-hour back-off. |
| Open-Meteo from the browser (fallback only) | same limits, per visitor IP | Used only when the server is unreachable, and at most once an hour per browser. |
| NOAA aviation weather API | no key; they ask for moderate use | One request per pipeline run. |
| Webcam hosts | none published | One frame per camera per run, daylight only; runs are at least 20 minutes apart. |

Usage against the budget is shown on the "Open-Meteo forecast" box in the pipeline view and returned by `/api/state` (`usage`).

## 2. Cloud height

The question that matters on Madeira is vertical: is a viewpoint under, in or above the deck.

1. **Humidity to cloud fraction.** Relative humidity is interpolated to 48 height levels (0–12 km, ~100 m spacing near 1 km) and converted with a Sundqvist-type critical-humidity scheme, `C = 1 − sqrt((1 − RH)/(1 − RHc))`, `RHc` = 0.86 below 2 km falling to 0.66 above 6 km.‡
2. **Cloud top = inversion base.** Marine stratocumulus tops sit at the base of the trade-wind inversion (Wood & Bretherton 2004†; Wood 2012†). The inversion is diagnosed per column as the layer with the largest increase of potential temperature between 0.4 and 3.5 km (minimum 5.5 K/km), with the base placed inside that layer where humidity falls off. Low cloud is removed above it. Carrillo et al. (2016)† describe this inversion over Madeira from radiosondes, including the frequent double structure (~925 and ~800 hPa).
3. **Cloud base = lifting condensation level** of surface air: Bolton (1980, eq. 15)‡ for the temperature at the LCL, then the dry adiabat. Roughly 125 m per kelvin of dew-point spread (Espy)‡. Romps (2017)† gives the exact expression; the difference is far below the model's vertical resolution. Without surface temperature the spread is estimated from humidity, `T − Td ≈ (100 − RH)/5` (Lawrence 2005)†.
4. **Amount.** Each band (low < 3 km, mid 3–8, high > 8) is rescaled so its peak equals the forecast's own low/mid/high cover. The forecast decides how much; the profile decides where.
5. **Correction from observations** (section 5): the low deck is shifted up or down by what instruments report, fading out over four hours.

Expected accuracy: pressure levels are 250–500 m apart near the deck, so the inversion height is good to roughly ±150–300 m before correction. On the first day of testing the forecast put cloud base at the two airports at 250 m where 450 m and 550 m were measured; the correction step exists for exactly that.

## 3. Cloud movement in 3D

Clouds do not all move with one wind.

- **Layers travel with the wind at their own height.** Between two forecast hours the renderer carries the background cloud at each height with the domain-mean wind at that height (925, 850, 700, 500 hPa), forward from the earlier hour and backward from the later one, and blends the two (motion-compensated interpolation, the semi-Lagrangian idea of Staniforth & Côté 1991‡). Stratocumulus therefore moves with the boundary-layer wind while cirrus above it moves with the upper wind, including when they go in different directions.
- **Terrain-forced cloud stays put.** Cap, upslope and lee clouds form where air is lifted and evaporate where it sinks; the cloud is stationary while air flows through it. This part is stored separately and never advected.
- **Over or around the island.** Whether low-level air climbs Madeira or splits around it depends on the Froude number `Fr = U/(N h)` (wind speed, stability, mountain height). Air below the dividing-streamline height `Hc = h(1 − Fr)` goes around (Sheppard 1956‡; Snyder et al. 1985‡; Smith 1989†). With trade winds of 8 m/s, `N` ≈ 0.011 s⁻¹ and h ≈ 1.4 km (smoothed), `Fr` ≈ 0.5 and `Hc` ≈ 700 m: the lowest air goes around, which is also why Madeira sheds wake vortices (Grubišić et al.†; Caldeira & Tomé†). `N` comes from the forecast's temperature profile, `U` from its low-level wind.
- **Lift to cloud.** A streamline above `Hc` is displaced by `0.6 (h_s − Hc)` plus `0.25 km per m/s` of slope-forced vertical velocity `w = U·∇h` (scaled by `Fr`), decaying with height above ground (e-folding 1.2 km) and damped above the inversion. Lifted air moistens by about 40 % relative humidity per km (dew-point spread closes at ~8 K/km), so cloud appears where the lifted air reaches saturation and thins where it descends. This is a diagnostic in the spirit of the upslope model and of Smith & Barstad (2004)†, not their full linear solution, and not a flow simulation. Couto et al. (2012)† show how strongly Madeira's orography controls its weather at 1 km resolution.
- **Wind streaks** use the same low-level wind and shed the upslope component on steep ground, so they visibly go around the island when it is blocked.

Not modelled: lee waves and rotors, the diurnal thinning of stratocumulus beyond what the forecast contains, convection.

## 4. Webcam analysis: confirming clouds

Each run downloads one frame from 52 of the 57 cameras (daylight only), analyses a 160×90 thumbnail and discards the image (`server/skycam.js`). The pipeline runs when anyone presses "Update now" in the options (at most once every 5 minutes; the result is then shared with every visitor) and once a day at midday.

1. **Is the camera inside cloud?** A camera in cloud sees a flat, colourless frame. Test: mean edge strength < 2.6, less than 9 % of the frame showing any structure, mean colour saturation < 0.085. A featureless frame that still has colour is flagged "blurred" instead (defocused lens). For a camera at a known elevation this is direct evidence of cloud at that height; cameras below 400 m are not used for this, since sea-level fog is rare here.
   **Fog is being in the cloud.** On Madeira's slopes fog is the base of the trade-wind cloud, and a camera in it rarely shows a perfectly blank frame: a railing or the nearest slope still shows. So each camera is also compared with itself. Fog multiplies the scene's contrast by the transmission `t = e^(−βd)` and adds grey airlight (Koschmieder's law; the same model behind dark-channel dehazing, He et al. 2009‡), so edge strength falls roughly in proportion to `t`. The pipeline keeps each camera's usual edge strength (90th percentile over 21 days, from at least 8 frames). A camera at 300 m or higher whose frame has under 45 % of its usual edges and little colour (saturation under 0.1 after a grey-world white balance, so a camera's colour cast does not count as colour) is in cloud. On frames from 4 Dec 2026 this caught the fog at Achada and Pico do Arieiro (14 % and 22 % of their usual edges) and called no clear camera foggy; on rendered fog, `t` = 0.35 to 0.6 is caught where the fixed test alone missed it (`test/fog.test.mjs`).
2. **Sky region.** Grown downward from the top of the frame through smooth, bright pixels; it stops at the first strong edge (skyline, horizon, buildings).
3. **Cloud or blue.** Sky pixels are classified by the normalised blue–red ratio `(B − R)/(B + R)` (Li et al. 2011‡; the red/blue idea of Long et al. 2006†), with a saturation guard. Blown-out white counts as bright overcast unless the rest of the sky is mostly blue (then it is the sun).
4. **Per-camera calibration.** One fixed threshold cannot separate pale-blue sky from blue-grey overcast across cameras with different white balance — on test frames the same threshold read an overcast scene as 8 % or 83 % cloud. Following the clear-sky-library idea of Ghonima et al. (2012)†, the pipeline keeps each camera's bluest-sky statistic and, after ~25 daytime frames, sets that camera's threshold from its own history. Until then the percentage is marked rough.

Checked by eye against nine NetMadeira and five YouTube frames on 1 Dec 2026: fog at Pico do Arieiro and Rabaçal detected, bright overcast at Eira do Serrado no longer mistaken for glare, a defocused camera correctly rejected. Partly cloudy scenes still read too cloudy before calibration.

The geometry the line-of-sight methods need (which way each camera looks) is now measured from the landscape; see 4b.

## 4b. Webcam cloud map: where the cameras see cloud, in 3D

The registry lists rough headings, many marked low confidence. A cloud seen by a camera can only be placed on the map if the camera's direction, zoom and tilt are known to about a degree, so these are measured rather than assumed.

**Camera geometry** (`src/camgeo.js`). From each camera's position the terrain model (Mapzen DEM, ~70 m) gives a horizon profile: for every 0.1° of azimuth, the elevation angle of the skyline and its distance, with earth curvature and standard refraction (k = 0.13). Where no land rises above it, the skyline is the sea horizon, computed analytically (dip ≈ √(2h(1−k)/R)), not the edge of the terrain data. A pinhole camera with one radial-distortion term maps every pixel to an azimuth and elevation and back; a ray marched from the camera gives the distance at which it meets terrain or sea.

**Skyline and image regions** (`server/skyline.js`, 480 px wide). The sky is grown from the top of the frame through smooth pixels of sky colour (blue, or grey to white; never green or brown). Grey-white regions that touch it and are smooth inside are added as cloud; textured white things (buildings) are not. Per column, the skyline is where that region ends on a real edge, snapped to the strongest brightness step. The frame is also cut into 12 px bins with brightness, saturation, texture and sky / cloud share. Only these numbers are kept.

**Orientation** (`src/campose.js`). The skyline seen is matched against the skyline the terrain predicts, in the spirit of horizon-based camera registration (Baatz et al. 2012‡):
1. Coarse search over every bearing (1°), fields of view within ±30–40 % of the listed one, tilt and a little roll. Turning the camera only rotates azimuths, so each bearing is table lookups.
2. The best distinct candidates are refined with Nelder–Mead on a robust (Cauchy) cost, from several starting zooms, because field of view, tilt and lens distortion all move the skyline up and down together.
3. Confidence needs all of: relief in the view (a flat sea horizon fits every bearing and is reported as "too flat to orient"), most skyline points explained (median residual ≤ 0.35°), a clear margin over the best different bearing, tilt that stays put when the zoom is forced to other values, and no parameter pinned at its limit. Low-confidence fits are stored but never used.
4. Columns whose skyline sits well above the terrain horizon are remembered as foreground (trees, roofs).

**Views: cameras get turned.** Many public webcams switch between presets or are panned by hand: between two runs an hour apart on 4 Dec 2026, 19 of 52 showed a different view. A pose measured for one view says nothing about another, and skylines from two views fitted together match nothing. So each camera keeps a small library of the views it has shown (`src/camview.js`, at most 8, forgotten after 60 days unseen), recognised the way a person recognises a place: by the layout of fixed objects (buildings, roads, coastline, ridges). A frame's fingerprint is its edge energy on a 64 × 36 grid, horizontal and vertical edges kept apart as in histogram-of-gradient descriptors (Dalal & Triggs 2005‡), on a log scale so a sharp roof does not drown a soft ridge; colour and brightness are left out because they change with the light and the season. The pattern every camera shares (logos, clocks, sky over a sea horizon) is subtracted, then the frame is compared with each known view by normalised cross-correlation over shifts of up to a fifth of the frame. The best shift, refined to a fraction of a cell, is how far the camera has panned or tilted, and the view's pose is moved by that much. A score under 0.5 makes a new view, which is oriented from its own skylines. Frames in fog or at dusk show too little structure and are not matched. A view's fingerprint learns slowly from frames that line up with it, so a passing cloud fades out of it.

On 47 labelled pairs of real frames the threshold put 45 right; the two misses were the same view scored as new, which is the safe mistake (the pose is re-confirmed from the skyline instead of a wrong one being used). Run through the pipeline on a local database, the views agreed with the labels for 28 of 31 cameras, again with every miss on the safe side. Measured pans on shifted frames are within 0.3 of a cell (about 0.3°). On rendered frames a 6° pan moves the pose to within 1° of the truth, and a change of preset is never taken for the old view (`test/camview.test.mjs`).

The pipeline stores skyline points from clear frames (per view) and calibrates at most two cameras per run (about 2 s each), recalibrating every 14 days. Every frame is first checked against the stored pose: if the skyline no longer fits, the camera is marked "moved" and dropped until recalibrated. Skyline points well below the terrain horizon are summits hidden by cloud, so they are not counted as a mismatch.

Tested on frames rendered from the real terrain (`test/synth.mjs`, `test/webcam.test.mjs`): bearing within 1°, field of view within 2°, tilt within 0.5°; a listed bearing that is 75° off does not trap the search; an open-sea view abstains; a camera turned by 25° is caught. In a sweep of 40 random cameras and poses, 20 fits were confident and correct, 19 abstained, and 1 medium-confidence fit had the bearing right but the field of view 7° off. None was confident and pointing the wrong way.

**From pixels to 3D** (`src/cloudmap.js`). Each bin becomes a ray and one of: clear sky, visible terrain at distance D, terrain hidden by featureless grey (cloud before D), cloud in the sky (distance unknown), or no evidence (foreground, haze, within 15° of the sun, colour at sunrise / sunset). Evidence is fused on the cloud-volume grid (96 × 80 columns, ~1.2 km; levels to ~8 km) as log-odds, the occupancy-grid formulation of Elfes (1989)‡:
1. Clear sky and visible terrain carve free space along their rays, weaker with distance (thin cloud far away goes unnoticed).
2. Each "cloud somewhere on this ray" is shared out over the voxels that step 1 did not clear, weighted by the forecast's own cloud fraction (plus a floor, so cloud the forecast missed can still be placed). Part of the share goes "off the map" for rays that leave the domain.
3. A few consensus rounds let each ray lean towards voxels that other cameras also put cloud in (multi-view consistency, as in space carving, Kutulakos & Seitz 2000‡). Where two views cross, cloud concentrates; a cloud seen by one camera stays spread along its line of sight.

A camera inside cloud adds cloud at its own position. It needs no pose for that, so any camera at 300 m or higher that is in cloud feeds the map, oriented or not. On rendered frames, two cameras put a cloud blob's strongest cell exactly in the true grid cell; one camera alone leaves it spread out; a clear frame produces no cloud cells.

**Into the model.** The app nudges the final cloud channel towards the map (strength from the evidence, full at the frame time, fading to nothing three hours either side), behind "Use observations". The part of the cloud that travels with the wind is left alone, so a correction stays where it was observed. Model verification and the automatic model choice use the uncorrected forecast, so the frames are never used to grade the correction they produced. The map layer "Webcam sightings" shows the cells (white: cloud, blue: confirmed clear air); camera cones use the measured heading.

**Status on 4 Dec 2026.** The live database had no usable pose: every camera's fit had failed (33 "zoom and tilt not separable", 8 "skyline does not match", 7 "horizon too flat"), so the cloud map never ran and clouds the cameras showed never reached the model. Part of the "does not match" failures came from skylines of different presets being fitted together, which views now prevent. Mountain cameras in cloud now feed the map without a pose. Separating zoom from tilt on short skylines is still open.

## 5. Forecast vs reality, and the height correction

After every run (`server/pipeline.js`, stage `verify`) the same cloud model the browser uses is evaluated at each instrument:

| Evidence | Compared with |
| --- | --- |
| Camera inside cloud / in clear air (≥ 400 m) | forecast cloud fraction at the camera's position and height |
| Camera sky cover | forecast cover along the camera's view direction |
| Airport cloud base (METAR LPMA, LPPS; lowest SCT/BKN/OVC layer, FEW as weak evidence) | forecast low-cloud base above the airport |

Each mismatch implies a vertical shift of the low deck. The weighted median, limited to ±600 m, is applied to forecast hours near the observation time and fades to zero four hours away; it can be switched off ("Use observations"). All pairs are stored, and the pipeline view shows 7-day mean error, bias and the in-cloud hit rate.

First live run: 50 of 52 cameras agreed with the forecast on in-cloud, cloud base at the airports was 200–300 m too low, correction +110 m.

## 6. Considered and left for later

- Satellite cloud-top height (EUMETSAT NWC SAF CTTH) and visible imagery as a second observation source; reachable without a key but not yet used.
- Funchal radiosonde for inversion height; availability of a current public feed was not confirmed.
- Optical-flow nowcasting of observed cloud (pysteps; Pulkkinen et al. 2019†).
- Cloud shadows on the ground.

## References

- Baatz, G., Saurer, O., Köser, K. & Pollefeys, M. (2012). Large scale visual geo-localization of images in mountainous terrain. *ECCV 2012*. ‡
- Dalal, N. & Triggs, B. (2005). Histograms of oriented gradients for human detection. *CVPR 2005*, 886–893. ‡
- Elfes, A. (1989). Using occupancy grids for mobile robot perception and navigation. *Computer* 22(6), 46–57. ‡
- He, K., Sun, J. & Tang, X. (2009). Single image haze removal using dark channel prior. *CVPR 2009*. ‡
- Kutulakos, K. N. & Seitz, S. M. (2000). A theory of shape by space carving. *IJCV* 38, 199–218. ‡

- Bolton, D. (1980). The computation of equivalent potential temperature. *Mon. Wea. Rev.* 108, 1046–1053. ‡
- Caldeira, R. & Tomé, R. Wake response to an ocean-feedback mechanism: Madeira Island case study. arXiv:1202.6362. †
- Carrillo, J., Guerra, J. C., Cuevas, E. & Barrancos, J. (2016). Characterization of the marine boundary layer and the trade-wind inversion over the sub-tropical North Atlantic. *Bound.-Layer Meteor.* 158, 311–330. doi:10.1007/s10546-015-0081-1 †
- Couto, F. T., Salgado, R. & Costa, M. J. (2012). Analysis of intense rainfall events on Madeira Island during the 2009/2010 winter. *NHESS* 12, 2225–2240. doi:10.5194/nhess-12-2225-2012 †
- Ghonima, M. S. et al. (2012). A method for cloud detection and opacity classification based on ground based sky imagery. *AMT* 5, 2881–2892. doi:10.5194/amt-5-2881-2012 †
- Grubišić, V., Sachsperger, J. & Caldeira, R. Atmospheric wake of Madeira: first aerial observations and numerical simulations. (dataset record: data.ucar.edu) †
- Lawrence, M. G. (2005). The relationship between relative humidity and the dewpoint temperature in moist air. *BAMS* 86, 225–233. doi:10.1175/BAMS-86-2-225 †
- Li, Q., Lu, W. & Yang, J. (2011). A hybrid thresholding algorithm for cloud detection on ground-based color images. *J. Atmos. Oceanic Technol.* 28, 1286–1296. ‡
- Long, C. N., Sabburg, J. M., Calbó, J. & Pagès, D. (2006). Retrieving cloud characteristics from ground-based daytime color all-sky images. *J. Atmos. Oceanic Technol.* 23, 633–652. †
- Pulkkinen, S. et al. (2019). Pysteps: an open-source Python library for probabilistic precipitation nowcasting. *GMD* 12, 4185–4219. doi:10.5194/gmd-12-4185-2019 †
- Romps, D. M. (2017). Exact expression for the lifting condensation level. *J. Atmos. Sci.* 74, 3891–3900. doi:10.1175/JAS-D-17-0102.1 †
- Sheppard, P. A. (1956). Airflow over mountains. *Q. J. R. Meteorol. Soc.* 82, 528–529. ‡
- Smith, R. B. (1989). Hydrostatic airflow over mountains. *Adv. Geophys.* 31, 1–41. †
- Smith, R. B. & Barstad, I. (2004). A linear theory of orographic precipitation. *J. Atmos. Sci.* 61, 1377–1391. †
- Snyder, W. H. et al. (1985). The structure of strongly stratified flow over hills: dividing-streamline concept. *J. Fluid Mech.* 152, 249–288. ‡
- Staniforth, A. & Côté, J. (1991). Semi-Lagrangian integration schemes for atmospheric models — a review. *Mon. Wea. Rev.* 119, 2206–2223. ‡
- Wood, R. (2012). Stratocumulus clouds. *Mon. Wea. Rev.* 140, 2373–2423. doi:10.1175/MWR-D-11-00121.1 †
- Wood, R. & Bretherton, C. S. (2004). Boundary layer depth, entrainment, and decoupling in the cloud-capped subtropical and tropical marine boundary layer. *J. Climate* 17, 3576–3588. †
