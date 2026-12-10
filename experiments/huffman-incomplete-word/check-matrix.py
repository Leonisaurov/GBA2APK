#!/usr/bin/env python3
"""HLE differential, not a physical-BIOS oracle or a production lowering change."""
import argparse
import itertools
import json
from pathlib import Path
import re
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
ROM = 0x08000000
WORDS = (0x39BC724E, 0xE4A9C675, 0x927F36BC)
LEAVES = {4: (1, 6, 11, 14), 8: (0x21, 0x63, 0xB7, 0xF4)}

def run(*args):
    return subprocess.run(args, timeout=15, text=True, check=True,
                          stdout=subprocess.PIPE).stdout

def expected(bits, rounded, depth, words=WORDS):
    # Given the fixture's fixed-depth paths, split a single binary string.
    # This also handles a symbol straddling an input word without a BIOS decoder.
    stream = "".join(f"{word:032b}" for word in words)
    codes = [int(stream[i:i + depth], 2) for i in range(0, len(stream) - depth + 1, depth)]
    leaves = LEAVES[bits] if depth == 2 else [i * (17 if bits == 8 else 1) for i in range(1,9)]
    symbols = [leaves[code] for code in codes]
    if bits == 4:
        decoded = [lo + 16 * hi for lo, hi in zip(symbols[::2], symbols[1::2])]
    else:
        decoded = symbols
    data = bytes(decoded[:rounded])
    n_words = (rounded * (8 // bits) * depth + 31) // 32
    return data, n_words

# Inspect an aligned-length control and deliberately invalid casts without
# executing malformed input on the HLE oracle.
PLAN = """
const assert=require('node:assert/strict'), fs=require('node:fs');
const [root,path,setup]=process.argv.slice(1);
const {call,start,bits,thumb,rounded,dest,data,words,treeBytes}=JSON.parse(setup);
const api=require(root+'/tools/bios-visual-lowering');
const b=fs.readFileSync(path), inspect=rom=>api.inspect(rom,call,thumb);
assert.equal(inspect(b),null,'stock refused remainder');
b.writeUInt32LE(rounded*256+0x20+bits,start);
const plan=inspect(b);
assert.ok(plan,'aligned control must be eligible');
assert.deepEqual(plan.data,data);
assert.equal(plan.destEnd,dest+rounded);
assert.equal(plan.sourceEnd,0x08000000+start+treeBytes+words*4);
assert.equal(inspect(b.subarray(0,start+treeBytes+words*4-1)),null,'truncated consumed word');
const malformed=Buffer.from(b);
malformed[start+5]=0x3f;
assert.equal(inspect(malformed),null,'tree points outside resource');
const edge=Buffer.from(b);
const literal=thumb?((call+2)&~3)+4*(edge.readUInt16LE(call-2)&255):
    call+4+(edge.readUInt32LE(call-4)&0xfff);
assert.equal(edge.readUInt32LE(literal),dest,'destination literal address');
edge.writeUInt32LE((dest>>>24===2?0x02040000:0x03008000)-4,literal);
if(rounded>4) assert.equal(inspect(edge),null,'rounded store crosses end of WRAM');
"""

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mgba_libretro", type=Path)
    parser.add_argument("--llvm-bin", type=Path, help="Directory containing clang, ld.lld, llvm-nm and llvm-objcopy")
    parser.add_argument("--vbam-libretro", type=Path, help="Optional explicitly trusted VBA-M HLE core")
    opts = parser.parse_args()
    tool = lambda name: str(opts.llvm_bin.resolve() / name) if opts.llvm_bin else name
    source = (HERE / "matrix.s").read_text()
    oracle = opts.mgba_libretro.resolve(strict=True)
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        wide = [(thumb,bits,rem,rounded,2) for thumb,bits,rem,rounded in
                itertools.product((0, 1), (4, 8), (1, 2, 3), (4, 20))]
        refill = [(thumb,bits,rem,rounded,3) for thumb in (0,1) for bits,rem,rounded in
                  ((4,1,8), (8,1,12), (8,2,12))]
        for thumb, bits, remainder, rounded, depth in wide + refill:
            # Move code, resources and destination between ISA cases.
            boot, packed, dest = ((0x200, 0x400, 0x02005000), (0x2A0, 0x590, 0x03001200))[thumb]
            declared = rounded - 4 + remainder
            config = dict(THUMB=thumb, BITS=bits, DECLARED=declared,
                          ROUNDED=rounded, DEPTH=depth, BOOT=boot, PACKED=packed, DEST=dest)
            asm, obj, elf, rom = (tmp / ("matrix." + ext) for ext in ("s", "o", "elf", "gba"))
            asm.write_text("".join(f".equ {key},{value}\n" for key, value in config.items()) + source)
            run(tool("clang"), "--target=arm-none-eabi", "-mcpu=arm7tdmi", "-x", "assembler", "-c", asm, "-o", obj)
            run(tool("ld.lld"), "-Ttext", "0x08000000", obj, "-o", elf)
            run(tool("llvm-objcopy"), "-O", "binary", elf, rom)
            syms = {name: int(addr, 16) for addr, name in re.findall(
                r"^([0-9a-f]+)\s+\w\s+(\w+)$", run(tool("llvm-nm"), elf), re.M)}
            assert syms["packed"] == ROM + packed
            data, words = expected(bits, rounded, depth)
            tree_bytes = 12 if depth == 2 else 20
            if depth == 3:
                assert declared*(8//bits)*depth <= 32 < rounded*(8//bits)*depth
            assert all(data[declared:rounded]), "padded bytes must be real nonzero symbols"
            def check_witnesses(path, output, source_words):
                rows = [int.from_bytes(output[i:i + 4], "little") for i in range(0, rounded, 4)]
                mgba = [int(value, 16) for value in run(
                    "python3", ROOT / "java/tests/holdout/snapshot_mgba.py", oracle, path).split()]
                assert mgba[:6] == [0x13579BDF, rows[-1], 0x13579BDF, ROM + packed + tree_bytes + 4*source_words,
                                    dest + rounded, 0x7C592AB1], (config, mgba, rows, source_words)
                assert mgba[6:6 + min(len(rows), 4)] == rows[:4], (config, mgba, rows)
                if opts.vbam_libretro:
                    # VBA-M keeps cursors local, unlike mGBA. Do not normalize
                    # away the disagreement in the guest registers.
                    witnesses = [line[len("HUFFMAN_WITNESS "):].split() for line in run(
                        "python3", HERE / "snapshot-vbam.py", opts.vbam_libretro, path).splitlines()
                        if line.startswith("HUFFMAN_WITNESS ")]
                    assert len(witnesses) == 1 and len(witnesses[0]) == 10, (config, witnesses)
                    vbam = [int(value, 16) for value in witnesses[0]]
                    assert vbam[:6] == [0x13579BDF, rows[-1], 0x13579BDF, ROM + packed,
                                         dest, 0x7C592AB1], (config, vbam, rows)
                    assert vbam[6:6 + min(len(rows), 4)] == rows[:4], (config, vbam, rows)

            check_witnesses(rom, data, words)
            if opts.vbam_libretro and (depth == 3 or (depth == 2 and rounded == 4 and remainder == 3)):
                stream = (WORDS[0], WORDS[1] ^ 0xffffffff, WORDS[2])
                changed, changed_words = expected(bits, rounded, depth, stream)
                assert (changed != data) == (depth == 3)
                assert changed[:declared] == data[:declared], "refill mutation must not affect declared bytes"
                mutant = tmp / "second-word.gba"
                raw = bytearray(rom.read_bytes())
                start = packed + tree_bytes + 4
                assert int.from_bytes(raw[start:start+4], "little") == WORDS[1]
                raw[start:start+4] = stream[1].to_bytes(4, "little")
                mutant.write_bytes(raw)
                check_witnesses(mutant, changed, changed_words)
            payload = json.dumps(dict(call=syms["call_swi"]-ROM, start=packed, bits=bits,
                                      thumb=bool(thumb), rounded=rounded, dest=dest, data=list(data), words=words, treeBytes=tree_bytes))
            run("node", "-e", PLAN, ROOT, rom, payload)
            if remainder == 3:
                output = tmp / ("stock-" + "-".join(map(str, (thumb, bits, rounded))))
                run("node", ROOT / "tools/recompiler.js", rom, "120", "--java-dir", output,
                    "--profile", ROOT / "tools/profile-empty.json", "--no-cartridge", "--bios-visual")
                assert not (output / "NativeBiosVisual.java").exists(), "stock CLI unexpectedly emitted lowering"
    print("PASS 30 mGBA HLE rounded Huffman writes/cursors/guards (6 round-up-only input refills); 30 aligned static controls and 8 stock detached refusals")

    if opts.vbam_libretro:
        print("PASS independent VBA-M HLE agrees on all stored words and guards but leaves R0/R1 unchanged; 6 refill mutations change only the rounded tail, 4 short controls are unchanged")

if __name__ == "__main__":
    main()
