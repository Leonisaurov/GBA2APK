#!/usr/bin/env python3
"""Original ARM/Thumb IRQ/return boundary witness for DMA open bus in mGBA."""
import argparse
import itertools
import runpy
import struct
from pathlib import Path

REF = runpy.run_path(str(Path(__file__).with_name("dma-writeonly-openbus-oracle.py")))
ROM, SINK, MARK, MODES = (REF[k] for k in ("ROM", "SINK", "MARK", "MODES"))
IRQ_HANDLER, SRC, DST = 0x7F800, 0x03001000, 0x02001004
SIGNAL, NEIGHBORS = 0xA3E57DB1, (0x9481B3C6, 0x61D87F08, 0xDE914730)
COLS = 9


def fixture(timer_irq=True):
    rom = bytearray(0x80000)
    emit = lambda at, value: struct.pack_into("<I", rom, at, value)
    emit(0, 0xEA00002E)
    rom[0xB2] = 0x96
    boot = [
        0xE321F0D2,  # IRQ mode, disabled.
        0xE59FD01C,  # IRQ stack top.
        0xE321F0DF,  # System mode, disabled.
        0xE59FD018,  # Main stack top.
        0xE59F0018,  # BIOS IRQ callback slot.
        0xE59F1018,  # handler ARM mode.
        0xE5801000,
        0xEA000047,  # 0xdc ->0x200
        0, 0, 0x03007FA0, 0x03007E00, 0x03007FFC, ROM + IRQ_HANDLER,
    ]
    struct.pack_into("<14I", rom, 0xC0, *boot)

    # mGBA's HLE BIOS saved original r0-r3, r12 and LR_irq on its stack.
    # Read but do not change that saved context. r2 is the test row's base.
    handler = [
        0xE5921004, 0xE2811001, 0xE5821004,  # exactly-one IRQ entry counter.
        0xE59D1014, 0xE2411004, 0xE5821008,  # architectural continuation PC.
        0xE14F1000, 0xE582100C,              # SPSR_irq with interrupted mode.
        0xE59F0018, 0xE1D010B0,              # IF before ACK.
        0xE5821010,
        0xE59F2010, 0xE3A03000, 0xE1C230B0,  # stop Timer0 while handling IRQ.
        0xE1C010B0, 0xE12FFF1E,
        0x04000202, 0x04000102,
    ]
    struct.pack_into("<18I", rom, IRQ_HANDLER, *handler)

    rows = []
    cols = COLS
    plans = [("dma-irq", *v) for v in itertools.product(MODES, range(4), (2, 4), (0, 1, 2, 4, 8))]
    plans += [("timer-irq", *v, 0) for v in itertools.product(MODES, range(4), (2, 4))]
    for slot, (kind, mode, channel, width, gap) in enumerate(plans):
        thumb = mode != "A"
        code = 0x68000 + slot*0x80 + (2 if mode == "T2" else 0)
        dma = 0x040000B0 + channel*12
        inquiry = 0x040000B0 + (channel ^ 1)*12
        ins = 2 if thumb else 4
        store = 0x601C if thumb else 0xE5834000
        read = 0x8801 if thumb else 0xE1D010B0
        nop = 0x46C0 if thumb else 0xE1A00000
        first, second = (0x2546, 0x26A7) if thumb else (0xE3A05046, 0xE3A060A7)
        tail = 0x4770 if thumb else 0xE12FFF1E
        ops = [store, *([nop]*gap), read, first, second, *([nop]*12), tail]
        struct.pack_into("<"+("H" if thumb else "I")*len(ops), rom, code, *ops)
        for im_enable in (False, True):
            row = len(rows)
            begin = 0x200 + row*0x180
            pc, pool = begin, begin + 0xD0

            def op(v):
                nonlocal pc
                emit(pc, v)
                pc += 4

            def lit(rd, val):
                nonlocal pool
                delta = pool - pc - 8
                assert 0 <= delta <= 0xFFF
                op(0xE59F0000 | rd << 12 | delta)
                emit(pool, val)
                pool += 4

            op(0xE321F0DF)
            lit(9, 0x04000200)
            lit(1, 0)
            op(0xE1C910B8)  # Clear IME from preceding case.
            lit(1, 0x3FFF)
            op(0xE1C910B2)  # ACK pending IF from preceding masked case.
            ie = 8 if kind == "timer-irq" else 1<<(8+channel)
            lit(1, ie)
            op(0xE1C910B0)  # IE
            lit(0, inquiry)
            lit(1, 0x02005491)  # write-only latch echo must be distinct.
            op(0xE5801000)
            lit(2, SINK + cols*4*row)
            lit(10, SRC)
            lit(1, SIGNAL)
            op(0xE58A1000)
            lit(10, DST-4)
            for j, guard in enumerate(NEIGHBORS):
                lit(1, guard)
                op(0xE58A1000 | j*4)
            lit(3, dma)
            lit(1, SRC)
            op(0xE5831000)
            lit(1, DST)
            op(0xE5831004)
            op(0xE2833008)
            ctl = 0x80000000 | (0x04000000 if width == 4 else 0)
            ctl |= (0x1400000 | 64) if kind == "timer-irq" else (0x40000000 | 1)
            lit(4, ctl)
            lit(8, ROM + code + int(thumb))
            lit(1, int(im_enable))
            op(0xE1C910B8)
            op(0xE321F05F)   # I clear, F set; ARM System.
            if kind == "timer-irq":
                lit(11, 0x04000100)
                lit(1, 0x00C0FF80 if timer_irq else 0x0080FF80)
                op(0xE58B1000)
            op(0xE1A0E00F)
            op(0xE12FFF18)
            op(0xE5821000)
            op(0xE321F0DF)
            op(0xE1D910B2)
            op(0xE5821020)
            if kind == "timer-irq":
                op(0xE3A01000)
                op(0xE1CB10B2)
            for j in range(3):
                op(0xE59A1000 | j*4)
                op(0xE5821000 | (5+j)*4)
            op(0xEA000000 | (((begin+0x180-pc-8)//4)&0xFFFFFF))
            assert pc <= begin+0xD0 and pool < begin+0x180
            rows.append((kind, mode, channel, width, gap, im_enable,
                         ROM+code+(1+gap)*ins, second&65535))

    begin = 0x200 + len(rows)*0x180
    final = [0xE59F2018, 0xE59F1018, 0xE5821000, 0xE59F1014, 0xE5821004,
             0xE3A01000, 0xEF030000, 0xEAFFFFFE, SINK+len(rows)*cols*4, *MARK]
    struct.pack_into("<11I", rom, begin, *final)
    return rom, rows


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("core")
    a = p.parse_args()
    rom, rows = fixture()
    raw = REF["snapshot"](a.core, rom)
    marker = struct.pack("<2I", *MARK)
    at = raw.find(marker)
    step = 4*COLS
    assert at >= len(rows)*step and raw.find(marker, at+1) == -1, "missing unique result marker"
    summary = {}
    for i, row in enumerate(rows):
        kind, mode, channel, width, gap, live, read_pc, pref = row
        offset = at-len(rows)*step+i*step
        seen, entries, resume, spsr, handler_if, g0, dest, g1, final_if = struct.unpack_from("<9I", raw, offset)
        expected_dst = SIGNAL if width == 4 else (NEIGHBORS[1]&0xFFFF0000)|(SIGNAL&0xFFFF)
        assert (g0,dest,g1) == (NEIGHBORS[0],expected_dst,NEIGHBORS[2]), (row, hex(g0),hex(dest),hex(g1))
        expected_if = 8 if kind == "timer-irq" else 1 << (8+channel)
        if live:
            assert (entries,spsr&255,handler_if,final_if) == (
                1,0x5F if mode == "A" else 0x7F,expected_if,0
            ), (row, entries, hex(resume), hex(spsr), hex(handler_if), hex(final_if))
            if kind == "timer-irq":
                # The interrupted continuation is the original LDRH, not an
                # instruction before DMA enabling nor a later load.
                assert resume == read_pc, (row, hex(resume), hex(read_pc))
                assert seen == pref, (row, hex(seen), hex(pref))
                key = "IRQ after DMA, before the exact next read: prefetch"
            else:
                before = gap >= (2 if mode == "A" else 4)
                ins = 4 if mode == "A" else 2
                assert read_pc - gap*ins <= resume <= read_pc + 4*ins and resume % ins == 0, (row, hex(resume), hex(read_pc))
                assert (resume <= read_pc) == before
                assert seen == (pref if gap else SIGNAL&65535), (row, hex(seen))
                key = "Own DMA IRQ precedes observation" if before else "Own DMA IRQ follows observation"
        else:
            assert (entries,resume,spsr,handler_if,final_if) == (0,0,0,0,expected_if), (
                row,entries,resume,spsr,handler_if,final_if
            )
            assert seen == (pref if gap else SIGNAL&65535), (row, hex(seen))
            key = "IME off, copy complete and IF pending"
        summary[key] = 1 + summary.get(key, 0)
    assert len(rows) == 288
    assert summary == {
        "IME off, copy complete and IF pending": 144,
        "IRQ after DMA, before the exact next read: prefetch": 24,
        "Own DMA IRQ follows observation": 64,
        "Own DMA IRQ precedes observation": 56,
    }, summary
    # Remove only the independent timer's IRQ bit (same running timer and DMA).
    # The IRQ witness must disappear although the qualified transfer remains.
    mutant, same_rows = fixture(timer_irq=False)
    assert same_rows == rows
    bad = REF["snapshot"](a.core, mutant)
    end = bad.find(marker)
    assert end >= len(rows)*step and bad.find(marker, end+1) == -1
    denied = 0
    for i, (kind, mode, channel, width, gap, live, read_pc, pref) in enumerate(rows):
        if kind == "timer-irq" and live:
            q = struct.unpack_from("<9I", bad, end-len(rows)*step+i*step)
            assert q[:5] == (SIGNAL&65535,0,0,0,0), q
            expected_dst = SIGNAL if width == 4 else (NEIGHBORS[1]&0xFFFF0000)|(SIGNAL&0xFFFF)
            assert q[5:] == (NEIGHBORS[0],expected_dst,NEIGHBORS[2],0), q
            denied += 1
    assert denied == 24
    print(f"mGBA DMA / IRQ boundary: {len(rows)} original rows, all exact destinations and guards")
    for key, n in sorted(summary.items()):
        print(f"  {n}: {key}")
    print("  24 negative controls: removing only Timer0 IRQ restores DMA read at the same PC")


if __name__ == "__main__":
    main()
