"""Compare public/buildings with two sources that had no part in making it.

  python scripts/buildings/check.py <War Thunder folder> [--only id ...] [--pictures <folder>]

navmesh: vertices of the level's navigation mesh that lie on the ground are places a vehicle can stand, so few may fall inside a
building. The share is given next to the share of all cells there that hold a building, which is what a wrong position would give.
picture: houses drawn on the tank map. Their colour is taken as the median colour under our houses. "found" is the share of drawn
houses with one of ours within 3 m, "drawn" the share of ours with a drawn one within 3 m, "offset" the shift in metres (east, north)
that fits best. Maps that draw houses in the colour of roads or rocks score low here without being wrong.
--pictures writes the map beside the same map with buildings in red and rocks in blue.
"""
import argparse
import json
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, binary_opening

from build import CELL, PUBLIC, ground

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'height'))
from navmesh import ground_points  # noqa: E402


def planes(m):
    w, h = (int(np.ceil((m['ne'][i] - m['sw'][i]) / CELL)) for i in (0, 1))
    raw = np.frombuffer(zlib.decompress((PUBLIC / 'buildings' / f"{m['id']}.bin").read_bytes()), np.uint8)
    return raw.reshape(2, h, w)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('game', type=Path)
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--pictures', type=Path)
    args = ap.parse_args()
    heights = json.loads((PUBLIC / 'data/heights.json').read_text())
    for m in json.loads((PUBLIC / 'data/maps.json').read_text('utf-8')):
        if args.only and m['id'] not in args.only:
            continue
        built, rock = planes(m) > 0
        h, w = built.shape
        line = f"{m['id']}: "

        points = ground_points((args.game / 'levels' / f"{m['id']}.bin").read_bytes())
        if points is not None:
            i, j = (np.floor((points[:, a] - m['sw'][n]) / CELL).astype(int) for n, a in enumerate((0, 2)))
            ok = (i >= 0) & (j >= 0) & (i < w) & (j < h)
            i, j, y = i[ok], j[ok], points[ok, 1]
            floor = ground(heights[m['id']], m['sw'], w * CELL, h * CELL)[CELL // 2::CELL, CELL // 2::CELL]
            low = np.abs(y - floor[j, i]) < 1
            i, j = i[low], j[low]
            if len(i) > 50:
                near = np.zeros_like(built)
                near[j, i] = True
                near = binary_dilation(near, iterations=10)
                line += f'navmesh {built[j, i].mean():.1%} of {len(i)} inside, by chance {built[near].mean():.1%}; '

        image = Image.open(PUBLIC / m['image'].lstrip('/')).convert('RGB').resize((w, h), Image.LANCZOS)
        rgb = np.flipud(np.asarray(image).astype(float))
        core = binary_opening(built, iterations=1)
        if core.sum() > 200:
            colour = np.median(rgb[core], axis=0)
            away = np.abs(rgb - colour).max(2)
            iou = {t: ((away < t) & built).sum() / ((away < t) | built).sum() for t in range(6, 60, 4)}
            drawn = binary_opening(away < max(iou, key=iou.get), iterations=1)
            fit = {(dx, dz): (np.roll(core, (dz, dx), (0, 1)) & drawn).sum() for dx in range(-6, 7) for dz in range(-6, 7)}
            dx, dz = max(fit, key=fit.get)
            wide = [binary_dilation(a, iterations=2) for a in (built, drawn)]
            line += (f'picture found {(wide[0] & drawn).sum() / max(drawn.sum(), 1):.0%}, drawn {(wide[1] & core).sum() / core.sum():.0%}, '
                     f'offset {dx * CELL} {dz * CELL}')
        print(line, flush=True)
        if args.pictures:
            over = rgb.copy()
            for mask, tint in ((rock, (60, 120, 255)), (built, (255, 0, 0))):
                over[mask] = over[mask] * 0.3 + np.array(tint) * 0.7
            args.pictures.mkdir(parents=True, exist_ok=True)
            Image.fromarray(np.flipud(np.concatenate([rgb, over], 1)).astype(np.uint8)).save(args.pictures / f"{m['id']}.png")


if __name__ == '__main__':
    main()
