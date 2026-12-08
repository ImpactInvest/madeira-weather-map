#!/usr/bin/env python3
"""Bake the official recommended walking routes (PR, "Percursos Pedestres Recomendados") into data/trails.json.

Madeira's forest service (IFCN) classifies the routes and numbers them, but publishes their shapes
only as map pictures. Their exact lines come from OpenStreetMap, where each official route is a
route relation tagged with its PR number (network=rwn). Input is a GeoJSON export of Madeira's
hiking routes from OpenStreetMap (osmtogeojson of route=hiking relations, for example
https://github.com/sztanko/madeira-pass data/routes.geojson, or an Overpass query such as
  [out:json];relation[route=hiking][ref~"^PR"](32.35,-17.4,33.2,-16.2);out geom;).

  python3 scripts/build_trails.py routes.geojson > data/trails.json

Data (c) OpenStreetMap contributors, ODbL. Routes keep their OSM relation id so they can be checked.
"""
import json, math, re, sys

# The official list (IFCN, Madeira and Porto Santo). Codes not on it (local routes, links) are left out.
OFFICIAL_MADEIRA = {'1', '1.1', '1.2', '1.3', '2', '3', '3.1', '4', '5', '6', '6.1', '6.2', '6.3', '6.4', '6.5', '6.6', '6.7',
                    '6.8', '7', '8', '9', '9.1', '10', '11', '12', '13', '13.1', '14', '15', '16', '17', '18', '19', '20',
                    '21', '22', '23', '27', '28'}
OFFICIAL_PORTO_SANTO = {'1', '2', '3'}
# A few routes are traced twice in OpenStreetMap; the relation named "PR n - ..." is the official one.
DUPLICATES = {('Madeira', '12')}
# Names the OpenStreetMap relation leaves out, from the IFCN list.
NAMES = {('Madeira', '13.1'): 'Vereda da Palha Carga', ('Porto Santo', '2'): 'Vereda do Pico do Castelo'}
CENTER_LON, CENTER_LAT = (-17.4 - 16.2) / 2, (32.35 + 33.2) / 2
KM_LAT = 110.95
KM_LON = 111.32 * math.cos(math.radians(CENTER_LAT))


def km(p):
    return ((p[0] - CENTER_LON) * KM_LON, (p[1] - CENTER_LAT) * KM_LAT)


def simplify(pts, tol_km=0.004):
    """Douglas-Peucker in local km: keeps every bend wider than 4 m."""
    if len(pts) < 3:
        return pts
    P = [km(p) for p in pts]
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = P[a]
        bx, by = P[b]
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        best, bi = 0, -1
        for i in range(a + 1, b):
            px, py = P[i]
            t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
            d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > best:
                best, bi = d, i
        if best > tol_km:
            keep[bi] = True
            stack += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]


def length_km(line):
    return sum(math.dist(km(a), km(b)) for a, b in zip(line, line[1:]))


def main(path):
    src = json.load(open(path))
    routes = {}
    for f in src['features']:
        p = f['properties']
        if not str(p.get('@id', '')).startswith('relation') or p.get('route') != 'hiking':
            continue
        m = re.match(r'^PR\s*(\d+(?:\.\d+)?)\s*(VE|VO)?$', (p.get('ref') or '').strip())
        if not m:
            continue
        g = f['geometry']
        lines = [g['coordinates']] if g['type'] == 'LineString' else g['coordinates'] if g['type'] == 'MultiLineString' else []
        # closed rings are areas the relation also lists (viewpoints, tunnel mouths), not the path
        lines = [l for l in lines if len(l) > 1 and (l[0] != l[-1] or length_km(l) > 0.5)]
        if not lines:
            continue
        lon = sum(c[0] for l in lines for c in l) / sum(len(l) for l in lines)
        island = 'Porto Santo' if lon > -16.55 else 'Madeira'
        code = m.group(1)
        if code not in (OFFICIAL_PORTO_SANTO if island == 'Porto Santo' else OFFICIAL_MADEIRA):
            continue
        name = re.sub(r'\s*\(Porto Santo\)', '', p.get('name') or '')
        name = re.sub(r'^PR\s*[\d.]+\s*(-\s*)?', '', name).strip() or None
        key = (island, code)
        if p.get('name') and not re.match(r'^PR\s*[\d.]+\s*-', p['name']) and key in DUPLICATES:
            continue  # a second, unofficial tracing of a route that already has its own relation
        r = routes.setdefault(key, {'code': f'PR {code}', 'island': island, 'names': [], 'osm': [], 'lines': []})
        if name and name not in r['names']:
            r['names'].append(name)
        r['osm'].append(int(p['@id'].split('/')[1]))
        r['lines'] += lines
    out = []
    for (island, code), r in sorted(routes.items(), key=lambda kv: (kv[0][0] != 'Madeira', [int(x) for x in kv[0][1].split('.')])):
        seen, lines = set(), []
        for l in r['lines']:  # the same way listed twice (variants of one route) is drawn once
            k = tuple(map(tuple, l))
            if k in seen or tuple(reversed(k)) in seen:
                continue
            seen.add(k)
            lines.append([[round(c[0], 6), round(c[1], 6)] for c in simplify(l)])
        name = NAMES.get((island, code)) or (r['names'][0] if r['names'] else '')
        out.append({'code': r['code'], 'name': name, 'island': island, 'km': round(sum(length_km(l) for l in lines), 1),
                    'osm': r['osm'], 'lines': lines})
    json.dump({'source': 'OpenStreetMap contributors (ODbL), official PR routes of IFCN Madeira', 'trails': out},
              sys.stdout, ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1])
