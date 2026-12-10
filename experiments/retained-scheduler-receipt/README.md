# Connect the static receipt to the temporary JVM guard

Run `bash experiments/retained-scheduler-receipt/check.sh SCRATCH_DIRECTORY`
with ARM binutils, Python, Node and a JDK. The fail-closed adapter reads the
two bounded synthetic binaries, without passing symbols or configured guest
addresses to the static inspector, JVM guard or weaver. The positive receipt
supplies the original Thumb entry, separator, scheduler, callback and resume
keys and the untagged owner and row. JVM code still checks live writes and
loads, epoch identity and a one-shot grant. The test-only weaver verifies
that the callback is a unique emitted key and removes its public dispatch.

The original fixture has one good branch and two alternative same-value
writers (canonical and mirror); closed static admission correctly refuses
it before producing any JVM program. The clean synthetic derivative alone
is translated in this check, and the guard must execute its private callback
and return, yet refuse matching forged memory and cross-instance/replay
attempts. ROM files are removed before the JVM executes.

The adapter is a fixture recipe, not a general emitter: the legacy guard
still assumes its synthetic register assignment, an owner field at +4,
an aligned word slot at +0, and its fixed publisher/separator structure.
The inspector's fixture-only decode is not yet the recompiler's decoded
graph. A production bridge needs byte-accurate compiler IR with predecessor
and register provenance plus full ownership, writer and escape closure;
these tests do not certify those or the IRQ version.
