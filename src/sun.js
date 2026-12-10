// Solar position (NOAA / Meeus low-precision formulas, good to ~0.01 deg).
const RAD = Math.PI / 180;

// Returns { azimuth (deg clockwise from north), altitude (deg, with standard refraction near horizon) }.
export function sunPosition(ms, lat, lon) {
  const d = ms / 86400000 + 2440587.5 - 2451545.0; // days since J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const ha = (gmst * 15 + lon) * RAD - ra;
  const la = lat * RAD;
  const alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  let altDeg = alt / RAD;
  // Bennett refraction, only meaningful near/above the horizon; below it, eased out over two degrees so the
  // sun's height (and the light it sets) never jumps as it sinks.
  const bennett = (a) => 1.02 / Math.tan((a + 10.3 / (a + 5.11)) * RAD) / 60;
  if (altDeg > -1) altDeg += bennett(altDeg);
  else if (altDeg > -3) altDeg += bennett(-1) * (altDeg + 3) / 2;
  return { azimuth: ((az / RAD) + 360) % 360, altitude: altDeg };
}

// Unit vector pointing at the sun in world space (x east, y up, z south).
export function sunVector(pos) {
  const a = pos.azimuth * RAD, h = pos.altitude * RAD;
  return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)];
}

// All sunrise/sunset instants (sea-level horizon) in [t0, t1]. Returns [{type, t}].
export function sunEvents(t0, t1, lat, lon) {
  const out = [];
  const step = 5 * 60000;
  let prev = sunPosition(t0, lat, lon).altitude;
  for (let t = t0 + step; t <= t1; t += step) {
    const cur = sunPosition(t, lat, lon).altitude;
    if ((prev < 0) !== (cur < 0)) {
      let a = t - step, b = t;
      for (let i = 0; i < 12; i++) {
        const m = (a + b) / 2;
        if ((sunPosition(m, lat, lon).altitude < 0) === (prev < 0)) a = m; else b = m;
      }
      out.push({ type: cur < 0 ? 'sunset' : 'sunrise', t: Math.round((a + b) / 2) });
    }
    prev = cur;
  }
  return out;
}
