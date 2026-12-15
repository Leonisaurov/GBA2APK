#!/usr/bin/env python3
"""Original GBA SAD/DAD guest, optional mGBA reference; no compiler admission.

Observe three execution regions, byte/halfword/word lanes, two replacements of
the same RAM code, and a preceding DMA beat that can supersede prefetch. It
does not assert a physical GBA's timing, behavior on wider/beyond-port I/O,
or runtime support for arbitrary installed code.
"""
import argparse
import ctypes as c
import itertools
import struct

ROM = 0x08000000
SINK = 0x02020000
DMA_SRC = 0x02001000
DMA_DST = 0x02001004
BUS_WORD = 0xAEC41DB9
GUARD = 0x191FA073
MARK = (0xCA71C7E1, 0xAB1549F2)
REGIONS = {"ROM": ROM, "EWRAM": 0x02004000, "IWRAM": 0x03004000}
MODES = ("A", "T0", "T2")


def fixture():
    rom = bytearray(0x80000)
    ins = lambda at, value: struct.pack_into("<I", rom, at, value)
    ins(0, 0xEA00002E)
    rom[0xB2] = 0x96
    ins(0xC0, 0xE321F0DF)  # System; IRQ/FIQ disabled.
    ins(0xC4, 0xEA00000D)  # B 0x100.
    cases = []
    observations = []
    # The memory rows cover every byte lane and three widths, keeping selected
    # DMA register, executed PC alignment, and chosen prefetch colors independent.
    for region, mode, width, lane, ch, is_dst, color in itertools.product(
        REGIONS, MODES, (1, 2, 4), range(4), range(4), (0, 1), (0, 1)
    ):
        cases.append((region, mode, width, lane, ch, is_dst, color, None))
    for region, mode in itertools.product(REGIONS, MODES):
        cases.append((region, mode, 2, 0, 0, 0, 0, "branch"))
    for mode, enabled in itertools.product(MODES, (False, True)):
        cases.append(("ROM", mode, 2, 0, 0, 0, 0, enabled))
    for i, config in enumerate(cases):
        region, mode, width, lane, ch, is_dst, color, context = config
        dma = context if isinstance(context, bool) else None
        thumb = mode != "A"
        phase = 2 if mode == "T2" else 0
        begin = 0x100 + 0x100 * i
        if begin + 0x100 > len(rom):
            raise AssertionError("original ROM fixture overflow")
        address = 0x040000B0 + ch * 12 + is_dst * 4
        limit = begin + 0xC0
        # Both DMA twins for a mode execute at exactly the same ROM PC.
        template = limit if dma is None else 0x7F000 + MODES.index(mode)*0x40
        if region == "ROM":
            dest = ROM + template
        else:
            dest = REGIONS[region]
        cpu = begin
        pool = begin + 0x80

        def op(v):
            nonlocal cpu
            ins(cpu, v)
            cpu += 4

        def literal(reg, v):
            nonlocal pool
            delta = pool - cpu - 8
            assert 0 <= delta <= 0xFFF
            op(0xE59F0000 | (reg << 12) | delta)
            ins(pool, v)
            pool += 4

        # Write a distinctive address, so neither zero nor an accidental
        # equality with a prefetch byte is sufficient proof.
        echo = 0x030043D9 if is_dst else 0x020057E9
        literal(0, address + lane)
        literal(2, SINK + i * 8)
        literal(3, address)
        literal(1, echo)
        op(0xE5831000)
        if region != "ROM":
            literal(3, ROM + template)
            literal(8, dest)
            op(0xE89300F0)  # LDMIA r3,{r4-r7}; four original words.
            op(0xE88800F0)  # STMIA r8,{r4-r7}; target is overwritten on reuse.
        if dma is not None:
            literal(11, DMA_SRC)
            literal(4, BUS_WORD)
            op(0xE58B4000)
            literal(4, GUARD)
            op(0xE58B4004)
            literal(3, 0x040000D4)
            op(0xE583B000)
            op(0xE28BE004)
            op(0xE583E004)
            op(0xE2833008)  # r3 points to CNT_L.
            literal(4, (0x84000000 if dma else 0) | 1)
        literal(8, dest + phase + int(thumb))
        op(0xE1A0E00F)  # MOV LR,PC; ARM return to exactly the next two stores.
        op(0xE12FFF18)
        op(0xE5821000)
        if dma is not None:
            op(0xE59B1004)
            op(0xE5821004)
        op(0xEA000000 | (((begin + 0x100 - cpu - 8) // 4) & 0xFFFFFF))
        assert cpu <= begin + 0x80 and pool <= limit
        t = template + phase
        first, second = ((0x2546, 0x26A7), (0x2793, 0x27DA))[color] if thumb else (
            (0xE3A05046, 0xE3A060A7), (0xE3A07093, 0xE3A070DA))[color]
        if context == "branch":
            # The *next architectural instruction* branches over the second
            # fetched slot. A bus authority cannot infer that slot from CFG
            # successors: here it contains deliberately non-executed data.
            first, second = (0xE000, 0xF79C) if thumb else (0xEA000000, 0xDEAD9234)
        read = ({1: 0x7801, 2: 0x8801, 4: 0x6801} if thumb else
                {1: 0xE5D01000, 2: 0xE1D010B0, 4: 0xE5901000})[width]
        code = ([] if dma is None else [0x601C if thumb else 0xE5834000])
        code += [read, first, second, 0x4770 if thumb else 0xE12FFF1E]
        struct.pack_into(("<" + ("H" if thumb else "I") * len(code)), rom, t, *code)
        observations.append(dict(config=config, guest_pc=dest + phase +
                                 ((2 if thumb else 4) if dma is not None else 0),
                                 before=first & 0xFFFF, after=second & 0xFFFF))
    begin = 0x100 + 0x100 * len(cases)
    # Straight-line code, a Stop call, and the literal pool after the final B.
    final = [0xE59F2018, 0xE59F1018, 0xE5821000, 0xE59F1014,
             0xE5821004, 0xE3A01000, 0xEF030000, 0xEAFFFFFE,
             SINK + len(cases)*8, MARK[0], MARK[1]]
    struct.pack_into("<11I", rom, begin, *final)
    assert len(cases) * 8 < 0x10000
    return rom, observations


def model(row):
    region, mode, width, lane, ch, dst, color, context = row["config"]
    if context is True:
        half = BUS_WORD & 0xFFFF
    elif region == "IWRAM" and mode != "A" and row["guest_pc"] & 2:
        half = row["before"]
    else:
        half = row["after"]
    if width == 1:
        return (half >> ((lane & 1) * 8)) & 0xFF
    value = half if width == 2 else half | half << 16
    ror = (lane & (width-1)) * 8
    return ((value >> ror) | (value << (32-ror))) & 0xFFFFFFFF


def snapshot(core_path, rom, frames=4):
    core = c.CDLL(str(core_path))
    env = c.CFUNCTYPE(c.c_bool, c.c_uint, c.c_void_p)
    video = c.CFUNCTYPE(None, c.c_void_p, c.c_uint, c.c_uint, c.c_size_t)
    audio = c.CFUNCTYPE(None, c.c_int16, c.c_int16)
    batch = c.CFUNCTYPE(c.c_size_t, c.c_void_p, c.c_size_t)
    poll = c.CFUNCTYPE(None)
    inp = c.CFUNCTYPE(c.c_int16, c.c_uint, c.c_uint, c.c_uint, c.c_uint)
    callbacks = {
        "environment": env(lambda cmd, data: cmd == 10),
        "video_refresh": video(lambda *_: None),
        "audio_sample": audio(lambda *_: None),
        "audio_sample_batch": batch(lambda _, n: n),
        "input_poll": poll(lambda: None),
        "input_state": inp(lambda *_: 0),
    }
    for name, f in callbacks.items():
        setter = getattr(core, "retro_set_" + name)
        setter.argtypes = [type(f)]
        setter(f)

    class Cart(c.Structure):
        _fields_ = [("path", c.c_char_p), ("data", c.c_void_p), ("size", c.c_size_t), ("meta", c.c_char_p)]

    blob = c.create_string_buffer(bytes(rom))
    game = Cart(b"dma-openbus-original.gba", c.addressof(blob), len(rom), None)
    core.retro_load_game.argtypes = [c.POINTER(Cart)]
    core.retro_load_game.restype = c.c_bool
    core.retro_serialize_size.restype = c.c_size_t
    core.retro_serialize.argtypes = [c.c_void_p, c.c_size_t]
    core.retro_serialize.restype = c.c_bool
    core.retro_init()
    try:
        assert core.retro_load_game(c.byref(game)), "did not accept original GBA fixture"
        try:
            for _ in range(frames):
                core.retro_run()
            buf = c.create_string_buffer(core.retro_serialize_size())
            assert core.retro_serialize(buf, len(buf))
            return bytes(buf)
        finally:
            core.retro_unload_game()
    finally:
        core.retro_deinit()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("core")
    opts = parser.parse_args()
    rom, rows = fixture()
    raw = snapshot(opts.core, rom)
    sig = struct.pack("<II", *MARK)
    found = raw.find(sig)
    assert found >= len(rows)*8 and raw.find(sig, found+1) == -1, "unique guest completion not found"
    start = found - len(rows)*8
    values = {}
    count = {name: 0 for name in REGIONS}
    branch_count = 0
    paired_dma = {}
    for i, row in enumerate(rows):
        got, dst = struct.unpack_from("<II", raw, start+8*i)
        expected = model(row)
        cfg = row["config"]
        assert got == expected, f"{cfg} observed {got:08x}, expected {expected:08x}"
        if cfg[-1] is None:
            count[cfg[0]] += 1
            assert dst == 0, f"{cfg} touched neighboring output"
            values[cfg] = got
        elif cfg[-1] == "branch":
            branch_count += 1
            assert dst == 0, f"{cfg} touched neighboring output"
        else:
            paired_dma.setdefault(cfg[1], set()).add(row["guest_pc"])
            wanted = BUS_WORD if cfg[-1] else GUARD
            assert dst == wanted, f"{cfg} DMA control observed {dst:08x}, expected {wanted:08x}"
    # A different guest code color at the same RAM execution address must
    # change a byte at each lane; zero, stored address and fixed-PC outputs
    # cannot pass. The same comparison spans all widths (including misalignment).
    for cfg, value in values.items():
        if cfg[6] == 0:
            other = (*cfg[:6], 1, None)
            assert values[other] != value, f"unperturbed case {cfg}"
    assert set(paired_dma) == set(MODES) and all(len(pcs) == 1 for pcs in paired_dma.values())
    assert branch_count == len(REGIONS)*len(MODES)
    print(f"mGBA ordinary open bus: {sum(count.values())} exact observations {count}; physical hardware untested")
    print("Branch control: 9 observations across branch-skipped data (not an executable successor)")
    print("DMA-adjacent twin control: 3 prefetch reads vs 3 DMA-latch reads from identical guest instructions and distinct destination checks")


if __name__ == "__main__":
    main()
