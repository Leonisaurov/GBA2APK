# Partial writes at a retained callback slot

Run `bash check.sh SCRATCH_DIRECTORY` here (Node and ARM GNU binutils).
One original synthetic guest publishes a callback word, then a conditional
chooses a constructed EWRAM mirror base or a base loaded from unproved
RAM. Both branches join at the same STRB with displacement 1. Its value
is the same byte as the original callback's second byte; a whole-word
equality check could not notice this case.

The diagnostic consumes the raw captured effects from accepted Thumb
blocks. It reports one physical overlap at slot lane 1 and one unknown
base independently. For a neighboring proposed slot, the known lane is
disjoint and the unknown base alone still blocks. The numeric slot
identity here is a fixture input, not inferred ownership, and absence
of this one barrier would not authorize anything. No runtime, guard,
authorization or production logic is changed. The test verifies the
callback remains in the ordinary emitted dispatch table and every
generated Java file is unchanged by the audit overlay.
