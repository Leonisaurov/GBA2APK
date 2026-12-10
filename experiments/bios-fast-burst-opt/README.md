# Experimental CpuFastSet overlap model (test only)

Run from a checkout containing the baseline BIOS copy witness:

```sh
ARM_NONE_EABI_PREFIX=arm-none-eabi- bash experiments/bios-fast-burst-opt/check.sh \
    /trusted/mgba_libretro.so
```

The runner transforms a temporary Game.java using two exact-match anchors and never
edits production Game.java or enables this code in a real build. Only the
fixture can enable the experiment. Negative tests check no reads or writes
from the refused guard and an exact final-EWRAM-word positive.

[The mGBA 0.10.5 replacement BIOS source](https://raw.githubusercontent.com/mgba-emu/mgba/0.10.5/src/gba/hle-bios.s#L243-L270)
contains paired eight-register LDM/STM operations. Our oracle checks the
memory results of that implementation, not physical hardware. A distinct
[GBARunner2 source](https://github.com/Gericom/GBARunner2/blob/master/arm9/source/bios/bios_swi.vram.cpp)
describes the same machine sequence in comments, but its C fallback copies
one word at a time and is not a confirming independent runtime oracle.

The candidate handles only the memory ordering of positive-count, aligned,
forward-overlapping CpuFastSet copies within fully materialized EWRAM. Both
rounded spans must fit. It declines active timer/checkpoint scheduling and
unmasked IRQ handling. It does not change fill, CpuSet, bus timing, register
writeback, reverse copies, BIOS or mapper behavior. It is not memmove: each
group of eight reads completes before that group's writes, then the next
group observes the previous group's writes. The two overlap examples in
the original 14-case matrix must match mGBA memory; all other case results
and every reported register must be identical with the experiment off/on.

Run the separate output-footprint check using the same dependencies:

```sh
ARM_NONE_EABI_PREFIX=arm-none-eabi- bash experiments/bios-fast-burst-opt/check-boundary.sh \
    /trusted/mgba_libretro.so
```

This checker uses **stock** Game.java, not the experimental copy. Original
ARM targets the final 8 aligned words of canonical EWRAM and VRAM. Counts
1 and 8 produce the same 8 writes, preserving the immediately preceding
word and the next two virtual words. The count-8 crossing control starts
one word later: seven stay in bounds and the eighth lands at the first
word of the mirror (EWRAM at physical start, VRAM at physical 64 KiB);
the next word remains untouched. Assertions cover the individual edge
words and a digest of eleven words spanning each boundary. This does
not authorize widening the candidate's canonical-EWRAM overlap guard,
and does not measure BIOS cycles or physical hardware behavior.
