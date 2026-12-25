"""Find firing positions on every tank map from the shape of the ground: public/data/spots/terrain.json and zones.json.

  python scripts/spots/terrain.py <datamine folder> <War Thunder folder> [--only id ...] [--sheet dir]

<datamine folder>  holds mis.vromfs.bin_u and aces.vromfs.bin_u/levels as in the datamine repository
<War Thunder folder>  holds levels/*.bin, read only for the navigation mesh AI tanks drive on

Everything is computed; no spot comes from a player. For each layout and side, each cell of about 8 m a tank can stand
on (under 20 degrees, dry, off drawn obstacles) and reach from its own spawn is rated by
  view      share of a capture zone, or of the enemy's way to it, that a gun 2 m up sees
  cover     how much of the tank the ground in front hides from what it looks onto
  secrecy   whether the enemy spawn sees it, and how much of the enemy half does
  retreat   how far back the ground hides the whole tank, and how much of the way home is hidden
The heights hold bare ground. Buildings, woods and rocks that the map image draws count as 8 m high when they block a
view, never as cover. What the image does not draw stays unknown, so every map gets a trust value from 0 to 1.
"""
import argparse
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ground import Built  # noqa: E402
from layout import Missions, layouts  # noqa: E402

GUN, HULL, TOP = 2., 1.3, 2.7  # metres above ground: gun, top of the hull, top of the turret
STAND, DRIVE = 20, 28  # degrees of slope
DEPRESSION = 8  # degrees the gun may have to point below the hull; many tanks manage no more
REACH = 1600  # metres
PRECISION = 15
# Trust judged by eye from the map images, where the drawn share alone misleads: what the images do not draw, what the
# obstacle filter misses, or rocks it catches well.
JUDGED = {
    # streets and factory halls
    'avg_rheinland': .1, 'avg_rheinland_snow': .1, 'hvg_al_massa': .1, 'hvg_granitograd': .1, 'hvg_africa_large': .2,
    'avg_sweden': .1, 'avg_breslau': .15, 'avg_container_port': .15, 'avg_israel': .15, 'avg_abandoned_factory': .2,
    'avg_port_novorossiysk': .2, 'avg_stalingrad_factory': .3, 'avg_berlin': .3, 'avg_northern_valley': .3,
    'avg_abandoned_town': .35,
    # a town in the middle with open ground around it
    'avg_aral_sea': .4, 'avg_western_europe': .4, 'avg_alaska_town': .45, 'avg_nuclear_incident': .45,
    'avg_lazzaro_italy_new_city': .4, 'avg_netherlands': .4, 'avg_soviet_range': .4, 'avg_soviet_suburban': .5,
    'avg_soviet_suburban_snow': .5, 'avg_iberian_castle': .45, 'avg_european_fortress': .5, 'avg_eastern_europe': .5,
    'avg_american_valley': .6,
    # woods or rock formations that the image shows only in part
    'avg_karelia_forest_a': .4, 'avg_guadalcanal': .45, 'avg_vietnam_hills': .5, 'avg_hurtgen': .5, 'avg_ireland': .5,
    'avg_greece': .5, 'avg_finland': .5, 'avg_krymsk': .5, 'avg_vlaanderen': .55, 'avg_maginot_rework': .55,
    'avg_syria': .6, 'avg_normandy': .6, 'avg_northern_india': .5, 'avg_arctic': .6, 'avg_egypt_sinai': .6,
    'avg_tunisia_desert': .6, 'avg_korea_lake': .6, 'hvg_eastern_europe': .5,
    'avg_falklands': .75, 'avg_snow_alps': .5, 'avg_red_desert': .6, 'avg_sector_montmedy': .65, 'avg_sector_montmedy_snow': .65,
}
# Infantry maps of a kilometre across, all streets: bare ground says nothing there.
CITY = {'hvg_al_massa', 'hvg_granitograd', 'hvg_africa_large'}
# Least quality of a spot, and what brings the kinds onto one scale.
BAR = 1.55
LIFT = {'hull-down': 0, 'overwatch': .6, 'ambush': .9, 'flank': 1.2, 'spawn-watch': .4, 'brawl': -.1}
REPEAT = .12  # taken off for each spot of the same kind already chosen
NO_USE = .25  # trust below which a map gets no spots at all
COMPASS = ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east']


class Field:
    """Cells of one layout."""

    def __init__(self, g, layout):
        self.g, self.layout = g, layout
        x0, z0, x1, z1 = layout['bounds']
        self.cell = float(np.clip(g.spacing, 5, 8))
        self.nx, self.nz = int((x1 - x0) / self.cell), int((z1 - z0) / self.cell)
        gx, gz = np.meshgrid(x0 + (np.arange(self.nx) + .5) * self.cell, z0 + (np.arange(self.nz) + .5) * self.cell)
        self.x, self.z = gx.ravel(), gz.ravel()
        self.y = g.at(self.x, self.z)
        self.slope = g.slope(self.x, self.z)
        self.drawn = g.drawn(self.x, self.z)
        road = g.on_road(self.x, self.z)
        self.out = np.zeros(self.x.size, bool)
        for c, a, b in layout['exclude']:
            d = np.stack([self.x - c[0], self.z - c[1]], 1)
            self.out |= (np.abs(d @ a) <= a @ a / 2) & (np.abs(d @ b) <= b @ b / 2)
        depth = g.water - self.y if g.water is not None else np.full(self.x.size, -9.)
        self.drive = ((self.slope < DRIVE) & (depth < .8) | road) & ~self.out
        near = ndimage.binary_dilation(self.drawn.reshape(self.nz, self.nx), iterations=1).ravel() & ~road
        house = ndimage.binary_dilation((g.houses(self.x, self.z) > 1).reshape(self.nz, self.nx)).ravel() if hasattr(g, 'houses') else near
        self.stand = (self.slope < STAND) & (depth < -.3) & ~self.out & ~near & ~house
        # Seconds are not claimed: the cost only makes roads attractive, and buildings and slopes unattractive.
        # Ground far from any lane the AI drives, or on the edge of the play area, is less sure to be usable.
        far = ndimage.distance_transform_edt(~road.reshape(self.nz, self.nx)).ravel() * self.cell if road.any() else 0
        self.remote = np.clip((far - 120) / 200, 0, 1) if g.polygons else np.zeros(self.x.size)
        inside = g.houses(self.x, self.z) > 1
        self.corner = ndimage.distance_transform_edt(~inside.reshape(self.nz, self.nx)).ravel() * self.cell if inside.any() else np.full(self.x.size, 999.)
        c = np.array([z[1] for z in layout['zones']]) if layout['zones'] else np.zeros((1, 2))
        close = np.min([np.hypot(self.x - a[0], self.z - a[1]) for a in c], 0) < 350
        self.built = float(inside[close].mean()) if close.any() else 0.
        self.town = self.built > .09  # streets decide what can be seen
        edge = np.minimum.reduce([self.x - x0, x1 - self.x, self.z - z0, z1 - self.z])
        self.stand &= edge > 30
        self.cost = np.where(road, .6, 1.) * (1 + (self.slope / 15) ** 2) * np.where(self.drawn, 6, 1)
        self.graph = self._graph()

    def _graph(self):
        n, idx = self.x.size, np.arange(self.x.size).reshape(self.nz, self.nx)
        rows, cols, w = [], [], []
        for dj, di in ((0, 1), (1, 0), (1, 1), (1, -1)):
            a = idx[:self.nz - dj, max(0, -di):self.nx - max(0, di)].ravel()
            b = idx[dj:, max(0, di):self.nx + min(0, di)].ravel()
            ok = self.drive[a] & self.drive[b]
            a, b = a[ok], b[ok]
            rows.append(a), cols.append(b), w.append((self.cost[a] + self.cost[b]) / 2 * self.cell * np.hypot(dj, di))
        return coo_matrix((np.concatenate(w), (np.concatenate(rows), np.concatenate(cols))), (n, n)).tocsr()

    def nearest(self, at, mask):
        d = np.hypot(self.x - at[0], self.z - at[1])
        d[~mask] = np.inf
        return int(np.argmin(d))

    def path(self, before, end):
        out = [end]
        while before[out[-1]] >= 0:
            out.append(before[out[-1]])
        return np.array(out[::-1])

    def sees(self, eye, height, obstacles):
        return self.g.seen_from(eye, height, self.x, self.z, REACH, obstacles)


def zone_points(field, at, r):
    pts = [at] + [[at[0] + r * k * np.cos(t), at[1] + r * k * np.sin(t)]
                  for k in (.5, .9) for t in np.arange(6) * np.pi / 3 + k]
    p = np.array(pts, float)
    clear = ~field.g.drawn(p[:, 0], p[:, 1])
    return p[clear] if clear.sum() >= 4 else p


def thin(points, step):
    """Points along a path about `step` metres apart, with the distance along it."""
    d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(points, axis=0).T))])
    keep = np.unique(np.searchsorted(d, np.arange(0, d[-1], step)))
    return points[keep], d[keep]


def smooth(field, a):
    """Mean over the neighbouring cells, so that a spot does not hang on one lucky cell."""
    return ndimage.uniform_filter(a.reshape(field.nz, field.nx).astype(np.float32), 3, mode='nearest').ravel()


class Side:
    """What one side needs to know: its own way out and everything the enemy does."""

    def __init__(self, field, side):
        lay = field.layout
        self.side = side
        self.own = [a for s, a in lay['spawns'] if s == side]
        self.enemy = [a for s, a in lay['spawns'] if s != side]
        own = [field.nearest(a, field.drive) for a in self.own]
        foe = [field.nearest(a, field.drive) for a in self.enemy]
        self.dist, self.before, _ = dijkstra(field.graph, False, own, return_predecessors=True, min_only=True)
        self.foe_dist = dijkstra(field.graph, False, foe, min_only=True)
        self.routes = []  # (zone index, points, metres from the spawn)
        for k, start in enumerate(foe):
            dist, before = dijkstra(field.graph, False, start, return_predecessors=True)
            for zi, (_, at, r) in enumerate(lay['zones']):
                end = field.nearest(at, field.drive)
                if not np.isfinite(dist[end]):
                    continue
                way = field.path(before, end)
                pts, along = thin(np.stack([field.x[way], field.z[way]], 1), 45)
                self.routes.append((zi, k, pts, along))


def analyse(field, side):
    g, lay = field.g, field.layout
    s = Side(field, side)
    # Every place looked at once: (points, seen height with obstacles, over bare ground)
    store = {}

    def look(p, height=GUN):
        key = (round(p[0]), round(p[1]), height)
        if key not in store:
            store[key] = field.sees(p, height, True), field.sees(p, height, False)
        return store[key]

    def group(points, height=GUN):
        got = [look(p, height) for p in points]
        return np.stack([a for a, _ in got]), np.stack([b for _, b in got])

    spawn_pts = [[a[0] + dx, a[1] + dz] for a in s.enemy for dx, dz in ((0, 0), (30, 0), (-30, 0), (0, 30), (0, -30))]
    from_spawn, _ = group(spawn_pts)
    s.spawn_hidden = (from_spawn >= TOP).mean(0)
    s.spawn_sees = (from_spawn < TOP).any(0)
    # A spread of places in the enemy half.
    rng = np.random.default_rng(7)
    half = np.flatnonzero(field.stand & (s.foe_dist < s.dist) & np.isfinite(s.foe_dist))
    picks = rng.choice(half, min(40, half.size), replace=False) if half.size else []
    _, foe_half = group([[field.x[i], field.z[i]] for i in picks]) if len(picks) else (None, np.full((1, field.x.size), np.inf))
    s.exposure = (foe_half < TOP).mean(0)

    reach = field.stand & np.isfinite(s.dist)
    lead = s.dist < .95 * s.foe_dist
    from_own = np.min([np.hypot(field.x - a[0], field.z - a[1]) for a in s.own], 0)
    from_foe = np.min([np.hypot(field.x - a[0], field.z - a[1]) for a in s.enemy], 0)
    spots = []

    def add(kind, mask, score, target, what):
        """Best few cells of a kind, checked exactly afterwards."""
        m = mask & reach & (from_own > 90) & (from_foe > 200)
        idx = np.flatnonzero(m)
        idx = idx[np.argsort(-score[idx])][:4000]
        taken = []
        for i in idx:
            if all(np.hypot(field.x[i] - field.x[j], field.z[i] - field.z[j]) > 90 for j in taken):
                taken.append(i)
                spots.append({'kind': kind, 'i': int(i), 'score': float(score[i]), 'target': target, **what})
                if len(taken) == 9:
                    break

    def cover(ground, seen):
        """Share of the points in view that see no hull, and the weight of it."""
        n = np.maximum(seen.sum(0), 1)
        return ((ground >= HULL) & seen).sum(0) / n

    def retreat(ground):
        """Metres to the nearest cell where the ground hides the whole tank from nine tenths of the points."""
        hid = ((ground >= TOP).mean(0) >= .9) & field.drive
        if not hid.any():
            return np.full(field.x.size, np.inf)
        return ndimage.distance_transform_edt(~hid.reshape(field.nz, field.nx)).ravel() * field.cell

    calm = .5 * s.spawn_hidden - 1.2 * s.exposure
    for zi, (name, at, r) in enumerate(lay['zones']):
        pts = zone_points(field, at, r)
        drawn, bare = group(pts)
        seen = drawn <= GUN
        view = smooth(field, seen.mean(0))
        cov = cover(bare, seen)
        cov_s = smooth(field, cov)
        back = retreat(drawn)
        d = np.hypot(field.x - at[0], field.z - at[1])
        up = field.y - float(g.at(*np.array(at)[:, None])[0])
        near = np.clip(1 - back / 60, 0, 1)
        far = np.clip((d - 250) / 600, 0, 1)
        what = {'zone': name, 'points': pts, 'at': at, 'r': r}
        same = s.dist < 1.05 * s.foe_dist
        add('hull-down', same & (view >= .4) & (seen.mean(0) >= .45) & (cov >= .7) & (cov_s >= .4) & (d > r + 130) & (d < 1300),
            view + cov + .5 * near + calm + .3 * far, at, what)
        add('overwatch', same & (view >= .55) & (d > 380) & (d < 1500) & (up > -3) & (back <= 60),
            1.2 * view + .4 * cov + .6 * near + calm + .5 * far + np.clip(up / 40, 0, .5), at, what)
        add('brawl', (s.dist < 1.0 * s.foe_dist) & (view >= .5) & (d > r + 20) & (d < r + 140) & (cov_s >= .3) & (cov >= .5) & (back <= 40),
            view + 1.2 * cov + near + calm, at, what)
        if field.town:
            # A street shows a slice of the zone, and the house beside you is the cover.
            wall = (field.corner > 5) & (field.corner < 18)
            add('brawl', (s.dist < 1.05 * s.foe_dist) & (view >= .12) & wall & (d > r) & (d < r + 230) & (back <= 30),
                2 * view + 1.3 * near + calm + .8, at, {**what, 'street': True})
            add('overwatch', same & (view >= .12) & wall & (d >= r + 230) & (d < 1300) & (back <= 35),
                2 * view + near + calm + .5 * far + .6, at, {**what, 'street': True})

    # The enemy's way to each zone, once per zone and spawn.
    for zi, k, pts, along in s.routes:
        name, at, r = lay['zones'][zi]
        far_out = (along > 120) & (np.hypot(pts[:, 0] - at[0], pts[:, 1] - at[1]) > r)
        if far_out.sum() < 5:
            continue
        way, way_m = pts[far_out], along[far_out]
        drawn, bare = group(way)
        head = np.gradient(way, axis=0)
        head /= np.maximum(np.hypot(*head.T), 1e-6)[:, None]
        dx, dz = way[:, 0, None] - field.x, way[:, 1, None] - field.z
        d = np.hypot(dx, dz)
        # Sine of the angle between the line of fire and the enemy's direction: 1 is a clean side shot.
        side_on = np.abs(dx * head[:, 1, None] - dz * head[:, 0, None]) / np.maximum(d, 1)
        seen = drawn <= GUN
        back = retreat(drawn)
        near = np.clip(1 - back / 60, 0, 1)
        what = {'zone': name, 'points': way, 'at': at, 'r': r, 'spawn': s.enemy[k]}

        close = seen & (d < 380) & (d > 60)
        run = close.sum(0)
        cov = cover(bare, close)
        add('ambush', (s.dist < 1.1 * s.foe_dist) & (run >= 3) & (smooth(field, run) >= 2.3) & ~s.spawn_sees & (s.exposure <= (.2 if field.town else .1)) & (back <= 45),
            np.minimum(run, 7) / 7 + .5 * cov + near + (.5 if field.town else 0) + .4 * np.where(run, (side_on * close).sum(0) / np.maximum(run, 1), 0) - 3 * s.exposure,
            None, what)

        flankable = seen & (d < 900) & (d > 150) & (side_on > .75)
        run = flankable.sum(0)
        cov = cover(bare, flankable)
        add('flank', (s.dist < 1.15 * s.foe_dist) & (run >= 4) & (smooth(field, run) >= 3) & (run >= .3 * len(way)) & ~s.spawn_sees & (back <= 60)
            & (s.exposure <= .3), run / len(way) + .7 * cov + .7 * near + calm, None, what)

        door = (way_m < 520)
        if door.sum() >= 4:
            out = drawn[door] <= GUN
            cov = cover(bare[door], out)
            dd = np.hypot(field.x - s.enemy[k][0], field.z - s.enemy[k][1])
            add('spawn-watch', (s.dist < 1.1 * s.foe_dist) & (smooth(field, out.mean(0)) >= .45) & (dd > 350) & (dd < 1300) & (back <= 60)
                & (cov >= .4), 1.2 * out.mean(0) + cov + .7 * near - .8 * s.exposure, None,
                {**what, 'points': way[door]})
    return s, spots


def exact(field, s, c):
    """Measures one candidate again along exact lines over bare ground. None when it does not hold."""
    g, i = field.g, c['i']
    spot = np.array([field.x[i], field.z[i]])
    pts = np.array(c['points'], float)
    d = np.hypot(*(pts - spot).T)
    high = np.array([field.sees_one(p, i) for p in pts])  # with drawn obstacles
    rays = [g.ray(p, spot, GUN) for p in pts]
    bare = np.array([r[0] for r in rays])
    see = (high <= GUN) & (bare <= GUN) & (d < REACH)
    if c['kind'] == 'ambush':
        see &= d < 380
    if c['kind'] == 'flank':
        see &= (d > 150) & (d < 900)
    need = {'ambush': 3, 'flank': 4}.get(c['kind'], (.14 if c.get('street') else .45) * len(pts))
    if see.sum() < need:
        return None
    crest = [r[1] for r, ok in zip(rays, see) if ok and r[1] is not None and r[0] >= HULL]
    out = {'view': float(see.mean()), 'range': float(np.median(d[see])), 'hides': float(np.median(bare[see])),
           'covered': float((bare[see] >= HULL).mean()), 'crest': float(np.median(crest)) if crest else None}
    looks = pts[see]
    middle = looks[np.argmin(np.hypot(*(looks - looks.mean(0)).T))]
    out['looks'] = c['at'] if c['kind'] in ('hull-down', 'overwatch', 'brawl') else middle.tolist()
    # Gun depression: line of fire against the lie of the hull when it faces the target.
    aim = np.array(out['looks']) - spot
    span = np.hypot(*aim)
    aim /= span
    ahead, behind = (float(g.at(*(spot + aim * k)[:, None])[0]) for k in (3.5, -3.5))
    pitch = np.degrees(np.arctan2(ahead - behind, 7))
    drop = float(g.at(*np.array(out['looks'])[:, None])[0]) - float(field.y[i])
    out['depression'] = float(pitch - np.degrees(np.arctan2(drop, span)))
    out['above'] = -drop
    if out['depression'] > DEPRESSION:
        return None
    if c['kind'] in ('hull-down', 'brawl') and not c.get('street') and (out['covered'] < .6 or out['crest'] is None or out['crest'] > 60):
        return None
    # Straight back, away from the target, until the ground hides the whole tank.
    out['back'] = None
    for k in np.arange(8, 81, 4):
        for turn in (0, .5, -.5):
            a = np.arctan2(-aim[1], -aim[0]) + turn
            p = spot + k * np.array([np.cos(a), np.sin(a)])
            j = field.nearest(p, np.ones(field.x.size, bool))
            if not field.drive[j]:
                continue
            if np.mean([g.ray(q, p, GUN, True)[0] >= TOP for q in looks]) >= .9:
                out['back'] = float(k)
                break
        if out['back']:
            break
    if out['back'] is None:
        return None
    hidden = [g.ray(a, spot, GUN, True)[0] >= TOP or np.hypot(*(np.array(a) - spot)) > REACH for a in s.enemy]
    out['spawn_hidden'] = bool(all(hidden)) and s.spawn_hidden[i] >= .8
    if c['kind'] == 'ambush' and not out['spawn_hidden']:
        return None
    way = field.path(s.before, i)
    way = way[-int(400 / field.cell):]
    out['home'] = float((s.spawn_hidden[way] > .5).mean())
    out['exposure'] = float(s.exposure[i])
    out['spot'] = spot
    out['quality'] = (c['score'] + .8 * min(out['covered'], 1) + .3 * out['home'] - out['back'] / 100
                      - max(0, out['depression'] - 5) / 5 - 1.5 * float(field.remote[i]))
    return {**c, **out}


def tens(v):
    return int(round(v / 10) * 10)


def metres(v):
    return f'{v:.1f}'.rstrip('0').rstrip('.')


def write(entry, layout, several, side, c):
    """The note: one sentence with what it looks onto, how far, and why it works. Numbers only from the check."""
    zone, kind = c['zone'], c['kind']
    dx, dz = c['spot'] - np.array(c['at'])
    way = COMPASS[int(round(np.degrees(np.arctan2(dz, dx)) / 45)) % 8]
    rng, share, back = tens(c['range']), tens(c['view'] * 100), int(c['back'])
    seen = f'all of {zone}' if share >= 100 else f'about {share}% of {zone}'
    if kind == 'hull-down':
        title, note = f'Hull-down {way} of {zone}', f"you see {seen} from {rng} m. The ground hides the lowest {metres(c['hides'])} m of your tank."
    elif kind == 'brawl':
        title, note = f"{'Street corner' if c.get('street') else 'Close cover'} {way} of {zone}", f'you see {seen} from {rng} m.'
    elif kind == 'overwatch':
        high = c['above'] >= 4
        title = f'Overwatch {way} of {zone}' if high else f'Sniping lane {way} of {zone}'
        note = f"you see {seen} from {rng} m" + (f", {round(c['above'])} m above it." if high else '.')
    elif kind == 'ambush':
        title, note = f'Ambush {way} of {zone}', f'you catch tanks on their likely way to {zone} at about {rng} m. The enemy spawn cannot see you.'
    elif kind == 'flank':
        title, note = f'Side shots {way} of {zone}', f'you see the sides of tanks on their likely way to {zone} from about {rng} m.'
    else:
        title = f"Watch on the {'red' if side == 1 else 'blue'} spawn"
        note = f'you cover the likely way out of the enemy spawn towards {zone} from about {rng} m.'
    note = f"In {layout['name']}, {note}" if several else f'{note[0].upper()}{note[1:]}'
    return {'map': entry['id'], 'at': [round(float(v), 1) for v in c['spot']], 'precision': PRECISION, 'kind': kind,
            'title': title, 'note': note, 'looks': [round(float(v), 1) for v in c['looks']], 'side': side,
            'origin': 'terrain'}


def trust(entry, fields):
    """How much of what matters the data can know: falls with drawn obstacles around the zones, unless judged by eye."""
    share = []
    for f in fields:
        c = np.array([z[1] for z in f.layout['zones']])
        d = np.min([np.hypot(f.x - a[0], f.z - a[1]) for a in c], 0)
        share.append(f.drawn[d < 300].mean())
    built = float(np.mean(share))
    return max(JUDGED.get(entry['id'], round(float(np.clip(1 - 4 * built, .1, .9)), 2)), .1 if entry['id'] in CITY else .55), built


def choose(entry, lays, found, level):
    """Greedy: best first, spread over layouts, sides and kinds, never close together."""
    if level < NO_USE:
        return []
    room = {1: 26, 2: 14, 3: 10}.get(len(lays), 8)
    bar = BAR + (1 - level) * .3
    picked = []
    for li, lay in enumerate(lays):
        here = []
        left = [c for c in found if c['layout'] == li]
        while left and len(here) < room:
            def value(c):
                same = [p for p in here if p['kind'] == c['kind']]
                return c['quality'] + LIFT[c['kind']] - REPEAT * len(same)
            left = [c for c in left
                    if value(c) >= bar
                    and sum(p['side'] == c['side'] for p in here) < (room + 1) // 2
                    and sum(p['kind'] == c['kind'] and p['side'] == c['side'] for p in here) < 4
                    and sum(p['zone'] == c['zone'] and p['side'] == c['side'] for p in here) < 7
                    and sum(p['kind'] == c['kind'] and p['side'] == c['side'] and p['zone'] == c['zone'] for p in here) < 2
                    and all(np.hypot(*(c['spot'] - p['spot'])) >= 105 for p in here + picked)]
            if left:
                here.append(max(left, key=value))
        picked += here
    return [write(entry, lays[c['layout']], len(lays) > 1, c['side'], c) for c in picked]


def one_map(job):
    entry, lays, args, water = job
    g = Built(entry, args.public, args.game / 'levels' / f"{entry['id']}.bin", water)
    fields = [Field(g, lay) for lay in lays]
    if not any(lay['zones'] for lay in lays):
        return entry['id'], [], .1, 1.
    level, built = trust(entry, [f for f in fields if f.layout['zones']])
    found = []
    print(f"  {entry['id']}: houses {' '.join(f'{f.built:.0%}' for f in fields)}", flush=True)
    for li, f in enumerate(fields):
        if entry['id'] in CITY:
            break
        cache = {}

        def sees_one(p, i, f=f, cache=cache):
            key = round(p[0], 1), round(p[1], 1)
            if key not in cache:
                cache[key] = f.sees(p, GUN, True)
            return cache[key][i]
        f.sees_one = sees_one
        for side in (1, 2):
            s, candidates = analyse(f, side)
            for c in candidates:
                if got := exact(f, s, c):
                    del got['points']
                    found.append({**got, 'side': side, 'layout': li})
    return entry['id'], found, level, built


def zones_json(lays, level):
    several = len(lays) > 1

    def tag(lay):
        return {'layout': lay['name']} if several else {}
    return {'zones': [{'at': [round(v, 1) for v in at], 'r': round(r, 1), 'name': name, **tag(lay)}
                      for lay in lays for name, at, r in lay['zones']],
            'spawns': [{'side': side, 'at': [round(v, 1) for v in at], **tag(lay)} for lay in lays for side, at in lay['spawns']],
            'trust': level}


def water_level(datamine, name):
    path = datamine / 'aces.vromfs.bin_u' / 'levels' / f'{name}.blkx'
    data = json.loads(path.read_text('utf8'))
    if isinstance(data, list):
        data = {k: v for part in data for k, v in part.items()}
    w = data.get('water_level')
    return w[0] if isinstance(w, list) else w


COLOUR = {'hull-down': 'yellow', 'overwatch': 'white', 'ambush': 'magenta', 'flank': 'orange', 'spawn-watch': 'red',
          'brawl': 'cyan'}


def sheet(folder, public, maps, zones, spots):
    """Contact sheets for the eye: spots, what they look onto, zones and spawns on the map images."""
    folder.mkdir(parents=True, exist_ok=True)
    maps = [m for m in maps if m['id'] in zones]
    for k in range(0, len(maps), 6):
        page = Image.new('RGB', (2100, 1400))
        for n, m in enumerate(maps[k:k + 6]):
            z = zones[m['id']]
            here = [s for s in spots if s['map'] == m['id']]
            p = np.array([a['at'] for a in z['zones'] + z['spawns']] + [s['at'] for s in here])
            c, half = (p.min(0) + p.max(0)) / 2, max((p.max(0) - p.min(0)).max() / 2 + 120, 300)
            im = Image.open(public / m['image'].lstrip('/')).convert('RGB')
            s = im.width / (m['ne'][0] - m['sw'][0])
            im = im.crop([int((c[0] - half - m['sw'][0]) * s), int((m['ne'][1] - c[1] - half) * s),
                          int((c[0] + half - m['sw'][0]) * s), int((m['ne'][1] - c[1] + half) * s)]).resize((696, 696))
            d, q = ImageDraw.Draw(im), 696 / (2 * half)

            def xy(a):
                return (a[0] - c[0] + half) * q, (c[1] + half - a[1]) * q
            for a in z['zones']:
                (x, y), r = xy(a['at']), a['r'] * q
                d.ellipse([x - r, y - r, x + r, y + r], outline='white', width=2)
                d.text((x - 4, y - 6), a['name'], fill='white', stroke_width=2, stroke_fill='black', font_size=16)
            for a in z['spawns']:
                x, y = xy(a['at'])
                d.rectangle([x - 8, y - 8, x + 8, y + 8], fill='blue' if a['side'] == 1 else 'red', outline='white')
            for a in here:
                (x, y), t = xy(a['at']), xy(a['looks'])
                d.line([x, y, *t], fill=COLOUR[a['kind']], width=1)
                d.ellipse([x - 6, y - 6, x + 6, y + 6], fill=COLOUR[a['kind']], outline='blue' if a['side'] == 1 else 'red', width=2)
            d.text((5, 5), f"{m['name']} ({m['id']}) trust {z['trust']}", fill='white', stroke_width=2, stroke_fill='black', font_size=16)
            page.paste(im, (n % 3 * 700, n // 3 * 700))
        page.save(folder / f'sheet{k // 6:02}.png')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('datamine', type=Path)
    ap.add_argument('game', type=Path)
    ap.add_argument('--public', type=Path, default=Path(__file__).resolve().parents[2] / 'public')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--sheet', type=Path)
    ap.add_argument('--out', type=Path, help='where to write; default public/data')
    args = ap.parse_args()
    maps = json.loads((args.public / 'data' / 'maps.json').read_text('utf8'))
    missions = Missions(args.datamine)
    jobs = [(m, lays, args, water_level(args.datamine, m['id'])) for m in maps
            if (not args.only or m['id'] in args.only) and (lays := layouts(missions, m))]
    spots, zones = [], {}
    with ProcessPoolExecutor(max(1, min(4, len(jobs)))) as pool:
        for (entry, lays, *_), (name, found, level, built) in zip(jobs, pool.map(one_map, jobs)):
            picked = choose(entry, lays, found, level)
            spots += picked
            zones[name] = zones_json(lays, level)
            kinds = ' '.join(f"{s['side']}:{s['kind']}" for s in picked)
            print(f'{name}: {len(picked)} of {len(found)} candidates, trust {level}, drawn {built:.0%}  {kinds}', flush=True)
    out = args.out or args.public / 'data'
    (out / 'spots').mkdir(parents=True, exist_ok=True)
    (out / 'spots' / 'terrain.json').write_text(json.dumps(spots, ensure_ascii=False, indent=1) + '\n', 'utf8')
    (out / 'zones.json').write_text(json.dumps(zones, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf8')
    print(len(spots), 'spots')
    if args.sheet:
        sheet(args.sheet, args.public, maps, zones, spots)


if __name__ == '__main__':
    main()
