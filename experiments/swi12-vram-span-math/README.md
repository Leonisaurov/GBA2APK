# Arithmetic-only SWI 12 periodic VRAM span contract

Run `node experiments/swi12-vram-span-math/check.js`. This checks address
arithmetic, not emulator, BIOS timing, or runtime behavior.

The JS and Java guards should share constants and ordering:

1. Require `0x06000000 <= start < 0x07000000`. Start must be even; JS
   also requires exact integer inputs (Java parameters are `int`).
2. If given a length, require `2 <= size <= 0x07000000 - start` before
   computing `end = start + size`. If given an exclusive end, require
   `start < end <= 0x07000000` before computing `size = end - start`.
   These bounds guarantee every signed Java arithmetic operation fits
   and avoid JavaScript bitwise truncation of invalid inputs.
3. Compute `off = start & 0x1ffff` only after validating start.
   Require `2 <= size <= (off < 0x18000 ? 0x18000 : 0x20000) - off`.
   The whole logical span must fit, not just the stored halfwords.
   Runtime should continue to require exactly `size & ~1` decoded
   bytes physically written, and preserve logical `end` in R1.
4. `start=0x06fffffe,end=0x07000000` is memory-safe arithmetic:
   two bytes at `06fffffe,06ffffff` map to `06017ffe,06017fff`, and
   no access uses the exclusive end in region 07. `end=0x07000001`
   or greater must fail even if rounding would skip the first OAM byte.
   The exclusive boundary value in R1 still needs its own reference
   witness before production admits it. A temporary gating rule may
   refuse that equality independently without changing span geometry.

The microtest compares the constant-time rule with an independent
per-byte mapper in all 128 periods and checks malformed/overflow inputs.
No compiler/runtime implementation is altered.
