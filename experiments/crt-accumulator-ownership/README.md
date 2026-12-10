# CRT lanes owned by a mutable word accumulator

Run `node experiments/crt-accumulator-ownership/check.js`. This is
an original Thumb structural fixture evaluated in Node; no GBA,
game, emulator, compilation or external metadata is needed.
The verifier requires a local read/modify/write corridor in an
independently identified emitted block: literal address producer,
word load, high-register ADD into the loaded register, and a
word store to exactly the same aligned address without changing
the address register. The target must be wholly in exactly one
installed copy row, not a fill, unowned region or ambiguous owner.

The receipt's four lanes do not depend on any initializer bits. The
test changes that word to zero or several unrelated nonzero patterns,
and runs with a reader that throws if the source word is inspected.
Missing store, byte store, shifted destination, clobbering the base or
PC, a separate interior entry in either ISA, missing descriptor,
incomplete extent and overlapping row all fail closed.

An optional static check on exact public Apotris 4.2.0 uses previously
generated Java from the unflagged e26f062 12,000-block run:

```sh
node experiments/crt-accumulator-ownership/apotris.js \
  /path/to/checkout /path/to/public/Apotris.gba /path/to/old-java
```

In that historical emitted graph, Thumb block 08037e87 contains the
literal at instruction 08037e88, followed by real same-address
JVM rw/ww with an intervening add. Its preceding translated call gives
the block's potential return address but no runtime is asserted.
The discovered field is at offset +0x2c from the partial startup
row, presently absent from both existing word and byte models. It is
a writable additive cell; no claim is made about its game-specific
name or use elsewhere. The check only rules out separate mode keys
inside the corridor in that emitted graph, not all indirect entries.

The diagnostic never requests storage of the value or modifies the
startup transfer, compiler admission or behavior. Classifying this one
cell does not close the row. No Apotris compile or run was performed
for this check.
