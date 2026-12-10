# Experimental typed initializer for a bounded DMA queue

Run `node experiments/typed-empty-dma-queue/test.js`. No ROM, compiler build,
network, or Android required. The synthetic fixtures represent compiler-side
normalized memory operations and two guarded control-flow roles. Nothing adds
a compiler option or modifies standard Java output. No file name, hash, guest
address or copied bytes confer authority.

The deliberately narrow model checks the complete reachable slice, dominance of
startup initialization, ordered success and failure edges, index stride and
field width, counter/capacity and cursor ordering, and canonical non-overlap of
other modeled accesses. Enqueue's abstract guard means unsigned count within
capacity and nonnegative cost <= limit - used with used <= limit, not a
potentially wrapping addition. Drain's checked cost effect is a fixture contract,
not a claim that a particular title maintains budget that way. Only typed words
are emitted as evidence: zeros in the empty records, counters and cursors, and
a positive u32 budget, with canaries verified in the fixture.

This checker does **not** decode ARM/Thumb, infer CFGs, authenticate that
the supplied CFG covers all callers or IO writers, prove a DMA target disjoint
from the queue, or model interrupts/DMA timing. Its normalized operations
(including the disjoint DMA effect) must ultimately come from compiler evidence,
never user-supplied annotations. No use for product lowering without proving
the normalization, alternate entries, and memory effects; reject unresolved
stores, register-controlled spans, potential IRQ/reentrancy, and mirrored
aliases. In particular, the fact that a startup copy is 212 bytes is not proof
of its semantics. To use this model with a retained load-substitution AOT plan,
derive the initial fields from observed general role evidence and compare the
compile-time initializer against those typed values; any mismatch must deny the
plan without authorizing generic ROM reads. The original caller/helper/return
and store effects are separate obligations.
