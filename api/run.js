// GET /api/run -> runs the pipeline now (forecast, airport reports, webcam frames, verification).
// Called by the "Update now" button in the app and once a day by the Vercel cron. The result is
// stored, so one tap updates the map for everyone. Safe to call by anyone: it refuses to run more
// often than every 5 minutes (that also caps how often the webcam hosts and the airport API are contacted).
import { measured } from '../server/metrics.js';
import { hasDb, db, ensureSchema } from '../server/db.js';
import { runPipeline } from '../server/pipeline.js';

export const config = { maxDuration: 60 };

async function handler(req, res) {
  if (!hasDb()) return res.status(503).json({ error: 'database not configured (DATABASE_URL missing)' });
  try {
    await ensureSchema();
    const recent = (await db().query(`select started_at from pipeline_runs where started_at > now() - interval '5 minutes' order by started_at desc limit 1`)).rows[0];
    if (recent) return res.status(200).json({ skipped: true, reason: 'a run started less than 5 minutes ago', started_at: recent.started_at });
    const trigger = req.headers['x-vercel-cron'] ? 'vercel-cron' : String(req.query.trigger || 'visitor').slice(0, 20);
    const r = await runPipeline({ trigger });
    res.status(200).json({ id: r.id, ok: r.ok, stages: r.stages });
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
}

export default measured('run', handler);
