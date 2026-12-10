"""Produce an SRAM-active test variant of the pinned, redistributable CC0 fixture."""
import hashlib
import pathlib
import struct
import sys

source = pathlib.Path(sys.argv[1]).read_bytes()
assert hashlib.sha256(source).hexdigest() == "c1fe01752d4f5863d6e3e1a9866b061aaadf2927ccc3df31ba9ecbf4bc68fe9d"
assert len(source) == 32768 and struct.unpack_from("<I", source)[0] == 0xEA00002E

def branch(at, target):
    assert (target-at-8) % 4 == 0
    return 0xEA000000 | (((target-at-8)//4) & 0xFFFFFF)

# Enter fresh SRAM (one guest byte store) and place a marker in unused EWRAM.
# Original code resumes at the exact original header branch target.
shim = struct.pack("<10I",
    0xE59F0014, 0xE3A01053, 0xE5C01000,
    0xE59F000C, 0xE59F100C, 0xE5801000,
    branch(len(source)+24, 0xC0), 0x0E000000, 0x0203F000, 0x8A5F2ED3,
)
pathlib.Path(sys.argv[2]).write_bytes(struct.pack("<I", branch(0,len(source))) + source[4:] + shim)
