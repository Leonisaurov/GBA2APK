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
### Separate FIFO deadline opt-in

The experimental descriptor can additionally contain `"fifoDeadline": true`.
The default emitter and the original quiet private-leaf mode are unchanged.
Only canonical repeat word transfers on DMA1/2 to FIFO A/B, without a DMA
interrupt, can remain armed. Other armed DMA, currently running DMA, timed
DMA, diagnostic hooks and pre-existing pending enabled IRQ are refused. Normal
IME is allowed only in this extra mode, without bypassing actual IRQ dispatch.

After a proved edge's translated block supplies its real retired cycle charge,
but before normal device advance, the host seals its tentative grant for the
exact next cycle position. The remaining cycles before **every** enabled
timer's overflow must strictly exceed that charge; equality, enabled cascades,
noncanonical timer state and frame crossing revoke it. Redemption checks exact
position and strict expiration as well as all original object/edge/return
conditions. Normal `advance` and the following `irq()` still run; no sound,
IRQ or DMA cycle is hidden or simulated by this grant.

The fixture demonstrates an actual ordinary FIFO refill after a permitted
edge and at both refused equality boundaries. It also tests fresh VBlank IRQ
redirection, expiry/replay, DMA already active, H/VBlank and non-FIFO arming,
and original quiet mode behavior. No transfer is admitted when it happens
during an authorized edge: real hardware FIFO bus occupancy is out of scope.
This does not certify a particular game or a multiblock/stack callback.

### Separate multiblock frame opt-in

Adding only `"framed": true` admits a proved, already translated forward region
with the exact stack prologue and epilogue described above, **without calls**.
Every block boundary, Thumb instruction and inter-block transfer is checked
against the ordinary recompiler output. Every region key is removed from the
ordinary dispatcher. A descriptor may additionally *subtract* one proved
inter-block transition with `"denyEdge":[sourceKey,destinationKey]`; it cannot
add a transition or expose the denied destination. An encoded escape outside
the proved region rejects the whole translation.

The original emitted PUSH/POP/BX do all guest work. Each next edge instead
carries a single-use host witness of the original canonical, nonoverlapping
RAM stack. The saved registers, link, and SP are checked at every continuation
and the ordinary exact POP/BX result is checked at exit. No witness survives
an IRQ, reset, checkpoint/restore, frame boundary or unexpected dispatch.
No separate stack ABA epoch is claimed: this variant never admits guest or
DMA code that could write the stack between two authorized blocks, and only
supports the existing owner-thread execution lifecycle. The FIFO deadline
opt-in still forbids timer overflow on edges; it is not an IRQ re-entry path.

Run `bash experiments/scoped-leaf-foundation/check-framed-emitted.sh` for the
synthetic 0-byte-cartridge JVM test, including normal baseline, restricted
branch, forged duplicate entry, invalid encoded escape, stack alias/overlap,
fresh and same-instance frame restore, FIFO deadline and real VBlank IRQ.
No commercial ROM data, nested ordinary call, retained-writer certificate,
or game-specific behavior is part of this emitted fixture.

### Single independently proved inner call

The optional `callLeaf: {entry, bytes}` selects one independently proved,
already translated, straight-line Thumb child. Its loads/stores stay within
the enclosing row contract; it cannot touch the callback slot, the frame,
the hardware, or any unclassified memory. The child ends at genuine
`BX LR`; the real emitted BL/return change guest registers and consume the
ordinary emitted cycle charges. The child and the one exact continuation are
both absent from global dispatch. The continuation has no alternative
admitted incoming edge and is minted only after the admitted child returns.
The saved *outer* link and the live *inner* LR are checked independently;
as on GBA, POP/BX returns to the saved outer link without undoing the inner
BL's change to the live LR. Every edge reuses the same frame/IRQ/FIFO proof.

Run `bash experiments/scoped-leaf-foundation/check-framed-emitted.sh . nested`
to test the normal pipeline with no ROM at runtime, matching default
timing/return, and refusal for a forged continuation (including after
genuine BL but without genuine child retirement), wrong live LR, wrong SP or
saved outer link, forbidden child write, expiry, IRQ, and frame restore.
This does not certify retained-writer discovery, an arbitrary child, multiple
calls or FireRed.

The optional `writer` fixture in `check-framed-emitted.sh` starts with a
blank callback slot and tests the exact normal-emitter Thumb path LDR literal
→ STR word → B directly to the proved caller, then the scheduler and one
nested leaf. An existing matching word does not authorize either public
entry point. A wrong store slot is rejected at generation, and a FIFO
deadline can revoke the proof immediately after the ordinary store retires.
This is an experimental one-edge capability only, not a proof of retained
owner lifetime, an allocator contract, or compatibility with a game.
