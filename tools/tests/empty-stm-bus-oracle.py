#!/usr/bin/env python3
"""Independent native ARM7TDMI empty-list store probe on an optional mGBA core.

Uses synthetic guest code only; SRAM is observed by guest LDRB at both the
raw and aligned addresses, not through host savedata. For descending ARM
the probe reports observed addresses instead of assuming the footprint.
Usage: python3 tools/tests/empty-stm-bus-oracle.py /path/to/mgba_libretro.so
"""
import argparse
import ctypes as C
import os
import struct
import pathlib
import subprocess
import tempfile

ROM, MARK = 0x08000000, 0x02002200

class ARM:
    def __init__(self):
        self.words, self.labels, self.refs = [], {}, []

    @property
    def pc(self):
        return 0xc0 + 4 * len(self.words)

    def word(self, v):
        self.words.append(v)

    def label(self, s):
        assert s not in self.labels
        self.labels[s] = self.pc

    def lit(self, r, val):
        self.refs.append((self.pc, "lit", r, val))
        self.word(0)

    def branch(self, target, condition=14):
        self.refs.append((self.pc, "b", condition, target))
        self.word(0)

    def mov(self, r, n):
        assert 0 <= n < 256
        self.word(0xe3a00000 | r << 12 | n)

    def rw(self, dest, base, off=0, read=True):
        self.word((0xe5900000 if read else 0xe5800000) | base << 16 | dest << 12 | off)

    def finish(self):
        for p, method, r, val in self.refs:
            idx = (p - 0xc0) // 4
            if method == "b":
                self.words[idx] = r << 28 | 0x0a000000 | ((self.labels[val] - p - 8) // 4 & 0xffffff)
            else:
                distance = self.pc - p - 8
                assert 0 <= distance <= 4095
                self.words[idx] = 0xe59f0000 | r << 12 | distance
                self.word(val if isinstance(val, int) else ROM + self.labels[val])
        b = bytearray(0xc0 + 4 * len(self.words))
        struct.pack_into("<I", b, 0, 0xea00002e)
        for i, word in enumerate(self.words):
            struct.pack_into("<I", b, 0xc0 + 4 * i, word)
        return bytes(b)

class Descriptor(C.Structure):
    _fields_ = [("flags", C.c_uint64), ("ptr", C.c_void_p), ("offset", C.c_size_t),
                ("start", C.c_size_t), ("select", C.c_size_t), ("disconnect", C.c_size_t),
                ("size", C.c_size_t), ("space", C.c_char_p)]


class MemoryMap(C.Structure):
    _fields_ = [("rows", C.POINTER(Descriptor)), ("count", C.c_uint)]


class Game(C.Structure):
    _fields_ = [("path", C.c_char_p), ("data", C.c_void_p), ("size", C.c_size_t), ("meta", C.c_char_p)]


class Oracle:
    def __init__(self, core):
        self.core = C.CDLL(core)
        self.ram = None
        self.callbacks = []

        def environment(cmd, ptr):
            if cmd == 10:
                return C.cast(ptr, C.POINTER(C.c_int))[0] in (0, 1, 2)
            if cmd in (36, 36 | 0x10000):
                mm = C.cast(ptr, C.POINTER(MemoryMap)).contents
                for i in range(mm.count):
                    r = mm.rows[i]
                    if r.start == 0x02000000 and r.ptr and r.size >= 0x40000:
                        self.ram = r.ptr + r.offset
                return True
            return False

        for key, result, params, fn in [
            ("environment", C.c_bool, [C.c_uint, C.c_void_p], environment),
            ("video_refresh", None, [C.c_void_p, C.c_uint, C.c_uint, C.c_size_t], lambda *a: None),
            ("audio_sample", None, [C.c_int16, C.c_int16], lambda *a: None),
            ("audio_sample_batch", C.c_size_t, [C.c_void_p, C.c_size_t], lambda d,n: n),
            ("input_poll", None, [], lambda: None),
            ("input_state", C.c_int16, [C.c_uint]*4, lambda *a: 0),
        ]:
            typ = C.CFUNCTYPE(result,*params)
            self.callbacks.append(typ(fn))
            reg = getattr(self.core, "retro_set_"+key)
            reg.argtypes = [typ]
            reg(self.callbacks[-1])
        self.core.retro_load_game.argtypes = [C.POINTER(Game)]
        self.core.retro_load_game.restype = C.c_bool

    def run(self, name, rom):
        blob = C.create_string_buffer(rom)
        game = Game((name+".gba").encode(), C.addressof(blob), len(rom), None)
        self.ram = None
        self.core.retro_init()
        try:
            if not self.core.retro_load_game(C.byref(game)):
                raise RuntimeError("mGBA could not boot "+name)
            try:
                for _ in range(6):
                    self.core.retro_run()
                assert self.ram is not None, "missing core EWRAM map"
                buf = C.string_at(self.ram + MARK - 0x02000000, 48)
                return struct.unpack("<12I", buf)
            finally:
                self.core.retro_unload_game()
        finally:
            self.core.retro_deinit()

OFFSETS = (-64, -60, 0, 4, 8)
INITIAL = 0xA5
DONE = 0x6B


def image(mode, base, lane):
    a = ARM()
    a.lit(6, ROM + 0xc0)  # keep native core in cartridge mode
    a.lit(7, ROM + 0xc4)
    a.lit(9, MARK)
    a.mov(5, INITIAL)
    for delta in OFFSETS:
        a.lit(1, base + delta)
        if base >> 24 == 14:
            for n in range(4):
                a.word(0xE5C15000 | n)  # STRB r5,[r1,#n]
        else:
            a.rw(5, 1, read=False)
    a.lit(3, base + lane)
    if mode == "thumb-ia":
        a.lit(0, ROM + 0x801)
        a.word(0xE1A0E00F)  # MOV LR,PC; ARM continuation after BX
        a.word(0xE12FFF10)
        stored_pc = ROM + 0x806
    else:
        before, up = mode[1] == "b", mode[0] == "i"
        stored_pc = ROM + a.pc + 12
        a.word(0xE8230000 | (int(before) << 24) | (int(up) << 23))
    a.rw(3, 9, read=False)
    for i, delta in enumerate(OFFSETS):
        a.lit(1, base + delta)
        if base >> 24 == 14:
            a.word(0xE5D10000)
            a.word(0xE5D12000 | lane)
        else:
            a.rw(0, 1)
            a.word(0xE1A02000)
        a.rw(0, 9, 4 + 8*i, read=False)
        a.rw(2, 9, 8 + 8*i, read=False)
    a.mov(0, DONE)
    a.rw(0, 9, 44, read=False)
    a.label("stop")
    a.branch("stop")
    out = bytearray(a.finish())
    if len(out) < 0x20000:
        out.extend(bytes(0x20000-len(out)))
    out[0xb2] = 0x96
    if mode == "thumb-ia":
        struct.pack_into("<I", out, 0x800, 0x4770C300)  # STMIA r3!, {}; BX LR
    out[0x1f000:0x1f009] = b"SRAM_V113"
    return bytes(out), stored_pc


def check(oracle, mode, base, lane):
    cart, pc = image(mode, base, lane)
    name = f"{mode}-{base:08x}-{lane}"
    audit = oracle.run(name, cart)
    assert audit[11] == DONE, (name, "guest did not finish", audit)
    up = mode[0] == "i" or mode == "thumb-ia"
    displacement = audit[0] - base - lane
    if up:
        assert displacement == 64, (name, "writeback", audit)
    at = {}
    for i, delta in enumerate(OFFSETS):
        got = audit[1 + i*2], audit[2 + i*2]
        if got != (INITIAL, INITIAL):
            at[delta] = got
    assert len(at) == 1, (name, "unexpected store footprint", at)
    delta, values = next(iter(at.items()))
    if up:
        assert delta == (4 if mode == "ib" else 0), (name, delta, values)
    if base >> 24 == 14:
        assert values == ((INITIAL if lane else pc & 255), (pc >> (8*lane)) & 255), (name, delta, values, pc)
    else:
        assert values == (pc, pc), (name, delta, values, pc)
    return (delta, displacement), audit


BRIDGE = """package com.gba2apk.game;
public final class EmptyStmProbe {
    public static void main(String[] args) {
        Game g = new Game(new byte[0]);
        if (!Program.NO_CARTRIDGE || g.rom.length != 0)
            throw new AssertionError("detached classes required");
        for (int i=0;i<6;i++) g.stepFrame(700000);
        if (g.frames() != 6) throw new AssertionError("incomplete frames");
        for (int i=0;i<12;i++) System.out.println(g.rw(0x02002200+4*i));
    }
}
"""


def detached(java, javac, work, name, rom):
    root = pathlib.Path(__file__).resolve().parents[2]
    path = work / name
    path.mkdir()
    source = path / "fixture.gba"
    source.write_bytes(rom)
    gen, classes = path / "gen", path / "classes"
    subprocess.run(["node", "tools/recompiler.js", str(source), "300",
                    "--java-dir", str(gen), "--profile", "tools/profile-empty.json",
                    "--no-cartridge"], cwd=root, check=True, capture_output=True)
    probe = path / "EmptyStmProbe.java"
    probe.write_text(BRIDGE, encoding="utf-8")
    sources = sorted(gen.glob("*.java")) + sorted(
        (root / "java/src/com/gba2apk/game").glob("*.java")) + [probe]
    subprocess.run([javac, "-J-XX:ActiveProcessorCount=2", "--release", "8",
                    "-d", str(classes), *map(str, sources)], cwd=root,
                   capture_output=True, check=True)
    source.unlink()
    live = subprocess.run([java, "-Xmx180m", "-XX:ActiveProcessorCount=2",
                           "-cp", str(classes), "com.gba2apk.game.EmptyStmProbe"],
                          cwd=path, env={"PATH":os.defpath, "LANG":"C"},
                          text=True, capture_output=True, check=True).stdout.strip().split()
    return tuple(map(int, live))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("core", type=pathlib.Path)
    parser.add_argument("--java", help="also compare ascending cases with detached JVM")
    parser.add_argument("--javac", default="javac")
    parser.add_argument("--expect-inc-sram-gap", action="store_true",
                        help="require known pre-fix mismatches instead of parity")
    args = parser.parse_args()
    if args.expect_inc_sram_gap and not args.java:
        parser.error("--expect-inc-sram-gap requires --java")
    oracle = Oracle(str(args.core.resolve()))
    mismatches = []
    expected_mismatches = []
    with tempfile.TemporaryDirectory(prefix="gba-empty-stm-bus-") as tmp:
        for mode in ("ia", "ib", "da", "db", "thumb-ia"):
            placements = set()
            for base in (0x02002400, 0x0e002400):
                for lane in range(4):
                    where, audit = check(oracle, mode, base, lane)
                    placements.add(where)
                    # Do not mistake a disagreement in descending address
                    # formation for evidence about SRAM lane semantics.
                    if args.java and mode in ("ia", "ib", "thumb-ia") and lane < 2:
                        name = f"{mode}-{base:08x}-{lane}"
                        try:
                            live = detached(args.java, args.javac, pathlib.Path(tmp),
                                                    name, image(mode, base, lane)[0])
                        except subprocess.CalledProcessError as exc:
                            raise SystemExit(exc.stderr.decode() if isinstance(exc.stderr, bytes)
                                             else exc.stderr) from exc
                        live = tuple(v & 0xffffffff for v in live)
                        if live != audit:
                            mismatches.append(name)
                        if args.expect_inc_sram_gap and base >> 24 == 14 and lane == 1:
                            expected_mismatches.append(name)
                            # Same writeback/PC window, but only the aligned
                            # byte changed in the previous Java runtime.
                            changed = [i for i, words in enumerate(zip(live,audit))
                                       if words[0] != words[1]]
                            slot = OFFSETS.index(where[0])
                            assert changed == [1+slot*2, 2+slot*2], (name, live, audit)
                            assert live[1+2*slot] != INITIAL and live[2+2*slot] == INITIAL, (name, live)
            print(mode, "observed (first byte offset, writeback)", sorted(placements), flush=True)
    if mismatches != expected_mismatches:
        raise SystemExit("detached mismatch outside expected set: " + ", ".join(mismatches))
    print("PASS 40 independent empty-list store footprints and PC-byte assertions; ascending writeback checked")
    if args.java:
        print("PASS 12 detached comparisons (" + str(len(mismatches)) + " known aligned-lane gaps)")


if __name__ == "__main__":
    main()
