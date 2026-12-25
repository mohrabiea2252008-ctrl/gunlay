"""Reads mission files with everything they import, and lists the places a battle uses.

A mission is mostly a list of imported templates. Triggers in those templates mark areas and units as spawns,
airfields or zones, often through string variables ("@t1_airfield_str"), so names are resolved against every value
any trigger of the same mission gives that variable. Actions whose name starts with "__" are switched off in the files.
"""
import json
import math
import re
from pathlib import Path

ROOT = 'mis.vromfs.bin_u'
TEAM = {'A': 1, 'B': 2}


def as_list(value):
    return value if isinstance(value, list) else [] if value is None else [value]


class Library:
    def __init__(self, source):
        self.root = Path(source) / ROOT
        self.paths = {p.relative_to(self.root).as_posix().lower(): p for p in self.root.rglob('*.blkx')}
        self.cache = {}

    def load(self, key):
        if key not in self.cache:
            data = json.loads(self.paths[key].read_text('utf8')) if key in self.paths else {}
            self.cache[key] = data if isinstance(data, dict) else {}
        return self.cache[key]

    def imports(self, key, part, seen=None):
        """This file and every template below it, skipping records that do not import `part`."""
        seen = set() if seen is None else seen
        if key in seen:
            return
        seen.add(key)
        data = self.load(key)
        yield data
        for record in as_list(data.get('imports', {}).get('import_record')):
            # Only what realistic battles load; World War mode adds its own records.
            if record.get(part, True) and record.get('difficulty', 'realistic') == 'realistic' and 'importByParameter' not in record:
                yield from self.imports(record['file'].lower().removesuffix('.blk') + '.blkx', part, seen)

    def mission(self, key):
        found = as_list(self.load(key).get('mission_settings', {}).get('mission'))
        return found[0] if found else {}

    def roots(self, folder):
        """Playable missions under a folder: they name a level and a title and no other mission imports them."""
        if not hasattr(self, 'imported'):
            self.imported = {r['file'].lower().removesuffix('.blk') + '.blkx' for k in self.paths
                             for r in as_list(self.load(k).get('imports', {}).get('import_record'))}
        for key in sorted(self.paths):
            if f'missions/cta/{folder}/' in key and key not in self.imported and 'template' not in key:
                info = self.mission(key)
                if info.get('level') and info.get('locName'):
                    yield key, Path(info['level']).stem, info


def point(tm):
    return round(tm[3][0], 1), round(tm[3][2], 1)


def heading(dx, dz):
    """Compass heading in degrees: 0 = north (+z), 90 = east (+x)."""
    return round(math.degrees(math.atan2(dx, dz))) % 360


class Battle:
    """Areas, units and switched-on actions of one mission."""

    def __init__(self, library, key):
        self.key, self.areas, self.units, self.actions, strings = key, {}, {}, [], {}
        for data in library.imports(key, 'importAreas'):
            for name, area in data.get('areas', {}).items():
                if isinstance(area, dict) and 'tm' in area:
                    self.areas.setdefault(name, area)
        for data in library.imports(key, 'importUnits'):
            for group in data.get('units', {}).values():
                for unit in as_list(group):
                    if isinstance(unit, dict) and 'tm' in unit:
                        self.units.setdefault(unit['name'], unit)
        for data in library.imports(key, 'importTriggers'):
            for name, value in data.get('variables', {}).items():
                strings.setdefault(name, set()).update(v for v in as_list(value) if isinstance(v, str))
            for trigger in data.get('triggers', {}).values():
                if not isinstance(trigger, dict):
                    continue
                for branch in ('actions', 'else_actions'):
                    for action, bodies in (trigger.get(branch) or {}).items():
                        for body in as_list(bodies):
                            if action.startswith('__') or not isinstance(body, dict):
                                continue
                            self.actions.append((action, body))
                            if action == 'varSetString' and not body.get('input_var'):
                                for var in as_list(body.get('var')):
                                    strings.setdefault(var, set()).add(body.get('value', ''))
        self.strings = strings

    def names(self, targets):
        """Names a target can stand for, squads opened up."""
        out, todo, seen = [], as_list(targets), set()
        while todo:
            name = todo.pop(0)
            if not isinstance(name, str) or name in seen:
                continue
            seen.add(name)
            if name.startswith('@'):
                todo += sorted(self.strings.get(name[1:], ()))
            elif name in self.units and 'squad_members' in self.units[name].get('props', {}):
                todo += as_list(self.units[name]['props']['squad_members'])
            elif name:
                out.append(name)
        return out

    def place(self, name):
        item = self.areas.get(name) or self.units.get(name)
        return point(item['tm']) if item else None

    def spawns(self):
        """(name, team, tags, is airfield) for every spawn a trigger creates and the files give a position for."""
        for action, body in self.actions:
            if action not in ('missionMarkAsRespawnPoint', 'missionCreateRespawnBasesByTemplate', 'moveRespawnBase'):
                continue
            for name in self.names(body.get('target')):
                if self.place(name):
                    yield name, TEAM.get(body.get('team')), body.get('tags') or {}, bool(body.get('isAirfield'))

    def captures(self):
        for action, body in self.actions:
            if action == 'missionMarkAsCaptureZone':
                for name in self.names(body.get('target')):
                    if name in self.areas:
                        yield name, body.get('army', 0)
