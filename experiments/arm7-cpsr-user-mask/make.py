"""ARMv4T CPSR write permissions, selected fields and predicates."""
import struct
import sys
from pathlib import Path

out, labels, marks = map(Path, sys.argv[1:])
seed, end = 0xBA7E12C9, 0x4A93E865
rom = bytearray(0x40004)
rom[0xB2] = 0x96
struct.pack_into("<I", rom, 0, 0xEA00007E)
pc = 0x200
rows = []


def emit(op):
    global pc
    struct.pack_into("<I", rom, pc, op)
    pc += 4


def encode_immediate(value):
    for n in range(16):
        shift = 2 * n
        rotated = ((value << shift) | (value >> (32 - shift))) & 0xFFFFFFFF
        if rotated < 256:
            return (n << 8) | rotated
    raise ValueError(hex(value))


def load(rd, value):
    emit(0xE3A00000 | (rd << 12) | (value & 255))
    for shift in (8, 16, 24):
        part = value & (255 << shift)
        if part:
            emit(0xE3800000 | (rd << 16) | (rd << 12) | encode_immediate(part))


def msr(fields, src, cond=14, immediate=False):
    op = (cond << 28) | 0x0120F000 | (fields << 16)
    emit(op | (0x02000000 | encode_immediate(src) if immediate else src))


def capture(rd):
    emit(0xE10F0000 | (rd << 12))  # MRS Rd,CPSR
    emit(0xE4870004 | (rd << 12))  # STR Rd,[r7],#4


msr(1, 0xDF, immediate=True)
load(7, 0x02003000)
load(4, seed)
emit(0xE4874004)
# System first, then User (a single privileged transition). Every System
# case resets the mask/mode without using an exception or touching banked SP.
for initial_mode in (0x1F, 0x10):
    if initial_mode == 0x10:
        msr(1, 0xD0, immediate=True)
    pairs = (
        (1, 0x5F, 1),  # rotated form unnecessary: c uses a low byte
        (8, 0x90000000, 1),  # f genuinely rotates non-zero operand
        (9, 0x5F, 1),  # immediate f+c clears flags
        (9, 0xC000001F, 1),  # ROR #2 carries both flag and control bits
        (9, 0x6000005F, 0),
        (2, 0, 0),
        (4, 0, 0),
        (6, 0, 1),
        (15, 0x9000009F, 0),
        (8, 0x30000000, 0),
    )
    for index, (field, value, imm) in enumerate(pairs):
        for flags in (1, 4, 10, 15):
            for cond in (0, 1, 14):  # EQ, NE, AL; NZCV inputs make both true/false
                if initial_mode == 0x1F:
                    msr(1, 0xDF, immediate=True)
                msr(8, flags << 28, immediate=True)
                form = ("register", "immediate")[imm]
                before = (flags << 28) | 0xC0 | initial_mode
                if not imm:
                    rs = 4 if flags & 1 else 12
                    load(rs, value)
                msr(field, value if imm else rs, cond, bool(imm))
                applies = cond == 14 or bool(flags & 4) == (cond == 0)
                writable = (0xF0000000 if field & 8 else 0) | (
                    0xDF if field & 1 and initial_mode == 0x1F else 0
                )
                expected = (before & ~writable) | (value & writable) if applies else before
                tag = f"{initial_mode:x}:{index}:{form}:nzcv{flags:x}:cond{cond:x}"
                capture(0)
                rows.append((tag, expected, expected >> 28))
                # Conditional consumer observes the LIVE flags, not just an
                # MRS/serialization value. Different exact masks are expected.
                emit(0xE3A01000)
                for i, pred in enumerate((4, 0, 2, 6)):  # MI, EQ, CS, VS
                    emit((pred << 28) | 0x03811000 | (8 >> i))
                emit(0xE4871004)
                # Bound straight-line blocks without altering conditions.
                emit(0xEAFFFFFF)
load(4, end)
emit(0xE4874004)
emit(0xEAFFFFFE)
out.write_bytes(rom)
labels.write_text("".join(f"{tag} {value:08x} {flags:08x}\n" for tag, value, flags in rows))
marks.write_text(f"{seed:08x} {end:08x} {2 * len(rows)}\n")
