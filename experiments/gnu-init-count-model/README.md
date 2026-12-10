# GNU Thumb counted constructor loop model

Run `node experiments/gnu-init-count-model/test.js`. An original synthetic
state model, not a recognizer, executable runtime hook or ROM experiment.
Use a canonical naturally aligned IWRAM half-open range, end-exclusive.

The initial equality branch bypasses all callbacks at size zero. Otherwise
Thumb `SUBS end,start; ASRS #2` provides a WORD count only when the staged
span is nonnegative, exactly divisible by four, and cannot wrap or acquire
a signed high bit. At each callback `LDMIA r5!,{r3}` advances the byte cursor
by four; a separate `ADDS r4,#1` advances the index by one before the linked
call. The trace requires exact return to the Thumb continuation with
cursor, index and count unchanged. `CMP count,index; BHI` then compares
unsigned after the return, so flags changed by the callback do not prove
or disprove the next iteration.

The synthetic counterexamples include a range remainder and underflow,
32-bit overflow, mirror and vector crossing, unknown control/rows,
nonreturn or changed preserved state. An admissible live mutation of a
next synthetic row is read fresh; an opaque next row refuses even after a
previous slot was observed. This shows why initial ROM bytes or one known
pointer cannot grant access to a mutable IWRAM table.

The externally supplied model witness `proved` is not a repository
authorization. No callback plan, generated code, resource admission, or
change to default. A real classifier must separately prove staged data
ownership, alias/IRQ effects, actual runtime return and reset semantics.
