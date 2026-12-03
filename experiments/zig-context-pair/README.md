# Zig bounded context/callback pairs (original linked fixture)

Run `bash experiments/zig-context-pair/check.sh` with Zig 0.14.1,
GNU ARM binutils, and mGBA libretro (`ZIG`, `MGBA_LIBRETRO`, optional
`ARM_NONE_EABI_PREFIX`). The runner creates and deletes its own
build directory and Zig caches. It neither reads a game ROM nor
creates a product build. No binary or generated metadata is included.

The fixture's reset code supplies actual ARM BL receipts to the same
consumer. The verifier matches its unsigned selector guard, two
eight-byte cells, literal table address, context load into r0,
preserved step in r1, callback in r2 and final BX r2. An invalid
selector returns before the loads. Linked section bounds and flags
restrict this original fixture's immutable domains; labels and
exports are not used to decide who owns data or which callback
instructions have the right ABI. These bounds are fixture inputs, not
an interface for trusting metadata supplied by general ROMs.

Data-shape and callback-body evidence stay separate until a scoped read
can be justified. A context must point to the beginning of an
eight-byte object, and the callback must start an exact emitted leaf
in code, read one explicit aligned field through r0, use r1 as the
other word, and return without escape. The verifier forbids reading
the context contents at all. Altering the synthetic context words
across both objects produces exactly the same evidence. It does not
extract seeds, certify additional fields, or permit runtime code or
data regeneration.

Four controls reject the scoped read: interior context, interior
callback address, store escaping the context address, and callback
compiled with reversed ABI. The remaining independent half of the
evidence is kept. mGBA independently checks the original positive
CPU behavior (42, 71, and zero for the invalid selector, then return).
This held-out compiler layout is not an admission rule for Zig RNG,
FireRed, or any other title.
