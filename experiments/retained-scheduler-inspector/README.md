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
