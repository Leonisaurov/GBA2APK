# Diagnostic owner preservation across one Thumb BL

Run `bash check.sh SCRATCH_DIRECTORY` here with GNU ARM binutils
(`ARM_NONE_EABI_PREFIX` optional) and Node. Four original synthetic
objects exercise the same publish/schedule roles.

The publisher receives an owner, preserves it in R4 across a decoded BL
with paired BX LR, reloads the row after the call, and locates an aligned
word publication. Its separate scheduler takes a row as an input,
loads one ordinary word and branches through that register. The two
results are separate candidates, and comparing them requires a supplied
identity of the row and equal slot lanes. Mutating R4, an unresolved
callee branch, different row identity and a shifted scheduler lane are all
refused. GNU symbols locate bounded fixture roles; no title address,
ROM content or specific retail shape is inferred.

The checker handles only one exact leaf/call shape. It does not execute
the guest, prove stack ownership or alias closure, connect producer
retirement to scheduler ingress, or create a callback grant. A public
comparison for future work is Apotris 4.2.0's scene destructor: it
reloads a virtual target from an object whose vptr is written and later
freed. That is a distinct vtable-backed lifetime, not the mutable
callback-slot arrangement tested here. No game is compiled or included.

## Row-local leaf effects

Run `node experiments/retained-owner-call-corridor/check-row-leaf.js`.
The separate descriptor starts at a provided candidate writer and bounded
row layout. It decodes a saved owner register, the direct Thumb call, a
straight-line row-local leaf, the exact same owner-field reload, the
callback-word store, and a balanced Thumb return. The helper's low
registers and row-relative reads/writes are tracked; scalar arithmetic
cannot invent address provenance. A wrong row reload, a byte or halfword
store overlapping the callback slot, a lane outside the row, an unknown
exit and a target overlapping the writer/helper all refuse.

The caller must independently prove the extent, owner and stack
non-aliasing, entry reachability and allocation/lifetime. The descriptor
does not validate the callback body and cannot provide a translation root
or a runtime grant.

A bounded prelude can inventory scalar halfword stores to independently
decoded absolute work-RAM lanes. Those stores are returned as effects,
not automatically treated as disjoint from the scheduler, owner, or stack.
MMIO, unaligned and repeated lanes are rejected. A join must evaluate all
these effects before doing anything with the resulting descriptor.
The prelude can interleave those effects with row reloads, row-local
halfword operations and scalar addition. A reload from a different owner
field, a write to the eventual slot before the leaf, and a scalar used as
an address are rejected. The consumer still must prove owner identity.
