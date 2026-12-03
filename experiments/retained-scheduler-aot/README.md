# Original AOT witness: retained scheduler ingress across another block

Run `check.sh SCRATCH_DIRECTORY` with a writable scratch directory,
ARM GNU binutils, Bash, Node.js and a Java 8-targeting JDK.
The ordinary recompiler emits the original ARM/Thumb fixture with an empty
profile; the script deletes the generated cartridge before both JVM runs.
A test-only weave removes one known synthetic callback from the ordinary
dispatch switch and retains the exact same emitted body in a private switch.
The baseline uses the unmodified emitted dispatcher.

The guest starts with an empty slot, actually stores a callback, executes
a separate block with an observable side effect, then runs a scheduler
which reads the same owner's row and slot and executes the original BX.
The callback increments 7 -> 8 and the original BX LR reaches a distinct
return marker. The independent expected values and the ordinary AOT
baseline must agree with the private path.

The negative executes a second genuine guest store of the **same word**
in the separator. Unmodified AOT still runs the callback; the test-only
private path must refuse before entering the callback. Its counter stays
7 and it does not reach the return marker. Counts of ordinary observed
read/write effects guard against prefilled or assumed publications.
Direct ordinary dispatch to the removed entry is separately asserted
to return no implementation.

The probe tests one isolated scheduler and one frame, not hardware DMA
or IRQ events, allocator/ownership discovery, full lifetime invalidation,
nested audio, an Android build, or a commercial ROM. The synchronous
post-body test observation is not a claim that hardware retirement is
atomic. Nothing in this directory is linked into production.

## Optional per-instance capability probe

Run `check-capability.sh SCRATCH_DIRECTORY` to reuse the fixture with an
extra test-only guard. The script places an overlay copy of `Game.java`
in scratch and weaves a private dispatcher in generated Java only.
Neither the normal Game source nor the compiler is changed.

Follow the actual four byte writes + observed word STR to create a
host-owned epoch bound to one Game and owner/row/slot. After the separator,
the exact emitted scheduler's owner link read and slot read can generate
a separate, one-use dispatch grant. A numeric PC merely selects which
path to ask about: exact guest registers and prefilled RAM do not cause
private entry without actual publication and a live grant. The probe
checks same-instance replay, foreign instance, and unmodified ordinary
dispatch not finding the private target.

The actual EWRAM byte-store sink invalidates the epoch on either watched
owner link or slot lanes before writing, regardless of value. Both
direct and mirror same-value slot stores in this same fixture must
prevent execution; the callback's unrelated counter write remains
allowed while the valid grant is consumed. The reference uses the
same 7 -> 8 counter and original return marker and link expectations
as the earlier baseline.

This is a bounded, same-frame, no-interrupt test contract, not a complete
runtime ABI. To admit longer-lived real ownership requires proofs of
emitter provenance, ownership lifetime, precisely retired blocks, the
full set of DMA/IRQ and bulk/restore/reclassification writers, and
cancellation across dispatch boundaries. The temporary transient field
alone is not a restore invalidation hook. No production enablement or
commercial ROM claim follows.
