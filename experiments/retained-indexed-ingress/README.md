# Independently indexed retained scheduler ingress

Run `node check.js` here. This diagnostic contract adds one predicate
to the existing owner-lifetime and direct scheduler tests: an incoming
scheduler edge independently derives the exact raw row from its own
bounded index/stride/layout, samples the active byte and an exact slot,
and binds those observations to the current physical row incarnation.
A same-valued row address alone conveys no generation. The producer
receipt and consumer sample must match the same current owner/task/row
epoch, including slot- and activity-lane epochs.

A separately known mirror entry may reach the same physical row; a
numerically plausible mirror is not accepted for the wrong incoming
edge, nor are ambiguous or unknown entries, out-of-range index,
misalignment, wrong slot and inactive controls. A distinct adjacent
write preserves evidence. Overlapping byte stores through a mirror,
even unchanged, invalidate it. Deactivation/reuse yields old and new
receipts that fail across generations even when row and target repeat,
including reuse with the original owner/task identity objects.

Identity, generations, activation and actual reads/writes are model
inputs from a trusted observation layer, not derived from emitted code.
This does not prove closure of dynamic ingress or asynchronous writers.
The output is a boolean corroboration only: no root is seeded, no
one-shot grant is minted, and there is no runtime integration.
