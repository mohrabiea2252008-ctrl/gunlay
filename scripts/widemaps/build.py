"""Builds the aircraft, naval and wide tank maps.

    python scripts/widemaps/build.py --game "C:/.../War Thunder" --source path/to/War-Thunder-Datamine [--oodle x.dll]

Writes public/data/{air,naval,wide}-maps.json and public/maps/{air,naval,wide}/*.webp. Run scripts/maps/build.py first:
maps.json decides which tank maps exist. --source is a checkout of the datamine repo holding aces.vromfs.bin_u/levels,
aces.vromfs.bin_u/gamedata/objectgroups/dynaf_*, lang.vromfs.bin_u/lang/missions_*.csv and
mis.vromfs.bin_u/gamedata/missions/{cta,templates,bridges}. Both inputs are only read.

Every image is the picture the game shows on its own map screen. North (+z) is up and east (+x) is right.
"""
import argparse
import csv
import json
import re
import sys
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

sys.path.append(str(Path(__file__).resolve().parents[1] / 'maps'))
import places  # noqa: E402
from battles import Battle, Library  # noqa: E402
from textures import BASE, HQ, Pack, find_oodle, load_oodle  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
THUMB = 256
PX = {'air': 1024, 'naval': 1024, 'wide': 1024}
QUALITY = {'air': 74, 'naval': 74, 'wide': 70}
PACKS = [
    (BASE, HQ),
    ('content/pkg_infantry/res/pkg_infantry_level_maps.dxp.bin',
     'content.hq/pkg_infantry_hq/res/pkg_infantry_hq_level_maps.dxp.bin'),
    ('content/pkg_infantry/res/pkg_infantry_european_assets.dxp.bin',
     'content.hq/pkg_infantry_hq/res/pkg_infantry_hq_european_assets.dxp.bin'),
]

# Which battle describes a map, best first. Realistic air battles come first because they place airfields and bases.
AIR = ['planes/historical/bfd', 'planes/historical/alt_bfd', 'planes/arcade/gs', 'planes/enduring_confrontation',
       'planes/historical/air_bttl', 'planes/historical/bfdn', 'planes/arcade/afd', 'planes/arcade/ad',
       'planes/arcade/aconq', 'planes/arcade/afdn', 'planes/arcade/gsn', 'planes/historical/bfd_frontline',
       'helicopters/enduring_confrontation']
AIR_ZONES = ['planes/arcade/afd', 'planes/arcade/ad']
NAVAL = ['ndom', 'nconq', 'nbttl', 'ntdm', 'ncnv', 'ncnva', 'n2m']
# The test-drive levels reuse the battlefield picture as level picture and stretch it over 16 x 13 km.
NO_WIDE = {'firing_range': 'its level picture is the battlefield picture at the wrong scale',
           'firing_range_snow': 'its level picture is the battlefield picture at the wrong scale'}
TANKS = ['dom', 'bttl', 'conq1', 'conq2', 'conq3', 'infdom', 'infctr', 'infcon']


def pair(value):
    return value[0] if isinstance(value[0], list) else value


def language(source):
    strings = {}
    for path in sorted((source / 'lang.vromfs.bin_u/lang').glob('missions_*.csv')):
        with path.open(encoding='utf8', newline='') as f:
            for row in csv.reader(f, delimiter=';'):
                if len(row) > 1:
                    strings.setdefault(row[0].lower(), row[1].strip())
    return strings


def title(info, strings):
    """A mission's own title without its mode: "[Ground Strike] Berlin" -> "Berlin"."""
    text = ' '.join(strings.get(k.lower(), '') for k in info['locName'].split(';')).strip()
    return re.sub(r'\s*\(boats\)$', '', re.sub(r'^\[.*?\]\s*', '', text))


def inside(at, box):
    return box[0] <= at[0] <= box[2] and box[1] <= at[1] <= box[3]


class Builder:
    def __init__(self, args):
        self.source = args.source
        decompress = load_oodle(args.oodle or find_oodle(args.game))
        self.packs = [Pack(args.game / p, decompress) for pair_ in PACKS for p in reversed(pair_)]
        self.strings = language(args.source)
        self.library = Library(args.source)
        self.runways = places.Runways(args.source)
        self.levels = {p.stem: p for p in (args.source / 'aces.vromfs.bin_u/levels').glob('*.blkx')}
        self.jobs, self.skipped = {}, []

    def level(self, name):
        return json.loads(self.levels[name].read_text('utf8'))

    def texture(self, name):
        for pack in self.packs:
            for key in (f'{name}$hq', name):
                if key in pack.entries:
                    return pack, key
        return None

    def picture(self, level, kind='Map'):
        """(texture name, [x0, z0, x1, z1]) of the level's aircraft map ('Map') or battle map ('TankMap')."""
        data = self.level(level)
        prefix = 'map' if kind == 'Map' else 'tankMap'
        if f'{prefix}Coord0' not in data:
            return None
        a, b = pair(data[f'{prefix}Coord0']), pair(data[f'{prefix}Coord1'])
        name = data.get(f'customLevel{kind}', f"{level}_{'map' if kind == 'Map' else 'tankmap'}")
        return (name[0] if isinstance(name, list) else name).rstrip('*'), [*a, *b]

    def entry(self, group, level, name, texture, box, crop=None):
        """Queue the image and return the entry. Maps that show the same picture share one file."""
        key = texture, tuple(crop or ())
        if key not in self.jobs:
            self.jobs[key] = group, level, box
        owner, stem, _ = self.jobs[key]
        shown = crop or box
        return {'id': level, 'name': name, 'image': f'/maps/{owner}/{stem}.webp', 'thumb': f'/maps/{owner}/{stem}.thumb.webp',
                'px': PX[owner], 'sw': [round(v) for v in shown[:2]], 'ne': [round(v) for v in shown[2:]]}

    def add(self, entry, box, **groups):
        """Attach the places that lie on the picture; report the ones that do not."""
        lost = {}
        for key, items in groups.items():
            keep = [i for i in items if inside(i['at'], box)]
            if len(keep) < len(items):
                lost[key] = len(items) - len(keep)
            if keep:
                entry[key] = sorted(keep, key=lambda i: i['side']) if 'side' in keep[0] else keep
        if lost:
            print(f"  {entry['id']}: off the picture {lost}")
        return entry

    def write(self, key):
        (texture, crop), (group, stem, box) = key, self.jobs[key]
        pack, name = self.texture(texture)
        image = pack.image(name)
        if crop:
            w, h = image.width / (box[2] - box[0]), image.height / (box[3] - box[1])
            image = image.crop([round(v) for v in ((crop[0] - box[0]) * w, (box[3] - crop[3]) * h,
                                                   (crop[2] - box[0]) * w, (box[3] - crop[1]) * h)])
        folder = ROOT / 'public/maps' / group
        size = PX[group]
        image.resize((size, size), Image.LANCZOS).save(folder / f'{stem}.webp', quality=QUALITY[group], method=6)
        image.resize((THUMB, THUMB), Image.LANCZOS).save(folder / f'{stem}.thumb.webp', quality=66, method=6)


def air_maps(b):
    found = {}  # level -> family -> [(key, info)]
    for family in AIR:
        for key, level, info in b.library.roots(family):
            found.setdefault(level, {}).setdefault(family, []).append((key, info))
    entries = []
    for level, families in sorted(found.items()):
        if level not in b.levels:
            b.skipped.append(('air', level, 'the mission names a level that is not in the game'))
            continue
        picture = b.picture(level)
        if not picture or not b.texture(picture[0]):
            b.skipped.append(('air', level, 'no map picture in the install'))
            continue
        texture, box = picture
        best = None
        for family in families:
            for key, info in families[family]:
                battle = Battle(b.library, key)
                fields = places.airfields(battle, b.runways, frontline='enduring' in family)
                bases, spawns = places.bases(battle), places.air_spawns(battle, fields)
                score = len(fields) + len(bases)
                if best is None or score > best[0]:
                    best = score, key, fields, bases, spawns, places.captures(battle)
            if best[0]:
                break
        zones = best[5]
        for family in AIR_ZONES:
            if not zones and family in families:
                zones = places.captures(Battle(b.library, families[family][0][0]))
        titles = Counter(title(i, b.strings) for f in families for _, i in families[f])
        name = b.strings.get(f'location/{level}'.lower()) or titles.most_common(1)[0][0]
        entry = b.entry('air', level, name, texture, box)
        entries.append(b.add(entry, box, airfields=best[2], bases=best[3], zones=zones, spawns=best[4]))
        print('air', level, name, best[1].rsplit('/', 1)[-1])
    return entries


def naval_maps(b):
    found = {}
    for key, level, info in b.library.roots('ships'):
        mode = key.rsplit('_', 1)[-1].removesuffix('.blkx')
        if mode in NAVAL and level in b.levels:
            # Beginner and coastal-boat variants use a small part of the map.
            small = bool(re.search(r'newbie|_boats_|_small_', key))
            found.setdefault(level, []).append((NAVAL.index(mode), small, key, info))
    entries = []
    for level, missions in sorted(found.items()):
        missions.sort(key=lambda m: m[:3])
        _, _, key, info = missions[0]
        battle = Battle(b.library, key)
        spawns, zones = places.ship_spawns(battle), places.captures(battle)
        # Dedicated naval levels have a battle map of their own. The others are cut out of the aircraft map.
        texture, box = b.picture(level, 'TankMap') or b.picture(level)
        points = [i['at'] for i in spawns + zones]
        crop = None
        if 'tankMapCoord0' not in b.level(level) and points:
            reach = [[p[a] for p in points] for a in (0, 1)]
            half = max(max(v) - min(v) for v in reach) / 2 + 3000
            centre = [(max(v) + min(v)) / 2 for v in reach]
            half = min(half, (box[2] - box[0]) / 2)
            centre = [min(max(c, box[i] + half), box[i + 2] - half) for i, c in enumerate(centre)]
            crop = [round(centre[0] - half), round(centre[1] - half), round(centre[0] + half), round(centre[1] + half)]
        name = b.strings.get(f'location/{level}'.lower()) or Counter(title(m[3], b.strings) for m in missions).most_common(1)[0][0]
        entry = b.entry('naval', level, name, texture, box, crop)
        entries.append(b.add(entry, crop or box, zones=zones, spawns=spawns, airfields=places.airfields(battle, b.runways)))
        print('naval', level, name, key.rsplit('/', 1)[-1])
    return entries


def wide_maps(b):
    tanks = json.loads((ROOT / 'public/data/maps.json').read_text('utf8'))
    found = {}
    for folder in ('tanks', 'humans', 'events/tanks'):
        for key, level, info in b.library.roots(folder):
            mode = key.rsplit('_', 1)[-1].removesuffix('.blkx')
            rank = TANKS.index(mode) if mode in TANKS else len(TANKS)
            found.setdefault(level, []).append((folder != 'tanks', rank, 'night_' in key, len(key), key))  # shortest name: main variant
    entries = []
    for tank in tanks:
        level = tank['id']
        if level in NO_WIDE:
            b.skipped.append(('wide', level, NO_WIDE[level]))
            continue
        texture, box = b.picture(level)
        battle_box = [*tank['sw'], *tank['ne']]
        if not b.texture(texture):
            b.skipped.append(('wide', level, f'texture {texture} is not in the install'))
            continue
        if not (inside(battle_box[:2], box) and inside(battle_box[2:], box)):
            b.skipped.append(('wide', level, 'the level picture does not contain the tank battlefield'))
            continue
        if (box[2] - box[0]) < 1.5 * (battle_box[2] - battle_box[0]):
            b.skipped.append(('wide', level, 'the level has no picture beyond the tank battlefield'))
            continue
        entry = b.entry('wide', level, tank['name'], texture, box)
        fields, source = [], None
        for *_, key in sorted(found.get(level, [])):
            fields = places.airfields(Battle(b.library, key), b.runways)
            if fields:
                source = key
                break
        entries.append(b.add(entry, box, airfields=fields))
        print('wide', level, tank['name'], source and source.rsplit('/', 1)[-1])
    return entries


def main():
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument('--game', required=True, type=Path)
    args.add_argument('--source', required=True, type=Path)
    args.add_argument('--oodle', type=Path)
    args.add_argument('--data-only', action='store_true', help='rewrite the JSON files and leave the images alone')
    args = args.parse_args()
    b = Builder(args)
    # Wide goes last: it reuses the aircraft pictures of levels that both kinds of battle share.
    data = {'air': air_maps(b), 'naval': naval_maps(b), 'wide': wide_maps(b)}
    if not args.data_only:
        for group in data:
            folder = ROOT / 'public/maps' / group
            folder.mkdir(parents=True, exist_ok=True)
            for old in folder.glob('*.webp'):
                old.unlink()
        with ThreadPoolExecutor(4) as pool:
            list(pool.map(b.write, list(b.jobs)))
    total = 0
    for group, entries in data.items():
        entries.sort(key=lambda e: e['name'])
        out = ROOT / f'public/data/{group}-maps.json'
        out.write_text(json.dumps(entries, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf8')
        size = sum(f.stat().st_size for f in (ROOT / 'public/maps' / group).glob('*.webp')) + out.stat().st_size
        total += size
        print(f'{group}: {len(entries)} maps, {size / 1e6:.2f} MB')
    print(f'total {total / 1e6:.2f} MB, {len(b.jobs)} pictures')
    for group, level, reason in b.skipped:
        print(f'skipped {group} {level}: {reason}')


if __name__ == '__main__':
    main()
