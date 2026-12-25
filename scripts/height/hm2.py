"""Read the HM2 (detailed height map) block of a Dagor DBLD level file."""
import ctypes
import struct
from pathlib import Path

import numpy as np

OODLE, ZSTD = 2, 1  # block flags, top two bits of a block length
LEN_MASK = 0x3FFFFFFF


def load_oodle(dll_path):
    fn = ctypes.WinDLL(str(dll_path)).OodleLZ_Decompress
    fn.restype = ctypes.c_int64
    fn.argtypes = ([ctypes.c_char_p, ctypes.c_int64, ctypes.c_void_p, ctypes.c_int64] + [ctypes.c_int] * 3
                   + [ctypes.c_void_p, ctypes.c_int64, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                      ctypes.c_int64, ctypes.c_int])

    def decompress(src, size):
        out = ctypes.create_string_buffer(size + 64)
        got = fn(src, len(src), out, size, 1, 0, 0, None, 0, None, None, None, 0, 3)
        if got != size:
            raise ValueError(f'Oodle returned {got}, expected {size}')
        return out.raw[:size]
    return decompress


def find_block(buf, tag):
    if buf[:4] != b'DBLD':
        raise ValueError('not a DBLD level file')
    o = 12
    while o + 8 <= len(buf):
        size = struct.unpack_from('<I', buf, o)[0] & LEN_MASK
        if size < 4 or o + 4 + size > len(buf):
            raise ValueError(f'broken block at {o:#x}')
        if buf[o + 4:o + 8] == tag:
            return buf[o + 8:o + 4 + size]
        o += 4 + size
    raise ValueError(f'no {tag} block')


def _calc_layout(w, h, shift, sub):
    blocks = (w >> shift) * (h >> shift)
    levels = (w // sub).bit_length() - 1 if sub else 0
    hier = sum(4 ** i for i in range(levels)) * 16
    return blocks, blocks * 4, hier


def read_hm2(path, oodle):
    """Return (heights in metres as float32 [z][x], x0, z0, cell). Sample [j][i] sits at (x0 + i*cell, z0 + j*cell)."""
    b = find_block(Path(path).read_bytes(), b'\0HM2')
    cell, h_min, h_scale, x0, z0, wv, hv = struct.unpack_from('<5f2I', b, 0)
    version, w, h = wv >> 24, wv & 0xFFFFFF, hv & 0x7FFFFFFF
    if version != 2:
        raise ValueError(f'HM2 version {version} not supported')
    chunk, = struct.unpack_from('<I', b, 44)
    shift, sub = chunk & 0xFF, (1 << ((chunk >> 8) & 0xF)) if chunk & 0xF00 else 0
    chunk &= ~0xFFF
    blocks, info_size, hier = _calc_layout(w, h, shift, sub)
    size = 1 << (2 * shift)
    pos = 48

    def next_block(raw_size):
        nonlocal pos
        head, = struct.unpack_from('<I', b, pos)
        body = b[pos + 4:pos + 4 + (head & LEN_MASK)]
        pos += 4 + len(body)
        fmt = head >> 30
        if fmt == OODLE:
            return oodle(body, raw_size)
        if fmt == ZSTD:
            import zstandard
            return zstandard.ZstdDecompressor().decompress(body, max_output_size=raw_size)
        raise ValueError(f'unknown block format {fmt}')

    # Layout: block info, then variance bytes, then the min/max pyramid (which pads to 16 in memory only).
    if chunk == 0:
        raw = next_block(info_size + blocks * size + hier)
        info, var = raw[:info_size], raw[info_size:info_size + blocks * size]
        tail = raw[info_size + blocks * size:]
    else:
        raw = next_block(info_size + hier)
        info, tail = raw[:info_size], raw[info_size:]
        per = chunk >> (2 * shift)
        var = b''.join(next_block((min(blocks, a + per) - a) * size) for a in range(0, blocks, per))
    if any(b[pos:]):  # zero padding is normal
        raise ValueError(f'{len(b) - pos} unread bytes')

    info = np.frombuffer(info, '<u2').reshape(blocks, 2).astype(np.uint32)
    var = np.cumsum(np.frombuffer(var, np.uint8).reshape(blocks, size), axis=1, dtype=np.uint8).astype(np.uint32)
    px = info[:, :1] + (var * info[:, 1:] + 127) // 255
    n = 1 << shift
    px = px.reshape(h >> shift, w >> shift, n, n).transpose(0, 2, 1, 3).reshape(h, w)

    # The pyramid's top node holds the min and max of each quadrant: an independent check of the decode.
    if hier:
        top = np.frombuffer(tail[:16], '<u2')
        for q in range(4):
            y, x = (q >> 1) * h // 2, (q & 1) * w // 2
            part = px[y:y + h // 2 + 1, x:x + w // 2 + 1]
            if (int(part.min()), int(part.max())) != (int(top[q]), int(top[4 + q])):
                raise ValueError(f'quadrant {q} min/max {part.min()},{part.max()} != stored {top[q]},{top[4 + q]}')
    return (h_min + px * (h_scale / 65535)).astype(np.float32), x0, z0, cell
