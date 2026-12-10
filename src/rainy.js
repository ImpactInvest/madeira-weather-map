// Rainy day guide: good places under a roof, and whether the day shown is one for them.
// No DOM here, so the weather reading can be unit tested (test/rainy.test.mjs); the panel is in rainyui.js.
import { GRID_NX, GRID_NY, TIMEZONE } from './config.js';

// Real places, checked against Visit Madeira, the Regional Directorate of Culture, the places' own
// sites, Time Out and local guides (Dec 2026): the island's best known rainy day places, with a little
// character. `about` is what the card says, `url` the place's own page (or its Visit Madeira page)
// where there is one, `photos` free-licensed pictures from Wikimedia Commons (saved
// small in assets/places/) with their author, licence and Commons page. `side` is the side of the
// island: the south coast often stays dry while rain sits on the mountains and the north.
// (The São Vicente lava caves are left out: closed since 2020, still shut in Dec 2026.)
export const GROUPS = [
  { id: 'see', title: 'Museums', icon: 'museum' },
  { id: 'poncha', title: 'Poncha bars', icon: 'glass' },
  { id: 'spa', title: 'Spas', icon: 'spa' },
  { id: 'play', title: 'Fun', icon: 'play' },
];
const VM = 'https://visitmadeira.com/en/';
export const PLACES = [
  { group: 'see', name: 'Museu CR7', town: 'Funchal', side: 'south',
    photos: [
      { src: 'assets/places/cr7-1.webp', credit: 'Dietmar Rabich, CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:Funchal_(Madeira,_Portugal),_Museu_CR7_--_2025_--_1314.jpg' },
      { src: 'assets/places/cr7-2.webp', credit: 'Tkotw12, CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:CR7_Museum_Funchal.jpg' } ],
    about: "Cristiano Ronaldo's trophies and shirts, in the city where he grew up, a short walk from the marina.",
    url: `${VM}what-to-do/culture-passionates/heritage/museums/cr7-museum/` },
  { group: 'see', name: "Blandy's Wine Lodge", town: 'Funchal', side: 'south',
    photos: [
      { src: 'assets/places/blandys-1.webp', credit: 'H. Zell, CC BY-SA 3.0', page: 'https://commons.wikimedia.org/wiki/File:Blandy%27s_Wine_Lodge_-_Funchal_01.jpg' },
      { src: 'assets/places/blandys-2.webp', credit: 'H. Zell, CC BY-SA 3.0', page: 'https://commons.wikimedia.org/wiki/File:Blandy%27s_Wine_Lodge_-_Funchal_03.jpg' } ],
    about: 'Madeira wine ageing in old casks in a former monastery in the city centre. Guided tours end with a tasting.',
    url: 'https://blandyswinelodge.com/en/home/' },
  { group: 'see', name: 'Monte Palace Madeira', town: 'Monte', side: 'south',
    photos: [
      { src: 'assets/places/monte-palace-1.webp', credit: 'Otto Domes, CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:Madeira_Museum_Tropischer_Garten-0179.jpg' },
      { src: 'assets/places/monte-palace-2.webp', credit: 'muffinn, CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Madeira_-_Monte_Palace_-_African_sculptures_(32649763334).jpg' } ],
    about: 'Take the cable car up to Monte for a museum of minerals, gems and modern art beneath a tropical garden.',
    url: 'https://montepalacemadeira.com/en/' },
  { group: 'see', name: '3D Fun Art Museum', town: 'Funchal', side: 'south',
    about: 'Rooms of painted illusions you step into, made for playful photos. Good with children.',
    url: `${VM}what-to-do/culture-passionates/heritage/museums/3d-fun-art-museum/` },
  { group: 'see', name: 'Museu da Baleia', town: 'Caniçal', side: 'south',
    about: "Life-size whales and dolphins, and the story of the island's whaling days, in the old whaling village of Caniçal.",
    url: `${VM}what-to-do/culture-passionates/heritage/museums/whale-museum/` },
  { group: 'see', name: 'Aquário da Madeira', town: 'Porto Moniz', side: 'north',
    photos: [
      { src: 'assets/places/aquario-1.webp', credit: 'Allie Caulfield, CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Tubar%C3%A3o_entre_cardumes_no_Aqu%C3%A1rio_da_Madeira_(5546439620).jpg' },
      { src: 'assets/places/aquario-2.webp', credit: 'Andrew Bone, CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Forte_de_S%C3%A3o_Jo%C3%A3o_Baptista_e_entrada_do_Aqu%C3%A1rio_da_Madeira_no_Porto_Moniz_(54285187514).jpg' } ],
    about: "The sea life of Madeira's waters, inside a replica of an old fort beside the Porto Moniz lava pools.",
    url: `${VM}where-to-go/madeira/north-coast/porto-moniz/madeira-aquarium/` },
  { group: 'poncha', name: 'Taberna da Poncha', town: 'Serra de Água', side: 'south',
    about: "The island's best known poncha bar, in the Serra de Água valley. The walls are covered in business cards and your poncha is stirred in front of you." },
  { group: 'poncha', name: 'A Venda do André', town: 'Quinta Grande', side: 'south',
    about: 'A poncha house open since the 1950s, once half bar and half grocery, with its old decor still in place.' },
  { group: 'poncha', name: 'A Mercadora', town: 'Funchal', side: 'south',
    about: 'A hidden bar at the back of an early 20th century general store, pouring one of the best ponchas in Funchal.' },
  { group: 'poncha', name: 'Os Castrinhos', town: 'Funchal', side: 'south',
    about: 'A bar on the edge of Funchal since 1952, looking over banana plantations, with unusual flavours such as tamarillo.' },
  { group: 'poncha', name: 'Bar Number Two', town: 'Câmara de Lobos', side: 'south',
    about: 'A terrace bar on the fishing bay of Câmara de Lobos, with flavours you will not find elsewhere, from pitanga to mint.' },
  { group: 'poncha', name: 'Engenhos do Norte', town: 'Porto da Cruz', side: 'north',
    photos: [
      { src: 'assets/places/engenhos-1.webp', credit: 'Andrew Bone, CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Barris_de_rum_nos_Engenhos_do_Norte_no_Porto_da_Cruz_em_2025_(54286277617).jpg' },
      { src: 'assets/places/engenhos-2.webp', credit: 'Andrew Bone, CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Entrada_dos_Engenhos_do_Norte_no_Porto_da_Cruz_em_2025_(54287590010).jpg' } ],
    about: 'A working rum mill by the sea in Porto da Cruz. Poncha made with its own rum, and aged rum to taste.',
    url: `${VM}where-to-go/madeira/east-coast/machico/engenho-do-norte/` },
  { group: 'spa', name: 'Laurea Spa', town: 'Funchal', place: 'Savoy Palace, Funchal', side: 'south',
    photos: [
      { src: 'assets/places/savoy-1.webp', credit: 'Ben Salter, CC BY 2.0', page: 'https://commons.wikimedia.org/wiki/File:Piscina_panor%C3%A2mica_do_Savoy_Palace_sobre_a_ba%C3%ADa_do_Funchal_(51944759162).jpg' } ],
    about: 'The spa of the Savoy Palace. A day pass for visitors includes the wellness circuit and a light lunch. Book ahead by phone.',
    url: 'https://www.savoysignature.com/savoypalacehotel/en/spa' },
  { group: 'spa', name: 'Maré Spa', town: 'Funchal', place: "Reid's Palace, Funchal", side: 'south',
    photos: [
      { src: 'assets/places/reids-1.webp', credit: 'Dr. Thomas Liptak, CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:Funchal,_Reid%E2%80%99s_Palace_(from_Ribeiro_Seco).jpg' } ],
    about: "The spa of Reid's Palace, the grand hotel on the cliff, with sea views, a sauna and a steam room.",
    url: 'https://www.belmond.com/en/hotels/europe/portugal/reids-palace-madeira/wellness' },
  { group: 'spa', name: 'Thalasso Sea Spa', town: 'Funchal', place: 'VidaMar Resort, Funchal', side: 'south',
    about: 'Massages, seaweed wraps and hot stones at the VidaMar resort above the sea, open to visitors who book.' },
  { group: 'play', name: 'Go Kart Madeira', town: 'Água de Pena', side: 'south',
    about: 'An indoor kart track in the Água de Pena sports park near Machico, with races from 10 minutes.' },
  { group: 'play', name: 'Casino da Madeira', town: 'Funchal', side: 'south',
    photos: [
      { src: 'assets/places/casino-1.webp', credit: 'Jörg Schmalenberger, CC BY-SA 3.0', page: 'https://commons.wikimedia.org/wiki/File:Casino-Funchal.jpg' },
      { src: 'assets/places/casino-2.webp', credit: 'Rob Oo, CC BY 4.0', page: 'https://commons.wikimedia.org/wiki/File:Rien_ne_va_plus_(55066681456).jpg' } ],
    about: 'The casino Oscar Niemeyer designed, with bars, restaurants and a nightclub. Open every day from 3 pm.',
    url: `${VM}what-to-do/experiencing-the-city-of-funchal/entertainment/nightlife/casino-madeira` },
  { group: 'play', name: 'Mercado dos Lavradores', town: 'Funchal', side: 'south',
    photos: [
      { src: 'assets/places/mercado-1.webp', credit: 'Dietmar Rabich, CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:Funchal_(Madeira,_Portugal),_Mercado_dos_Lavradores_--_2025_--_0995.jpg' },
      { src: 'assets/places/mercado-2.webp', credit: 'Dietmar Rabich, CC BY-SA 4.0', page: 'https://commons.wikimedia.org/wiki/File:Funchal_(Madeira,_Portugal),_Mercado_dos_Lavradores_--_2025_--_0997.jpg' } ],
    about: 'Funchal\'s covered market: exotic fruit, flowers, and a fish hall with the black scabbardfish. Closed on Sundays.',
    url: `${VM}what-to-do/culture-passionates/heritage/monuments-and-architecture/mercado-dos-lavradores` },
].map((p) => ({ photos: [], ...p }));
// directions to the place (for a spa, to its hotel), from wherever the phone is
export const mapsUrl = (p) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${p.place || `${p.name}, ${p.town}`}, Madeira`)}`;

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
