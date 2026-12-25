"""Capture zones, tank spawns and play area of each realistic-battle layout, read from the mission files.

Which areas a realistic battle uses is stated in templates/tank_templates/dom_template.blkx and bttl_template.blkx:
the areas and squads ending in "_realistic" when all of them exist, otherwise the ones ending in "_arcade".
The "_hardcore" set belongs to simulator battles.
"""
import re
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'maps'))
from missions import MODES, Missions, box, overlap  # noqa: E402

VARIANT = re.compile(r'^(night|aaa|ctf)_|_(inv|aslt)_')
INFANTRY = re.compile(r'(infdom|infcon)$')
MATCH = {'dom': 'Domination', 'bttl': 'Battle', 'conq': 'Conquest'}


def as_list(v):
    return v if isinstance(v, list) else [v]


def circle(area):
    """Centre and radius. A polygon or box becomes the circle of equal area."""
    tm = np.array(area['tm'], float)
    if area['type'] == 'Polygon' and area.get('polygonPoint'):
        p = np.array(area['polygonPoint'], float)[:, [0, 2]]
        x, z = p[:, 0], p[:, 1]
        cross = x * np.roll(z, -1) - np.roll(x, -1) * z
        size = cross.sum() / 2
        c = [((x + np.roll(x, -1)) * cross).sum() / (6 * size), ((z + np.roll(z, -1)) * cross).sum() / (6 * size)]
        return c, (abs(size) / np.pi) ** .5
    side = [np.hypot(tm[0][0], tm[0][2]), np.hypot(tm[2][0], tm[2][2])]
    if area['type'] == 'Box':
        return [tm[3][0], tm[3][2]], (side[0] * side[1] / np.pi) ** .5
    return [tm[3][0], tm[3][2]], side[0]


def squads(missions, data, seen):
    """name -> members, of a mission and every file it imports; the importing file wins."""
    out = {a['name']: as_list(a.get('props', {}).get('squad_members', []))
           for a in as_list((data.get('units') or {}).get('area_squad', []))}
    for record in as_list((data.get('imports') or {}).get('import_record', [])):
        key = record.get('file', '').lower().removesuffix('.blk') + '.blkx'
        if key not in seen and record.get('importUnits', True):
            seen.add(key)
            for name, members in squads(missions, missions.load(key), seen).items():
                out.setdefault(name, members)
    return out


def excluded(areas):
    """Boxes a tank may not enter: (centre, axis, axis), axes being full side vectors."""
    out = []
    for name, a in areas.items():
        if 'exclude' in name.lower() and a['type'] == 'Box':
            tm = np.array(a['tm'], float)[:, [0, 2]]
            out.append((tm[3], tm[0], tm[2]))
    return out


def holds(shape, p):
    c, a, b = shape
    d = np.array(p, float) - c
    return abs(d @ a) <= a @ a / 2 and abs(d @ b) <= b @ b / 2


def middle(areas, members):
    points = [areas[m]['tm'][3] for m in members if m in areas]
    return [float(np.mean([p[0] for p in points])), float(np.mean([p[2] for p in points]))] if points else None


def standard(areas, groups, mode):
    """Zones, spawns and battle area of a Domination or Battle mission."""
    if mode == 'dom':
        zone = {letter: f'dom_capture_area_0{i}' for i, letter in enumerate('ABC', 1)}
        spawn = 'dom_t{}_tank_spawn_0{}'
    else:
        zone = {letter: f'bttl_t{i}_capture_area' for i, letter in enumerate('AB', 1)}
        spawn = 'bttl_t{}_spawn_0{}'
    need = [z + '_realistic' for z in zone.values()]
    squad = [spawn.format(side, 1) + '_realistic' for side in (1, 2)]
    end = '_realistic' if all(n in areas for n in need) and all(s in groups for s in squad) else '_arcade'
    zones = [(letter, *circle(areas[z + end])) for letter, z in zone.items() if z + end in areas]
    spawns = [(side, middle(areas, groups[name])) for side in (1, 2) for i in (1, 2, 3)
              if (name := spawn.format(side, i) + end) in groups]
    area = next((areas[n] for n in (f'{mode}_battle_area{end}', f'{mode}_battle_area_arcade', 'bttl_battle_area_arcade')
                 if n in areas), None)
    return zones, spawns, area


def infantry(areas, groups):
    zones = []
    for name, a in sorted(areas.items()):
        if m := re.match(r'(\w+)_capture_zone$', name):
            zones.append((m[1].capitalize(), *circle(a)))
        elif m := re.match(r'sector_capzone_([a-z])$', name):
            zones.append((m[1].upper(), *circle(a)))
    spawns = [(int(m[1]), middle(areas, members)) for name, members in sorted(groups.items())
              if (m := re.match(r't([12])_(spawns_tanks_\d|group\d_tanks|tankspawn_group_\d+)$', name))]
    area = next((a for n, a in areas.items() if n.strip() in ('battle_area', 'battle_area_ground')), None)
    return zones, spawns, area


def layouts(missions, entry):
    """Distinct layouts of a map: dicts with name, zones, spawns, bounds, exclude. Domination first, Battle if none."""
    out = []
    found = [m for m in missions.on(entry['id']) if not VARIANT.search(m.stem)]
    for mode in ('dom', 'bttl', 'inf'):
        for m in found:
            if INFANTRY.search(m.stem) if mode != 'inf' else not INFANTRY.search(m.stem):
                continue
            if mode != 'inf' and not re.search(rf'(^|_){mode}$', m.stem):
                continue
            key = next(k for k in missions.files if k.endswith(f'/{m.stem}.blkx'.lower()))
            groups = squads(missions, missions.load(key), set())
            zones, spawns, area = infantry(m.areas, groups) if mode == 'inf' else standard(m.areas, groups, mode)
            unique = []
            for side, at in spawns:
                if at and all(s != side or np.hypot(at[0] - a[0], at[1] - a[1]) > 25 for s, a in unique):
                    unique.append((side, at))
            if len({s for s, _ in unique}) < 2:
                continue
            sw, ne = entry['sw'], entry['ne']
            b = (box(area) if area else None) or (*sw, *ne)
            b = max(b[0], sw[0]), max(b[1], sw[1]), min(b[2], ne[0]), min(b[3], ne[1])
            if any(len(o['zones']) == len(zones)
                   and all(np.hypot(p[1][0] - q[1][0], p[1][1] - q[1][1]) < 60 for p, q in zip(o['zones'], zones))
                   for o in out):
                continue
            name = next((a['name'] for a in entry.get('areas', []) if overlap((*a['sw'], *a['ne']), b) > .85), None)
            out.append({'name': name or MODES.get(mode, 'Infantry'), 'stem': m.stem, 'mode': mode, 'zones': zones,
                        'spawns': unique, 'bounds': b,
                        # A box with a zone or a spawn in it keeps something else out, not tanks (Ash River has one).
                        'exclude': [x for x in excluded(m.areas) if not any(holds(x, p) for p in [z[1] for z in zones] + [a for _, a in unique])]})
        if out:
            break
    for i, o in enumerate(out):  # a name must point at one layout
        if any(o['name'] == p['name'] for p in out[:i]):
            o['name'] = f"{MODES.get(o['mode'], 'Infantry')} {i + 1}"
    return versions(out)


def matches(missions, entry, lays):
    """Every match type a map is played with, on the version whose ground it uses: Domination with three zones, Battle with
    one zone for each team, Conquest with a single one. Gives each layout a list of dicts (name, mode, zones, spawns, bounds)."""
    for o in lays:
        o['modes'] = [{'name': MATCH.get(o['mode'], 'Infantry'), 'mode': o['mode'], 'zones': o['zones'], 'spawns': o['spawns'], 'bounds': o['bounds']}]
    sw, ne = entry['sw'], entry['ne']
    for m in sorted(missions.on(entry['id']), key=lambda m: m.stem):
        kind = re.search(r'(?:^|_)(bttl|conq\d)$', m.stem)
        if not kind or VARIANT.search(m.stem) or INFANTRY.search(m.stem):
            continue
        groups = squads(missions, missions.load(next(k for k in missions.files if k.endswith(f'/{m.stem}.blkx'.lower()))), set())
        if kind[1] == 'bttl':
            zones, spawns, area = standard(m.areas, groups, 'bttl')
            if len(zones) != 2:
                continue
        else:
            found = {end: a for n, a in m.areas.items() if (e := re.match(r'conq_capture_area_\d+(_realistic|_arcade)$', n)) and (end := e[1])}
            end = '_realistic' if '_realistic' in found and 'conq_t1_tank_spawn_01_realistic' in groups else '_arcade'
            if end not in found:
                continue
            zones = [('A', *circle(found[end]))]
            spawns = [(side, middle(m.areas, groups[n])) for side in (1, 2) for i in (1, 2, 3) if (n := f'conq_t{side}_tank_spawn_0{i}{end}') in groups]
            area = m.areas.get(f'conq_battle_area{end}') or m.areas.get('conq_battle_area_arcade')
        unique = []
        for side, at in spawns:
            if at and all(s != side or np.hypot(at[0] - a[0], at[1] - a[1]) > 25 for s, a in unique):
                unique.append((side, at))
        if len({s for s, _ in unique}) < 2:
            continue
        b = (box(area) if area else None) or None
        if b:
            b = max(b[0], sw[0]), max(b[1], sw[1]), min(b[2], ne[0]), min(b[3], ne[1])
        number = lambda stem: re.search(r'_(\d\d)_', stem)[1] if re.search(r'_(\d\d)_', stem) else ''
        home = max(lays, key=lambda o: (round(overlap(b, o['bounds']), 1) if b else 0, number(o['stem']) == number(m.stem)))
        mode = 'bttl' if kind[1] == 'bttl' else 'conq'
        same = lambda p: len(p['zones']) == len(zones) and all(np.hypot(x[1][0] - y[1][0], x[1][1] - y[1][1]) < 40 for x, y in zip(p['zones'], zones))
        if any(same(p) for p in home['modes']):
            continue
        home['modes'].append({'name': MATCH[mode], 'mode': mode, 'zones': zones, 'spawns': unique, 'bounds': b or home['bounds'], 'stem': m.stem})
    for o in lays:
        o['modes'].sort(key=lambda p: ('dom', 'bttl', 'conq').index(p['mode']) if p['mode'] in ('dom', 'bttl', 'conq') else 0)
        for mode in ('bttl', 'conq'):
            same = [p for p in o['modes'] if p['mode'] == mode]
            for i, p in enumerate(same, 1):
                p['name'] = MATCH[mode] + (f' {i}' if len(same) > 1 else '')
    return lays


def extra(o):
    """The matches of a version with other caps than its own, in the order layouts.json lists them."""
    return [p for p in o.get('modes', []) if p['mode'] in ('bttl', 'conq') and p['zones'] is not o['zones']]


def moved(o, p, room=150):
    """Whether a team starts somewhere else in this match than in the main one."""
    return any(all(t != s or np.hypot(a[0] - b[0], a[1] - b[1]) > room for t, b in o['spawns']) for s, a in p['spawns'])


def versions(lays):
    """Gives every layout of a map a key: big and small, numbered where two have the same size. None if there is one."""
    size = [(o['bounds'][2] - o['bounds'][0]) * (o['bounds'][3] - o['bounds'][1]) for o in lays]
    if len(lays) < 2:
        for o in lays:
            o['key'] = None
        return lays
    if max(size) < min(size) * 1.15:
        words = ['version'] * len(lays)
    else:
        words = ['big' if s * 1.15 > max(size) else 'small' for s in size]
    for i, o in enumerate(lays):
        n = words[:i + 1].count(words[i])
        o['key'] = f'{words[i]}-{n}' if words.count(words[i]) > 1 else words[i]
    return lays
