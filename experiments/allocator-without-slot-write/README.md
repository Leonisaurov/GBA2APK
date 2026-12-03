# AOT allocator boundary without slot write

Run `bash experiments/allocator-without-slot-write/check.sh`. The JS
fixture generates 512 bytes of synthetic ARM/Thumb instructions, the
normal translator emits Java, and the script deletes the input before
executing. Two original control paths initialize a single callback slot:
one keeps the row active, the other frees and reuses it via the live
occupancy register. Their observed store sequences (one exact STR),
terminal EWRAM/IWRAM, registers and CPSR are identical. At the real
translated free-to-reuse edge the test sees the cleared bit and row is
still known; it can invalidate the stand-in lease before reuse. The
observer is diagnostic, not authorization or a new compiler hook.

## Integration rule and exclusions

To attach a synchronous revocation, prove the original guest retirement
site, the old canonical row (and owner/task identity), and the actual
taken completion edge of a full lifetime transition. Revoke on retirement,
before a subsequent block can register/dispatch, not merely at a common
post-join PC. If free and replacement execute in one JVM method, revoke
within that method before replacement effects, not at method exit.
Reject direct or alternate entries that bypass the release proof; reject
unknown destinations, paths, aliases and reentrant schedulers until proved.
An unproved semantic barrier cannot mint a new lease. Equal bytes,
generation inferred from final RAM, or a conventional function entry
address are all insufficient.

At e34ee4c, `Game` has hardware write paths but no guest allocator event
or symbol authority: the compiler generally runs original translated
instructions, which need not write a watched address. Some existing
structural recognizers identify narrower candidate sites:

* `tools/sprite-reset-template.js` recognizes a bounded 65-row reset and
  source/destination geometry, including original callback word stores.
  Those stores are suitable ordinary invalidations if a lease is already
  watched, but the recognizer does not enumerate every allocator/free
  branch, and does not classify no-write deactivation.
* `tools/thumb-scene-methods.js` recognizes specific constructor,
  destructive release and factory shapes and checks receiver/size on
  selected calls. Its evidence is currently used for typed address-point
  and dispatch lowering, not a generic successful free/allocate event.
  Proving those narrower sites as barriers would require finding every
  callback-owner path, successful lifecycle edges and receiver mapping
  for the particular arena; don't infer it from recognized names,
  leaf endpoints, live vptr or ranges alone.

No runtime or compiler changes, ROM samples or game-specific admission
are shipped by this test.
