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
