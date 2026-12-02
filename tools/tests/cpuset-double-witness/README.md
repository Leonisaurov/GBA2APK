# Standalone double-CpuSet reference witness

Run with Python 3 and an externally supplied mGBA 0.10.5 libretro library:

```sh
bash tools/tests/cpuset-double-witness/check.sh /path/to/mgba_libretro.so
```

Two ordinary Thumb CpuSet calls copy 16 halfwords from one address into two
EWRAM buffers. Each is surrounded by a guard word. The synthetic guest paints
all 36 words in a binary grid (first guard, 16 data words, last guard, then
the same for the second destination). Bits 0–15 are columns 0–15, black for zero
and white for one. The checker reads only the video output. It does not
inspect the emulated firmware, depend on a project runtime or require any ROM,
BIOS dump, preload, interception or mGBA development headers.

Three controls are generated at runtime and deleted after the test:
1. High unmapped: both copies contain the same sequence of two distinct
   alternating values, with all four guard words intact.
2. Low source: both buffers and their guard words stay unchanged.
3. EWRAM: both copies match a known 16-halfword ramp and guards stay intact.

For a future physical-console comparison, generate an individual raw guest
with `python3 tools/tests/cpuset-double-witness/make_guest.py fixture.gba 0x16000100`
and use a legal homebrew boot method (e.g. your normal developer header-fix
step with a flash cartridge). Use both controls before interpreting the high
case. Record the console model, boot method, full grid and guard words. The
mGBA result is for its built-in HLE and does not establish the outcome on
physical hardware, with competing DMA, or in any commercial game.
