# Beyond the A/V state subset: authority at the restore boundary

Source audit at 9dd08ba; this is a design inventory, not an
expanded codec. The existing A/V witness is one fixed-ROM, detached
frame configuration. It writes primary ARM registers, a limited
timer/MMIO phase, two EWRAM words, VRAM/PRAM/OAM, the last displayed
frame, square-2 timing, and not-yet-drained PCM. Its guard explicitly
excludes other memory, other device configurations and active work.
A frame boundary does not imply idle devices or a clean save protocol.

| Priority | Guest source / causal state not represented | What to validate before allowing it |
| --- | --- | --- |
| IRQ and mode banks | `sp/lr/spsr/fiq/nonFiq` beyond immutable defaults; `irqResume` (including its active bit), its `irqScratch` R0–R3/R12, `waitKind/waitMask`, IRQ vector and BIOS acknowledged-wait flags in IWRAM, `IE/IF/IME` in MMIO. Timer or DMA can leave real pending IF across a boundary. The experimental `checkpointCpu` includes a decoded continuation in addition to guest PC/T. | Game validates CPU mode, PC alignment/translated selector, legal IRQ masks and coherence of saved CPSR/return/trampoline/BIOS state. Do not clear IF, synthesize a fresh IRQ, or infer the saved frame from CPSR IRQ mode. Reject active/waiting/experimental IRQ contexts until there is an explicit codec and a before-entry/during-handler/after-return once-only replay. |
| DMA arm and in-flight state | MMIO SAD/DAD/CNT settings are insufficient: live `dmaSrc/dmaDst` and acceptance state can diverge; configured one-shot/repeat/reload modes can still be armed after F4. Timed mode additionally has `timedVideoArmCount` from the enable rising edge, `timedRamControl`, and `TimedDma` absolute clock, queued deadlines, selected channel/phase, cursors, current latched beat data, and arbitration history. A synchronous `dmaRunning` marker is a forbidden capture boundary, not a portable callback. | Game owns address windows/alignment, latched count, enabled trigger vs pending state, source/destination progress and IF writeback. Never relatch by writing restored values through MMIO setters: it can consume a DMA or trigger it again. Validate one-shot/repeat behavior at before-trigger and after-completion using a detached test. Reject timed/armed paths until separately covered; preserving only raw registers is wrong even if captures are between frames. |
| Battery media and controllers | `save` guest bytes are not a substitute for Flash bank, unlock stage, pending program/erase, ID mode, or EEPROM geometry/preferred size and pending read page. Some Flash and EEPROM command phases span several guest writes despite synchronous Java mutations. `MainActivity.durable` is host knowledge of the last committed bytes, not guest state. | Game checks media kind/shape and idle commands; a separate storage owner checks the app-private ROM path and battery generation/digest. For the first supported slot family, keep media device idle and require candidate battery bytes to equal the current independently ordered durable generation, including dirty-live handling; refuse mismatches instead of writing or implicitly rolling back the user's `.sav`. Old owner writes and pending lifecycle commits need a path-ordered lane. Supporting actual rollback later needs separate explicit policy for updatable live media, durable save, and failures. |
| RAM/resources and in-flight audio | Writable EWRAM/IWRAM; translated RAM spans (`missingIwram/preparedIwram`, bank grants, pending word, IRQ/CRT bridge installs) and active translated identity; palette/tile/text copy ownership and retained PC/LR; other timers, PSG waveform/noise/sweep, FIFO word queue and shift lane, held DAC, active PCM selections. | Runtime validates resource IDs and installs only known immutable generated descriptors; a snapshot bitset or a digest of placeholder code bytes is not executable provenance. Until a comprehensive codec exists, reject live grants rather than inferring or carrying them across same-object replacement. Device FIFO queues/phase belong to guest state, not a cache; bind selected clip IDs/positions to generated resource metadata. |

## Caches, released output, and ownership

- Renderer working arrays for priorities/colors/windows and audio
  decoded-content cache can be rebuilt from admitted causal source at
  the next complete render/lookup. `AudioResources` and generated methods
  are immutable providers, not serializable executable state. Do not
  confuse a cached part of an already drawn raster with a derivable
  renderer scratch array: `activeRaster`, elapsed row state, old
  sampled palettes and not-yet-published `completedVisible` are
  historical observations. Forbid mid-frame/half-render captures.
- `rgb` is the last published pixel buffer, separate from current
  VRAM. Undrained PCM and channel clocks are already represented in
  the narrow codec. `MainActivity`'s handoff buffers (`pcmOffset`,
  `pcmLimit`, `pcmRate`), `AudioTrack` samples and view callbacks
  are external publications, never sourced from persisted bytes.
  On successful replacement only, retire the old presentation
  generation, release/flush its host audio buffers and publish the
  restored frame before the next accepted frame. Stale host posts
  must self-discard. Failed validation must not clear the old picture,
  drain audio, change the guest, or write a battery generation.
- Sockets/mailboxes/Link attempts, observers, profiling counters,
  synchronized handles and runtime-private leases must not be loaded
  from a slot. A truly detached Game (not just !sessionLive) is a
  precondition. Already delivered guest IF is different from future
  Link traffic: keep the former in any future admitted codec; never
  recreate the latter from a snapshot. Invalidate rewind epochs on
  Link attempts and retire/restart history after explicit state swaps.

## Minimal safe next production step

Add a named, versioned **preflight only** contract to Game, no slot UI
or implicit load: give capture a stable detached released-frame
eligibility result plus a reason (in-flight IRQ/BIOS wait; any enabled
or latched DMA; non-idle save media/different durable generation;
unproved executing RAM; unsupported renderer/audio). For the first
real supported codec, decode explicit bytes into a fresh unconnected
Game using the same immutable resource/build identity. Classify
corruption vs incompatible product/build version before recovery
selection: the latter is not a reason to silently load an older
backup. Validate guest combinations while staged and a current battery
generation separately. Owner publication is one foreground-generation
and object identity compare-and-set under the offline lease, with
no I/O under that monitor. Order presentation invalidation and durable
persistence separately on their owners, and prove failure preserves
both before wiring Android controls.

The independent checks already documented in
`LINK-CHECKPOINT-CONTRACT.md`, `MIDFRAME-HARDWARE-REPLAY.md`,
`FLASH-PENDING-CHECKPOINT.md`, `EEPROM-DMA-CHECKPOINT.md` and
`BATTERY-SAVE-ORDER.md` (all under `java/tests/`) are evidence
for these boundaries, not proof of a complete product save.
