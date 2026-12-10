"""Emit a single synthetic DPCM block decoder, no assembler or BIOS needed."""
from pathlib import Path
import struct
import sys

target, allocation, suffix = sys.argv[1:]
scratch, suffix = int(allocation, 0), int(suffix, 0)
if scratch not in (0x02002100, 0x020034c0) or suffix not in (0, 0x11):
    raise ValueError("unknown scratch or suffix variant")

image = bytearray(0x800)
def put(p, value):
    struct.pack_into("<I", image, p, value)
put(0, 0xea00002e)
image[0xb2] = 0x96
image[0x500:0x521] = bytes((82, 161, 240)) + bytes([suffix]) * 30
image[0x540:0x550] = bytes((n * abs(n)) & 255 for n in (*range(8), *range(-8, 0)))
p, pool = 0xc0, 0x600

def arm(*ops):
    global p
    for op in ops:
        put(p, op)
        p += 4

def lit(r, val):
    global pool
    arm(0xe59f0000 | r << 12 | (pool - p - 8))
    put(pool, val)
    pool += 4

def bne(target):
    arm(0x1a000000 | (((target - p - 8) // 4) & 0xffffff))

lit(4, 0x500 - (p + 12))
arm(0xe08f4004) # obtain input from the actual PC mapping
lit(5, scratch - 4)
lit(6, 0x540 - (p + 12))
arm(0xe08f6006)
lit(7, 0x1234abcd)
arm(0xe4857004, 0xe5857040) # STR canary before/after payload
arm(0xe4d43001, 0xe4c53001) # LDRB seed; STRB first output
arm(0xe4d41001, 0xe201000f) # second source byte, low nibble only
arm(0xe7d62000, 0xe0833002, 0xe4c53001) # LDRB delta, ADD, STRB
arm(0xe3a0701f)
pair = p
arm(0xe4d41001, 0xe1a00221) # upper nibble of next byte
arm(0xe7d62000, 0xe0833002, 0xe4c53001)
arm(0xe201000f, 0xe7d62000, 0xe0833002, 0xe4c53001)
arm(0xe2577001)
bne(pair)
# Encode 72-byte observation (4-byte canaries, 64-byte scratch) as a
# reversible black/white Mode 3 grid, using the common witness runner.
lit(4, 0x04000000)
lit(3, 0x0403)
arm(0xe1c430b0)
lit(4, scratch - 4)
lit(5, 0x06000000)
lit(6, scratch + 68)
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
