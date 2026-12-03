# Edge identities at Thumb Java emission boundaries

This is an integration-seam experiment, not a runtime admission. Run
`node experiments/thumb-writer-edge-emitter.test.js` with Java and Node on
PATH. It uses two relocated original firmware-shaped fixtures, the Thumb
instruction lowerer, existing `java_backend`/local table emitter, and a
small test-only observer. No Game or production tools change.

A future explicit opt-in compiler path should preserve these identities:

* In `tools/recompiler.js`, construct structured edge annotations from a
  matching typed plan at the physical branch instruction. Attach an
  opaque per-edge identity to the generated branch body, after the PC
  assignment (and LR assignment for BL), before ordinary return. For a
  conditional transfer it belongs only inside the taken arm. Do not
  derive it from `Program.run(k)`, cycle counts, a key-range match, or
  the final guest R15, since several ordinary routes can land at one PC.
* At a recognized local Thumb table load, `tools/local-thumb-dispatch.js`
  can emit an opt-in ordinal return from the exact typed switch arm.
  A guard miss or ordinary memory fallback returns no ordinal, even
  when it loads the same target value. Pair that transient ordinal
  with the exact, same-block, corresponding MOV/BX transfer and emit
  its edge marker at that transfer only. A transfer reachable without
  the selector, an alias, a split successor, overlap, or another
  writer of the selector/destination must remain unmarked unless
  independently proved. The fixture uses a local Java adaptation to
  check that seam; production should emit the ordinal structurally,
  never by rewriting generated Java text.
* `tools/java_backend.js` can lower optional annotations colocated with
  the selected instruction body. Keep all ordinary keys/blocks, edges
  and original instruction/condition/effect ordering. Default null
  metadata must preserve output bytes and not add a runtime dependency.
  A marker is a "branch body executed" observation, not admission or
  evidence that no IRQ/DMA/snapshot/observer intervened. A future
  independent Game-owned path would need to validate the actual epoch
  and commit/consume at a defined retirement boundary; do not implement
  that policy with a PC check in the emitter.

The fixture checks an ordinary alternate branch that reaches the exact
same PC as a typed branch, an ordinary read fallback that returns the
same table destination as a valid typed row, another table row, and
the actual BL PC/LR effects at the marker. None of these tests says
anything about a commercial game, complete ingress, or runtime scope.
