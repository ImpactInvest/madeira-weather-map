// SIMplifica, the Madeira government's services portal, where the IFCN trail fee is booked.
// Availability, as the portal's own booking page reads it (seen 9 Dec 2026):
//   GET  https://simplifica.madeira.gov.pt/api/infoProcess/78/resources/{id}/configuration
//        -> data.intervals: the next six days, every 30 minute window with its capacity and how full it is
//   POST https://simplifica.madeira.gov.pt/api/resources/intervals
//        -> later days (the request body is not known yet, so later days answer { source: 'unknown' })
import { previewAvailability, parseIntervals, resourceId } from '../src/tickets.js';

const BASE = 'https://simplifica.madeira.gov.pt/api';
const cache = new Map(); // resource id -> { at, intervals }: one portal request a minute per route at most

async function intervals(id) {
  const c = cache.get(id);
  if (c && Date.now() - c.at < 60000) return c.intervals;
  const r = await fetch(`${BASE}/infoProcess/78/resources/${id}/configuration`, {
    headers: { accept: 'application/json', 'user-agent': 'madeira-map/1.0' }, signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`SIMplifica HTTP ${r.status}`);
  const body = await r.json();
  if (!body.status || !Array.isArray(body.data?.intervals)) throw new Error('SIMplifica: unexpected answer');
  cache.set(id, { at: Date.now(), intervals: body.data.intervals });
  return body.data.intervals;
}

export async function availability(trail, day, option = 'rija', { live = process.env.SIMPLIFICA_LIVE !== '0' } = {}) {
  const id = resourceId(trail, option);
  if (id == null) return { source: 'none', windows: [] }; // no booking for this route on the portal
  if (!live) return { source: 'preview', windows: [...previewAvailability(trail, day, option)].map(([h, left]) => ({ h, left })) };
  const all = await intervals(id);
  const m = parseIntervals(all, day);
  if (!m.size) return { source: 'unknown', windows: [...previewAvailability(trail, day, option).keys()].map((h) => ({ h, left: null })) };
  return { source: 'simplifica', windows: [...m].map(([h, left]) => ({ h, left })) };
}
