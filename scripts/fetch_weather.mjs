#!/usr/bin/env node
// Fetches the forecast once and writes data/forecast.json, so the site still works
// when a visitor's browser cannot reach Open-Meteo (and to spare API quota).
// Run by .github/workflows/data.yml every hour. Usage: node scripts/fetch_weather.mjs [model]
import { writeFile } from 'node:fs/promises';
import { fetchLive } from '../src/openmeteo.js';
import { DEFAULT_MODEL } from '../src/config.js';

const model = process.argv[2] || DEFAULT_MODEL;
let lastErr;
for (let attempt = 1; attempt <= 5; attempt++) {
  try {
    const d = await fetchLive(model);
    const nonNull = (v) => d.points.reduce((n, p) => n + (p.h[v]?.some((x) => x != null) ? 1 : 0), 0);
    console.log(`ok: ${d.points.length} columns × ${d.times.length} h, model ${model}`);
    for (const v of ['cloud_cover_low', 'relative_humidity_850hPa', 'geopotential_height_850hPa', 'wind_speed_925hPa', 'precipitation']) {
      console.log(`  ${v}: data in ${nonNull(v)}/${d.points.length} columns`);
    }
    await writeFile(new URL('../data/forecast.json', import.meta.url), JSON.stringify({ ...d, source: 'snapshot' }));
    process.exit(0);
  } catch (e) {
    lastErr = e;
    console.error(`attempt ${attempt} failed: ${e.message}`);
    await new Promise((r) => setTimeout(r, attempt * 15000));
  }
}
console.error('giving up:', lastErr?.message);
process.exit(1);
