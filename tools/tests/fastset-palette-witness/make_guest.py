"""Reference fixture for FastSet RGB555 fill, source is the last word."""
from pathlib import Path
import struct
import sys

target, isa, boundary = sys.argv[1:]
if isa not in ("arm", "thumb") or boundary not in ("0", "1"):
    raise ValueError("invalid mode")
ram = 0x050003e0 if boundary == "1" else 0x05000004
image = bytearray(0x800)
def put(p, x, half=False):
    struct.pack_into("<H" if half else "<I", image, p, x)
put(0, 0xea00002e)
image[0xb2] = 0x96
put(0x7fc, 0x05c201e0)
p, pool = 0xc0, 0x600
def arm(*ops):
    global p
    for op in ops:
        put(p, op)
        p += 4
def lit(r, value):
    global pool
    arm(0xe59f0000 | (r << 12) | (pool - p - 8))
    put(pool, value)
    pool += 4
def pc_add(r, o):
    lit(r, o - p - 12)
    arm(0xe08f0000 | (r << 12) | r)
def bne(o):
    arm(0x1a000000 | (((o - p - 8) // 4) & 0xffffff))

lit(4, ram - 2)
lit(3, 0x55aa)
arm(0xe1c430b0)
if boundary == "0":
    lit(4, ram + 32)
    lit(3, 0x1234)
    arm(0xe1c430b0)
pc_add(0, 0x7fc)
lit(1, ram)
lit(2, 0x01000008)
if isa == "arm":
    arm(0xef0c0000)
else:
    pc_add(4, 0x181)
    pc_add(5, 0x200)
    arm(0xe12fff14)
    put(0x180, 0xdf0c, True)
    put(0x182, 0x4728, True)
    p = 0x200

lit(4, 0x04000000)
lit(3, 0x0403)
arm(0xe1c430b0)
# Witness runner expects 36 rows; snapshot the PRAM mirror if the
# display walks beyond its physical end, but assert only mapped cells.
lit(4, ram - 2)
lit(5, 0x06000000)
lit(6, ram - 2 + 72)
lit(8, 0x7fff)
row = p
arm(0xe0d430b2, 0xe1a01005, 0xe3a02001, 0xe3a00010)
bit = p
arm(0xe1130002, 0x03a0c000, 0x11a0c008, 0xe0c1c0b2, 0xe1a02082, 0xe2500001)
bne(bit)
arm(0xe2855e1e, 0xe1540006)
bne(row)
arm(0xeafffffe)
Path(target).write_bytes(image)
