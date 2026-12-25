"""Builds public/maps/*.webp and public/data/maps.json.

    python scripts/maps/build.py --game "C:/.../War Thunder" --source path/to/War-Thunder-Datamine [--oodle x.dll]

--source is a checkout of the datamine repo holding aces.vromfs.bin_u/levels, lang.vromfs.bin_u/lang/missions_*.csv
and mis.vromfs.bin_u/gamedata/missions/cta/{tanks,events/tanks,humans}. Both inputs are only read.
Needs Pillow and an Oodle DLL that some installed game ships.
"""
import argparse
import csv
import json
import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from missions import Missions, without_battle
from textures import BASE, HQ, Pack, find_oodle, load_oodle

ROOT = Path(__file__).resolve().parents[2]
PX, THUMB, QUALITY = 2048, 256, 82

# (standard pack, high-resolution pack) in the order they are searched.
PACKS = [
    (BASE, HQ),
    ('content/pkg_infantry/res/pkg_infantry_level_maps.dxp.bin',
     'content.hq/pkg_infantry_hq/res/pkg_infantry_hq_level_maps.dxp.bin'),
    ('content/pkg_infantry/res/pkg_infantry_european_assets.dxp.bin',
     'content.hq/pkg_infantry_hq/res/pkg_infantry_hq_european_assets.dxp.bin'),
]

# The tank test drive runs on these two, so they are worth having although nobody fights on them.
TEST_DRIVE = {'firing_range': 'location/firing_range', 'firing_range_snow': 'location/firing_range;missions/winter'}
NOT_BATTLES = {'avg_football_field': 'football event arena, 340 m wide'}
# No string in the language files names these places on their own.
NAMES = {'avg_maginot_rework': 'The Great War'}


def pair(value):
    """Some levels repeat a grid key; the engine's getter returns the first occurrence."""
    return value[0] if isinstance(value[0], list) else value


def tidy(n):
    n = round(n, 2)
    return int(n) if n == int(n) else n


def read_language(source):
    strings = {}
    for path in sorted((source / 'lang.vromfs.bin_u/lang').glob('missions_*.csv')):
        with path.open(encoding='utf8', newline='') as f:
            for row in csv.reader(f, delimiter=';'):
                if len(row) > 1:
                    strings.setdefault(row[0], row[1].strip())
    return strings


def pick_name(level, missions, strings):
    if level in NAMES:
        return NAMES[level]
    place = strings.get(f'location/{level}', '')
    if level in TEST_DRIVE:
        keys = [TEST_DRIVE[level]]
    else:
        keys = [m.place for m in missions if m.place]
        if not keys:
            titles = [strings.get(f'missions/{m.stem}', '') for m in missions]
            name = Counter(re.sub(r'^\[.*?\]\s*', '', t) for t in titles if t).most_common(1)[0][0]
            return name
    # Arctic names its two battle areas instead of the map, so the location string wins there.
    key = Counter(keys).most_common(1)[0][0]
    if key.startswith('missions/'):
        return place
    name = without_battle(' '.join(strings[k] for k in key.split(';')))
    return place if place.lower() == name.lower() else name


def build_entry(level, data, missions, strings):
    x0, z0 = data['tankMapCoord0']
    x1, z1 = data['tankMapCoord1']
    # The grid starts at its north-west corner; numbers run east and letters run south. Without an explicit
    # tankGridZeroPoint that corner is the map's own. Several levels state a grid larger than the map.
    zero = data.get('tankGridZeroPoint', [x0, z1])
    step, size = pair(data['tankGridSteps']), pair(data['tankGridSize'])
    size = [min(size[0], x1 - zero[0]), min(size[1], zero[1] - z0)]
    entry = {
        'id': level,
        'name': pick_name(level, missions, strings),
        'image': f'/maps/{level}.webp',
        'thumb': f'/maps/{level}.thumb.webp',
        'px': PX,
        'sw': [tidy(x0), tidy(z0)],
        'ne': [tidy(x1), tidy(z1)],
        'grid': {k: [tidy(n) for n in v] for k, v in (('zero', zero), ('step', step), ('size', size))},
    }
    areas = Missions.areas(missions, (x0, z0, x1, z1), strings, entry['name'])
    if areas:
        entry['areas'] = [{'name': n, 'sw': [tidy(b[0]), tidy(b[1])], 'ne': [tidy(b[2]), tidy(b[3])]} for n, b in areas]
    return entry


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument('--game', required=True, type=Path)
    args.add_argument('--source', required=True, type=Path)
    args.add_argument('--oodle', type=Path)
    args.add_argument('--data-only', action='store_true', help='rewrite maps.json and leave the images alone')
    args = args.parse_args()

    decompress = load_oodle(args.oodle or find_oodle(args.game))
    packs = [(Pack(args.game / a, decompress), Pack(args.game / b, decompress)) for a, b in PACKS]
    strings = read_language(args.source)
    missions = Missions(args.source)
    entries, jobs, skipped = [], [], {}

    for path in sorted((args.source / 'aces.vromfs.bin_u/levels').glob('*.blkx')):
        level = path.stem
        data = json.loads(path.read_text('utf8'))
        if 'tankMapCoord0' not in data or level.startswith('avn_'):
            continue
        played = missions.on(level)
        texture = data.get('customLevelTankMap', f'{level}_tankmap').rstrip('*')
        source = next(((p, n) for std, hq in packs for p, n in ((hq, f'{texture}$hq'), (std, texture)) if n in p.entries), None)
        if level in NOT_BATTLES:
            skipped[level] = NOT_BATTLES[level]
        elif not played and level not in TEST_DRIVE:
            skipped[level] = 'no ground battle mission uses it'
        elif not source:
            skipped[level] = f'texture {texture} is not in the install'
        else:
            entries.append(build_entry(level, data, played, strings))
            jobs.append((level, *source))

    maps = ROOT / 'public/maps'
    maps.mkdir(parents=True, exist_ok=True)

    def write(job):
        level, pack, texture = job
        image = pack.image(texture)
        thumb = image.resize((THUMB, THUMB), Image.LANCZOS)
        if image.width > PX:
            image = image.resize((PX, PX), Image.LANCZOS)
        image.save(maps / f'{level}.webp', quality=QUALITY, method=5)
        thumb.save(maps / f'{level}.thumb.webp', quality=QUALITY, method=6)
        return level, image.width

    if args.data_only:
        widths = {level: Image.open(maps / f'{level}.webp').width for level, *_ in jobs}
    else:
        with ThreadPoolExecutor(8) as pool:
            widths = dict(pool.map(write, jobs))
    for entry in entries:
        entry['px'] = widths[entry['id']]
    entries.sort(key=lambda e: e['name'])
    out = ROOT / 'public/data/maps.json'
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(entries, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf8')

    total = sum(f.stat().st_size for f in maps.glob('*.webp'))
    print(f'{len(entries)} maps, {total / 1e6:.1f} MB of images')
    for level, reason in skipped.items():
        print(f'skipped {level}: {reason}')


if __name__ == '__main__':
    main()
