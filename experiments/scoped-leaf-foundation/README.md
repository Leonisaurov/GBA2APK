# Experimental bounded leaf admission contract

Run `node experiments/scoped-leaf-foundation/check.js`. The fixture is
original, relocated twice, and does not run a game. No production compiler,
runtime, artifact or ROM is modified.

* The build-time verifier accepts only a checked, finite Thumb leaf: immutable
  object base in R0, a bounded scalar/conditional subset, checked object
  reads and writes, and returns through unmodified LR. Public dispatch keys
  and data intervals are forbidden anywhere in the candidate extent.
  Calls, stack changes, volatile bus accesses, backward/outside edges,
  unrecognized instructions, and unexplained bytes are rejected. The
  caller must supply an independently proved scheduler/receiver binding;
  this module does not infer one from a literal or an observed jump.
* The host contract mints one private, per-dispatch permit at that proved
  edge and burns it on the next attempted redemption, right or wrong.
  Any overlapping or unclassified write revokes it **even if the write
  restores the previous bytes**. A reset, checkpoint, or IRQ revokes the
  narrow entry grant. No guest RAM tag or tracing callback grants access.
  The exact row, return address, CPU mode, and slot are confirmed again at
  redemption. Leaf entry is private and cannot be a normal dispatch root.
* This contract assumes a canonical receiver/address function and a host
  write barrier fed by *all* overlapping CPU, DMA and other mutation paths.
  It is unsafe to provide only a guest equality check or a partial write
  barrier: same-value reuse yields an ABA ambiguity. If complete write
  attribution is absent, reject the entire mint-to-redeem window whenever
  any unclassified device action or mutation can occur. Snapshots cannot
  carry these tokens; an attempted restore must clear them.

This proves structural closure and entry ownership separately. For a real
emitter integration, do not combine basic blocks or skip their normal PPU/IRQ
boundaries: private continuations need newly authenticated *emitted edges*.
Neither the decoder's supported set nor the entry token proves stack-frame
returns, nested calls, arbitrary IRQ continuation, global incoming computed
edges, or other game phases. The neighboring `scoped-aot-emitted` experiment
executes a stronger synthetic continuation over original Game IRQ entry
points, but still does not replace the production roots, write and snapshot
audit, or prove a specific cartridge callback.
