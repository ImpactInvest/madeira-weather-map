// Builds src/starcat.js, the stars the night sky draws, from the Yale Bright Star Catalogue (5th ed.,
// J2000 positions, public domain), as published at github.com/brettonw/YaleBrightStarCatalog.
// Run: node scripts/build_stars.mjs [path to bsc5-short.json]   (fetches it when no path is given)
import fs from 'node:fs';

const URL = 'https://raw.githubusercontent.com/brettonw/YaleBrightStarCatalog/master/bsc5-short.json';
const MAG = 5.2; // the faintest stars kept: about what a dark sky shows a casual eye

const src = process.argv[2] ? JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) : await (await fetch(URL)).json();
const num = (s) => parseFloat(String(s).replace('−', '-'));
const ra = (s) => { const [h, m, x] = s.match(/[\d.]+/g).map(Number); return ((h + m / 60 + x / 3600) * 15 * Math.PI) / 180; };
const dec = (s) => {
  const [d, m, x] = s.match(/[\d.]+/g).map(Number);
  return ((/^[-−]/.test(s.trim()) ? -1 : 1) * (d + m / 60 + x / 3600) * Math.PI) / 180;
};
const out = [];
for (const s of src) {
  const v = num(s.V);
  if (!(v <= MAG) || !s.RA || !s.Dec) continue;
  out.push(Math.round(ra(s.RA) * 1e4), Math.round(dec(s.Dec) * 1e4), Math.round(v * 100), Math.round((num(s.K) || 6000) / 100));
}
const n = out.length / 4;
const rows = [];
for (let i = 0; i < out.length; i += 40) rows.push(out.slice(i, i + 40).join(','));
fs.writeFileSync('src/starcat.js', `// ${n} stars to magnitude ${MAG}, from the Yale Bright Star Catalogue (J2000). Made by scripts/build_stars.mjs.
// Four numbers a star: right ascension and declination in 1e-4 rad, visual magnitude x100, temperature in 100 K.
export const STARS = new Int32Array([
${rows.join(',\n')},
]);
`);
console.log(`${n} stars`);
