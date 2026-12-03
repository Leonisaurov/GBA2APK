# Retained owner epoch (synthetic contract, unhooked)

`bash experiments/retained-owner-epoch/check.sh` compiles just two Java
files and exercises a synthetic EWRAM bus. No runtime, ROM, game or Android
build is used. The proof is intentionally narrower than a real allocator:
one live owner/task/row epoch, one issued lease and one watched 4-byte
callback slot. Correct owner/task/row and target are necessary, not
sufficient; the exact generated lease must still be current.

Every committing byte store to a physical lane invalidates overlapping
authority, even if the value stays the same or is restored by a later
store. The probes align CPU halfword/word writes and present DMA fixed,
ascending and descending beats to the same byte sink. They also exercise
mirror addresses, row-local animation/counters, nonphysical replacement,
same-ID reuse, foreign/stale free, and restore of identical bytes.
Outside-slot writes preserve the proof only while the independently
proved owner/task epoch remains live.

## Required integration edges, not hooked

Inspection of `Game.java` / `java/tests/Headless.java` at 1ad6298:

* Game's ordinary `wb/wh/ww` and legacy DMA beat writes reach
  `Game.store` for EWRAM; so does the experimental timed RAM DMA write
  callback. Test DMA here is modeled, not a run of either real engine.
* BIOS RegisterRamReset uses `Arrays.fill(ewram, ...)`, bypassing
  `Game.store`. The JVM Headless checkpoint restore copies arrays with
  `System.arraycopy` after validation, bypassing it as well. Transient
  fields are excluded from snapshots but that alone does not revoke a
  preexisting live lease when restoring into the same instance.
* `installTypedRamBank` writes selected words through `ww`, but first
  changes materialization metadata over the full destination. A watched
  lane becoming missing or otherwise reclassified must reject a lease
  even where unchanged backing bytes receive no ordinary store.
* Real guest free/disable/row reuse must be independently recognized
  before any production publication, including unmodeled writes to
  owner/task identity or flags. Those guest paths, coupled timing, Android
  restore and complete writer coverage are not established here.

Do not attach this class to Game, restore, the emitter or a game gate on
the strength of this model. Contracts for actual lifecycle and all write
sinks must precede enabling retained authority.
