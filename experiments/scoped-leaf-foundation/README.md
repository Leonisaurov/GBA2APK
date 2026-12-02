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

## Bounded framed call

Run `node experiments/scoped-leaf-foundation/check-frame.js`. This variant
checks `PUSH {R4,R5,LR}` and the exact final
`POP {R4,R5}; POP {R0}; BX R0` in two synthetic relocations. The verifier
tracks stack depth at every merge, rejects incoming edges into the second
half of BL or into a partial epilogue, and admits one fixture call only
through a separately proved, disjoint Thumb leaf with effects inside the
same receiver bounds. The original owner remains in R0 until restoring
the saved return address. The callee is not assumed side-effect-free.

The continuation test assumes code-generated event identities from the
private body and the exact ordinary callee return, not observation of PC
alone. It requires a canonical, nonaliasing stack and receiver, exact
frame delta, original saved return address, known mode, correct return
site and LR, and a distinct continuation admission. Any overlapping
stack write (including same-value mutation), unclassified alias, IRQ,
checkpoint, reset, or unexpected dispatch invalidates this narrow
contract. A production integration must provide authoritative hooks or
reject such windows; the stronger neighboring AOT experiment does not
grant this contract implicit IRQ survival.

The test does not prove an arbitrary epilogue allocation, dynamic
changes to callee register provenance, or an actual cartridge entry.

## Optional real emitter: one-block quiet-window leaf

Run `bash experiments/scoped-leaf-foundation/check-emitted.sh`. This invokes
the standard recompiler twice with an empty profile and an original synthetic
input: normal output and `--experimental-scoped-leaf <description.json>`.
Unlike the earlier emitted experiment, this test does not weave or edit
generated Java. It removes the input before both JVM runs; the fixture
executes through `Game.stepLogicFrame`. Without the option, no alternative
dispatcher or private case is emitted. The normal output for this fixture was
also checked byte-for-byte against the pre-change generator.

The description is **not a new root or a trusted claim**. The optional adapter
requires the three blocks to be already AOT-discovered, no forced/profile
roots, the exact canonical original BL → contiguous LDR R1,[R0,#slot] / BX R1
shape, and a standalone, straight-line proved leaf ending in BX LR. It checks
the bounded canonical EWRAM receiver and that no ordinary static predecessor
or translated instruction extent includes any of the private leaf. The
normal dispatch cannot reach it, and the generated private bridge itself
requires a host grant. No architecture decoder or input bytes are loaded in
the JVM.

Two separate one-shot grants carry the specific guest BL and scheduler
edges across their existing device/timing boundaries. Game keeps grants
transient and only within a synchronous owner-thread stepFrame. The
implementation rejects every pending enabled IRQ, IME-enabled mode, armed
legacy DMA or allocated timed DMA, checkpoint interpreter, link session,
or diagnostic memory/block observer instead of attempting to retime the
guest or tolerate an uncertain write. It checks this both before minting
and at redemption. If runtime refuses a required edge, existing unsupported
dispatch reports that boundary; it never falls back to ordinary dispatch
for a private key. Save/restore is an owner-thread operation between
stepFrame calls, where all grants have already been cleared.

The fixture checks a successful callback result and block/cycle equivalence,
wrong caller/receiver, fabricated LR at the public scheduler, direct private
entry, restore on both fresh and reused object, reset after a frame cut,
armed and experimental DMA, and both already pending IRQ and a VBlank
request arising *between* mint and redemption. It uses the real Java
scheduler, not an IRQ simulation in the fixture wrapper. Existing default
Game callers still execute in the usual mode.

This adapter is intentionally much narrower than the frame and IRQ models
above: no stack frame, ordinary callee, multi-block continuation, host frame
crossing or active IRQ/DMA in its leaf scope. It does not consume a retained
owner certificate or admit a game callback and is not wired to Factory's
Android conversion entry point.

The timer MMIO retirement opt-in is mutually exclusive with scoped leaves:
timer cuts require cartridge-fetch timing, but scoped leaves were verified
only with ordinary dispatch. Neither opt-in changes the default.

The IWRAM byte-copy timing opt-in is also mutually exclusive with scoped
leaves and with the experimental IRQ retirement partitions. The leaf scope
fixture does not validate its quiet windows against a custom cycle model.
