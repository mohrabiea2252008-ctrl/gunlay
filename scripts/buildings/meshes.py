"""Reads the collision meshes of placed objects ("<object>_collision" in the game's res/*.grp packs).

These are the shapes shells hit. The stream follows collResStream.h and bvhIO.cpp of the public Dagor Engine source.
"""
import mmap
import struct
from pathlib import Path

import numpy as np
import zstandard

COLLISION = 0xACE50000
LEN_MASK = 0x3FFFFFFF
TRACEABLE = 1
FULL, SHORT, SHORT_FLIP, EMPTY = 0, 0xFE, 0xFD, 0xFF  # markers of a leaf; other bytes count the children of a node


def signed(v):
    return v - 8192 if v & 4096 else v


class Meshes:
    def __init__(self, game):
        self.where, self.packs, self.cache = {}, [], {}
        # Later folders replace objects of earlier ones, as the game's patch folder does.
        for folder in ('content/base/res', 'content/pkg_infantry/res', 'patch/content/base/res', 'patch/content/pkg_infantry/res'):
            for path in sorted((Path(game) / folder).glob('*.grp')):
                with path.open('rb') as f:
                    self._index(mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ))

    def _index(self, b):
        if b[:4] not in (b'GRP2', b'GRP3'):
            return
        self.packs.append(b)
        names, _ = struct.unpack_from('<II', b, 16)
        table, count = struct.unpack_from('<II', b, 32)
        for i in range(count):
            kind, offset, res = struct.unpack_from('<IIH', b, table + 12 * i)
            if kind == COLLISION and offset:
                at, = struct.unpack_from('<i', b, names + 4 * res)
                if at >= 0:
                    self.where[b[at:b.find(b'\0', at)].decode()] = b, offset

    def triangles(self, name):
        """[n, 3, 3] corners in the object's own frame, or None when the game gives the object no collision."""
        if name not in self.cache:
            at = self.where.get(f'{name}_collision')
            self.cache[name] = self._read(*at) if at else None
        return self.cache[name]

    @staticmethod
    def _read(b, at):
        label, head = struct.unpack_from('<II', b, at)
        if label != COLLISION | 3:
            raise ValueError(f'collision format {label:#x}')
        d = b[at + 8:at + 8 + (head & LEN_MASK)]
        if head >> 30 == 1:
            d = zstandard.ZstdDecompressor().decompressobj().decompress(d)
        elif head >> 30:
            raise ValueError('unknown compression')
        nodes, tms, itms, rels = struct.unpack_from('<4I', d, 64)
        flags = [struct.unpack_from('<BH', d, 108 + 8 * i + 5) for i in range(nodes)]
        rec = 108 + 8 * nodes
        tm = np.frombuffer(d, '<f4', 12 * tms, rec + 48 * nodes).reshape(tms, 4, 3)
        at = rec + 48 * nodes + 48 * (tms + itms + rels)
        out = []
        for i in range(nodes):
            faces, = struct.unpack_from('<I', d, rec + 48 * i + 4)
            behaviour, = struct.unpack_from('<H', d, rec + 48 * i + 8)
            if not faces:
                box = d[rec + 48 * i + 19] == 2 and behaviour & TRACEABLE
                if box:
                    out.append(box_faces(np.frombuffer(d, '<f4', 6, rec + 48 * i + 20).reshape(2, 3)) @ tm[i, :3] + tm[i, 3])
                continue
            tri, at = chunk(d, at)
            if len(tri) * 3 != faces:
                raise ValueError('triangle count differs from the record')
            if behaviour & TRACEABLE:
                out.append(tri @ tm[i, :3] + tm[i, 3])
        return np.concatenate(out) if out else None


def box_faces(lim):
    c = np.array([[lim[k >> a & 1][a] for a in range(3)] for k in range(8)])
    quads = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    return np.array([c[[q[0], q[a], q[a + 1]]] for q in quads for a in (1, 2)])


def chunk(d, at):
    """Triangles of one mesh node and the offset behind it."""
    inverse, low = np.frombuffer(d, '<f4', 6, at + 12).reshape(2, 3)
    at += 36
    magic, version, stride, _, tree, count = struct.unpack_from('<4sHBBII', d, at)
    if magic != b'dBLi' or stride != 8 or version > 2:
        raise ValueError('unknown mesh stream')
    at += 40
    edges = version > 1 and struct.unpack_from('<I', d, at)[0] & 1
    at += 4 * (version > 1)
    v = np.frombuffer(d, '<u8', count, at)
    verts = np.stack([v >> np.uint64(s) & np.uint64(0x1FFFFF) for s in (0, 21, 42)], 1) / 32 * inverse + low
    at += 8 * count
    faces, leaves, left = [], 0, tree
    open_nodes = []
    while left > 0 or open_nodes:
        mark = d[at]
        at += 1
        if mark in (FULL, SHORT, SHORT_FLIP, EMPTY):
            left -= 28
            leaves += 1
            short = mark in (SHORT, SHORT_FLIP)
            w0, w1 = struct.unpack_from('<II', d, at)
            w2, w3 = (0, 0) if short else struct.unpack_from('<II', d, at + 8)
            at += 8 if short else 16
            if mark != EMPTY:
                a = w1 & 0xFFFFFF
                o1, o2, o3 = signed(w0 & 8191), signed(w0 >> 13 & 8191), signed((w0 >> 26 & 31) | (w1 >> 24) << 5)
                faces.append((a, a + o1, a + o2))
                if o3 != o2:
                    faces.append((a + o1, a + o2, a + o3))
                p1, p2, p3 = signed(w2 >> 16 & 8191), signed(w3 & 8191), signed(w3 >> 13 & 8191)
                if p1 != p2:
                    a += w2 & 0xFFFF
                    faces.append((a, a + p1, a + p2))
                    if p3 != p2:
                        faces.append((a + p1, a + p2, a + p3))
            while open_nodes:
                open_nodes[-1] -= 1
                if open_nodes[-1]:
                    break
                open_nodes.pop()
        else:
            left -= 16
            open_nodes.append(mark)
    if left:
        raise ValueError('mesh tree does not match its header')
    return verts[np.array(faces, int).reshape(-1, 3)], at + (2 * leaves if edges else 0)
