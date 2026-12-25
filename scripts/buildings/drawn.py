"""Adds houses that the tank map draws but the level's placement list lacks, for the two maps where whole blocks are missing.

  python scripts/buildings/drawn.py [--pictures <folder>]

Position and outline come from the game's own map picture. The picture has no heights, so these houses get the median height of the
placed ones on the same map. Run after build.py; running it twice changes nothing.
"""
import argparse
import json
import zlib
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import binary_closing, binary_dilation, binary_opening, binary_propagation, distance_transform_edt, find_objects, gaussian_filter, label

PUBLIC, CELL = Path(__file__).resolve().parents[2] / 'public', 2
# Darkest grey a house is drawn in, most colour it may have, and the least share of its bounding shape a block fills.
MAPS = {'avg_berlin': (50, 8, 0), 'avg_container_port': (62, 15, .8)}


def fill(mask):
    """Share of the tightest turned rectangle round a shape that the shape covers."""
    p = np.argwhere(mask).astype(float)
    best = 0
    for a in np.radians(np.arange(0, 90, 5)):
        q = p @ np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]])
        best = max(best, len(p) / np.prod(np.ptp(q, 0) + 1))
    return best


def ragged(mask):
    """Tree crowns and hedges: thick or middling shapes whose edge runs in every direction. House walls keep to two."""
    pad = np.pad(mask, 3)
    gy, gx = np.gradient(gaussian_filter(pad.astype(float), 1.2))
    size = np.hypot(gx, gy)
    straight = abs((size * np.exp(4j * np.arctan2(gy, gx))).sum()) / size.sum()
    return (distance_transform_edt(pad).max() > 6 and straight < .5) or (200 < mask.sum() < 500 and straight < .42)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--pictures', type=Path)
    args = ap.parse_args()
    for m in json.loads((PUBLIC / 'data/maps.json').read_text('utf8')):
        if m['id'] not in MAPS:
            continue
        dark, tint, square = MAPS[m['id']]
        w, h = (int(np.ceil((m['ne'][i] - m['sw'][i]) / CELL)) for i in (0, 1))
        path = PUBLIC / 'buildings' / f"{m['id']}.bin"
        planes = np.frombuffer(zlib.decompress(path.read_bytes()), np.uint8).reshape(2, h, w).copy()
        rgb = np.flipud(np.asarray(Image.open(PUBLIC / m['image'].lstrip('/')).convert('RGB').resize((w, h), Image.BOX)).astype(int))
        ink = binary_closing((rgb.mean(2) < dark) & (np.ptp(rgb, 2) < tint))
        house = binary_opening(ink, iterations=2) if square else binary_propagation(binary_opening(ink), mask=ink)
        water = rgb[..., 2] > rgb[..., 0] + 12
        paved = binary_dilation((rgb.mean(2) > 85) & (np.ptp(rgb, 2) < 22), iterations=10) if square else np.ones_like(house)
        near = binary_dilation(planes[0] > 0, iterations=2)
        parts, _ = label(house)
        new = np.zeros_like(house)
        for n, box in enumerate(find_objects(parts), 1):
            part = parts[box] == n
            if part.sum() * CELL ** 2 < (400 if square else 60) or (part & near[box]).sum() > part.sum() * .5:
                continue
            if square and (fill(part) < square or (part & paved[box]).mean() * part.size < part.sum() * .6):
                continue
            if not square and ragged(part):
                continue
            # A bridge is drawn like a house, with water along it.
            y, x = (slice(max(b.start - 3, 0), b.stop + 3) for b in box)
            ring = binary_dilation(parts[y, x] == n, iterations=3) & (parts[y, x] != n)
            if water[y, x][ring].mean() > .3:
                continue
            new[box] |= part
        new &= planes[0] == 0
        tall = int(np.median(planes[0][planes[0] > 0]))
        planes[0][new] = tall
        path.write_bytes(zlib.compress(planes.tobytes(), 9))
        print(f"{m['id']}: {new.sum() * CELL ** 2 / 1e4:.1f} ha of houses added, {tall / 2} m high, to {((planes[0] > 0).sum() - new.sum()) * CELL ** 2 / 1e4:.1f} ha")
        if args.pictures:
            over = rgb.astype(float)
            for mask, colour in ((planes[0] > 0, (255, 0, 0)), (new, (255, 220, 0))):
                over[mask] = over[mask] * .3 + np.array(colour) * .7
            args.pictures.mkdir(parents=True, exist_ok=True)
            Image.fromarray(np.flipud(over).astype(np.uint8)).resize((1024, 1024)).save(args.pictures / f"{m['id']}-drawn.png")


if __name__ == '__main__':
    main()
