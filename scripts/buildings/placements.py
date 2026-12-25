"""Reads where a Dagor level places its objects: the "RIGz" block of levels/<id>.bin.

Follows RendInstGenData in prog/gameLibs/rendInst of github.com/GaijinEntertainment/DagorEngine. The first layer holds
what the game simulates. Later layers are decoration without collision, so they are left out.
"""
import struct
import sys
from pathlib import Path

import numpy as np
import zstandard

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'height'))
from hm2 import LEN_MASK, OODLE, ZSTD, find_block  # noqa: E402

CELL, POOL = 552, 32  # record sizes
POSITION_ONLY, PALETTE, NO_SEED = 1, 2, 4


def text(data, at):
    return data[at:data.index(b'\0', at)].decode()


def unpack(data, at, oodle):
    """One length-prefixed block, and where the next one starts."""
    head, = struct.unpack_from('<I', data, at)
    end = at + 4 + (head & LEN_MASK)
    body = data[at + 4:end]
    if head >> 30 == OODLE:
        body = oodle(body[4:], struct.unpack_from('<I', body)[0])
    elif head >> 30 == ZSTD:
        body = zstandard.ZstdDecompressor().decompressobj().decompress(body)
    return body, end


def placements(level_file, oodle):
    """[(object name, position only?, [n, 3, 4] matrices)] in world metres. Trees are the position-only objects."""
    block = find_block(Path(level_file).read_bytes(), b'RIGz')
    d, at = unpack(block, 0, oodle)
    d = d[4:]
    data = block[at + 4:at + 4 + (struct.unpack_from('<I', block, at)[0] & LEN_MASK)]

    cells, count = struct.unpack_from('<II', d, 8)
    across, down, per_cell, flags, seeds = struct.unpack_from('<iihBB', d, 24)
    x0, z0 = struct.unpack_from('<2f', d, 64)
    size = per_cell * struct.unpack_from('<f', d, 112)[0]
    pools, kinds = struct.unpack_from('<II', d, 128)
    if not flags & 1 or count != across * down:
        raise ValueError('unknown placement format')
    names = [text(d, struct.unpack_from('<I', d, pools + POOL * i + 8)[0]) for i in range(kinds)]
    traits = [struct.unpack_from('<I', d, pools + POOL * i + 24)[0] for i in range(kinds)]

    found = {}
    for c in range(count):
        low, rise, offset = struct.unpack_from('<hhi', d, cells + CELL * c + 24)
        first, last = (struct.unpack_from('<I', d, cells + CELL * c + 32 + 8 * i)[0] for i in (0, 64))
        if offset < 0 or first == last:
            continue
        raw, _ = unpack(data, offset, oodle)
        runs = np.frombuffer(d, '<u4', (last - first) // 4, first).reshape(-1, 2).tolist()

        def stride(kind, matrix):
            return (8 if traits[kind] & POSITION_ONLY else matrix) + (0 if traits[kind] & NO_SEED else 4 * seeds)
        # Matrices hold 16 bit numbers on older levels and 32 bit ones on newer levels.
        matrix = next((m for m in (24, 48) if sum(n * stride(k, m) for k, n in runs) == len(raw)), None)
        if matrix is None:
            raise ValueError(f'cell {c}: {len(raw)} bytes do not match its counts')
        at = 0
        for kind, n in runs:
            step = stride(kind, matrix)
            rows = np.frombuffer(raw, np.uint8, n * step, at).reshape(n, step)
            at += n * step
            if traits[kind] & POSITION_ONLY:
                v = rows[:, :8].copy().view('<i2')
                scale = (v[:, 3].astype('<u2') & (0xFFC0 if traits[kind] & PALETTE else 0xFFFF)) / 256
                tm = np.zeros((n, 3, 4))
                tm[:, [0, 1, 2], [0, 1, 2]] = scale[:, None]
                at_cell = v[:, :3] / 32767
            else:
                v = rows[:, :matrix].copy().view('<i2' if matrix == 24 else '<i4').reshape(n, 3, 4) / (1 if matrix == 24 else 65536)
                tm, at_cell = v / 256, v[:, :, 3] / 32767
            tm[:, :, 3] = at_cell * [size, rise or 8192, size] + [x0 + c % across * size, low, z0 + c // across * size]
            found.setdefault(kind, []).append(tm)
    return [(names[k], bool(traits[k] & POSITION_ONLY), np.concatenate(t)) for k, t in found.items()]
