// Shared constants. Imported by the browser app and by the Node fetch script.

// Domain covered by the baked heightmap (data/terrain.json must match).
export const BOUNDS = { west: -17.4, east: -16.2, south: 32.35, north: 33.2 };
export const CENTER = { lon: (BOUNDS.west + BOUNDS.east) / 2, lat: (BOUNDS.south + BOUNDS.north) / 2 };
export const KM_PER_LAT = 110.95;
export const KM_PER_LON = 111.32 * Math.cos((CENTER.lat * Math.PI) / 180);
export const HALF_X = ((BOUNDS.east - BOUNDS.west) * KM_PER_LON) / 2; // km
export const HALF_Z = ((BOUNDS.north - BOUNDS.south) * KM_PER_LAT) / 2; // km

// Vertical exaggeration of the 3D scene (terrain and clouds alike).
export const VEX = 2.0;
// Top of the cloud volume, km above sea level.
export const H_TOP = 12;

// Weather sampling grid over the domain (row-major, south->north, west->east).
export const GRID_NX = 9;
export const GRID_NY = 7;
// Extra far-field points out at sea, used for "is the horizon clear where the sun sets?".
// [bearing from island centre (deg), distance (km)]
export const FAR_POINTS = [
  [245, 110], [270, 110], [295, 110],
  [245, 210], [270, 210], [295, 210],
];
export const ISLAND = { lon: -16.95, lat: 32.75 }; // rough centre of Madeira island

export const LEVELS = [1000, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300]; // hPa
export const WIND_LEVELS = [925, 850, 700, 500];

export const MODELS = {
  icon_eu: 'DWD ICON-EU (~7 km)',
  ecmwf_ifs025: 'ECMWF IFS 0.25°',
  gfs_global: 'NOAA GFS (~13 km)',
  best_match: 'Open-Meteo best match',
};
export const DEFAULT_MODEL = 'icon_eu';
export const PAST_HOURS = 6;
export const FORECAST_HOURS = 48;
export const TIMEZONE = 'Atlantic/Madeira';

export function lonLatToWorld(lon, lat) {
  return { x: (lon - CENTER.lon) * KM_PER_LON, z: -(lat - CENTER.lat) * KM_PER_LAT };
}
export function worldToLonLat(x, z) {
  return { lon: CENTER.lon + x / KM_PER_LON, lat: CENTER.lat - z / KM_PER_LAT };
}
export function destination(lon, lat, bearingDeg, distKm) {
  const b = (bearingDeg * Math.PI) / 180;
  return {
    lon: lon + (Math.sin(b) * distKm) / (111.32 * Math.cos((lat * Math.PI) / 180)),
    lat: lat + (Math.cos(b) * distKm) / KM_PER_LAT,
  };
}
