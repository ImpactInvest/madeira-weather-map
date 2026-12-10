// Synthetic "typical trade-wind day" dataset, in the same normalised shape as real data.
// Only used when every real source fails (or with ?demo=1). The UI flags it loudly.
import { LEVELS, WIND_LEVELS, PAST_HOURS, FORECAST_HOURS } from './config.js';
import { gridPoints, farPoints } from './openmeteo.js';

const STD_Z = { 1000: 110, 950: 540, 925: 770, 900: 1000, 850: 1480, 800: 1980, 700: 3080, 600: 4320, 500: 5750, 400: 7400, 300: 9400 };

export function demoData(now = Date.now()) {
  const t0 = Math.floor(now / 3600000) * 3600000 - PAST_HOURS * 3600000;
  const n = PAST_HOURS + FORECAST_HOURS;
  const times = Array.from({ length: n }, (_, i) => t0 + i * 3600000);
  const pts = [...gridPoints(), ...farPoints()];
  const points = pts.map((p) => {
    const h = {};
    const set = (k, f) => { h[k] = times.map((t, i) => Math.round(f(i, t) * 10) / 10); };
    const wave = (i, ph, per) => 0.5 + 0.5 * Math.sin((i / per) * 2 * Math.PI + ph + p.lon * 3 + p.lat * 2);
    // moist marine layer capped by an inversion whose height drifts between ~1.1 and ~1.7 km
    const inv = (i) => 1100 + 600 * wave(i, 0.5, 30);
    for (const l of LEVELS) {
      set(`geopotential_height_${l}hPa`, () => STD_Z[l]);
      set(`relative_humidity_${l}hPa`, (i) => {
        const z = STD_Z[l];
        if (z < inv(i) - 500) return 78 + 8 * wave(i, 1, 17);
        if (z < inv(i)) return 80 + 16 * wave(i, 2, 13) + (p.lat - 32.75) * 22;
        if (z < 3500) return 22 + 15 * wave(i, 3, 21);
        if (z < 8000) return 30 + 45 * wave(i, 4, 26);
        return 35 + 50 * wave(i, 5, 19);
      });
    }
    // a mild December day: 19.5 °C at the coast in mid afternoon, 14.5 °C before dawn. Only the 2 m
    // value: a demo profile or dew point would change how the demo clouds are built
    const day = (t) => Math.cos(((new Date(t).getUTCHours() - 15) / 24) * 2 * Math.PI);
    set('temperature_2m', (i, t) => 17 + 2.5 * day(t));
    set('cloud_cover_low', (i) => Math.min(100, Math.max(0, 15 + 60 * wave(i, 2, 13) + (p.lat - 32.75) * 90)));
    set('cloud_cover_mid', (i) => Math.max(0, 55 * wave(i, 4, 26) - 30));
    set('cloud_cover_high', (i) => Math.max(0, 80 * wave(i, 5, 19) - 25));
    set('cloud_cover', (i) => Math.min(100, h.cloud_cover_low[i] * 0.8 + h.cloud_cover_high[i] * 0.4));
    set('precipitation', (i) => (p.lat > 32.8 ? Math.max(0, 2.2 * wave(i, 2, 13) - 1.5) : 0));
    const dir = (i) => 40 + 25 * Math.sin(i / 9);
    set('wind_speed_10m', (i) => 5 + 3 * wave(i, 6, 11));
    set('wind_direction_10m', dir);
    for (const l of WIND_LEVELS) {
      set(`wind_speed_${l}hPa`, (i) => 7 + 4 * wave(i, 6, 11) + (1000 - l) / 60);
      set(`wind_direction_${l}hPa`, (i) => dir(i) + (925 - l) / 12);
    }
    return { lat: p.lat, lon: p.lon, h };
  });
  return { model: 'demo', source: 'demo', generated: now, times, points };
}
