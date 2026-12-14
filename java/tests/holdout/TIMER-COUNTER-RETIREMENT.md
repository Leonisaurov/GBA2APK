# Dynamic halfword observation (opt-in)

`--observe-halfword-boundaries` is an experimental AOT partition pass for
detached Java with `--cart-fetch-timing`. It is independent of
`--irq-timer-mmio-boundaries`; both cannot run together. The ordinary build is
unchanged.

The pass admits contiguous ROM blocks of 3–40 original guest instructions:
standalone immediate LDRH/STRH without writeback or PC/SP/LR operands, exact
no-op MOV, and a direct unconditional B. It compares each encoded operation
with its already emitted Java, rejects aliases, auxiliary statements, missing
fallthrough provenance, and existing continuation-key collisions. Each cut
is placed around a halfword read and uses the real next guest instruction
address in the same ARM/Thumb state. It keeps effective address and result
calculation in the original operation (e.g. EWRAM remains EWRAM). No opcode is
decoded at runtime.

The regular scheduler can now advance the devices and evaluate pending IRQ
at these boundaries. This is not an instruction-timing model: native and
Java Timer0 count deltas still differ; firmware IRQ delivery and hardware
timing were not validated here. The proof only measures the authored
straight-line function, not general retail ROMs or Android.

Run `bash tools/tests/check-timer-counter-retirement-mgba.sh SOURCE STATIC_BUILD`.
The four generated builds compare the same fixture to pinned stock mGBA.
They report collapsed reads as a diagnostic (or a failure with
`REQUIRE_TIMER_COUNTER_RETIREMENT=1`, including the ordinary baseline).
The new opt-in must advance between reads in all candidate sequences. The
fixture also checks that the same dynamic halfword accesses still return raw
EWRAM data and that PC-dependent instructions make the whole block ineligible.

## Remaining read-to-read costs

`TIMER_COUNTER_BUS_MATRIX=1` runs only the observation build over three
unbuffered ROM0 WAITCNT settings (0, 4, 0x10) and two destinations for the same
halfword stores (EWRAM, IWRAM). That is 144 comparisons against stock mGBA,
including 72 straight-line cases and 72 branch controls. The native runner
records the cycles consumed by each of the first LDRH, STRH, and following
scalar instruction independently, without injecting time in either runtime.

For the straight-line cases the scalar fetch is already accounted for. Stock
mGBA charges two replaced sequential fetches (one per data access), an I/O
halfword hit and load internal cycle, and a destination halfword beat (3 for
EWRAM, 1 for IWRAM). Java's gap is therefore 5, 7, 9, or 11 cycles in these
profiles, not a fixed +9. The branch controls are not modeled by this
decomposition; they exercise a separate pipeline refill. No production timing
or IRQ ordering changes are made by the diagnostic.

`--observe-halfword-bus-timing` additionally charges the two proven kinds of
access: a Timer0 halfword read or an aligned standard WRAM halfword transfer.
It requires the observation cuts and does not compose with another bus
accounting or strict read mode. Admission requires a quiet detached ROM0
fetch context, no prefetch, active/armed DMA or enabled master IRQ, and one of
the three tested ROM0 wait profiles. Rejected contexts still perform the same
guest operation without the added cycle accounting. The bus wrappers neither
sample IRQ inside an instruction nor decode an opcode at runtime.

The matrix asserts exact read-to-read Timer0 deltas in the 72 bounded
straight-line cases. The 72 branch controls still merely require progress;
pipeline refill, absolute first-read phase, concurrent DMA, and IRQ ordering
are not covered. Ordinary builds and the older cuts-only opt-in retain their
prior timing.
