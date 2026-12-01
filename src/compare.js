// Forecast-vs-observation helpers shared by the browser and the server pipeline.
import { lonLatToWorld } from './config.js';
import { sampleVolume, deckAt } from './cloudfield.js';

// Forecast sky cover (0..1) in the direction a camera looks.
export function modelSkyCover(cam, vol, heightAt) {
  if (cam.bearing_deg == null) return null;
  const w = lonLatToWorld(cam.lon, cam.lat), b = (cam.bearing_deg * Math.PI) / 180;
  const h0 = Math.max(heightAt(w.x, w.z), cam.elevation_m / 1000);
  let sum = 0, n = 0;
  for (const elev of [4, 10, 18, 28]) {
    let clear = 1;
    for (let d = 0.5; d < 25; d += 0.5) {
      const h = h0 + d * Math.tan((elev * Math.PI) / 180);
      clear *= 1 - Math.min(1, sampleVolume(vol, w.x + Math.sin(b) * d, w.z - Math.cos(b) * d, h) * 0.5);
    }
    sum += 1 - clear; n++;
  }
  return sum / n;
}
// Forecast cloud fraction at the camera itself (is the camera inside cloud?).
export function modelInCloud(cam, vol, heightAt) {
  const w = lonLatToWorld(cam.lon, cam.lat);
  const h = Math.max(heightAt(w.x, w.z), cam.elevation_m / 1000) + 0.02;
  return Math.max(sampleVolume(vol, w.x, w.z, h), sampleVolume(vol, w.x, w.z, h + 0.08));
}
// Forecast low-cloud base (km AMSL) above a point, or null when the forecast has no low cloud there.
export function modelCloudBase(lon, lat, vol) {
  const w = lonLatToWorld(lon, lat);
  let best = null;
  for (const [dx, dz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) {
    const d = deckAt(vol, w.x + dx, w.z + dz, 0.2);
    if (d && (best == null || d.base < best)) best = d.base;
  }
  return best;
}
// METAR cloud layers -> lowest significant base in km AMSL. FEW counts only as weak evidence.
export function metarBase(m) {
  const layers = (m.clouds || []).filter((c) => c.base != null);
  const sig = layers.filter((c) => ['SCT', 'BKN', 'OVC'].includes(c.cover)).sort((a, b) => a.base - b.base)[0];
  const few = layers.filter((c) => c.cover === 'FEW').sort((a, b) => a.base - b.base)[0];
  const pick = sig || few;
  if (!pick) return null;
  return { km: (pick.base * 0.3048 + (m.elev || 0)) / 1000, cover: pick.cover, strong: !!sig };
}
