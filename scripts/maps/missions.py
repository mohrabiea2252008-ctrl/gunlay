"""Finds which missions run on a level and the battle areas they define."""
import json
import re
from dataclasses import dataclass
from pathlib import Path

MODES = {'dom': 'Domination', 'bttl': 'Battle'}
AREA = re.compile(r'^(dom|bttl)_battle_area_(arcade|realistic|hardcore)$')
POLYGON = re.compile(r'^battle_area(_ground)?\s*$')


def without_battle(name):
    """ "Second battle of El Alamein" -> "El Alamein" """
    return re.sub(r'^.*\bbattle of ', '', name, flags=re.I)


@dataclass
class Mission:
    stem: str
    place: str
    areas: dict


@dataclass(frozen=True, order=True)
class Label:
    large: bool
    second: bool
    place: str

    def text(self, mode, strings, map_name):
        """The mode, or the area's own name where the game gives it one ("Fields of Poland")."""
        map_name = map_name.removesuffix(' (winter)')
        place = without_battle(strings.get(self.place.split(';')[0], '')).removeprefix(f'{map_name}. ')
        named = place and place.lower() != map_name.lower()
        name = place if named else MODES[mode] + (' 2' if self.second else '')
        return name + (' (large)' if self.large else '')


def box(area):
    """Bounds of an area, or None when a rotated box would not be axis-aligned. Matrix rows are axes, then centre."""
    ax, _, az, centre = area['tm']
    if area['type'] == 'Polygon':
        xs, zs = [p[0] for p in area['polygonPoint']], [p[2] for p in area['polygonPoint']]
        return min(xs), min(zs), max(xs), max(zs)
    if area['type'] == 'Cylinder':  # the axis length is the radius
        r = (ax[0] ** 2 + ax[2] ** 2) ** .5
        return centre[0] - r, centre[2] - r, centre[0] + r, centre[2] + r
    if area['type'] == 'Box':  # the axis length is the full side
        if min(abs(ax[0]), abs(ax[2])) > .03 * max(abs(ax[0]), abs(ax[2])):
            return None
        w, d = abs(ax[0]) + abs(az[0]), abs(ax[2]) + abs(az[2])
        return centre[0] - w / 2, centre[2] - d / 2, centre[0] + w / 2, centre[2] + d / 2
    return None


def overlap(a, b):
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0
    size = lambda r: (r[2] - r[0]) * (r[3] - r[1])
    return w * h / (size(a) + size(b) - w * h)


class Missions:
    def __init__(self, source):
        self.root = Path(source) / 'mis.vromfs.bin_u'
        self.files = {p.relative_to(self.root).as_posix().lower(): p for p in self.root.rglob('*.blkx')}
        self.cache, self.levels = {}, {}
        for key in sorted(self.files):
            if not re.search(r'missions/cta/(tanks|events/tanks|humans)/', key) or 'template' in key:
                continue
            data = self.load(key)
            info = data.get('mission_settings', {}).get('mission', {})
            level = Path(info.get('level', '')).stem
            # locName is "<mode>;<place>[;missions/winter]"
            place = ';'.join(info.get('locName', '').split(';')[1:])
            self.levels.setdefault(level, []).append(Mission(Path(key).stem, place, data))
        for missions in self.levels.values():
            for m in missions:
                m.areas = self.collect(m.areas, set())

    def load(self, key):
        if key not in self.cache:
            self.cache[key] = json.loads(self.files[key].read_text('utf8')) if key in self.files else {}
        return self.cache[key]

    def collect(self, data, seen):
        """Areas of a mission and of every template it imports; the importing file wins."""
        out = {k: v for k, v in data.get('areas', {}).items() if isinstance(v, dict) and 'tm' in v}
        records = data.get('imports', {}).get('import_record', [])
        for record in [records] if isinstance(records, dict) else records:
            key = record.get('file', '').lower().removesuffix('.blk') + '.blkx'
            if key not in seen and record.get('importAreas', True):
                seen.add(key)
                for name, area in self.collect(self.load(key), seen).items():
                    out.setdefault(name, area)
        return out

    def on(self, level):
        return self.levels.get(level, [])

    @staticmethod
    def areas(missions, bounds, strings, map_name):
        """Distinct play areas as (name, box). Boxes that nearly coincide are listed once.

        Only domination areas are listed, to keep the choice short; battle areas stand in where a map has none.
        """
        for mode in ('dom', 'bttl'):
            found = []  # (box, {Label})
            for m in missions:
                if m.stem.startswith('night_') or not re.search(rf'(^|_)(inf)?{mode}$', m.stem):
                    continue
                boxes = []
                for name, area in m.areas.items():
                    match = AREA.match(name)
                    if not (match and match[1] == mode or POLYGON.match(name) and area['type'] == 'Polygon'):
                        continue
                    b = box(area)
                    if b:
                        b = max(b[0], bounds[0]), max(b[1], bounds[1]), min(b[2], bounds[2]), min(b[3], bounds[3])
                        if not any(overlap(b, o) > .9 for o in boxes):
                            boxes.append(b)
                # Arcade is often smaller than the other difficulties; the files do not say which box realistic uses.
                boxes.sort(key=lambda b: (b[2] - b[0]) * (b[3] - b[1]))
                for i, b in enumerate(boxes):
                    label = Label(large=i > 0, second='_02_' in m.stem, place=m.place)
                    group = next((g for g in found if overlap(g[0], b) > .9), None)
                    if group:
                        group[1].add(label)
                    else:
                        found.append((b, {label}))
            if found:
                break
        found = [(min(labels), b) for b, labels in found if overlap(b, bounds) < .97]
        return [(label.text(mode, strings, map_name), b) for label, b in sorted(found)]
