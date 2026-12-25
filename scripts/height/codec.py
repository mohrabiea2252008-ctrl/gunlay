"""The packed form of public/height/<id>.bin. loadHeight in src/data/load.ts reads the same form.

Heights are whole steps of 2 cm above `min` in heights.json, so they are at most 1 cm off. Each sample is stored as its
difference from west + south - southwest (samples outside the grid count as 0) modulo 65536, folded to an unsigned 16 bit number
(0, -1, 1, -2, ... become 0, 1, 2, 3, ...). All low bytes come first, then all high bytes, the whole zlib compressed.
"""
import zlib

import numpy as np

STEP = 0.02


def pack(heights, lo):
    steps = np.round((np.asarray(heights, float) - lo) / STEP).astype(np.int32)
    p = np.pad(steps, ((1, 0), (1, 0)))
    diff = (p[1:, 1:] - p[1:, :-1] - p[:-1, 1:] + p[:-1, :-1]).astype(np.int16).astype(np.int32)
    if steps.min() < 0 or steps.max() > 65535:
        raise ValueError('heights do not fit in 16 bits')
    raw = ((diff << 1) ^ (diff >> 31)).astype('<u2').tobytes()
    return zlib.compress(raw[::2] + raw[1::2], 9)


def unpack(data, meta):
    """Heights in metres, [row from the south][column from the west]. `meta` is the entry in heights.json."""
    shape = meta['h'], meta['w']
    low, high = np.frombuffer(zlib.decompress(data), np.uint8).reshape(2, -1).astype(np.int32)
    folded = (low | high << 8).reshape(shape)
    diff = (folded >> 1) ^ -(folded & 1)
    return meta['min'] + (diff.cumsum(0).cumsum(1) & 65535) * STEP
