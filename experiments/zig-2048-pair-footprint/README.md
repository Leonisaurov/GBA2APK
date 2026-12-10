# Linked context/callback footprint in public 2048 Zig

Run `node experiments/zig-2048-pair-footprint/check.js` with the
pinned public 2048 Zig 1.0 asset. An optional second argument is
the existing generated Java directory from the earlier static audit.
Linked-code proof is self-contained in the pinned binary; the optional
argument independently corroborates emitted dispatcher entries. It does not build
anything, play a game, inspect artwork, read or reconstruct the
cartridge bytes behind initialized .data, or change code generation.

The first and second word come from the same ROM pair. They are
written to and later reloaded from distinct caller stack slots.
The context goes in r0 and the callback word goes in r3. The proved
BL reaches the exact BX r3 veneer, and linked pointer mode selects
the actual emitted Thumb destination. Independently, a stack-relative
output argument is formed in r1, and the exact callsite sets r2 to
4. This proves a particular dependency, not a complete family of
callers, case indexes, or different output lengths.

In the aligned, nonzero, length-four branch the callback spills the
r0 context, takes the short path, restores the same context from
the preserved slot, and has one word read and one word write at
each of offsets +0, +4, ..., +28 in an uninterrupted examined
window. The checker records widths, directions and offsets only
in that window. A separate bounded tail pass identifies the possible
fallthrough's stack-relative word store and a byte-store loop site
whose address has a computed register base. It verifies no reload of
the original context spill there and verifies the original context
register is replaced before either store. For the inspected length-4
call, the loop's symbolic store addresses are caller SP at BL plus
32 through 35, conditional on the spills retaining their values.
No absolute SP, physical alias exclusion or absence of asynchronous
mutation is proved. A separately taken branch can go straight to return.
Code-reader mutators reject changes to the context accesses and the
output loop's base, index and increment independently of the release hash.
It does not
decode or describe the math on the context's fields. This bounded
footprint does not prove the extent of the underlying object,
which bytes are its original initializer, absence of extra accesses
on other paths, absence of callbacks/interrupts/aliases, or global
trust in every descriptor in ROM.

Unlike the original Zig context-pair fixture, this callback is not a
read-only two-argument leaf. Context state is written; there is a
separate output argument and length; stack spills and branches
participate in the call. Its real data dependencies are now narrower
than an opaque whole .data copy, but admission would still require
independent typed ownership and initial materialization, plus
path-specific mutability and alias/escape checks. No seed or runtime
resource is produced by this audit.
