// GET /api/availability?code=PR%206&island=Madeira&day=2026-12-12&option=rija
//   -> { source, windows: [{ h: 8.5, left: 12 }, ...] }   places left per entry window
import { availability } from '../server/simplifica.js';

export default async function handler(req, res) {
  const { code = '', island = 'Madeira', day = '', option = 'rija' } = req.query || {};
  if (!/^PR \d+(\.\d+)?$/.test(code) || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !['rija', 'full'].includes(option)) {
    return res.status(400).json({ error: 'code, day (YYYY-MM-DD) and option (rija or full) are needed' });
  }
  try {
    res.setHeader('Cache-Control', 'no-store'); // places change by the minute
    res.status(200).json(await availability({ code, island }, day, option));
  } catch (e) {
    res.status(502).json({ error: String(e.message || e) });
  }
}
