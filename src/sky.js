// The night sky as seen from Madeira: where the stars stand and where the moon is, and how much of
// it is lit, for any instant. Low-precision Meeus formulas (moon good to about 0.1 deg, phase to
// about 1%), enough for a sky drawn a few pixels per degree.
const RAD = Math.PI / 180;
const days = (ms) => ms / 86400000 + 2440587.5 - 2451545.0; // days since J2000.0
const norm = (deg) => ((deg % 360) + 360) % 360;

// Greenwich mean sidereal time in degrees
export function gmst(ms) {
  return norm(280.46061837 + 360.98564736629 * days(ms));
}

// The moon's geocentric ecliptic longitude and latitude (deg, mean equinox of date) and distance (km).
// Meeus, Astronomical Algorithms ch. 47, the largest terms.
function moonEcliptic(ms) {
  const T = days(ms) / 36525;
  const Lp = 218.3164477 + 481267.88123421 * T;  // mean longitude
  const D = (297.8501921 + 445267.1114034 * T) * RAD; // mean elongation
  const M = (357.5291092 + 35999.0502909 * T) * RAD;  // sun's mean anomaly
  const Mp = (134.9633964 + 477198.8675055 * T) * RAD; // moon's mean anomaly
  const F = (93.2720950 + 483202.0175233 * T) * RAD;   // argument of latitude
  const E = 1 - 0.002516 * T;
  const s = Math.sin, c = Math.cos;
  const lon = Lp
    + 6.288774 * s(Mp) + 1.274027 * s(2 * D - Mp) + 0.658314 * s(2 * D) + 0.213618 * s(2 * Mp)
    - 0.185116 * E * s(M) - 0.114332 * s(2 * F) + 0.058793 * s(2 * D - 2 * Mp)
    + 0.057066 * E * s(2 * D - M - Mp) + 0.053322 * s(2 * D + Mp) + 0.045758 * E * s(2 * D - M)
    - 0.040923 * E * s(M - Mp) - 0.034720 * s(D) - 0.030383 * E * s(M + Mp)
    + 0.015327 * s(2 * D - 2 * F) - 0.012528 * s(Mp + 2 * F) + 0.010980 * s(Mp - 2 * F)
    + 0.010675 * s(4 * D - Mp) + 0.010034 * s(3 * Mp) + 0.008548 * s(4 * D - 2 * Mp)
    - 0.007888 * E * s(2 * D + M - Mp) - 0.006766 * E * s(2 * D + M) - 0.005163 * s(D - Mp);
  const lat = 5.128122 * s(F) + 0.280602 * s(Mp + F) + 0.277693 * s(Mp - F) + 0.173237 * s(2 * D - F)
    + 0.055413 * s(2 * D - Mp + F) + 0.046271 * s(2 * D - Mp - F) + 0.032573 * s(2 * D + F)
    + 0.017198 * s(2 * Mp + F) + 0.009266 * s(2 * D + Mp - F) + 0.008822 * s(2 * Mp - F);
  const dist = 385000.56 - 20905.355 * c(Mp) - 3699.111 * c(2 * D - Mp) - 2955.968 * c(2 * D)
    - 569.925 * c(2 * Mp) + 48.888 * E * c(M) - 3.149 * c(2 * F) + 246.158 * c(2 * D - 2 * Mp)
    - 152.138 * E * c(2 * D - M - Mp) - 170.733 * c(2 * D + Mp) - 204.586 * E * c(2 * D - M);
  return { lon: norm(lon), lat, dist, T };
}

// The sun's apparent ecliptic longitude (deg) and distance (km), for the moon's phase.
function sunEcliptic(ms) {
  const T = days(ms) / 36525;
  const M = (357.52911 + 35999.05029 * T) * RAD;
  const C = (1.914602 - 0.004817 * T) * Math.sin(M) + 0.019993 * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const e = 0.016708634 - 0.000042037 * T;
  const v = M + C * RAD;
  return { lon: norm(280.46646 + 36000.76983 * T + C), dist: (149598023 * (1 - e * e)) / (1 + e * Math.cos(v)) };
}

const obliquity = (T) => (23.439291 - 0.0130042 * T) * RAD;

function eclToEq(lonDeg, latDeg, T) {
  const l = lonDeg * RAD, b = latDeg * RAD, e = obliquity(T);
  const x = Math.cos(b) * Math.cos(l);
  const y = Math.cos(b) * Math.sin(l) * Math.cos(e) - Math.sin(b) * Math.sin(e);
  const z = Math.cos(b) * Math.sin(l) * Math.sin(e) + Math.sin(b) * Math.cos(e);
  return [x, y, z]; // equatorial unit vector (x to the equinox, z to the pole)
}

// Equatorial unit vector -> world direction (x east, y up, z south) for an observer at lat with
// local sidereal time lst (both in degrees).
function eqToWorld([x, y, z], lstDeg, latDeg) {
  const L = lstDeg * RAD, p = latDeg * RAD;
  const ex = Math.cos(L) * x + Math.sin(L) * y;   // toward the meridian on the equator
  const ey = -Math.sin(L) * x + Math.cos(L) * y;  // east
  return [ey, Math.cos(p) * ex + Math.sin(p) * z, Math.sin(p) * ex - Math.cos(p) * z];
}

// Where the moon is seen from (lat, lon), and how it is lit.
// dir: world unit vector to the moon (topocentric, true altitude); altitude/azimuth in degrees;
// illum: lit fraction of the disc 0..1; waxing: true while it grows; sunDir: world unit vector to the
// sun (unexaggerated), which shades the disc.
export function moonState(ms, lat, lon) {
  const m = moonEcliptic(ms), sn = sunEcliptic(ms);
  const lst = gmst(ms) + lon;
  let dir = eqToWorld(eclToEq(m.lon, m.lat, m.T), lst, lat);
  // parallax: seen from the ground the moon stands up to a degree lower than from the earth's centre
  const R = 6378.14 / m.dist, rho = [0, 1, 0]; // observer on the local vertical (sea level, spherical earth)
  dir = dir.map((v, i) => v - R * rho[i]);
  const n = Math.hypot(...dir); dir = dir.map((v) => v / n);
  const sunDir = eqToWorld(eclToEq(sn.lon, 0, m.T), lst, lat);
  // phase angle from the sun-earth-moon angle (elongation)
  const cosEl = Math.cos(m.lat * RAD) * Math.cos((m.lon - sn.lon) * RAD);
  const el = Math.acos(Math.min(Math.max(cosEl, -1), 1));
  const i = Math.atan2(sn.dist * Math.sin(el), m.dist - sn.dist * Math.cos(el));
  const illum = (1 + Math.cos(i)) / 2;
  const waxing = norm(m.lon - sn.lon) < 180;
  const altitude = Math.asin(dir[1]) / RAD, azimuth = norm(Math.atan2(dir[0], -dir[2]) / RAD);
  return { dir, altitude, azimuth, illum, waxing, sunDir, dist: m.dist };
}

// Column-major 3x3 matrix (as THREE.Matrix3.fromArray takes it) that turns a J2000 equatorial
// unit vector (a catalogue star) into a world direction for an observer at (lat, lon) at ms:
// precession to the date, then the turn of the earth, then the tilt of the observer's horizon.
export function starMatrix(ms, lat, lon) {
  const T = days(ms) / 36525;
  const as = RAD / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T) * as, z = (2306.2181 * T + 1.09468 * T * T) * as;
  const theta = (2004.3109 * T - 0.42665 * T * T) * as;
  const cz = Math.cos(zeta), sz = Math.sin(zeta), cZ = Math.cos(z), sZ = Math.sin(z), ct = Math.cos(theta), st = Math.sin(theta);
  // precession matrix P (rows), Meeus 21.
  const P = [
    [cZ * ct * cz - sZ * sz, -cZ * ct * sz - sZ * cz, -cZ * st],
    [sZ * ct * cz + cZ * sz, -sZ * ct * sz + cZ * cz, -sZ * st],
    [st * cz, -st * sz, ct],
  ];
  const lst = gmst(ms) + lon;
  const cols = [0, 1, 2].map((k) => eqToWorld([P[0][k], P[1][k], P[2][k]], lst, lat));
  return [...cols[0], ...cols[1], ...cols[2]];
}

// Star brightness 0..1 for visual magnitude mag (each magnitude is 2.512x dimmer), for drawing.
export const starFlux = (mag) => Math.pow(10, -0.4 * (mag + 1.5));

// Star colour (linear RGB, max 1) from its surface temperature in kelvin, toned down so the sky
// reads as gently blue-white with a few warm and cool stars, as the eye sees them.
export function starColor(K) {
  const t = Math.min(Math.max(K, 2500), 30000) / 100;
  let r, g, b;
  if (t <= 66) { r = 1; g = 0.39 * Math.log(t) - 0.634; b = t <= 19 ? 0 : 0.543 * Math.log(t - 10) - 1.196; }
  else { r = 1.293 * Math.pow(t - 60, -0.1332); g = 1.13 * Math.pow(t - 60, -0.0755); b = 1; }
  const c = [r, g, b].map((v) => Math.min(Math.max(v, 0), 1));
  const m = Math.max(...c);
  return c.map((v) => 0.55 + 0.45 * (v / m)); // desaturate
}
