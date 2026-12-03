# Static retained scheduler witness, experimental only

Run `bash experiments/retained-scheduler-inspector/check.sh SCRATCH_DIRECTORY`.
Requires GNU ARM binutils (override `ARM_NONE_EABI_PREFIX`), Python 3 and
Node. Assembles only original synthetic sources and reads instructions from the
resulting binary; no symbols, game, trace, Java build, or runtime overlay.

The report nominates a **candidate**, not authority. From the reset branch it
follows the small ARM initialization into Thumb and explores both outcomes of
every admitted conditional branch, without using register input assumptions.
It traces aligned word stores and loads. At the scheduler BX it asks for one
unique receipt: the descriptor owner cell's initializer, callback slot writer,
two live memory reads along the owner→slot chain, and that exact use.
EWRAM/IWRAM mirrors compare by physical byte location, not raw pointer. An
external store of either tracked base or field pointer (or unknown word that
might be a pointer) is an escape. A second owner-cell bind or slot store fails
even when the value did not change. Unknown memory addresses, unsupported
instructions and cycles fail closed. Bounds checks do not try alternate paths
from outside the admitted decode.

The clean derivative yields a receipt. The sibling unmodified source rejects
overall: one good branch does not rescue direct and mirrored same-value
slot rewrites. Mirrored descriptor-pointer escape, unresolved stored word,
cycle and same-value rebind each reject independently.

This is a deliberately small shape detector, not whole-program alias analysis.
It checks exact base/field names for escape, not arbitrary interior pointers,
computed ranges, concurrent writes, or aliases after the first scheduler BX.
The admitted synthetic prefix has interrupts masked and no modeled MMIO/DMA.
An ahead-of-time compiler would still need disjoint byte ranges for all fields,
complete writers/escape closure (including dynamic copies and DMA/IRQ effects),
lifetime across loops/free/reuse, and target+return proof for every admitted
callsite. Until then, keep unproved candidates diagnostic and not callable
through inferred dispatch. Numeric PCs are report locators, not grants.

## Bounded Thumb STMIA effects

The inspector admits only a nonempty Thumb-1 STMIA register list that
does not include the base, with an exactly known aligned RAM base and
known stored values. It enumerates beats in ascending register order,
checks that all physical word addresses and writeback remain contiguous
inside the same canonical RAM bank, and applies the final base update.
It does not treat unchanged bytes as permission to ignore a write.

An otherwise identical scheduler survives two disjoint words. Either
the first or the second beat overlapping the callback word defeats
unique publication, including a same-value mirrored write. A later
scalar write using the advanced base verifies that writeback is used by
subsequent effects. Empty lists, base in list, unknown base or stored
value, mirror wrap and overflow/malformed bases reject fail closed.
These are full-word beats; this adds no new partial-byte, ARM STM/LDM,
exception, interrupt, dynamic range, or host lifetime proof.

## Bounded Thumb PUSH effects

PUSH reuses the same ordered, canonical word-beat recorder as STMIA.
It requires a known aligned SP and nonempty list of low registers and/or
LR, enumerates low registers ascending and LR last, begins at SP−4n
and writes back that address. All beats and the exclusive endpoint must
lie in a single continuous physical RAM range. Empty lists, unknown SP
or values, misalignment and mirror rollover are rejected, not emulated.

The synthetic controls distinguish disjoint adjacent words from a
first-beat direct or second-beat mirrored same-value callback rewrite.
An additional PUSH after a disjoint two-word PUSH uses the updated SP and
overlaps the slot. This extends only the static experimental subset;
these witnesses neither run the stack instruction in the JVM nor grant
a callback, or cover ARM PUSH, POP, exception entry, or stack ownership.
