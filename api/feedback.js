// POST /api/feedback -> a note from a visitor, from the question mark under the compass (src/feedback.js).
// Stored for the owner's dashboard: the message, the email address if the visitor chose to give one,
// and only the kind of device, browser and country (from Vercel's edge). Never the IP address.
import { hasDb, db, ensureSchema } from '../server/db.js';
import { measured } from '../server/metrics.js';
import { deviceOf, browserOf } from './collect.js';

const str = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
// what one note may hold, cleaned; null when there is nothing to keep
export function cleanFeedback(body) {
  if (!body || typeof body !== 'object') return null;
  const message = str(body.message, 2000).replace(/\r\n?/g, '\n');
  if (!message) return null;
  const contact = str(body.contact, 200) || null;
  const int = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(20000, v | 0)) : null);
  return { message, contact, lang: str(body.lang, 16) || null, detail: { w: int(body.w), h: int(body.h), brand: str(body.brand, 40) || null } };
}

// a few notes a minute from one address at most, so a script can't fill the table. The address is
// held in this instance's memory for ten minutes, never stored.
const recent = new Map();
export function tooMany(ip, now = Date.now(), limit = 5, windowMs = 10 * 60e3) {
  for (const [k, ts] of recent) if (now - ts[ts.length - 1] > windowMs) recent.delete(k);
  const ts = (recent.get(ip) || []).filter((t) => now - t < windowMs);
  if (ts.length >= limit) { recent.set(ip, ts); return true; }
  ts.push(now); recent.set(ip, ts);
  return false;
}

async function readBody(req) {
  if (req.body !== undefined) return Buffer.isBuffer(req.body) ? req.body.toString() : typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
  let s = '';
  for await (const c of req) { s += c; if (s.length > 16e3) break; }
  return s;
}

async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let body;
  try { body = JSON.parse(await readBody(req) || '{}'); } catch { return res.status(400).json({ error: 'bad JSON' }); }
  const fb = cleanFeedback(body);
  if (!fb) return res.status(400).json({ error: 'empty' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
  if (tooMany(ip)) return res.status(429).json({ error: 'too many' });
  if (!hasDb()) return res.status(503).json({ error: 'no database' });
  const ua = String(req.headers['user-agent'] || '');
  const country = String(req.headers['x-vercel-ip-country'] || '').slice(0, 2) || null;
  await ensureSchema();
  await db().query(
    'insert into feedback (message, contact, device, browser, country, lang, detail) values ($1, $2, $3, $4, $5, $6, $7)',
    [fb.message, fb.contact, deviceOf(ua), browserOf(ua), country, fb.lang, JSON.stringify(fb.detail)]);
  res.status(204).end();
}

export default measured('feedback', handler);
