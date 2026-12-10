// GET /api/forecast?model=icon_eu  -> latest stored forecast (refreshed from Open-Meteo when older than ~1 h)
import { measured } from '../server/metrics.js';
import { hasDb } from '../server/db.js';
import { refreshForecast } from '../server/pipeline.js';
import { MODELS, DEFAULT_MODEL } from '../src/config.js';

async function handler(req, res) {
  const model = String(req.query.model || DEFAULT_MODEL);
  if (!MODELS[model]) return res.status(400).json({ error: `unknown model ${model}` });
  if (!hasDb()) return res.status(503).json({ error: 'database not configured (DATABASE_URL missing)' });
  try {
    const r = await refreshForecast(model);
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=1800');
    res.status(200).json({ ...r.data, ingest: { status: r.status, detail: r.detail } });
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
}

export default measured('forecast', handler);
