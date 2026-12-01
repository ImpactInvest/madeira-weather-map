// External fetches used by the pipeline. Every call has a timeout and a descriptive User-Agent.
const UA = 'madeira-weather-map/0.2 (open-source cloud map; contact via the GitHub repository)';

export async function get(url, { timeout = 15000, headers = {}, as = 'json' } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return as === 'json' ? res.json() : as === 'text' ? res.text() : Buffer.from(await res.arrayBuffer());
}

// Airport weather reports: the only public instrument-measured cloud-base heights on the islands.
export const METAR_STATIONS = [
  { icao: 'LPMA', name: 'Madeira airport', lat: 32.6979, lon: -16.7745 },
  { icao: 'LPPS', name: 'Porto Santo airport', lat: 33.0734, lon: -16.35 },
];
export async function fetchMetars() {
  const ids = METAR_STATIONS.map((s) => s.icao).join(',');
  const rows = await get(`https://aviationweather.gov/api/data/metar?ids=${ids}&format=json&hours=2`);
  const latest = new Map();
  for (const r of rows) if (!latest.has(r.icaoId) || r.reportTime > latest.get(r.icaoId).reportTime) latest.set(r.icaoId, r);
  return [...latest.values()].map((r) => ({
    icao: r.icaoId, time: new Date(r.reportTime).toISOString(), elev: r.elev, temp: r.temp, dewp: r.dewp,
    wdir: r.wdir, wspd_kt: r.wspd, visib: r.visib, clouds: r.clouds || [], raw: r.rawOb,
  }));
}

// One current frame from a camera, or null if this camera has no fetchable still.
export async function fetchCamFrame(cam) {
  if (cam.thumb) return get(`${cam.thumb}?t=${Math.floor(Date.now() / 60000)}`, { as: 'buffer' });
  if (cam.embed?.type === 'iframe' && cam.embed.url.includes('netmadeira.com')) {
    // NetMadeira's public embed page contains the current frame (short-lived link); we read it
    // the way an embedding page would, keep only derived numbers and never store the image.
    const referer = 'https://www.netmadeira.com/webcams-madeira';
    const html = await get(cam.embed.url, { as: 'text', headers: { Referer: referer } });
    const m = html.match(/src="(\/\/www\.netmadeira\.com\/webcams\/load\/[^"]+)"/);
    if (!m) throw new Error('camera offline');
    return get(`https:${m[1]}`, { as: 'buffer', headers: { Referer: referer } });
  }
  return null;
}
