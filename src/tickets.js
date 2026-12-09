// Trail tickets: the IFCN access fee for Madeira's classified walking routes (PR trails), sold in the app
// with a flat booking fee on top. Pure logic only (prices, entry windows, totals), so it runs in the
// browser and in Node tests alike. Sources: Portaria 48/2026 (Annex I) and the SIMplifica service page
// (9 Dec 2026); the April 2027 prices are in Portaria 662/2026 (25 Nov 2026).
import { TIMEZONE } from './config.js';

export const BOOKING_FEE = 2; // our margin per paying hiker, euros; VAT and the card fee come out of it
export const MAX_HIKERS = 12;
export const DAYS_AHEAD = 14; // the portal allows 180; two weeks covers almost every holiday plan

// Price per paying hiker (non-residents over 12). Children up to 12, residents and people with a
// disability of 60% or more walk free but still need a booking.
// Portaria 662/2026: the new prices apply to bookings made from 1 April 2027.
const NEW_PRICES_FROM = Date.UTC(2027, 3, 1); // 1 April 2027 (booking date)
const PRICES_2026 = { std: 4.5, pr1Full: 10.5 };
// From then: €7.50 for most routes, €15 for Pico Ruivo, Balcões and Caldeirão Verde, €18 for São Lourenço,
// the whole PR 1 ridge and the Rabaçal network (as announced; Fanal stays €7.50 until its works are done).
const P15 = new Set(['PR 1.2', 'PR 9', 'PR 11']);
const P18 = new Set(['PR 8', 'PR 6', 'PR 6.1', 'PR 6.2', 'PR 6.3', 'PR 6.4', 'PR 6.6', 'PR 6.7', 'PR 6.8']);

// PR 1 is sold two ways: the full ridge to Pico Ruivo, or out and back to Pedra Rija.
export const PR1_OPTIONS = [
  { id: 'rija', label: 'To Pedra Rija' },
  { id: 'full', label: 'To Pico Ruivo' },
];

export function feeFor(trail, option = 'rija', at = Date.now()) {
  const pr1 = trail.code === 'PR 1' && trail.island === 'Madeira';
  if (at < NEW_PRICES_FROM) return pr1 && option === 'full' ? PRICES_2026.pr1Full : PRICES_2026.std;
  if (pr1) return option === 'full' ? 18 : 7.5;
  if (trail.island === 'Madeira' && P18.has(trail.code)) return 18;
  if (trail.island === 'Madeira' && P15.has(trail.code)) return 15;
  return 7.5;
}

// Totals in cents, so nothing is lost to floating point.
export function quote(trail, { adults = 1, option = 'rija', at = Date.now() } = {}) {
  const fee = Math.round(feeFor(trail, option, at) * 100), service = Math.round(BOOKING_FEE * 100);
  return { each: fee + service, fee: fee * adults, service: service * adults, total: (fee + service) * adults };
}

export const euro = (cents) => `€${(cents / 100).toFixed(2)}`;

// What we keep from one order: the booking fee, less VAT on it (22% in Madeira) and the card fee
// (Stripe: 1.5% + €0.25 on an EEA card, 2.5% + €0.25 on a UK card, 3.15% + €0.25 international;
// Apple Pay and Google Pay are charged as the card behind them).
export function netMargin(totalCents, serviceCents, card = 'eea') {
  const pct = { eea: 0.015, uk: 0.025, intl: 0.0315 }[card];
  const vat = serviceCents - serviceCents / 1.22;
  return serviceCents - vat - (totalCents * pct + 25);
}

// Entry windows: every 30 minutes, from the first to the last start time of each route.
const WINDOWS = { 'PR 1:full': [7, 16.5], 'PR 1:rija': [8, 17.5], 'PR 6': [8, 16], 'PR 9': [8, 14] };
export function windowsFor(trail, option = 'rija') {
  const key = trail.code === 'PR 1' && trail.island === 'Madeira' ? `PR 1:${option}` : trail.code;
  const [a, b] = WINDOWS[key] || [8, 16];
  const out = [];
  for (let h = a; h <= b + 1e-9; h += 0.5) out.push(h);
  return out;
}

// Madeira's wall clock to a moment: 'YYYY-MM-DD' plus hours (8.5 is 08:30).
const offsetMin = (ms) => {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, timeZoneName: 'longOffset' }).formatToParts(new Date(ms));
  const m = /GMT([+-])(\d\d):(\d\d)/.exec(p.find((x) => x.type === 'timeZoneName')?.value || '');
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
};
export function madeiraTime(day, hours) {
  const [y, mo, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, mo - 1, d, Math.floor(hours), Math.round((hours % 1) * 60));
  return guess - offsetMin(guess) * 60000;
}
const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
export const dayOf = (ms) => ymd.format(ms);
export function nextDays(now = Date.now(), n = DAYS_AHEAD) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(dayOf(now + i * 86400000));
  return [...new Set(out)];
}
export const hm = (h) => `${String(Math.floor(h)).padStart(2, '0')}:${h % 1 ? '30' : '00'}`;

// Preview only: which windows are full. The real app asks the booking service; until then a fixed
// pattern (the same every visit) stands in, busier at dawn and at weekends, as on the portal.
export function demoFull(trail, day, h) {
  let s = 2166136261;
  for (const c of `${trail.code}|${trail.island}|${day}|${h}`) s = Math.imul(s ^ c.charCodeAt(0), 16777619);
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay();
  const busy = (h < 9 ? 0.45 : 0.12) + (dow === 0 || dow === 6 ? 0.15 : 0);
  return ((s >>> 0) % 1000) / 1000 < busy;
}

// Open windows on a day: not full, and starting at least 30 minutes from now.
export function openWindows(trail, day, { option = 'rija', now = Date.now(), full = demoFull } = {}) {
  return windowsFor(trail, option).map((h) => {
    const at = madeiraTime(day, h);
    return { h, at, ok: at - now >= 30 * 60000 && !full(trail, day, h) };
  }).filter((w) => w.at - now >= 30 * 60000);
}

// The sky at a route at one hour, from the forecast column nearest its middle: what a walker cares about.
export function skyAt(data, lon, lat, at) {
  if (!data || at < data.times[0] || at > data.times[data.times.length - 1]) return null;
  let best = null, bd = Infinity;
  for (const p of data.points) {
    const d = (p.lon - lon) ** 2 + (p.lat - lat) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  const i = Math.round((at - data.times[0]) / 3600000), v = (k) => best.h[k]?.[i] ?? 0;
  if (v('precipitation') >= 0.3) return 'rain';
  const low = v('cloud_cover_low'), mid = v('cloud_cover_mid');
  if (Math.max(low, mid) >= 70) return 'cloud';
  if (Math.max(low, mid) >= 30) return 'some';
  return 'clear';
}
export const SKY_WORDS = { clear: 'Clear sky forecast', some: 'Some cloud forecast', cloud: 'Cloud forecast', rain: 'Rain forecast' };

// Who walks, as SIMplifica counts them for non-residents: only visitors over 12 pay.
export const GROUPS = [
  { key: 'adults', label: 'Over 12', min: 1 },
  { key: 'kids', label: '12 and under', sub: 'Free', min: 0 },
  { key: 'care', label: 'Disability of 60% or more', sub: 'Free', min: 0 },
];
export const headcount = (g) => (g.adults || 0) + (g.kids || 0) + (g.care || 0);

// What SIMplifica asks of the person booking, so we can book for them straight away:
// an email for the ticket, a name, the country, an optional tax number, and the responsibility statement.
export const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(s || '').trim());
export function detailsProblem(d) {
  if (!String(d.name || '').trim().includes(' ')) return 'name';
  if (!validEmail(d.email)) return 'email';
  if (String(d.country || '').trim().length < 2) return 'country';
  if (d.nif && !/^\d{9}$/.test(String(d.nif).replace(/\s/g, ''))) return 'nif';
  if (!d.agree) return 'agree';
  return null;
}

// SIMplifica's own id for each route it takes bookings for (its "resources", read from the portal on
// 9 Dec 2026). Routes missing here have no booking on the portal, so the app offers no tickets for them.
const RESOURCES = {
  'Madeira|PR 1|rija': 225, 'Madeira|PR 1|full': 301, 'Madeira|PR 1.1': 259, 'Madeira|PR 1.2': 226,
  'Madeira|PR 5': 263, 'Madeira|PR 6': 264, 'Madeira|PR 6.1': 227, 'Madeira|PR 6.2': 265, 'Madeira|PR 6.3': 267,
  'Madeira|PR 6.4': 268, 'Madeira|PR 6.5': 269, 'Madeira|PR 6.6': 270, 'Madeira|PR 6.7': 271, 'Madeira|PR 6.8': 285,
  'Madeira|PR 8': 188, 'Madeira|PR 9.1': 292, 'Madeira|PR 11': 273, 'Madeira|PR 13': 274, 'Madeira|PR 13.1': 275,
  'Madeira|PR 15': 277, 'Madeira|PR 18': 231, 'Madeira|PR 19': 251, 'Madeira|PR 22': 281,
  'Porto Santo|PR 1': 282, 'Porto Santo|PR 2': 283,
};
export function resourceId(trail, option = 'rija') {
  return RESOURCES[`${trail.island}|${trail.code}|${option}`] ?? RESOURCES[`${trail.island}|${trail.code}`] ?? null;
}
export const bookable = (trail) => resourceId(trail) != null;

// Places left in each entry window, as Map(hours -> places). Live from SIMplifica through our server
// (/api/availability); the preview and local runs use the fixed pattern above.
export function previewAvailability(trail, day, option = 'rija') {
  return new Map(windowsFor(trail, option).map((h) => [h, demoFull(trail, day, h) ? 0 : 20]));
}
// The windows are the ones the portal lists that day; a window is open when it has room for the group.
export function windowsWithPlaces(trail, day, places, { now = Date.now(), need = 1 } = {}) {
  return [...places.keys()].sort((a, b) => a - b).map((h) => {
    const at = madeiraTime(day, h);
    return { h, at, ok: at - now >= 30 * 60000 && (places.get(h) ?? 0) >= need };
  }).filter((w) => w.at - now >= 30 * 60000);
}

// SIMplifica's interval list -> Map(hours -> places left for non-residents) for one day.
// Each interval says how full it is in words: "Disponibilidade: 100% Residentes • 63% Não residentes • ...";
// places are that share of the window's capacity (an estimate: the portal does not give the number).
export function parseIntervals(intervals, day) {
  const m = new Map();
  for (const iv of intervals || []) {
    const d = String(iv.begin?.date || '');
    if (d.slice(0, 10) !== day) continue;
    const [hh, mm] = d.slice(11, 16).split(':').map(Number);
    const pct = Number(/(\d+)%\s*N[ãa]o residentes/i.exec(iv.slotTitle || '')?.[1] ?? 0);
    m.set(hh + (mm >= 30 ? 0.5 : 0), Math.floor((pct / 100) * (Number(iv.maximumCapacity) || 0)));
  }
  return m;
}
