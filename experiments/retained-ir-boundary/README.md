# Retained callback: compiler IR boundary, observer only

Run `bash check.sh SCRATCH_DIRECTORY` here with Node, Python 3 and ARM
binutils. A disposable copy of the existing recompiler exports a fixture
view of its block objects to the audit. Inspection is restricted to the
original synthetic scheduler and its escaped-owner derivative. No runtime,
guard changes, or third-party cartridge.

| Required evidence | Already present | Missing at the boundary |
| --- | --- | --- |
| ISA and instruction site | Block key tags ISA; source PC survives in ordinary debug comments | Structured decoded operation, width/predicate and def-use for each retained site; do not parse debug comments in production |
| Control and scheduler jump | Successors include direct targets/route; exit gives BX site and family | Complete predecessor coverage, BX register provenance, resume operand provenance; seeded case existence never closes an indirect edge |
| Owner and publication | Emitted ordinary reads/writes; detached literal receipts | Structured memory effect with width, base/value refs, canonical byte lanes, object/field identity, same-epoch provenance across blocks |
| Escape closure | Ordinary Java can express a pointer store | No owner graph or conservative invalidation for unknown/escaping aliases, calls, DMA/IRQ, reuse or restore |

Both programs emit the callback under the ordinary empty-profile
recompiler, and both leave the scheduler BX marked `dynamic`. Only the clean
program yields a private **plan** in the separate inspector; storing a
mirrored owner pointer outside the admitted chain yields no private plan.
No private Java is emitted by this observer. This controls a common false
positive: presence of ordinary translated code proves neither a unique
writer nor authority to route through the private gate.

Proposed next experimental boundary: capture typed decoded memory and branch
effects immediately after decoding and before Java lowering, paired with
accepted block keys and instruction widths. Include direct predecessors and
explicit unknown edges, keep known values separate from provenance, and attach
diagnostic `ownerInit/store/ownerLoad/slotLoad/call/resume` locators only when
the data flow can prove them. An incomplete predecessor, byte range, escaping
write, alias, lifetime or target body retains an explicit reason and must not
produce an admission plan.

## Publication block coherence seal

The optional laboratory check also binds one eligible receipt to one
ordinary emitted Thumb publisher. It requires a unique non-alias block
and dispatch entry; it cross-checks the exact publication store site,
publisher-to-separator edge, owner/slot reads and dynamic scheduler BX
against the observer, then hashes the fixture, receipt, graph, published
body and normal Java dispatch shards. The validation rejects an escaped
owner despite its emitted entry, altered publisher edge or scheduler exit,
Java substitution, duplicate dispatch case and changed fixture bytes.

This is a trusted experiment rechecking artifacts from the same run, not
a signature or trust in unverified reports. Debug-text and Java patterns
here are fixture locators, not a complete semantic binding, static
predecessor closure or lifetime proof. An accidental ordinary case or
numeric PC is not authority. No dispatcher consumes this seal; the first
missing production-quality link is a compiler-owned typed effect row
bound to semantic lowering and its checked direct-edge/unknown-edge set.
