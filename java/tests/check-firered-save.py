#!/usr/bin/env python3
"""Inspect a FireRed .sav produced by a test; never changes it."""
import argparse
import struct
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("save", type=Path)
parser.add_argument("--player", help="expected uppercase A–Z name")
args = parser.parse_args()
data = args.save.read_bytes()
if len(data) != 0x20000:
    raise SystemExit("Flash1M: se esperaban 128 KiB")

# FireRed reserves physical sectors 0–13 and 14–27 for alternating slots.
# Logical payload lengths from FireRed save section layout (not sector padding).
SIZES = (0xF24,) + (0xF80,) * 3 + (0xEE8,) + (0xF80,) * 8 + (0x7D0,)
valid = []
for slot in range(2):
    sectors = {}
    counters = set()
    for i in range(slot * 14, (slot + 1) * 14):
        at = i * 0x1000
        logical, checksum, signature, counter = struct.unpack_from("<HHII", data, at + 0xff4)
        if signature == 0x08012025:
            if not 0 <= logical < len(SIZES) or logical in sectors:
                break
            payload = data[at:at + SIZES[logical]]
            total = sum(word for (word,) in struct.iter_unpack("<I", payload)) & 0xffffffff
            if ((total + (total >> 16)) & 0xffff) != checksum:
                break
            sectors[logical] = payload
            counters.add(counter)
    else:
        if set(sectors) == set(range(14)) and len(counters) == 1:
            valid.append((counters.pop(), slot, sectors))
if not valid:
    raise SystemExit("No se escribió ningún slot con 14 sectores, sumas válidas y contador común")
counter, slot, sectors = max(valid, key=lambda candidate: candidate[0])
if args.player:
    if not 1 <= len(args.player) <= 7 or not all("A" <= ch <= "Z" for ch in args.player):
        parser.error("el nombre esperado debe tener de 1 a 7 caracteres A–Z")
    name = bytes(0xbb + ord(ch) - ord("A") for ch in args.player)
    if not sectors[0].startswith(name + b"\xff"):
        raise SystemExit("El nombre guardado no coincide")
print(f"PASS Flash1M: slot {slot + 1}, 14 sectores con sumas válidas, contador {counter}")
