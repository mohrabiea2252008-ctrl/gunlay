"""Turns a collision mesh into points, and the objects of one map into a grid of heights above the ground."""
import re

import numpy as np

HEAP = re.compile(r'debris|trash|(^|_)(piles?|heap)(_|\d|$)')  # open shells lying on the ground: nothing passes below them
LEVEL = 2.0  # metres above the ground; roughly the height of a tank gun
# Ground you drive on, water, and things a shell does not stop at. The words are parts of the game's own object names.
SKIP = re.compile(r'bridge|overpass|viaduct|rail(road|way)(?!\w*(station|terminal|tower|tank|tube|crane))|(^|_)(rail|rails|road|pavement|sidewalk|wires?|cables?|ropes?|ice_?floe\w*|water_garbage|puddle|'
                  r'tree|trees|bush|bushes|hedge|hedges|grass|ivy|vine|vines|palm|branch|reeds?|stump|greenery|'
                  r'tents?\d*|camo|awnings?|canopy|patch|trench|decal|lamp|lamppost|pole|netting|net|sunshade|glass)(_|\d|$)')
# Wood, wire and sheet metal fences stop no shell; stone, brick and concrete ones do.
FENCE = re.compile(r'fence(?!.*(brick|concrete|wall|slate|house|villa))')
HARD = re.compile(r'(brick|stone|concrete|slabs?|stucco|palace|town_building|house)\w*fence')
ROCK = re.compile(r'cliff|rock|boulder|mountain|korea_mount|coastal_island|(sinai|syria|desert|sand)_stone|sheer_dug|masses_rounded|'
                  r'quartzite|outcrop|erosion|(^|_)(coral|dune|mound|hill|ice)(_|\d|$)')
BUILT = re.compile(r'rock_?(et|wool)|(cliff|rock|mountain|hill)_(house|bunker|fort)|towerhill|ice_(cream|tower)')


def kind(name):
    if re.search('cliff|mountain', name) and not BUILT.search(name):
        return 'rock'
    if SKIP.search(name) or FENCE.search(name) and not HARD.search(name):
        return None
    return 'rock' if ROCK.search(name) and not BUILT.search(name) else 'building'


def surface_points(tri, step):
    """Points on every triangle, no further than `step` apart."""
    edge = np.linalg.norm(np.roll(tri, -1, 1) - tri, axis=2)
    first = edge.argmax(1)
    a, b, c = (tri[np.arange(len(tri)), (first + k) % 3] for k in range(3))
    long = edge.max(1)
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    cols = np.ceil(long / step).astype(int) + 1
    rows = np.ceil(area / np.maximum(long, 1e-9) / step).astype(int) + 1
    n = cols * rows
    t = np.repeat(np.arange(len(tri)), n)
    i = np.arange(n.sum()) - np.repeat(np.cumsum(n) - n, n)
    u = (i % cols[t] / np.maximum(cols[t] - 1, 1))[:, None]
    v = (i // cols[t] / np.maximum(rows[t] - 1, 1))[:, None]
    return (1 - v) * (a[t] + u * (b - a)[t]) + v * c[t]


def thin(points, step):
    """The centre of every cube of side `step` that holds a point."""
    key = np.floor(points / step).astype(np.int64)
    key -= key.min(0)
    size = key.max(0) + 1
    low = np.floor(points / step).min(0)
    cubes = np.stack(np.unravel_index(np.unique(key @ [size[1] * size[2], size[2], 1]), size), 1)
    return (cubes + low + 0.5) * step


def columns(points, step):
    """[x, z, lowest y, highest y] of every column of side `step`."""
    key = np.floor(points[:, [0, 2]] / step).astype(np.int64)
    key -= key.min(0)
    _, first, col = np.unique(key[:, 0] * (key[:, 1].max() + 1) + key[:, 1], return_index=True, return_inverse=True)
    middle = (np.floor(points[first][:, [0, 2]] / step) + 0.5) * step
    low, high = np.full(len(first), np.inf), np.full(len(first), -np.inf)
    np.minimum.at(low, col, points[:, 1])
    np.maximum.at(high, col, points[:, 1])
    return np.column_stack([middle, low, high])


class Grid:
    """Cells of `cell` metres from `sw`. For each kind: the highest surface, and where something crosses gun height."""

    def __init__(self, ground, sw, ne, cell=1.0):
        self.ground, self.sw, self.cell = ground, np.array(sw), cell
        self.w, self.h = (int(round((ne[i] - sw[i]) / cell)) for i in (0, 1))
        self.top = {k: np.full(self.w * self.h, -np.inf, np.float32) for k in ('building', 'rock')}
        self.solid = {k: np.zeros(self.w * self.h, bool) for k in self.top}

    def add(self, name, tri, tm):
        k = kind(name)
        size = tri.max((0, 1)) - tri.min((0, 1))
        scale = np.linalg.norm(tm[:, :, :3], axis=1).max(1)
        if k is None or size[1] * scale.max() < 1.5 or max(size[0], size[2]) * scale.max() < 2:
            return
        # Only objects that reach into the map.
        reach = np.linalg.norm(np.abs(tri).max((0, 1))[[0, 2]]) * scale + size[1] * scale
        x, z = (tm[:, a, 3] - self.sw[i] for i, a in enumerate((0, 2)))
        keep = (x > -reach) & (z > -reach) & (x < self.w * self.cell + reach) & (z < self.h * self.cell + reach)
        tm, scale = tm[keep], scale[keep]
        if not len(tm):
            return
        step = (1.0 if max(size) > 200 else 0.5) * self.cell / max(1.0, float(np.quantile(scale, 0.9)))
        points = surface_points(tri, step * 0.8)
        cols = columns(points, step)
        lying = k == 'rock' or bool(HEAP.search(name))
        if len(cols) * step ** 2 * scale.max() ** 2 < 3:
            return  # a pole
        upright = tm[:, 1, 1] / np.linalg.norm(tm[:, 1, :3], axis=1) > 0.995
        for some, p in ((tm[upright], None), (tm[~upright], None if upright.all() else thin(points, step))):
            batch = max(1, 4_000_000 // len(cols if p is None else p))
            for i in range(0, len(some), batch):
                self._stamp(k, some[i:i + batch], cols, p, lying)

    def _stamp(self, k, tm, cols, points, lying):
        if points is None:
            x, z = (tm[:, a, :1] * cols[:, 0] + tm[:, a, 2:3] * cols[:, 1] + tm[:, a, 3:] for a in (0, 2))
            low, high = (tm[:, 1, 1:2] * cols[:, c] + tm[:, 1, 3:] for c in (2, 3))
        else:
            x, high, z = (tm[:, a, :3] @ points.T + tm[:, a, 3:] for a in range(3))
            low = high
        i, j = (np.floor((v - self.sw[n]) / self.cell).astype(np.int64) for n, v in enumerate((x, z)))
        ok = (i >= 0) & (j >= 0) & (i < self.w) & (j < self.h)
        at, low, high = (j * self.w + i)[ok], low[ok], high[ok]
        np.maximum.at(self.top[k], at, high.astype(np.float32))
        ground = self.ground.ravel()[at]
        if lying:
            crosses = high > ground + LEVEL
        elif points is None:
            crosses = (low < ground + LEVEL) & (high > ground + LEVEL)
        else:
            crosses = np.abs(high - ground - LEVEL) < LEVEL
        self.solid[k][at[crosses]] = True

    def heights(self, k):
        """Metres above the ground, 0 where nothing stands. Roofs count where walls enclose them, bridges and awnings do not."""
        top = np.where(np.isfinite(self.top[k]), self.top[k], -1e6).reshape(self.h, self.w) - self.ground
        solid = self.solid[k].reshape(self.h, self.w) & (top > LEVEL)
        over = (top > LEVEL) & ~solid
        # A cell with only a roof belongs to the house when walls stand on at least three of its four sides under that roof.
        sides = np.zeros(over.shape, np.int8)
        for turn in range(4):
            wall, roof = np.rot90(solid, turn), np.rot90(over, turn)
            seen = np.zeros(wall.shape, bool)
            for r in range(1, len(wall)):
                seen[r] = roof[r] & (wall[r - 1] | seen[r - 1])
            sides += np.rot90(seen, -turn)
        solid |= sides >= 3
        return np.where(solid, top, 0)
