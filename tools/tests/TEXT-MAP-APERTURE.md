# Text BG screen-map aperture

The two-byte map entries of a text BG are read at the selected screenblock
plus the quadrant and cell offsets. The Java renderer previously masked
this result to 16 bits, turning relative page 1 of base 31 into low BG data.
This is independent from the existing 64 KiB limit on text **tile
graphics** and from the already-tested affine one-byte map path.

The [Nintendo programming manual](https://mutantstargoat.com/~nuclear/tmp/gba_prog_manual.pdf#page=35)
documents screen sizes and base selectors. It also describes ordinary BG
data placement within 64 KiB; it is not a physical-hardware verification of
this boundary case. The
[pinned mGBA software renderer](https://github.com/mgba-emu/mgba/blob/26b7884bc25a5933960f3cdcd98bac1ae14d42e2/src/gba/renderers/software-mode0.c)
directly loads halfwords from linear addresses. The maximum tested rule
address is 0x117FE (base 31 plus three pages plus one last halfword), within
the 96 KiB physical allocation. No CPU VRAM mirroring, character addressing
or affine behavior is changed by this fixture.

```sh
bash tools/tests/check-text-map-aperture-mgba.sh /path/to/stock-mgba /path/to/static-build
```

The synthetic cartridge has only ARM/Thumb BGCNT store routines and an idle
loop. Each cartridge position is independently audited with `--no-cartridge
--audit` and deleted before Java runs. Tests cover both depths, all four
geometries, mode 0 BG2/BG3, mode 1 BG0/BG1, visible/HBlank writes, neighboring
screen bases 29 through 31, and writes to another layer as negative controls.
The color model is independent of Java and mGBA: the 192-pixel scroll
crosses each 256-pixel quadrant boundary at image coordinate 64. Each
relevant physical page and its possible low-memory alias use different colors.

The former Java behavior can be checked with `TEXT_MAP_BASELINE=1` before
applying the fix: 320 cases are expected to visibly disagree with stock.
The other 128 include in-range and unchanged-layer controls. The test is
a renderer comparison, not a claim about physical GBA scanline timing or
full game compatibility.
