#!/usr/bin/env python3
"""Observe who drives a write-only DMA address read after a real immediate transfer.

Only original generated guests, using the mGBA reference snapshot interface.
No production translator, ROM assets, or physical GBA claims.
"""
import argparse
import itertools
import runpy
import struct
from pathlib import Path

BASE = runpy.run_path(str(Path(__file__).with_name("dma-writeonly-openbus-oracle.py")))
ROM, SINK, MARK, MODES = (BASE[k] for k in ("ROM", "SINK", "MARK", "MODES"))
SRC, DST = 0x03001000, 0x02001004
SENT = (0x3FA57DB1, 0xA57916E4, 0x2AD943C6)
GUARDS = (0x9481B3C6, 0x61D87F08, 0xDE914730, 0xB9FC2A51)
PROGRAM = 0x02008841
SCENES = ("direct", "nop", "redirect")
STATES = ("off-fresh", "on", "off-revisit")


def fixture():
    rom = bytearray(0x80000)
    ins = lambda at, value: struct.pack_into("<I", rom, at, value)
    ins(0, 0xEA00002E)
    rom[0xB2] = 0x96
    ins(0xC0, 0xE321F0DF)
    ins(0xC4, 0xEA00000D)
    slots = list(itertools.product(MODES, SCENES, range(4), (2, 4), (1, 2)))
    rows = []
    dest_len = len(GUARDS)
    for slot, (mode, scene, ch, width, count) in enumerate(slots):
        thumb = mode != "A"
        pc_phase = 2 if mode == "T2" else 0
        code_start = 0x60000 + slot*0x40 + pc_phase
        io = 0x040000B0 + (ch ^ 1)*12  # Observe a *different* channel's SAD.
        dma = 0x040000B0 + ch*12
        codemod = 2 if thumb else 4
        store = 0x601C if thumb else 0xE5834000
        load = 0x8801 if thumb else 0xE1D010B0
        first, second = (0x2546, 0x26A7) if thumb else (0xE3A05046, 0xE3A060A7)
        tail = 0x4770 if thumb else 0xE12FFF1E
        nop = 0x46C0 if thumb else 0xE1A00000
        branch = 0xE000 if thumb else 0xEA000000
        middle = {"direct": [], "nop": [nop], "redirect": [branch, nop]}[scene]
        ops = [store, *middle, load, first, second, tail]
        struct.pack_into("<" + ("H" if thumb else "I")*len(ops), rom, code_start, *ops)
        for state in STATES:
            i = len(rows)
            begin = 0x100 + i*0x100
            pc, pool = begin, begin + 0xA0
            enabled = state == "on"
            # Deliberately vary the source between channels without hiding low/high halves.
            source = tuple(n ^ (ch*0x10101) for n in SENT)

            def op(v):
                nonlocal pc
                ins(pc, v)
                pc += 4

            def literal(r, v):
                nonlocal pool
                delta = pool - pc - 8
                assert 0 <= delta <= 0xFFF
                op(0xE59F0000 | (r << 12) | delta)
                ins(pool, v)
                pool += 4

            literal(0, io)
            literal(1, PROGRAM)
            op(0xE5801000)
            literal(2, SINK + i*(1+dest_len)*4)
            literal(5, SRC)
            literal(6, DST-4)
            for j, n in enumerate(source):
                literal(1, n)
                op(0xE5851000 | j*4)
            for j, n in enumerate(GUARDS):
                literal(1, n)
                op(0xE5861000 | j*4)
            literal(3, dma)
            op(0xE5835000)
            op(0xE2861004)  # DMA destination, just after lower guard.
            op(0xE5831004)
            op(0xE2833008)
            ctl = (0x8000 if enabled else 0) | (0x400 if width == 4 else 0)
            literal(4, (ctl << 16) | count)
            literal(8, ROM + code_start + int(thumb))
            op(0xE1A0E00F)
            op(0xE12FFF18)
            op(0xE5821000)
            literal(8, DST-4)  # The original guest body can change r6.
            for j in range(dest_len):
                op(0xE5981000 | j*4)
                op(0xE5821000 | (j+1)*4)
            op(0xEA000000 | (((begin+0x100-pc-8)//4)&0xFFFFFF))
            assert pc <= begin+0xA0 and pool < begin+0x100
            rows.append((mode, scene, ch, width, count, state, source, second & 0xFFFF,
                         ROM+code_start + (1+len(middle))*codemod))
    begin = 0x100 + len(rows)*0x100
    final = [0xE59F2018, 0xE59F1018, 0xE5821000, 0xE59F1014, 0xE5821004,
             0xE3A01000, 0xEF030000, 0xEAFFFFFE, SINK+len(rows)*(1+dest_len)*4, *MARK]
    struct.pack_into("<11I", rom, begin, *final)
    return rom, rows


def expected(row):
    _, _, _, width, count, state, source, pref, _ = row
    target = bytearray(struct.pack("<4I", *GUARDS))
    encoded = struct.pack("<3I", *source)
    last = int.from_bytes(encoded[(count-1)*width:count*width], "little") & 0xFFFF
    assert last not in (0, pref, PROGRAM & 0xFFFF)
    if state == "on":
        target[4:4+count*width] = encoded[:count*width]
    return pref, last, struct.unpack("<4I", target)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("core")
    args = p.parse_args()
    rom, rows = fixture()
    raw = BASE["snapshot"](args.core, rom)
    marker = struct.pack("<2I", *MARK)
    at = raw.find(marker)
    size = len(rows)*20
    assert at >= size and raw.find(marker, at+1) == -1, "missing unique result marker"
    definite = {"fetch": 0, "DMA": 0}
    revisits = {}
    keys = {}
    for i, row in enumerate(rows):
        got, *dst = struct.unpack_from("<5I", raw, at-size+i*20)
        pref, last, expected_dst = expected(row)
        mode, scene, channel, width, count, state = key = row[:6]
        assert tuple(dst) == expected_dst, (key, [hex(x) for x in dst], [hex(x) for x in expected_dst])
        # This claim is based on a fresh events/flow context, not the PC.
        # Later direct revisits intentionally remain unclassified authority.
        if scene == "direct" and state == "off-revisit":
            seen = "fetch" if got == pref else "DMA-like" if got == last else "other"
            revisits[(mode, seen)] = 1 + revisits.get((mode, seen), 0)
        else:
            writer = "DMA" if scene == "direct" and state == "on" else "fetch"
            assert got == (last if writer == "DMA" else pref), (
                key, writer, f"observed={got:04x}", f"prefetch={pref:04x}", f"DMA={last:04x}"
            )
            definite[writer] += 1
        keys.setdefault(row[:5], set()).add(row[-1])
    assert all(len(pcs)==1 for pcs in keys.values())
    assert len(keys) == 144 and sum(revisits.values()) == 48
    assert definite == {"fetch": 336, "DMA": 48}, definite
    print(f"mGBA scoped bus writer: {definite['fetch']} prefetch, {definite['DMA']} final DMA beat; exact transfer/guard controls in {len(rows)} cases")
    print("Same-PC disabled revisit diagnostic, no inferred authority:")
    for (mode, seen), count in sorted(revisits.items()):
        print(f"  {mode}: {seen} {count}")


if __name__ == "__main__":
    main()
