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

## 4. Webcam analysis — confirming clouds

Each run downloads one frame from 52 of the 57 cameras (daylight only), analyses a 160×90 thumbnail and discards the image (`server/skycam.js`).

1. **Is the camera inside cloud?** A camera in cloud sees a flat, colourless frame. Test: mean edge strength < 2.6, less than 9 % of the frame showing any structure, mean colour saturation < 0.085. A featureless frame that still has colour is flagged "blurred" instead (defocused lens). For a camera at a known elevation this is direct evidence of cloud at that height; cameras below 400 m are not used for this, since sea-level fog is rare here.
2. **Sky region.** Grown downward from the top of the frame through smooth, bright pixels; it stops at the first strong edge (skyline, horizon, buildings).
3. **Cloud or blue.** Sky pixels are classified by the normalised blue–red ratio `(B − R)/(B + R)` (Li et al. 2011‡; the red/blue idea of Long et al. 2006†), with a saturation guard. Blown-out white counts as bright overcast unless the rest of the sky is mostly blue (then it is the sun).
4. **Per-camera calibration.** One fixed threshold cannot separate pale-blue sky from blue-grey overcast across cameras with different white balance — on test frames the same threshold read an overcast scene as 8 % or 83 % cloud. Following the clear-sky-library idea of Ghonima et al. (2012)†, the pipeline keeps each camera's bluest-sky statistic and, after ~25 daytime frames, sets that camera's threshold from its own history. Until then the percentage is marked rough.

Checked by eye against nine NetMadeira and five YouTube frames on 1 Dec 2026: fog at Pico do Arieiro and Rabaçal detected, bright overcast at Eira do Serrado no longer mistaken for glare, a defocused camera correctly rejected. Partly cloudy scenes still read too cloudy before calibration.

Not yet done: matching each camera's view to the terrain model so that the lowest hidden hillside gives a cloud-base height along the line of sight (the approach of the terrain-intersection and webcam-registration literature†); stereo cloud-base height needs two cameras with overlapping views.

## 5. Forecast vs reality, and the height correction

After every run (`server/pipeline.js`, stage `verify`) the same cloud model the browser uses is evaluated at each instrument:

| Evidence | Compared with |
| --- | --- |
| Camera inside cloud / in clear air (≥ 400 m) | forecast cloud fraction at the camera's position and height |
| Camera sky cover | forecast cover along the camera's view direction |
| Airport cloud base (METAR LPMA, LPPS; lowest SCT/BKN/OVC layer, FEW as weak evidence) | forecast low-cloud base above the airport |

Each mismatch implies a vertical shift of the low deck. The weighted median, limited to ±600 m, is applied to forecast hours near the observation time and fades to zero four hours away; it can be switched off ("Use observations"). All pairs are stored, and the pipeline view shows 7-day mean error, bias and the in-cloud hit rate.

First live run: 50 of 52 cameras agreed with the forecast on in-cloud, cloud base at the airports was 200–300 m too low, correction +110 m.

## 6. Sunset score

For each viewpoint, at 35, 18 and 4 minutes before sea-level sunset, a ray is marched toward the sun: blocked by terrain means no direct sun; otherwise optical depth accumulates through the 3D cloud (thin weighting for ice cloud), continuing out to ~260 km with earth curvature. Score = mostly the direct sun that gets through, plus a bonus for 25–70 % mid/high cloud (colour) and for standing above a low deck, minus a heavy penalty if the viewpoint is inside cloud. Not included: aerosols and dust.

## 7. Considered and left for later

- Satellite cloud-top height (EUMETSAT NWC SAF CTTH) and visible imagery as a second observation source; reachable without a key but not yet used.
- Funchal radiosonde for inversion height; availability of a current public feed was not confirmed.
- Optical-flow nowcasting of observed cloud (pysteps; Pulkkinen et al. 2019†).
- Cloud shadows on the ground.

## References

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
