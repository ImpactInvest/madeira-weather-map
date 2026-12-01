#!/usr/bin/env node
// Runs the server pipeline once from the command line (needs DATABASE_URL). Handy for local testing.
import { runPipeline, latestState } from '../server/pipeline.js';
import { db } from '../server/db.js';
const r = await runPipeline({ trigger: 'cli', forceForecast: process.argv.includes('--force') });
for (const s of r.stages) console.log(`${s.status.padEnd(8)} ${s.id.padEnd(9)} ${String(s.ms).padStart(6)} ms  ${s.detail}`);
if (r.analysis) console.log(JSON.stringify({ flow: r.analysis.flow, cloud_base: r.analysis.cloud_base, metar: r.analysis.metar, skill: r.analysis.skill }, null, 1));
console.log('counts', (await latestState()).counts);
await db().end();
