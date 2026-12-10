# CRT fill ownership and physical destination overlap

Run `node experiments/crt-fill-overlap/check.js`. This experiment uses
an original Node buffer for the CRT descriptor geometry checks and
locally authored effect/ownership records for the independent
verifier. It never reads initializer bits or invokes a compiler
build, game, emulator, external metadata or hardware.

An active aligned word-fill writes N words but needs authority for
exactly one source word and one source witness. This describes
distinct source addresses and ownership, **not one runtime read**:
the original BIOS/runtime can read the same address repeatedly.
A copy needs a disjoint partition of the complete source span.
Duplicate, gapped, overlapping and foreign offset witnesses do not
supply that authority; matching word values would not help.

The destination test is independent of source sharing. Adjacent
half-open ranges and different physical RAM banks are allowed.
Two locally valid rows do not form a valid table if an active later
row overwrites a prior row's destination, irrespective of operation
role or order. The aligned mirrored EWRAM control has a physically
overlapping offset despite a different integer address. Normalizing
it is diagnostic only; a noncanonical destination still fails
admission in the model and the existing ordinary geometry helper.
Wrapping/misaligned ranges are refused rather than silently rounded.
An inactive count-zero row has no ownership obligation or physical
write interval in this model. An empty or all-inactive list grants no closure.

This is complementary to the previous CRT plan-closure experiment:
the new controls are active fill, copy/fill overwrite in both orders,
and an aligned false-disjoint mirror. No production policy, runtime
access or compiler output is changed.
