# Timer0 prefixes for writes and mixed loads/stores

```sh
set -o pipefail
ARM_PREFIX=/path/arm-none-eabi- MGBA_CORE=/path/mgba_libretro.so ./native.sh | python3 verify.py
```

Requirements: GNU ARM binutils, Python 3 and trusted stock mGBA 0.10.5
libretro without external BIOS. No outside cartridges or states are used.
The runner deletes all binary artifacts. The CSV columns are pairs, thumb,
iwram, waitcnt, store_iwram, load_iwram, width, mode, alias, ticks. Mode 0
is NOP/NOP, 1 store/NOP, 2 NOP/load and 3 store/load.

Timer0 measures 24 or 48 pairs, with fixed ARM or Thumb instruction widths
and no intervening branches. The payload uses a shared address base, with
separate register offsets selecting IWRAM or EWRAM independently for the
store and load. Changing a target region does not change the timed
instruction bytes. The code runs in WS0 ROM or copied IWRAM, as checked by
terminal PC. The oracle verifies completion and data: halfword stores
preserve the untouched upper half; alias controls use the same effective
address and the load must return the just-written value.

In every measured lane, relative to a NOP at the same site:

* A store adds its data bus transfer plus N16 - S16 if the code is in WS0.
* A load adds the same components plus one internal cycle.
* For the tested aligned transfers the data transfer costs 1 in IWRAM, 3
  for an EWRAM halfword and 6 for an EWRAM word. In WS0, WAITCNT independently
  selects N16 (5 or 4) and S16 (3 or 2). The data addresses here are WRAM.
* A store/load pair adds the two deltas exactly, for independent IWRAM/EWRAM
  addresses and for aliased pairs.

Example: reset-WAITCNT ARM ROM, 24 pairs and EWRAM halfwords. NOP/NOP
takes 295 cycles, store/NOP 415, NOP/load 439, store/load 559. The isolated
store adds 5 cycles, load 6 and both 11 per pair. The verifier uses the same
timer boundary correction as the earlier load-prefix experiment, no new
store-specific fit. Prefetch is off. This does not cover nonsequential
execution, multiregister transfers, unaligned accesses, other buses, DMA,
IRQs, store MMIO effects or hardware. Stock only, no Java timing change.

## Mixed-size ordered slices

Run `ARM_PREFIX=… MGBA_CORE=… ./mixed.sh` to compare 384 more
observations in two non-uniform instruction orders with a mix of native
instruction widths (ARM or Thumb) and mixed halfword/word data widths.
The same-effect address cases check the load receipt, not only timing.
The verifier consumes the actual ordered disassembly between explicit
labels and computes a running diagnostic prefix; the counter boundary
is added separately. An opcode mutated to an unverified multi-load must
not be timed. Inputs are only the authored, aligned WRAM lanes whose
addresses were prepared by this fixture; the verifier does not infer
memory-region ownership for arbitrary assembly. No production scheduler
or Java timing behavior is changed.

## Run the same cold fixture through the existing Java emitter

Run `ARM_PREFIX=… MGBA_CORE=… ./detached.sh`. It selects eight WS0
rows from the mixed-size sweep: both ISAs, reset and fast WAITCNT, and
two ordered shapes (one independent IWRAM load and one same-address
EWRAM load). It first verifies the stock mGBA result against the ordered
disassembly, then emits twice with an empty profile and `--no-cartridge
--audit`. The detached Java probe checks both live values, the completion
marker and the exact terminal PC after the cartridge and ELF are deleted.

Each stock measurement is between 267 and 1,031 cycles. All eight
default Java runs report zero, as do all eight runs with the existing
`--cart-fetch-timing --irq-timer-mmio-boundaries --irq-mixed-timer-prefix`
opt-ins. The payload has a dispatch entry, but the read site has no
separate dispatch entry. The timed body is outside the existing narrow
Thumb timer-MMIO splitter (it contains ordinary WRAM loads and stores;
ARM is outside the helper entirely). This reproduces a scheduling gap
even while exact loads and stores work, not a failure to boot the
fixture. The diagnostic intentionally fails if the timing or dispatch
behavior changes, so a future correction cannot retain the old result
by accident. It does not implement a scheduler, extend the opt-in
proof, or establish behavior for IWRAM-resident Java code or hardware.

### Explicit sample dispatch control

`./detached.sh --sample-cut` is a fixture-only opt-in. It inserts a real
guest branch immediately before the original Timer0 read. Both native
and Java execute the branch and retain the same data receipts and exact
terminal PC. Unlike the uncut witness, the emitter must expose a
distinct dispatch entry at the sample and Java now reads a nonzero
Timer0. Stock mGBA reports 275–1,051 cycles; the default Java reports
59–126 and the scoped opt-ins 102–590. In all eight isolated WS0 rows,
scoped time equals **only** the fetch debit: one nonsequential first
beat and sequential fees for fetching the enable store, timed mixed
instructions, and branch. For example the ARM reset-WAITCNT, eight-group
seam reports 483 native cycles, 64 default and 302 scoped; the latter
is 50 ARM fetch slots at six cycles plus two for the initial beat.

The existing MMIO splitter never considers ARM, limits Thumb to at most
32 instructions and does not admit these register-offset mixed data
operations. More fundamentally, the fetch accumulator does not cover
operand bus or branch-refill accounting, and the dispatcher advances
devices only after the emitted block returns. These two gaps must
not be conflated. A real branch is an intentional control, not a
production repair or exact emulation of a zero-cycle emitted split.
No timing guess, flag change, runtime instrumentation or global
scheduling change is part of this experiment.

## Data-beat-driven Timer0 overflow at the detached sample cut

Run `ARM_PREFIX=… MGBA_CORE=… ./overflow-cut.sh` to isolate the consequence
of the missing WRAM data cost instead of only comparing counter totals.
The original synthetic payload has a real branch to its Timer0 sample.
Its aligned store and load operands move together between IWRAM and
EWRAM, while the assembled timed opcode stream remains identical.
Each group incurs exactly 14 more stock cycles for EWRAM, for 112 total.
The four ARM/Thumb × WAITCNT lanes first measure a zero-reload pair,
then set the overflow period midway between each pair. In stock mGBA
only the slow lane sets Timer0 IF by the sample. A slow lane with the
Timer0 IRQ request disabled wraps to the same value but leaves IF clear.

The run checks eight native calibration receipts, 12 native threshold
receipts and 12 detached functional receipts. Detached Java has an exact
sample dispatch entry, no ROM (fixture files removed), the empty profile,
`--audit`, and both timer opt-ins plus cartridge-fetch timing. Java still
reports a fetch-only count, equal across banks; it misses the stock slow
lane's Timer0 IF. The fixture checks the data stores/loads and final PC so
a failure to execute is not a substitute for observing the timing gap.
CPU IRQ service is not used. No runtime change, IRQ delivery claim,
global data bus estimate or physical hardware claim.

With an explicit `--workram-beat-accounting` argument to the same script,
the translator uses the opt-in by that name and leaves default output alone.
Only simple aligned ARM/Thumb register-offset word/halfword transfers from
WS0 code qualify. A successfully retired WRAM access charges its individual
data beats (and one load internal cycle), then marks the *next* fetch
nonsequential rather than adding an estimated N-S penalty. The load/store
itself still follows the ordinary path. A failed access is not charged.
Unaligned or mirror addresses, unsupported WAITCNT, prefetch, enabled
IME, active/armed DMA and host memory hooks use the old fetch-only path.
This does not claim bus arbitration or exact timing around other instructions.

The diagnostic requires the relative 112-cycle IWRAM/EWRAM difference and all
12 Timer0 IF threshold results to match stock. Absolute sample counters
still have a common offset (13/9 ARM and 7/5 Thumb at WAITCNT 0/0x14).
Elapsed device time is still applied at ordinary block boundaries; this
covers the observed IRQ **request** bit at the sample seam, not asynchronous
CPU IRQ delivery or retire-before-IO when other effects share that block.
A seven-case probe checks scoped fetch accounting and untouched fallback
semantics including a failed locked destination. No production default
or cartridge-specific profile is enabled.

## Byte bus beats

Run `MGBA_CORE=/path/mgba_libretro.so node byte-beats.js` (no cross-assembler
needed). The ARM and Thumb cases each compare the same 12 groups of STRB,
LDRSB and LDRB in WS0 with registers pointing into either EWRAM or IWRAM.
The signed and zero-extended receipts differ intentionally; both engines
also preserve the other three bytes of the written word. A real branch
establishes the sample dispatch entry. The ROM is removed before Java
starts; the test uses the empty profile and audit without unlowered sites.

Before the change, the existing opt-in observes no bank timing difference.
With the byte wrappers it matches stock's 72-cycle difference (three
byte transactions per group, two extra cycles each in EWRAM). Absolute
counter values still differ; this is not exact Timer0 scheduling and does
not change default translation, IRQ delivery, DMA or WRAM-aliased code.
