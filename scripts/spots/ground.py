"""Ground heights, the AI's roads and drawn obstacles of one map, and what can be seen across them."""
import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'height'))
import navmesh  # noqa: E402
from codec import unpack  # noqa: E402

# Height given to a building, wood or rock that the map image draws. The data does not state it.
OBSTACLE_HEIGHT = 8
POLY = np.dtype([('link', '<u4'), ('v', '<u2', 6), ('n', '<u2', 6), ('flags', '<u2'), ('count', 'u1'), ('area', 'u1')])
# Map images that draw buildings or rocks lighter than the ground instead of darker.
LIGHT = {'avg_alaska_town', 'avg_nuclear_incident', 'avg_lazzaro_italy_new_city', 'avg_guadalcanal', 'avg_greece',
         'avg_vietnam_hills', 'avg_tunisia_desert', 'avg_karpaty_passage', 'avg_korea_lake'}
# Dark roads that would pass for buildings, and buildings or woods drawn as hatching.
DARK_ROADS = {'avg_kursk_villages', 'avg_volokolamsk', 'avg_fulda', 'avg_soviet_suburban_snow', 'avg_poland_snow',
              'avg_western_europe'}
HATCHED = {'avg_karelia_forest_a', 'avg_mozdok', 'avg_abandoned_factory', 'avg_snow_alps'}
# Rocks, woods or buildings that differ from the ground in colour rather than brightness: (red, green, blue) -> mask.
COLOUR = {
    'avg_finland': lambda r, g, b: r > b + 8,
    'avg_european_fortress': lambda r, g, b: (r > g * 1.3) & (r < 115),
    'avg_sector_montmedy': lambda r, g, b: (g < r + 14) & (r < 75),
    'avg_soviet_range': lambda r, g, b: (b > r - 12) & (r < 85),
    'avg_vietnam_hills': lambda r, g, b: (r > g * 1.13) & (r < 92),
    'avg_tunisia_desert': lambda r, g, b: ((r - b < 33) & (r < 122)) | ((r - b < 40) & (r < 98)),
    'avg_guadalcanal': lambda r, g, b: (r > 136) & (r - b < 32) & (b < r),
    'avg_normandy': lambda r, g, b: (r - b < 22) & (r < 94) & (b < r + 2),
    'avg_maginot_rework': lambda r, g, b: (r > g * 1.2) & (r > 80),
    'avg_poland_snow': lambda r, g, b: r < 62,
    'avg_krymsk': lambda r, g, b: b > r - 4,
    'avg_falklands': lambda r, g, b: (b > r - 6) & (r > 40),
    'avg_ireland': lambda r, g, b: (r > g - 6) & (r < 88),
    'hvg_eastern_europe': lambda r, g, b: (g > r + 2) & (b < 42),
}
COLOUR_ONLY = {'avg_poland_snow'}  # its roads are as dark as woods, so brightness is no help
DARK_TOO = {'avg_vietnam_hills', 'avg_tunisia_desert', 'avg_korea_lake', 'avg_karpaty_passage'}


def road_polygons(level_file):
    """Convex polygons [n, 2] of the navigation mesh AI tanks drive on: mostly roads and open lanes."""
    found = []
    read = navmesh._verts

    def keep(tile):
        polys, verts = struct.unpack_from('<2i', tile, 24)
        v = np.frombuffer(tile, '<f4', verts * 3, navmesh.MESH_HEADER).reshape(-1, 3)
        p = np.frombuffer(tile, POLY, polys, navmesh.MESH_HEADER + verts * 12)
        found.extend(v[q['v'][:q['count']]][:, [0, 2]] for q in p if q['area'] >> 6 == 0)
        return read(tile)

    navmesh._verts = keep
    try:
        navmesh.ground_points(level_file.read_bytes())
    finally:
        navmesh._verts = read
    return found


class Ground:
    rays = 1440  # directions a view is worked out in

    def __init__(self, entry, public, level_file=None, water=None):
        meta = json.loads((public / 'data' / 'heights.json').read_text('utf8'))[entry['id']]
        self.h = unpack((public / meta['file'].lstrip('/')).read_bytes(), meta).astype(np.float32)
        self.sw, self.ne = np.array(meta['sw'], float), np.array(meta['ne'], float)
        self.spacing = (self.ne[0] - self.sw[0]) / (meta['w'] - 1)
        self.water = water
        self._drawing(entry, public)
        self._roads(level_file)

    def at(self, x, z):
        u = np.clip((x - self.sw[0]) / (self.ne[0] - self.sw[0]), 0, 1) * (self.h.shape[1] - 1)
        v = np.clip((z - self.sw[1]) / (self.ne[1] - self.sw[1]), 0, 1) * (self.h.shape[0] - 1)
        return ndimage.map_coordinates(self.h, [v, u], order=1, mode='nearest')

    def slope(self, x, z, d=5):
        gx = (self.at(x + d, z) - self.at(x - d, z)) / (2 * d)
        gz = (self.at(x, z + d) - self.at(x, z - d)) / (2 * d)
        return np.degrees(np.arctan(np.hypot(gx, gz)))

    def _drawing(self, entry, public):
        """Buildings, woods and rocks as the map image draws them: compact patches that stand out from their surroundings."""
        im = Image.open(public / entry['image'].lstrip('/')).convert('RGB')
        n = 2048 if entry['ne'][0] - entry['sw'][0] > 2100 else 1024
        im = im.resize((n, n), Image.BOX)
        a = np.asarray(im.convert('L'), np.float32)[::-1]  # row 0 is the south edge
        self.px = (entry['ne'][0] - entry['sw'][0]) / n
        self.isw = np.array(entry['sw'], float)
        size = max(3, int(90 / self.px) | 1)
        small = ndimage.median_filter(a[::4, ::4], size=max(3, size // 4 | 1))
        around = np.kron(small, np.ones((4, 4), np.float32))[:n, :n]
        mask = np.zeros_like(a, bool)
        if entry['id'] not in LIGHT | COLOUR_ONLY or entry['id'] in DARK_TOO:
            mask |= a < around * .78 - 4
            mask |= a < np.median(a) * .55
            wide = ndimage.median_filter(a[::16, ::16], size=int(700 / self.px / 16) | 1)
            mask |= a < np.kron(wide, np.ones((16, 16), np.float32))[:n, :n] * .72 - 4
        if entry['id'] in COLOUR:
            k = max(1, round(4 / self.px))
            mask |= COLOUR[entry['id']](*(ndimage.uniform_filter(c, k) for c in np.moveaxis(np.asarray(im, np.float32)[::-1], 2, 0)))
        if entry['id'] in LIGHT:
            mask |= a > around * 1.28 + 8
        def disc(metres):
            r = max(1, round(metres / self.px))
            return np.hypot(*np.mgrid[-r:r + 1, -r:r + 1]) <= r + .3

        if entry['id'] in HATCHED:
            mask = ndimage.binary_closing(mask, disc(5))
        # Drops roads and contour lines narrower than about 7 m, or 16 m where the roads are dark.
        mask = ndimage.binary_opening(mask, disc(8 if entry['id'] in DARK_ROADS - COLOUR_ONLY else 3.5))
        if self.water is not None:  # open water is dark too, and nothing blocks the view across it
            c = [self.isw[k] + (np.arange(n) + .5) * self.px for k in (0, 1)]
            mask &= self.at(*np.meshgrid(*c)) > self.water + .2
        self.mask = mask

    def drawn(self, x, z):
        i = np.clip(((x - self.isw[0]) / self.px).astype(int), 0, self.mask.shape[1] - 1)
        j = np.clip(((z - self.isw[1]) / self.px).astype(int), 0, self.mask.shape[0] - 1)
        return self.mask[j, i]

    def _roads(self, level_file):
        im = Image.new('1', self.mask.shape[::-1])
        self.polygons = 0
        if level_file and level_file.exists() and not level_file.stem.startswith('hvg_'):  # their first mesh ignores buildings
            draw = ImageDraw.Draw(im)
            for p in road_polygons(level_file):
                draw.polygon([tuple(q) for q in (p - self.isw) / self.px], fill=1)
                self.polygons += 1
        self.road = np.asarray(im)
        # A lane the AI drives is open ground whatever the drawing looks like.
        self.mask &= ~self.road

    def on_road(self, x, z):
        i = np.clip(((x - self.isw[0]) / self.px).astype(int), 0, self.mask.shape[1] - 1)
        j = np.clip(((z - self.isw[1]) / self.px).astype(int), 0, self.mask.shape[0] - 1)
        return self.road[j, i]

    def surface(self, x, z):
        return self.at(x, z) + OBSTACLE_HEIGHT * self.drawn(x, z)

    def seen_from(self, eye, eye_height, x, z, reach, obstacles):
        """Height above ground from which each point (x, z) and `eye` see each other. Infinite beyond `reach`."""
        n, dr = self.rays, 4.
        top = float(self.at(*np.array(eye)[:, None])[0]) + eye_height
        az = np.arange(n) * 2 * np.pi / n
        r = np.arange(1, int(reach / dr) + 1) * dr
        gx, gz = eye[0] + np.outer(np.cos(az), r), eye[1] + np.outer(np.sin(az), r)
        s = self.surface(gx, gz) if obstacles else self.at(gx, gz)
        steep = np.maximum.accumulate((s - top) / r, axis=1)
        dx, dz = x - eye[0], z - eye[1]
        d = np.hypot(dx, dz)
        # Ground closer than 4 m to the point is under the tank itself.
        k = np.floor((d - 4) / dr).astype(int) - 1
        a = np.round(np.arctan2(dz, dx) / (2 * np.pi) * n).astype(int) % n
        up = np.where(k >= 0, steep[a, np.clip(k, 0, len(r) - 1)], -9)
        out = top + up * d - self.at(x, z)
        return np.where(d > reach, np.inf, np.maximum(out, 0))

    def ray(self, a, b, height_a):
        """Exact check of one line over bare ground: the least height above b that sees `height_a` above a, and how far
        from b the ground that limits it lies."""
        a, b = np.array(a, float), np.array(b, float)
        d = float(np.hypot(*(b - a)))
        r = np.arange(4, d - 4 + 1e-6, 2.)
        if not len(r):
            return 0., None
        top = float(self.at(*a[:, None])[0]) + height_a
        s = (self.at(a[0] + (b[0] - a[0]) * r / d, a[1] + (b[1] - a[1]) * r / d) - top) / r
        i = int(np.argmax(s))
        return max(0., top + float(s[i]) * d - float(self.at(*b[:, None])[0])), d - float(r[i])


class Built(Ground):
    """Ground with the houses and rocks of public/buildings on it."""
    rays = 900  # 7 m apart at a kilometre, about one cell

    def __init__(self, entry, public, *rest):
        w, h = (int(np.ceil((entry['ne'][k] - entry['sw'][k]) / 2)) for k in (0, 1))
        raw = np.frombuffer(zlib.decompress((public / 'buildings' / f"{entry['id']}.bin").read_bytes()), np.uint8)
        self.house = raw[:w * h].reshape(h, w) * .5
        self.rock = raw[w * h:].reshape(h, w) * 1.
        self.bsw = np.array(entry['sw'], float)
        super().__init__(entry, public, *rest)

    def _cell(self, plane, x, z):
        i, j = ((x - self.bsw[0]) / 2).astype(int), ((z - self.bsw[1]) / 2).astype(int)
        ok = (i >= 0) & (j >= 0) & (i < plane.shape[1]) & (j < plane.shape[0])
        return np.where(ok, plane[np.clip(j, 0, plane.shape[0] - 1), np.clip(i, 0, plane.shape[1] - 1)], 0)

    def houses(self, x, z):
        return self._cell(self.house, x, z)

    def rocks(self, x, z):
        return self._cell(self.rock, x, z)

    def boulders(self, x, z):
        """Rock fields: the rocks and the gaps between them that no tank fits through."""
        if not hasattr(self, 'field'):
            r = self.rock > 1.5
            disc = np.hypot(*np.mgrid[-5:6, -5:6]) <= 5.3  # 10 m
            dense = ndimage.uniform_filter(r.astype(np.float32), 17) > .22
            self.field = (r | ndimage.binary_closing(r, disc) & dense).astype(np.uint8)
        return self._cell(self.field, x, z) > 0

    def surface(self, x, z):
        return self.at(x, z) + np.maximum(np.maximum(self.houses(x, z), self.rocks(x, z)), 8 * self.drawn(x, z))

    def ray(self, a, b, height_a, solid=False):
        """As for bare ground, or with the houses and rocks standing on it."""
        if not solid:
            return super().ray(a, b, height_a)
        a, b = np.array(a, float), np.array(b, float)
        d = float(np.hypot(*(b - a)))
        r = np.arange(4, d - 4 + 1e-6, 2.)
        if not len(r):
            return 0., None
        x, z = a[0] + (b[0] - a[0]) * r / d, a[1] + (b[1] - a[1]) * r / d
        top = float(self.at(*a[:, None])[0]) + height_a
        s = (self.at(x, z) + np.maximum(self.houses(x, z), self.rocks(x, z)) - top) / r
        i = int(np.argmax(s))
        return max(0., top + float(s[i]) * d - float(self.at(*b[:, None])[0])), d - float(r[i])
