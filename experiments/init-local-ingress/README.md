# Local CFG ingress proof for ROM-discovered startup iterators

Run `bash experiments/init-local-ingress/check.sh` with GNU ARM
binutils and Node. This is a local proof overlay, not enabled in the
compiler or the previous experimental runner. It does not rerun F1.

It checks first direct reachability from the validated ROM boot caller.
The narrow Thumb walk includes both sides of each conditional branch,
records predecessor sets, rejects unrecognized control edges and keeps
the veneer and each returning callback leaf outside ordinary CFG edges.
Only a recognized linked call is summarized by the exact return
continuation; the veneer must not also be reachable as ordinary code.
The conditional branch must be reached only via the unsigned comparison.
The cursor load, call, and return branch each require the precise
predecessor. The isolated assembly fixture has a balanced push and
a matching outer return form; no partial entry to its last two steps
is allowed.

Three negatives preserve the *shape* of both original iterator loops
but add ingress from earlier in the caller: direct branch into the
cursor, direct branch after the comparison and a new BL to a callback
with the new caller's unrelated return address. The earlier ROM matcher
still discovers both local plans in each negative; the added CFG check
rejects all three.

This is not global ingress exclusion. Outside callers, other reachable
ROM components, interrupt/vector ingress, branch targets materialized
through arbitrary registers, and dataflow/stack interference from
ordinary stores are unproved. Leaf destination is restricted to EWRAM
to exclude the fixture's canonical IWRAM stack; no general memory
ownership follows. An owner-level pass would additionally need complete
unique ingress and proof that no unmodeled writes affect the link frame.
