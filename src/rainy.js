// Rainy day guide: good places under a roof, and whether the day shown is one for them.
// No DOM here, so the weather reading can be unit tested (test/rainy.test.mjs); the panel is in rainyui.js.
import { GRID_NX, GRID_NY, TIMEZONE } from './config.js';

// Real places, checked against Visit Madeira, the Regional Directorate of Culture, Time Out and
// local guides (Dec 2026): the island's best known rainy day places, with a little character. Each
// opens in Google Maps by name and town. `side` is the side of the island it is on: the south coast
// often stays dry while rain sits on the mountains and the north.
export const GROUPS = [
  { id: 'see', title: 'Museums' },
  { id: 'poncha', title: 'Poncha bars' },
  { id: 'play', title: 'Fun' },
];
export const PLACES = [
  { group: 'see', name: 'Grutas de São Vicente', town: 'São Vicente', what: 'Walk through lava tubes under the north coast', side: 'north' },
  { group: 'see', name: 'Museu CR7', town: 'Funchal', what: 'Ronaldo\'s trophies in his home town', side: 'south' },
  { group: 'see', name: "Blandy's Wine Lodge", town: 'Funchal', what: 'Madeira wine aging in old Funchal cellars', side: 'south' },
  { group: 'see', name: 'Monte Palace Madeira', town: 'Monte', what: 'Up by cable car to a museum of gems and art', side: 'south' },
  { group: 'see', name: '3D Fun Art Museum', town: 'Funchal', what: 'Trick-art rooms for silly photos', side: 'south' },
  { group: 'see', name: 'Museu da Baleia', town: 'Caniçal', what: 'Life-size whales in an old whaling village', side: 'south' },
  { group: 'see', name: 'Aquário da Madeira', town: 'Porto Moniz', what: 'Atlantic sea life inside an old fort', side: 'north' },
  { group: 'poncha', name: 'Taberna da Poncha', town: 'Serra de Água', what: 'The famous one, walls full of business cards', side: 'south' },
  { group: 'poncha', name: 'A Venda do André', town: 'Quinta Grande', what: 'Poncha since the 1950s, decor untouched', side: 'south' },
  { group: 'poncha', name: 'A Mercadora', town: 'Funchal', what: 'A hidden bar behind an old Funchal shop', side: 'south' },
  { group: 'poncha', name: 'Os Castrinhos', town: 'Funchal', what: 'Tamarillo poncha above the banana fields', side: 'south' },
  { group: 'poncha', name: 'Bar Number Two', town: 'Câmara de Lobos', what: 'Odd flavours by the fishing boats', side: 'south' },
  { group: 'poncha', name: 'Engenhos do Norte', town: 'Porto da Cruz', what: 'Poncha at a working rum mill', side: 'north' },
  { group: 'play', name: 'Go Kart Madeira', town: 'Água de Pena', what: 'Indoor karting near Machico', side: 'south' },
  { group: 'play', name: 'Casino da Madeira', town: 'Funchal', what: "Niemeyer's casino, open from 3 pm", side: 'south' },
  { group: 'play', name: 'Mercado dos Lavradores', town: 'Funchal', what: 'Exotic fruit, flowers and the fish hall', side: 'south' },
];
export const mapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name}, ${p.town}, Madeira`)}`;

// ---------- is the day shown one for indoors?
const fmtKey = new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const fmtHour = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, hour: '2-digit', hourCycle: 'h23' });
export const dayKey = (t) => fmtKey.format(t);
const hourOf = (t) => Number(fmtHour.format(t)) % 24;
// the day to plan for at time t: that day, or once its evening has come, the next one
export const planDay = (t) => (hourOf(t) >= 19 ? t + 12 * 3600000 : t);
// the main island's forecast points: the row along the south coast, and the rows over the
// mountains and the north (Porto Santo, out to the north-east, is left out)
const MAIN = { west: -17.3, east: -16.6, south: 32.55, north: 32.95 };
const SPINE = 32.7;
const WET_MM_H = 0.3; // an hour this wet, on average over a side, spoils a walk
const DAY = [9, 18]; // the hours that matter for a day out, local time

// { key, wet, southDry, hillsMm, southMm } for the local day of time t, or null when the forecast
// holds too little of that day to say
export function dayOutlook(data, t) {
  if (!data?.times?.length || !data.points?.length) return null;
  const key = dayKey(t);
  const hours = [];
  data.times.forEach((x, i) => { const h = hourOf(x); if (h >= DAY[0] && h <= DAY[1] && dayKey(x) === key) hours.push(i); });
  if (hours.length < 4) return null;
  const pts = data.points.slice(0, GRID_NX * GRID_NY).filter((p) => p.lon >= MAIN.west && p.lon <= MAIN.east && p.lat >= MAIN.south && p.lat <= MAIN.north);
  const side = (south) => {
    const ps = pts.filter((p) => (p.lat < SPINE) === south);
    let mm = 0, wetHours = 0;
    for (const i of hours) {
      let s = 0;
      for (const p of ps) s += Math.max(0, p.h.precipitation?.[i] ?? 0);
      const mean = ps.length ? s / ps.length : 0;
      mm += mean; if (mean >= WET_MM_H) wetHours++;
    }
    return { mm, wetHours };
  };
  const hills = side(false), south = side(true);
  // a few hours of real rain in the hills, or a lot of it at once, or rain down on the coast; a
  // morning of drizzle on the peaks, which Madeira has most days, is not enough
  const wet = (hills.wetHours >= 3 && hills.mm >= 1.5) || hills.mm >= 4 || south.wetHours >= 2;
  const southDry = south.wetHours === 0 && south.mm < 0.5;
  return { key, wet, southDry, hillsMm: Math.round(hills.mm * 10) / 10, southMm: Math.round(south.mm * 10) / 10 };
}

// places in the order to show them: on a day when the south stays dry, the south side first
export function ordered(outlook) {
  const dryFirst = outlook?.wet && outlook.southDry;
  return GROUPS.map((g) => ({ ...g, places: PLACES.filter((p) => p.group === g.id)
    .map((p, i) => [p, i]).sort((a, b) => (dryFirst ? (a[0].side === 'north') - (b[0].side === 'north') : 0) || a[1] - b[1]).map(([p]) => p) }));
}
