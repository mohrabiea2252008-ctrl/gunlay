"""Ground points from the navigation mesh stored in a Dagor level: an independent record of where the ground is.

The mesh is what AI vehicles and soldiers walk on. It was baked from the terrain plus solid objects, so most of its
vertices lie on bare ground (a little above, because it is built from 0.25 m voxels) and some on bridges and floors.
Layouts follow loadNavMesh in prog/gameLibs/pathFinder of github.com/GaijinEntertainment/DagorEngine.
"""
import struct

import numpy as np
import zstandard

from hm2 import LEN_MASK, find_block

MESH_HEADER = 100


def _verts(tile):
    """All base and detail vertices [x, y, z] of one Detour tile (version 7, 64-bit refs)."""
    if tile[:4] != b'VAND':
        raise ValueError('not a Detour tile')
    polys, verts, links, details, dverts = struct.unpack_from('<5i', tile, 24)
    a = np.frombuffer(tile, '<f4', verts * 3, MESH_HEADER)
    at = MESH_HEADER + verts * 12 + polys * 32 + links * 16 + details * 12
    return np.concatenate([a, np.frombuffer(tile, '<f4', dverts * 3, at)]).reshape(-1, 3)


def _tiles(buf, at, count):
    out = []
    for _ in range(count):
        size, = struct.unpack_from('<i', buf, at + 8)
        if not size:
            break
        out.append(_verts(buf[at + 12:at + 12 + size]))
        at += 12 + size
    return out


def _unzstd(b):
    return zstandard.ZstdDecompressor().decompressobj().decompress(b)


def ground_points(level_bytes):
    """[n, 3] array of x, y, z, or None when the level has no navigation mesh."""
    def block(tag):
        try:
            return find_block(level_bytes, tag)
        except ValueError:
            return None

    b = block(b'Lnav')
    if b:
        return _verts(_unzstd(b[4:])).astype(float)
    b = block(b'Lnv2')
    if b:
        raw = _unzstd(b[4:])
        return np.concatenate(_tiles(raw, 32, struct.unpack_from('<i', raw, 28)[0])).astype(float)
    b = block(b'Lnvs')
    if not b:
        return None
    # Several named meshes in the bucket format; the first covers the level.
    at = 12 + struct.unpack_from('<i', b, 8)[0]
    at = (at + 3) & ~3
    at = b.index(b'Lnv3', at) + 4
    if struct.unpack_from('<I', b, at)[0] != 0x80000000:
        raise ValueError('navigation mesh is not in bucket format')
    at += 4 + 28 + 52
    at += 4 + 4 * struct.unpack_from('<i', b, at)[0]  # object name hashes
    at += 4 + struct.unpack_from('<i', b, at)[0]  # zstd dictionary, only for the tile cache
    buckets, = struct.unpack_from('<i', b, at)
    at += 4
    out = []
    for _ in range(buckets):
        end = at + 20 + (struct.unpack_from('<I', b, at + 16)[0] & LEN_MASK)
        cached, = struct.unpack_from('<i', b, at + 20)
        p = at + 24
        for _ in range(cached):
            p += 4 + struct.unpack_from('<i', b, p)[0]
        raw = _unzstd(b[p + 4:end])
        out += _tiles(raw, 4, struct.unpack_from('<i', raw, 0)[0])
        at = end
    return np.concatenate(out).astype(float)
