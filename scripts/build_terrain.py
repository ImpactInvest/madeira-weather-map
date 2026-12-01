#!/usr/bin/env python3
"""Bake the Madeira heightmap used by the 3D map.

Downloads Mapzen/AWS "terrarium" elevation tiles (public, no key), mosaics
them and resamples to a regular lat/lon grid. Output:
  data/heightmap.png  - RGB, height_m = (R*256 + G) / 8  (0.125 m steps), sea = 0
  data/terrain.json   - bounds + size metadata
Run:  python3 scripts/build_terrain.py
"""
import io, json, math, pathlib, urllib.request
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
BOUNDS = dict(west=-17.40, east=-16.20, south=32.35, north=33.20)  # Madeira, Desertas, Porto Santo
Z = 11
W, H = 1536, 1088
URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"

def lon2x(lon): return (lon + 180) / 360 * 2 ** Z
def lat2y(lat):
    r = math.radians(lat)
    return (1 - math.asinh(math.tan(r)) / math.pi) / 2 * 2 ** Z

x0, x1 = int(lon2x(BOUNDS["west"])), int(lon2x(BOUNDS["east"]))
y0, y1 = int(lat2y(BOUNDS["north"])), int(lat2y(BOUNDS["south"]))
mosaic = np.zeros(((y1 - y0 + 1) * 256, (x1 - x0 + 1) * 256), dtype=np.float32)
for ty in range(y0, y1 + 1):
    for tx in range(x0, x1 + 1):
        with urllib.request.urlopen(URL.format(z=Z, x=tx, y=ty), timeout=60) as r:
            a = np.asarray(Image.open(io.BytesIO(r.read())).convert("RGB"), dtype=np.float32)
        h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
        mosaic[(ty - y0) * 256:(ty - y0 + 1) * 256, (tx - x0) * 256:(tx - x0 + 1) * 256] = h
        print("tile", tx, ty, float(h.max()))

lons = np.linspace(BOUNDS["west"], BOUNDS["east"], W)
lats = np.linspace(BOUNDS["north"], BOUNDS["south"], H)
px = (np.array([lon2x(l) for l in lons]) - x0) * 256 - 0.5
py = (np.array([lat2y(l) for l in lats]) - y0) * 256 - 0.5
xi = np.clip(px, 0, mosaic.shape[1] - 1.001); yi = np.clip(py, 0, mosaic.shape[0] - 1.001)
xf, yf = np.floor(xi).astype(int), np.floor(yi).astype(int)
ax, ay = (xi - xf)[None, :], (yi - yf)[:, None]
g = lambda dy, dx: mosaic[np.ix_(yf + dy, xf + dx)]
hm = (g(0, 0) * (1 - ax) + g(0, 1) * ax) * (1 - ay) + (g(1, 0) * (1 - ax) + g(1, 1) * ax) * ay
hm = np.clip(hm, 0, 8191)  # bathymetry flattened to sea level
q = np.round(hm * 8).astype(np.uint16)
rgb = np.zeros((H, W, 3), dtype=np.uint8)
rgb[..., 0] = q >> 8; rgb[..., 1] = q & 255
(ROOT / "data").mkdir(exist_ok=True)
Image.fromarray(rgb).save(ROOT / "data" / "heightmap.png", optimize=True)
meta = dict(BOUNDS, width=W, height=H, max_m=float(hm.max()), encoding="(R*256+G)/8 metres",
            source="Mapzen Terrain Tiles on AWS (terrarium), zoom %d" % Z)
(ROOT / "data" / "terrain.json").write_text(json.dumps(meta, indent=2) + "\n")
print(meta)
