"""How to reach every position in spots.json, what it covers, and who can shoot back: public/data/routes.json.

  python scripts/spots/routes.py <datamine folder> <War Thunder folder> [--only id ...] [--sheet dir]

Everything here is worked out from the ground, the houses and the rocks in the game files:
  route   the way from the spawn that keeps out of sight where it can. A stretch is "open" when enemies at their spawn
          or on the first half of their way to a zone could see the tank there.
  cone    how far a gun 2 m up sees, every 3 degrees to either side of the direction the position looks.
  counter where an enemy who gets there first, or as fast, sees the position from ground he can stand on.
  flank   the calm way for the other side to ground that sees the position from the side or from behind.
  sights  where enemies drive past in view of the position.
  peek    a place on the way in with a view of their roads and cover beside it: stop five seconds, look, drive on.
  next    the position to move up to afterwards.
  back    the nearest ground that hides the whole tank from what it looks at and from the counter positions.
"""
import argparse
import json
import re
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.sparse.csgraph import dijkstra

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ground import Built  # noqa: E402
from layout import Missions, extra, layouts, matches, moved, versions  # noqa: E402
from terrain import COMPASS, GUN, HULL, REACH, TOP, Field, thin, water_level, zone_points  # noqa: E402

SCOUT = 45  # km/h, an enemy who drives straight to his position
WAYS = {'north': (0, 1), 'south': (0, -1), 'east': (1, 0), 'west': (-1, 0)}


def compass(d):
    return COMPASS[int(round(np.degrees(np.arctan2(d[1], d[0])) / 45)) % 8]


def simplify(p, tolerance):
    """Ramer-Douglas-Peucker."""
    if len(p) < 3:
        return p
    a, b = p[0], p[-1]
    ab = b - a
    n = np.hypot(*ab)
    d = np.abs(ab[0] * (p[:, 1] - a[1]) - ab[1] * (p[:, 0] - a[0])) / n if n > 1e-6 else np.hypot(*(p - a).T)
    i = int(np.argmax(d))
    if d[i] <= tolerance:
        return np.array([a, b])
    return np.concatenate([simplify(p[:i + 1], tolerance)[:-1], simplify(p[i:], tolerance)])


class Plan:
    """What one side can use and what the other side sees, for one layout."""

    def __init__(self, field, side):
        g, lay = field.g, field.layout
        self.field, self.side = field, side
        self.own = [np.array(a, float) for s, a in lay['spawns'] if s == side]
        self.enemy = [np.array(a, float) for s, a in lay['spawns'] if s != side]
        foe = [field.nearest(a, field.drive) for a in self.enemy]
        self.foe_dist = dijkstra(field.graph, False, foe, min_only=True)
        # Where the enemy looks from: his spawns, then the first half of his way to every zone.
        eyes = [(a, 0.) for a in self.enemy]
        tracks = []
        for start in foe:
            dist, before = dijkstra(field.graph, False, start, return_predecessors=True)
            for _, at, _ in lay['zones']:
                end = field.nearest(at, field.drive)
                if np.isfinite(dist[end]):
                    way = field.path(before, end)
                    tracks += thin(np.stack([field.x[way], field.z[way]], 1), 30)[0][1:].tolist() if len(way) > 2 else []
                    pts, along = thin(np.stack([field.x[way], field.z[way]], 1), 110)
                    eyes += [(p, float(d)) for p, d in zip(pts, along) if 60 < d <= along[-1] * .5]
        self.tracks = np.array(sorted({(round(x / 25) * 25., round(z / 25) * 25.) for x, z in tracks}) or [tuple(a) for a in self.enemy])
        self.track_cells = np.array([field.nearest(p, field.drive) for p in self.tracks])
        self.peeks = {}
        kept = []
        for p, d in eyes:
            if all(np.hypot(*(p - q)) > 70 for q, _ in kept):
                kept.append((p, d))
        self.eyes = kept
        seen = np.stack([field.sees(p, GUN, True) < TOP - .5 for p, _ in kept])
        self.seen = seen
        self.open = seen.any(0)
        k = np.array([d for _, d in kept])
        self.first = np.where(seen, k[:, None], np.inf).min(0)  # metres the enemy drives before he sees the cell
        self.hidden_bare = np.stack([field.sees(p, GUN, False) >= TOP - .5 for p, _ in kept]).mean(0) > .9
        cost = 1 + 2.2 * self.open
        a = field.graph.tocoo()
        w = a.data * (cost[a.row] + cost[a.col]) / 2
        safe = type(a)((w, (a.row, a.col)), a.shape).tocsr()
        self.safe = safe
        self.trees = []
        for at in self.own:
            i = field.nearest(at, field.drive)
            self.trees.append((at, dijkstra(field.graph, False, i, return_predecessors=True), dijkstra(safe, False, i, return_predecessors=True)))

    def length(self, way):
        f = self.field
        return float(np.hypot(np.diff(f.x[way]), np.diff(f.z[way])).sum())

    def route(self, i, prefer=None):
        """Best way to cell i: the hidden one, unless it is half as long again as the short one."""
        best = None
        for at, (near, b1), (safe, b2) in self.trees:
            if not np.isfinite(near[i]):
                continue
            short, calm = self.field.path(b1, i), self.field.path(b2, i)
            way = calm if self.length(calm) <= 1.5 * self.length(short) else short
            n = self.length(way) + (0 if prefer is None else 3 * np.hypot(*(at - prefer)))
            if best is None or n < best[0]:
                best = n, at, way
        return best and best[1:]


def through(plan, way, stops):
    """The way, drawn on through more cells. None when one of them cannot be reached."""
    out, at = list(way), way[-1]
    for k in stops:
        if k == at:
            continue
        dist, before = dijkstra(plan.safe, False, at, return_predecessors=True)
        if not np.isfinite(dist[k]):
            return None
        out += list(plan.field.path(before, k))[1:]
        at = k
    return np.array(out)


def sightlines(plan, spot, up, aim=None, most=4, few=3):
    """The stretches of the enemy's ways that a gun here can hit, one point for each direction, and what they are worth."""
    d = plan.tracks - spot
    n = np.hypot(*d.T)
    turn = np.degrees(np.arctan2(d[:, 1], d[:, 0]))
    ok = (up[plan.track_cells] <= TOP - .7) & (n > 110) & (n < 1400)
    ok &= ~np.array([homeward(plan.field.layout, plan.side, spot, p) for p in plan.tracks], bool)
    if aim is not None:
        ok &= np.abs((turn - np.degrees(np.arctan2(aim[1], aim[0])) + 540) % 360 - 180) < 80
    p, turn = plan.tracks[ok], turn[ok]
    out, worth = [], []
    if not len(p):
        return out, 0
    share = (np.hypot(p[:, None, 0] - p[None, :, 0], p[:, None, 1] - p[None, :, 1]) < 80).sum(1).astype(float)
    for z in plan.field.layout['zones']:
        share += 2 * (np.hypot(*(p - np.array(z[1])).T) < max(z[2], 60))
    while len(out) < most and share.max() >= few:
        k = int(np.argmax(share))
        out.append([round(float(v)) for v in p[k]])
        worth.append(share[k])
        share[np.abs((turn - turn[k] + 540) % 360 - 180) < 17] = 0
    return out, float(sum(worth))


def peek(plan, way, along, spot):
    """Where to stop for five seconds: on the way in, with a view of their roads and hidden ground right beside it."""
    f, total, best = plan.field, float(along[-1]), None
    if total < 420:
        return None
    for at in np.arange(max(.3 * total, 160), min(.85 * total, total - 170), max(60, total / 14)):
        i = int(way[min(int(np.searchsorted(along, at)), len(way) - 1)])
        if i not in plan.peeks:
            p = np.array([f.x[i], f.z[i]])
            cover = (np.hypot(f.x - p[0], f.z - p[1]) < 28) & f.drive & ~plan.open
            plan.peeks[i] = sightlines(plan, p, f.sees(p, GUN, True), most=2) if cover.sum() >= 4 else ([], 0)
        sights, worth = plan.peeks[i]
        if len(sights) and worth >= 8 and (best is None or worth > best[0]):
            best = worth, i, sights, at
    return best and {'at': [round(float(f.x[best[1]])), round(float(f.z[best[1]]))], 'sights': best[2]}


def onward(plan, i, key, s, others, side):
    """The position to move up to: near, on the way to the enemy, and open to this side."""
    f, best = plan.field, None
    dist, before = dijkstra(plan.safe, False, i, return_predecessors=True)
    for k, q in others:
        if k == key or q.get('layout') != s.get('layout') or q.get('side', side) != side:
            continue
        j = f.nearest(np.array(q['at'], float), f.drive)
        if not np.isfinite(dist[j]) or np.hypot(f.x[j] - q['at'][0], f.z[j] - q['at'][1]) > 90:
            continue
        given = s.get('then') and np.hypot(q['at'][0] - s['then'][0], q['at'][1] - s['then'][1]) < 3
        if s.get('then') and not given or not s.get('then') and (s.get('drawn') or q.get('drawn') or plan.foe_dist[j] > plan.foe_dist[i] - 60):
            continue
        way = f.path(before, j)
        n = plan.length(way)
        if not given and not 110 < n < 650:
            continue
        score = n - 150 * (q['origin'] == 'player')
        if best is None or score < best[0]:
            best = score, k, q['at'], n, way
    if not best:
        return None
    _, k, at, n, way = best
    pts = np.stack([f.x[way], f.z[way]], 1)
    pts[0], pts[-1] = s['at'], at
    return {'key': k, 'at': [round(float(v)) for v in at], 'm': tens(n), 'way': compass(np.array(at, float) - np.array(s['at'], float)),
            'line': [[round(float(v)) for v in c] for c in simplify(pts, 7)]}


def legs(plan, way):
    """Stretches of a path that are hidden or open. A hidden one under 45 m or an open one under 25 m joins its neighbour."""
    f = plan.field
    seen = ndimage.median_filter(plan.open[way].astype(np.uint8), 3, mode='nearest').astype(bool)
    step = np.concatenate([[0], np.hypot(np.diff(f.x[way]), np.diff(f.z[way]))])
    along = np.cumsum(step)
    cut = [0, *(np.flatnonzero(np.diff(seen.astype(int))) + 1).tolist(), len(way)]
    runs = [[a, b, bool(seen[a])] for a, b in zip(cut[:-1], cut[1:]) if b > a]

    def size(r):
        return along[min(r[1], len(way) - 1)] - along[r[0]]
    def worth(r):
        return size(r) / (25 if r[2] else 45)
    while len(runs) > 1 and min(map(worth, runs)) < 1:
        k = int(np.argmin([worth(r) for r in runs]))
        near = [n for n in (k - 1, k + 1) if 0 <= n < len(runs)]
        n = max(near, key=lambda n: size(runs[n]))
        lo, hi = min(k, n), max(k, n)
        runs[lo:hi + 1] = [[runs[lo][0], runs[hi][1], runs[n][2]]]
        i = 0
        while i < len(runs) - 1:
            if runs[i][2] == runs[i + 1][2]:
                runs[i:i + 2] = [[runs[i][0], runs[i + 1][1], runs[i][2]]]
            else:
                i += 1
    return runs, along


def place(layout, p):
    """Where a point is, in words, from the nearest zone."""
    name, at, r = min(layout['zones'], key=lambda z: np.hypot(z[1][0] - p[0], z[1][1] - p[1]))
    d = np.array(p) - np.array(at)
    n = np.hypot(*d)
    return f'at {name}' if n < max(r, 60) else f'{compass(d)} of {name}'


def mask_of(plan, cells):
    """What hides a stretch."""
    f, g = plan.field, plan.field.g
    if plan.hidden_bare[cells].mean() > .55:
        return 'the ground hides you'
    x, z = f.x[cells], f.z[cells]
    ring = [(dx, dz) for r in (15, 35) for dx, dz in ((r, 0), (-r, 0), (0, r), (0, -r), (r * .7, r * .7), (-r * .7, -r * .7), (r * .7, -r * .7), (-r * .7, r * .7))]
    share = {n: float(np.mean([(np.max([fn(x + dx, z + dz) for dx, dz in ring], 0) > lim).mean()]))
             for n, fn, lim in (('the houses hide you', g.houses, 2.5), ('the rocks hide you', g.rocks, 2.5), ('the trees and walls hide you', g.drawn, .5))}
    name = max(share, key=share.get)
    return name if share[name] > .3 else 'the ground and the cover on it hide you'


def tens(v, k=10):
    return int(round(v / k) * k)


def steps(plan, start, way, runs, along, spot, back):
    f, lay = plan.field, plan.field.layout
    pts = np.stack([f.x[way], f.z[way]], 1)
    middle = np.mean([z[1] for z in lay['zones']], 0)
    many = len(plan.own) > 1
    name = f"the {compass(start - middle)} spawn" if many else 'your spawn'
    if many and sum(compass(a - middle) == compass(start - middle) for a in plan.own) > 1:
        other = next(a for a in plan.own if np.hypot(*(a - start)) > 1)
        name = f"your {compass(start - other)}ern spawn"
    leave = f'From {name}, go' if many else 'Go'
    # The two longest open stretches and the hidden ones between them are worth words, the rest is noise.
    sized = [(float(along[min(b, len(way) - 1)] - along[a]), a, b, o) for a, b, o in runs]
    out = []
    road = lambda a, b: bool(f.g.on_road(pts[a:b, 0], pts[a:b, 1]).mean() > .6)
    total = float(along[-1])
    first = sized[0]
    head = compass(pts[min(len(pts) - 1, int(np.searchsorted(along, 160)))] - pts[0])
    by_road = ' along the road' if road(first[1], first[2]) else ''
    whole = len(sized) == 1
    if first[3]:
        out.append({'at': pts[first[1]], 'open': True, 'text': f"{leave} {head}{by_road} at full speed. Enemies can see {'the whole way' if whole else f'the first {tens(first[0])} m'}."})
    else:
        out.append({'at': pts[first[1]], 'open': False, 'text': f"{leave} {head}{by_road}. You’re covered {'all the way' if whole else f'for {tens(first[0])} m'}."})
    crossings = sorted((r for r in sized[1:] if r[3]), key=lambda r: -r[0])[:1]
    for n, a, b, _ in crossings:
        mid = pts[(a + min(b, len(pts)) - 1) // 2]
        out.append({'at': mid, 'open': True, 'text': f"Cross {tens(n)} m of open ground {place(lay, mid)} at full speed, or smoke it."})
    if not crossings and total > 450:
        # The bend: the point furthest off the straight line from where you start to where you stop.
        ab = pts[-1] - pts[0]
        off = np.abs(ab[0] * (pts[:, 1] - pts[0, 1]) - ab[1] * (pts[:, 0] - pts[0, 0])) / max(np.hypot(*ab), 1)
        k = int(np.argmax(off)) if off.max() > 60 else int(np.searchsorted(along, total / 2))
        after = compass(pts[min(len(pts) - 1, int(np.searchsorted(along, along[k] + 160)))] - pts[k])
        out.append({'at': pts[k], 'open': False, 'text': f"After {tens(float(along[k]))} m, {place(lay, pts[k])}, {'turn' if off.max() > 60 else 'keep going'} {after}."})
    last = sized[-1]
    end = f"Stop here. Back up {back['m']} m {back['way']} and you’re out of sight." if back else 'Stop here and keep your smoke ready.'
    if whole:
        out.append({'at': spot, 'open': False, 'text': end})
    elif last[3]:
        out.append({'at': spot, 'open': True, 'text': f"{'' if crossings and crossings[0][1] == last[1] else f'Enemies can see the last {tens(last[0])} m. '}{end}"})
    else:
        out.append({'at': spot, 'open': False, 'text': end})
    return [{'at': [round(float(v)) for v in s['at']], 'open': s['open'], 'text': s['text']} for s in out], total


def beat(plan, way, runs, along):
    """Speed that gets you over the longest open stretch before an enemy at SCOUT km/h can look onto it."""
    openings = [r for r in runs if r[2]]
    if not openings:
        return None
    a, b, _ = max(openings, key=lambda r: along[min(r[1], len(way) - 1)] - along[r[0]])
    sees = float(np.quantile(plan.first[way[a:b]][np.isfinite(plan.first[way[a:b]])], .2)) if np.isfinite(plan.first[way[a:b]]).any() else np.inf
    if sees < 30:
        return {'kmh': None}  # seen from the spawn itself
    kmh = float(along[min(b, len(way) - 1)]) / sees * SCOUT
    return {'kmh': tens(kmh + 2, 5)} if kmh <= 70 else {'kmh': None}


def look(plan, spot, i, looks, mine):
    """What the position covers, its view cone and the gun depression it asks for."""
    f, g, lay = plan.field, plan.field.g, plan.field.layout
    up = f.sees(spot, GUN, True)
    covers, seen_pts = [], []
    for name, at, r in lay['zones']:
        p = zone_points(f, at, r)
        h = np.array([up[f.nearest(q, np.ones(f.x.size, bool))] for q in p])
        d = np.hypot(*(p - spot).T)
        if ((h <= TOP - .7) & (d < REACH)).mean() >= .3:
            covers.append(name)
            seen_pts += list(p[(h <= TOP - .7) & (d < REACH)])
    exits = []
    for a in plan.enemy:
        ring = (np.hypot(f.x - a[0], f.z - a[1]) < 260) & f.drive & (f.foe_like if hasattr(f, 'foe_like') else True)
        if ring.any() and (up[ring] <= TOP - .7).mean() >= .25:
            exits.append([round(float(v)) for v in a])
            seen_pts.append(a)
    if looks is None:
        # The nearest thing it can shoot at that it is not standing on, else the zone the enemy comes through.
        far = [p for p in seen_pts if np.hypot(*(p - spot)) > 120 and not homeward(lay, plan.side, spot, p)]
        foe = min(plan.enemy, key=lambda p: np.hypot(*(p - spot)))
        ahead = [np.array(at) for _, at, _ in lay['zones'] if np.hypot(*(np.array(at) - spot)) > 120 and np.dot(np.array(at) - spot, foe - spot) > 0]
        target = min(far or ahead or [foe], key=lambda p: np.hypot(*(p - spot)))
    else:
        target = np.array(looks, float)
    aim = target - spot
    middle = np.arctan2(aim[1], aim[0])
    cone = []
    r = np.arange(16, 1405, 8.)
    top = float(g.at(*spot[:, None])[0]) + GUN
    for turn in np.radians(np.arange(-30, 31, 3)):
        x, z = spot[0] + np.cos(middle + turn) * r, spot[1] + np.sin(middle + turn) * r
        s = (g.surface(x, z) - top) / r
        before = np.concatenate([[-9], np.maximum.accumulate(s)[:-1]])
        sees = (g.at(x, z) + 2.2 - top) / r >= before
        inside = (x > g.sw[0]) & (x < g.ne[0]) & (z > g.sw[1]) & (z < g.ne[1])
        good = np.flatnonzero(sees & inside)
        cone.append(int(r[good[-1]]) if len(good) else 16)
    cone = [int(v) for v in ndimage.median_filter(np.array(cone), 3, mode='nearest')]
    u = aim / max(np.hypot(*aim), 1)
    ahead, behind = (float(g.at(*(spot + u * k)[:, None])[0]) for k in (3.5, -3.5))
    pitch = np.degrees(np.arctan2(ahead - behind, 7))
    near = [p for p in ([target] if looks is not None else []) + seen_pts if 60 < np.hypot(*(p - spot)) < REACH
            and np.dot(p - spot, u) / np.hypot(*(p - spot)) > .85]
    drop = [pitch - np.degrees(np.arctan2(float(g.at(*np.array(p)[:, None])[0]) + 1 - top, np.hypot(*(p - spot)))) for p in near]
    dep = float(np.quantile(drop, .8)) if drop else None
    rng = float(np.median([np.hypot(*(p - spot)) for p in near])) if near else float(np.hypot(*aim))
    return {'covers': covers, 'exits': exits, 'dir': round(float(90 - np.degrees(middle)) % 360), 'cone': cone,
            'dep': None if dep is None else int(np.ceil(max(dep, 0))), 'range': tens(rng)}, target, up


def counters(plan, spot, up, mine, target):
    """The two best places to shoot this position from, for the other side."""
    f = plan.field
    d = np.hypot(f.x - spot[0], f.z - spot[1])
    clear = f.stand & np.isfinite(plan.foe_dist) & (up <= GUN)
    # Best from a distance and early in the match. Where the ground allows neither, a closer or a later place still beats none.
    for near, far, late, room in ((180, 1500, 1.25, .3), (180, 1500, 3, .3), (60, 1500, 9, .12), (20, 1500, 9, .03)):
        out = shooters(f, clear & (d > near) & (d < far) & (plan.foe_dist < mine * late), room, spot, target, mine, plan.foe_dist, d)
        if out:
            return out
    return []


def shooters(f, ok, room, spot, target, mine, foe_dist, d):
    if not ok.any():
        return []
    back = f.y - ndimage.uniform_filter(f.y.reshape(f.nz, f.nx), 9, mode='nearest').ravel()
    aim, to = target - spot, np.stack([f.x - spot[0], f.z - spot[1]])
    away = 1 - (aim[0] * to[0] + aim[1] * to[1]) / np.maximum(np.hypot(*aim) * d, 1)  # 0 ahead, 2 behind
    share = ndimage.uniform_filter(ok.reshape(f.nz, f.nx).astype(np.float32), 5, mode='nearest').ravel()
    score = share * 1.5 + np.clip(away, 0, 1) * .8 - foe_dist / max(mine, 1) * .6 + np.clip(back / 4, -.5, .5) - np.abs(d - 700) / 1500
    score[~ok] = -9
    out = []
    for i in np.argsort(-score):
        if score[i] <= -9 or len(out) == 2:
            break
        p = np.array([f.x[i], f.z[i]])
        if all(np.hypot(*(p - q)) > 260 for q in out) and share[i] > room:
            out.append(p)
    return out


def around(plan, foe, spot, up, target, via):
    """How the other side gets round the position: a calm way to ground that sees its side or back."""
    f = plan.field
    if via:
        i = f.nearest(np.array(via[-1], float), f.drive)
        if np.hypot(f.x[i] - via[-1][0], f.z[i] - via[-1][1]) > 90:
            return None
    else:
        aim, to = target - spot, np.stack([f.x - spot[0], f.z - spot[1]])
        d = np.maximum(np.hypot(*to), 1)
        away = np.degrees(np.arccos(np.clip((aim[0] * to[0] + aim[1] * to[1]) / (max(np.hypot(*aim), 1) * d), -1, 1)))
        near = np.min([t[1][0] for t in foe.trees], 0)
        calm = np.min([t[2][0] for t in foe.trees], 0)
        ok = f.stand & np.isfinite(near) & (up <= GUN) & (d > 110) & (d < 900) & (away > 55)
        ok &= ndimage.uniform_filter(ok.reshape(f.nz, f.nx).astype(np.float32), 5, mode='nearest').ravel() > .3
        if not ok.any():
            return None
        score = np.clip(away, 0, 130) / 130 - np.abs(d - 330) / 900 - calm / max(float(np.median(calm[ok])), 1) * .9
        score[~ok] = -99
        # A way that runs past the muzzle is no way round: take the best place that is reached at a distance.
        i, tried = None, []
        for k in np.argsort(-score)[:4000]:
            if score[k] <= -99 or len(tried) == 14:
                break
            if any(np.hypot(f.x[k] - f.x[t], f.z[k] - f.z[t]) < 90 for t in tried):
                continue
            tried.append(k)
            got = foe.route(int(k))
            if got and np.hypot(f.x[got[1]] - spot[0], f.z[got[1]] - spot[1]).min() > min(100, .8 * d[k]):
                i = int(k)
                break
        if i is None:
            return None
    got = foe.route(i)
    if not got:
        return None
    start, way = got
    # Players named the places it goes past: go through those, unless one of them makes it a silly detour.
    stops = []
    for q in (via or [])[:-1]:
        k = f.nearest(np.array(q, float), f.drive)
        if np.hypot(f.x[k] - q[0], f.z[k] - q[1]) < 90 and np.hypot(q[0] - spot[0], q[1] - spot[1]) > 100:
            stops.append(k)
    if stops and (first := foe.route(stops[0])):
        long = through(foe, first[1], [*stops[1:], i])
        if long is not None and foe.length(long) < 1.9 * foe.length(way):
            start, way = first[0], long
    runs, along = legs(foe, way)
    pts = np.stack([f.x[way], f.z[way]], 1)
    end = pts[-1]
    a, b = target - spot, end - spot
    turn = float(np.degrees(np.arctan2(b[0], b[1]) - np.arctan2(a[0], a[1])) + 540) % 360 - 180
    where = 'front' if abs(turn) < 40 else 'back' if abs(turn) > 135 else 'right' if turn > 0 else 'left'
    line = []
    for p, q, o in runs:
        line.append({'open': int(o), 'pts': [[round(float(v)) for v in c] for c in simplify(pts[p:min(q + 1, len(pts))], 7)]})
    return {'side': foe.side, 'm': tens(float(along[-1])), 'line': line, 'hits': where, 'range': tens(np.hypot(*b))}


def retreat(plan, i, spot, eyes):
    f = plan.field
    hid = f.drive.copy()
    for e in eyes:
        hid &= f.sees(e, GUN, True) >= TOP
    hid &= ~f.drawn & (f.g.houses(f.x, f.z) == 0)
    d = np.hypot(f.x - spot[0], f.z - spot[1])
    d[~hid | (d < 6)] = np.inf
    j = int(np.argmin(d))
    if d[j] > 130:
        return None
    p = np.array([f.x[j], f.z[j]])
    return {'at': [round(float(v)) for v in p], 'm': max(tens(d[j], 5), 5), 'way': compass(p - spot)}


def roles(s, seen, mine, foe, lay):
    near = min(np.hypot(z[1][0] - s['at'][0], z[1][1] - s['at'][1]) - z[2] for z in lay['zones'])
    out = []
    if s['kind'] == 'spawn-watch' or mine < .72 * foe and near < 500:
        out.append('rush')
    if s['kind'] in ('overwatch', 'hull-down', 'spawn-watch') and seen['range'] >= 550:
        out.append('snipe')
    if s['kind'] in ('flank', 'ambush'):
        out.append('flank')
    if seen['covers'] and near < 420 or s['kind'] == 'brawl':
        out.append('cap')
    return out or ['snipe' if seen['range'] >= 550 else 'cap']


def saved(entry, zones):
    """The layouts as zones.json keeps them, for a map whose mission file is not at hand."""
    out = {}
    for z in zones['zones']:
        out.setdefault(z.get('layout'), ([], []))[0].append((z['name'], z['at'], z['r']))
    for a in zones['spawns']:
        out.setdefault(a.get('layout'), ([], []))[1].append((a['side'], a['at']))
    return versions([{'name': n or 'Battle', 'zones': z, 'spawns': a, 'bounds': (*entry['sw'], *entry['ne']), 'exclude': []}
                     for n, (z, a) in out.items() if z and len({s for s, _ in a}) == 2])


def spoken_side(note, lay):
    """The spawn a player's note names, as (side, spawn place) or None."""
    found = re.search(r'\b(north|south)?[- ]?(east|west|north|south)(?:ern)?(?:ern)? (?:team )?(?:spawn|side)', note.lower())
    if not found:
        return None
    d = np.sum([WAYS[w] for w in found.groups() if w], 0).astype(float)
    p = np.array([a for _, a in lay['spawns']], float)
    c = p.mean(0)
    k = int(np.argmax((p - c) @ d))
    return lay['spawns'][k][0], p[k]


def solid(f, g):
    """Rocks stop a tank, houses nearly always do. Roads through either stay open."""
    house, rock = g.houses(f.x, f.z) > 1, g.boulders(f.x, f.z)
    f.drive = f.drive & ~(rock & ~g.on_road(f.x, f.z))
    f.cost = f.cost * np.where(house, 25, 1)
    f.stand = f.stand & ~house & ~rock
    f.graph = f._graph()


def homeward(lay, side, spot, p):
    """Whether p lies at this side's own spawn, or straight behind the position towards it."""
    own = [np.array(a, float) for s, a in lay['spawns'] if s == side]
    foe = [np.array(a, float) for s, a in lay['spawns'] if s != side]
    p, spot = np.array(p, float), np.array(spot, float)
    if not own or not foe:
        return False
    near = min(np.hypot(*(a - p)) for a in own)
    if near < 300 and near < min(np.hypot(*(a - p)) for a in foe):
        return True
    def turn(a):
        u, v = a - spot, p - spot
        return np.degrees(np.arccos(np.clip(u @ v / max(np.hypot(*u) * np.hypot(*v), 1e-6), -1, 1)))
    return min(turn(a) for a in own) < 30 and min(turn(a) for a in foe) > 60 and min(np.hypot(*(np.array(z[1]) - p)) for z in lay['zones']) > 150


def one_map(job):
    entry, lays, args, water, spots = job
    g = Built(entry, args.public, args.game / 'levels' / f"{entry['id']}.bin", water)
    fields, plans = {}, {}

    def plan(li, side):
        if li not in fields:
            f = Field(g, lays[li])
            fields[li] = f
            solid(f, g)
        if (li, side) not in plans:
            plans[li, side] = Plan(fields[li], side)
        return plans[li, side]

    out = {}
    usable = [k for k, lay in enumerate(lays) if lay['zones'] and '#' not in (lay['key'] or '')]
    for key, s in spots:
        spot = np.array(s['at'], float)
        named = [k for k, lay in enumerate(lays) if lay['zones'] and s.get('layout') and lay['key'] == s['layout']]

        def fits(k):
            b = lays[k]['bounds']
            inside = b[0] <= spot[0] <= b[2] and b[1] <= spot[1] <= b[3]
            return (not inside, min(np.hypot(*(np.array(z[1]) - spot)) for z in lays[k]['zones']))
        if not usable:
            continue
        li = named[0] if named else min(usable, key=fits)
        told = spoken_side(s['note'], lays[li]) if s['origin'] == 'player' and 'side' not in s else None
        sides = [s['side']] if s.get('side') else [told[0]] if told else [1, 2]
        if len(sides) == 2 and s.get('looks'):  # nobody guards his own spawn from here
            sides = [x for x in sides if not homeward(lays[li], x, spot, s['looks'])] or sides
        routes = []
        for side in sides:
            p = plan(li, side)
            f = p.field
            i = f.nearest(spot, f.drive)
            if np.hypot(f.x[i] - spot[0], f.z[i] - spot[1]) > 90:
                continue
            got = p.route(i, told[1] if told else None)
            if s.get('way'):
                # A corner of a drawn way can land on a patch that rocks cut off, so take the nearest ground with a way to it.
                reach = f.drive & np.any([np.isfinite(near) for _, (near, _), _ in p.trees], 0)
                stops = [f.nearest(np.array(q, float), reach) for q in s['way']]
                first = p.route(stops[0], np.array(s['way'][0], float))
                long = first and through(p, first[1], [*stops[1:], i])
                if long is not None:
                    got = first[0], long
            if got:
                routes.append((p.length(got[1]), side, p, i, *got))
        if not routes:
            continue
        routes.sort(key=lambda r: r[0])
        routes = [r for r in routes if r[0] <= 1.35 * routes[0][0]]
        # View and dangers are told for the side with the shorter way.
        mine, side, p, i, _, _ = routes[0]
        here = spot if g.houses(*spot[:, None])[0] == 0 else np.array([p.field.x[i], p.field.z[i]])
        aim = s.get('looks')
        if aim and (np.hypot(aim[0] - here[0], aim[1] - here[1]) < 40 or not s.get('drawn') and homeward(lays[li], side, here, aim)):
            aim = None
        seen, target, up = look(p, here, i, aim, mine)
        sights = s.get('sights') or sightlines(p, here, up, target - here)[0] or sightlines(p, here, up, target - here, 2, 1)[0] or sightlines(p, here, up, None, 2, 1)[0]
        if not sights and aim and s.get('seen'):  # the player shot that way
            sights = [[round(float(v)) for v in aim]]
        if not sights and max(seen['cone'][4:17]) > 90:  # no road in view: the longest view it has
            j = 4 + int(np.argmax(seen['cone'][4:17]))
            a, n = np.radians(seen['dir'] + 30 - 3 * j), min(seen['cone'][j], 900)
            b = lays[li]['bounds']
            sights = [[round(float(np.clip(here[0] + np.sin(a) * n, b[0], b[2]))), round(float(np.clip(here[1] + np.cos(a) * n, b[1], b[3])))]]
        onto = onward(p, i, key, s, spots, side)
        danger = counters(p, here, up, mine, target)
        back = retreat(p, i, here, [target, *danger])
        flank = around(p, plan(li, 3 - side), here, up, target, s.get('via'))
        ways = []
        for n, sd, q, i, start, way in routes:
            runs, along = legs(q, way)
            say, total = steps(q, start, way, runs, along, spot, back)
            stop = s.get('peek') or (None if s.get('drawn') else peek(q, way, along, spot))
            if stop:
                far = lambda c: float(along[int(np.argmin(np.hypot(q.field.x[way] - c[0], q.field.z[way] - c[1])))])
                toward = compass(np.array(stop['sights'][0], float) - np.array(stop['at'], float))
                n_at = next((n for n, w in enumerate(say[1:-1], 1) if far(w['at']) > far(stop['at'])), len(say) - 1)
                say.insert(n_at, {'at': stop['at'], 'open': False, 'peek': 1, 'text': f"Stop {place(q.field.layout, stop['at'])} for 5 seconds and look {toward}. Shoot what drives past, then move on."})
            pts = np.stack([q.field.x[way], q.field.z[way]], 1)
            pts[0], pts[-1] = start, spot
            line = []
            for a, b, o in runs:
                part = simplify(pts[a:min(b + 1, len(pts))], 7)
                line.append({'open': int(o), 'pts': [[round(float(v)) for v in c] for c in part]})
            ways.append({'side': sd, **({'peek': stop} if stop else {}), 'm': tens(total), 'open': tens(sum(float(along[min(b, len(way) - 1)] - along[a]) for a, b, o in runs if o)),
                         'line': line, 'steps': say, **({'beat': b} if (b := beat(q, way, runs, along)) else {})})
        out[key] = {'ways': ways, **seen, 'sights': sights, **({'next': onto} if onto else {}), 'back': back, 'counter': [[round(float(v)) for v in c] for c in danger],
                    **({'flank': flank} if flank else {}),
                    'roles': roles(s, seen, mine, float(p.foe_dist[routes[0][3]]), lays[li])}
    return entry['id'], out


def sheet(folder, public, maps, spots, routes):
    folder.mkdir(parents=True, exist_ok=True)
    for m in maps:
        im = Image.open(public / m['image'].lstrip('/')).convert('RGB').resize((1400, 1400))
        d, k = ImageDraw.Draw(im, 'RGBA'), 1400 / (m['ne'][0] - m['sw'][0])

        def xy(a):
            return (a[0] - m['sw'][0]) * k, (m['ne'][1] - a[1]) * k
        for key, s in spots:
            if s['map'] != m['id'] or key not in routes:
                continue
            r = routes[key]
            c = [xy(s['at'])] + [xy([s['at'][0] + n * np.sin(np.radians(r['dir'] + 30 - 3 * j)), s['at'][1] + n * np.cos(np.radians(r['dir'] + 30 - 3 * j))]) for j, n in enumerate(r['cone'])]
            d.polygon(c, fill=(255, 255, 255, 40))
            for w in r['ways']:
                for leg in w['line']:
                    d.line([xy(p) for p in leg['pts']], fill=(255, 176, 32, 255) if leg['open'] else (70, 220, 120, 255), width=4)
            for c in r['counter']:
                x, y = xy(c)
                d.line([x - 6, y - 6, x + 6, y + 6], fill='red', width=3)
                d.line([x - 6, y + 6, x + 6, y - 6], fill='red', width=3)
            x, y = xy(s['at'])
            d.ellipse([x - 6, y - 6, x + 6, y + 6], fill='white')
        im.save(folder / f"{m['id']}.png")


def with_matches(missions, entry, lays, spots):
    """Adds the matches with one or two caps where a team starts somewhere else. Their layouts are called "big#2", their
    positions "avg_poland~big:2245,2510:ambush#2": the number is the place in the list of matches in layouts.json."""
    if not lays or 'stem' not in lays[0]:
        return lays, spots
    more, copies = [], []
    for o in matches(missions, entry, lays):
        for n, p in enumerate(extra(o), 1):
            if not moved(o, p):
                continue
            names = ('the blue cap', 'the red cap') if p['mode'] == 'bttl' else ('the cap',)
            key, b = f"{o['key'] or ''}#{n}", p['bounds']
            more.append({**o, 'key': key, 'bounds': b, 'spawns': p['spawns'], 'zones': [(name, at, r) for name, (_, at, r) in zip(names, p['zones'])]})
            copies += [(f'{k}#{n}', {**s, 'layout': key}) for k, s in spots if (not s.get('layout') or s['layout'] == o['key']) and not s.get('way')
                       and b[0] <= s['at'][0] <= b[2] and b[1] <= s['at'][1] <= b[3]]
    return lays + more, spots + copies


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('datamine', type=Path)
    ap.add_argument('game', type=Path)
    ap.add_argument('--public', type=Path, default=Path(__file__).resolve().parents[2] / 'public')
    ap.add_argument('--only', nargs='*')
    ap.add_argument('--sheet', type=Path)
    ap.add_argument('--out', type=Path)
    args = ap.parse_args()
    maps = json.loads((args.public / 'data' / 'maps.json').read_text('utf8'))
    spots = [(f"{s['map']}{'~' + s['layout'] if s.get('layout') else ''}:{int(np.floor(s['at'][0] + .5))},{int(np.floor(s['at'][1] + .5))}:{s['kind']}", s) for s in json.loads((args.public / 'data' / 'spots.json').read_text('utf8'))]
    missions = Missions(args.datamine)
    have = {s['map'] for _, s in spots}
    maps = [m for m in maps if m['id'] in have and (not args.only or m['id'] in args.only)]
    zones = json.loads((args.public / 'data' / 'zones.json').read_text('utf8'))
    jobs = []
    for m in maps:
        lays, own = with_matches(missions, m, layouts(missions, m) or saved(m, zones[m['id']]), [(k, s) for k, s in spots if s['map'] == m['id']])
        jobs.append((m, lays, args, water_level(args.datamine, m['id']), own))
    routes = {}
    with ProcessPoolExecutor(5) as pool:
        for name, got in pool.map(one_map, jobs):
            routes.update(got)
            print(f'{name}: {len(got)}', flush=True)
    path = args.out or args.public / 'data' / 'routes.json'
    if args.only and not args.out:  # a few maps again: the others stay
        routes = {k: v for k, v in json.loads(path.read_text('utf8')).items() if re.split('[:~]', k)[0] not in args.only} | routes
    others = path.with_name(path.stem + '-matches.json')
    more = {k: v for k, v in routes.items() if '#' in k}
    if args.only and not args.out and others.exists():
        more = {k: v for k, v in json.loads(others.read_text('utf8')).items() if re.split('[:~]', k)[0] not in args.only} | more
    routes = {k: v for k, v in routes.items() if '#' not in k}
    path.write_text(json.dumps(routes, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf8')
    others.write_text(json.dumps(more, ensure_ascii=False, separators=(',', ':')) + '\n', 'utf8')
    print(len(routes), 'of', sum(len(j[4]) for j in jobs), 'positions have a route')
    if args.sheet:
        sheet(args.sheet, args.public, maps, spots, routes)


if __name__ == '__main__':
    main()
