// GET /api/state -> last pipeline run (stage by stage), latest forecast-vs-observation analysis, run history
import { measured } from '../server/metrics.js';
import { hasDb } from '../server/db.js';
import { latestState } from '../server/pipeline.js';

async function handler(req, res) {
  if (!hasDb()) return res.status(503).json({ error: 'database not configured (DATABASE_URL missing)' });
  try {
    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
    res.status(200).json(await latestState());
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
}

export default measured('state', handler);
