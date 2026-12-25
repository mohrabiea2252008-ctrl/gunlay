"""Turns one battle into the airfields, bases, zones and spawns of a WideMap entry. Metres, rounded to whole ones."""
import json
import re
from pathlib import Path

from battles import heading, point

AIRFIELD = re.compile(r'^t([12])_(?!ai_).*airfield', re.I)
# Enduring Confrontation names its fields differently and lists three runway types for each place.
EC_AIRFIELD = re.compile(r'^(?:ft_)?t([12])_(?!ai_).*airfield', re.I)
# Airfields for AI aircraft only, and the scenery around a field.
NOT_FIELD = re.compile(r'_ai_|defen[cs]e|aaa|target|decor|lcvp|sam_|radar', re.I)
BASE = re.compile(r'^(?:bdt_)?t([12])_(?:bomb_zone|bomb_area|bombing_area)(?:_(?:small|low|mid|high|top))?_?\d+$')
AIR_SPAWN = re.compile(r'^t([12])_(?!ai_|lookup|helicopter|heli|ship|boat|airfield|respawn).*(?:spawn|spawns)(?:_[a-z]+)?_?\d*$')
AIR_WORDS = re.compile(r'fighter|bomber|assault|interceptor|air_spawn', re.I)
SHIP_SPAWN = re.compile(r'^(?:ndom_|nbttl_|ntdm_|nconq_)?t([12])_(?!ai_|big_fleet|rearm).*(?:ship|boat|destroyer|cruiser|battleship|resp\d+).*', re.I)
NOT_SHIP = re.compile(r'icon|briefing|rearm|block|carrier|fleet|submarine|_sub_?\d*$|air|point|target|wp|lcvp|move|convoy|cargo', re.I)
CAPTURE = re.compile(r'^(?:ndom_|nbttl_|nconq_|ntdm_)?(?:t([12])_)?capture_(?:area|zone|point)(?:_t[12])?_?0?(\d*)$')


def radius(area):
    ax, _, az, _ = area['tm']
    lx, lz = (ax[0] ** 2 + ax[2] ** 2) ** .5, (az[0] ** 2 + az[2] ** 2) ** .5
    return round((lx + lz) / (4 if area.get('type') == 'Box' else 2))


class Runways:
    """Runway ends of the game's ready-made airfields, in the coordinates of each airfield object."""

    def __init__(self, source):
        folder = Path(source) / 'aces.vromfs.bin_u/gamedata/objectgroups'
        self.ends = {}
        for path in folder.glob('dynaf_*.blkx'):
            strip = json.loads(path.read_text('utf8')).get('airfield')
            strip = strip[0] if isinstance(strip, list) else strip
            if strip and 'start' in strip:
                self.ends[path.stem.lower()] = strip['start'], strip['end']

    def world(self, unit):
        ends = self.ends.get(unit['unit_class'].lower())
        if not ends:
            return None
        ax, _, az, origin = unit['tm']
        return [(origin[0] + p[0] * ax[0] + p[2] * az[0], origin[2] + p[0] * ax[2] + p[2] * az[2]) for p in ends]


def whole(p):
    return [round(p[0]), round(p[1])]


def spread(items, gap):
    """Keep the first of any items of one side that lie closer together than `gap` metres."""
    kept = []
    for item in items:
        if not any(k['side'] == item['side'] and near(k['at'], item['at'], gap) for k in kept):
            kept.append(item)
    return kept


def near(a, b, gap):
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 < gap ** 2


def airfields(battle, runways, gap=1500, frontline=False):
    found, pattern = [], EC_AIRFIELD if frontline else AIRFIELD
    for name, unit in battle.units.items():
        cls, side = unit.get('unit_class') or '', unit.get('props', {}).get('army')
        match = pattern.match(name)
        if re.match('dynaf_', cls, re.I) and match and not NOT_FIELD.search(name):
            ends = runways.world(unit)
            if ends:
                (x0, z0), (x1, z1) = ends
                found.append({'side': int(match[1]), 'at': whole(((x0 + x1) / 2, (z0 + z1) / 2)), 'heading': heading(x1 - x0, z1 - z0)})
        elif 'aircraftcarrier' in cls.lower() and side in (1, 2) and re.search(r'^t[12]_', name):
            tm = unit['tm']
            found.append({'side': side, 'at': whole(point(tm)), 'heading': heading(tm[0][0], tm[0][2]), 'kind': 'carrier'})
        elif re.match('dynhelipad', cls, re.I) and re.match(r't[12]_', name):
            found.append({'side': int(name[1]), 'at': whole(point(unit['tm'])), 'kind': 'helipad'})
    for action, body in battle.actions:
        if action == 'addAirfield' and body.get('army') in (1, 2):
            for start, end in zip(battle.names(body.get('runwayStart')), battle.names(body.get('runwayEnd'))):
                a, b = battle.place(start), battle.place(end)
                if a and b and not NOT_FIELD.search(start):
                    found.append({'side': body['army'], 'at': whole(((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)),
                                  'heading': heading(b[0] - a[0], b[1] - a[1])})
    # Runways, then carriers, then helipads.
    order = {None: 0, 'carrier': 1, 'helipad': 2}
    found.sort(key=lambda f: order[f.get('kind')])
    out = []
    for kind in order:
        out += spread([f for f in found if f.get('kind') == kind], gap if kind != 'helipad' else 300)
    return out


def bases(battle, gap=1200):
    found = []
    for name, area in battle.areas.items():
        match = BASE.match(name)
        if match:
            found.append({'side': int(match[1]), 'at': whole(point(area['tm']))})
    return spread(found, gap)


def average(items, gap):
    """One marker for each group of spawns of a side that lie within `gap` metres of the group's first."""
    groups = []
    for side, at in items:
        group = next((g for g in groups if g[0] == side and near(g[1][0], at, gap)), None)
        group[1].append(at) if group else groups.append((side, [at]))
    return [{'side': s, 'at': whole((sum(p[0] for p in g) / len(g), sum(p[1] for p in g) / len(g)))} for s, g in groups]


def air_spawns(battle, fields=(), gap=6000):
    """Air spawns of each side. One on an enemy airfield is left out: spain_bfd has two areas named for the wrong side."""
    found = [(int(m[1]), point(a['tm'])) for n, a in battle.areas.items()
             if (m := AIR_SPAWN.match(n)) and AIR_WORDS.search(n)]
    found = [(s, at) for s, at in found if not any(f['side'] != s and near(f['at'], at, 3000) for f in fields)]
    return average(found, gap)


def ship_spawns(battle, gap=1500):
    found = [(int(m[1]), point(a['tm'])) for n, a in battle.areas.items()
             if (m := SHIP_SPAWN.match(n)) and 'spawn' in n and not NOT_SHIP.search(n)]
    return average(found, gap)


def captures(battle):
    """Zones a trigger turns into capture zones, or else those with the fixed names that templates build at run time."""
    names = {n for n, _ in battle.captures()} or {n for n in battle.areas if CAPTURE.match(n)}
    out = []
    for name in sorted(names):
        area, match = battle.areas[name], CAPTURE.match(name)
        zone = {'at': whole(point(area['tm'])), 'r': radius(area)}
        if match and match[2]:
            zone['name'] = chr(64 + int(match[2]))
        if zone['r'] > 20 and not any(near(z['at'], zone['at'], 200) for z in out):
            out.append(zone)
    return out
