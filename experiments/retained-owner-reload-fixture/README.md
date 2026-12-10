# Retained callback after an owner-relative reload

Run `bash experiments/retained-owner-reload-fixture/check.sh [MGBACORE]`
with GNU ARM as/ld/objcopy and Node. Set `ARM_NONE_EABI_PREFIX` if
needed. The optional trusted mGBA libretro core creates an independent
guest-execution oracle for the two positive marker cases. The harness
assembles tiny original programs in a temporary directory, strips and
removes the ELFs, and gives only the resulting bytes to the proof test.

The exact ARM boot jump anchors an original Thumb driver. A linked
creator stores `arena + index * stride` into that caller's owner
object and marks the row active. A separate returning writer keeps the
original owner in saved R4 across a short decoded direct helper. The
helper's only store must not overlap the owner pointer. The writer
reloads exactly that slot and publishes one literal Thumb pointer to
the independently decoded scheduler's callback field. The scheduler
checks index, row stride/base and active lane, then loads the exact
word into BX. The two layouts relocate code, EWRAM/IWRAM arenas and
owners, row stride, index, pointer offset, callback offset and markers.

Each layout also links three isolated negatives: different owner with
the same field offset, helper rewriting the owner pointer with its
unchanged value, or correct raw callback written to an adjacent field.
All refuse for different explicit reasons. The optional reference
executes only the positives; rejection is a proof result, not a claim
about what an unchecked negative would do on hardware.

This test deliberately recognizes one original instruction template,
not production compiler IR, broad helper side effects, global ingress,
allocator generation, asynchronous invalidation, partial hardware
timings or runtime admission. It produces no translation nominations,
does not change any dispatcher, and uses or records no game data.
