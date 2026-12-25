"""Puts every position players describe on ground a tank can stand on and drive to: public/data/spots/ground.json.

  python scripts/spots/place.py <datamine folder> <War Thunder folder> [--only id ...]

A grid square or a dot on a minimap is good to some tens of metres, so a point can land on a rock or in a house. It moves to
the nearest open ground that has a way from a spawn. With none inside LIMIT metres the position is left out (null).
"""
import argparse
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy import ndimage
from scipy.sparse.csgraph import connected_components

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ground import Built  # noqa: E402
from layout import Missions, layouts  # noqa: E402
from routes import saved, solid  # noqa: E402
from terrain import Field, water_level  # noqa: E402

LIMIT = 90


def one(job):
    entry, lays, args, water, points = job
    g = Built(entry, args.public, args.game / 'levels' / f"{entry['id']}.bin", water)
    good = []
    for lay in lays:
        if not lay['spawns']:
            continue
        f = Field(g, lay)
        solid(f, g)
        part = connected_components(f.graph, False)[1]
        home = {part[f.nearest(np.array(a, float), f.drive)] for _, a in lay['spawns']}
        tight = (g.boulders(f.x, f.z) | (g.houses(f.x, f.z) > 1)).reshape(f.nz, f.nx)
        free = f.drive & ~ndimage.binary_dilation(tight).ravel() & (f.slope < 24) & np.isin(part, list(home))
        good.append(np.stack([f.x[free], f.z[free]], 1))
    out = {}
    for p in points:
        best = None
        for c in good:
            if len(c):
                d = np.hypot(*(c - np.array(p, float)).T)
                k = int(np.argmin(d))
                if best is None or d[k] < best[0]:
                    best = float(d[k]), c[k]
        key = f"{entry['id']}:{round(p[0])},{round(p[1])}"
        if best is None or best[0] > LIMIT:
            out[key] = None
        elif best[0] > 9:
            out[key] = [round(float(v)) for v in best[1]]
    return entry['id'], out, len(points)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('datamine', type=Path)
    ap.add_argument('game', type=Path)
    ap.add_argument('--public', type=Path, default=Path(__file__).resolve().parents[2] / 'public')
    ap.add_argument('--only', nargs='*')
    args = ap.parse_args()
    folder = args.public / 'data' / 'spots'
    maps = json.loads((args.public / 'data' / 'maps.json').read_text('utf8'))
    points = {}
    for file in [*sorted(folder.glob('players-*.json')), folder / 'terrain.json']:
        for s in json.loads(file.read_text('utf8')):
            if not s.get('drawn'):
                for m in (s['map'], s['map'] + '_snow'):
                    points.setdefault(m, set()).add(tuple(s['at']))
    review = folder / 'review.json'
    for key, r in (json.loads(review.read_text('utf8')) if review.exists() else {}).items():
        if r.get('at'):  # a place the review moved
            m = key.split(':')[0].split('~')[0]
            for name in (m, m + '_snow'):
                points.setdefault(name, set()).add(tuple(r['at']))
    missions = Missions(args.datamine)
    zones = json.loads((args.public / 'data' / 'zones.json').read_text('utf8'))
    jobs = [(m, layouts(missions, m) or saved(m, zones[m['id']]), args, water_level(args.datamine, m['id']), sorted(points[m['id']]))
            for m in maps if m['id'] in points and (not args.only or m['id'] in args.only)]
    path = folder / 'ground.json'
    found = json.loads(path.read_text('utf8')) if path.exists() else {}
    with ProcessPoolExecutor(7) as pool:
        for name, got, n in pool.map(one, jobs):
            found = {k: v for k, v in found.items() if k.split(':')[0] != name} | got
            print(f'{name}: {n} positions, {sum(v is not None for v in got.values())} moved, {sum(v is None for v in got.values())} out of reach', flush=True)
    path.write_text(json.dumps(dict(sorted(found.items())), separators=(',', ':')) + '\n', 'utf8')


if __name__ == '__main__':
    main()
