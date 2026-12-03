# Minimum receipt for a predicated ARM load-to-PC

Design note, not a compiler change. The initial subset is ordinary ARM
word `LDREQ pc,[Rn],#imm` in the current emitted path, excluding R15 as
base, LDRT, byte loads and register offsets. Other conditions/addressing
forms remain unknown until their predicates and address calculation can
be checked with equivalent evidence.

| Field | Minimum evidence |
| --- | --- |
| Site | Current ARM PC, original encoding, predicate, base relation, post-index offset and ARM destination mode. Never interpret the loaded bit 0 as an instruction-set selector. |
| Predicate | Reachable CFG states and their exact flag-definition epochs. If every state sees a false predicate, no memory effect, writeback or PC edge occurs. Otherwise inspect every feasible taken state; unrelated or incomplete state coverage is unknown. |
| Cell | Exact, aligned, ordinary WRAM word address before writeback; resolve mirrors to physical byte lanes. Require initialized, materialized data, not virtual or missing data in detached runtime. Retain the raw address for the original bus operation. |
| Producer/lifetime | A retired whole-word store of the value, e.g. address formed by ADR followed by STR. It must reach the load on every taken path; calls, unbounded stores, overlapping byte/halfword writes, or unresolved DMA/IRQ/other hardware writers invalidate that fact. An instruction being adjacent or having the same predicate spelling is not enough. |
| Destination | Record the loaded word as well as its ARM dispatch key after the ordinary PC-load mask. The first subset admits one exact key in the emitted cartridge code; it does not admit RAM code on the existence of a stub alone (a live matching installation proof would be separate). |

A minimal report has `not-taken`, `closed` and `unknown(reason)`.
A closed record includes per-path reaching writer and canonical cell
identity, the normalized dispatch key, and the requirement that the original
one-read/writeback/PC sequence execute. It is neither a replacement for the
load nor a proof of runtime reachability. A matching code address may be
present due to unrelated static edges; availability is only the last check.

## Application to existing evidence

- `false_ram` and `false_io`: the observed incoming EQ is false; the
  original condition wrapper prevents both access and writeback. To claim
  this statically requires that the actual flag construction be proved.
  A known false path does not require identifying its memory address.
- `true_retained`: the synthetic ADR/STR provides a concrete producer to
  check; with the address/value lifetime proved, the fixture's independently
  emitted target satisfies the last check. The current compiler does not
  construct this receipt. Its reported dynamic edge remains correct.
- `true_unproved`: even if its taken-path source is recovered, the target
  is not emitted, so the receipt remains unknown. Actual Java reads once,
  performs writeback and then reports the unsupported dispatch. Do not
  silently reinterpret that as before-effect rejection.
- A taken MMIO access is outside this receipt. Do not speculate the read
  (including an observer/bus access), treat MMIO as a pointer table, or apply
  post-index writeback during classification. An optional fail-closed mode
  would have to reject before effects under separate semantics. The reporting
  path should preserve today's guest execution rather than add that policy.

## Two counterexamples

1. `STR` to `0x02002400` does not survive a later `STRB` to
   `0x02042400`; their first byte lane is the same EWRAM cell. A numeric
   address comparison would falsely accept an old function pointer.
2. A predicated producer can be skipped even when the consumer is taken.
   For example, `STRNE` then `LDREQ` with the same Z value; or two EQ
   predicates with a flag-producing instruction in between. A receipt must
   track the intervening flag version/path, not match predicate mnemonics.

`node check-receipt-contract.js` tests this proof contract against supplied
abstract paths. It does not implement the required CFG/dataflow collector,
prove a hardware quiet interval, change reports, or run guest code.
