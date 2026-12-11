# Timer0 reads and overflow within a translated block

Run `ARM_PREFIX=/path/arm-none-eabi- MGBA_CORE=/path/mgba_libretro.so ./check.sh`
with trusted stock mGBA libretro 0.10.5 (no external BIOS), Python 3, GNU ARM
binutils, Node and a JDK. The ROM is assembled from original source and removed
before Java starts. The Java probe runs offline with no ROM, empty translator
profile, and no interpreter. Nothing here modifies production timing.

Each lane starts Timer0 at prescale 1, delays 24 NOPs and samples counter and
IF; delays another 24 NOPs, stops and samples again; acknowledges IF bit 3,
delays again, and rechecks. The control selects either reload zero with no
timer IRQ or reload `fff0` with the timer IRQ request enabled. CPU IRQ delivery
is not enabled. Two single-instruction seams select NOP or an unconditional
branch to the immediately following instruction, so useful source operations
and code positions stay unchanged (the taken refill is expected to cost extra).

| mode / branch boundaries | Stock: zero reload active, stopped, later | Java: zero reload | Stock: overflow IF (active, stopped, later) | Java: overflow IF |
|---|---|---|---|---|
| ARM / no | 157, 345, 345 | 0, 0, 0 | 8, 8, 0 | 0, 0, 0 |
| ARM / yes | 171, 359, 359 | 44, 44, 44 | 8, 8, 0 | 8, 8, 0 |
| Thumb / no | 79, 183, 183 | 0, 0, 0 | 8, 8, 0 | 0, 0, 0 |
| Thumb / yes | 87, 191, 191 | 30, 30, 30 | 8, 8, 0 | 8, 8, 0 |

These are exact stock results for this fixture and diagnostic Java observations
from 5a79641. The runner asserts the stock data and completion markers in both
engines without baking the Java defect into a pass/fail condition. The timer
does stop correctly at the last applied tick; what goes wrong is *when* the
device clock runs. In the straight path it never sees enabled time before the
stop write and the overflow IRQ request is lost. With one early branch it sees
one block's charge, but no second active interval before the stop. Thus fixing
the nominal dispatch cost alone is insufficient: a future bounded implementation
must charge elapsed guest work before device-visible MMIO and not charge again
after a write stops the device. This probe does not verify other timers, DMA,
IRQ service, absolute silicon timing or a production correction.
