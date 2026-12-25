"""Build public/buildings/<id>.bin: what stands on each battle map and how high, from the installed game.

  python scripts/buildings/build.py <War Thunder folder> <Oodle DLL> [--only id ...]

Where things stand comes from levels/<id>.bin (placements.py), their shape from the collision meshes in the res packs
(meshes.py), the ground below from public/height (run scripts/height/build.py first). No height is assumed or guessed.
<Oodle DLL> is any oo2core_*_win64.dll on this machine; it is loaded where it lies and never copied.
Needs numpy, scipy and zstandard.

File: two planes of bytes, zlib compressed together. Cells are CELL metres wide, rows run from the south, columns from the west,
starting at the map's `sw`; a plane has ceil((ne - sw) / CELL) columns and rows. The first plane holds buildings and other things
people made (houses, ruins, rubble, walls, containers, wrecks) in steps of 0.5 m, the second rocks and cliffs in steps of 1 m.
A value is the height above the ground, 0 where nothing reaches gun height (2 m) and 255 for that much or more.
Left out: bridges, rails, roads, trenches, ice floes, trees, bushes, wires, lamps, tents, roofs without walls, fences of
wood, wire or sheet metal, and anything the game gives no collision. Objects count as whole: a doorway, a window or a hole in a ruin is not kept.
"""
import argparse
import json
import sys
import zlib
from pathlib import Path

import numpy as np
from scipy.ndimage import map_coordinates

from meshes import Meshes
from placements import placements
from shapes import Grid

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'height'))
from codec import unpack  # noqa: E402
from hm2 import load_oodle  # noqa: E402

PUBLIC = Path(__file__).resolve().parents[2] / 'public'
CELL = 2
STEP = {'building': 0.5, 'rock': 1.0}


def ground(meta, sw, w, h):
    """Height of the ground in the middle of every square metre."""
    a = unpack((PUBLIC / meta['file'].lstrip('/')).read_bytes(), meta)
    at = [(np.arange(n) + 0.5 + sw[i] - meta['sw'][i]) / (meta['ne'][i] - meta['sw'][i]) * (meta[k] - 1)
          for i, n, k in ((0, w, 'w'), (1, h, 'h'))]
    return map_coordinates(a, np.meshgrid(at[1], at[0], indexing='ij'), order=1, mode='nearest').astype(np.float32)


def coarser(a):
    """The highest of CELL x CELL square metres, where at least half of them are covered."""
    h, w = (-(-n // CELL) for n in a.shape)
    a = np.pad(a, ((0, h * CELL - a.shape[0]), (0, w * CELL - a.shape[1]))).reshape(h, CELL, w, CELL)
    return np.where((a > 0).sum((1, 3)) * 2 >= CELL * CELL, a.max((1, 3)), 0)


def survey(level, meta, sw, ne, meshes, oodle):
    w, h = (int(np.ceil(ne[i] - sw[i])) for i in (0, 1))
    grid = Grid(ground(meta, sw, w, h), sw, [sw[0] + w, sw[1] + h])
    for name, position_only, tm in placements(level, oodle):
        shape = None if position_only else meshes.triangles(name)
        if shape is not None:
            grid.add(name, shape, tm)
    return {k: grid.heights(k) for k in STEP}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('game', type=Path)
    ap.add_argument('oodle', type=Path)
    ap.add_argument('--only', nargs='*')
    args = ap.parse_args()
    oodle, meshes = load_oodle(args.oodle), Meshes(args.game)
    heights = json.loads((PUBLIC / 'data/heights.json').read_text())
    out = PUBLIC / 'buildings'
    out.mkdir(exist_ok=True)
    for m in json.loads((PUBLIC / 'data/maps.json').read_text('utf-8')):
        if args.only and m['id'] not in args.only:
            continue
        found = survey(args.game / 'levels' / f"{m['id']}.bin", heights[m['id']], m['sw'], m['ne'], meshes, oodle)
        planes = [np.minimum(np.round(coarser(a) / STEP[k]), 255).astype(np.uint8) for k, a in found.items()]
        data = zlib.compress(b''.join(p.tobytes() for p in planes), 9)
        (out / f"{m['id']}.bin").write_bytes(data)
        share = [f'{k} {(p > 0).mean():.1%}' for k, p in zip(STEP, planes)]
        print(f"{m['id']}: {planes[0].shape[1]}x{planes[0].shape[0]}, {', '.join(share)}, {len(data) / 1024:.0f} KB", flush=True)


if __name__ == '__main__':
    main()
