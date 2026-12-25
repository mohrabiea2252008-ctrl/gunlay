"""Build public/height/<id>.bin and public/data/heights.json from the installed game's level files.

  python scripts/height/build.py <War Thunder folder> <datamine folder> <Oodle DLL> [--only id ...]

Builds every map listed in public/data/maps.json (run the map script first), or the ids given with --only.
<datamine folder> holds aces.vromfs.bin_u/levels/*.blkx. <Oodle DLL> is any oo2core_*_win64.dll on this machine;
it is loaded where it lies and never copied. Needs numpy, and zstandard for any zstd-packed level.

Samples are grid points: sample [0][0] lies exactly on `sw`, sample [h-1][w-1] exactly on `ne`, spacing is
(ne - sw) / (w - 1). They describe bare ground: no buildings, trees, rocks, bridges, wrecks or water surface.
codec.py describes the file format.
"""
import argparse
import json
from pathlib import Path

import numpy as np

from codec import pack
from hm2 import load_oodle, read_hm2

SIZE = 512
# Cliff-heavy maps where a 512 grid is more than about 2.2 m off for 1 % of the ground.
SIZE_FINE = {'avg_lazzaro_italy_new_city': 1024, 'avg_sweden': 1024, 'avg_vietnam_hills': 1024}


def sample(grid, x0, z0, cell, x, z):
    """Bilinear height; clamps past the last sample the way the engine does."""
    u = np.clip((x - x0) / cell, 0, grid.shape[1] - 1)
    v = np.clip((z - z0) / cell, 0, grid.shape[0] - 1)
    i = np.minimum(u.astype(int), grid.shape[1] - 2)
    j = np.minimum(v.astype(int), grid.shape[0] - 2)
    fu, fv = u - i, v - j
    return ((grid[j, i] * (1 - fu) + grid[j, i + 1] * fu) * (1 - fv)
            + (grid[j + 1, i] * (1 - fu) + grid[j + 1, i + 1] * fu) * fv)


def tank_area(blkx):
    data = json.loads(blkx.read_text(encoding='utf-8'))
    if isinstance(data, list):
        data = {k: v for part in data for k, v in part.items()}
    if 'tankMapCoord0' not in data:
        return None
    a, b = data['tankMapCoord0'], data['tankMapCoord1']
    return [min(a[0], b[0]), min(a[1], b[1])], [max(a[0], b[0]), max(a[1], b[1])]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('game', type=Path)
    ap.add_argument('datamine', type=Path)
    ap.add_argument('oodle', type=Path)
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[2] / 'public')
    args = ap.parse_args()

    oodle = load_oodle(args.oodle)
    index_path = args.out / 'data' / 'heights.json'
    index = json.loads(index_path.read_text()) if args.only and index_path.exists() else {}
    (args.out / 'height').mkdir(parents=True, exist_ok=True)
    index_path.parent.mkdir(parents=True, exist_ok=True)

    names = args.only or sorted(m['id'] for m in json.loads((args.out / 'data' / 'maps.json').read_text('utf-8')))
    for name in names:
        blkx = args.datamine / 'aces.vromfs.bin_u' / 'levels' / f'{name}.blkx'
        area = tank_area(blkx) if blkx.exists() else None
        if not area:
            print(f'{name}: skipped, no tank map coordinates')
            continue
        try:
            grid, x0, z0, cell = read_hm2(args.game / 'levels' / f'{name}.bin', oodle)
        except (OSError, ValueError) as e:
            print(f'{name}: FAILED, {e}')
            continue
        # The minimap can run past the detailed height map. Ship only the part that has data.
        sw = [max(area[0][0], x0), max(area[0][1], z0)]
        ne = [min(area[1][0], x0 + cell * grid.shape[1]), min(area[1][1], z0 + cell * grid.shape[0])]
        n = SIZE_FINE.get(name, SIZE)
        gx, gz = np.meshgrid(np.linspace(sw[0], ne[0], n), np.linspace(sw[1], ne[1], n))
        out = sample(grid, x0, z0, cell, gx, gz)
        lo, hi = round(float(out.min()) - 0.005, 2), round(float(out.max()) + 0.005, 2)
        (args.out / 'height' / f'{name}.bin').write_bytes(pack(out, lo))
        index[name] = {'file': f'/height/{name}.bin', 'w': n, 'h': n, 'min': lo, 'max': hi, 'sw': sw, 'ne': ne}
        clipped = '' if (sw, ne) == (area[0], area[1]) else f'  CLIPPED from {area[0]}..{area[1]}'
        print(f'{name}: {n}x{n}, {lo}..{hi} m, source {cell} m/sample{clipped}')

    index_path.write_text(json.dumps(dict(sorted(index.items())), indent=1) + '\n')
    print(f'{len(index)} maps')


if __name__ == '__main__':
    main()
