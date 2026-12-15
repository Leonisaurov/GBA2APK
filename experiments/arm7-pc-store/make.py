"""Synthetic ARM7TDMI instruction-address witness: PC source in STR/STM."""
import struct
import sys
from pathlib import Path

out, labels, marks = map(Path, sys.argv[1:4])
entry = int(sys.argv[4], 0)
rom = bytearray(0x40004)
rom[0xB2] = 0x96
struct.pack_into("<I", rom, 0, 0xEA000000 | ((entry - 8) >> 2))
pc = entry
model = []


def emit(op):
    global pc
    struct.pack_into("<I", rom, pc, op)
    pc += 4


def immediate(value):
    for n in range(16):
        shift = n * 2
        rotated = ((value << shift) | (value >> (32 - shift))) & 0xFFFFFFFF
        if rotated < 256:
            return n << 8 | rotated
    raise ValueError(hex(value))


def load(rd, value):
    emit(0xE3A00000 | (rd << 12) | (value & 255))
    for shift in (8, 16, 24):
        if (part := value & (255 << shift)):
            emit(0xE3800000 | (rd << 16) | (rd << 12) | immediate(part))


def record(rd):
    emit(0xE4870004 | rd << 12)  # STR Rd,[r7],#4


scratch = (0x02007000, 0x03006000)
forms = (
    # name, bits before condition, addressed words relative to anchor, written-back offset
    ("str-pre-plus", 0x0581F004, (4,), 0),
    ("str-pre-minus-wb", 0x0521F004, (-4,), -4),
    ("str-post-plus", 0x0481F004, (0,), 4),
    ("str-post-minus-register", 0x0601F003, (0,), -4),
    ("stmia-wb", 0x08A18020, (0, 4), 8),
    ("stmib-wb", 0x09A18020, (4, 8), 8),
    ("stmda-wb", 0x08218020, (-4, 0), -8),
    ("stmdb-wb", 0x09218020, (-8, -4), -8),
)
probe_offsets = (-8, -4, 0, 4, 8)
emit(0xE321F0DF)  # System mode; no IRQ/FIQ
load(7, 0x02003000)
load(4, 0xBA7E12C9)
record(4)
for anchor in scratch:
    for name, word, writes, writeback in forms:
        for cond, z in ((14, False), (0, True), (0, False), (1, False), (1, True)):
            emit(0xEAFFFFFF)  # branch to next word: bounded block per independent case
            load(1, anchor)
            load(3, 4)
            load(5, 0x1065AB20)
            initial = {offset: 0x25408000 + 16 * i for i, offset in enumerate(probe_offsets)}
            for offset, value in initial.items():
                load(4, value)
                emit((0xE5014000 if offset < 0 else 0xE5814000) | abs(offset))
            emit(0xE328F000 | immediate(0x40000000 if z else 0))  # MSR CPSR_f,#value
            address = 0x08000000 + pc
            emit(cond << 28 | word)
            # The neighboring architectural MOV read of R15 is +8, not the
            # separately phased STR/STM capture of R15 at the memory write.
            emit(0xE1A00000)  # Distinguish saved words numerically, too.
            emit(0xE1A0200F)  # MOV r2,pc
            applies = cond == 14 or z == (cond == 0)
            expected = dict(initial)
            if applies:
                if len(writes) == 2:
                    expected[writes[0]] = 0x1065AB20
                expected[writes[-1]] = address + 12
            record(1)
            record(2)
            load(1, anchor)
            for offset in probe_offsets:
                emit((0xE5114000 if offset < 0 else 0xE5914000) | abs(offset))
                record(4)
            model.append((f"{anchor:08x}:{name}:{cond:x}:{int(z)}",
                          [anchor + (writeback if applies else 0), address + 16]
                          + [expected[o] for o in probe_offsets]))
load(4, 0x4A93E865)
record(4)
emit(0xEAFFFFFE)
out.write_bytes(rom)
labels.write_text("".join(case + " " + " ".join(f"{value:08x}" for value in row) + "\n"
                          for case, row in model))
marks.write_text(f"ba7e12c9 4a93e865 {len(model) * 7}\n")
