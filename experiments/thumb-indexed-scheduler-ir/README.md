# Bounded Thumb indexed scheduler descriptor

Run `bash check.sh SCRATCH_DIRECTORY` with GNU ARM binutils and Node.
The diagnostic reads original linked halfwords and bounded literal
locations. It proves zero initialization, unsigned bounded u8
induction with increment by one, and affine row arithmetic using
shifts and sums. It checks physical RAM continuity, a separate
active-bit test, a nonoverlapping word slot, and its data and row
operands feeding an exact veneer and paired continuation. The two
original layouts use distinct arena, bound, stride, activity byte and
slot offsets. Separate originals alter induction, activity mask,
slot lane or backedge branch; every alteration refuses.

This descriptor describes one bounded observed block shape only.
The caller supplies trusted static block locators (GNU symbols in the
fixtures). It does not close other incoming edges, prove a callback
preserves loop operands, attach ownership or a generation, seed
translation, or authorize dispatch. All literals and emitted output
in the fixture are generated, not game material.

## Post-callback local continuation

The second assembly layout now reads the same activity bit after the
callback can return. Its inactive branch meets the induction latch
directly; the active branch passes the row to a bounded known leaf and
then meets that same latch. The leaf must be a straight sequence of
immediate writes only to R0–R3 and a paired BX LR. An instruction
changing the induction state, a callee writing the active mask
register, or a decoded extra side entry to the middle of the continuation
is rejected. The check requires a supplied list of independent side
branch sites and rejects those that enter this local corridor; an empty
list is not a claim that a whole program has no dynamic side entries.
The original callback remains unresolved and is not assumed to preserve
any register; the continuation witness is conditional on validated
entry state. It still has no effect on translation or runtime authority.
