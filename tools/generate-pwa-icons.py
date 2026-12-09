#!/usr/bin/env python3
"""Generate generic PNG icons using only the Python standard library."""
import struct, zlib
from pathlib import Path

def chunk(kind, data):
    return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data) & 0xffffffff)

def icon(size):
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            # A simple bright pulse mark, inset for maskable icons.
            xx, yy = x / size, y / size
            mark = (.27 < xx < .36 and .32 < yy < .68) or (.64 < xx < .73 and .32 < yy < .68) or (.35 <= xx <= .65 and .46 < yy < .54)
            pixels.extend((88, 239, 145, 255) if mark else (7, 17, 12, 255))
    raw = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(pixels, 9)) + chunk(b'IEND', b'')
    Path(f'web/icons/icon-{size}.png').write_bytes(raw)

for n in (180, 192, 512):
    icon(n)
