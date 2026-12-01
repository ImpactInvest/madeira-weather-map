#!/usr/bin/env python3
"""Estimate how cloudy the sky is in each webcam frame and write data/webcam_obs.json.

Only cameras with a public thumbnail URL in data/webcams.json ("thumb") are analysed
(currently the YouTube live thumbnails). Frames are NOT stored or redistributed:
only the derived numbers are written.

Method (classical, CPU-only, see docs/METHOD.md):
  1. skip when the sun is below 3 deg (colour thresholds fail at night / twilight)
  2. sky region = pixels in the upper 45 % of the frame that are bright and low-texture
  3. fog / "camera inside cloud" = almost no contrast anywhere in the frame
  4. cloud pixel = normalised blue-red ratio (B-R)/(B+R) below 0.15 (Li et al. 2011, HYTA fixed threshold)
Requires: numpy, pillow.   Usage: python3 scripts/analyze_webcams.py
"""
import io, json, math, pathlib, sys, time, urllib.request
from datetime import datetime, timezone
import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent

def sun_altitude(ts, lat, lon):
    d = ts / 86400 + 2440587.5 - 2451545.0
    g = math.radians(357.529 + 0.98560028 * d)
    L = math.radians(280.459 + 0.98564736 * d + 1.915 * math.sin(g) + 0.02 * math.sin(2 * g))
    e = math.radians(23.439)
    ra = math.atan2(math.cos(e) * math.sin(L), math.cos(L))
    dec = math.asin(math.sin(e) * math.sin(L))
    ha = math.radians(((18.697374558 + 24.06570982441908 * d) % 24) * 15 + lon) - ra
    la = math.radians(lat)
    return math.degrees(math.asin(math.sin(la) * math.sin(dec) + math.cos(la) * math.cos(dec) * math.cos(ha)))

def analyse(img):
    a = np.asarray(img.convert("RGB").resize((320, 180)), dtype=np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    gy, gx = np.gradient(lum)
    edge = np.hypot(gx, gy)
    if lum.std() < 14 and edge.mean() < 2.2:
        return dict(status="fog", cloud_fraction=1.0)
    top = np.zeros_like(lum, dtype=bool); top[: int(180 * 0.45), :] = True
    top[:14, :] = False                      # burned-in clocks / logos
    sky = top & (lum > 95) & (edge < 9)
    if sky.mean() < 0.04:
        return dict(status="no sky visible", cloud_fraction=None)
    nbr = (b - r) / np.maximum(b + r, 1)
    cloud = sky & (nbr < 0.15)
    return dict(status="ok", cloud_fraction=round(float(cloud.sum() / sky.sum()), 2), sky_share=round(float(sky.mean()), 2))

def main():
    cams = json.loads((ROOT / "data" / "webcams.json").read_text())["webcams"]
    now = time.time()
    out = {}
    for c in cams:
        if not c.get("thumb"):
            continue
        t = datetime.now(timezone.utc).isoformat(timespec="seconds")
        if sun_altitude(now, c["lat"], c["lon"]) < 3:
            out[c["id"]] = dict(status="night", cloud_fraction=None, time=t); continue
        try:
            req = urllib.request.Request(c["thumb"], headers={"User-Agent": "Mozilla/5.0 (webcam sky check)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                res = analyse(Image.open(io.BytesIO(r.read())))
        except Exception as e:  # noqa: BLE001 - one dead camera must not stop the run
            res = dict(status=f"fetch failed: {type(e).__name__}", cloud_fraction=None)
        res["time"] = t
        out[c["id"]] = res
        print(c["id"], res)
        time.sleep(0.3)
    doc = dict(generated=datetime.now(timezone.utc).isoformat(timespec="seconds"), method="HYTA fixed NBR threshold 0.15, see docs/METHOD.md", cams=out)
    (ROOT / "data" / "webcam_obs.json").write_text(json.dumps(doc, indent=1) + "\n")
    ok = sum(1 for v in out.values() if v["status"] == "ok")
    print(f"{ok}/{len(out)} frames usable")
    return 0

if __name__ == "__main__":
    sys.exit(main())
