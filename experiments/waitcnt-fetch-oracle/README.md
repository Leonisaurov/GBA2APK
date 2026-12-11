# Isolated ARM/Thumb instruction fetch and refill

No ROM, BIOS, or emulator state binary is committed. The in-tree ARM7TDMI
assembly is linked by GNU ARM binutils into temporary test cartridges.
Use the tested stock mGBA libretro core 0.10.5 with no external BIOS:

```sh
ARM_PREFIX=/path/arm-none-eabi- MGBA_CORE=/path/mgba_libretro.so ./native.sh | tee /tmp/fetch.csv
python3 verify.py </tmp/fetch.csv
ARM_PREFIX=/path/arm-none-eabi- ./java-rom.sh
```

The native script reports thumb,iwram,refill,WAITCNT,ticks. The Java script
reports the same tuple for the WS0 default and faster settings, booting a
standalone JVM with an empty ROM after emitting source and discarding the
image/ELF; it intentionally does not enshrine known timing gaps as Java tests.

Each payload starts Timer0 at prescale 1, executes either 256 sequential
NOPs or 256 taken branches skipping an unreachable NOP, then reads Timer0.
There are no interrupt handlers, DMA, data accesses or I/O in the measured
body. The two boundary MMIO instructions are included in the raw elapsed
diagnostic; they are not part of an asserted universal fetch formula.
The IWRAM control copies identical, position-independent payload bytes
before the timer starts. Stock-only IWRAM is a negative control, not a
claim about Java RAM code ownership or execution.

| WS0 ROM series | 0000 | 0004 | 0010 | 0014 | 4000 | 4014 |
|---|---:|---:|---:|---:|---:|---:|
| ARM sequential | 1543 | 1542 | 1030 | 1029 | 1540 | 1026 |
| ARM taken | 5127 | 4870 | 3846 | 3589 | 5124 | 3586 |
| Thumb sequential | 772 | 771 | 516 | 515 | 769 | 512 |
| Thumb taken | 2820 | 2563 | 2308 | 2051 | 2817 | 2048 |

In IWRAM all settings give 256 sequential / 768 taken, for both modes.
With prefetch disabled, shortening WS0 first access by one wait changes one
boundary tick in each sequential lane versus 257 ticks in each taken lane.
Shortening sequential access by one wait changes ARM 513/1281 ticks and
Thumb 256/512 ticks for sequential/taken respectively. These measurements
are consistent with the interior multipliers 2S/1S and N+5S/N+2S on this
layout, with a small measured boundary contribution. Prefetch enable alone
changes three ticks in these streams and does not establish prefetch queue
semantics. No claims for arbitrary jumps, page crossings, instruction/data
interleaving, DMA, WS1/WS2, silicon validation or Java timing parity.

On base 3c573aa the Java probe reaches its completion marker in all eight
ROM cases, independent of the two settings. It reads 0 ticks for each
sequential lane, and 258/259 ticks for ARM/Thumb taken. Starting and reading
Timer0 inside the same generated sequential block leaves its counter
unadvanced: Java currently advances devices after emitting/executing the
block. Charging correct durations only at block exit would not correct
the intra-block MMIO observation. A future bounded correction needs both
a verified fetch cost and a way to synchronize before device-visible reads
and writes; replacing a per-block constant alone is insufficient.
