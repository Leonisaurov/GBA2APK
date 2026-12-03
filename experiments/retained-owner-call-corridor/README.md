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
