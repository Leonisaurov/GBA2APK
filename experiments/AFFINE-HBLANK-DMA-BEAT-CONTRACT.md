# Candidate HBlank DMA contract for affine MMIO

This is a design and a scheduler microprobe, not an implementation or pixel
test. `5994e53` shows the existing Game fallback commits the last BG2X
halfword and sets DMA IF at HBlank entry, while the resident RAM beat path
separates trigger, writes and completion. Moving just the IRQ off HBlank
would still leave the PPU seeing all register writes at the wrong time.

## Initial admission

- Require explicit opt-in, detached runtime, visible HBlank, exactly one
  enabled ordinary DMA, a resident and materialized RAM source for the
  entire transfer, 16-bit source increment and a fixed BG2X/BG3X low-halfword
  destination. Require exact canonical address, not broad MMIO range,
  mirrors, a 32-bit write, or a write spanning an adjacent register.
- Snapshot the armed channels before arbitration, refuse mixed legacy
  contenders, and never fall back to a second atomic transfer once a
  timed request has been accepted. Narrow first landing to one-shot;
  only extend repeat after latching rules, source/count behavior, and
  cross-scanline overlap are verified independently. Guard cancel/reprogram
  and unsupported checkpoint states explicitly; a save must either retain
  the beat cursor (including a read pending write) and MMIO state or refuse
  the experimental state, not flush the write early.
- Use the existing scheduler, but do not mistake its RAM timings for an
  external MMIO timing measurement. Trigger HBlank/its IF independently.
  Schedule one normal halfword MMIO side effect per write event, preserving
  the register's high lane and reference sign. Keep CPU dispatch blocked
  while the bus is occupied. Publish advanced source, completion IF and
  one-shot enable clearing at completion; a repeating transfer keeps
  enable and uses the advanced source at the next valid trigger. Never
  duplicate a request already in flight. Do not model contention or
  repeat by allocating an artificial shot every scanline.

## Affine and display interaction

Preserve separate identities for register backing value, affine internal
reference updates and PPU sampling. Pass the write timestamp to the eventual
PPU boundary, not merely the final register state. A render contract must
choose write-before-sample vs sample-before-write for ties based on measured
or externally instrumented evidence. Preserve baseline behavior outside
the opt-in, and add tests for one/short and spillover transfers, both orderings
at an exact device deadline, frame-wrap/blanking, checkpoint continuation,
and no-write controls. No pixel equivalence from a scheduler test; no
default enable while the renderer samples once per line or before actual
per-dot/cycle ordering is validated for the scoped destination.

[mGBA DMA implementation](https://github.com/mgba-emu/mgba/blob/master/src/gba/dma.c)
is independent implementation evidence: its HBlank routine schedules, its
DMA service calls a width-specific bus store and advances source/destination,
and a separate completion event applies repeat/enable, reload and IRQ.
It is not hardware proof and does not certify this repo's latency constants,
affine fetch behavior or equal-cycle sampling precedence.

## Run the 1/4-beat candidate probe

```sh
d=$(mktemp -d)
javac --release 8 -d "$d" java/src/com/gba2apk/game/TimedDma.java java/tests/AffineHBlankDmaBeatContractProbe.java
java -cp "$d" com.gba2apk.game.AffineHBlankDmaBeatContractProbe
```

The test's mock MMIO endpoint checks fixed width/address, high bits, signed
reference, sequential source, a duplicate trigger, two selectable deadline
orders and completion-before-repeat. Its numbers are the scheduler's
synthetic unit-cost fixture, not inferred hardware timings. Use
`bash java/check-affine-hblank-dma-gap.sh` separately to measure the current
Game integration gap; neither test validates a rendered scanline.
