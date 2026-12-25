"""Check the built height fields against two independent records of where the ground is.

  python scripts/height/validate.py <game>/levels <mission folder> [<mission folder> ...] [--csv points.csv]

1. The level's navigation mesh (see navmesh.py): thousands of vertices on the ground of almost every map.
2. Mission files from the datamine (mis.vromfs.bin_u/gamedata/missions/...), as sub-folders or flattened with "__"
   for "/". Every ground spawn, capture zone and ground vehicle has a world x, y, z. Designers put many of them
   exactly on the ground and leave others floating, since the game snaps those at run time, so read the share of
   points that are near rather than the median.

`near` is the share of points close to the field; `wrong` is the best share any flipped or transposed copy of the
field reaches. The right way round has to win clearly, except on flat maps where every copy looks alike.
"""
import argparse
import csv
import json
import re
from collections import defaultdict
from pathlib import Path

import numpy as np

from codec import unpack
from navmesh import ground_points

# cta/tanks folder -> level, where the names differ. Templates in these folders declare a placeholder level.
FOLDER = {
    'alps': 'avg_snow_alps', 'eastern_europe_province': 'avg_eastern_europe', 'fortress': 'avg_european_fortress',
    'karelia': 'avg_karelia_forest_a', 'karpaty': 'avg_karpaty_passage', 'korea': 'avg_korea_lake',
    'middle_east': 'avg_syria', 'poland_fields': 'avg_poland', 'poland_snow_fields': 'avg_poland_snow',
    'sinai': 'avg_egypt_sinai', 'sinai_sands': 'avg_egypt_sinai', 'tunisia': 'avg_tunisia_desert',
    'volokolamsk_surroundings': 'avg_volokolamsk',
}
SKIP = re.compile(r'air|heli|bomb|fighter|plane|kamikaze|_top|exit|kill|battle|notree|noobj|remove|smoke|ship|boat|'
                  r'underground', re.I)
SPAWN = re.compile(r'spawn|_resp', re.I)
ZONE = re.compile(r'capture', re.I)
ON_GROUND = 0.25
NAV_NEAR = 0.6


def as_list(v):
    return v if isinstance(v, list) else [v]


def level_of(path, folder, data, known):
    place = '__'.join(path.relative_to(folder).parts).split('__')[0]
    for name in (FOLDER.get(place), place, f'avg_{place}'):
        if name in known:
            return name
    declared = ((data.get('mission_settings') or {}).get('mission') or {}).get('level') or ''
    return Path(declared).stem


def points(folders, known):
    """level -> {(x, z): (y, kind, name)}, one entry per distinct place."""
    found = defaultdict(dict)
    for folder in folders:
        for path in sorted(folder.rglob('*.blkx')):
            data = json.loads(path.read_text(encoding='utf-8'))
            if not isinstance(data, dict):
                continue
            level = level_of(path, folder, data, known)
            items = []
            for name, v in (data.get('areas') or {}).items():
                kind = None if SKIP.search(name) else 'spawn' if SPAWN.search(name) else 'zone' if ZONE.search(name) else None
                items += [(kind, name, a) for a in as_list(v)]
            for a in as_list((data.get('units') or {}).get('tankModels', [])):
                items.append(('vehicle', a.get('name', ''), a))
            for kind, name, a in items:
                tm = a.get('tm') if isinstance(a, dict) else None
                if kind and tm and len(tm) == 4:
                    x, y, z = tm[3]
                    found[level].setdefault((round(x, 1), round(z, 1)), (y, kind, name))
    return found


def load(public, meta):
    return unpack((public / meta['file'].lstrip('/')).read_bytes(), meta)


def field_at(grid, meta, x, z):
    u = (x - meta['sw'][0]) / (meta['ne'][0] - meta['sw'][0]) * (meta['w'] - 1)
    v = (z - meta['sw'][1]) / (meta['ne'][1] - meta['sw'][1]) * (meta['h'] - 1)
    i = np.minimum(u.astype(int), meta['w'] - 2)
    j = np.minimum(v.astype(int), meta['h'] - 2)
    fu, fv = u - i, v - j
    return ((grid[j, i] * (1 - fu) + grid[j, i + 1] * fu) * (1 - fv)
            + (grid[j + 1, i] * (1 - fu) + grid[j + 1, i + 1] * fu) * fv)


def turned(g):
    """The seven wrong ways round a square field can be stored."""
    return [g[::-1], g[:, ::-1], g[::-1, ::-1], g.T, g.T[::-1], g.T[:, ::-1], g.T[::-1, ::-1]]


def compare(grid, meta, x, y, z, near):
    """(y minus ground, share within `near` metres, best such share for a field stored the wrong way round)."""
    d = y - field_at(grid, meta, x, z)
    wrong = max(np.mean(np.abs(y - field_at(g, meta, x, z)) < near) for g in turned(grid))
    return d, np.mean(np.abs(d) < near), wrong


def line(d, share, wrong):
    a = np.abs(d)
    return (f'{len(d):7}{np.median(d):8.2f}{np.median(a):7.2f}{np.percentile(a, 95):8.2f}{share:7.0%}{wrong:7.0%}')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('levels', type=Path, help='levels folder of the installed game')
    ap.add_argument('missions', type=Path, nargs='+')
    ap.add_argument('--csv', type=Path, help='write every mission point with its error')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--public', type=Path, default=Path(__file__).resolve().parents[2] / 'public')
    args = ap.parse_args()
    index = json.loads((args.public / 'data' / 'heights.json').read_text())
    found = points(args.missions, index)
    rows = []
    head = f'{"n":>7}{"median":>8}{"med||":>7}{"p95||":>8}{"near":>7}{"wrong":>7}'
    print(f'{"":27}{"navigation mesh (near = 0.6 m)":^43} |{"mission objects (near = 0.25 m)":^43}')
    print(f'{"map":27}{head} |{head}')
    for name, meta in index.items():
        if args.only and name not in args.only:
            continue
        grid = load(args.public, meta)

        def inside(p):
            return p[(p[:, 0] >= meta['sw'][0]) & (p[:, 0] <= meta['ne'][0])
                     & (p[:, 2] >= meta['sw'][1]) & (p[:, 2] <= meta['ne'][1])]

        mesh = ground_points((args.levels / f'{name}.bin').read_bytes())
        left = '-'.rjust(43)
        if mesh is not None:
            left = line(*compare(grid, meta, *inside(mesh).T, NAV_NEAR))
        right = '-'.rjust(43)
        items = [(x, y, z, kind, label) for (x, z), (y, kind, label) in found.get(name, {}).items()]
        items = [p for p in items if len(inside(np.array([p[:3]], float)))]
        if items:
            d, share, wrong = compare(grid, meta, *np.array([p[:3] for p in items], float).T, ON_GROUND)
            right = line(d, share, wrong)
            rows += [(name, p[3], p[4], p[0], p[1], p[2], round(float(e), 3)) for p, e in zip(items, d)]
        print(f'{name:27}{left} |{right}', flush=True)
    if args.csv:
        with args.csv.open('w', newline='', encoding='utf-8') as f:
            w = csv.writer(f)
            w.writerow(['map', 'kind', 'name', 'x', 'y', 'z', 'y_minus_ground'])
            w.writerows(rows)


if __name__ == '__main__':
    main()
