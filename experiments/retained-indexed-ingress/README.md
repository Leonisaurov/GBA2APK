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

Activation also names the six physical binding ranges: owner row word,
owner task ID, task active byte, task callback word, and the two aligned
halves of the task's owner pointer. All must be valid RAM lanes, disjoint
from each other and the selected row. A write overlapping any of them
ends the generation; neither unchanged bytes nor republishing the slot can
restore it without a new trusted activation. Tests cover each dependency
through mirrored byte/halfword effects and an adjacent nonoverlap.

`commitAllocation` observes the actual word write to the binding before
validating the return value. In particular, `index == count` never becomes
an activation, even if the guest stores the one-past-end row or reuses an
old row value. The write revokes the earlier binding but leaves an
independent live row alone. A successful claim must also name the exact
computed row and its observed active state; these remain trusted inputs.

Identity, generations, activation and actual reads/writes are model
inputs from a trusted observation layer, not derived from emitted code.
Neither the allocator's success nor the identity of these ranges is yet
inferred from a commercial input by this test.
This does not prove closure of dynamic ingress or asynchronous writers.
The output is a boolean corroboration only: no root is seeded, no
one-shot grant is minted, and there is no runtime integration.
