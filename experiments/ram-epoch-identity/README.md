# Fixture-only RAM image identity
Run: bash experiments/ram-epoch-identity/check.sh CLANG TRUSTED_MGBA
with an ARM GNU binutils prefix, Node, Python and a JDK.

The normal compiler remains unchanged. The test uses the original C and
assembly from compiler-holdout-ram-epochs. A private postprocessor
accepts only the two synthetic overlapping DMA installers proven by an
exact local loading, publish and linked dispatch sequence. It attributes
an ISA tag to each installer before invoking the ordinary bank classifier
and emits the original operations as Java using the existing translators.
No raw ROM bytes or runtime instruction interpreter are installed.
The only runtime change is to a temporary copy of Game.java.

An identity is published after a successful exact DMA transfer, and
dispatch checks active identity, PC, current Thumb bit and full live
instruction coverage. CPU writes (including mirrored addresses) or
ordinary untyped DMA over the live code invalidate authority, even when
the written bytes have not been shown to differ. A disjoint write
preserves identity. The checks also reject never-installed entry,
stale ISA after replacement and forged length at the known installer.
Java with input deleted and independent mGBA must agree in F1 for both
overlap cases: Thumb-to-Thumb (same tagged PC with two distinct bodies)
and Thumb-to-ARM (same physical window, different instruction mode).

Not a production design: the identity is a single fixture-local token,
not a multi-bank runtime map. It is deliberately transient and does
not prove snapshots, repeated installs by multiple callers, interrupts,
partial executable regions/copy schedules, or cycle-level parity.

The diagnostic runner also checks IWRAM RegisterRamReset (erase
revokes; re-entry after both exact reinstalls succeeds). Snapshot restore is **not supported**: fresh restore cannot
recover the intentionally transient image token. Same-instance restore
can retain the previous active image while RAM/prepared spans revert.
The known same-Thumb witness then yields 118 instead of 9; the
mixed-ISA witness refuses the saved Thumb PC under stale ARM identity.
The runner labels these results as known limits, not passing snapshot
semantics. This experiment must remain strictly isolated until restored
identity is cleared or validated atomically against correct RAM image
provenance and restore schema, including save/rewind/resume paths.
