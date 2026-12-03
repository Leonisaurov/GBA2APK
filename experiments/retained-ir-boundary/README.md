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

The publisher now uses a typed scalar store row, not a debug mnemonic.
In the disposable recompiler, the observer classifies the raw Thumb
halfword with the existing diagnostic effect decoder after selecting
ordinary lowering and before serializing its Java line. It retains the
row only in the resulting non-alias block. The bridge checks block/site,
width, base/data registers, offset and lack of writeback against the
encoding; it separately checks the same block's encoded direct edge
after the store and re-decodes the branch target. Ordinary versus
instrumented Java must be byte-identical. The real STRB derivative
exports a one-byte effect but fails publication. Narrowed evidence,
missing edge and alias substitution also fail. Scheduler-load debug
locators elsewhere in this laboratory seal are unchanged; the new row
does not prove owner liveness, retirement, arbitrary transformed stores
or general CFG closure, and nothing consumes it at runtime.

The same disposable pre-format hook now exposes ordinary typed Thumb LDR
rows for the scheduler. In this straight-line witness, two aligned
immediate word loads are adjacent: the owner-link destination register is
the exact base of the slot read, and the slot read consumes the same
canonical word as the typed publication. The actual operand bits and
bounded LDR-literal/MOV-LR/BX suffix show that the slot data survives
untouched into BX. Both publisher and separator need a unique encoded
forward edge; the inspector still rejects an escaping owner or uncertain
path. The original assembled wrong-lane and unresolved-branch siblings
are rejected, as are report substitutions. No scheduler load in this
bridge needs a text mnemonic. No claim of arbitrary register provenance,
full predecessor/owner closure, interrupt safety or runtime authority
is made; the fixture still only checks one static receipt.
