# WAITCNT: separate emulated hardware time from a host frame ordinal

Run `AGBCC=/path/agbcc ARM_PREFIX=/path/arm-none-eabi- MGBA_CORE=/path/mgba_libretro.so ./check.sh`.
Needs the repository's authored overlap fixture, agbcc (GCC 2.9 Thumb; verified
against agbcc commit prefix da598c1), GNU ARM binutils, stock mGBA libretro
0.10.5 without external BIOS, Python 3, Node, and a JDK. JAVAC and JAVA are
optional overrides. No downloaded game or savestate. Temporary outputs are removed.

The ROM boot reads VCOUNT at entry and just before writing the completion
marker. The toolchain-generated memmove machine code is identical across all
four WAITCNT values within each layout: the runner verifies that changing the
aligned WAITCNT literal is the *only* ROM byte difference. Every final 512-byte
result is compared independently against the authored result in mGBA and Java.
The reported Java phase is diagnostic, not an assertion that the known gap must
persist. Tests use an empty profile and a detached Java runtime.

| WAITCNT | Fields changed from reset | mGBA completion VCOUNT | First mGBA call with marker | Stock Timer0: ROM loop | Stock Timer0: IWRAM loop |
|---|---|---:|---:|---:|---:|
| 0x0000 | none | 164 | 2 | 26617 | 4094 |
| 0x0014 | WS0 first/second access | 154 | 1 | 18427 | 4094 |
| 0x4000 | prefetch enable | 157 | 1 | 26614 | 4094 |
| 0x4014 | both | 148 | 1 | 18424 | 4094 |

The two aligned WS0 layouts agree. mGBA starts the synthetic cart at
VCOUNT 126 and ends the first host call at VCOUNT 160. In the detached Java
baseline (4acf909), all four complete at line 7 from VCOUNT 0, and host
calls return at line 0. Do not compare these host frame ordinals directly.

The stock-only control executes the same 1,024-iteration register/branch loop
from ROM or copied IWRAM, with Timer0 start/read inside the measured region.
The IWRAM lanes' invariance rules out a global speed change. The WS0 fetch
fields make an 8,190-tick difference in the ROM loop; enabling prefetch only
changes 3 ticks here. The larger prefetch difference in memmove is
workload-dependent; this does not prove a queue model or attribute it to an
exact fetch, load, or crossing. No Java WRAM execution control, WS1/WS2,
interrupt timing, BIOS, hardware, or production timing change is asserted.
