# Sparse, nonperiodic signed coordinate pairs (proof holdout)

This original Node-only fixture is a proof/guard model, not a recognizer
or a Java emission change. Run `node check.js` in this directory. It
uses generated values only; it does not need a ROM or a compiler.

Instead of a periodic counter or the sequential byte-pairs used by a
different proof, a finite branch selection proves only three exact
mapping pairs: selector 2 -> row 0, 7 -> row 3, and 31 -> row 6.
A fourth selector exits through the original default path.
Even if the physical row layout is regular, the permitted rows are
**not** the enclosing interval; intervening bytes neither become
readable nor influence the proof. The model preserves a signed and an
unsigned consumer of the same second halfword.

A future materialization receipt would require a rooted CFG of the
selector branches; no indirect/re-entry path may provide an unproved
selector at the consumer. Every taken incoming state must establish
the same base ownership, exact sparse row selection and access lanes.
Require immutable bounded cartridge bytes and nonoverlap with
independently established code, literals owned by some other consumer,
or a write/overlay range. An inactive state must remain on the
original fallback. Each site-specific guard must confirm the live row
and lane before selecting a typed value; the runtime must not expose
a generic ROM range. An odd LDRSH is not a valid paired-halfword lane
and must remain on the original access path, whose semantics differ.

The test supplies these predecessor facts instead of discovering them.
Its negatives cover missing/unclosed predecessors, conflicting mappings,
code/literal and writable overlap, skipped rows, out-of-range indices,
wrong lanes, apparent mirrors, misalignment and cartridge-backed mode.
No claim is made about arbitrary nonperiodic tables, all compiler shapes,
or an actual title.
