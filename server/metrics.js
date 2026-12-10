// Watches the app's own API: each request's route, status and time go to api_requests, with the
// error message when one fails, so the dashboard shows server errors and slow answers.
import { hasDb, db, ensureSchema } from './db.js';

export function measured(route, handler) {
  return async (req, res) => {
    const t0 = Date.now();
    let error = null;
    const json = res.json.bind(res);
    res.json = (o) => { if (o && o.error && !error) error = String(o.error); return json(o); };
    try {
      await handler(req, res);
    } catch (e) {
      error = String(e?.message || e);
      if (!res.headersSent) { res.status(500); json({ error }); }
    }
    if (!hasDb()) return;
    // after the answer has gone out; a failure to record must never become the visitor's failure
    try {
      await ensureSchema();
      const status = res.statusCode || 200;
      await db().query('insert into api_requests (route, status, ms, error) values ($1, $2, $3, $4)',
        [route, status, Date.now() - t0, status >= 400 ? (error || null)?.slice(0, 500) ?? null : null]);
    } catch { /* ignore */ }
  };
}
