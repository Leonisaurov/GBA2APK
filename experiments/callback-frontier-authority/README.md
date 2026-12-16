# Local ordered publication as a callback receipt

The ordinary callback prepass mixes addresses from several independent
recognizers, then sends its successor occurrences to the general queue.
Presence in this queue is not provenance: it may mean anything from an
interrupt candidate to a guessed root's already decoded descendant.
The reset-only frontier scheduler cannot use a late, untyped queue
occurrence to distinguish these cases.

`--audit-rooted-slot-publication` (requires
`--audit-rooted-rom-cfg`, detached Java and an audit file) observes a
narrow candidate chain. The existing pre-pointer CFG must first reach the
start in Thumb mode. Two ROM literals must reach a word STR into a canonical,
aligned WRAM slot. A single exact Thumb B must connect that publisher to a
decoded LDR, LDR, CMP #0, BEQ and same-register BX corridor. Both memory
operations address precisely the same WRAM word; the callback must be an
odd in-bounds Thumb entry, not a standalone BL suffix or dangling prefix.
The matched instruction sites and the literal pools must be disjoint, and
nothing is materialized or executed by the diagnostic.

The receipt preserves publisher, consumer, transfer, slot and target. It
does **not** establish general dominance, absence of asynchronous writes,
or actual invocation by a scheduler elsewhere. A later admission policy
could start from an independently validated source-specific publication
and extend descendants along exact encoded edges. It must not promote the
flat prepass set by name or infer callback lifetime from this local proof.
This diagnostic does not add roots, follow a new edge, update code or
data ownership, alter phase limits, authorize a stored pointer, or change
Java emission.

`node experiments/callback-frontier-authority/check.js`: two layouts
cover opposite publisher branch displacements, both Thumb halfword
alignments, different registers and slot offsets, EWRAM and IWRAM.
The actual CLI emits identical Java before/after enabling the audit.
Negative controls cover dormant publishers, wrong consume slots, BIOS
reserved RAM, narrow stores, wrong transfer registers/predicates/entries,
and missing or pointer-scan-only emitted readers. Synthetic observation
is not a fix for Apotris or a CPU/Android runtime result.
