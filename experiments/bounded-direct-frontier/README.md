# Bounded fairness for the verified direct frontier (diagnostic)

Run `node experiments/bounded-direct-frontier/check.js`. This is an
independent synthetic DAG model, not a translator change, game build, or
proposal to activate globally. Keys include ISA.

Ordinary LIFO traversal fills the first seven eighths of a constrained
budget unchanged. While filling the remainder, reserve at most
`min(32, floor(limit / 8))` selection attempts for older, verified
successors of already emitted certified roots and their statically
verified successors. Track two bounded FIFO lanes: encoded-direct
transfers and link continuations. Alternate lanes when both are present;
when only one is present it can use the reserve. Drop an attempted key
from both lanes, don't track guesses, don't let a speculative parent
endorse its descendants, don't invent roots, and fall back to LIFO when
no candidate or reservation remains. Each lane holds at most the
reservation bound; candidate construction is incremental. A rejected
decode consumes one reservation attempt without consuming an emitted
block. A continuation represents a possible return address, not proof
that the call returns.

The deep DAG reproduces starvation of an older direct sibling and a
potential continuation, despite both having exact receipts. At the
same 40 admitted blocks, the reserved version keeps the 35-block
LIFO prefix and changes the admitted set. The checker reports gains
and *displacements*. The second graph covers an invalid candidate,
a mode-key distinction and an unresolved parent. The under-budget
control preserves exact traversal order. An adversarial duplicated-edge
graph verifies a rejected Thumb key is attempted only once, does not
blacklist its ARM twin and does not exceed the reservation-attempt
bound. The unlinked-node control never produces a root. Only phase A's
remaining budget is modeled; IRQ/relocation reservations are separate
prior allocations and never donated or rescheduled. This policy improves the
tested topology; it does not guarantee universal starvation freedom or
show that Apotris or any actual title would gain an emitted path.

Before any real opt-in, require authenticated phase-A receipts with
exact modes and source blocks, reliable pre-visit rejection versus
admission accounting, a clear provenance policy for potential call
continuations (do not silently promote unattributed successors),
preserve prior-phase reservations and mode-key bookkeeping, and
separate metrics for failed attempts, time and memory. Run
controlled comparisons at identical block caps and report the exact
sets gained and displaced, not just a title-specific success. Check
repeatable Java output under the same policy, untouched default with
the opt-in off, and cold/seek/replay behavior across independent titles
for both gained and displaced paths. Keep default off without such
compiler and runtime evidence.
