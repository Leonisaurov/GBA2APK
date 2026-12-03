# Cohesive exact-IWRAM image prototype (JVM only)

`check.sh CLANG TRUSTED_MGBA` uses GNU arm-none-eabi binutils
(`ARM_NONE_EABI_PREFIX`), JDK and Node. It compiles the existing
original holdout, emits Java in a temporary directory, modifies a
temporary copy of Game.java, removes the synthetic GBA file, and
compares the detached harness's F1 output with mGBA.

Unlike the earlier fixture-only identity experiment, the generator
consumes the per-installer attribution audit, classifies and lowers
each accepted donor from its own tagged entry, and embeds that manifest's
image and installer digests and exact arguments. No ARM/Thumb image,
instruction-data payload, interpreter, or guest-computed digest is
generated. Runtime admission checks the matching generated installer
record, actual mode and retired-site PC convention, and live DMA3
register operands. The immediate upload installs identity only on the
matching successful branch of the existing DMA path, after raising
the new prepared span and finishing count/address/enable effects.
This intentionally recognizes exactly two images in one 32-byte window.

Dispatch intercepts the entire scoped window before legacy lookup,
checks PC and mode, and requires its exact active image and prepared
code. All writes to that physical window, including mirrored writes,
revoke identity: guest byte/half/word stores, ordinary DMA (including a
partial overlap), or prepared RAM paths that can bypass byte stores.
An IWRAM BIOS clear revokes it; a disjoint tail reset and EWRAM-only
clear do not. There is no attempted recovery from legacy code
dispatch for a rejected key.

The generated wiring still uses a checked source emitter substitution
in the fixture directory, not a product compiler lowering or Factory
integration. The static audit covers one bounded reset corridor only.
No snapshot/Android slots, mid-block interrupt, timed DMA bank
installation, adversarial generated Java, or commercial game support
is claimed. Legacy diagnostic restore is deliberately not included.
