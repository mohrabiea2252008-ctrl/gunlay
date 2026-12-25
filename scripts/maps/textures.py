"""Reads War Thunder DxP2 texture packs. Everything stays in memory; the game install is only read."""
import ctypes
import struct
from pathlib import Path

from PIL import Image

BASE = 'content/base/res/locations_maps.dxp.bin'
HQ = 'content.hq/hq_tex/res/hq_tex_locations_maps.dxp.bin'
OODLE = 0x60
REVERSED_MIPS = 0x40000


def load_oodle(path):
    """Oodle is proprietary, so it is loaded in place from a game that ships it and never copied."""
    fn = ctypes.WinDLL(str(path)).OodleLZ_Decompress
    fn.restype = ctypes.c_int64
    fn.argtypes = ([ctypes.c_char_p, ctypes.c_int64, ctypes.c_void_p, ctypes.c_int64] + [ctypes.c_int] * 3
                   + [ctypes.c_void_p, ctypes.c_int64, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p,
                      ctypes.c_int64, ctypes.c_int])

    def decompress(raw, size):
        out = ctypes.create_string_buffer(size + 64)
        got = fn(raw, len(raw), out, size, 1, 0, 0, None, 0, None, None, None, 0, 3)
        if got != size:
            raise ValueError(f'Oodle returned {got}, expected {size}')
        return out.raw[:size]
    return decompress


def find_oodle(game):
    common = Path(game).parent
    hits = [p for pat in ('*/oo2core*.dll', '*/*/*/*/*/oo2core*.dll') for p in common.glob(pat)]
    if not hits:
        raise SystemExit('No oo2core DLL found next to the game; pass one with --oodle')
    return hits[0]


class Pack:
    def __init__(self, path, decompress):
        self.blob = Path(path).read_bytes()
        if self.blob[:4] != b'DxP2':
            raise SystemExit(f'{path} is not a DxP2 pack')
        self.decompress = decompress
        u32 = lambda o: struct.unpack_from('<I', self.blob, o)[0]
        cursor, self.entries = 0x48, {}
        heads, recs = u32(0x20) + 16, u32(0x30) + 16
        for i in range(u32(8)):
            end = self.blob.index(0, cursor)
            name = self.blob[cursor:end].decode().split('*')[0]
            cursor = end + 1
            h = self.blob[heads + i * 32:heads + (i + 1) * 32]
            offset, _ = struct.unpack_from('<II', self.blob, recs + i * 24 + 12)
            width, height = struct.unpack_from('<HH', h, 12)
            size, packed = struct.unpack_from('<II', h, 24)
            if size:
                self.entries[name] = dict(fmt=h[4:8], flags=struct.unpack_from('<I', h, 8)[0], comp=h[11], w=width, h=height, offset=offset, size=size, packed=packed)

    def image(self, name):
        """Largest mip as RGB, row 0 = first stored row."""
        e = self.entries[name]
        raw = self.blob[e['offset']:e['offset'] + e['packed']]
        if e['comp'] == OODLE:
            raw = self.decompress(raw, e['size'])
        elif e['comp']:
            raise ValueError(f"{name}: unknown compression {e['comp']:#x}")
        block = {b'DXT1': 8, b'DXT5': 16}[e['fmt']]
        top = (e['w'] // 4) * (e['h'] // 4) * block
        # Pillow's BCn ids: 1 = BC1 (DXT1), 3 = BC3 (DXT5).
        level = raw[-top:] if e['flags'] & REVERSED_MIPS else raw[:top]
        return Image.frombytes('RGBA', (e['w'], e['h']), level, 'bcn', (1 if block == 8 else 3,)).convert('RGB')
