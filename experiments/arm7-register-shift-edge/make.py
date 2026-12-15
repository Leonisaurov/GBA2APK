"""Synthetic ARM7TDMI register-shift: all byte amounts with high Rs bits set."""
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


def shift_ref(value, amount, kind, carry):
    mask = 0xFFFFFFFF
    if not amount:
        return value, carry
    if kind == 0:
        return (value << amount) & mask, (value >> (32 - amount)) & 1 if amount <= 32 else 0
    if kind == 1:
        return value >> amount, (value >> (amount - 1)) & 1
    if kind == 2:
        signed = value - (1 << 32) if value >> 31 else value
        return (signed >> amount) & mask, (signed >> (amount - 1)) & 1
    k = amount % 32
    result = ((value >> k) | (value << (32 - k))) & mask
    return result, result >> 31


emit(0xE321F0DF)  # System mode; no IRQ/FIQ.
load(7, 0x02003000)
load(4, 0xBA7E12C9)
record(4)
value = 0x81000001 if entry == 0x240 else 0x40800002
for kind in range(4):
    for q in (0, 1):
        load(1, value)
        load(3, 0x100)  # rs[7:0] = 0 to start; bit 8 must be ignored.
        loop = pc
        load(2, 0x33)
        emit(0xE328F000 | immediate(0x10000000 | (q << 29)))  # V=1; C varies
        emit(0xE1B02311 | (kind << 5))  # MOVS r2, r1, shift r3.
        emit(0xE10F4000)  # MRS r4,CPSR
        record(2)
        record(4)
        record(3)
        emit(0xE2833001)  # ADD r3,r3,#1
        emit(0xE3530000 | immediate(0x200))  # CMP r3,#0x200
        emit(0x1A000000 | (((loop - pc - 8) >> 2) & 0xFFFFFF))
        for a in range(256):
            result, carry = shift_ref(value, a, kind, q)
            p = (result & 0x80000000) | ((result == 0) << 30) | (carry << 29) | 0x100000DF
            model.append((f"{value:x}:{kind}:{q}:{a}", [result, p, a + 256]))
load(4, 0x4A93E865)
record(4)
emit(0xEAFFFFFE)
out.write_bytes(rom)
labels.write_text("".join(case + " " + " ".join(f"{value:08x}" for value in row) + "\n"
                          for case, row in model))
marks.write_text(f"ba7e12c9 4a93e865 {len(model) * 3}\n")
