# Recognized Thumb timer boundaries (opt-in)

`--irq-timer-mmio-boundaries` requires detached Java output and
`--cart-fetch-timing`; it cannot be combined with other experimental
partition/retirement modes. Ordinary Java output is unchanged. It keeps
the original emitted operations and costs, but returns to the existing
dispatcher immediately before and after a proved timer access so pending
IRQ work can be observed at that boundary. No runtime decoder is added.

The initial recognizer accepts only contiguous, straight-line Thumb ROM
blocks with an exact final B/BX, immediate-only scalar operations, literal
loads, and recognized immediate timer accesses. A timer base must come
from a corroborated literal load in the same block; changing its register
loses provenance. It accepts aligned STR/STRH within Timer0–3 and LDRH of
the Timer0 counter. It rejects unproved reads/writes, in-block pools,
provenance-dependent rewrites, existing interior entry collisions, and
mixed blocks. It does not split Snek's mixed DMA/audio initializer.

Run `bash java/check-irq-timer-mmio-boundaries.sh TRUSTED_MGBA_LIBRETRO`
with GNU ARM binutils, Node and JDK. The source-only synthetic guest
completes ten ADDs and both stores in every runtime mode. With fetch
timing alone the two stores occur together and IRQ sees Timer1 enabled;
with added boundaries IRQ sees Timer1 still disabled, as in mGBA.
The IRQ can still see a different ADD count: this does not model
individual compute retirement or give cycle parity. Negative cases
test an overwritten base, an unaligned base, and an out-of-range base.
