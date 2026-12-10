# CpuSet / CpuFastSet detached counterexamples

```sh
ARM_NONE_EABI_PREFIX=arm-none-eabi- bash experiments/bios-copy-burst/check.sh \
    /trusted/mgba_libretro.so
```

The completely original ARM guest initializes two WRAM spans with distinct
source words and markers, invokes SWI 0x0b or 0x0c, then records selected
destination words, a digest covering seventeen consecutive words, and
R0/R1/R2. The output uses only detached Java after discarding each synthetic
input. No hardware timing, Android, commercial BIOS or game is used.
[The mGBA 0.10.5 dispatch](https://raw.githubusercontent.com/mgba-emu/mgba/0.10.5/src/gba/bios.c#L472-L485)
routes these calls to its BIOS implementation through ARM exception handling.

- Aliased forward copies with `dst=src+4` detect that CpuFastSet reads each
  group of eight source words before storing that group. At count nine the
  second group sees the boundary word already written by the first. Java's
  scalar fallback propagates the first word in both cases. CpuSet's scalar
  overlap matches.
- For disjoint ranges, FastSet counts 1/7/8 transfer eight words, 9 transfers
  sixteen, and zero leaves the range unchanged; copy, fill and canaries
  agree in Java. CpuSet counts words or halfwords without FastSet rounding.
- Word CpuSet and nonzero CpuFastSet advance R0/R1 in the reference (R0
  remains for fill); Java currently leaves both unchanged. The halfword
  path in this witness leaves R0/R1 unchanged.
- Odd CpuSet halfword source and destination are intentionally adversarial
  and differ from Java's prealignment. Neither this nor other observations
  on misaligned inputs establish physical behavior or caller guarantees.

The runner deliberately asserts current known divergences. If a fix lands,
update the expected result and keep the same witness. This patch does not
change runtime, timing, static asset admission, or the one-byte WRAM LZ77 fix.
