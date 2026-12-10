# Value-only checkpoint contract for experimental TimedDma

Design and microprobe only. No file schema, importer, production changes or
Android save-state. Preserve the explicit opt-in refusal until a real owner
codec demonstrates uninterrupted versus restored execution.

## Snapshot contents

Capture only at a stable owner-thread boundary: not inside a Bus callback,
an active raster, or between the device and scheduler phases of one Game
event. Capture normal Game state and DMA together. The Bus is a bound host
callback, not serialized: construct it against the *restored* Game, never
retain a closure referring to the old Game.

Persist mode/capabilities and state version; exact long scheduler clock and
next bus deadline (or explicit absent sentinel), selected channel and
phase; `previousBeat` and selected beat's sequential flag. Keep a fixed set
of four channel slots identified by physical channel ID. Each occupied slot
stores the immutable latched specification (aligned initial source and
destination, width, count, signed steps, reload flag), remaining count,
current source and destination, activation deadline or ready marker, and
whether it ever acquired the bus. The Game controller also needs captured
control/armed count, channel IO, completed DMA cursors, pending IF/IE/IME,
RAM/opaque lane state, and scheduler time coupled to device time including
the frame-boundary decision. A snapshot must either already contain all
other concurrently active device state or reject it explicitly.

- READ pending means the read has NOT occurred: restore the exact scheduled
  read and sample the restored source memory at that time. The stale private
  data slot has no authority in READ.
- WRITE pending means the read already occurred: persist and commit the
  captured word, never re-read. At width 2 its high bits must be zero.
- FINISH pending means the last write is already visible, remaining is
  zero, and DMA IF, one-shot clear, published cursors and destination reload
  are still pending. Resume only the completion callback. Callback must
  happen exactly once and affect only the restored Game.
- Keep `previousBeat` even if that channel just completed. It can affect
  sequential cost/priority; it need not identify an occupied slot. A queued
  delay does not imply bus ownership. A higher-priority channel can already
  be ready while a lower-priority beat is selected: do not pick again on
  restore, or preempt between the selected read and write.

## Decode and validation

Parse all fields into immutable candidate values with bounded sizes before
any mutation. Refuse unsupported phase/version/mode/endpoint classes,
noncanonical absent values, unknown channel IDs, duplicate IDs, invalid
width/mode/count/alignment, out-of-domain whole transfer footprints,
negative/overflowing/rebased-to-past deadlines, and transfer/controller
mismatches. Require selected slot and started status for READ, WRITE,
FINISH; no selection implies no bus deadline. For each slot require
`0 < remaining <= count`, except zero for selected FINISH. Current
addresses equal original plus completed-beat count times step, checked
against the admitted interval and endpoint policy. An externally due event
can still have deadline equal to clock after an exclusive scheduler run.
Equality is legal only when the owner boundary records which side of the
deadline is pending; do not silently advance to break ties.

At a stable boundary the selected cursor has already become ready, and an
unselected previously started cursor is ready but suspended. An activation
deadline belongs only to a never-started cursor with untouched addresses
and count. A pending READ/WRITE belongs to exactly one selected channel.
The effective next event is the earliest bus/activation deadline; derive
it rather than serialize a second, potentially conflicting copy. Do not
require selected to be the lowest present channel; lower-channel priority
applies when the current beat can release the bus.

Cross-check controller enable/configuration captured at admission, count
policy of each experimental path, and pended completion versus phase.
Do not require every raw CNT_L readback to equal the latched count: the
guest may edit the backing count after enabling. Immediate/legacy/FIFO
contention, writable MMIO aliases and unsafe inactive raster states have
no persistence claim. Validate staged Game + staged scheduler, attach the
new Bus and atomic-commit all together; no half-restores.

## Microprobe

`bash experiments/timed-dma-checkpoint-values/check.sh` compares existing
`TimedDma.copy()` with uninterrupted read, write and finish phases, including
a queued higher-priority transfer and an exclusive equal-cycle deadline.
It varies restored source data intentionally to expose accidental re-read.
It tests no file codec. The small validation predicates exercised by
negative examples are a design witness, not permission to import snapshots.
