# Timer0 guest prefixes: nonsequential fixed-address loads, no prefetch

```sh
set -o pipefail
ARM_PREFIX=/path/arm-none-eabi- MGBA_CORE=/path/mgba_libretro.so ./native.sh | python3 verify.py
```

Requires a trusted stock mGBA 0.10.5 libretro core without external BIOS, GNU
ARM binutils, and Python 3. Every cartridge is assembled from the original
in-tree source and removed at exit. Nothing modifies production or consumes
third-party cartridge data.

Timer0 physically measures a straight line of 48 or 96 guest instructions
between the enable and sample MMIO instructions. It can execute in ROM WS0
or in copied IWRAM, using the same instruction bytes in either region.
In ARM and Thumb, the measured body substitutes either NOP, LDRH or LDR at
each instruction site; it repeatedly accesses one aligned word outside the
code. Every lane verifies the loaded value, completion marker and terminal PC region,
so no timing result can come from executing the wrong region/width or
skipping the payload. No branches, DMA, interrupts, prefetch, page crossing,
overlapping code/data, or stores occur within the measured region.

For the isolated load prefix the stock result above the same-width **NOP
baseline**, per load, is exactly
`1 + data_beat_cycles + (executes_in_WS0 ? N16 - S16 : 0)` across both lengths.
The tested data costs are IWRAM 1 for either width, EWRAM 3/6 for
halfword/word, and aligned WS0 N16 / (N16+S16). Here N16 = 5 or 4 and
S16 = 3 or 2 according to independent first/second access bits of WAITCNT.
The switching penalty depends on **where the instruction executes**, even
when its data is in IWRAM or EWRAM. It cannot be recovered from a fixed cost
per memory operation or a tariff based only on the operand region.

Examples at 96 ARM loads with WAITCNT reset: an IWRAM-resident NOP prefix
takes 96 cycles; changing it to LDRH/LDR from EWRAM gives 480/768. In WS0 the
matching NOP prefix is 583 cycles; the same EWRAM loads give 1159/1447.
The verifier uses a layout-specific timer MMIO boundary correction derived
from the 96-op capture, then checks the independent 48-op counts, without
using different load timings per ISA. This is a bounded stock prefix rule,
not proof of generic guest fetch, Java scheduling, production parity or
hardware. In particular it does not cover memory stores, multiple loads,
prefetch, predicate failures, shifting addresses, other buses or exceptions.
