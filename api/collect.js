// POST /api/collect -> usage events from a visitor who tapped Accept (src/usage.js).
// The visitor is the random id in their mwm_vid cookie, which exists only after consent: a request
// without it is dropped. The IP address and the user agent string are never stored, only the kind of
// device, the browser family and the country (from Vercel's edge). {forget: true} deletes everything
// stored under the cookie's id and clears the cookie (consent withdrawn).
import { hasDb, db, ensureSchema } from '../server/db.js';
import { measured } from '../server/metrics.js';

const KINDS = new Set(['start', 'tap', 'active', 'perf', 'error']);
const ID = /^[a-f0-9]{16,40}$/;
const YEAR13 = 400 * 86400; // 13 months, as the cookie card says

const cookie = (req, name) => ((req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`)) || [])[1] || null;

async function readBody(req) {
  if (req.body !== undefined) return Buffer.isBuffer(req.body) ? req.body.toString() : req.body;
  let s = '';
  for await (const c of req) { s += c; if (s.length > 64e3) break; }
  return s;
}
export function deviceOf(ua = '') {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua))) return 'tablet';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'phone';
  return 'desktop';
}
export function browserOf(ua = '') {
  if (/Edg\//.test(ua)) return 'Edge';
  if (/SamsungBrowser/.test(ua)) return 'Samsung';
  if (/Firefox|FxiOS/.test(ua)) return 'Firefox';
  if (/Chrome|CriOS|Chromium/.test(ua)) return 'Chrome';
  if (/Safari/.test(ua)) return 'Safari';
  return 'Other';
}
// what one batch may hold, cleaned; anything odd is dropped rather than stored
export function cleanEvents(list) {
  if (!Array.isArray(list)) return [];
  const now = Date.now();
  return list.slice(0, 60).filter((e) => e && KINDS.has(e.k)).map((e) => {
    const t = Number.isFinite(e.t) && Math.abs(now - e.t) < 86400e3 ? e.t : now;
    const v = typeof e.v === 'number' && Number.isFinite(e.v) ? Math.max(-1e7, Math.min(1e7, e.v)) : null;
    const detail = e.k === 'start' ? { w: e.w | 0, h: e.h | 0, lang: typeof e.lang === 'string' ? e.lang.slice(0, 16) : null } : null;
    return { k: e.k, n: typeof e.n === 'string' ? e.n.slice(0, 300) : null, v, t, detail };
  });
}

async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const visitor = cookie(req, 'mwm_vid');
  if (!visitor || !ID.test(visitor) || !hasDb()) return res.status(204).end();
  let body;
  try { body = JSON.parse(await readBody(req) || '{}'); } catch { return res.status(400).json({ error: 'bad JSON' }); }
  try {
    await ensureSchema();
    // withdrawing consent works whatever the consent cookie already says
    if (body.forget) {
      await db().query('delete from usage_events where visitor = $1', [visitor]);
      res.setHeader('Set-Cookie', 'mwm_vid=; Max-Age=0; Path=/; SameSite=Lax');
      return res.status(204).end();
    }
    if (cookie(req, 'mwm_consent') !== 'yes') return res.status(204).end();
    const session = typeof body.s === 'string' && ID.test(body.s) ? body.s : null;
    const ev = cleanEvents(body.e);
    if (!session || !ev.length) return res.status(204).end();
    const ua = String(req.headers['user-agent'] || '');
    const country = String(req.headers['x-vercel-ip-country'] || '').slice(0, 2) || null;
    // the server sets the cookies again, for the 13 months the card promises: Safari keeps a cookie that a
    // script set for only 7 days, but one set by the site's own server for as long as it asks
    const secure = /^https/.test(String(req.headers['x-forwarded-proto'] || '')) ? '; Secure' : '';
    res.setHeader('Set-Cookie', [`mwm_vid=${visitor}; Max-Age=${YEAR13}; Path=/; SameSite=Lax${secure}`, `mwm_consent=yes; Max-Age=${YEAR13}; Path=/; SameSite=Lax${secure}`]);
    await db().query(
      `insert into usage_events (at, visitor, session, kind, name, value, device, browser, country, detail)
       select to_timestamp(t / 1000.0), $1, $2, k, n, v, $3, $4, $5, d
         from unnest($6::float8[], $7::text[], $8::text[], $9::real[], $10::jsonb[]) as x(t, k, n, v, d)`,
      [visitor, session, deviceOf(ua), browserOf(ua), country,
        ev.map((e) => e.t), ev.map((e) => e.k), ev.map((e) => e.n), ev.map((e) => e.v), ev.map((e) => (e.detail ? JSON.stringify(e.detail) : null))]);
    res.status(204).end();
  } catch (e) {
    res.status(500).json({ error: String(e.message || e) });
  }
}

export default measured('collect', handler);
