# An owned reference can point into still-opaque data

```sh
bash experiments/crt-opaque-context-reference/check.sh
```

The original structural fixture binds exactly one CRT word to an independently
declared canonical context **start** and extent. Its known getter consumers
use the value only as a word-access base at checked constant offsets.
The model returns only the four-byte pointer plan with **empty data and
execution rights** for its destination. Target identity is not deduced
from proximity, a matching value, or the getter itself. Mutations reject
an interior pointer, cycle, escaped or mirrored address, false context
identity, ambiguous owners, truncated slot and use as a branch address
or escaped pointer store. An adjacent word stays unadmitted.

A separate detached JVM witness uses the current partial CRT data state
to mark the fixture's target and neighboring slot as unavailable. Test
setup installs only the pointer as an ordinary scalar word, not a
production compiler operation. The emitted getter returns the canonical
value; ordinary indexed dereference fails, as does access through a
mirror and the code-preparation check. It leaves the previously filled
nonzero backing bytes at both target and neighbor unchanged. The
synthetic input ROM is removed before compiling and running Java.

Thus an already-proved reference can be kept apart from its target
rights. This does **not** remove the need for a proven unique root
when emitting a typed relocation. No game reader proves such a root
merely by using this address as the base for one field. The unknown
context region still needs an independent start/owner witness; absent
that proof, do not enable this route in a game or in defaults. No
claim is made about a full context ABI, all future memory effects, or
the separate problem of opaque CRT word retirement and timing.
